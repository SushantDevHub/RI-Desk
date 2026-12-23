import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Reusable checkbox multi-select dropdown with selected pill chips below.
 * Keeps the menu open while toggling multiple options and closes on outside click or Escape.
 */
export default function MultiSelectDropdown({
  id,
  options = [],
  selectedValues = [],
  onToggle,
  onRemove,
  placeholder = 'All Options',
  invalid = false,
  tagsBoxClass = '',
  pillClass = '',
  pillDot = '◆',
  itemLabel = 'item',
  customActionLabel = '',
  onCustomAction,
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const menuRef = useRef(null);

  const selected = useMemo(() => {
    if (!Array.isArray(selectedValues)) return [];
    const seen = new Set();
    const list = [];
    for (const raw of selectedValues) {
      const val = String(raw || '').trim();
      const lower = val.toLowerCase();
      if (!val || seen.has(lower)) continue;
      seen.add(lower);
      list.push(val);
    }
    return list;
  }, [selectedValues]);

  const selectedLowerSet = useMemo(
    () => new Set(selected.map((item) => item.toLowerCase())),
    [selected]
  );

  const mergedOptions = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const raw of [...options, ...selected]) {
      const val = String(raw || '').trim();
      const lower = val.toLowerCase();
      if (!val || seen.has(lower)) continue;
      seen.add(lower);
      list.push(val);
    }
    return list;
  }, [options, selected]);

  useEffect(() => {
    if (!open) return undefined;

    menuRef.current?.scrollIntoView({ block: 'nearest' });

    function handleOutsideMouseDown(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }

    function handleEscapeCapture(event) {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        event.preventDefault();
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideMouseDown);
    window.addEventListener('keydown', handleEscapeCapture, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      window.removeEventListener('keydown', handleEscapeCapture, true);
    };
  }, [open]);

  const summaryText =
    selected.length === 0
      ? placeholder
      : selected.length <= 2
      ? selected.join(', ')
      : `${selected.slice(0, 2).join(', ')} +${selected.length - 2} more`;

  return (
    <div ref={containerRef} className="client-multi-wrap">
      <button
        id={id}
        type="button"
        className={`client-form-select client-multi-trigger${
          open ? ' is-open' : ''
        }${invalid ? ' ri-input-invalid' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className={selected.length === 0 ? 'client-multi-placeholder' : ''}>
          {summaryText}
        </span>
        <span className={`client-multi-caret${open ? ' is-open' : ''}`} aria-hidden="true">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {open && (
        <div
          ref={menuRef}
          className="client-multi-menu"
          role="listbox"
          aria-multiselectable="true"
        >
          {mergedOptions.length === 0 ? (
            <div
              style={{
                padding: '10px 12px',
                fontSize: '12.5px',
                color: '#64748b',
                textAlign: 'center',
              }}
            >
              No {itemLabel}s available.
            </div>
          ) : (
            mergedOptions.map((option) => {
              const isSelected = selectedLowerSet.has(option.toLowerCase());
              const matchedSelected =
                selected.find((s) => s.toLowerCase() === option.toLowerCase()) || option;
              return (
                <button
                  key={option}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`client-multi-option${isSelected ? ' is-selected' : ''}`}
                  onClick={() => onToggle?.(matchedSelected)}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    tabIndex={-1}
                    readOnly
                    aria-hidden="true"
                  />
                  <span>{option}</span>
                </button>
              );
            })
          )}

          {customActionLabel && onCustomAction && (
            <button
              type="button"
              className="client-multi-option client-multi-custom"
              onClick={() => {
                setOpen(false);
                onCustomAction();
              }}
            >
              <span>{customActionLabel}</span>
            </button>
          )}
        </div>
      )}

      {selected.length > 0 && (
        <div
          className={`client-selected-tags-box ${tagsBoxClass}`}
          style={{ minHeight: 'auto', padding: '6px 8px', marginTop: 6 }}
        >
          {selected.map((val) => (
            <span key={val} className={`client-selected-tag-pill ${pillClass}`}>
              <span className="pill-dot">{pillDot}</span>
              {val}
              <button
                type="button"
                className="client-tag-remove-x"
                onClick={() => onRemove?.(val)}
                aria-label={`Remove ${itemLabel} ${val}`}
                title={`Remove ${val}`}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
