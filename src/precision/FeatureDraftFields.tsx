/* The plane, pattern, mirror and thread panels' fields. Each value can be picked in the view
 * or chosen from a list, so everything works from the keyboard. */
import { useMemo } from 'react';
import { edgeKey, faceKey } from '../kernel/references';
import { fittingThreads, tapDrillMm, threadSize, type ThreadSize } from './threads';
import type { EdgeReference, FaceReference, PartDocument, PlaneBase, PlanePoint, WorldAxis } from './documents';
import { copyable, earlier, pointKey, straightDirection, type Aim, type FeatureDraft, type PatternDraft } from './featureDraft';
import { planeName } from './planes';
import { noHighlight } from './TopologyScene';
import { edgeLabels, faceLabels } from './topologyLabels';
import { lengthText, type Modeling } from './useModeling';

export function Field({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  return <label className="panel-field">{label}
    <input autoFocus={autoFocus} inputMode="decimal" value={value} onChange={event => onChange(event.target.value)} />
  </label>;
}

/** The part axis a face direction lies along, or the fallback name for a slanted one. */
export const axisName = (axis: readonly number[], fallback: string) => {
  const index = axis.findIndex(value => Math.abs(value) === 1);
  return index < 0 ? fallback : 'XYZ'[index];
};

const baseKey = (base: PlaneBase) => base.kind === 'plane' ? base.planeId : faceKey(base.face);

/** Faces of the solid as it stood before this feature, with the words for them. */
export function useFaces(modeling: Modeling) {
  const { topology, part } = modeling;
  return useMemo(() => topology && part ? faceLabels(topology, part) : [], [topology, part]);
}

/** A datum plane, an earlier plane of the user's own, or a flat face. */
function PlaneChoice({ modeling, label, value, draftId, onChange }: {
  modeling: Modeling; label: string; value: PlaneBase | null; draftId: string | null; onChange: (base: PlaneBase) => void;
}) {
  const { part, setPreview } = modeling;
  const faces = useFaces(modeling).filter(face => face.item.surface === 'plane');
  const planes = [...part!.datumPlanes.map(plane => ({ id: plane.id, label: `${plane.name} plane` })),
    ...earlier(part!, draftId).flatMap(feature => feature.kind === 'plane' ? [{ id: feature.id, label: feature.name }] : [])];
  return <label className="panel-field">{label}
    <select value={value ? baseKey(value) : ''} onBlur={() => setPreview(noHighlight)} onChange={event => {
      const face = faces.find(item => item.key === event.target.value);
      onChange(face ? { kind: 'face', face: face.item.ref } : { kind: 'plane', planeId: event.target.value });
    }}>
      <option value="" disabled>Choose a plane or face</option>
      <optgroup label="Planes">{planes.map(plane => <option key={plane.id} value={plane.id}>{plane.label}</option>)}</optgroup>
      {faces.length > 0 && <optgroup label="Flat faces">{faces.map(face => <option key={face.key} value={face.key}>{face.label}</option>)}</optgroup>}
    </select>
  </label>;
}

/** Every corner and earlier sketch point a plane can go through. */
function usePoints(modeling: Modeling, draftId: string | null) {
  const { topology, part, units } = modeling;
  return useMemo(() => {
    const at = (point: readonly number[]) => point.map(value => lengthText(value, units)).join(', ');
    const corners = topology?.corners.map(corner => ({
      value: { kind: 'corner', faces: corner.faces, index: corner.index } as PlanePoint, label: `Corner at ${at(corner.point)}`,
    })) ?? [];
    const points = part ? earlier(part, draftId).flatMap(feature => feature.kind === 'sketch' ? feature.points.map((point, i) => ({
      value: { kind: 'sketch-point', sketchId: feature.id, pointId: point.id } as PlanePoint,
      label: `${feature.name} point ${i + 1} at ${at(point.uv)}`,
    })) : []) : [];
    return { corners, points };
  }, [topology, part, units, draftId]);
}

export function PlaneFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'plane' }> }) {
  const { units, editor } = modeling;
  const { corners, points } = usePoints(modeling, draft.id);
  const all = [...corners, ...points];
  return <>
    <fieldset className="panel-choice">
      <legend>Place it</legend>
      <label><input type="radio" name="plane-mode" checked={draft.mode === 'offset'} onChange={() => editor.change({ mode: 'offset' })} />Offset from a plane or face</label>
      <label><input type="radio" name="plane-mode" checked={draft.mode === 'points'} onChange={() => editor.change({ mode: 'points' })} />Through three points</label>
    </fieldset>
    {draft.mode === 'offset' ? <>
      <PlaneChoice modeling={modeling} label="From" value={draft.from} draftId={draft.id} onChange={from => editor.change({ from })} />
      <Field label={`Offset (${units})`} value={draft.offset} onChange={offset => editor.change({ offset })} />
      <p className="panel-note">Or click a flat face in the view. A negative offset goes the other way.</p>
    </> : <>
      {draft.points.map((chosen, i) => <label key={i} className="panel-field">Point {i + 1}
        <select value={chosen ? pointKey(chosen) : ''} onChange={event => {
          const found = all.find(item => pointKey(item.value) === event.target.value)!;
          editor.change({ points: draft.points.map((point, k) => k === i ? found.value : point) });
        }}>
          <option value="" disabled>Choose a point</option>
          {corners.length > 0 && <optgroup label="Corners">{corners.map(item => <option key={pointKey(item.value)} value={pointKey(item.value)}>{item.label}</option>)}</optgroup>}
          {points.length > 0 && <optgroup label="Sketch points">{points.map(item => <option key={pointKey(item.value)} value={pointKey(item.value)}>{item.label}</option>)}</optgroup>}
        </select>
      </label>)}
      <p className="panel-note">Or click near corners in the view.</p>
    </>}
  </>;
}

