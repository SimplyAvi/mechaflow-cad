import { holeFitNotes, lowerFirst, type HoleOffer } from '../library/holeFit';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { lengthFromMm, lengthToMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { isLibraryPart } from '../library/part';
import { isBought, resolvePart, type Mate, type MateDrive, type MateMotion, type PartDocument } from './documents';
import { graspWorld, gripperOf } from './grasp';
import { itemFor } from '../library/view';
import { densityOf, massRollUp, partWeight } from './massProperties';
import { basisSummary, PlanCoverageNote, WeightValue, WeightWorking, weightNote } from './WeightFigure';
import { processes } from './processRules';
import {
  anchorsOf, coupledTravelMm, isRotation, limitsOf, mateDofs, mateKinds, mateRefusal, mateValues, mobility, movableDofs, partOf,
  type Axis, type Dof, type MateInput,
} from './mates';
import {
  componentMotions, drivePastLimits, jointMotion, mateMotions, roleNames, roleSentence, roleStates, type MotionRole,
} from './motion';
import { componentBounds, type Assembling } from './useAssembly';
import type { Documents } from './useDocuments';
import { lengthText, type Modeling } from './useModeling';
import { useUnits } from '../units/UnitsContext';
import { METRIC, type Units } from '../units/units';

const number = (value: number, digits = 4) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: digits }).format(value);
/** Fine enough to read, short enough for one line: about a tenth of a millimetre. */
const coordinate = (valueMm: number, units: AuthoringUnit) => new Intl.NumberFormat('en-US', {
  maximumFractionDigits: { mm: 1, cm: 2, m: 3, in: 2 }[units],
}).format(Math.round(lengthFromMm(valueMm, units) * 1e6) / 1e6 || 0);
export const massText = (massKg: number, units: Units = METRIC) => units.text('mass', massKg, { digits: 4 });
const degrees = (radians: number) => radians * 180 / Math.PI;
const radians = (value: number) => value * Math.PI / 180;

/** A joint value between its stored form (mm, rad) and what the user reads. */
const shown = (dof: Dof, value: number, units: AuthoringUnit) =>
  Math.round((isRotation(dof) ? degrees(value) : lengthFromMm(value, units)) * 1000) / 1000 || 0;
const stored = (dof: Dof, value: number, units: AuthoringUnit) => isRotation(dof) ? radians(value) : lengthToMm(value, units);
const unitOf = (dof: Dof, units: AuthoringUnit) => isRotation(dof) ? '°' : units;
const dofNames: Record<Dof, string> = { rz: 'Rotation', tz: 'Travel', tx: 'Slide X', ty: 'Slide Y' };

export function jointText(mate: Mate, values: Record<Dof, number>, units: AuthoringUnit): string {
  const kind = mateKinds.find(item => item.kind === mate.kind)?.label ?? 'Not solved';
  const motion = jointMotion(mate);
  return [...(motion ? [roleNames[motion]] : []), kind, ...mateDofs(mate.kind).map(dof => `${number(shown(dof, values[dof], units))}${isRotation(dof) ? '°' : ` ${units}`}`)].join(' · ');
}

/* Mate limits apply to every freedom of the same sort: travel in mm, rotation in radians. */
type LimitText = { min: string; max: string };
const limitFields = (dofs: Dof[]) => [
  ...(dofs.some(dof => !isRotation(dof)) ? [{ key: 'translationMm' as const, dof: 'tz' as Dof, name: 'Travel limit' }] : []),
  ...(dofs.some(isRotation) ? [{ key: 'rotationRad' as const, dof: 'rz' as Dof, name: 'Rotation limit' }] : []),
];
const emptyLimits = () => ({ translationMm: { min: '', max: '' }, rotationRad: { min: '', max: '' } });

/** Blank on both sides means no limit; anything else needs both ends. */
function readLimits(text: ReturnType<typeof emptyLimits>, dofs: Dof[], units: AuthoringUnit): Mate['limits'] {
  const result: NonNullable<Mate['limits']> = { translationMm: null, rotationRad: null };
  for (const { key, dof, name } of limitFields(dofs)) {
    const { min, max } = text[key];
    if (!min.trim() && !max.trim()) continue;
    const range = [min, max].map(value => stored(dof, value.trim() ? Number(value) : NaN, units)) as [number, number];
    if (!range.every(Number.isFinite)) throw Error(`${name} needs a number for both minimum and maximum, or neither.`);
    if (range[0] > range[1]) throw Error(`${name} minimum must not exceed its maximum.`);
    result[key] = range;
  }
  return result.translationMm || result.rotationRad ? result : null;
}

