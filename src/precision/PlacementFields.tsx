/* Where a feature goes on a flat face, shared by the panels that place one there: its center, the edges that
 * hold it, and how far into the part it reaches. */
import { useMemo, type ReactNode } from 'react';
import { edgeKey, faceAxes, faceKey } from '../kernel/references';
import { Field } from './FeatureDraftFields';
import type { FeatureDraft, PlacedDraft } from './featureDraft';
import type { Vec3 } from './model';
import { edgeLabels } from './topologyLabels';
import { edgeDistance } from './useFeatureEditor';
import { lengthText, type Modeling } from './useModeling';

const axisName = (axis: Vec3, fallback: string) => {
  const index = axis.findIndex(value => Math.abs(value) === 1);
  return index < 0 ? fallback : 'XYZ'[index];
};

export function Depth({ modeling, draft, from, reversed }: {
  modeling: Modeling; draft: Extract<FeatureDraft, { through: boolean }>; from: string;
  /** A blind cut's direction, which can be turned round. */
  reversed?: boolean;
}) {
  const { units, editor } = modeling;
  return <fieldset className="panel-choice">
    <legend>How far</legend>
    <label><input type="radio" name="depth" checked={draft.through} onChange={() => editor.change({ through: true })} />Through all</label>
    <label><input type="radio" name="depth" checked={!draft.through} onChange={() => editor.change({ through: false })} />To a depth</label>
    {!draft.through && <>
      <Field label={`Depth (${units})`} value={draft.depth} onChange={depth => editor.change({ depth })} />
      <p className="panel-note">{from}</p>
      {reversed !== undefined && <label><input type="checkbox" checked={reversed} onChange={event => editor.change({ reversed: event.target.checked })} />Cut the other way</label>}
    </>}
  </fieldset>;
}

/** The center on the chosen face, typed or dimensioned from its straight edges. What else is exact goes with it. */
export function CenterFields({ modeling, draft, children }: { modeling: Modeling; draft: PlacedDraft; children?: ReactNode }) {
  const { units, editor, topology, part } = modeling;
  const chosenKey = draft.face ? faceKey(draft.face) : null;
  const face = topology?.faces.find(item => item.surface === 'plane' && faceKey(item.ref) === chosenKey);
  const axes = face?.normal ? faceAxes(face.normal) : null;
  // The edges the position can be dimensioned from: straight, and along its face.
  const straight = useMemo(() => {
    const face = topology?.faces.find(item => item.surface === 'plane' && faceKey(item.ref) === chosenKey);
    return topology && part && face?.normal
      ? edgeLabels(topology, part, units).filter(edge => edge.item.ref?.faces.some(ref => faceKey(ref) === chosenKey) && edgeDistance(edge.item, face.normal!, [0, 0], face.ref)) : [];
  }, [topology, part, units, chosenKey]);
  const holds = draft.held.map(({ edge, distanceMm }) =>
    `${lengthText(Math.abs(distanceMm), units)} ${units} from ${straight.find(item => item.key === edgeKey(edge))?.label ?? 'an edge that is gone'}`);
  return <>
    {holds.length > 0 && <p className="panel-note" role="status">Held {holds.join(' and ')}.{draft.replaced && ' The last edge took the place of one that is parallel to it or gone.'}</p>}
    {/* A new one needs none of these; one being changed is here for its numbers. */}
    <details className="exact-values" open={Boolean(draft.id)}>
      <summary>Exact values</summary>
      <div className="panel-pair">
        <Field label={`Center ${axes ? axisName(axes.u, 'U') : 'U'} (${units})`} value={draft.u} onChange={u => editor.change({ u })} />
        <Field label={`Center ${axes ? axisName(axes.v, 'V') : 'V'} (${units})`} value={draft.v} onChange={v => editor.change({ v })} />
      </div>
      {straight.length > 0 && <label className="panel-field">Dimension from edge
        <select value="" onChange={event => { const edge = straight.find(item => item.key === event.target.value); if (edge) modeling.measureHoleFrom(edge.item.ref!); }}>
          <option value="" disabled>Choose an edge</option>
          {straight.map(edge => <option key={edge.key} value={edge.key}>{edge.label}</option>)}
        </select>
      </label>}
      {children}
    </details>
  </>;
}