/** Switches what the next click in the view chooses. */
function AimButton({ modeling, draft, aim, children }: { modeling: Modeling; draft: PatternDraft; aim: Aim; children: string }) {
  const active = draft.aim === aim;
  return <button type="button" className="panel-aim" aria-pressed={active} disabled={!modeling.topology}
    onClick={() => modeling.editor.change({ aim: active ? 'source' : aim })}>{children}</button>;
}

const axisOptions: [WorldAxis, string][] = [['x', 'X axis'], ['y', 'Y axis'], ['z', 'Z axis']];

/** A part axis, or a straight edge of the solid. */
function DirectionChoice({ modeling, draft, label, value, aim, onChange }: {
  modeling: Modeling; draft: PatternDraft; label: string; value: WorldAxis | EdgeReference; aim: 'along' | 'along2';
  onChange: (along: WorldAxis | EdgeReference) => void;
}) {
  const { topology, part, units, setPreview } = modeling;
  const edges = useMemo(() => topology && part ? edgeLabels(topology, part, units).filter(edge => straightDirection(topology, edge.item.ref!)) : [], [topology, part, units]);
  return <div className="panel-aimed">
    <label className="panel-field">{label}
      <select value={typeof value === 'string' ? value : edgeKey(value)} onBlur={() => setPreview(noHighlight)}
        onChange={event => onChange(edges.find(edge => edge.key === event.target.value)?.item.ref ?? event.target.value as WorldAxis)}>
        {axisOptions.map(([axis, name]) => <option key={axis} value={axis}>{name}</option>)}
        {edges.length > 0 && <optgroup label="Straight edges">{edges.map(edge => <option key={edge.key} value={edge.key}>{edge.label}</option>)}</optgroup>}
      </select>
    </label>
    <AimButton modeling={modeling} draft={draft} aim={aim}>Pick edge</AimButton>
  </div>;
}

/** The cuts, holes and patterns to copy. */
function Sources({ modeling, draft, part }: { modeling: Modeling; draft: PatternDraft; part: PartDocument }) {
  const { editor } = modeling;
  const offered = earlier(part, draft.id).filter(copyable);
  return <fieldset className="panel-choice">
    <legend>Copy, {draft.sources.length} chosen</legend>
    <p className="panel-note">Click a cut or hole in the view, or tick it here.</p>
    <ul className="edge-list">
      {offered.map(feature => <li key={feature.id}><label>
        <input type="checkbox" checked={draft.sources.includes(feature.id)}
          onChange={event => editor.change({ sources: event.target.checked ? [...draft.sources, feature.id] : draft.sources.filter(id => id !== feature.id) })} />
        {feature.name}
      </label></li>)}
    </ul>
  </fieldset>;
}

