import { useEffect, useRef, useState, type FormEvent } from 'react';
import { lengthFieldText, typedLength } from '../units/typedLength';
import { stateNames } from './SketchBrowser';
import { analysisRefusal, studyFor, subjectOf } from './studies';
import { lengthFromMm } from '../lib/visualAuthoring';
import { ComponentDetails, MateForm, MatePanel } from './AssemblyPanels';
import type { HoleOffer } from '../library/holeFit';
import { ConnectorDraftPanel, ConnectorSummary } from './ConnectorPanel';
import type { AuthoringUnit } from '../types';
import { featureSize, volumeMm3, type SolidPart } from './model';
import type { SketchDimension } from './documents';
import { canCloseLoop, MAX_SIDES, MIN_SIDES, SKETCH_SNAP_TEXT, type Draft, type PolygonShape, type SketchTool } from './sketchDraft';
import { elementNames, isProfileClosed, profileEntities } from './sketchGeometry';
import type { SketchAnalysis } from './sketchSolver';
import type { Documents } from './useDocuments';
import { lengthText, type Modeling } from './useModeling';
import { FeatureDraftPanel, FeatureSummary } from './FeaturePanel';
import { noHighlight } from './TopologyScene';

/* The panel over the bottom-right of the viewport: whatever the current step needs. */

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
const volume = (valueMm3: number, units: AuthoringUnit) => format(valueMm3 * lengthFromMm(1, units) ** 3);
const sizeNames = (part: SolidPart) => part.feature.kind === 'extrusion' || part.feature.kind === 'profile-extrusion'
  ? ['Size U', 'Size V', 'Depth']
  : part.feature.kind === 'mesh' ? ['Size X', 'Size Y', 'Size Z']
    : ['Local X', 'Local Y', 'Local Z'];

/** One length, entered in display units and handed on in millimeters; or an angle in degrees. */
function LengthForm({ label, submit, initial, units, onSubmit }: {
  label: string; submit: string; initial: number; units: AuthoringUnit | '°'; onSubmit: (value: number) => void;
}) {
  const [value, setValue] = useState(() => units === '°' ? String(Number(initial.toFixed(4))) : lengthFieldText(initial, units));
  const send = (event: FormEvent) => {
    event.preventDefault();
    // A length may carry a unit of either system; one left as it was shown stays what it was.
    onSubmit(units === '°' ? value.trim() ? Number(value) : NaN : typedLength(value, units, initial));
  };
  return <form className="length-form" onSubmit={send}>
    <label>{label} ({units})
      <input name="length" autoFocus inputMode="decimal" value={value} onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} />
    </label>
    <button type="submit" className="is-primary">{submit}</button>
  </form>;
}

function Problem({ modeling }: { modeling: Modeling }) {
  return modeling.problem ? <p className="panel-problem" role="alert">{modeling.problem}</p> : null;
}

function Heading({ title, onClose }: { title: string; onClose: () => void }) {
  return <div className="panel-heading">
    <h2>{title}</h2>
    <button type="button" className="panel-close" aria-label="Close editor" onClick={onClose}>×</button>
  </div>;
}

/** Extrusion depth, whichever the ribbon or the on-model size opened. */
function DepthEditor({ modeling, onClose }: { modeling: Modeling; onClose: () => void }) {
  const { units, panel, editor } = modeling;
  const edited = panel === 'depth' ? modeling.extrusion : undefined;
  return <>
    <Heading title={edited ? 'Edit depth' : 'Extrude'} onClose={onClose} />
    <LengthForm key={edited?.id ?? 'new'} label="Extrusion depth" submit={edited ? 'Apply depth' : 'Create extrusion'}
      initial={edited?.depthMm ?? 10} units={units} onSubmit={value => void modeling.extrude(value)} />
    {editor.checking && <p className="panel-note" role="status">Checking…</p>}
    {editor.problem && <p className="panel-problem" role="alert">{editor.problem}</p>}
  </>;
}

const dimensionLabels = { distance: 'Distance', diameter: 'Diameter', angle: 'Angle' } as const;

