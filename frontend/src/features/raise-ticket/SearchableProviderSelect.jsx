import { useEffect, useId, useRef, useState } from 'react';

export default function SearchableProviderSelect({
  id,
  label,
  placeholder = 'Search providers...',
  options = [],
  value = '',
  onChange,
  error = '',
  disabled = false,
  required = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef(null);
  const listboxRef = useRef(null);
  const inputRef = useRef(null);
  const generatedId = useId();
  const fieldId = id || `provider-select-${generatedId}`;
  const labelId = `${fieldId}-label`;
  const filteredOptions = options.filter((option) =>
    String(option).toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  useEffect(() => {
    if (!isOpen) return undefined;

    function handleOutsideClick(event) {
      if (!containerRef.current?.contains(event.target)) setIsOpen(false);
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    inputRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isOpen]);

  function selectOption(option) {
    onChange(option);
    setIsOpen(false);
    setSearchQuery('');
    setHighlightedIndex(-1);
  }

  function handleKeyDown(event) {
    if (disabled) return;

    if (!isOpen) {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(true);
        setHighlightedIndex(filteredOptions.length ? 0 : -1);
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
    } else if (event.key === 'ArrowDown' && filteredOptions.length) {
      event.preventDefault();
      event.stopPropagation();
      setHighlightedIndex((current) => (current + 1) % filteredOptions.length);
    } else if (event.key === 'ArrowUp' && filteredOptions.length) {
      event.preventDefault();
      event.stopPropagation();
      setHighlightedIndex((current) =>
        current <= 0 ? filteredOptions.length - 1 : current - 1
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (filteredOptions.length) {
        const targetIndex = highlightedIndex >= 0 && highlightedIndex < filteredOptions.length ? highlightedIndex : 0;
        selectOption(filteredOptions[targetIndex]);
      }
    }
  }

  useEffect(() => {
    if (highlightedIndex < 0 || !listboxRef.current) return;
    listboxRef.current
      .querySelectorAll('[role="option"]')
      [highlightedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex]);

  return (
    <div
      ref={containerRef}
      className={`rt-field rt-combobox-container ${disabled ? 'rt-combobox-disabled' : ''}`}
      onKeyDown={handleKeyDown}
    >
      <label id={labelId} className="rt-label" htmlFor={fieldId}>
        {label} {required && <span className="rt-req">*</span>}
      </label>
      <button
        id={fieldId}
        type="button"
        className={`rt-combobox-trigger ${value ? 'has-value' : 'is-empty'} ${
          error ? 'rt-input-error' : ''
        } ${isOpen ? 'is-active' : ''}`}
        onClick={() => !disabled && setIsOpen((open) => !open)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={labelId}
      >
        <span className="rt-combobox-value-text">
          {value || <span className="rt-combobox-placeholder">{placeholder}</span>}
        </span>
        <span className="rt-combobox-chevron" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>
      {isOpen && (
        <div className="rt-combobox-dropdown">
          <div className="rt-combobox-search-wrap">
            <input
              ref={inputRef}
              type="search"
              className="rt-combobox-search-input"
              placeholder={placeholder}
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setHighlightedIndex(0);
              }}
              aria-label={`Search ${label}`}
            />
          </div>
          <div
            ref={listboxRef}
            className="rt-combobox-list"
            role="listbox"
            aria-labelledby={labelId}
          >
            {filteredOptions.length ? (
              filteredOptions.map((option, index) => (
                <div
                  key={option}
                  role="option"
                  aria-selected={value === option}
                  className={`rt-combobox-option ${
                    value === option ? 'is-selected' : ''
                  } ${highlightedIndex === index ? 'is-highlighted' : ''} ${
                    option === 'Other' ? 'is-other-option' : ''
                  }`}
                  onClick={() => selectOption(option)}
                  onMouseEnter={() => setHighlightedIndex(index)}
                >
                  {option === 'Other' ? 'Other (Specify below)' : option}
                  {value === option && <span aria-hidden="true">✓</span>}
                </div>
              ))
            ) : (
              <div className="rt-combobox-empty" role="status">
                No providers found.
              </div>
            )}
          </div>
        </div>
      )}
      {error && <span className="rt-field-err-text">{error}</span>}
    </div>
  );
}
