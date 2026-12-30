/* The parts of a standard's panel that read the same for every standard: the step rail, what a step decided and why, a decided
 * figure in the user's units, and the step's heading taking focus when another step opens. The hand assist and arm assist
 * standards' panels are built from these. */
import { useEffect, useRef } from 'react';
import type { Units } from '../units/units';
import type { Decided, Table, Value } from './hand/standard';

export type RailState = 'done' | 'next' | 'later' | 'update' | 'pass' | 'fail';
export const STATE_WORDS: Readonly<Record<RailState, string>> = { done: 'done', next: 'to do next', later: 'not yet', update: 'needs an update', pass: 'passes', fail: 'fails' };

/** What a computation threw, in words, in place of its value. */
export const attempt = <T,>(work: () => T): { value: T | null; problem: string } => {
  try { return { value: work(), problem: '' }; } catch (cause) { return { value: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
};

/** A decided figure in the user's units, to the three figures a tape or calipers read. Words are written in metric, as
 * the design code reads them, and their figures converted as they are shown; a typed figure's shown words in place of
 * them. The design sheet keeps the millimetres and the words to the places the standard gives. */
export function shown(value: Value, units: Units): string {
  if ('mm' in value) return units.text('length', value.mm);
  if ('mmRange' in value) return `${units.figure('length', value.mmRange[0])} to ${units.text('length', value.mmRange[1])}`;
  return units.prose(value.shown ?? value.text);
}

/** Another step opens at its top, with its heading focused for a screen reader; the first time it opens, nothing moves. */
export function useStepFocus(viewing: string) {
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) {
      if (scroller.current) scroller.current.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    }
    moved.current = true;
  }, [viewing]);
  return { heading, scroller };
}

export function StepRail<Id extends string>({ steps, short, states, viewing, onView }: {
  steps: readonly { id: Id; title: string }[]; short: Readonly<Record<Id, string>>; states: Readonly<Record<Id, RailState>>; viewing: Id; onView: (id: Id) => void;
}) {
  return <nav className="standard-rail" aria-label="Steps of the standard">
    <ol>
      {steps.map((item, i) => <li key={item.id} data-state={states[item.id]}>
        <button type="button" aria-current={item.id === viewing ? 'step' : undefined} onClick={() => onView(item.id)}
          aria-label={`Step ${i + 1}: ${item.title}, ${STATE_WORDS[states[item.id]]}`}>
          <span className="standard-dot" aria-hidden="true">{states[item.id] === 'done' || states[item.id] === 'pass' ? '✓' : states[item.id] === 'fail' ? '!' : i + 1}</span>
          <span className="standard-short" aria-hidden="true">{short[item.id]}</span>
        </button>
      </li>)}
    </ol>
  </nav>;
}

/** What a step decided, in tables, and why. */
export function StepDecisions({ step, units }: { step: { decided: readonly Decided[]; tables: readonly Table[]; why: readonly string[] }; units: Units }) {
  return <>
    {step.decided.length > 0 && <>
      <h4>Decided</h4>
      <dl className="standard-decided">
        {step.decided.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{shown(item.value, units)}</dd></div>)}
      </dl>
    </>}
    {step.tables.map(table => <table key={table.caption} className="standard-table">
      <caption>{table.caption}</caption>
      <thead><tr><th scope="col"><span className="sr-only">Which</span></th>{table.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{table.rows.map(row => <tr key={row.label}><th scope="row">{units.prose(row.label)}</th>{row.cells.map((cell, i) => <td key={i}>{shown(cell, units)}</td>)}</tr>)}</tbody>
    </table>)}
    {step.why.length > 0 && <>
      <h4>Why</h4>
      <ul className="standard-why">{step.why.map(line => <li key={line}>{units.prose(line)}</li>)}</ul>
    </>}
  </>;
}
