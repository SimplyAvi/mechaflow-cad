import type { KeyboardEvent } from 'react';

/** Arrow-key movement between the buttons of a ribbon or tree. Tab still visits them all. */
export function moveFocus(event: KeyboardEvent<HTMLElement>, axis: 'horizontal' | 'vertical', selector: string): void {
  const [back, forward] = axis === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  if (![back, forward, 'Home', 'End'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as HTMLElement;
  if (!target.matches(selector)) return; // a select or text field keeps its arrows
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const index = items.indexOf(target);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (index + (event.key === forward ? 1 : -1) + items.length) % items.length;
  event.preventDefault();
  items[next].focus();
}