export function PatternFields({ modeling, draft }: { modeling: Modeling; draft: PatternDraft }) {
  const { units, editor, part, setPreview } = modeling;
  const faces = useFaces(modeling);
  const round = faces.filter(face => face.item.cylinder);
  const around = typeof draft.around === 'string' ? draft.around : faceKey(draft.around);
  return <>
    <Sources modeling={modeling} draft={draft} part={part!} />
    {draft.layout === 'linear' && <>
      <DirectionChoice modeling={modeling} draft={draft} label="Direction" value={draft.along} aim="along" onChange={along => editor.change({ along })} />
      <div className="panel-pair">
        <Field label={`Spacing (${units})`} value={draft.spacing} onChange={spacing => editor.change({ spacing })} />
        <Field label="Copies in all" value={draft.count} onChange={count => editor.change({ count })} />
      </div>
      <label className="panel-check"><input type="checkbox" checked={draft.second} onChange={event => editor.change({ second: event.target.checked })} />Second direction</label>
      {draft.second && <>
        <DirectionChoice modeling={modeling} draft={draft} label="Second direction along" value={draft.along2} aim="along2" onChange={along2 => editor.change({ along2 })} />
        <div className="panel-pair">
          <Field label={`Second spacing (${units})`} value={draft.spacing2} onChange={spacing2 => editor.change({ spacing2 })} />
          <Field label="Second copies" value={draft.count2} onChange={count2 => editor.change({ count2 })} />
        </div>
      </>}
      <p className="panel-note">A negative spacing runs the other way.</p>
    </>}
    {draft.layout === 'circular' && <>
      <div className="panel-aimed">
        <label className="panel-field">Around
          <select value={around} onBlur={() => setPreview(noHighlight)}
            onChange={event => editor.change({ around: (round.find(face => face.key === event.target.value)?.item.ref ?? event.target.value) as WorldAxis | FaceReference })}>
            {axisOptions.map(([axis, name]) => <option key={axis} value={axis}>{name}</option>)}
            {round.length > 0 && <optgroup label="Axis of a round face">{round.map(face => <option key={face.key} value={face.key}>{face.label}</option>)}</optgroup>}
          </select>
        </label>
        <AimButton modeling={modeling} draft={draft} aim="around">Pick face</AimButton>
      </div>
      <div className="panel-pair">
        <Field label="Copies in all" value={draft.turns} onChange={turns => editor.change({ turns })} />
        <Field label="Over (degrees)" value={draft.angle} onChange={angle => editor.change({ angle })} />
      </div>
      <p className="panel-note">360 degrees spaces the copies evenly all the way round.</p>
    </>}
    {draft.layout === 'mirror' && <div className="panel-aimed">
      <PlaneChoice modeling={modeling} label="Mirror about" value={draft.about} draftId={draft.id} onChange={about => editor.change({ about, aim: 'source' })} />
      <AimButton modeling={modeling} draft={draft} aim="about">Pick face</AimButton>
    </div>}
  </>;
}

const millimetres = (value: number) => Number(value.toFixed(3));

