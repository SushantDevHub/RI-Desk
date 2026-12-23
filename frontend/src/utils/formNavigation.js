const FOCUSABLE_FIELD_SELECTOR = [
  'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([disabled]):not([readonly])',
  'select:not([disabled])',
  'button[role="combobox"]:not([disabled])',
  'textarea:not([disabled]):not([readonly])',
].join(', ');

const IGNORED_INPUT_TYPES = new Set([
  'hidden',
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'file',
]);

function isElementVisible(element) {
  if (!element) return false;
  if (typeof element.closest === 'function' && element.closest('[hidden], [aria-hidden="true"]')) {
    return false;
  }
  const hasLayoutBox =
    element.offsetParent !== null ||
    (typeof element.getClientRects === 'function' && element.getClientRects().length > 0);
  if (!hasLayoutBox) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
  }
  return true;
}

function isEditableField(element) {
  if (!element || typeof element.tagName !== 'string' || element.disabled) {
    return false;
  }
  const tagName = element.tagName.toUpperCase();
  if (tagName === 'SELECT') return true;
  if (tagName === 'BUTTON' && element.getAttribute?.('role') === 'combobox') return true;
  if (tagName === 'TEXTAREA') return !element.readOnly;
  if (tagName === 'INPUT') {
    const inputType = String(element.type || 'text').toLowerCase();
    return !IGNORED_INPUT_TYPES.has(inputType) && !element.readOnly;
  }
  return false;
}

/**
 * Returns ordered, visible, editable form fields inside a <form> element.
 * Excludes buttons, checkboxes, radios, file inputs, hidden, disabled, and readonly fields.
 */
export function getFocusableFormFields(form) {
  if (!form || typeof form.querySelectorAll !== 'function') {
    return [];
  }
  return Array.from(form.querySelectorAll(FOCUSABLE_FIELD_SELECTOR)).filter(
    (element) => isEditableField(element) && isElementVisible(element)
  );
}

/**
 * Moves focus to the next editable field when Enter is pressed inside an <input> or <select>.
 * Leaves <textarea>, buttons, modified Enter chords, and already-prevented events untouched.
 * When pressed on the final field, allows normal form submission.
 */
export function handleFormEnterKeyDown(event) {
  if (!event || event.key !== 'Enter' || event.defaultPrevented) {
    return;
  }
  if (
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.isComposing ||
    event.nativeEvent?.isComposing
  ) {
    return;
  }

  const form = event.currentTarget;
  const target = event.target;
  if (!form || !target || typeof target.tagName !== 'string') {
    return;
  }

  const tagName = target.tagName.toUpperCase();
  const inputType = tagName === 'INPUT' ? String(target.type || 'text').toLowerCase() : '';
  const isNavigableInput = tagName === 'INPUT' && !IGNORED_INPUT_TYPES.has(inputType);
  const isNavigableSelect =
    tagName === 'SELECT' ||
    (tagName === 'BUTTON' && target.getAttribute?.('role') === 'combobox');

  if (!isNavigableInput && !isNavigableSelect) {
    return;
  }

  const fields = getFocusableFormFields(form);
  const currentIndex = fields.indexOf(target);
  if (currentIndex === -1) {
    return;
  }

  if (currentIndex < fields.length - 1) {
    event.preventDefault();
    const nextField = fields[currentIndex + 1];
    if (nextField && typeof nextField.focus === 'function') {
      nextField.focus();
    }
    return;
  }

  if (isNavigableSelect && typeof form.requestSubmit === 'function') {
    event.preventDefault();
    form.requestSubmit();
  }
}

/**
 * Opens the native browser calendar/picker when clicking anywhere inside a date, week, or month input.
 */
export function openInputCalendarPicker(event) {
  const input = event?.currentTarget;
  if (!input || input.disabled || typeof input.showPicker !== 'function') {
    return;
  }
  try {
    input.showPicker();
  } catch {
    // Ignore browsers that block showPicker when unsupported or already open
  }
}
