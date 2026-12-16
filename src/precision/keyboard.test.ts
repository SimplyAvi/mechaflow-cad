import { describe, expect, it } from 'vitest';
import { ariaShortcut, isTextEntry, matchesShortcut, shortcutText } from './keyboard';

const press = (key: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, ...init });

describe('shortcuts', () => {
  it('takes Command or Control for mod, and tells undo from redo by Shift', () => {
    const undo = { key: 'z', mod: true }, redo = { key: 'z', mod: true, shift: true };
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      expect(matchesShortcut(press('z', modifier), undo)).toBe(true);
      expect(matchesShortcut(press('Z', { ...modifier, shiftKey: true }), redo)).toBe(true);
      expect(matchesShortcut(press('Z', { ...modifier, shiftKey: true }), undo)).toBe(false);
    }
    expect(matchesShortcut(press('z'), undo)).toBe(false);
    expect(matchesShortcut(press('z', { ctrlKey: true, altKey: true }), undo)).toBe(false);
  });

  it('keeps a plain letter apart from its modified forms, and accepts symbols with Shift', () => {
    expect(matchesShortcut(press('e'), { key: 'e' })).toBe(true);
    expect(matchesShortcut(press('e', { ctrlKey: true }), { key: 'e' })).toBe(false);
    expect(matchesShortcut(press('F', { shiftKey: true }), { key: 'f' })).toBe(false);
    expect(matchesShortcut(press('?', { shiftKey: true }), { key: '?' })).toBe(true);
    expect(matchesShortcut(press('Enter'), { key: 'Enter' })).toBe(true);
  });

  it('writes a shortcut the way each platform does', () => {
    expect(shortcutText({ key: 'z', mod: true, shift: true }, true)).toBe('⇧⌘Z');
    expect(shortcutText({ key: 'z', mod: true, shift: true }, false)).toBe('Ctrl+Shift+Z');
    expect(shortcutText({ key: 'Escape' }, false)).toBe('Esc');
    expect(ariaShortcut({ key: 's', mod: true }, true)).toBe('Meta+S');
  });

  it('knows which fields are being typed into', () => {
    const field = (type: string) => Object.assign(document.createElement('input'), { type });
    expect(isTextEntry(field('text'))).toBe(true);
    expect(isTextEntry(document.createElement('textarea'))).toBe(true);
    expect(isTextEntry(field('checkbox'))).toBe(false);
    expect(isTextEntry(document.createElement('select'))).toBe(false);
    expect(isTextEntry(document.body)).toBe(false);
  });
});
