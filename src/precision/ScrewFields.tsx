/* The screw a hole is made for, or a screw modeled as its own part: kind, size, length and grade from the
 * standard's table, and whether it would shear off under a load stated across it. */
import { useContext, useState } from 'react';
import { shearSentence } from '../library/bolts';
import { shearPlanesAsDrawn } from '../library/fasteners';
import { planesCaution } from '../library/shearPlanes';
import { clearanceThread, tappingThread } from '../library/holeSizes';
import {
  designationOfKey, fitLabels, fitsOfType, followsStandard, gradeLabel, gradesOfType, holeDiameterMm, isThreadedFit, lengthsFor, lengthText,
  referenceFor, screwDims, screwTypeIds, screwTypes, seatDims, seatOfType, shearPerPlaneN, standardName, threadKey, threadsOfType, type SeatDims, type ThreadInfo,
} from '../library/standards';
import { lengthFieldText } from '../units/typedLength';
import { useUnits } from '../units/UnitsContext';
import type { HoleFit, HoleSeat, HoleStandard, ScrewGrade, ScrewType } from './documents';
import { draftDiameter, type FeatureDraft } from './featureDraft';
import { SafetyFactorContext } from './safetyFactorContext';
import type { Modeling } from './useModeling';

const seriesLabels: Record<ThreadInfo['series'], string> = { 'Metric coarse': 'Metric', 'Metric fine': 'Metric fine', UNC: 'Inch UNC', UNF: 'Inch UNF', ST: 'Tapping (ST)' };

/** The sizes a kind of screw has a seat listed for, or all its sizes where no seat is asked for. */
const sizesFor = (type: ScrewType, seat?: HoleSeat): ThreadInfo[] =>
  threadsOfType(type).filter(thread => !seat || seatDims({ type, thread: thread.designation, fit: 'normal', seat }));

/** The sizes a kind of screw comes in, grouped by thread series. */
function sizeOptions(type: ScrewType, label: (thread: ThreadInfo) => string, seat?: HoleSeat) {
  const offered = sizesFor(type, seat);
  return [...new Set(offered.map(thread => thread.series))].map(series => <optgroup key={series} label={seriesLabels[series]}>
    {offered.filter(thread => thread.series === series).map(thread => <option key={thread.designation} value={threadKey(thread.designation)}>{label(thread)}</option>)}
  </optgroup>);
}

/** The same size in another kind of screw, or the nearest that kind has. */
function threadFor(type: ScrewType, thread: string, seat?: HoleSeat): string {
  const offered = sizesFor(type, seat);
  if (offered.some(item => item.designation === thread)) return thread;
  const wanted = threadsOfType('socket-head').concat(threadsOfType('self-tapping')).find(item => item.designation === thread)?.diameterMm ?? 5;
  return offered.reduce((best, item) => Math.abs(item.diameterMm - wanted) < Math.abs(best.diameterMm - wanted) ? item : best).designation;
}

const typeOptions = screwTypeIds.map(type => <option key={type} value={type}>{screwTypes[type].label}</option>);
const gradeOptions = (type: ScrewType, thread: string) => gradesOfType(type, thread).map(grade => <option key={grade} value={grade}>{gradeLabel(grade)}</option>);

/** The size, in the units of the project, whose clearance hole is nearest a diameter. */
function nearestSize(type: ScrewType, seat: HoleSeat, diameterMm: number, inch: boolean): string {
  const series: ThreadInfo['series'] = inch ? 'UNC' : 'Metric coarse';
  const off = (thread: ThreadInfo) => Math.abs((holeDiameterMm({ type, thread: thread.designation, fit: 'normal' }) ?? Infinity) - diameterMm);
  // Between two as near, the larger: a 5 mm hole is taken for M5.
  return sizesFor(type, seat).filter(thread => thread.series === series).reduce((best, thread) => off(thread) <= off(best) + 1e-9 ? thread : best).designation;
}

/** What a seat measures and where the figure is from. */
function seatNote(seat: SeatDims, size: (mm: number) => string): string {
  return seat.kind === 'counterbore'
    ? `Counterbore ${size(seat.diameterMm)} across and ${size(seat.depthMm)} deep, sized for the head after ${seat.standard}. A blind depth is measured from the face. Add fasteners sinks the screw in it, with no washer.`
    : `Countersink ${size(seat.diameterMm)} across at ${seat.angleDeg}°, as wide as the head so it sits flush, after ${seat.standard}.`;
}

type HoleDraft = Extract<FeatureDraft, { kind: 'hole' }>;

