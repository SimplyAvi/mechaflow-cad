import { useEffect, useMemo, useRef, type FormEvent, type ReactNode, useState } from 'react';
import { edgeKey, faceKey } from '../kernel/references';
import { isModifier, isBoss } from './documents';
import { isRemovable } from './partAuthoring';
import { LoftFields } from './LoftFields';
import { edgeLabels, faceLabels } from './topologyLabels';
import { cutsBackward, earlier, verbsFor, type FeatureDraft } from './featureDraft';
import { Field, keepClear, PatternFields, PlaneFields, planeText, ThreadFields } from './FeatureDraftFields';
import { CouplingSeatFields } from './FittingFields';
import { FastenerFields, HoleScrew } from './ScrewFields';
import { GrooveFields, KeywayFields } from './ShaftFields';
import { BearingSeatFields } from './BearingSeatFields';
import { CenterFields, Depth } from './PlacementFields';
import { SealGrooveFields } from './SealGrooveFields';
import { featureDetail, type Modeling } from './useModeling';
import { noHighlight } from './TopologyScene';

/* The feature panels, and the summary of a feature already made. */

function HoleFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'hole' }> }) {
  const { units, editor, topology, part, setPreview } = modeling;
  const faces = useMemo(() => topology && part ? faceLabels(topology, part).filter(face => face.item.surface === 'plane') : [], [topology, part]);
  const chosen = faces.find(face => draft.face && face.key === faceKey(draft.face));
  return <>
    <label className="panel-field">Start face
      <select value={chosen?.key ?? ''} onBlur={() => setPreview(noHighlight)}
        onChange={event => { const face = faces.find(item => item.key === event.target.value); if (face) editor.chooseFace(face.item); }}>
        <option value="" disabled>Choose a flat face</option>
        {faces.map(face => <option key={face.key} value={face.key}>{face.label}</option>)}
      </select>
    </label>
    <p className="panel-note">Or click a flat face in the view: the hole goes where you click. Drag it to move it, type its size beside it, and click one or two edges to dimension its position from them.</p>
    <CenterFields modeling={modeling} draft={draft}>
      <HoleScrew key={draft.id ?? 'new'} modeling={modeling} draft={draft} />
      <Field label={`Diameter (${units})`} value={draft.diameter} onChange={diameter => editor.change({ diameter })} />
    </CenterFields>
    <Depth modeling={modeling} draft={draft} from="Measured into the part from the start face." />
  </>;
}

function EdgeFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { edges: unknown }> }) {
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
  const verbs = verbsFor(draft);
  const existing = part?.features.find(feature => feature.id === draft.id);
  // A cut, a revolve, a loft and a standard screw need no faces, and a plane can be placed where there
  // is no solid yet: in a part without one, or one edited from before the solid in the history.
  const needsTopology = draft.kind !== 'cut' && draft.kind !== 'revolve' && draft.kind !== 'loft' && draft.kind !== 'fastener'
    && !(draft.kind === 'plane' && !(part && earlier(part, draft.id).some(isBoss)));
  const noAxis = draft.kind === 'revolve' && modeling.revolving !== null && !modeling.revolving.choices.length;
  const form = useRef<HTMLFormElement>(null);
  const [verdictSlot, setVerdictSlot] = useState<HTMLElement | null>(null);
  const ready = !needsTopology || Boolean(topology);
  // Opening a feature takes the keyboard to its first control, once there is one.
  useEffect(() => {
    if (ready) form.current?.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
  }, [ready, draft.kind, draft.id]);
  const send = (event: FormEvent) => {
    event.preventDefault();
    void submitFeature().then(made => { if (made) onDone(); });
  };
  let fields: ReactNode;
  if (needsTopology && !topology) {
    fields = !kernelError && <p role="status" aria-busy="true">Starting the geometry kernel…</p>;
  } else if (draft.kind === 'cut') {
    const sketch = part!.features.find(feature => feature.id === draft.sketchId);
    const reversed = draft.reversed ?? cutsBackward(part!, sketch, modeling.frames);
    fields = <Depth modeling={modeling} draft={draft} from={`Measured from the ${planeText(part!, draft)}.`} reversed={reversed} />;
  } else if (draft.kind === 'revolve') fields = <RevolveFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'loft') fields = <LoftFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'hole') fields = <HoleFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'plane') fields = <PlaneFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'pattern') fields = <PatternFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'thread') fields = <ThreadFields modeling={modeling} draft={draft} />;
  else if (draft.kind === 'keyway') fields = <KeywayFields key={draft.id ?? 'new'} modeling={modeling} draft={draft} />;
  else if (draft.kind === 'ring-groove') fields = <GrooveFields key={draft.id ?? 'new'} modeling={modeling} draft={draft} />;
  else if (draft.kind === 'bearing-seat') fields = <BearingSeatFields key={draft.id ?? 'new'} modeling={modeling} draft={draft} verdictSlot={verdictSlot} />;
  else if (draft.kind === 'fastener') fields = <FastenerFields key={draft.id} modeling={modeling} draft={draft} />;
  else if (draft.kind === 'coupling-seat') fields = <CouplingSeatFields key={draft.id ?? 'new'} modeling={modeling} draft={draft} />;
  else if (draft.kind === 'seal-groove') fields = <SealGrooveFields modeling={modeling} draft={draft} />;
  else fields = <EdgeFields modeling={modeling} draft={draft} />;

  return <section key={document?.id} className={`task-panel${draft.kind === 'hole' || draft.kind === 'loft' || draft.kind === 'keyway' || draft.kind === 'ring-groove' || draft.kind === 'seal-groove' || draft.kind === 'bearing-seat' || draft.kind === 'coupling-seat' ? ' is-tall' : ''}`} data-workspace-overlay="true" aria-label={existing ? `Edit ${existing.name}` : verbs.title}>
    <div className="panel-heading">
      <h2>{existing ? `Edit ${existing.name}` : verbs.title}</h2>
      <button type="button" className="panel-close" aria-label="Close editor" onClick={onClose}>×</button>
    </div>
    <form ref={form} id="feature-form" className="feature-form" onSubmit={send} onFocus={event => { if (event.target.matches(':focus-visible')) keepClear(event.target); }} noValidate>
      {fields}
      {kernelError && <div role="alert" className="panel-problem">
        <p>The geometry kernel is not running. {kernelError}</p>
        <button type="button" onClick={retryKernel}>Retry</button>
      </div>}
      <div className="panel-actions">
        {/* Kept with the buttons, which stay in view: a long form would leave the reason below the fold. */}
        {editor.problem && <p className="panel-problem" role="alert">{editor.problem}</p>}
        <div ref={setVerdictSlot} className="panel-verdict" />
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
  const { part, feature, units, failure, editor, openFeature, editDepth, removeFeature, select, startSketch, frames } = modeling;
  if (!part || !feature || !(isModifier(feature) || isBoss(feature) || feature.kind === 'plane' || feature.kind === 'fastener')) return null;
  return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Selected feature">
    <div className="panel-heading">
      <h2>{feature.name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={() => { select(null); onDone(); }}>×</button>
    </div>
    <p>{featureDetail(feature, units)}</p>
    {feature.kind === 'plane' && <div className="panel-actions">
      <button type="button" disabled={!frames.has(feature.id)} onClick={() => { startSketch('line', feature.id); onDone(); }}>Sketch on this plane</button>
    </div>}
    {failure?.featureId === feature.id && <p className="panel-problem" role="alert">{failure.message} Features after this one are not built.</p>}
    {editor.problem && <p className="panel-problem" role="alert">{editor.problem}</p>}
    <div className="panel-actions">
      {feature.kind !== 'fastener' && isRemovable(part, feature) && <button type="button" onClick={() => { removeFeature(feature.id); onDone(); }}>Remove</button>}
      <button type="button" className="is-primary" onClick={() => feature.kind === 'extrude' ? editDepth(feature.id) : openFeature(feature.kind, feature.id)}>Edit</button>
    </div>
  </section>;
}
