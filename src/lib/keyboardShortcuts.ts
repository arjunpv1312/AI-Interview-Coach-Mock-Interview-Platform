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

export function shouldIgnoreShortcutEvent(
  event: ShortcutKeyEventLike,
  options: { ignoreInputs?: boolean; ignoreModifiers?: boolean } = {}
): boolean {
  const { ignoreInputs = true, ignoreModifiers = true } = options;
  if (event.repeat) return true;
  if (event.isComposing || event.keyCode === 229) return true;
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
