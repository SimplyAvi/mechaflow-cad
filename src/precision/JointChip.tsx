import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { lengthText } from './useModeling';
import type { Assembling } from './useAssembly';
import type { AuthoringUnit } from '../types';

/** How far from the pointer the chip opens, so it does not cover what was just joined. */
const OFFSET_PX = 16;

/** The joint just made, at the pointer: what it is, what else it could be, and how far it may go. */
export function JointChip({ assembling, onUndo, onClose }: { assembling: Assembling; onUndo: () => void; onClose: () => void }) {
  const joined = assembling.joined!;
  const root = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null);
  const at = joined.at;

  // Beside the pointer, but inside the view; in the middle of its top when no pointer made it.
  useLayoutEffect(() => {
    const box = root.current!, view = box.parentElement!;
    const room = { x: view.clientWidth - box.offsetWidth - 8, y: view.clientHeight - box.offsetHeight - 8 };
    const wanted = at ? { x: at.x + OFFSET_PX, y: at.y + OFFSET_PX } : { x: room.x / 2, y: 10 };
    setPlaced({ left: Math.max(8, Math.min(wanted.x, room.x)), top: Math.max(8, Math.min(wanted.y, room.y)) });
  }, [at, joined.text]);

  // The keyboard starts on the joint that was inferred, once the chip can be seen: a browser will not focus what is hidden.
  const shown = placed !== null;
  useEffect(() => {
    if (shown) root.current!.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, [joined.mateId, shown]);

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const radios = [...root.current!.querySelectorAll<HTMLElement>('[role="radio"]')];
    const current = radios.indexOf(event.target as HTMLElement);
    if (!step || current < 0) return;
    event.preventDefault();
    const next = (current + step + radios.length) % radios.length;
    radios[next].focus();
    assembling.chooseJoint(joined.choices[next].choice);
  };

  return <div ref={root} className="joint-chip" data-workspace-overlay="true" role="group" aria-label="Joint" onKeyDown={keys}
    style={placed ?? { visibility: 'hidden' }}>
    <p className="joint-chip-text" role="status">{joined.text}</p>
    <div className="joint-chip-choices" role="radiogroup" aria-label="Joint type">
      {joined.choices.map(({ choice, label }) => <button key={choice} type="button" role="radio" aria-checked={choice === joined.choice}
        tabIndex={choice === joined.choice ? 0 : -1} onClick={() => assembling.chooseJoint(choice)}>{label}</button>)}
    </div>
    <p className="joint-chip-hint">{joined.hint}</p>
    <div className="joint-chip-actions">
      {joined.canRange && <button type="button" onClick={() => assembling.startRange(joined.mateId)}>Set range by dragging</button>}
      <button type="button" onClick={onUndo}>Undo</button>
      <button type="button" onClick={onClose}>Done</button>
    </div>
  </div>;
}

/** What to drag next while a range is set, and the range once it is. */
export function RangeBar({ assembling, units, onClose }: { assembling: Assembling; units: AuthoringUnit; onClose: () => void }) {
  const range = assembling.ranging!;
  const value = (stop: number) => range.dof === 'rz'
    ? `${Math.round(stop * 1800 / Math.PI) / 10 || 0}°`
    : `${lengthText(Math.round(stop * 1000) / 1000 || 0, units)} ${units}`;
  const [first, second] = range.stops;
  const done = range.stops.length > 1;
  const text = range.free ? `${range.mateName} turns freely: the stops are a full turn or more apart.`
    : done ? `${range.mateName} goes from ${value(Math.min(first, second))} to ${value(Math.max(first, second))}.`
      + (range.moved === undefined ? '' : ` ${range.partName} moved to the nearer stop at ${value(range.moved)}.`)
    : range.stops.length ? `One stop at ${value(first)}. Now drag ${range.partName} to the other end stop.`
      : `Drag ${range.partName} to one end stop and let go.`;
  return <div className="range-bar" data-workspace-overlay="true" role="group" aria-label="Joint range">
    <p role="status">{range.problem ?? text}</p>
    {done && <button type="button" onClick={() => assembling.startRange(range.mateId)}>Set again</button>}
    <button type="button" onClick={onClose}>{done ? 'Done' : 'Cancel'}</button>
  </div>;
}
