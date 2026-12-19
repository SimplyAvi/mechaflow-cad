/* The panels for heat-set inserts, blind rivets, die springs and jaw couplings: the hole each sits in, the load
 * on it, one modeled as its own part, and the shaft end a coupling takes. Sizes come from the cited tables;
 * see docs/standard-parts.md. */
import { useContext, useState } from 'react';
import {
  couplingHub, couplingReferenceFor, couplingSizes, fittingDesignation, insertLengths, insertReferenceFor, insertSize, insertThreads, rivetClasses, rivetDiameters,
  rivetGrip, rivetLengths, rivetReferenceFor, rivetSize, spiderGrades, spiderLabel, spiderRating, springHoles, springLengths, springRateTolerance, springReferenceFor, springSeriesIds, springSeriesInfo, springSize,
} from '../library/fittingStandards';
import { judgeInsert, judgeRivet, judgeSpring } from '../library/fittings';
import { partYield } from '../library/shaftCheck';
import { threadKey } from '../library/standards';
import { useUnits } from '../units/UnitsContext';
import { Verdict } from './CheckFields';
import type { CouplingReference, FittingHoleStandard, FittingReference, InsertHoleStandard, InsertReference, RivetHoleStandard, RivetReference, SpiderGrade, SpringHoleStandard, SpringReference, SpringSeries } from './documents';
import type { FeatureDraft } from './featureDraft';
import { SafetyFactorContext } from './safetyFactorContext';
import { EndChoice, SurfaceChoice, useSurface } from './ShaftFields';
import { lengthText, type Modeling } from './useModeling';

type HoleDraft = Extract<FeatureDraft, { kind: 'hole' }>;

const nominal = (thread: string) => threadKey(thread);
const nearest = <T,>(items: T[], off: (item: T) => number): T => items.reduce((best, item) => off(item) < off(best) ? item : best);

/** The hole types a part here is made for, as the Hole panel lists them. */
export const fittingHoleTypes = [['insert', 'For a threaded insert'], ['rivet', 'For a blind rivet'], ['spring', 'For a die spring']] as const;

/** The part a hole of this diameter is taken to be for, when its type is chosen. */
export function fittingFor(component: FittingHoleStandard['component'], diameterMm: number): FittingHoleStandard {
  if (component === 'insert') {
    return insertReferenceFor(nearest(insertThreads, thread => Math.abs(insertSize(thread, Math.max(...insertLengths(thread)))!.holeMm - diameterMm)));
  }
  if (component === 'rivet') return { ...rivetReferenceFor(diameterMm > 0 ? diameterMm : 4), lengthMm: null };
  return springReferenceFor(diameterMm > 0 ? diameterMm : 16);
}

/** The panel fields of a hole made for an insert, a rivet or a spring. */
export function FittingSelects({ fitting, make, size }: { fitting: FittingHoleStandard; make: (next: FittingHoleStandard) => void; size: (mm: number) => string }) {
  if (fitting.component === 'insert') return <InsertSelects insert={fitting} make={next => make({ ...fitting, ...next })} size={size} />;
  if (fitting.component === 'rivet') return <RivetSelects rivet={fitting} make={next => make({ ...fitting, ...next })} size={size} />;
  return <SpringSelects spring={fitting} make={next => make({ ...fitting, ...next })} size={size} />;
}

function InsertSelects({ insert, make, size, part }: { insert: InsertReference | InsertHoleStandard; make: (next: InsertReference) => void; size: (mm: number) => string; part?: boolean }) {
  const data = insertSize(insert.thread, insert.lengthMm);
  return <>
    <label className="panel-field">Insert thread
      <select value={insert.thread} onChange={event => make(insertReferenceFor(event.target.value, insert.lengthMm))}>
        {insertThreads.map(thread => <option key={thread} value={thread}>{nominal(thread)}</option>)}
      </select>
    </label>
    <label className="panel-field">Insert length
      <select value={insert.lengthMm} onChange={event => make(insertReferenceFor(insert.thread, Number(event.target.value)))}>
        {insertLengths(insert.thread).map(length => <option key={length} value={length}>{size(length)}</option>)}
      </select>
    </label>
    {data && <p className="panel-note panel-wide">{part
      ? `${fittingDesignation(insert)}: ${size(data.outerMm)} over its knurls. It goes in a ${size(data.holeMm)} hole with at least ${size(data.wallMm)} of wall round it.`
      : `Drilled ${size(data.holeMm)} for CNC Kitchen's heat-set insert. Keep at least ${size(data.wallMm)} of wall round it, and make the hole at least ${size(data.lengthMm)} deep. Add fasteners in an assembly places it, and a screw of its thread.`}</p>}
  </>;
}