/** A hole by type and screw size, which fill the diameter in and name the screw it is for. A diameter typed by hand is its own size. */
export function HoleScrew({ modeling, draft }: { modeling: Modeling; draft: HoleDraft }) {
  const { units, editor } = modeling;
  const diameterMm = draftDiameter(draft, units);
  const standard = draft.standard && followsStandard(diameterMm, draft.standard) ? draft.standard : null;
  // A hole made before screws were named reads its size back from the diameter.
  const clearance = clearanceThread(diameterMm), tapping = tappingThread(diameterMm);
  const [wanted, setWanted] = useState<HoleFit>(draft.standard?.fit ?? (draft.id && !clearance && tapping ? 'tapped' : 'normal'));
  const type: ScrewType = draft.standard?.type ?? 'socket-head';
  const fit = standard?.fit ?? (fitsOfType(type).includes(wanted) ? wanted : fitsOfType(type)[0]);
  const size = standard ? threadKey(standard.thread) : (isThreadedFit(wanted) ? tapping : clearance) ?? '';
  const seat = standard?.seat;
  const sunk = standard ? seatDims(standard) : undefined;
  const kind = fit === 'pilot' ? 'pilot' : fit === 'tapped' ? 'tapMm' : seat ?? 'holeMm';
  const inUnits = (mm: number) => lengthFieldText(mm, units);

  /** Name a screw, and size the hole to it. A null seat takes the hole's seat away. */
  const make = (next: { type?: ScrewType; thread?: string; fit?: HoleFit; grade?: ScrewGrade; lengthMm?: number | null; seat?: HoleSeat | null }) => {
    const nextType = next.type ?? type;
    const nextFit = next.fit && fitsOfType(nextType).includes(next.fit) ? next.fit : fitsOfType(nextType).includes(fit) ? fit : fitsOfType(nextType)[0];
    setWanted(nextFit);
    // A countersunk screw brings its countersink; another kind keeps a seat only where it is one it takes.
    const asked = next.seat !== undefined ? next.seat : next.type === 'countersunk' ? 'countersink' : seat;
    const nextSeat = asked && !isThreadedFit(nextFit) && seatOfType(nextType) === asked ? asked : undefined;
    const thread = next.thread ?? standard?.thread ?? (size ? designationOfKey(size) : undefined)
      // Asked for a seat before any screw: the size nearest the hole as drawn.
      ?? (nextSeat && next.seat ? nearestSize(nextType, nextSeat, diameterMm || 5, units === 'in') : undefined);
    if (!thread) return;
    const fitted = threadFor(nextType, thread, nextSeat);
    const lengthMm = next.lengthMm !== undefined ? next.lengthMm : standard?.lengthMm ?? null;
    const made: HoleStandard = {
      ...referenceFor(nextType, fitted, { grade: next.grade ?? draft.standard?.grade }),
      lengthMm: lengthMm !== null && lengthsFor(nextType, fitted).includes(lengthMm) ? lengthMm : null, fit: nextFit,
      ...nextSeat && { seat: nextSeat },
    };
    const drilled = holeDiameterMm(made);
    if (drilled !== undefined) editor.change({ standard: made, diameter: inUnits(drilled) });
  };

  return <>
    <div className="panel-pair">
      <label className="panel-field">Hole type
        <select value={kind} onChange={event => {
          const chosen = event.target.value;
          if (chosen === 'tapMm' || chosen === 'pilot') return make({ fit: chosen === 'tapMm' ? 'tapped' : 'pilot' });
          // A seat is for one kind of head, so choosing one chooses its screw.
          const clearanceFit = isThreadedFit(fit) ? 'normal' : fit;
          if (chosen === 'counterbore') return make({ type: 'socket-head', fit: clearanceFit, seat: 'counterbore' });
          if (chosen === 'countersink') return make({ type: 'countersunk', fit: clearanceFit, seat: 'countersink' });
          make({ fit: clearanceFit, seat: null });
        }}>
          {type === 'self-tapping' ? <option value="pilot">Pilot</option> : <>
            {type !== 'set' && <>
              <option value="holeMm">Clearance</option>
              <option value="counterbore">Counterbore</option>
              <option value="countersink">Countersink</option>
            </>}
            <option value="tapMm">Tap drill</option>
          </>}
        </select>
      </label>
      <label className="panel-field">Screw size
        <select value={size} onChange={event => make({ thread: designationOfKey(event.target.value) })}>
          <option value="" disabled>Custom</option>
          {sizeOptions(type, thread => {
            const drilled = holeDiameterMm({ type, thread: thread.designation, fit });
            return drilled === undefined ? threadKey(thread.designation) : `${threadKey(thread.designation)}, ${inUnits(drilled)} ${units}`;
          }, seat)}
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
          {lengthsFor(type, standard.thread).map(length => <option key={length} value={length}>{lengthText(standard.thread, length)}</option>)}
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
      {sunk && <p className="panel-note panel-wide">{seatNote(sunk, mm => `${inUnits(mm)} ${units}`)}</p>}
      {standard && type === 'countersunk' && !seat && !isThreadedFit(fit) && <p className="panel-note panel-wide">With no countersink the head stands proud of the face. Choose Countersink to sit it flush.</p>}
      {kind === 'pilot' && <p className="panel-note panel-wide">A pilot of 0.8 of the screw, the maker's figure for forming a thread in ABS plastics. Type another diameter for other materials.</p>}
      {standard && <p className="panel-note panel-wide">{standardName(type, standard.thread)}. Add fasteners in an assembly places this screw.</p>}
    </div>
    {standard && <HoleShear modeling={modeling} draft={draft} standard={standard} />}
  </>;
}

/** Whether the named screw would shear off under a load stated for this hole. */
function HoleShear({ modeling, draft, standard }: { modeling: Modeling; draft: HoleDraft; standard: HoleStandard }) {
  const { editor, part } = modeling;
  const units = useUnits();
  const factor = useContext(SafetyFactorContext);
  const check = draft.check;
  const [text, setText] = useState(check ? units.value('force', check.shearN) : '');
  const [asked, setAsked] = useState(Boolean(check?.shearN));
  // The walls the hole already drills say how many planes would cut the screw.
  const counted = part && draft.id && modeling.finished ? shearPlanesAsDrawn(part, draft.id, () => ({ solid: modeling.finished!, revision: '' })) : null;
  const planes = check?.planes ?? counted, through = check?.through ?? 'threads';
  const caution = planesCaution(check?.planes, counted, 'the hole as drawn');
  const capacity = shearPerPlaneN(standard, through);
  const read = text.trim() ? units.read('force', text, check?.shearN) : null;
  const load = read?.ok && read.value >= 0 && read.value <= 1e9 ? read.value : null;
  const keep = (patch: Partial<NonNullable<HoleDraft['check']>>) => editor.change({ check: { shearN: check?.shearN ?? 0, planes: check?.planes ?? null, through, ...patch } });
  const acrossText = planes === null ? '' : `${planes} shear ${planes === 1 ? 'plane' : 'planes'} through the ${through === 'shank' ? 'plain shank' : 'thread'}`;

  // Asked only when wanted: it opens itself where a load is already stated.
  return <details className="panel-shear" open={asked} onToggle={event => {
    const opened = event.currentTarget.open;
    if (opened && !asked) event.currentTarget.scrollIntoView?.({ block: 'nearest' });
    setAsked(opened);
  }}>
    <summary>Will the screw shear off?</summary>
    <label className="panel-field">Load across the screw ({units.unit('force')})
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
      <label className="panel-field">Plane crosses
        <select value={through} onChange={event => keep({ through: event.target.value as 'threads' | 'shank' })}>
          <option value="threads">The thread</option>
          <option value="shank">The plain shank</option>
        </select>
      </label>
    </div>
    {caution && <p className="panel-note">{caution}</p>}
    {capacity === undefined
      ? <p className="panel-note">No strength is published for this screw, so it is never called strong enough.</p>
      : planes === null
        ? <p className="panel-note">It takes {units.text('force', capacity)} for each shear plane. The planes are counted once the hole is made; choose a number to judge it now.</p>
      : load !== null && load > 0
        ? <p className={load * factor > capacity * planes ? 'panel-problem' : 'panel-note'} role="status">{shearSentence(units, load, capacity * planes, factor, acrossText)}</p>
        : <p className="panel-note">It takes {units.text('force', capacity * planes)} across {acrossText}. Estimated after EN 1993-1-8 from the grade's tensile strength.</p>}
  </details>;
}

/** A screw modeled as its own part: its kind, size, length and grade. */
export function FastenerFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'fastener' }> }) {
  const { editor } = modeling;
  const units = useUnits();
  const { type, thread, lengthMm, grade } = draft.screw;
  const set = (next: { type?: ScrewType; thread?: string; lengthMm?: number; grade?: ScrewGrade }) => {
    const nextType = next.type ?? type, nextThread = threadFor(nextType, next.thread ?? thread), lengths = lengthsFor(nextType, nextThread);
    const length = next.lengthMm ?? lengthMm;
    editor.change({ screw: {
      ...referenceFor(nextType, nextThread, { grade: next.grade ?? grade }),
      lengthMm: lengths.includes(length) ? length : lengths.reduce((best, item) => Math.abs(item - length) < Math.abs(best - length) ? item : best),
    } });
  };
  const dims = screwDims(draft.screw), shear = shearPerPlaneN(draft.screw, 'threads');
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
          {lengthsFor(type, thread).map(length => <option key={length} value={length}>{lengthText(thread, length)}</option>)}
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
