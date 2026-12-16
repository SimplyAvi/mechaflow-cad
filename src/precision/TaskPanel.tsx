import { useEffect, useRef, useState, type FormEvent } from 'react';
import { lengthFromMm, lengthToMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { featureSize, volumeMm3, type SolidPart } from './model';
import { isClosed, profileDimension, SKETCH_SNAP_TEXT } from './sketchDraft';
import { lengthText, sketchPlanes, type Modeling } from './useModeling';

/* The panel over the bottom-right of the viewport: whatever the current step needs. */

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
const volume = (valueMm3: number, units: AuthoringUnit) => format(valueMm3 * lengthFromMm(1, units) ** 3);
const sizeNames = (part: SolidPart) => part.feature.kind === 'extrusion' || part.feature.kind === 'profile-extrusion'
  ? ['Size U', 'Size V', 'Depth']
  : ['Local X', 'Local Y', 'Local Z'];

/** One length, entered in display units and handed on in millimeters. */
function LengthForm({ label, submit, initialMm, units, onSubmit }: {
  label: string; submit: string; initialMm: number; units: AuthoringUnit; onSubmit: (valueMm: number) => boolean;
}) {
  const [value, setValue] = useState(() => String(Number(lengthFromMm(initialMm, units).toFixed(4))));
  const send = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(lengthToMm(value.trim() ? Number(value) : NaN, units));
  };
  return <form className="length-form" onSubmit={send}>
    <label>{label} ({units})
      <input name="length" autoFocus inputMode="decimal" value={value} onChange={event => setValue(event.target.value)} />
    </label>
    <button type="submit" className="is-primary">{submit}</button>
  </form>;
}

function Problem({ modeling }: { modeling: Modeling }) {
  return modeling.problem ? <p className="panel-problem" role="alert">{modeling.problem}</p> : null;
}

/** Depth or profile dimension, whichever the ribbon or an on-model value opened. */
function FeatureEditor({ modeling, onClose, onDone }: { modeling: Modeling; onClose: () => void; onDone: () => void }) {
  const { panel, units, extrusion, sketch, draft } = modeling;
  const profile = draft ?? sketch;
  // An accepted value closes the editor, so focus has to go somewhere.
  const submit = (apply: (valueMm: number) => boolean) => (valueMm: number) => {
    const accepted = apply(valueMm);
    if (accepted) onDone();
    return accepted;
  };
  return <>
    <div className="panel-heading">
      <h2>{panel === 'depth' ? (extrusion ? 'Edit depth' : 'Extrude') : 'Profile dimension'}</h2>
      <button type="button" className="panel-close" aria-label="Close editor" onClick={onClose}>×</button>
    </div>
    {panel === 'depth' && <LengthForm key="depth" label="Extrusion depth" submit={extrusion ? 'Apply depth' : 'Create extrusion'}
      initialMm={extrusion?.depthMm ?? 10} units={units} onSubmit={submit(modeling.extrude)} />}
    {panel === 'dimension' && profile && <>
      <LengthForm key="dimension" label="First-edge distance" submit="Scale profile"
        initialMm={profileDimension(profile)?.valueMm ?? 40} units={units} onSubmit={submit(modeling.resize)} />
      <p className="panel-note">Scales the whole profile from the first point. Depth does not change. This is not a constraint solver.</p>
    </>}
  </>;
}

