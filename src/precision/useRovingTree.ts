import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import { moveFocus } from './keyboard';

const ACTIONS = '.tree-toggle, .tree-update';

/** The tree is one tab stop: arrows move between rows and across to a row's buttons. */
function treeKeys(event: KeyboardEvent<HTMLElement>): void {
  const target = event.target as HTMLElement;
  const row = target.closest('.tree-row');
  const item = row?.querySelector<HTMLElement>('[data-tree-item]');
  if (!item) return;
  // A row that can list its features opens on Right and closes on Left.
  const expanded = target === item ? item.getAttribute('aria-expanded') : null;
  if ((event.key === 'ArrowRight' && expanded === 'false') || (event.key === 'ArrowLeft' && expanded === 'true')) {
    event.preventDefault();
    row!.querySelector<HTMLElement>('.tree-expander')?.click();
  } else if (event.key === 'ArrowRight' && target === item) {
    const action = [...row!.querySelectorAll<HTMLElement>(ACTIONS)].find(found => found !== item);
    if (action) { event.preventDefault(); action.focus(); }
  } else if (event.key === 'ArrowRight') {
    const actions = [...row!.querySelectorAll<HTMLElement>(ACTIONS)];
    const next = actions[actions.indexOf(target) + 1];
    if (next) { event.preventDefault(); next.focus(); }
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
 * and optionally a `.tree-toggle`
 * and a `.tree-update`. Tab lands on the last used row, else the current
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
      const row = item.closest('.tree-row')!;
      for (const action of [row.querySelector<HTMLElement>('.tree-toggle'), row.querySelector<HTMLElement>('.tree-update')]) {
        if (action && action !== item) action.tabIndex = item.tabIndex;
      }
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
