import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

export interface ComponentMenuProps {
  /** The component the menu is for. */
  name: string;
  anchored: boolean;
  /** Why Anchor cannot be done now, or null. */
  anchorProblem: string | null;
  /** Where it opens, in window pixels. */
  at: { x: number; y: number };
  onAnchor: () => void;
  onMate: () => void;
  onClose: () => void;
}

/** What can be done to a part from the part itself: a small menu at the pointer, or at the part for the keyboard. */
export function ComponentMenu({ name, anchored, anchorProblem, at, onAnchor, onMate, onClose }: ComponentMenuProps) {
  const root = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState(at);

  // Open where asked, but never off the window.
  useLayoutEffect(() => {
    const box = root.current!.getBoundingClientRect();
    setPlaced({
      x: Math.max(4, Math.min(at.x, window.innerWidth - box.width - 4)),
      y: Math.max(4, Math.min(at.y, window.innerHeight - box.height - 4)),
    });
    root.current!.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [at]);

  useEffect(() => {
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) onClose(); };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...root.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      items[event.key === 'Home' ? 0 : items.length - 1].focus();
    }
  };
  const choose = (action: () => void) => () => { onClose(); action(); };

  return <div ref={root} className="component-menu" role="menu" aria-label={name} style={{ left: placed.x, top: placed.y }} onKeyDown={keys}>
    <p className="component-menu-title" aria-hidden="true">{name}</p>
    <button type="button" role="menuitem" disabled={Boolean(anchorProblem) && !anchored} title={anchorProblem ?? undefined} onClick={choose(onAnchor)}>
      {anchored ? 'Unanchor' : 'Anchor'}
      <span>{anchored ? 'Let it move again' : 'Keep it from moving'}</span>
    </button>
    <button type="button" role="menuitem" onClick={choose(onMate)}>
      Mate…
      <span>Click a face, hole or edge on it, then another</span>
    </button>
  </div>;
}
