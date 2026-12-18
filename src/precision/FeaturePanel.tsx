import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { typedLength } from '../units/typedLength';
import { edgeKey, faceAxes, faceKey } from '../kernel/references';
import { lengthFromMm } from '../lib/visualAuthoring';
import { clearanceThread, holeSizes, tappingThread } from '../library/holeSizes';
import { isModifier, isSwept } from './documents';
import { isRemovable } from './partAuthoring';
import type { Vec3 } from './model';
import { edgeLabels, faceLabels } from './topologyLabels';
import { featureVerbs, type FeatureDraft } from './useFeatureEditor';
import { featureDetail, type Modeling } from './useModeling';
import { noHighlight } from './TopologyScene';

/* The revolve, cut, hole, fillet and chamfer panels, and the summary of a feature already made. */

const axisName = (axis: Vec3, fallback: string) => {
  const index = axis.findIndex(value => Math.abs(value) === 1);
  return index < 0 ? fallback : 'XYZ'[index];
};

function Field({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  return <label className="panel-field">{label}
    <input autoFocus={autoFocus} inputMode="decimal" value={value} onChange={event => onChange(event.target.value)} />
  </label>;
}

function Depth({ modeling, draft, from }: { modeling: Modeling; draft: Extract<FeatureDraft, { through: boolean }>; from: string }) {
  const { units, editor } = modeling;
  return <fieldset className="panel-choice">
    <legend>How far</legend>
    <label><input type="radio" name="depth" checked={draft.through} onChange={() => editor.change({ through: true })} />Through all</label>
    <label><input type="radio" name="depth" checked={!draft.through} onChange={() => editor.change({ through: false })} />To a depth</label>
    {!draft.through && <>
      <Field label={`Depth (${units})`} value={draft.depth} onChange={depth => editor.change({ depth })} />
      <p className="panel-note">{from}</p>
    </>}
  </fieldset>;
}

/** A hole by type and screw size, which fill the diameter in. A diameter typed by hand is its own size. */
function HoleSize({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'hole' }> }) {
  const { units, editor } = modeling;
  const diameterMm = typedLength(draft.diameter, units);
  const clearance = clearanceThread(diameterMm), tapping = tappingThread(diameterMm);
  const [type, setType] = useState<'holeMm' | 'tapMm'>(draft.id && !clearance && tapping ? 'tapMm' : 'holeMm');
  const size = (type === 'holeMm' ? clearance : tapping) ?? '';
  const inUnits = (mm: number) => String(Number(lengthFromMm(mm, units).toFixed(4)));
  const fill = (nextType: typeof type, next: string) => {
    setType(nextType);
    if (next) editor.change({ diameter: inUnits(holeSizes[next][nextType]) });
  };
  return <div className="panel-pair">
    <label className="panel-field">Hole type
      <select value={type} onChange={event => fill(event.target.value as typeof type, size)}>
        <option value="holeMm">Clearance</option>
        <option value="tapMm">Tap drill</option>
      </select>
    </label>
    <label className="panel-field">Screw size
      <select value={size} onChange={event => fill(type, event.target.value)}>
        <option value="" disabled>Custom</option>
        {Object.entries(holeSizes).map(([name, item]) => <option key={name} value={name}>{name}, {inUnits(item[type])} {units}</option>)}
      </select>
    </label>
    {type === 'tapMm' && <p className="panel-note panel-wide">The hole is drilled for tapping. The thread is not modeled.</p>}
  </div>;
}

function HoleFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'hole' }> }) {
  const { units, editor, topology, part, setPreview } = modeling;
  const faces = useMemo(() => topology && part ? faceLabels(topology, part).filter(face => face.item.surface === 'plane') : [], [topology, part]);
  const chosen = faces.find(face => draft.face && face.key === faceKey(draft.face));
  const axes = chosen?.item.normal ? faceAxes(chosen.item.normal) : null;
  return <>
    <label className="panel-field">Start face
      <select value={chosen?.key ?? ''} onBlur={() => setPreview(noHighlight)}
        onChange={event => { const face = faces.find(item => item.key === event.target.value); if (face) editor.chooseFace(face.item); }}>
        <option value="" disabled>Choose a flat face</option>
        {faces.map(face => <option key={face.key} value={face.key}>{face.label}</option>)}
      </select>
    </label>
    <p className="panel-note">Or click a flat face in the view: the hole goes where you click.</p>
    <div className="panel-pair">
      <Field label={`Center ${axes ? axisName(axes.u, 'U') : 'U'} (${units})`} value={draft.u} onChange={u => editor.change({ u })} />
      <Field label={`Center ${axes ? axisName(axes.v, 'V') : 'V'} (${units})`} value={draft.v} onChange={v => editor.change({ v })} />
    </div>
    <HoleSize key={draft.id ?? 'new'} modeling={modeling} draft={draft} />
    <Field label={`Diameter (${units})`} value={draft.diameter} onChange={diameter => editor.change({ diameter })} />
    <Depth modeling={modeling} draft={draft} from="Measured into the part from the start face." />
  </>;
}

function EdgeFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'fillet' | 'chamfer' }> }) {
  const { units, editor, topology, part, setPreview } = modeling;
  const edges = useMemo(() => topology && part ? edgeLabels(topology, part, units) : [], [topology, part, units]);
  const chosen = new Set(draft.edges.map(edgeKey));
  const show = (key: string) => setPreview({ faces: [], edges: [key] });
  return <>
    <fieldset className="panel-choice">
      <legend>Edges, {draft.edges.length} chosen</legend>
      <p className="panel-note">Click edges in the view, or tick them here.</p>
      <ul className="edge-list">
        {edges.map(edge => <li key={edge.key}>
          <label onPointerEnter={() => show(edge.key)} onPointerLeave={() => setPreview(noHighlight)}>
            <input type="checkbox" checked={chosen.has(edge.key)}
              onFocus={event => { if (event.target.matches(':focus-visible')) show(edge.key); }} onBlur={() => setPreview(noHighlight)}
              onChange={() => editor.toggleEdge(edge.item.ref!)} />
            {edge.label}
          </label>
        </li>)}
      </ul>
    </fieldset>
    <Field label={draft.kind === 'fillet' ? `Radius (${units})` : `Distance (${units})`} value={draft.size} onChange={size => editor.change({ size })} />
  </>;
}

function RevolveFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'revolve' }> }) {
  const { editor, revolving, editSketchOf } = modeling;
  if (revolving && !revolving.choices.length) return <>
    <p className="panel-problem" role="alert">No line in {revolving.sketch.name} can be turned about: the profile is on both sides of each. Draw a centerline beside it.</p>
    <div className="panel-actions"><button type="button" onClick={() => editSketchOf(revolving.sketch.id)}>Edit {revolving.sketch.name}</button></div>
  </>;
  const chosen = revolving?.choices.some(choice => choice.id === draft.axisId) ? draft.axisId : '';
  return <>
    <label className="panel-field">Axis
      <select value={chosen} onChange={event => editor.change({ axisId: event.target.value })}>
        <option value="" disabled>Choose a line</option>
        {revolving?.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
      </select>
    </label>
    <Field label="Angle (°)" value={draft.angle} onChange={angle => editor.change({ angle })} />
    <p className="panel-note">Drag the handle in the view to set the angle, or click a line there to turn about it.</p>
  </>;
}

export function FeatureDraftPanel({ modeling, onClose, onDone }: { modeling: Modeling; onClose: () => void; onDone: () => void }) {
  const { editor, topology, kernelError, retryKernel, submitFeature, part, document } = modeling;
  const draft = editor.draft!;
  const verbs = featureVerbs[draft.kind];
  const existing = part?.features.find(feature => feature.id === draft.id);
  const needsTopology = draft.kind === 'hole' || draft.kind === 'fillet' || draft.kind === 'chamfer';
  const noAxis = draft.kind === 'revolve' && modeling.revolving !== null && !modeling.revolving.choices.length;
  const form = useRef<HTMLFormElement>(null);
  const ready = !needsTopology || Boolean(topology);
  // Opening a feature takes the keyboard to its first control, once there is one.
  useEffect(() => {
    if (ready) form.current?.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
  }, [ready, draft.kind, draft.id]);
  const sketchPlane = () => {
    const sketchId = existing?.kind === 'cut' ? existing.sketchId : modeling.openSketch?.id;
    const sketch = part?.features.find(feature => feature.id === sketchId);
    const datum = part?.datumPlanes.find(plane => sketch?.kind === 'sketch' && plane.id === sketch.planeId);
    return datum ? `${datum.name} plane` : 'face the sketch is on';
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    void submitFeature().then(made => { if (made) onDone(); });
  };
  let fields: ReactNode;
  if (needsTopology && !topology) {
    fields = !kernelError && <p role="status" aria-busy="true">Starting the geometry kernel…</p>;
  } else if (draft.kind === 'cut') {
    fields = <Depth modeling={modeling} draft={draft} from={`Measured from the ${sketchPlane()}.`} />;
  } else if (draft.kind === 'revolve') fields = <RevolveFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'hole') fields = <HoleFields modeling={modeling} draft={draft} />;
  else fields = <EdgeFields modeling={modeling} draft={draft} />;

  return <section key={document?.id} className="task-panel" data-workspace-overlay="true" aria-label={existing ? `Edit ${existing.name}` : verbs.title}>
    <div className="panel-heading">
      <h2>{existing ? `Edit ${existing.name}` : verbs.title}</h2>
      <button type="button" className="panel-close" aria-label="Close editor" onClick={onClose}>×</button>
    </div>
    <form ref={form} className="feature-form" onSubmit={send} noValidate>
      {fields}
      {kernelError && <div role="alert" className="panel-problem">
        <p>The geometry kernel is not running. {kernelError}</p>
        <button type="button" onClick={retryKernel}>Retry</button>
      </div>}
      {editor.problem && <p className="panel-problem" role="alert">{editor.problem}</p>}
      <div className="panel-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit" className="is-primary" disabled={editor.checking || noAxis || (needsTopology && !topology)} aria-busy={editor.checking}>
          {editor.checking ? 'Checking…' : existing ? 'Apply' : verbs.create}
        </button>
      </div>
    </form>
  </section>;
}

/** A feature picked in the tree: what it is, and why it failed. */
export function FeatureSummary({ modeling, onDone }: { modeling: Modeling; onDone: () => void }) {
  const { part, feature, units, failure, editor, openFeature, editDepth, removeFeature, select } = modeling;
  if (!part || !feature || !(isModifier(feature) || isSwept(feature))) return null;
  return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Selected feature">
    <div className="panel-heading">
      <h2>{feature.name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={() => { select(null); onDone(); }}>×</button>
    </div>
    <p>{featureDetail(feature, units)}</p>
    {failure?.featureId === feature.id && <p className="panel-problem" role="alert">{failure.message} Features after this one are not built.</p>}
    {editor.problem && <p className="panel-problem" role="alert">{editor.problem}</p>}
    <div className="panel-actions">
      {isRemovable(part, feature) && <button type="button" onClick={() => { removeFeature(feature.id); onDone(); }}>Remove</button>}
      <button type="button" className="is-primary" onClick={() => feature.kind === 'extrude' ? editDepth(feature.id) : openFeature(feature.kind, feature.id)}>Edit</button>
    </div>
  </section>;
}