function SketchPanel({ modeling, onClose, onDone }: { modeling: Modeling; onClose: () => void; onDone: () => void }) {
  const { session, draft, units, tool, clockwise, panel } = modeling;
  const [u, setU] = useState('0');
  const [v, setV] = useState('0');
  // While nothing is being typed, undo in these fields means undo the last point.
  const [typing, setTyping] = useState(false);
  const firstPlane = useRef<HTMLButtonElement>(null);
  // Choosing the plane is the next step, so the keyboard starts there.
  useEffect(() => { firstPlane.current?.focus({ preventScroll: true }); }, []);
  const add = (event: FormEvent) => {
    event.preventDefault();
    setTyping(false);
    modeling.point([u, v].map(value => lengthToMm(value.trim() ? Number(value) : NaN, units)) as [number, number]);
  };
  const closed = draft ? isClosed(draft) : false;
  const progress = !tool ? 'Drawing tool off. Press L or A to keep drawing.'
    : !draft?.points.length ? 'Click the plane to place the first point, or enter U and V.'
    : !draft.entities.length ? 'Start point placed. Add the next point.'
      : closed ? 'Loop closed. Finish the sketch.'
        : 'Add points, then close the loop: click the start point or use Close profile.';
  const canChangePlane = !session!.editing && !draft?.points.length;

  return <section className="task-panel" data-workspace-overlay="true" aria-label="Sketch">
    {panel === 'dimension' ? <FeatureEditor modeling={modeling} onClose={onClose} onDone={onDone} /> : <>
      <div className="panel-heading">
        <h2>{session!.plane ? `Sketch on ${session!.plane}` : 'New sketch'}</h2>
        <button type="button" onClick={modeling.cancel}>Cancel sketch</button>
      </div>
      {canChangePlane && <div className="plane-buttons" role="group" aria-label="Sketch plane">
        {sketchPlanes.map((plane, index) => <button key={plane} ref={index ? undefined : firstPlane} type="button" aria-pressed={session!.plane === plane}
          onClick={() => modeling.pickPlane(plane)}
          onPointerEnter={() => modeling.setPreviewPlane(plane)} onPointerLeave={() => modeling.setPreviewPlane(null)}
          onFocus={() => modeling.setPreviewPlane(plane)} onBlur={() => modeling.setPreviewPlane(null)}>{plane}</button>)}
      </div>}
      {!session!.plane ? <p>Click a plane in the viewport, or use a button above.</p> : <>
        <p className="panel-progress" role="status">{progress}</p>
        <form className="point-form" onSubmit={add}>
          <label>U ({units})<input name="point-u" aria-label={`Point U (${units})`} data-app-undo={typing ? undefined : ''} inputMode="decimal" value={u} onChange={event => { setTyping(true); setU(event.target.value); }} /></label>
          <label>V ({units})<input name="point-v" aria-label={`Point V (${units})`} data-app-undo={typing ? undefined : ''} inputMode="decimal" value={v} onChange={event => { setTyping(true); setV(event.target.value); }} /></label>
          <button type="submit" disabled={closed}>Add point</button>
        </form>
        {tool === 'arc' && <label className="panel-check">
          <input name="clockwise" type="checkbox" checked={clockwise} onChange={event => modeling.setClockwise(event.target.checked)} />Clockwise arc
        </label>}
        <p className="panel-note">
          {tool === 'arc' ? 'Semicircle: the next point is the other end of its diameter. ' : ''}
          {draft!.entities.length} {draft!.entities.length === 1 ? 'edge' : 'edges'} · {SKETCH_SNAP_TEXT}
        </p>
        <div className="panel-actions">
          <button type="button" disabled={!draft!.entities.length || closed} onClick={modeling.closeProfile}>Close profile</button>
          <button type="button" className="is-primary" disabled={!draft!.entities.length} onClick={modeling.finish}>Finish sketch</button>
        </div>
      </>}
    </>}
    <Problem modeling={modeling} />
  </section>;
}

export function TaskPanel({ modeling, onDone }: { modeling: Modeling; onDone: () => void }) {
  const { sketching, panel, selected, element, units, part, sketch, selection, select } = modeling;
  const close = () => { modeling.openPanel(null); onDone(); };
  if (sketching) return <SketchPanel modeling={modeling} onClose={close} onDone={onDone} />;

  if (panel) return <section className="task-panel" data-workspace-overlay="true" aria-label="Feature">
    <FeatureEditor modeling={modeling} onClose={close} onDone={onDone} />
    <Problem modeling={modeling} />
  </section>;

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
  </section>;

  if (selected) return <section className="task-panel is-selection" data-workspace-overlay="true" aria-label="Selected solid">
    <div className="panel-heading">
      <h2>{selected.name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={() => { select(null); onDone(); }}>×</button>
    </div>
    <dl>
      {featureSize(selected.feature).map((value, i) => <div key={i}><dt>{sizeNames(selected)[i]}</dt><dd>{lengthText(value, units)} {units}</dd></div>)}
      <div><dt>Volume</dt><dd>{volume(volumeMm3(selected.feature), units)} {units}³</dd></div>
    </dl>
    <Problem modeling={modeling} />
  </section>;

  // The next step, when a finished sketch has not been turned into a solid.
  if (part && sketch && !part.body && selection?.kind !== 'plane') return <section className="task-panel" data-workspace-overlay="true" aria-label="Next step">
    <div className="panel-heading"><h2>Sketch ready</h2></div>
    <p>Extrude the closed profile to make a solid.</p>
    <div className="panel-actions">
      <button type="button" onClick={modeling.editSketch}>Edit sketch</button>
      <button type="button" className="is-primary" onClick={() => modeling.openPanel('depth')}>Extrude…</button>
    </div>
    <Problem modeling={modeling} />
  </section>;

  return null;
}