function DimensionEditor({ modeling, target, onClose }: { modeling: Modeling; target: SketchDimension; onClose: () => void }) {
  return <>
    <Heading title="Dimension" onClose={onClose} />
    <LengthForm key={target.id} label={dimensionLabels[target.kind]} submit="Apply dimension"
      initial={target.kind === 'angle' ? target.valueDeg : target.valueMm}
      units={target.kind === 'angle' ? '°' : modeling.units} onSubmit={modeling.applyDimension} />
  </>;
}

/** The sketch's definition state, spoken when it changes. */
function Definition({ analysis }: { analysis: SketchAnalysis }) {
  const { state, dof, conflicting, problem, sketch } = analysis;
  if (!sketch.points.length) return null;
  const detail = state === 'under' ? `${dof} ${dof === 1 ? 'degree' : 'degrees'} of freedom`
    : state === 'over' ? (problem ?? (conflicting.length ? 'conflicting constraints' : 'a constraint repeats others')) : '';
  const name = stateNames[state];
  return <p className={`definition is-${state}`} role="status">
    <span className="state-mark" aria-hidden="true" />
    <strong>{name[0].toUpperCase() + name.slice(1)}</strong>{detail && ` · ${detail}`}
  </p>;
}

function SolverStatus({ modeling }: { modeling: Modeling }) {
  if (modeling.solverStatus === 'loading') return <p className="panel-note" role="status">Loading the constraint solver…</p>;
  if (modeling.solverStatus === 'failed') return <div className="panel-problem" role="alert">
    <p>The constraint solver could not start. You can still draw; constraints are not being applied.</p>
    <button type="button" onClick={modeling.retrySolver}>Try again</button>
  </div>;
  return null;
}

/** What the current tool expects next. */
function nextStep(draft: Draft, tool: SketchTool, { acrossFlats }: PolygonShape): string {
  const { chain, pending, sketch } = draft;
  if (tool === 'select') return 'Click geometry to select it, then choose a constraint or Dimension.';
  if (tool === 'centerline') return pending.length ? 'Place the other end of the centerline.' : 'Place one end of the centerline.';
  if (tool === 'rectangle') return pending.length ? 'Place the opposite corner.' : 'Place one corner.';
  if (tool === 'polygon') return pending.length ? (acrossFlats ? 'Place the middle of a side.' : 'Place a corner.') : 'Place the center.';
  if (tool === 'circle') return pending.length ? 'Place a point on the circle.' : 'Place the center.';
  if (tool === 'arc') {
    const step = pending.length + (chain ? 1 : 0);
    return step === 0 ? 'Place the start of the arc.' : step === 1 ? 'Place the end of the arc.' : 'Place a point the arc passes through.';
  }
  if (!chain) return isProfileClosed(sketch) ? 'Loop closed. Finish the sketch.' : `Click the ${sketch.face ? 'face' : 'plane'} to place the first point, or enter U and V.`;
  return chain.first === chain.last ? 'Start point placed. Add the next point.'
    : 'Add points, then close the loop: click the start point or use Close profile.';
}

