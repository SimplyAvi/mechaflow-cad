import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';

/** Arrow-key movement between the items of a toolbar or tree. */
export function moveFocus(event: KeyboardEvent<HTMLElement>, axis: 'horizontal' | 'vertical', selector: string): void {
  const [back, forward] = axis === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  if (![back, forward, 'Home', 'End'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as HTMLElement;
  if (!target.matches(selector)) return; // a text field keeps its arrows
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)].filter(item => !item.matches(':disabled'));
  const index = items.indexOf(target);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (index + (event.key === forward ? 1 : -1) + items.length) % items.length;
  event.preventDefault();
  items[next].focus();
}

/** A toolbar is one tab stop: Tab enters on the last used item, arrows move inside. */
export function useToolbar<T extends HTMLElement>(selector: string) {
  const ref = useRef<T>(null);
  const last = useRef<HTMLElement | null>(null);
  const apply = () => {
    const items = [...ref.current?.querySelectorAll<HTMLElement>(selector) ?? []];
    const enabled = items.filter(item => !item.matches(':disabled'));
    const current = last.current && enabled.includes(last.current) ? last.current : enabled[0];
    for (const item of items) item.tabIndex = item === current ? 0 : -1;
  };
  useLayoutEffect(apply);
  return {
    ref,
    onKeyDown: (event: KeyboardEvent<T>) => moveFocus(event, 'horizontal', selector),
    onFocus: (event: FocusEvent<T>) => {
      if (!(event.target as HTMLElement).matches(selector)) return;
      last.current = event.target;
      apply();
    },
  };
}

export interface Shortcut {
  /** `KeyboardEvent.key`; letters in lower case. */
  key: string;
  /** Command on macOS, Control elsewhere. */
  mod?: boolean;
  shift?: boolean;
  /** Only when the viewport or nothing has focus, so buttons keep their own Enter. */
  viewport?: boolean;
}

const onMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');

export function matchesShortcut(event: globalThis.KeyboardEvent, shortcut: Shortcut): boolean {
  if (event.altKey || (event.metaKey || event.ctrlKey) !== Boolean(shortcut.mod)) return false;
  // A symbol such as "?" already says whether Shift was held.
  const symbol = shortcut.key.length === 1 && !/[a-z0-9]/.test(shortcut.key);
  if (!symbol && event.shiftKey !== Boolean(shortcut.shift)) return false;
  return (event.key.length === 1 ? event.key.toLowerCase() : event.key) === shortcut.key;
}

const keyNames: Record<string, string> = { Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Escape: 'Esc' };

export function shortcutText({ key, mod, shift }: Shortcut, mac = onMac): string {
  const name = keyNames[key] ?? key.toUpperCase();
  if (mac) return `${shift ? '⇧' : ''}${mod ? '⌘' : ''}${name}`;
  return [mod && 'Ctrl', shift && 'Shift', name].filter(Boolean).join('+');
}

/** The `aria-keyshortcuts` form. */
export const ariaShortcut = ({ key, mod, shift }: Shortcut, mac = onMac): string =>
  [mod && (mac ? 'Meta' : 'Control'), shift && 'Shift', key.length === 1 ? key.toUpperCase() : key].filter(Boolean).join('+');

/** A field that is being typed into keeps its letters and its own undo. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file'].includes(target.type);
}
