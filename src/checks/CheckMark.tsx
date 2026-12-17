import { stateLabels, type CheckState } from './types';

/** What the checks say about one component or node: only what needs the user. */
export interface CheckMarkData { state: Extract<CheckState, 'fail' | 'out-of-date'>; titles: string[] }

/** A state as a small mark on a tree row: a glyph that differs by state, the words for a screen
 * reader, and the checks it comes from in its tooltip. A row is too narrow to spell it out. */
export function CheckMark({ id, mark, className = '' }: { id?: string; mark: CheckMarkData; className?: string }) {
  const { state, titles } = mark;
  return <span id={id} className={`check-state is-${state} is-compact ${className}`.trim()} title={`${stateLabels[state]}: ${titles.join('; ')}`}>
    <span className="check-glyph" aria-hidden="true" />
    <span className="sr-only">{stateLabels[state]}{titles.length > 1 ? `, ${titles.length} checks` : ''}</span>
  </span>;
}