function LimitInputs({ dofs, units, value, onChange }: {
  dofs: Dof[]; units: AuthoringUnit; value: ReturnType<typeof emptyLimits>; onChange: (next: ReturnType<typeof emptyLimits>) => void;
}) {
  return <>{limitFields(dofs).map(({ key, dof, name }) => <fieldset key={key} className="limit-fields">
    <legend>{name} ({unitOf(dof, units)})</legend>
    {(['min', 'max'] as const).map(end => <label key={end}>{end === 'min' ? 'Minimum' : 'Maximum'}
      <input aria-label={`${name} ${end === 'min' ? 'minimum' : 'maximum'}`} inputMode="decimal" placeholder="none" value={value[key][end]}
        onChange={event => onChange({ ...value, [key]: { ...value[key], [end]: event.target.value } as LimitText })} />
    </label>)}
  </fieldset>)}</>;
}

function Problem({ modeling }: { modeling: Modeling }) {
  return modeling.problem ? <p className="panel-problem" role="alert">{modeling.problem}</p> : null;
}

const motionChoices: Record<MateMotion, string> = {
  free: 'Free: moves passively', driven: 'Driven: an actuator moves it', static: 'Static: held in place',
};

/** Choose the two connectors, the joint, its axis and how it moves. */
export function MateForm({ modeling, onClose }: { modeling: Modeling; onClose: () => void }) {
  const { assembling, units } = modeling;
  const assembly = assembling.assembly!;
  const components = assembly.instances;
  // Only what was selected is chosen for the user, and not an anchored part, which cannot be the one that moves. A pair picked for them is a guess about their design.
  const [movingId, setMovingId] = useState(() => components.find(item => item.id === assembling.mating?.movingId && !item.grounded)?.id ?? '');
  const [baseId, setBaseId] = useState('');
  const [anchors, setAnchors] = useState({ base: 'center', moving: 'center' });
  const [kind, setKind] = useState<MateInput['kind']>('revolute');
  const [axis, setAxis] = useState<Axis>('Z');
  const [limits, setLimits] = useState(emptyLimits);
  const [motion, setMotion] = useState<MateMotion>('free');
  const [offset, setOffset] = useState(['', '', '']);
  const [invalid, setInvalid] = useState('');
  const first = assembling.matePick;
  const nameOf = (id: string) => components.find(item => item.id === id)?.name ?? 'a component';
  const chosenBoth = Boolean(baseId && movingId);
  const refused = chosenBoth ? mateRefusal(assembly, baseId, movingId) : null;
  const chosen = mateKinds.find(item => item.kind === kind)!;
  const pointsOf = (id: string) => id ? anchorsOf(assembly, id, assembling.rebuilt) : [];
  // A part with cuts or holes has no points until the kernel has built it.
  const unbuilt = chosenBoth && (!pointsOf(baseId).length || !pointsOf(movingId).length);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      setInvalid('');
      if (!chosenBoth) throw Error('Choose the base and the moving component.');
      const offsetMm = offset.map((text, i) => {
        const value = text.trim() ? Number(text) : 0;
        if (!Number.isFinite(value)) throw Error(`Offset ${'XYZ'[i]} needs a number, or nothing for none.`);
        return lengthToMm(value, units);
      }) as [number, number, number];
      assembling.createMate({ kind, axis, motion: chosen.dofs.length ? motion : null, limits: readLimits(limits, chosen.dofs, units), ...offsetMm.some(Boolean) && { offsetMm }, base: { instanceId: baseId, anchorId: anchors.base }, moving: { instanceId: movingId, anchorId: anchors.moving } });
    } catch (cause) { setInvalid(cause instanceof Error ? cause.message : String(cause)); }
  };
  const side = (label: 'Base' | 'Moving', id: string, choose: (next: string) => void) => {
    const key = label === 'Base' ? 'base' : 'moving';
    const points = pointsOf(id);
    return <div className="mate-side">
      <label>{label} component
        <select autoFocus={label === 'Base' ? !movingId : Boolean(movingId)} value={id} onChange={event => { choose(event.target.value); setAnchors(current => ({ ...current, [key]: 'center' })); }}>
          <option value="" disabled>Choose…</option>
          {components.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label>{label} point
        <select value={anchors[key]} disabled={!points.length} onChange={event => setAnchors(current => ({ ...current, [key]: event.target.value }))}>
          {points.length ? points.map(anchor => <option key={anchor.id} value={anchor.id}>{anchor.label}</option>)
            : <option value={anchors[key]}>{id ? 'Building…' : 'Choose a component first'}</option>}
        </select>
      </label>
    </div>;
  };

  return <form className="mate-form" onSubmit={submit}>
    <div className="panel-heading">
      <h2>New mate</h2>
      <button type="button" className="panel-close" aria-label="Cancel mate" onClick={onClose}>×</button>
    </div>
    <div className="mate-pick" role="status">
      <p><strong>Join by clicking.</strong> {first
        ? `${first.kind === 'face' ? 'A face' : first.kind === 'edge' ? 'An edge' : first.hole ? 'A hole' : 'A round face'} on ${nameOf(first.instanceId)} is chosen. Now click the same kind of thing on the part it joins to.`
        : 'Click a face, hole or edge on the part that moves, then one on the part it joins to. The part jumps into place and you choose the joint there. You can also drag a part onto another.'}</p>
      {first && <button type="button" onClick={assembling.clearPick}>Choose again</button>}
    </div>
    <p className="panel-note">Or choose exactly, with the keyboard:</p>
    {side('Base', baseId, setBaseId)}
    {side('Moving', movingId, setMovingId)}
    <div className="mate-side">
      <label>Mate type
        <select value={kind} onChange={event => setKind(event.target.value as MateInput['kind'])}>
          {mateKinds.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}
        </select>
      </label>
      <label>Axis
        <select value={axis} onChange={event => setAxis(event.target.value as Axis)}>
          {(['X', 'Y', 'Z'] as const).map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
    </div>
    <p className="panel-note">{chosen.hint} The moving point is brought onto the base point, or the offset away from it; parts are not turned.</p>
    <fieldset className="limit-fields">
      <legend>Offset from the base point ({units})</legend>
      {(['X', 'Y', 'Z'] as const).map((name, i) => <label key={name}>{name}
        <input aria-label={`Offset ${name}`} inputMode="decimal" placeholder="0" value={offset[i]}
          onChange={event => setOffset(current => current.map((text, at) => at === i ? event.target.value : text))} />
      </label>)}
    </fieldset>
    {chosen.dofs.length > 0 && <label className="panel-field">Motion
      <select value={motion} onChange={event => setMotion(event.target.value as MateMotion)}>
        {mateMotions.map(item => <option key={item} value={item}>{motionChoices[item]}</option>)}
      </select>
    </label>}
    <LimitInputs dofs={chosen.dofs} units={units} value={limits} onChange={setLimits} />
    <div className="panel-actions">
      <button type="submit" className="is-primary" disabled={!chosenBoth || Boolean(refused) || unbuilt}>Create mate</button>
    </div>
    {(refused || invalid) && <p className="panel-problem" role="alert">{refused || invalid}</p>}
    <Problem modeling={modeling} />
  </form>;
}

/** A joint value: type it exactly, or move the slider. */
function DofControl({ mate, dof, value, units, assembling }: {
  mate: Mate; dof: Dof; value: number; units: AuthoringUnit; assembling: Assembling;
}) {
  const held = !movableDofs(mate).length;
  const range = limitsOf(mate, dof);
  const current = shown(dof, value, units);
  const reach = isRotation(dof) ? 180 : Math.max(shown(dof, 500, units), Math.abs(current));
  const [min, max] = range ? range.map(end => shown(dof, end, units)) : [-reach, reach];
  const [text, setText] = useState<string | null>(null);
  const label = `${dofNames[dof]} (${unitOf(dof, units)})`;
  const drive = (next: number) => assembling.drive(mate.id, { [dof]: stored(dof, next, units) });
  // The slider moves the joint live and records one step when it is let go.
  const move = (next: number) => assembling.preview(mate.id, { [dof]: stored(dof, next, units) });
  const release = useEffectEvent((next: number) => drive(next));
  const slider = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // React's onChange is every step of a drag; the native change event is the release.
    const input = slider.current!;
    const changed = () => release(Number(input.value));
    input.addEventListener('change', changed);
    return () => input.removeEventListener('change', changed);
  }, []);
  const commit = () => {
    if (text !== null && text.trim() && Number.isFinite(Number(text))) drive(Number(text));
    setText(null);
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); }
  };
  return <div className="dof-control">
    <label>{label}
      <input inputMode="decimal" readOnly={held} data-app-undo={text === null ? '' : undefined} value={text ?? String(current)}
        onChange={event => setText(event.target.value)} onBlur={commit} onKeyDown={keys} />
    </label>
    <input ref={slider} type="range" disabled={held} data-app-undo="" aria-label={`${dofNames[dof]} slider`} aria-valuetext={`${current} ${unitOf(dof, units)}`}
      min={min} max={max} step="any" value={current}
      onChange={event => { setText(null); move(Number(event.target.value)); }}
      onKeyDown={event => {
        // step="any" gives the arrows no useful step of their own.
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        move(current + step * (event.shiftKey ? 10 : 1));
      }}
      // A held arrow key is one step too.
      onKeyUp={assembling.commitPreview} onBlur={assembling.commitPreview} />
    <p className="dof-range">{range ? `${number(min)} to ${number(max)}` : 'No limits'}</p>
  </div>;
}

