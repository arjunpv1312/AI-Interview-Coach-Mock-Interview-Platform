export interface ShortcutKeyEventLike {
  key?: string;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: unknown;
}

export interface ShortcutBindingCandidate {
  key: string;
  shiftKey?: boolean;
}

interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

const EDITABLE_TAGS = new Set(['input', 'textarea', 'select']);
const EDITABLE_ROLES = new Set(['textbox', 'searchbox', 'combobox']);

export function isEditableEventTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as EditableTargetLike;
  const tag = typeof el.tagName === 'string' ? el.tagName.toLowerCase() : '';
  if (EDITABLE_TAGS.has(tag)) {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  if (typeof el.getAttribute === 'function') {
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (EDITABLE_ROLES.has(role)) {
      return true;
    }
    const contentEditableAttr = (el.getAttribute('contenteditable') || '').toLowerCase();
    if (contentEditableAttr === 'true' || contentEditableAttr === '') {
      // Only treat empty contenteditable="" as editable when attribute is explicitly present
      if (contentEditableAttr === 'true') return true;
    }
  }
  if (typeof el.closest === 'function') {
    return Boolean(
      el.closest('[contenteditable="true"], [role="textbox"], [role="searchbox"]')
    );
  }
  return false;
}

export function hasSystemModifierKey(event: ShortcutKeyEventLike): boolean {
  return Boolean(event.ctrlKey || event.metaKey || event.altKey);
}

export function isComposingShortcutEvent(event: ShortcutKeyEventLike): boolean {
  return Boolean(event.isComposing || event.keyCode === 229);
}

export function isSubmitShortcutEvent(event: ShortcutKeyEventLike): boolean {
  if (event.repeat) return false;
  if (isComposingShortcutEvent(event)) return false;
  if (event.altKey) return false;
  return Boolean((event.ctrlKey || event.metaKey) && event.key === 'Enter');
}

export function shouldIgnoreShortcutEvent(
  event: ShortcutKeyEventLike,
  options: { ignoreInputs?: boolean; ignoreModifiers?: boolean } = {}
): boolean {
  const { ignoreInputs = true, ignoreModifiers = true } = options;
  if (event.repeat) return true;
  if (isComposingShortcutEvent(event)) return true;
  if (ignoreModifiers && hasSystemModifierKey(event)) return true;
  if (ignoreInputs && isEditableEventTarget(event.target)) return true;
  return false;
}

export function findMatchingShortcutBinding<T extends ShortcutBindingCandidate>(
  bindings: readonly T[],
  event: ShortcutKeyEventLike
): T | undefined {
  if (typeof event.key !== 'string' || !event.key) return undefined;
  const pressed = event.key.toLowerCase();
  return bindings.find((binding) => {
    if (binding.key.toLowerCase() !== pressed) return false;
    if (
      binding.shiftKey !== undefined &&
      binding.shiftKey !== Boolean(event.shiftKey)
    ) {
      return false;
    }
    return true;
  });
}

export function getNextMenuFocusIndex(
  currentIndex: number,
  key: string,
  total: number
): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  const count = Math.floor(total);
  if (count <= 0) return null;

  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;

  if (key === 'ArrowDown') {
    if (currentIndex < 0 || currentIndex >= count) return 0;
    return (currentIndex + 1) % count;
  }
  if (key === 'ArrowUp') {
    if (currentIndex < 0 || currentIndex >= count) return count - 1;
    return (currentIndex - 1 + count) % count;
  }

  return null;
}

