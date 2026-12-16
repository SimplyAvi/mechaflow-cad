import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import { moveFocus } from './keyboard';

/** The tree is one tab stop: arrows move between rows and across to a row's toggle. */
function treeKeys(event: KeyboardEvent<HTMLElement>): void {
  const target = event.target as HTMLElement;
  const row = target.closest('.tree-row');
  const item = row?.querySelector<HTMLElement>('[data-tree-item]');
  if (!item) return;
  if (event.key === 'ArrowRight' && target === item) {
    const toggle = row!.querySelector<HTMLElement>('.tree-toggle');
    if (toggle && toggle !== item) { event.preventDefault(); toggle.focus(); }
  } else if (event.key === 'ArrowLeft') {
    // From a toggle back to its row, and from a datum plane up to the group.
    const parent = target === item ? item.closest('ul')?.parentElement?.querySelector<HTMLElement>(':scope > .tree-heading [data-tree-item]') : item;
    if (parent) { event.preventDefault(); parent.focus(); }
  } else if (target !== item && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    item.focus();
    item.dispatchEvent(new window.KeyboardEvent('keydown', { key: event.key, bubbles: true }));
  } else moveFocus(event, 'vertical', '[data-tree-item]');
}

/** Keyboard behaviour for a list of `.tree-row`s, each with a `data-tree-item` button
 * and optionally a `.tree-toggle`. Tab lands on the last used row, else the current
 * one, else the first. A change of `resetKey` moves that stop back to the current row. */
export function useRovingTree<T extends HTMLElement>(resetKey = '') {
  const ref = useRef<T>(null);
  const lastRow = useRef<HTMLElement | null>(null);
  const rove = () => {
    const items = [...ref.current?.querySelectorAll<HTMLElement>('[data-tree-item]') ?? []];
    const current = lastRow.current && items.includes(lastRow.current) ? lastRow.current
      : items.find(item => item.getAttribute('aria-current') === 'true') ?? items[0];
    for (const item of items) {
      item.tabIndex = item === current ? 0 : -1;
      const toggle = item.closest('.tree-row')!.querySelector<HTMLElement>('.tree-toggle');
      if (toggle && toggle !== item) toggle.tabIndex = item.tabIndex;
    }
  };
  useLayoutEffect(() => { if (!ref.current?.contains(window.document.activeElement)) lastRow.current = null; }, [resetKey]);
  useLayoutEffect(rove);
  return {
    ref,
    onKeyDown: treeKeys,
    onFocus: (event: FocusEvent<T>) => {
      const item = event.target.closest('.tree-row')?.querySelector<HTMLElement>('[data-tree-item]');
      if (!item) return;
      lastRow.current = item;
      rove();
    },
  };
}