/** The flat faces of the solid, for starting a sketch on one without a pointer. */
function FaceChoice({ modeling, faces }: { modeling: Modeling; faces: Modeling['faceChoices'] }) {
  const { setPreview, pickFace, kernelError, retryKernel } = modeling;
  const [chosen, setChosen] = useState('');
  const face = faces?.find(item => item.key === chosen);
  if (kernelError) return <div role="alert" className="panel-problem">
    <p>The faces cannot be listed: the geometry kernel is not running. {kernelError}</p>
    <button type="button" onClick={retryKernel}>Retry</button>
  </div>;
  if (!faces) return <p className="panel-note" role="status" aria-busy="true">Listing the faces of the solid…</p>;
  // Choosing only marks the face, so arrowing through the list never leaves it.
  return <form className="face-choice" onSubmit={event => { event.preventDefault(); if (face) pickFace(face.item.ref); }}>
    <label className="panel-field">Or a flat face
      <select value={chosen} onBlur={() => setPreview(noHighlight)}
        onChange={event => { setChosen(event.target.value); setPreview({ faces: [event.target.value], edges: [] }); }}>
        <option value="" disabled>Choose a face</option>
        {faces.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
    </label>
    <button type="submit" disabled={!face}>Sketch on face</button>
  </form>;
}

/** The polygon tool's sides, and what its second point is. */
function PolygonOptions({ modeling }: { modeling: Modeling }) {
  const { polygon, setPolygon } = modeling;
  const [typed, setTyped] = useState(String(polygon.sides));
  const sides = Number(typed);
  const valid = Number.isInteger(sides) && sides >= MIN_SIDES && sides <= MAX_SIDES;
  return <div className="polygon-options">
    <div className="panel-pair">
      <label className="panel-field">Sides
        <input inputMode="numeric" value={typed} aria-invalid={!valid} onChange={event => {
          setTyped(event.target.value);
          const next = Number(event.target.value);
          if (Number.isInteger(next) && next >= MIN_SIDES && next <= MAX_SIDES) setPolygon({ ...polygon, sides: next });
        }} />
      </label>
      <label className="panel-field">Size by
        <select value={polygon.acrossFlats ? 'flats' : 'corners'} onChange={event => setPolygon({ ...polygon, acrossFlats: event.target.value === 'flats' })}>
          <option value="corners">Corners</option>
          <option value="flats">Flats</option>
        </select>
      </label>
    </div>
    {!valid && <p className="panel-problem" role="alert">Enter {MIN_SIDES} to {MAX_SIDES} sides. The last good number, {polygon.sides}, is still in use.</p>}
  </div>;
}

function SketchPanel({ modeling, onClose }: { modeling: Modeling; onClose: () => void }) {
  const { session, draft, units, tool, panel, target, picked, analysis, choosingFace, faceChoices } = modeling;
  const [u, setU] = useState('0');
  const [v, setV] = useState('0');
  // While nothing is being typed, undo in these fields means undo the last point.
  const [typing, setTyping] = useState(false);
  const firstPlane = useRef<HTMLButtonElement>(null);
  const choosingPlane = !session!.editing && !session!.planeId;
  const plane = modeling.planes.find(item => item.planeId === session!.planeId);
  const planeLabel = session!.face?.name ?? plane?.label;
  // Choosing the plane is the next step, so the keyboard starts there.
  useEffect(() => { if (choosingPlane) firstPlane.current?.focus({ preventScroll: true }); }, [choosingPlane]);
  const add = (event: FormEvent) => {
    event.preventDefault();
    setTyping(false);
    modeling.point([u, v].map(value => typedLength(value, units)) as [number, number]);
  };
  const canChangePlane = !session!.editing && !draft?.sketch.points.length && !draft?.pending.length;
  const names = draft && picked.length ? elementNames(draft.sketch) : null;
  // Construction circles guide the shape and are not edges of it.
  const edges = draft ? profileEntities(draft.sketch).length : 0;

  return <section className="task-panel" data-workspace-overlay="true" aria-label="Sketch">
    <div className="panel-heading">
      <h2>{planeLabel ? `Sketch on ${planeLabel}` : 'New sketch'}</h2>
      <button type="button" onClick={modeling.cancel}>Cancel sketch</button>
    </div>
    {canChangePlane && <div className="plane-buttons" role="group" aria-label="Sketch plane">
      {modeling.planes.map((item, index) => <button key={item.key} ref={index ? undefined : firstPlane} type="button" aria-pressed={session!.planeId === item.planeId}
        onClick={() => modeling.pickPlane(item.key)}
        onPointerEnter={() => modeling.setPreviewPlane(item.key)} onPointerLeave={() => modeling.setPreviewPlane(null)}
        onFocus={() => modeling.setPreviewPlane(item.key)} onBlur={() => modeling.setPreviewPlane(null)}>{item.label}</button>)}
    </div>}
    {canChangePlane && choosingFace && !session!.planeId && <FaceChoice modeling={modeling} faces={faceChoices} />}
    {!draft ? <p>{choosingFace ? 'Click a plane or a flat face in the view, or choose one above.' : 'Click a plane in the viewport, or use a button above.'}</p> : <>
      {analysis && <Definition analysis={analysis} />}
      <SolverStatus modeling={modeling} />
      {panel === 'dimension' && target ? <DimensionEditor modeling={modeling} target={target} onClose={onClose} /> : <>
        <p className="panel-progress">{nextStep(draft, tool, modeling.polygon)}</p>
        {tool === 'polygon' && <PolygonOptions modeling={modeling} />}
        {tool === 'select'
          ? <p className="panel-note">{names ? `Selected: ${picked.map(id => names.get(id)).join(', ')}` : 'Nothing selected. The sketch list offers the same choices.'}</p>
          : <>
            <form className="point-form" onSubmit={add}>
              <label>U ({units})<input name="point-u" aria-label={`Point U (${units})`} data-app-undo={typing ? undefined : ''} inputMode="decimal" value={u} onChange={event => { setTyping(true); setU(event.target.value); }} /></label>
              <label>V ({units})<input name="point-v" aria-label={`Point V (${units})`} data-app-undo={typing ? undefined : ''} inputMode="decimal" value={v} onChange={event => { setTyping(true); setV(event.target.value); }} /></label>
              <button type="submit">Add point</button>
            </form>
            <p className="panel-note">{edges} {edges === 1 ? 'edge' : 'edges'} · {SKETCH_SNAP_TEXT}</p>
          </>}
        <div className="panel-actions">
          <button type="button" disabled={!canCloseLoop(draft)} onClick={modeling.closeProfile}>Close profile</button>
          <button type="button" className="is-primary" disabled={!edges} onClick={modeling.finish}>Finish sketch</button>
        </div>
      </>}
    </>}
    <Problem modeling={modeling} />
  </section>;
}

/** The way into the selected part's study. */
function StudyAction({ modeling, documents, instanceId }: { modeling: Modeling; documents: Documents; instanceId: string | null }) {
  const document = documents.active?.file.document;
  const subject = document && subjectOf(document, instanceId);
  if (!subject) return null;
  const refusal = analysisRefusal(subject.part);
  if (refusal) return <p className="panel-note">{refusal}</p>;
  return <div className="panel-actions">
    <button type="button" onClick={() => modeling.newStudy(instanceId)}>
      {studyFor(document, instanceId) ? `Open study of ${subject.name}` : `New study for ${subject.name}`}
    </button>
  </div>;
}

export function TaskPanel({ modeling, documents, onDone, onUsedBy, onResize }: {
  modeling: Modeling; documents: Documents; onDone: () => void; onUsedBy?: (instanceId: string) => void;
  /** Put a matching hole size in the review queue. */
  onResize: (offer: HoleOffer) => void;
}) {
  const { sketching, panel, selected, element, selectedMate, assembling, units, part, sketch, openSketch, selection, select, editor, feature, failure } = modeling;
  const close = () => { modeling.openPanel(null); onDone(); };
  if (sketching) return <SketchPanel modeling={modeling} onClose={close} />;
  if (modeling.connector.draft) return <ConnectorDraftPanel modeling={modeling} onDone={onDone} onClose={() => { modeling.connector.close(); onDone(); }} />;
  if (editor.draft) return <FeatureDraftPanel modeling={modeling} onDone={onDone} onClose={() => { modeling.closeFeature(); onDone(); }} />;

  if (assembling.mating && assembling.assembly && assembling.assembly.instances.length > 1) {
    return <section className="task-panel is-tall" data-workspace-overlay="true" aria-label="New mate">
      <MateForm modeling={modeling} onClose={() => { assembling.cancelMate(); onDone(); }} />
    </section>;
  }

  if (selectedMate) return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Selected mate">
    <MatePanel key={`${selectedMate.id}:${units}:${JSON.stringify(selectedMate.limits)}`} modeling={modeling} mate={selectedMate} onResize={onResize} onClose={() => { select(null); onDone(); }} />
    <Problem modeling={modeling} />
  </section>;

  if (panel === 'depth' || panel === 'extrude') return <section className="task-panel" data-workspace-overlay="true" aria-label="Feature">
    <DepthEditor modeling={modeling} onClose={close} />
    <Problem modeling={modeling} />
  </section>;

  if (feature && feature.kind !== 'sketch') return <FeatureSummary modeling={modeling} onDone={onDone} />;
  if (selection?.kind === 'port') return <ConnectorSummary modeling={modeling} portId={selection.id} onDone={onDone} />;

  if (selected && element) return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label={`Selected ${element.type}`}>
    <div className="panel-heading">
      <h2>{element.label}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={() => { select(null); onDone(); }}>×</button>
    </div>
    <dl>
      <div><dt>Solid</dt><dd>{selected.name}</dd></div>
      {element.type === 'face'
        ? <div><dt>Area</dt><dd>{format(element.value * lengthFromMm(1, units) ** 2)} {units}²</dd></div>
        : <div><dt>Length</dt><dd>{lengthText(element.value, units)} {units}</dd></div>}
    </dl>
    {element.type === 'face' && element.flat && modeling.base && !openSketch && <div className="panel-actions">
      <button type="button" onClick={() => modeling.startSketch()}>Sketch on this face</button>
    </div>}
  </section>;

  const bodyFeatureId = part?.body?.featureId;
  const revolvedBody = part?.features.find(item => item.id === bodyFeatureId && item.kind === 'revolve');
  if (selected) return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Selected solid">
    <div className="panel-heading">
      <h2>{selected.name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={() => { select(null); onDone(); }}>×</button>
    </div>
    <dl>
      {featureSize(selected.feature).map((value, i) => <div key={i}><dt>{sizeNames(selected)[i]}</dt><dd>{lengthText(value, units)} {units}</dd></div>)}
      <div><dt>Volume</dt><dd>{volume(volumeMm3(selected.feature), units)} {units}³</dd></div>
    </dl>
    {assembling.assembly && <ComponentDetails modeling={modeling} documents={documents} instanceId={selected.id} onUsedBy={onUsedBy} />}
    {!assembling.assembly && revolvedBody && <div className="panel-actions">
      <button type="button" onClick={() => modeling.openFeature('revolve', revolvedBody.id)}>Edit {revolvedBody.name}</button>
    </div>}
    <StudyAction modeling={modeling} documents={documents} instanceId={assembling.assembly ? selected.id : null} />
    <Problem modeling={modeling} />
  </section>;

  // The next step, when a finished sketch has not been used yet.
  if (part && openSketch && selection?.kind !== 'plane') return <section className="task-panel" data-workspace-overlay="true" aria-label="Next step">
    <div className="panel-heading"><h2>Sketch ready</h2></div>
    {modeling.analysis && sketch?.id === openSketch.id && <Definition analysis={modeling.analysis} />}
    <p>{part.body ? 'Add the closed profile to the solid, or cut it away.' : 'Extrude or revolve the closed profile to make a solid.'}</p>
    <div className="panel-actions">
      {part.body && <button type="button" onClick={() => { modeling.discardSketch(); onDone(); }}>Discard sketch</button>}
      <button type="button" onClick={() => modeling.editSketch()}>Edit sketch</button>
      {part.body && <button type="button" onClick={() => modeling.openFeature('cut')}>Cut…</button>}
      <button type="button" onClick={() => modeling.openFeature('revolve')}>Revolve…</button>
      <button type="button" className="is-primary" onClick={() => modeling.openPanel('extrude')}>Extrude…</button>
    </div>
    <Problem modeling={modeling} />
  </section>;

  const failed = failure && part?.features.find(item => item.id === failure.featureId);
  if (failed) return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Rebuild problem">
    <div className="panel-heading"><h2>{failed.name} did not rebuild</h2></div>
    <p role="alert">{failure.message}</p>
    <div className="panel-actions">
      <button type="button" className="is-primary" onClick={() => select({ kind: 'feature', id: failed.id })}>Show {failed.name}</button>
    </div>
  </section>;

  return null;
}
