import RoundedSelect from './RoundedSelect.jsx';
import { useState, useEffect, useRef } from 'react';

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function toIsoDateKey(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '';
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIsoToDisplay(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function parseIsoDate(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function parseDisplayToIso(displayText) {
  const m = String(displayText || '').trim().match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  const dt = new Date(yyyy, mm - 1, dd);
  if (
    dt.getFullYear() !== yyyy ||
    dt.getMonth() !== mm - 1 ||
    dt.getDate() !== dd
  ) {
    return null;
  }
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * Custom DD-MM-YYYY date input with interactive Month/Year calendar popover
 * matching the reference design (indigo active highlight, future dates struck through).
 */
export default function DateFilterInput({
  id,
  label,
  value = '', // YYYY-MM-DD
  onChange,
  minDate = '',
  maxDate = '',
}) {
  const todayIso = toIsoDateKey(new Date());
  const effectiveMax = maxDate || todayIso;

  const [open, setOpen] = useState(false);
  const [textVal, setTextVal] = useState(() => formatIsoToDisplay(value));
  const [viewYear, setViewYear] = useState(() => {
    const parsed = parseIsoDate(value);
    return (parsed || new Date()).getFullYear();
  });
  const [viewMonth, setViewMonth] = useState(() => {
    const parsed = parseIsoDate(value);
    return (parsed || new Date()).getMonth();
  });

  const containerRef = useRef(null);

  useEffect(() => {
    setTextVal(formatIsoToDisplay(value));
    const parsed = parseIsoDate(value);
    if (parsed) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [value]);

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function handleEsc(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  function handleOpen() {
    const parsed = parseIsoDate(value) || new Date();
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
    setOpen(true);
  }

  function handleTextChange(e) {
    const raw = e.target.value;
    setTextVal(raw);
    if (!raw.trim()) {
      onChange?.('');
      return;
    }
    const iso = parseDisplayToIso(raw);
    if (iso) {
      if (effectiveMax && iso > effectiveMax) return;
      if (minDate && iso < minDate) return;
      onChange?.(iso);
      const dt = parseIsoDate(iso);
      if (dt) {
        setViewYear(dt.getFullYear());
        setViewMonth(dt.getMonth());
      }
    }
  }

  function handleTextBlur() {
    if (!textVal.trim()) {
      onChange?.('');
      return;
    }
    const iso = parseDisplayToIso(textVal);
    if (!iso || (effectiveMax && iso > effectiveMax) || (minDate && iso < minDate)) {
      setTextVal(formatIsoToDisplay(value));
    }
  }

  function goPrevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goNextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const currentYear = new Date().getFullYear();
  const minYear = 2020;
  const maxYear = Math.max(currentYear, viewYear);
  const yearOptions = [];
  for (let y = minYear; y <= maxYear; y += 1) {
    yearOptions.push(y);
  }

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

  const calendarCells = [];
  for (let i = firstDayOfMonth - 1; i >= 0; i -= 1) {
    const day = daysInPrevMonth - i;
    const dt = new Date(viewYear, viewMonth - 1, day);
    calendarCells.push({ day, iso: toIsoDateKey(dt), inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const dt = new Date(viewYear, viewMonth, d);
    calendarCells.push({ day: d, iso: toIsoDateKey(dt), inMonth: true });
  }
  while (calendarCells.length < 42) {
    const nextDay = calendarCells.length - (firstDayOfMonth + daysInMonth) + 1;
    const dt = new Date(viewYear, viewMonth + 1, nextDay);
    calendarCells.push({ day: nextDay, iso: toIsoDateKey(dt), inMonth: false });
  }

  return (
    <div className="notif-date-field" ref={containerRef}>
      {label && (
        <label htmlFor={id} className="notif-date-label">
          {label}
        </label>
      )}
      <input
        id={id}
        type="text"
        className={`notif-date-input ${open ? 'is-open' : ''}`}
        placeholder="DD-MM-YYYY"
        value={textVal}
        onFocus={handleOpen}
        onClick={handleOpen}
        onChange={handleTextChange}
        onBlur={handleTextBlur}
        autoComplete="off"
      />

      {open && (
        <div className="notif-cal-popover" role="dialog" aria-label={`Choose ${label || 'date'}`}>
          <div className="notif-cal-header">
            <button
              type="button"
              className="notif-cal-nav-btn"
              onClick={goPrevMonth}
              aria-label="Previous month"
            >
              ‹
            </button>

            <div className="notif-cal-selects">
              <RoundedSelect
                className="notif-cal-select"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                aria-label="Select month"
              >
                {MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx}>
                    {mName}
                  </option>
                ))}
              </RoundedSelect>

              <RoundedSelect
                className="notif-cal-select"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                aria-label="Select year"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </RoundedSelect>
            </div>

            <button
              type="button"
              className="notif-cal-nav-btn"
              onClick={goNextMonth}
              aria-label="Next month"
            >
              ›
            </button>
          </div>

          <div className="notif-cal-weekdays">
            {WEEKDAYS.map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>

          <div className="notif-cal-grid">
            {calendarCells.map((cell) => {
              const isFuture = Boolean(effectiveMax && cell.iso > effectiveMax);
              const isBeforeMin = Boolean(minDate && cell.iso < minDate);
              const isDisabled = isFuture || isBeforeMin;
              const isSelected = Boolean(value && cell.iso === value);

              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={isDisabled}
                  className={[
                    'notif-cal-day',
                    !cell.inMonth ? 'is-muted' : '',
                    isDisabled ? 'is-disabled' : '',
                    isSelected ? 'is-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange?.(cell.iso);
                    setOpen(false);
                  }}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
