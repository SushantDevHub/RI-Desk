import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import './RoundedSelect.css';

function extractText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement(node)) return extractText(node.props?.children);
  return '';
}

function collectItems(children, items = [], groupLabel = null) {
  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      collectItems(child, items, groupLabel);
      return;
    }
    if (!isValidElement(child)) return;

    if (child.type === Fragment) {
      collectItems(child.props?.children, items, groupLabel);
      return;
    }

    if (child.type === 'optgroup') {
      const label = child.props?.label || '';
      const groupStartIndex = items.length;
      if (label) {
        items.push({ type: 'group', label, key: `grp-${groupStartIndex}-${label}` });
      }
      collectItems(child.props?.children, items, label);
      return;
    }

    if (child.type === 'option') {
      const text = extractText(child.props?.children);
      const rawValue = child.props?.value !== undefined ? child.props.value : text;
      const value = String(rawValue ?? '');
      items.push({
        type: 'option',
        key: child.key !== null ? String(child.key) : `opt-${items.length}-${value}`,
        value,
        label: text || value,
        disabled: Boolean(child.props?.disabled),
        hidden: Boolean(child.props?.hidden),
        groupLabel,
      });
    }
  });
  return items;
}

const VIEWPORT_PADDING = 8;
const MOBILE_BOTTOM_NAV_CLEARANCE = 76;
const DEFAULT_MAX_PANEL_HEIGHT = 264;

/**
 * Drop-in replacement for native HTML <select> with connected rounded trigger + options panel,
 * rotating chevron, keyboard navigation, type-ahead, outside-click dismissal, and viewport-safe portaling.
 */
