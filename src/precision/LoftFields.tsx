/* The loft panel's profiles: which sketches the loft blends through, and in what order. */
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useRef } from 'react';
import { LOFT_PROFILES, type SketchFeature } from './documents';
import type { FeatureDraft } from './featureDraft';
import { profileChoices } from './partAuthoring';
import { planeName } from './planes';
import type { Modeling } from './useModeling';

export function LoftFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'loft' }> }) {
  const { editor, part } = modeling;
  const list = useRef<HTMLOListElement>(null);
  const choices = profileChoices(part!, draft.id);
  const chosen = draft.sketchIds.flatMap(id => choices.find(sketch => sketch.id === id) ?? []);
  // Chosen ones first, in the order the solid runs through them.
  const rows = [...chosen, ...choices.filter(sketch => !draft.sketchIds.includes(sketch.id))];
  const ids = chosen.map(sketch => sketch.id);
  const move = (sketch: SketchFeature, by: -1 | 1) => {
    const next = [...ids], at = next.indexOf(sketch.id);
    next.splice(at, 1);
    next.splice(at + by, 0, sketch.id);
    editor.change({ sketchIds: next });
    // The row moves and takes its buttons along; one that reaches the end gives the focus to the other.
    requestAnimationFrame(() => {
      const row = list.current?.querySelector(`[data-sketch="${CSS.escape(sketch.id)}"]`);
      const same = row?.querySelector<HTMLButtonElement>(`button[data-move="${by}"]`);
      (same?.disabled ? row?.querySelector<HTMLButtonElement>(`button[data-move="${-by}"]`) : same)?.focus();
    });
  };
  return <fieldset className="panel-choice">
    <legend>Profiles, {chosen.length} chosen</legend>
    <p className="panel-note">The solid blends through the ticked sketches from the top of this list to the bottom.</p>
    <ol className="profile-list" ref={list}>
      {rows.map(sketch => {
        const at = ids.indexOf(sketch.id);
        return <li key={sketch.id} data-sketch={sketch.id}>
          <label>
            <input type="checkbox" checked={at >= 0} disabled={at < 0 && ids.length >= LOFT_PROFILES}
              onChange={event => editor.change({ sketchIds: event.target.checked ? [...ids, sketch.id] : ids.filter(id => id !== sketch.id) })} />
            <span>{sketch.name}<span className="profile-plane">{planeName(part!, sketch.planeId)}</span></span>
          </label>
          {at >= 0 && <span className="profile-moves">
            <button type="button" data-move="-1" aria-label={`Move ${sketch.name} up`} title="Move up" disabled={at === 0} onClick={() => move(sketch, -1)}><ArrowUp aria-hidden="true" /></button>
            <button type="button" data-move="1" aria-label={`Move ${sketch.name} down`} title="Move down" disabled={at === ids.length - 1} onClick={() => move(sketch, 1)}><ArrowDown aria-hidden="true" /></button>
          </span>}
        </li>;
      })}
    </ol>
  </fieldset>;
}
