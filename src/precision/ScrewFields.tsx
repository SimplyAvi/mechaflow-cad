/* The screw or pin a hole is made for, or one modeled as its own part: kind, size, length and grade from the
 * standard's table, and whether it would shear off under a load stated across it. */
import { useContext, useState } from 'react';
import { shearSentence } from '../library/bolts';
import { shearPlanesAsDrawn } from '../library/fasteners';
import { planesCaution } from '../library/shearPlanes';
import { clearanceThread, tappingThread } from '../library/holeSizes';
import {
  pinDims, pinDiameters, pinFitLabels, pinFitsOfType, pinFitText, pinGrades, pinLengths, pinReferenceFor, pinShearMpa, pinShearPerPlaneN, pinTypeIds, pinTypes,
} from '../library/pinStandards';
import {
  designationOfKey, fitLabels, fitsOfType, followsStandard, gradesOfType, holeDiameterMm, isThreadedFit, lengthsOf, lengthText,
  referenceFor, screwDims, screwTypeIds, screwTypes, shearPerPlaneN, standardName, threadKey, threadsOfType, type ThreadInfo,
} from '../library/standards';
import { lengthFieldText } from '../units/typedLength';
import { useUnits } from '../units/UnitsContext';
import { isPinHole, type HoleFit, type HoleStandard, type PinFit, type PinGrade, type PinHoleStandard, type PinReference, type PinType, type ScrewGrade, type ScrewHoleStandard, type ScrewReference, type ScrewType } from './documents';
import { draftDiameter, type FeatureDraft } from './featureDraft';
import { SafetyFactorContext } from './safetyFactorContext';
import type { Modeling } from './useModeling';

const seriesLabels: Record<ThreadInfo['series'], string> = { 'Metric coarse': 'Metric', 'Metric fine': 'Metric fine', UNC: 'Inch UNC', UNF: 'Inch UNF', ST: 'Tapping (ST)' };

/** The sizes a kind of screw comes in, grouped by thread series. */
function sizeOptions(type: ScrewType, label: (thread: ThreadInfo) => string) {
  const offered = threadsOfType(type);
  return [...new Set(offered.map(thread => thread.series))].map(series => <optgroup key={series} label={seriesLabels[series]}>
    {offered.filter(thread => thread.series === series).map(thread => <option key={thread.designation} value={threadKey(thread.designation)}>{label(thread)}</option>)}
  </optgroup>);
}

/** The same size in another kind of screw, or the nearest that kind has. */
function threadFor(type: ScrewType, thread: string): string {
  const offered = threadsOfType(type);
  if (offered.some(item => item.designation === thread)) return thread;
  const wanted = threadsOfType('socket-head').concat(threadsOfType('self-tapping')).find(item => item.designation === thread)?.diameterMm ?? 5;
  return offered.reduce((best, item) => Math.abs(item.diameterMm - wanted) < Math.abs(best.diameterMm - wanted) ? item : best).designation;
}

const typeOptions = screwTypeIds.map(type => <option key={type} value={type}>{screwTypes[type].label}</option>);
const gradeOptions = (type: ScrewType, thread: string) => gradesOfType(type, thread).map(grade => <option key={grade} value={grade}>{grade === 'tapping' ? 'Hardened' : grade}</option>);

const pinTypeOptions = pinTypeIds.map(type => <option key={type} value={type}>{pinTypes[type].label}, {pinTypes[type].standard}</option>);
const pinGradeOptions = (type: PinType) => pinTypes[type].grades.map(grade => <option key={grade} value={grade}>{pinGrades[grade].label}</option>);
/** The thread of this kind of screw nearest a diameter, for a hole that was a pin's. */
const threadNear = (type: ScrewType, diameterMm: number): string => threadsOfType(type).reduce((best, item) => Math.abs(item.diameterMm - diameterMm) < Math.abs(best.diameterMm - diameterMm) ? item : best).designation;

