import { useEffect, useRef } from 'react';
import {
  findMatchingShortcutBinding,
  shouldIgnoreShortcutEvent,
} from '../lib/keyboardShortcuts';

interface UseKeyPressOptions {
  enabled?: boolean;
  ignoreInputs?: boolean;
  ignoreModifiers?: boolean;
  preventDefault?: boolean;
}

interface ShortcutBinding {
  key: string;
  label: string;
  description: string;
  handler: (event: KeyboardEvent) => void;
  shiftKey?: boolean;
}

/**
 * Listens for one or more key presses globally while safely ignoring
 * text inputs, editable regions, IME compositions, and system modifier chords.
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

  const normalizedKeys = (Array.isArray(targetKeys) ? targetKeys : [targetKeys])
    .filter((k): k is string => typeof k === 'string' && k.length > 0)
    .map((k) => k.toLowerCase());
  const normalizedKeysRef = useRef(normalizedKeys);
  normalizedKeysRef.current = normalizedKeys;
  const keysSignature = normalizedKeys.join('|');

  useEffect(() => {
    if (!enabled || !keysSignature || typeof window === 'undefined') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        !event ||
        event.defaultPrevented ||
        typeof event.key !== 'string' ||
        !event.key
      ) {
        return;
      }
      if (shouldIgnoreShortcutEvent(event, { ignoreInputs, ignoreModifiers })) {
        return;
      }

      const pressed = event.key.toLowerCase();
      if (normalizedKeysRef.current.includes(pressed)) {
        if (preventDefault) {
          event.preventDefault();
        }
        if (typeof callbackRef.current === 'function') {
          callbackRef.current(event);
        }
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
    if (!enabled || typeof window === 'undefined') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        !event ||
        event.defaultPrevented ||
        typeof event.key !== 'string' ||
        !event.key
      ) {
        return;
      }
      if (shouldIgnoreShortcutEvent(event, { ignoreInputs, ignoreModifiers })) {
        return;
      }
      if (!Array.isArray(bindingsRef.current) || bindingsRef.current.length === 0) {
        return;
      }

      const match = findMatchingShortcutBinding(bindingsRef.current, event);
      if (!match || typeof match.handler !== 'function') return;
      if (preventDefault) {
        event.preventDefault();
      }
      match.handler(event);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, ignoreInputs, ignoreModifiers, preventDefault]);
}
