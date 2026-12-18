/* The part in hand: what it is, how to turn it, exactly where it is, and the ways to put it down. */
import { useState } from 'react';
import type { AuthoringUnit } from '../types';
import { fieldValue } from '../units/units';
import { typedLength } from '../units/typedLength';
import type { Vec3 } from './model';
import type { Axis } from './placement';
import type { Carried } from './usePlacement';

const axes: Axis[] = ['x', 'y', 'z'];

/** A quarter of a circle with an arrow head: the turn itself, round the axis named beside it. */
const TurnGlyph = () => <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
  <path d="M3 9a5 5 0 1 0 5-5" /><path d="M10 1.5 7.5 4 10 6.5" />
</svg>;

interface Props {
  carried: Carried;
  unit: AuthoringUnit;
  onTurn: (axis: Axis, quarters: 1 | -1) => void;
  onMove: (positionMm: Vec3) => void;
  onPlace: () => void;
  onOrigin: () => void;
  onCancel: () => void;
}

export function PlacementBar({ carried, unit, onTurn, onMove, onPlace, onOrigin, onCancel }: Props) {
  const { name, number, total, positionMm } = carried;
  /** What is being typed in a position field, until it is left. */
  const [draft, setDraft] = useState<{ key: string; index: number; text: string } | null>(null);
  const typing = draft && draft.key === carried.key ? draft : null;
  const wrong = typing !== null && !Number.isFinite(typedLength(typing.text, unit));
  const type = (index: number, text: string) => {
    setDraft({ key: carried.key, index, text });
    const value = typedLength(text, unit);
    if (!Number.isFinite(value) || Math.abs(value) > 1e6) return;
    const [x, y, z] = positionMm.map((old, i) => i === index ? value : old);
    onMove([x, y, z]);
  };

  return <section className="placement-bar" aria-label={`Placing ${name}`} data-workspace-overlay="true">
    <p className="placement-what"><span>Placing</span> <strong title={name}>{name}</strong>{total > 1 && <span className="placement-count"> {number} of {total}</span>}</p>
    <div className="placement-turns" role="group" aria-label="Turn a quarter">
      {axes.map(axis => <button key={axis} type="button" className={`placement-turn is-${axis}`} aria-label={`Turn about ${axis.toUpperCase()}`}
        title={`A quarter turn about ${axis.toUpperCase()}. Shift turns it back.`} onClick={event => onTurn(axis, event.shiftKey ? -1 : 1)}>
        <TurnGlyph />{axis.toUpperCase()}
      </button>)}
    </div>
    <div className="placement-at" role="group" aria-label={`Position in ${unit}`}>
      {axes.map((axis, index) => <label key={axis}>
        <span>{axis.toUpperCase()}</span>
        <input type="text" inputMode="decimal" name={`place-${axis}`} autoComplete="off"
          value={typing?.index === index ? typing.text : fieldValue('length', positionMm[index], 'metric', unit)}
          aria-invalid={typing?.index === index && wrong || undefined}
          onFocus={event => event.target.select()}
          onChange={event => type(index, event.target.value)}
          onBlur={() => setDraft(null)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (!wrong) onPlace();
          }} />
      </label>)}
      <span className="placement-unit" aria-hidden="true">{unit}</span>
    </div>
    <div className="placement-actions">
      <button type="button" className="is-primary" disabled={wrong} onClick={onPlace}>Place</button>
      <button type="button" onClick={onOrigin}>At origin<kbd aria-hidden="true">Esc</kbd></button>
      <button type="button" className="placement-cancel" aria-label="Don’t insert" title="Don’t insert (Delete)" onClick={onCancel}>×</button>
    </div>
  </section>;
}