type HoleDraft = Extract<FeatureDraft, { kind: 'hole' }>;

/** A hole by type and screw size, which fill the diameter in and name the screw it is for. A diameter typed by hand is its own size. */
export function HoleScrew({ modeling, draft }: { modeling: Modeling; draft: HoleDraft }) {
  const { units, editor } = modeling;
  const diameterMm = draftDiameter(draft, units);
  const followed = draft.standard && followsStandard(diameterMm, draft.standard) ? draft.standard : null;
  const standard = followed && !isPinHole(followed) ? followed : null;
  const pin = isPinHole(followed ?? undefined) ? followed as PinHoleStandard : null;
  const held = draft.standard && !isPinHole(draft.standard) ? draft.standard : null;
  // A hole made before screws were named reads its size back from the diameter.
  const clearance = clearanceThread(diameterMm), tapping = tappingThread(diameterMm);
  const [wanted, setWanted] = useState<HoleFit>(held?.fit ?? (draft.id && !clearance && tapping ? 'tapped' : 'normal'));
  const type: ScrewType = held?.type ?? 'socket-head';
  const fit = standard?.fit ?? (fitsOfType(type).includes(wanted) ? wanted : fitsOfType(type)[0]);
  const size = standard ? threadKey(standard.thread) : (isThreadedFit(wanted) ? tapping : clearance) ?? '';
  const kind = fit === 'pilot' ? 'pilot' : fit === 'tapped' ? 'tapMm' : 'holeMm';
  const inUnits = (mm: number) => lengthFieldText(mm, units);

  /** Name a screw, and size the hole to it. */
  const make = (next: { type?: ScrewType; thread?: string; fit?: HoleFit; grade?: ScrewGrade; lengthMm?: number | null }) => {
    const nextType = next.type ?? type;
    const nextFit = next.fit && fitsOfType(nextType).includes(next.fit) ? next.fit : fitsOfType(nextType).includes(fit) ? fit : fitsOfType(nextType)[0];
    setWanted(nextFit);
    const thread = next.thread ?? standard?.thread ?? (size ? designationOfKey(size) : pin ? threadNear(nextType, pin.diameterMm) : undefined);
    if (!thread) return;
    const fitted = threadFor(nextType, thread);
    const lengthMm = next.lengthMm !== undefined ? next.lengthMm : standard?.lengthMm ?? null;
    const made: ScrewHoleStandard = {
      ...referenceFor(nextType, fitted, { grade: next.grade ?? held?.grade }),
      lengthMm: lengthMm !== null && lengthsOf(fitted).includes(lengthMm) ? lengthMm : null, fit: nextFit,
    };
    const drilled = holeDiameterMm(made);
    if (drilled !== undefined) editor.change({ standard: made, diameter: inUnits(drilled) });
  };

  /** Name a pin, and size the hole to it. */
  const makePin = (next: { type?: PinType; diameterMm?: number; fit?: PinFit; grade?: PinGrade; lengthMm?: number | null }) => {
    const nextType = next.type ?? pin?.type ?? 'dowel-hardened', fits = pinFitsOfType(nextType);
    const reference = pinReferenceFor(nextType, next.diameterMm ?? pin?.diameterMm ?? (diameterMm > 0 ? diameterMm : 6), { grade: next.grade ?? pin?.grade });
    const lengthMm = next.lengthMm !== undefined ? next.lengthMm : pin?.lengthMm ?? null;
    const made: PinHoleStandard = {
      ...reference, fit: [next.fit, pin?.fit].find((item): item is PinFit => Boolean(item && fits.includes(item))) ?? fits[0],
      lengthMm: lengthMm !== null && pinLengths(nextType, reference.diameterMm).includes(lengthMm) ? lengthMm : null,
    };
    editor.change({ standard: made, diameter: inUnits(made.diameterMm) });
  };
  const pickType = (value: string) => {
    if (value === 'pin') makePin({});
    else make({ fit: value === 'tapMm' ? 'tapped' : value === 'pilot' ? 'pilot' : 'normal' });
  };

  return <>
    <div className="panel-pair">
      <label className="panel-field">Hole type
        <select value={pin ? 'pin' : kind} onChange={event => pickType(event.target.value)}>
          {type === 'self-tapping' ? <option value="pilot">Pilot</option> : <>
            {type !== 'set' && <option value="holeMm">Clearance</option>}
            <option value="tapMm">Tap drill</option>
          </>}
          <option value="pin">For a pin</option>
        </select>
      </label>
      {pin ? <PinSelects pin={pin} make={makePin} inUnits={inUnits} units={units} /> : <>
      <label className="panel-field">Screw size
        <select value={size} onChange={event => make({ thread: designationOfKey(event.target.value) })}>
          <option value="" disabled>Custom</option>
          {sizeOptions(type, thread => {
            const drilled = holeDiameterMm({ type, thread: thread.designation, fit });
            return drilled === undefined ? threadKey(thread.designation) : `${threadKey(thread.designation)}, ${inUnits(drilled)} ${units}`;
          })}
        </select>
      </label>
      {size && <label className="panel-field panel-wide">Screw
        <select value={standard ? type : ''} onChange={event => make({ type: event.target.value as ScrewType })}>
          {!standard && <option value="" disabled>None named</option>}
          {typeOptions}
        </select>
      </label>}
      {standard && <label className="panel-field panel-wide">Screw length
        <select value={standard.lengthMm ?? ''} onChange={event => make({ lengthMm: event.target.value === '' ? null : Number(event.target.value) })}>
          <option value="">To suit the joint</option>
          {lengthsOf(standard.thread).map(length => <option key={length} value={length}>{lengthText(standard.thread, length)}</option>)}
        </select>
      </label>}
      {standard && !isThreadedFit(fit) && <label className="panel-field">Clearance fit
        <select value={fit} onChange={event => make({ fit: event.target.value as HoleFit })}>
          {fitsOfType(type).filter(item => !isThreadedFit(item)).map(item => <option key={item} value={item}>{fitLabels[item].replace(' clearance', '')}</option>)}
        </select>
      </label>}
      {standard && <label className="panel-field">Strength grade
        <select value={standard.grade} onChange={event => make({ grade: event.target.value as ScrewGrade })}>{gradeOptions(type, standard.thread)}</select>
      </label>}
      {kind === 'tapMm' && <p className="panel-note panel-wide">{standard
        ? `Drilled for tapping ${standard.thread}. The thread is drawn on the hole and called out on the drawing; it is not cut.`
        : 'The hole is drilled for tapping. The thread is not modeled: use Thread to record its size.'}</p>}
      {kind === 'pilot' && <p className="panel-note panel-wide">A pilot of 0.8 of the screw, the maker's figure for forming a thread in ABS plastics. Type another diameter for other materials.</p>}
      {standard && <p className="panel-note panel-wide">{standardName(type, standard.thread)}. Add fasteners in an assembly places this screw.</p>}
      </>}
    </div>
    {followed && <HoleShear key={followed.component} modeling={modeling} draft={draft} standard={followed} />}
  </>;
}

/** The pin a hole is made for: its standard, diameter, fit, length and steel. */
function PinSelects({ pin, make, inUnits, units }: {
  pin: PinHoleStandard; units: string; inUnits: (mm: number) => string;
  make: (next: { type?: PinType; diameterMm?: number; fit?: PinFit; grade?: PinGrade; lengthMm?: number | null }) => void;
}) {
  const fits = pinFitsOfType(pin.type), { head } = pinDims(pin);
  return <>
    <label className="panel-field">Pin size
      <select value={pin.diameterMm} onChange={event => make({ diameterMm: Number(event.target.value) })}>
        {pinDiameters(pin.type).map(size => <option key={size} value={size}>Ø{inUnits(size)} {units}</option>)}
      </select>
    </label>
    <label className="panel-field panel-wide">Pin
      <select value={pin.type} onChange={event => make({ type: event.target.value as PinType })}>{pinTypeOptions}</select>
    </label>
    <label className="panel-field panel-wide">Pin length
      <select value={pin.lengthMm ?? ''} onChange={event => make({ lengthMm: event.target.value === '' ? null : Number(event.target.value) })}>
        <option value="">To suit the joint</option>
        {pinLengths(pin.type, pin.diameterMm).map(length => <option key={length} value={length}>{inUnits(length)} {units}</option>)}
      </select>
    </label>
    {fits.length > 1 && <label className="panel-field panel-wide">Fit in the hole
      <select value={pin.fit} onChange={event => make({ fit: event.target.value as PinFit })}>
        {fits.map(item => <option key={item} value={item}>{pinFitLabels[item]}</option>)}
      </select>
    </label>}
    {pinTypes[pin.type].grades.length > 1 && <label className="panel-field panel-wide">Pin steel
      <select value={pin.grade} onChange={event => make({ grade: event.target.value as PinGrade })}>{pinGradeOptions(pin.type)}</select>
    </label>}
    <p className="panel-note panel-wide">{pinFitText(pin.type, pin.diameterMm, pin.fit)}. {pinTypes[pin.type].standard}. Add fasteners in an assembly places this pin{head ? ', head on the outer face' : ''}.</p>
  </>;
}

/** Whether the named screw or pin would shear off under a load stated for this hole. */
function HoleShear({ modeling, draft, standard }: { modeling: Modeling; draft: HoleDraft; standard: HoleStandard }) {
  const { editor, part } = modeling;
  const units = useUnits();
  const factor = useContext(SafetyFactorContext);
  const check = draft.check;
  const pin = isPinHole(standard) ? standard : null, noun = standard.component;
  const [text, setText] = useState(check ? units.value('force', check.shearN) : '');
  const stated = check && 'strengthMpa' in check ? check.strengthMpa : undefined;
  const [strengthText, setStrengthText] = useState(stated === undefined ? '' : units.value('stress', stated));
  const [asked, setAsked] = useState(Boolean(check?.shearN));
  // The walls the hole already drills say how many planes would cut the screw or pin.
  const counted = part && draft.id && modeling.finished ? shearPlanesAsDrawn(part, draft.id, () => ({ solid: modeling.finished!, revision: '' })) : null;
  const planes = check?.planes ?? counted, through = check && 'through' in check ? check.through : 'threads';
  const caution = planesCaution(check?.planes, counted, 'the hole as drawn');
  const typed = strengthText.trim() ? units.read('stress', strengthText, stated) : null;
  const badStrength = typed !== null && !(typed.ok && typed.value > 0 && typed.value <= 1e5);
  const capacity = isPinHole(standard) ? pinShearPerPlaneN(standard, stated) : shearPerPlaneN(standard, through);
  const read = text.trim() ? units.read('force', text, check?.shearN) : null;
  const load = read?.ok && read.value >= 0 && read.value <= 1e9 ? read.value : null;
  const keep = (patch: { shearN?: number; planes?: number | null; through?: 'threads' | 'shank'; strengthMpa?: number | undefined }) => {
    const next = { shearN: check?.shearN ?? 0, planes: check?.planes ?? null, ...patch };
    const strengthMpa = 'strengthMpa' in patch ? patch.strengthMpa : stated;
    editor.change({ check: pin ? { shearN: next.shearN, planes: next.planes, ...strengthMpa !== undefined && { strengthMpa } } : { shearN: next.shearN, planes: next.planes, through: patch.through ?? through } });
  };
  const acrossText = planes === null ? '' : `${planes} shear ${planes === 1 ? 'plane' : 'planes'}${pin ? '' : ` through the ${through === 'shank' ? 'plain shank' : 'thread'}`}`;

  // Asked only when wanted: it opens itself where a load is already stated.
  return <details className="panel-shear" open={asked} onToggle={event => {
    const opened = event.currentTarget.open;
    if (opened && !asked) event.currentTarget.scrollIntoView?.({ block: 'nearest' });
    setAsked(opened);
  }}>
    <summary>Will the {noun} shear off?</summary>
    <label className="panel-field">Load across the {noun} ({units.unit('force')})
      <input value={text} inputMode="decimal" autoComplete="off" placeholder="not stated" aria-invalid={read && load === null ? true : undefined}
        onChange={event => {
          setText(event.target.value);
          const next = event.target.value.trim() ? units.read('force', event.target.value, undefined) : null;
          keep({ shearN: next?.ok && next.value >= 0 ? next.value : 0 });
        }} />
    </label>
    <div className="panel-pair">
      <label className="panel-field">Shear planes
        <select value={check?.planes ?? ''} onChange={event => keep({ planes: event.target.value ? Number(event.target.value) : null })}>
          <option value="">{counted === null ? 'Counted once the hole is made' : `As drawn (${counted})`}</option>
          {[1, 2, 3, 4].map(count => <option key={count} value={count}>{count}</option>)}
        </select>
      </label>
      {isPinHole(standard) ? <label className="panel-field">Shear strength ({units.unit('stress')})
        <input value={strengthText} inputMode="decimal" autoComplete="off" placeholder={units.value('stress', pinShearMpa(standard.grade))} aria-invalid={badStrength || undefined}
          onChange={event => {
            setStrengthText(event.target.value);
            const next = event.target.value.trim() ? units.read('stress', event.target.value, undefined) : null;
            keep({ strengthMpa: next?.ok && next.value > 0 && next.value <= 1e5 ? next.value : undefined });
          }} />
      </label> : <label className="panel-field">Plane crosses
        <select value={through} onChange={event => keep({ through: event.target.value as 'threads' | 'shank' })}>
          <option value="threads">The thread</option>
          <option value="shank">The plain shank</option>
        </select>
      </label>}
    </div>
    {caution && <p className="panel-note">{caution}</p>}
    {capacity === undefined
      ? <p className="panel-note">No strength is published for this screw, so it is never called strong enough.</p>
      : planes === null
        ? <p className="panel-note">It takes {units.text('force', capacity)} for each shear plane. The planes are counted once the hole is made; choose a number to judge it now.</p>
      : load !== null && load > 0
        ? <p className={load * factor > capacity * planes ? 'panel-problem' : 'panel-note'} role="status">{shearSentence(units, load, capacity * planes, factor, acrossText, noun)}</p>
        : <p className="panel-note">It takes {units.text('force', capacity * planes)} across {acrossText}. {isPinHole(standard)
          ? stated === undefined ? units.prose(pinGrades[standard.grade].basis) : 'At the shear strength you stated.'
          : 'Estimated after EN 1993-1-8 from the grade\'s tensile strength.'}</p>}
  </details>;
}

/** A screw or pin modeled as its own part: its kind, size, length and grade. */
export function FastenerFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'fastener' }> }) {
  return draft.screw.component === 'pin' ? <PinPartFields modeling={modeling} pin={draft.screw} /> : <ScrewPartFields modeling={modeling} screw={draft.screw} />;
}

