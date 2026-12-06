import { useEffect, useRef } from 'react';

export interface UseKeyPressOptions {
  enabled?: boolean;
  ignoreInputs?: boolean;
  ignoreModifiers?: boolean;
  preventDefault?: boolean;
}

export interface ShortcutBinding {
  key: string;
  label: string;
  description: string;
  handler: (event: KeyboardEvent) => void;
  shiftKey?: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

function hasSystemModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/**
 * Listens for one or more key presses globally while safely ignoring
 * text inputs, editable regions, and system modifier chords.
 */
export function useKeyPress(
  targetKeys: string | string[],
  callback: (event: KeyboardEvent) => void,
  options: UseKeyPressOptions = {}
): void {
  const {
    enabled = true,
    ignoreInputs = true,
    ignoreModifiers = true,
    preventDefault = false,
  } = options;

  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  const normalizedKeys = Array.isArray(targetKeys)
    ? targetKeys.map((k) => k.toLowerCase())
    : [targetKeys.toLowerCase()];
  const keysSignature = normalizedKeys.join('|');

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (ignoreModifiers && hasSystemModifier(event)) return;
      if (ignoreInputs && isEditableTarget(event.target)) return;

      const pressed = event.key.toLowerCase();
      if (normalizedKeys.includes(pressed)) {
        if (preventDefault) {
          event.preventDefault();
        }
        callbackRef.current(event);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, ignoreInputs, ignoreModifiers, preventDefault, keysSignature]);
}

/**
 * Global declarative keyboard shortcut manager backed by a single window listener.
 */
export function useGlobalShortcuts(
  bindings: ShortcutBinding[],
  options: UseKeyPressOptions = {}
): void {
  const {
    enabled = true,
    ignoreInputs = true,
    ignoreModifiers = true,
    preventDefault = true,
  } = options;

  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (ignoreModifiers && hasSystemModifier(event)) return;
      if (ignoreInputs && isEditableTarget(event.target)) return;

      const pressed = event.key.toLowerCase();
      const match = bindingsRef.current.find((binding) => {
        if (binding.key.toLowerCase() !== pressed) return false;
        if (binding.shiftKey !== undefined && binding.shiftKey !== event.shiftKey) {
          return false;
        }
        return true;
      });

      if (!match) return;
      if (preventDefault) {
        event.preventDefault();
      }
      match.handler(event);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, ignoreInputs, ignoreModifiers, preventDefault]);
}
