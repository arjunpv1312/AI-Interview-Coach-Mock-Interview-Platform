import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMatchingShortcutBinding,
  isEditableEventTarget,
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