type DriveText = { speed: string; min: string; max: string };
const driveKeys = (dof: Dof) => isRotation(dof)
  ? { speed: 'rotationRadPerS' as const, range: 'rotationRad' as const, name: 'Angle', speedName: 'Turning speed' }
  : { speed: 'translationMmPerS' as const, range: 'translationMm' as const, name: 'Travel', speedName: 'Sliding speed' };
/** One drive entry per sort of freedom: a planar mate's two slides share theirs. */
const driveDofs = (dofs: Dof[]): Dof[] => dofs.filter((dof, i) => dofs.findIndex(other => isRotation(other) === isRotation(dof)) === i);

/** What a driven joint has to do. A motor that drives it is checked against it (see `library/motorTorque.ts`). */
function DriveForm({ mate, units, assembling }: { mate: Mate; units: AuthoringUnit; assembling: Assembling }) {
  const dofs = driveDofs(mateDofs(mate.kind));
  const [text, setText] = useState<Partial<Record<Dof, DriveText>>>(() => Object.fromEntries(dofs.map(dof => {
    const keys = driveKeys(dof), speed = mate.drive?.[keys.speed] ?? null, range = mate.drive?.[keys.range] ?? null;
    const read = (value: number | null) => value === null ? '' : String(shown(dof, value, units));
    return [dof, { speed: read(speed), min: read(range?.[0] ?? null), max: read(range?.[1] ?? null) }];
  })));
  const [invalid, setInvalid] = useState('');
  const apply = (event: FormEvent) => {
    event.preventDefault();
    const drive: MateDrive = { rotationRadPerS: null, translationMmPerS: null, rotationRad: null, translationMm: null };
    try {
      setInvalid('');
      for (const dof of dofs) {
        const { speed, min, max } = text[dof]!, keys = driveKeys(dof);
        if (speed.trim()) {
          const value = stored(dof, Number(speed), units);
          if (!(value > 0) || !Number.isFinite(value)) throw Error(`${keys.speedName} must be a number above zero.`);
          drive[keys.speed] = value;
        }
        if (!min.trim() && !max.trim()) continue;
        const range = [min, max].map(value => stored(dof, value.trim() ? Number(value) : NaN, units)) as [number, number];
        if (!range.every(Number.isFinite)) throw Error(`${keys.name} range needs a number for both ends, or neither.`);
        if (range[0] > range[1]) throw Error(`${keys.name} range minimum must not exceed its maximum.`);
        drive[keys.range] = range;
      }
      assembling.setDrive(mate.id, Object.values(drive).some(value => value !== null) ? drive : null);
    } catch (cause) { setInvalid(cause instanceof Error ? cause.message : String(cause)); }
  };
  return <form className="drive-form" aria-label="Drive" onSubmit={apply}>
    <h3>Drive</h3>
    <p className="panel-note">What the joint has to do. A motor that drives it is checked against the angle range and the speed. All fields are optional.</p>
    {dofs.map(dof => {
      const keys = driveKeys(dof), unit = unitOf(dof, units);
      const field = (key: keyof DriveText, label: string, name: string) => <label>{label}
        <input aria-label={name} inputMode="decimal" placeholder="not set" value={text[dof]![key]}
          onChange={event => setText({ ...text, [dof]: { ...text[dof]!, [key]: event.target.value } })} />
      </label>;
      return <div key={dof}>
        {field('speed', `${keys.speedName} (${unit}/s)`, keys.speedName)}
        <fieldset className="limit-fields">
          <legend>{keys.name} range ({unit})</legend>
          {field('min', 'Minimum', `${keys.name} range minimum`)}
          {field('max', 'Maximum', `${keys.name} range maximum`)}
        </fieldset>
      </div>;
    })}
    <div className="panel-actions"><button type="submit">Apply drive</button></div>
    {drivePastLimits(mate) && <p className="panel-problem">The drive range reaches past the joint limits. The limits win.</p>}
    {invalid && <p className="panel-problem" role="alert">{invalid}</p>}
  </form>;
}

