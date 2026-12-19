import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { suggestionText, type MeasureFrom, type Suggestion } from './fullyDefine';
import { elementNames } from './sketchGeometry';
import { Definition, SolverStatus } from './TaskPanel';
import type { Modeling } from './useModeling';

/* What is still free in the sketch, one row for each size or position, with what would
 * fix it. Closing it leaves the rest free: nothing ever waits for a defined sketch. */

export function FullyDefinePanel({ modeling, onDone }: { modeling: Modeling; onDone: () => void }) {
  const { defining, draft, analysis, units, picked, target, problem } = modeling;
  const { suggestions, skipped, active, from, found, editing } = defining;
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const sketch = draft!.sketch;
  const names = elementNames(sketch);
  const waiting = suggestions.filter(item => !skipped.has(item.key));
  const state = analysis?.state;

  const rows = () => [...panel.current?.querySelectorAll<HTMLElement>('[data-suggestion]') ?? []];
  const focusRow = (row: HTMLElement | undefined) => {
    const next = row?.querySelector('button') ?? panel.current?.querySelector<HTMLElement>('[data-focus-first]');
    next?.focus({ preventScroll: true });
    next?.scrollIntoView?.({ block: 'nearest' });
  };

  // Asked for, it takes the keyboard.
  useEffect(() => { panel.current?.querySelector<HTMLElement>('[data-focus-first]')?.focus({ preventScroll: true }); }, []);
  // A row taken or left goes away or changes, so the keyboard moves on to the one now in its place.
  const resume = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (resume.current === null) return;
    const all = rows();
    focusRow(all[Math.min(resume.current, all.length - 1)]);
    resume.current = null;
  });
  // Back from the value box, taken or not.
  const typedAt = useRef(0);
  useEffect(() => {
    if (!editing || target) return;
    const all = rows();
    focusRow(all[Math.min(typedAt.current, all.length - 1)]);
    defining.typing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the box closes.
  }, [editing, target]);
  // Its value was clicked on the drawing.
  useEffect(() => {
    if (found) focusRow(rows().find(row => row.dataset.suggestion === found.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each click.
  }, [found?.times]);

  const act = (row: Element, run: () => void) => {
    resume.current = rows().indexOf(row.closest<HTMLElement>('[data-suggestion]')!);
    run();
  };

  const item = (suggestion: Suggestion) => {
    const { key, add, subjects } = suggestion;
    const text = suggestionText(sketch, suggestion, units);
    const about = `${names.get(suggestion.owner)}, ${text}`;
    const left = skipped.has(key);
    const lit = active === key || (picked.length > 0 && subjects.some(subject => picked.includes(subject)));
    return <li key={key} data-suggestion={key} className={`define-row${lit ? ' is-active' : ''}${left ? ' is-left' : ''}`}
      onPointerEnter={() => defining.point(key)} onPointerLeave={() => defining.point(null)}
      onFocus={() => defining.point(key)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) defining.point(null); }}>
      <p>{text}</p>
      <div className="define-actions">
        {left ? <>
          <span>Left free</span>
          <button type="button" aria-label={`Suggest again: ${about}`} onClick={event => act(event.currentTarget, () => defining.skip(key, false))}>Suggest again</button>
        </> : <>
          <button type="button" aria-label={`Keep as drawn: ${about}`} onClick={event => act(event.currentTarget, () => { modeling.keepSuggestions('Keep as drawn', [suggestion]); })}>Keep as drawn</button>
          {'dimension' in add && <button type="button" aria-label={`Type value: ${about}`} onClick={event => {
            typedAt.current = rows().indexOf(event.currentTarget.closest<HTMLElement>('[data-suggestion]')!);
            modeling.typeSuggestion(suggestion);
          }}>Type value</button>}
          <button type="button" aria-label={`Skip: ${about}`} onClick={event => act(event.currentTarget, () => defining.skip(key, true))}>Skip</button>
        </>}
      </div>
    </li>;
  };

  const owners = [...new Set(suggestions.map(suggestion => suggestion.owner))];
  const unsuggested = state === 'under' && analysis!.dof > suggestions.length;

  return <section ref={panel} className="task-panel is-tall is-define" data-workspace-overlay="true" aria-label="Fully define">
    <div className="panel-heading">
      <h2>Fully define</h2>
      <button type="button" className="panel-close" data-focus-first={waiting.length ? undefined : ''} aria-label="Close Fully define" title="Close (Esc)" onClick={() => { defining.close(); onDone(); }}>×</button>
    </div>
    {analysis && <Definition analysis={analysis} />}
    <SolverStatus modeling={modeling} />
    {state === 'over' && <p className="panel-note">Remove the constraint or dimension that contradicts or repeats, in the list beside the view. Then the rest can be suggested.</p>}
    {state === 'full' && <>
      <p className="panel-note">Nothing else is needed.</p>
      <div className="panel-actions"><button type="button" className="is-primary" onClick={modeling.finish}>Finish sketch</button></div>
    </>}
    {suggestions.length > 0 && <>
      <p className="panel-note">Dashed values are as drawn. Closing this leaves the rest free.</p>
      <label className="panel-field" htmlFor={`${id}-from`}>Measure from</label>
      <select id={`${id}-from`} value={from} onChange={event => defining.measureFrom(event.target.value as MeasureFrom)}>
        <option value="edges">Nearest edges</option>
        <option value="origin">Origin</option>
      </select>
      <button type="button" className="is-primary define-all" data-focus-first={waiting.length ? '' : undefined} disabled={!waiting.length}
        onClick={() => { resume.current = 0; modeling.keepAll(); }}>Keep all as drawn</button>
      {owners.map(owner => <div key={owner} className="define-group">
        <h3 id={`${id}-${owner}`}>{names.get(owner)}</h3>
        <ul aria-labelledby={`${id}-${owner}`}>{suggestions.filter(suggestion => suggestion.owner === owner).map(item)}</ul>
      </div>)}
    </>}
    {unsuggested && <p className="panel-note">Some of what is free has no dimension to offer. Add a constraint, or drag it where you want it.</p>}
    {problem && <p className="panel-problem" role="alert">{problem}</p>}
  </section>;
}
