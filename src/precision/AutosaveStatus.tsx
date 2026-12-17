import type { Autosave } from './useAutosave';
import { clockTime } from './useAutosave';

/** What autosave is doing, with the switch that turns it off. It never says "saved":
 * a recovery copy is not a revision, and the document still says Unsaved changes. */
export function AutosaveStatus({ autosave, storage }: { autosave: Autosave; storage: 'opening' | 'ready' | 'unavailable' }) {
  if (storage === 'opening') return null;
  if (storage === 'unavailable') return <span className="autosave-status is-failed">Not autosaving</span>;
  const { on, state, at, problem } = autosave;
  const text = state === 'off' ? 'Autosave off' : state === 'failed' ? 'Autosave failed. Save to keep your work'
    : state === 'pending' ? 'Autosaving…' : state === 'saved' && at !== null ? `Autosaved ${clockTime(at)}` : 'Autosave on';
  // The switch is named Autosave; what it says beside it is the state, so the bar stays one short item.
  return <label className="autosave-status">
    <input type="checkbox" role="switch" aria-label="Autosave" checked={on} onChange={event => autosave.setOn(event.target.checked)} />
    <span className={`autosave-text is-${state}`} title={problem || undefined}>{text}</span>
  </label>;
}