function PinPartFields({ modeling, pin }: { modeling: Modeling; pin: PinReference }) {
  const { editor } = modeling;
  const units = useUnits();
  const set = (next: { type?: PinType; diameterMm?: number; lengthMm?: number; grade?: PinGrade }) => {
    const nextType = next.type ?? pin.type;
    const reference = pinReferenceFor(nextType, next.diameterMm ?? pin.diameterMm, { grade: next.grade ?? pin.grade });
    const lengths = pinLengths(nextType, reference.diameterMm), length = next.lengthMm ?? pin.lengthMm;
    editor.change({ screw: { ...reference, lengthMm: lengths.includes(length) ? length : lengths.reduce((best, item) => Math.abs(item - length) < Math.abs(best - length) ? item : best) } });
  };
  const size = (mm: number) => units.text('length', mm);
  const { head } = pinDims(pin);
  return <>
    <label className="panel-field">Pin
      <select value={pin.type} onChange={event => set({ type: event.target.value as PinType })}>{pinTypeOptions}</select>
    </label>
    <div className="panel-pair">
      <label className="panel-field">Pin size
        <select value={pin.diameterMm} onChange={event => set({ diameterMm: Number(event.target.value) })}>
          {pinDiameters(pin.type).map(item => <option key={item} value={item}>Ø{size(item)}</option>)}
        </select>
      </label>
      <label className="panel-field">Pin length
        <select value={pin.lengthMm} onChange={event => set({ lengthMm: Number(event.target.value) })}>
          {pinLengths(pin.type, pin.diameterMm).map(length => <option key={length} value={length}>{size(length)}</option>)}
        </select>
      </label>
      {pinTypes[pin.type].grades.length > 1 && <label className="panel-field">Pin steel
        <select value={pin.grade} onChange={event => set({ grade: event.target.value as PinGrade })}>{pinGradeOptions(pin.type)}</select>
      </label>}
    </div>
    <p className="panel-note">{pinTypes[pin.type].standard}: Ø{size(pin.diameterMm)}{head ? `, head ${size(head.diameterMm)} × ${size(head.heightMm)}, split pin hole Ø${size(head.splitHoleMm)}` : ''}.
      {` One shear plane takes about ${units.text('force', pinShearPerPlaneN(pin))}.`}</p>
  </>;
}

