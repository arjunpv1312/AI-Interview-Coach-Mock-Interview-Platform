import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMatchingShortcutBinding,
  getNextMenuFocusIndex,
  isComposingShortcutEvent,
  isEditableEventTarget,
  isSubmitShortcutEvent,
  shouldIgnoreShortcutEvent,
} from '../src/lib/keyboardShortcuts';

test('isEditableEventTarget detects native form controls, contentEditable, ARIA roles, and ancestors', () => {
  assert.equal(isEditableEventTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableEventTarget({ tagName: 'textarea' }), true);
  assert.equal(isEditableEventTarget({ tagName: 'Select' }), true);
  assert.equal(isEditableEventTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(
    isEditableEventTarget({
      tagName: 'DIV',
      getAttribute: (name: string) => (name === 'role' ? 'textbox' : null),
    }),
    true
  );
  assert.equal(
    isEditableEventTarget({
      tagName: 'DIV',
      getAttribute: (name: string) => (name === 'role' ? 'searchbox' : null),
    }),
    true
  );
  assert.equal(
    isEditableEventTarget({
      tagName: 'DIV',
      getAttribute: (name: string) =>
        name === 'contenteditable' ? 'true' : null,
    }),
    true
  );
  assert.equal(
    isEditableEventTarget({
      tagName: 'SPAN',
      closest: (selector: string) =>
        selector.includes('[role="textbox"]') ? { tagName: 'DIV' } : null,
    }),
    true
  );

  assert.equal(isEditableEventTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableEventTarget(null), false);
  assert.equal(isEditableEventTarget(undefined), false);
});

test('shouldIgnoreShortcutEvent blocks repeat keys, IME compositions, modifiers, and editable fields unless overridden', () => {
  assert.equal(shouldIgnoreShortcutEvent({ key: 'd', repeat: true }), true);
  assert.equal(shouldIgnoreShortcutEvent({ key: 'd', isComposing: true }), true);
  assert.equal(shouldIgnoreShortcutEvent({ key: 'd', keyCode: 229 }), true);
  assert.equal(shouldIgnoreShortcutEvent({ key: 'd', ctrlKey: true }), true);
  assert.equal(shouldIgnoreShortcutEvent({ key: 'd', metaKey: true }), true);
  assert.equal(shouldIgnoreShortcutEvent({ key: 'd', altKey: true }), true);
  assert.equal(
    shouldIgnoreShortcutEvent({ key: 'd', target: { tagName: 'INPUT' } }),
    true
  );

  assert.equal(
    shouldIgnoreShortcutEvent(
      { key: 'Escape', target: { tagName: 'INPUT' } },
      { ignoreInputs: false }
    ),
    false
  );
  assert.equal(
    shouldIgnoreShortcutEvent(
      { key: 'Enter', ctrlKey: true },
      { ignoreModifiers: false }
    ),
    false
  );
  assert.equal(
    shouldIgnoreShortcutEvent({
      key: 'd',
      shiftKey: false,
      target: { tagName: 'BUTTON' },
    }),
    false
  );
});

test('findMatchingShortcutBinding matches case-insensitively and enforces optional shiftKey constraints', () => {
  const bindings = [
    { key: 'd', id: 'dash' },
    { key: '?', shiftKey: true, id: 'help' },
    { key: 'k', shiftKey: false, id: 'plain-k' },
  ];

  assert.equal(
    findMatchingShortcutBinding(bindings, { key: 'D' })?.id,
    'dash'
  );
  assert.equal(
    findMatchingShortcutBinding(bindings, { key: '?', shiftKey: true })?.id,
    'help'
  );
  assert.equal(
    findMatchingShortcutBinding(bindings, { key: '?', shiftKey: false }),
    undefined
  );
  assert.equal(
    findMatchingShortcutBinding(bindings, { key: 'k', shiftKey: true }),
    undefined
  );
  assert.equal(
    findMatchingShortcutBinding(bindings, { key: 'k', shiftKey: false })?.id,
    'plain-k'
  );
  assert.equal(findMatchingShortcutBinding(bindings, { key: '' }), undefined);
});

test('getNextMenuFocusIndex handles roving menu keys, wrap-around, bounds, and invalid inputs', () => {
  assert.equal(getNextMenuFocusIndex(0, 'ArrowDown', 6), 1);
  assert.equal(getNextMenuFocusIndex(5, 'ArrowDown', 6), 0);
  assert.equal(getNextMenuFocusIndex(0, 'ArrowUp', 6), 5);
  assert.equal(getNextMenuFocusIndex(2, 'ArrowUp', 6), 1);
  assert.equal(getNextMenuFocusIndex(3, 'Home', 6), 0);
  assert.equal(getNextMenuFocusIndex(1, 'End', 6), 5);
  assert.equal(getNextMenuFocusIndex(-1, 'ArrowDown', 4), 0);
  assert.equal(getNextMenuFocusIndex(99, 'ArrowDown', 4), 0);
  assert.equal(getNextMenuFocusIndex(-1, 'ArrowUp', 4), 3);
  assert.equal(getNextMenuFocusIndex(99, 'ArrowUp', 4), 3);
  assert.equal(getNextMenuFocusIndex(0, 'ArrowDown', 0), null);
  assert.equal(getNextMenuFocusIndex(0, 'ArrowDown', -3), null);
  assert.equal(getNextMenuFocusIndex(0, 'ArrowDown', Number.NaN), null);
  assert.equal(getNextMenuFocusIndex(1, 'Enter', 6), null);
  assert.equal(getNextMenuFocusIndex(1, 'Tab', 6), null);
});

test('isComposingShortcutEvent and isSubmitShortcutEvent guard live Ctrl/Cmd+Enter submission', () => {
  assert.equal(isComposingShortcutEvent({ isComposing: true }), true);
  assert.equal(isComposingShortcutEvent({ keyCode: 229 }), true);
  assert.equal(isComposingShortcutEvent({ isComposing: false, keyCode: 13 }), false);

  assert.equal(isSubmitShortcutEvent({ key: 'Enter', ctrlKey: true }), true);
  assert.equal(isSubmitShortcutEvent({ key: 'Enter', metaKey: true }), true);
  assert.equal(isSubmitShortcutEvent({ key: 'Enter' }), false);
  assert.equal(
    isSubmitShortcutEvent({ key: 'Enter', ctrlKey: true, isComposing: true }),
    false
  );
  assert.equal(
    isSubmitShortcutEvent({ key: 'Enter', metaKey: true, keyCode: 229 }),
    false
  );
  assert.equal(
    isSubmitShortcutEvent({ key: 'Enter', ctrlKey: true, repeat: true }),
    false
  );
  assert.equal(
    isSubmitShortcutEvent({ key: 'Enter', ctrlKey: true, altKey: true }),
    false
  );
  assert.equal(isSubmitShortcutEvent({ key: 'a', ctrlKey: true }), false);
});