export function ThreadFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'thread' }> }) {
  const { units, editor, part, setPreview } = modeling;
  const round = useFaces(modeling).filter(face => face.item.cylinder);
  const chosen = round.find(face => draft.face && face.key === faceKey(draft.face));
  const cylinder = chosen?.item.cylinder;
  const fits = cylinder ? fittingThreads(cylinder.radiusMm * 2, cylinder.internal) : [];
  // A saved thread keeps its size even if this list no longer offers it.
  const saved = part?.features.find(feature => feature.id === draft.id);
  const offered: Pick<ThreadSize, 'designation'>[] = saved?.kind === 'thread' && !threadSize(saved.designation) ? [saved, ...fits] : fits;
  const size = threadSize(draft.designation);
  return <>
    <label className="panel-field">Hole or shaft
      <select value={chosen?.key ?? ''} onBlur={() => setPreview(noHighlight)}
        onChange={event => { const face = round.find(item => item.key === event.target.value); if (face) editor.chooseFace(face.item); }}>
        <option value="" disabled>Choose a round face</option>
        {round.map(face => <option key={face.key} value={face.key}>{`${face.label}, ⌀ ${lengthText(face.item.cylinder!.radiusMm * 2, units)} ${units}`}</option>)}
      </select>
    </label>
    <p className="panel-note">Or click a hole or shaft in the view.</p>
    {cylinder && !offered.length && <p className="panel-problem">No standard thread fits {cylinder.internal ? 'a hole' : 'a shaft'} of {millimetres(cylinder.radiusMm * 2)} mm. Change the diameter to a tap drill or thread size first.</p>}
    <label className="panel-field">Thread size
      <select value={draft.designation} disabled={!offered.length} onChange={event => editor.change({ designation: event.target.value })}>
        <option value="" disabled>Choose a size</option>
        {offered.map(item => <option key={item.designation} value={item.designation}>{item.designation}</option>)}
      </select>
    </label>
    {size && cylinder && <p className="panel-note">{cylinder.internal ? `Internal thread. Tap drill ${tapDrillMm(size)} mm, hole ${millimetres(cylinder.radiusMm * 2)} mm.`
      : `External thread on a ${millimetres(cylinder.radiusMm * 2)} mm shaft.`}</p>}
    <fieldset className="panel-choice">
      <legend>Thread length</legend>
      <label><input type="radio" name="thread-length" checked={draft.full} onChange={() => editor.change({ full: true })} />Full length</label>
      <label><input type="radio" name="thread-length" checked={!draft.full} onChange={() => editor.change({ full: false })} />To a length</label>
      {!draft.full && <>
        <Field label={`Thread length (${units})`} value={draft.length} onChange={length => editor.change({ length })} />
        <label className="panel-check"><input type="checkbox" checked={draft.fromFarEnd} onChange={event => editor.change({ fromFarEnd: event.target.checked })} />Start from the other end</label>
      </>}
    </fieldset>
    <p className="panel-note">A cosmetic thread: recorded and drawn, not cut into the solid.</p>
  </>;
}

export const clickHint = (draft: FeatureDraft): string => {
  switch (draft.kind) {
    case 'hole': return 'Click a flat face to place the hole';
    case 'plane': return draft.mode === 'offset' ? 'Click a flat face to offset from it' : 'Click near a corner to put the plane through it';
    case 'thread': return 'Click a hole or shaft to thread it';
    case 'keyway': return 'Click a shaft or bore to cut the keyway in';
    case 'ring-groove': return 'Click a shaft or bore to groove it';
    case 'coupling-seat': return 'Click a round shaft for the coupling to go on';
    case 'seal-groove': return 'Click a flat face, shaft or bore for the groove';
    case 'bearing-seat': return 'Click a flat face for a bearing bore, or a shaft for a journal';
    case 'pattern': return draft.aim === 'along' || draft.aim === 'along2' ? 'Click a straight edge to run along'
      : draft.aim === 'around' ? 'Click a round face to turn about' : draft.aim === 'about' ? 'Click a flat face to mirror about'
        : 'Click a cut or hole to copy it';
    default: return 'Click edges to add or remove them';
  }
};

export const planeText = (part: PartDocument, draft: Extract<FeatureDraft, { kind: 'cut' }>): string => {
  const sketch = part.features.find(feature => feature.id === draft.sketchId);
  return sketch?.kind === 'sketch' ? planeName(part, sketch.planeId) : 'sketch plane';
};

/** The buttons and the verdict stay over the foot of a long form: the field in use is scrolled clear of them. */
export function keepClear(field: Element | null): void {
  const form = field?.closest('.feature-form'), foot = form?.querySelector('.panel-actions'), panel = form?.parentElement;
  if (!field || !foot || !panel || foot.contains(field)) return;
  const over = field.getBoundingClientRect().bottom + 6 - foot.getBoundingClientRect().top;
  if (over > 0) panel.scrollTop += over;
}