export default function RoundedSelect({
  id,
  name,
  value,
  defaultValue = '',
  onChange,
  onBlur,
  onFocus,
  onKeyDown,
  children,
  className = '',
  style,
  disabled = false,
  required = false,
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}) {
  const generatedId = useId();
  const triggerId = id || `ri-select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(String(defaultValue ?? ''));
  const currentValue = isControlled ? String(value ?? '') : internalValue;

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [placement, setPlacement] = useState('bottom');
  const [panelMode, setPanelMode] = useState('connected');
  const [panelStyle, setPanelStyle] = useState(null);

  const isPillBadge = /\bbadge-select\b/.test(className);

  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const optionRefs = useRef([]);
  const typeAheadRef = useRef({ query: '', timer: null });

  const allItems = useMemo(() => collectItems(children), [children]);
  const visibleOptions = useMemo(
    () =>
      allItems.filter(
        (item) =>
          item.type === 'option' &&
          !item.hidden &&
          !(isPillBadge && item.disabled && item.value === '')
      ),
    [allItems, isPillBadge]
  );

  const selectedItem = useMemo(
    () => allItems.find((item) => item.type === 'option' && item.value === currentValue) || null,
    [allItems, currentValue]
  );

  const isPlaceholder = Boolean(
    selectedItem &&
      selectedItem.value === '' &&
      (selectedItem.hidden || selectedItem.disabled)
  );

  const displayText = selectedItem
    ? selectedItem.label
    : visibleOptions[0]?.label || '';

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Close if trigger scrolled completely out of the viewport
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
      setOpen(false);
      return;
    }

    const bottomReserve = vw <= 900 ? MOBILE_BOTTOM_NAV_CLEARANCE : VIEWPORT_PADDING;
    const spaceBelow = Math.max(0, vh - rect.bottom - bottomReserve);
    const spaceAbove = Math.max(0, rect.top - VIEWPORT_PADDING);

    const estimatedContentHeight = Math.min(
      DEFAULT_MAX_PANEL_HEIGHT,
      Math.max(52, allItems.filter((i) => !i.hidden).length * 36 + 12)
    );

    const openUp = spaceBelow < Math.min(estimatedContentHeight, 180) && spaceAbove > spaceBelow;
    const nextPlacement = openUp ? 'top' : 'bottom';
    const availableHeight = openUp ? spaceAbove : spaceBelow;
    const maxListHeight = Math.max(96, Math.min(DEFAULT_MAX_PANEL_HEIGHT, availableHeight - 4));

    const maxWidth = Math.max(120, vw - VIEWPORT_PADDING * 2);
    const shouldFloat = isPillBadge || rect.width < 100;
    const targetWidth = shouldFloat
      ? Math.min(maxWidth, Math.max(rect.width, 132))
      : Math.min(maxWidth, Math.max(rect.width, 0));

    let left = rect.left;
    if (left + targetWidth > vw - VIEWPORT_PADDING) {
      left = Math.max(VIEWPORT_PADDING, vw - VIEWPORT_PADDING - targetWidth);
    }
    if (left < VIEWPORT_PADDING) {
      left = VIEWPORT_PADDING;
    }

    const nextStyle = {
      left: `${Math.round(left)}px`,
      maxWidth: `${Math.round(maxWidth)}px`,
      maxHeight: `${Math.round(maxListHeight)}px`,
    };

    if (shouldFloat) {
      nextStyle.minWidth = `${Math.round(Math.min(maxWidth, Math.max(rect.width, 132)))}px`;
    } else {
      nextStyle.width = `${Math.round(targetWidth)}px`;
    }

    const seamOffset = shouldFloat ? 5 : -1;
    if (nextPlacement === 'bottom') {
      nextStyle.top = `${Math.round(rect.bottom + seamOffset)}px`;
    } else {
      nextStyle.bottom = `${Math.round(vh - rect.top + seamOffset)}px`;
    }

    setPanelMode(shouldFloat ? 'floating' : 'connected');
    setPlacement(nextPlacement);
    setPanelStyle(nextStyle);
  }, [allItems, isPillBadge]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setHighlightedIndex(-1);
  }, []);

  const selectOption = useCallback(
    (option) => {
      if (!option || option.disabled) return;
      if (!isControlled) {
        setInternalValue(option.value);
      }
      if (option.value !== currentValue || !isControlled) {
        const syntheticEvent = {
          target: { value: option.value, name, id: triggerId },
          currentTarget: { value: option.value, name, id: triggerId },
        };
        onChange?.(syntheticEvent);
      }
      closeMenu();
      triggerRef.current?.focus();
    },
    [closeMenu, currentValue, isControlled, name, onChange, triggerId]
  );

  const openMenu = useCallback(() => {
    if (disabled) return;
    const selectedIdx = visibleOptions.findIndex(
      (opt) => opt.value === currentValue && !opt.disabled
    );
    const firstEnabledIdx = visibleOptions.findIndex((opt) => !opt.disabled);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : firstEnabledIdx);
    setOpen(true);
  }, [currentValue, disabled, visibleOptions]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;

    let rafId = 0;
    const scheduleReposition = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => updatePosition());
    };

    function handleOutsidePointerDown(event) {
      const target = event.target;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    }

    function handleEscapeCapture(event) {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        event.preventDefault();
        closeMenu();
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleOutsidePointerDown);
    document.addEventListener('touchstart', handleOutsidePointerDown, { passive: true });
    window.addEventListener('keydown', handleEscapeCapture, true);
    window.addEventListener('scroll', scheduleReposition, true);
    window.addEventListener('resize', scheduleReposition);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handleOutsidePointerDown);
      document.removeEventListener('touchstart', handleOutsidePointerDown);
      window.removeEventListener('keydown', handleEscapeCapture, true);
      window.removeEventListener('scroll', scheduleReposition, true);
      window.removeEventListener('resize', scheduleReposition);
    };
  }, [closeMenu, open, updatePosition]);

  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, open]);

  useEffect(() => {
    if (disabled && open) {
      closeMenu();
    }
  }, [closeMenu, disabled, open]);

  useEffect(() => {
    return () => {
      if (typeAheadRef.current.timer) {
        clearTimeout(typeAheadRef.current.timer);
      }
    };
  }, []);

  function moveHighlight(step) {
    if (visibleOptions.length === 0) return;
    let idx = highlightedIndex;
    for (let i = 0; i < visibleOptions.length; i++) {
      idx = (idx + step + visibleOptions.length) % visibleOptions.length;
      if (!visibleOptions[idx].disabled) {
        setHighlightedIndex(idx);
        return;
      }
    }
  }

  function handleKeyDown(event) {
    if (disabled) return;

    if (event.key === 'Tab') {
      if (open) closeMenu();
      onKeyDown?.(event);
      return;
    }

    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        openMenu();
        return;
      }
      onKeyDown?.(event);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      moveHighlight(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      moveHighlight(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      const first = visibleOptions.findIndex((o) => !o.disabled);
      if (first >= 0) setHighlightedIndex(first);
    } else if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      for (let i = visibleOptions.length - 1; i >= 0; i--) {
        if (!visibleOptions[i].disabled) {
          setHighlightedIndex(i);
          break;
        }
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      const target = visibleOptions[highlightedIndex];
      if (target && !target.disabled) {
        selectOption(target);
      } else {
        closeMenu();
      }
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const store = typeAheadRef.current;
      store.query = `${store.query}${event.key.toLowerCase()}`;
      if (store.timer) clearTimeout(store.timer);
      store.timer = setTimeout(() => {
        store.query = '';
      }, 500);
      const matchIdx = visibleOptions.findIndex(
        (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(store.query)
      );
      if (matchIdx >= 0) {
        setHighlightedIndex(matchIdx);
      }
    }
  }

  let optionRenderIndex = -1;

  const panelMarkup =
    open && panelStyle && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            className={`ri-select-panel is-placement-${placement} is-mode-${panelMode}${
              isPillBadge ? ' is-compact' : ''
            }`}
            style={panelStyle}
          >
            <div
              id={listboxId}
              role="listbox"
              className="ri-select-list"
              aria-labelledby={ariaLabelledBy || (ariaLabel ? undefined : triggerId)}
              aria-label={ariaLabel}
              style={{ maxHeight: panelStyle.maxHeight }}
            >
              {visibleOptions.length === 0 ? (
                <div className="ri-select-empty">No options available</div>
              ) : (
                allItems.map((item) => {
                  if (item.type === 'group') {
                    return (
                      <div key={item.key} className="ri-select-group-label" role="presentation">
                        {item.label}
                      </div>
                    );
                  }
                  if (item.hidden) return null;
                  optionRenderIndex += 1;
                  const idx = optionRenderIndex;
                  const isSelected = item.value === currentValue;
                  const isHighlighted = idx === highlightedIndex;
                  const isDisabledHint = item.disabled && item.value === '';
                  if (isDisabledHint && isPillBadge) {
                    return (
                      <div key={item.key} className="ri-select-hint-label" role="presentation">
                        {item.label}
                      </div>
                    );
                  }
                  return (
                    <button
                      key={item.key}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      disabled={item.disabled}
                      aria-selected={isSelected}
                      aria-disabled={item.disabled || undefined}
                      className={`ri-select-option${isSelected ? ' is-selected' : ''}${
                        isHighlighted ? ' is-highlighted' : ''
                      }${item.disabled ? ' is-disabled' : ''}`}
                      onMouseEnter={() => !item.disabled && setHighlightedIndex(idx)}
                      onMouseDown={(e) => {
                        // Prevent blur before click selects the option
                        e.preventDefault();
                      }}
                      onClick={() => selectOption(item)}
                    >
                      <span className="ri-select-option-label">{item.label}</span>
                      {isSelected && (
                        <span className="ri-select-check" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {name && (
        <input
          type="hidden"
          name={name}
          value={currentValue}
          required={required}
          disabled={disabled}
        />
      )}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        disabled={disabled}
        title={title}
        style={style}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-required={required || undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        className={`ri-select-trigger${className ? ` ${className}` : ''}${
          isPillBadge ? ' is-pill-badge' : ''
        }${
          open ? ` is-open is-placement-${placement} is-mode-${panelMode}` : ''
        }${isPlaceholder ? ' is-placeholder' : ''}${disabled ? ' is-disabled' : ''}`}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        <span className="ri-select-value">{displayText}</span>
        <span className="ri-select-chevron" aria-hidden="true">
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
      {panelMarkup}
    </>
  );
}