/** A slider that rides a rack turned by a pinion. The jaws of a parallel gripper are two of these on one pinion, so one turn opens and closes both. */
function PinionForm({ mate, units, assembling }: { mate: Mate; units: AuthoringUnit; assembling: Assembling }) {
  const assembly = assembling.shown!;
  const { coupling } = mate;
  const turns = assembly.mates.filter(item => item.kind === 'revolute' && !item.coupling);
  const [leaderId, setLeaderId] = useState(coupling?.mateId ?? turns[0]?.id ?? '');
  const [radius, setRadius] = useState(coupling ? String(shown('tz', coupling.pinionRadiusMm, units)) : '');
  const [opposite, setOpposite] = useState(Boolean(coupling?.opposite));
  const [invalid, setInvalid] = useState('');
  const leader = assembly.mates.find(item => item.id === leaderId);
  const apply = (event: FormEvent) => {
    event.preventDefault();
    setInvalid('');
    const value = stored('tz', Number(radius), units);
    if (!radius.trim() || !(value > 0) || !Number.isFinite(value)) { setInvalid('The pinion radius must be a number above zero.'); return; }
    if (!leader) { setInvalid('Choose the revolute joint that carries the pinion.'); return; }
    assembling.setCoupling(mate.id, { mateId: leader.id, pinionRadiusMm: value, ...opposite ? { opposite: true } : {} });
  };
  // What the limits of the pinion's turn give: the stroke this jaw has.
  const turn = coupling ? assembly.mates.find(item => item.id === coupling.mateId)?.limits?.rotationRad : null;
  const reach = coupling && turn ? [turn[0], turn[1]].map(angle => coupledTravelMm(coupling, angle)).sort((a, b) => a - b) : null;
  const travel = reach ? mate.limits?.translationMm ? [Math.max(reach[0]!, mate.limits.translationMm[0]), Math.min(reach[1]!, mate.limits.translationMm[1])] : reach : null;
  return <form className="pinion-form" aria-label="Rack and pinion" onSubmit={apply}>
    <h3>Rack and pinion</h3>
    <p className="panel-note">{coupling
      ? `Moved by the turn of ${assembly.mates.find(item => item.id === coupling.mateId)?.name ?? 'a pinion'}, which slides it the pinion radius times the turn. Turn the pinion to open and close the gripper.`
      : 'Let a pinion move this jaw instead of moving it on its own. Give two jaws the same pinion and one turn opens and closes both.'}</p>
    {coupling && travel && <p className="panel-note" role="status">Its stroke over the pinion's limits: {number(shown('tz', travel[0]!, units))} to {number(shown('tz', travel[1]!, units))} {units}.</p>}
    {!turns.length && !coupling ? <p className="panel-note">No revolute joint is free to be a pinion yet. Mate the pinion to the body with a revolute joint first.</p> : <>
      <label className="panel-field">Turned by
        <select aria-label="Pinion joint" value={leaderId} onChange={event => setLeaderId(event.target.value)}>
          {(coupling ? assembly.mates.filter(item => item.id === coupling.mateId || turns.includes(item)) : turns).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="panel-field">Pinion radius ({units})
        <input aria-label="Pinion radius" inputMode="decimal" placeholder="for example 8" value={radius} onChange={event => setRadius(event.target.value)} />
      </label>
      <label className="panel-check">
        <input type="checkbox" checked={opposite} onChange={event => setOpposite(event.target.checked)} />
        Slides the other way
      </label>
      <div className="panel-actions">
        <button type="submit">{coupling ? 'Update rack and pinion' : 'Follow the pinion'}</button>
        {coupling && <button type="button" onClick={() => assembling.setCoupling(mate.id, null)}>Move on its own</button>}
      </div>
    </>}
    {invalid && <p className="panel-problem" role="alert">{invalid}</p>}
  </form>;
}

export function MatePanel({ modeling, mate, onResize, onClose }: { modeling: Modeling; mate: Mate; onResize: (offer: HoleOffer) => void; onClose: () => void }) {
  const { assembling, units } = modeling;
  const assembly = assembling.shown!;
  const fit = holeFitNotes(assembly, assembling.library, assembling.rebuilt).find(note => note.mateId === mate.id);
  const system = useUnits();
  const values = mateValues(assembly, mate);
  const dofs = mateDofs(mate.kind);
  const name = (id: string) => assembly.instances.find(item => item.id === id)!.name;
  const motions = componentMotions(assembly);
  const end = (id: string) => {
    const role = motions.get(id)!.role;
    return `${name(id)} (${role ? roleStates[role] : 'Not solved'})`;
  };
  const motion = jointMotion(mate);
  const text = () => {
    const result = emptyLimits();
    for (const { key, dof } of limitFields(dofs)) {
      const range = mate.limits?.[key];
      if (range) result[key] = { min: String(shown(dof, range[0], units)), max: String(shown(dof, range[1], units)) };
    }
    return result;
  };
  const [limits, setLimits] = useState(text);
  const [invalid, setInvalid] = useState('');
  const apply = (event: FormEvent) => {
    event.preventDefault();
    try {
      setInvalid('');
      assembling.setLimits(mate.id, readLimits(limits, dofs, units));
    } catch (cause) { setInvalid(cause instanceof Error ? cause.message : String(cause)); }
  };

  return <>
    <div className="panel-heading">
      <h2>{mate.name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={onClose}>×</button>
    </div>
    <p className="panel-note">{mateKinds.find(item => item.kind === mate.kind)?.label ?? 'Not solved'} · {end(mate.ends[0].instanceId)} to {end(mate.ends[1].instanceId)}</p>
    {fit && <div className="mate-fit-note">
      <p><strong>Note.</strong> {system.prose(fit.text)}</p>
      {fit.offers.length > 0 && <div className="panel-actions">
        {fit.offers.map(offer => <button key={offer.label} type="button" onClick={() => onResize(offer)}>Review: {lowerFirst(system.prose(offer.label))}</button>)}
      </div>}
    </div>}
    {!dofs.length && <p>{mate.kind === 'fastened' ? 'Static. Fastened components move together.' : 'This connection is recorded but does not constrain motion.'}</p>}
    {dofs.length > 0 && <fieldset className="motion-choice">
      <legend>Motion</legend>
      {mateMotions.map(item => <label key={item}>
        <input type="radio" name={`motion-${mate.id}`} value={item} checked={motion === item} onChange={() => assembling.setMotion(mate.id, item)} />
        <span>{roleNames[item]}</span>
      </label>)}
    </fieldset>}
    {motion === 'static' && dofs.length > 0 && <p className="panel-note">Held at this position. Choose Driven or Free to move it.</p>}
    {dofs.map(dof => <DofControl key={dof} mate={mate} dof={dof} value={values[dof]} units={units} assembling={assembling} />)}
    {assembling.canRange(mate.id) && <div className="panel-actions"><button type="button" onClick={() => assembling.startRange(mate.id)}>Set range by dragging</button></div>}
    {motion === 'driven' && !mate.coupling && <DriveForm key={JSON.stringify([mate.drive, units])} mate={mate} units={units} assembling={assembling} />}
    {mate.kind === 'slider' && <PinionForm key={JSON.stringify([mate.coupling, units, assembly.mates.length])} mate={mate} units={units} assembling={assembling} />}
    {dofs.length > 0 && <details className="mate-limits">
      <summary>Limits</summary>
      <form onSubmit={apply}>
        <LimitInputs dofs={dofs} units={units} value={limits} onChange={setLimits} />
        <div className="panel-actions"><button type="submit">Apply limits</button></div>
      </form>
    </details>}
    <div className="panel-actions"><button type="button" onClick={() => assembling.deleteMate(mate.id)}>Delete mate</button></div>
    {invalid && <p className="panel-problem" role="alert">{invalid}</p>}
  </>;
}

/** Placement, mass and the commands for one component. */
export function ComponentDetails({ modeling, documents, instanceId, onUsedBy }: {
  modeling: Modeling; documents: Documents; instanceId: string;
  /** Open what the design says about this component's part. Offered for a library part, which has no document of its own to open. */
  onUsedBy?: (instanceId: string) => void;
}) {
  const { assembling, units } = modeling;
  const system = useUnits();
  const assembly = assembling.shown!;
  const instance = assembly.instances.find(item => item.id === instanceId);
  if (!instance) return null;
  const part = partOf(assembly, instanceId);
  const bounds = componentBounds(assembly, instanceId, assembling.rebuilt);
  const center = bounds.min.clone().add(bounds.max).multiplyScalar(0.5).toArray();
  const weight = partWeight(part, assembling.rebuilt, assembling.library);
  const role = componentMotions(assembly).get(instanceId)!.role;
  const published = itemFor(part, assembling.library)?.mass;
  const newer = assembling.newer.get(instanceId);
  return <>
    <dl>
      <div><dt>Center X, Y, Z</dt><dd>{center.map(value => lengthText(Math.round(value * 1000) / 1000 || 0, units)).join(', ')} {units}</dd></div>
      <div><dt>Weight</dt><dd title={published && weight && weight.basis !== 'measured' ? `${weight.basis === 'estimated' ? 'Estimated' : 'Published'} mass, ${assembling.library.source(published.sourceId)?.issuingBody ?? ''}` : part.material?.name}>{
        weight ? <WeightValue weight={weight} units={system} />
          : isBought(part) ? 'No published mass' : densityOf(part) === null ? 'No material' : 'Not built yet'}</dd></div>
      {part.manufacturing && <div><dt>Process</dt><dd>{processes[part.manufacturing.process].name}</dd></div>}
    </dl>
    {weight && <p className="panel-note weight-note">{weightNote(weight, system)}</p>}
    {weight && <WeightWorking weight={weight} units={system} />}
    <label className="panel-field">Motion role
      <select value={role ?? ''} aria-describedby="motion-role-note" onChange={event => assembling.setRole(instanceId, event.target.value as MotionRole)}>
        {role === null && <option value="" disabled>Not solved</option>}
        {(Object.keys(roleNames) as MotionRole[]).map(item => <option key={item} value={item}>{roleNames[item]}</option>)}
      </select>
    </label>
    <p className="panel-note" id="motion-role-note">{roleSentence(assembly, instanceId)}</p>
    <div className="panel-actions">
      <button type="button" disabled={assembly.instances.length < 2} onClick={() => assembling.startMate(instanceId)}>Mate…</button>
      <button type="button" onClick={() => assembling.remove(instanceId)}>Remove</button>
    </div>
    {!isLibraryPart(part) && <div className="panel-actions">
      <button type="button" disabled={documents.busy} onClick={() => void documents.openPart(part)}>Open part</button>
    </div>}
    {isLibraryPart(part) && onUsedBy && <div className="panel-actions">
      <button type="button" onClick={() => onUsedBy(instanceId)}>How the design uses this part</button>
    </div>}
    {newer && <div className="panel-actions">
      <button type="button" onClick={() => assembling.update(instanceId, newer)}>Update to revision {newer.revision}</button>
    </div>}
    <GraspPointSection assembling={assembling} instanceId={instanceId} units={units} />
  </>;
}

/** Where the gripper holds a part. It is on the component the jaws slide on and moves with it. */
function GraspPointSection({ assembling, instanceId, units }: { assembling: Assembling; instanceId: string; units: AuthoringUnit }) {
  const assembly = assembling.shown!;
  const gripper = gripperOf(assembly);
  const point = assembly.graspPoint;
  const world = graspWorld(assembly);
  const here = point?.instanceId === instanceId;
  const holds = gripper?.bodyId === instanceId;
  const [text, setText] = useState<string[] | null>(null);
  const [invalid, setInvalid] = useState('');
  if (!here && !holds) return null;
  const name = assembly.instances.find(item => item.id === instanceId)?.name ?? 'this component';
  const current = world ? world.map(value => String(shown('tz', value, units))) : ['', '', ''];
  const fields = text ?? current;
  const apply = (event: FormEvent) => {
    event.preventDefault();
    setInvalid('');
    const values = fields.map(value => value.trim() ? stored('tz', Number(value), units) : NaN);
    if (!values.every(Number.isFinite)) { setInvalid('The grasp point needs a number for each of X, Y and Z.'); return; }
    assembling.setGrasp(instanceId, values as [number, number, number], 'entered');
    setText(null);
  };
  return <section className="grasp-point" aria-label="Grasp point">
    <h3>Grasp point</h3>
    <p className="panel-note">Where the gripper holds a part. It stays on {name} and moves with it, and the payload's reach is read from it.</p>
    <p role="status">{point && here && world
      ? `Set ${point.basis === 'between-jaws' ? 'between the jaws' : 'by hand'}, at ${world.map(value => lengthText(Math.round(value * 1000) / 1000 || 0, units)).join(', ')} ${units}.`
      : point && !here ? 'It is set on another component.' : 'Not set yet.'}</p>
    {holds && <div className="panel-actions">
      <button type="button" disabled={gripper!.jawIds.length < 2} onClick={() => assembling.graspBetweenJaws()}>Set between the jaws</button>
      {here && <button type="button" onClick={() => assembling.clearGrasp()}>Clear</button>}
    </div>}
    {holds && <form className="grasp-fields" aria-label="Grasp point position" onSubmit={apply}>
      {(['X', 'Y', 'Z'] as const).map((axis, i) => <label key={axis}>{axis} ({units})
        <input aria-label={`Grasp point ${axis}`} inputMode="decimal" value={fields[i]} onChange={event => setText(fields.map((value, at) => at === i ? event.target.value : value))} />
      </label>)}
      <div className="panel-actions"><button type="submit">Set position</button></div>
    </form>}
    {invalid && <p className="panel-problem" role="alert">{invalid}</p>}
  </section>;
}

/** Freedom, mass and center of mass of the whole assembly, under the tree. */
export function AssemblySummary({ assembling, units, building, showMotionLabels, onShowMotionLabels }: {
  assembling: Assembling; units: AuthoringUnit; building: boolean;
  showMotionLabels: boolean; onShowMotionLabels: (show: boolean) => void;
}) {
  const system = useUnits();
  const assembly = assembling.shown!;
  const { dof, grounded, loops } = mobility(assembly);
  const mass = massRollUp(assembly, assembling.rebuilt, assembling.library);
  // A total that leaves out a part still being built would read as the answer.
  const waiting = mass.unbuilt.length ? building ? 'Building…' : 'Unknown' : null;
  const standard = assembly.instances.filter(instance => isBought(resolvePart(assembly, instance.reference))).length;
  const weighed = standard - mass.unpublished.length;
  return <section className="assembly-summary" aria-label="Assembly properties">
    <dl>
      <div><dt>Degrees of freedom</dt><dd>{dof ?? 'Not solved'}</dd></div>
      <div><dt>Weight</dt><dd>{waiting ?? (mass.counted ? massText(mass.massKg, system) : 'Unknown')}</dd></div>
      <div><dt>Center of mass</dt><dd>{mass.centerMm ? `${mass.centerMm.map(value => coordinate(value, units)).join(', ')}\u00a0${units}` : waiting ?? 'Unknown'}</dd></div>
    </dl>
    {mass.counted > 0 && !waiting && <p>{basisSummary(mass)}</p>}
    <PlanCoverageNote rollUp={mass} />
    {mass.missing.length > 0 && <p>{mass.counted ? 'Totals leave out' : 'No mass is known for'} {mass.missing.length} of {assembly.instances.length}.
      {mass.missing.length > mass.unpublished.length && ' Materials come from saved part documents: set one there, then insert or update the component.'}
      {mass.unpublished.length > 0 && ` No published mass: ${[...new Set(mass.unpublished)].join(', ')}.`}</p>}
    {weighed > 0 && <p>Standard parts count their published mass{mass.bases.estimated.count > 0 && ', or an estimate from their size where none is published'}, placed at the middle of their simplified shape.</p>}
    {!grounded && <p>Nothing is anchored, so the whole assembly floats.</p>}
    {loops > 0 && <p className="is-warning">A closed loop of mates keeps its saved placement. Only open chains move.</p>}
    <label className="panel-check">
      <input type="checkbox" checked={assembling.showCenterOfMass} disabled={!mass.centerMm} onChange={event => assembling.setShowCenterOfMass(event.target.checked)} />
      Show center of mass
    </label>
    <label className="panel-check">
      <input type="checkbox" checked={showMotionLabels} onChange={event => onShowMotionLabels(event.target.checked)} />
      Show motion labels
    </label>
  </section>;
}

export function InsertDialog({ documents, assembling, dialog, onStandard }: {
  documents: Documents; assembling: Assembling; dialog: RefObject<HTMLDialogElement | null>; onStandard: () => void;
}) {
  const parts = documents.savedDocuments.map(item => item.file.document).filter((item): item is PartDocument => item.kind === 'part')
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const solid = parts.filter(part => part.body), empty = parts.length - solid.length;
  return <dialog ref={dialog} className="precision-dialog" aria-labelledby="insert-title">
    <h2 id="insert-title">Insert a component</h2>
    <ul className="saved-list insert-standard"><li>
      <button type="button" onClick={() => { dialog.current?.close(); onStandard(); }}>
        <span className="kind-glyph kind-part" aria-hidden="true" />
        <span className="saved-name">Standard part…</span>
        <span className="saved-meta">Screws, bearings and motors with published ratings</span>
      </button>
    </li></ul>
    {!solid.length ? <p>No saved part has a solid yet. Create a part, extrude a sketch and save it.</p>
      : <ul className="saved-list">
        {solid.map(part => <li key={part.id}>
          <button type="button" onClick={() => { dialog.current?.close(); assembling.insert(part); }}>
            <span className="kind-glyph kind-part" aria-hidden="true" />
            <span className="saved-name">{part.name}</span>
            <span className="saved-meta">{part.material?.name ?? 'No material'} · revision {part.revision}</span>
          </button>
        </li>)}
      </ul>}
    {empty > 0 && <p>{empty === 1 ? '1 saved part has' : `${empty} saved parts have`} no solid yet and cannot be inserted.</p>}
    {solid.length > 0 && <p>Choose a part, then click in the view where it goes. Escape puts it at the origin.</p>}
    <div className="dialog-actions">
      <button type="button" className="dialog-cancel" onClick={() => dialog.current?.close()}>Cancel</button>
    </div>
  </dialog>;
}