function RivetSelects({ rivet, make, size, part }: { rivet: RivetReference | RivetHoleStandard; make: (next: RivetHoleStandard) => void; size: (mm: number) => string; part?: boolean }) {
  const data = rivetSize(rivet.diameterMm)!;
  const next = (patch: Partial<RivetHoleStandard>) => {
    const made = { component: 'rivet' as const, diameterMm: rivet.diameterMm, strengthClass: rivet.strengthClass, lengthMm: rivet.lengthMm, ...patch };
    // A length the new diameter has no rivet of goes back to suiting the joint.
    make({ ...made, lengthMm: made.lengthMm !== null && rivetLengths(made.diameterMm).includes(made.lengthMm) ? made.lengthMm : null });
  };
  return <>
    <label className="panel-field">Rivet size
      <select value={rivet.diameterMm} onChange={event => next({ diameterMm: Number(event.target.value) })}>
        {rivetDiameters.map(diameter => <option key={diameter} value={diameter}>Ø{size(diameter)}</option>)}
      </select>
    </label>
    <label className="panel-field">Strength class
      <select value={rivet.strengthClass} onChange={event => next({ strengthClass: event.target.value as RivetReference['strengthClass'] })}>
        {rivetClasses.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    <label className="panel-field panel-wide">Rivet length
      <select value={rivet.lengthMm ?? ''} onChange={event => next({ lengthMm: event.target.value === '' ? null : Number(event.target.value) })}>
        {!part && <option value="">To suit the joint</option>}
        {rivetLengths(rivet.diameterMm).map(length => {
          const grip = rivetGrip(rivet.diameterMm, length)!;
          return <option key={length} value={length}>{size(length)}, grips {size(grip.fromMm)} to {size(grip.toMm)}</option>;
        })}
      </select>
    </label>
    <p className="panel-note panel-wide">ISO 15977 open end rivet, aluminium with a steel mandrel. {part
      ? `Its head is ${size(data.headMm)} across.` : `Drilled ${size(data.holeMm)}, up to ${size(data.holeMaxMm)}, right through: its tail is set behind the parts. Add fasteners in an assembly places it through the holes on this line, head on the face this one starts on.`}</p>
  </>;
}

function SpringSelects({ spring, make, size, part }: { spring: SpringReference | SpringHoleStandard; make: (next: SpringReference) => void; size: (mm: number) => string; part?: boolean }) {
  const data = springSize(spring);
  const next = (patch: Partial<SpringReference>) => make({ component: 'spring', series: spring.series, holeMm: spring.holeMm, lengthMm: spring.lengthMm, ...patch });
  return <>
    <label className="panel-field panel-wide">Spring series
      <select value={spring.series} onChange={event => next({ series: event.target.value as SpringSeries })}>
        {springSeriesIds.map(series => <option key={series} value={series}>{springSeriesInfo[series].label}, {springSeriesInfo[series].color}</option>)}
      </select>
    </label>
    <label className="panel-field">Hole for it
      <select value={spring.holeMm} onChange={event => next({ holeMm: Number(event.target.value) })}>
        {springHoles.map(hole => <option key={hole} value={hole}>Ø{size(hole)}</option>)}
      </select>
    </label>
    <label className="panel-field">Free length
      <select value={spring.lengthMm} onChange={event => next({ lengthMm: Number(event.target.value) })}>
        {springLengths.map(length => <option key={length} value={length}>{size(length)}</option>)}
      </select>
    </label>
    {data && <p className="panel-note panel-wide">ISO 10243: {data.rateNmm} N/mm, ±{springRateTolerance * 100}%, on a rod of {size(data.rodMm)}. Longest life pressed up to {size(data.longLifeMm)}, at most {size(data.maxMm)}.
      {!part && ' The hole needs a floor, so give it a depth. Add fasteners in an assembly stands the spring in it.'}</p>}
  </>;
}

const loadWords = {
  insert: { question: 'Will the insert pull out?', field: 'Load pulling it out' },
  rivet: { question: 'Will the rivet shear off?', field: 'Load across the rivet' },
  spring: { question: 'How far will it be pressed?', field: 'Force on the spring' },
} as const;

/** The load stated on a hole made for an insert, a rivet or a spring, and what it does to the part in it. */
export function FittingLoad({ modeling, draft, fitting }: { modeling: Modeling; draft: HoleDraft; fitting: FittingHoleStandard }) {
  const { editor, part } = modeling;
  const units = useUnits();
  const factor = useContext(SafetyFactorContext);
  const check = draft.check;
  const statedN = !check ? 0 : fitting.component === 'rivet' ? 'shearN' in check ? check.shearN : 0 : 'axialN' in check ? check.axialN : 0;
  const stated = fitting.component === 'insert' && check && 'axialN' in check && 'strengthMpa' in check ? check.strengthMpa : undefined;
  const [text, setText] = useState(statedN ? units.value('force', statedN) : '');
  const [strengthText, setStrengthText] = useState(stated === undefined ? '' : units.value('stress', stated));
  const [asked, setAsked] = useState(Boolean(statedN));
  const read = text.trim() ? units.read('force', text, statedN || undefined) : null;
  const load = read?.ok && read.value >= 0 && read.value <= 1e9 ? read.value : null;
  const typed = strengthText.trim() ? units.read('stress', strengthText, stated) : null;
  const badStrength = typed !== null && !(typed.ok && typed.value > 0 && typed.value <= 1e5);
  const keep = (patch: { loadN?: number; strengthMpa?: number | undefined }) => {
    const loadN = patch.loadN ?? statedN, strengthMpa = 'strengthMpa' in patch ? patch.strengthMpa : stated;
    editor.change({
      check: fitting.component === 'rivet' ? { shearN: loadN }
        : fitting.component === 'spring' ? { axialN: loadN }
          : { axialN: loadN, ...strengthMpa !== undefined && { strengthMpa } },
    });
  };
  const own = part ? partYield(part) : undefined;
  const strength = stated !== undefined ? { mpa: stated, from: 'As stated' } : own;
  const result = !load ? undefined
    : fitting.component === 'insert' ? judgeInsert({ units, factor, insert: fitting, loadN: load, own: strength })
      : fitting.component === 'rivet' ? judgeRivet({ units, factor, rivet: fitting, loadN: load })
        : judgeSpring({ units, factor, spring: fitting, loadN: load });
  const words = loadWords[fitting.component];

  return <details className="panel-shear" open={asked} onToggle={event => {
    const opened = event.currentTarget.open;
    if (opened && !asked) event.currentTarget.scrollIntoView?.({ block: 'nearest' });
    setAsked(opened);
  }}>
    <summary>{words.question}</summary>
    <label className="panel-field">{words.field} ({units.unit('force')})
      <input value={text} inputMode="decimal" autoComplete="off" placeholder="not stated" aria-invalid={read && load === null ? true : undefined}
        onChange={event => {
          setText(event.target.value);
          const next = event.target.value.trim() ? units.read('force', event.target.value, undefined) : null;
          keep({ loadN: next?.ok && next.value >= 0 ? next.value : 0 });
        }} />
    </label>
    {fitting.component === 'insert' && <label className="panel-field">Part yield strength ({units.unit('stress')})
      <input value={strengthText} inputMode="decimal" autoComplete="off" placeholder={own ? `${units.value('stress', own.mpa)} from material` : 'no material'} aria-invalid={badStrength || undefined}
        onChange={event => {
          setStrengthText(event.target.value);
          const next = event.target.value.trim() ? units.read('stress', event.target.value, undefined) : null;
          keep({ strengthMpa: next?.ok && next.value > 0 && next.value <= 1e5 ? next.value : undefined });
        }} />
    </label>}
    {result ? <Verdict result={result} /> : <p className="panel-note">State a load to check it.</p>}
  </details>;
}

/** An insert, rivet, spring or coupling modeled as its own part. */
export function FittingPartFields({ modeling, fitting }: { modeling: Modeling; fitting: FittingReference }) {
  const units = useUnits();
  const size = (mm: number) => units.text('length', mm);
  const set = (screw: FittingReference) => modeling.editor.change({ screw });
  if (fitting.component === 'insert') return <div className="panel-pair"><InsertSelects insert={fitting} make={set} size={size} part /></div>;
  if (fitting.component === 'rivet') {
    return <div className="panel-pair"><RivetSelects rivet={fitting} size={size} part
      make={next => set({ ...next, lengthMm: next.lengthMm ?? rivetReferenceFor(next.diameterMm, { strengthClass: next.strengthClass, lengthMm: fitting.lengthMm }).lengthMm })} /></div>;
  }
  if (fitting.component === 'spring') return <div className="panel-pair"><SpringSelects spring={fitting} make={set} size={size} part /></div>;
  return <CouplingSelects coupling={fitting} make={set} size={size} />;
}

function CouplingSelects({ coupling, make, size }: { coupling: CouplingReference; make: (next: CouplingReference) => void; size: (mm: number) => string }) {
  const bores = couplingHub(coupling.sizeMm)?.boresMm ?? [], rating = spiderRating(coupling.spider, coupling.sizeMm);
  const bore = (label: string, key: 'boreMm' | 'matingBoreMm') => <label className="panel-field">{label}
    <select value={coupling[key]} onChange={event => make({ ...coupling, [key]: Number(event.target.value) })}>
      {bores.map(item => <option key={item} value={item}>{size(item)}</option>)}
    </select>
  </label>;
  return <>
    <label className="panel-field">Coupling size
      <select value={coupling.sizeMm} onChange={event => make(couplingReferenceFor(Number(event.target.value), coupling))}>
        {couplingSizes.map(item => <option key={item} value={item}>Ø{size(item)}</option>)}
      </select>
    </label>
    <div className="panel-pair">
      {bore('Bore, one end', 'boreMm')}
      {bore('Bore, other end', 'matingBoreMm')}
    </div>
    <label className="panel-field">Spider
      <select value={coupling.spider} onChange={event => make({ ...coupling, spider: event.target.value as SpiderGrade })}>
        {spiderGrades.map(item => <option key={item} value={item}>{spiderLabel(item)}</option>)}
      </select>
    </label>
    {rating && <p className="panel-note">{fittingDesignation(coupling)}. Drives up to {rating.nominalNm} N·m, {rating.peakNm} N·m at peaks, each shaft {size(couplingHub(coupling.sizeMm)!.hubMm)} into its hub.</p>}
  </>;
}

/** The end of a shaft turned to take one hub of a coupling. */
export function CouplingSeatFields({ modeling, draft }: { modeling: Modeling; draft: Extract<FeatureDraft, { kind: 'coupling-seat' }> }) {
  const { units, editor } = modeling;
  const surface = useSurface(modeling, draft);
  const diameterMm = surface ? surface.cylinder.radiusMm * 2 : undefined;
  const size = (mm: number) => `${lengthText(mm, units)} ${units}`;
  const hub = couplingHub(draft.sizeMm)!;
  const fits = (bore: number) => diameterMm === undefined || bore <= diameterMm + 0.01;

  return <>
    <SurfaceChoice modeling={modeling} draft={draft} label="Shaft" outside />
    <div className="panel-pair">
      <label className="panel-field">Coupling size
        <select value={draft.sizeMm} onChange={event => {
          const next = couplingHub(Number(event.target.value))!;
          const offered = next.boresMm.filter(fits);
          editor.change({ sizeMm: Number(event.target.value), ...draft.boreMm !== null && !offered.includes(draft.boreMm) && offered.length > 0 && { boreMm: Math.max(...offered) } });
        }}>
          {couplingSizes.map(item => <option key={item} value={item}>Ø{lengthText(item, units)} {units}</option>)}
        </select>
      </label>
      <label className="panel-field">Bore for this shaft
        <select value={draft.boreMm ?? ''} onChange={event => editor.change({ boreMm: Number(event.target.value) })}>
          <option value="" disabled>Pick a shaft</option>
          {hub.boresMm.map(bore => <option key={bore} value={bore} disabled={!fits(bore)}>{size(bore)}</option>)}
        </select>
      </label>
    </div>
    {surface && draft.boreMm === null && <p className="panel-problem">This shaft is thinner than every bore of this coupling.</p>}
    <EndChoice modeling={modeling} draft={draft} />
    {draft.boreMm !== null && <p className="panel-note">{hub.model}: the last {size(hub.hubMm)} of the shaft is {diameterMm !== undefined && diameterMm <= draft.boreMm + 0.01 ? 'already' : 'turned to'} {size(draft.boreMm)}, the depth it goes into the hub. In an assembly, place a coupling with this bore on it.</p>}
  </>;
}