function ScrewPartFields({ modeling, screw }: { modeling: Modeling; screw: ScrewReference }) {
  const { editor } = modeling;
  const units = useUnits();
  const { type, thread, lengthMm, grade } = screw;
  const set = (next: { type?: ScrewType; thread?: string; lengthMm?: number; grade?: ScrewGrade }) => {
    const nextType = next.type ?? type, nextThread = threadFor(nextType, next.thread ?? thread), lengths = lengthsOf(nextThread);
    const length = next.lengthMm ?? lengthMm;
    editor.change({ screw: {
      ...referenceFor(nextType, nextThread, { grade: next.grade ?? grade }),
      lengthMm: lengths.includes(length) ? length : lengths.reduce((best, item) => Math.abs(item - length) < Math.abs(best - length) ? item : best),
    } });
  };
  const dims = screwDims(screw), shear = shearPerPlaneN(screw, 'threads');
  const size = (mm: number) => units.text('length', mm);
  return <>
    <label className="panel-field">Screw
      <select value={type} onChange={event => set({ type: event.target.value as ScrewType })}>{typeOptions}</select>
    </label>
    <div className="panel-pair">
      <label className="panel-field">Screw size
        <select value={threadKey(thread)} onChange={event => set({ thread: designationOfKey(event.target.value) })}>{sizeOptions(type, item => threadKey(item.designation))}</select>
      </label>
      <label className="panel-field">Screw length
        <select value={lengthMm} onChange={event => set({ lengthMm: Number(event.target.value) })}>
          {lengthsOf(thread).map(length => <option key={length} value={length}>{lengthText(thread, length)}</option>)}
        </select>
      </label>
      <label className="panel-field">Strength grade
        <select value={grade} onChange={event => set({ grade: event.target.value as ScrewGrade })}>{gradeOptions(type, thread)}</select>
      </label>
    </div>
    <p className="panel-note">{standardName(type, thread)}: {thread} thread{dims.headMm ? `, head ${size(dims.headMm)} × ${size(dims.headHeightMm)}` : ''}{dims.socketMm ? `, ${size(dims.socketMm)} socket` : ''}.
      {shear === undefined ? ' No strength is published for it.' : ` One shear plane through the thread takes about ${units.text('force', shear)}.`}</p>
  </>;
}
