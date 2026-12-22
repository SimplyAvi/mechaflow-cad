/* The hand assist in the Measure panel: the hand's two sizes, the wearer's figures, what the design asks of the wrist,
 * the springs and the skin with a plain pass or fail for each, and asking for it, keeping it in step and playing the
 * cup grab. Nothing it adds is powered. */
import { useId, useMemo, useRef, useState } from 'react';
import type { CadDocument, MeasuredReference, PartDocument } from '../../precision/documents';
import type { Units } from '../../units/units';
import { placedCuff } from '../cuff';
import { AskReplace, LengthField } from '../fields';
import type { MeasureSession } from '../useMeasure';
import { ASSIST_LIMITS, mmHg, settingsProblem, SKIN, SPRINGS, type AssistFigures, type HandAssistSettings } from './assist';
import { fingerNames, handProblem } from './handShape';
import {
  assistFor, handAssistPlan, handAssistSettingsOf, LINING_CARE, pendingHandAssist, placedHandAssist, springLabel, type PlacedPiece,
} from './parts';

interface Props {
  reference: MeasuredReference;
  document: CadDocument;
  documents: readonly CadDocument[];
  session: MeasureSession;
  units: Units;
  locked: boolean;
  /** The sample arm the design was started from, whose hand's sizes can be taken. */
  sampleHand: { lengthMm: number; breadthMm: number } | null;
  onPropose: (settings: HandAssistSettings) => void;
  onReview: () => void;
  onUpdate: (settings: HandAssistSettings, replaceEdited: boolean) => void;
  onPlay: (settings: HandAssistSettings) => void;
  onOpenWrist: () => void;
  onOpenPart: (part: PartDocument) => void;
}

const attempt = <T,>(work: () => T): { value: T | null; problem: string } => {
  try { return { value: work(), problem: '' }; } catch (cause) { return { value: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
};

/** A draft of the settings as typed: text where a number is being written. */
type Draft = { openPullN: string; wristEffortNm: string; wristRaiseDeg: string; graspsPerDay: string; springItemId: string };
const draftOf = (settings: HandAssistSettings): Draft => ({
  openPullN: String(settings.openPullN), wristEffortNm: String(settings.wristEffortNm), wristRaiseDeg: String(settings.wristRaiseDeg),
  graspsPerDay: String(settings.graspsPerDay), springItemId: settings.springItemId ?? '',
});
const settingsOf = (draft: Draft): HandAssistSettings => {
  const number = (text: string) => text.trim() ? Number(text) : Number.NaN;
  return {
    openPullN: number(draft.openPullN), wristEffortNm: number(draft.wristEffortNm), wristRaiseDeg: number(draft.wristRaiseDeg),
    graspsPerDay: number(draft.graspsPerDay), springItemId: draft.springItemId || null,
  };
};

export function HandAssistSection({ reference, document, documents, session, units, locked, sampleHand, onPropose, onReview, onUpdate, onPlay, onOpenWrist, onOpenPart }: Props) {
  const id = useId();
  const assembly = document.kind === 'assembly' ? document : null;
  const saved = assembly ? JSON.stringify(handAssistSettingsOf(assembly)) : null;
  const [draft, setDraft] = useState<Draft | null>(null);
  // The numbers saved with the design change under the fields by Undo or an update: they are shown afresh.
  const [from, setFrom] = useState(saved);
  if (from !== saved) { setFrom(saved); setDraft(null); }
  const shown = draft ?? (saved ? draftOf(JSON.parse(saved) as HandAssistSettings) : null);
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const hand = reference.hand ?? { lengthMm: null, breadthMm: null };
  const handMissing = handProblem(reference.hand);
  const cuffPlaced = useMemo(() => assembly ? placedCuff(assembly, reference.id, documents).some(item => item.role === 'shell') : false, [assembly, reference.id, documents]);
  const settings = shown ? settingsOf(shown) : null;
  const typedProblem = settings && settingsProblem(settings);
  // Settings are made afresh from the draft each render, so the work is keyed by their text.
  const asked = JSON.stringify(settings);
  const worked = useMemo(() => assembly && settings && !typedProblem && !handMissing && cuffPlaced ? attempt(() => assistFor(assembly, settings, documents)) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the settings' text, as above.
    [assembly, asked, typedProblem, handMissing, cuffPlaced, documents]);
  const figures = worked?.value?.figures ?? null;
  const placed = useMemo(() => assembly ? placedHandAssist(assembly, reference.id, documents) : [], [assembly, reference.id, documents]);
  const pending = pendingHandAssist(document);
  const plan = useMemo(() => assembly && settings && worked?.value && placed.length ? attempt(() => handAssistPlan(assembly, documents, settings, worked.value!)).value : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above.
    [assembly, asked, worked, placed.length, documents]);
  const changes = plan ? plan.stale.length + plan.moved.length + plan.missing.length : 0;

  const setHand = (key: 'lengthMm' | 'breadthMm', value: number | null) => session.change(next => {
    next.hand = { ...(next.hand ?? { lengthMm: null, breadthMm: null }), [key]: value };
  }, 'Edit hand size', `hand.${key}`);
  const set = (key: keyof Draft, value: string) => { setDraft({ ...shown!, [key]: value }); setAsking(false); };
  const field = (key: Exclude<keyof Draft, 'springItemId'>, label: string, limits: readonly [number, number]) =>
    <label>{label}
      <input type="text" inputMode="decimal" value={shown![key]} disabled={locked} aria-describedby={`${id}-limits-${key}`}
        aria-invalid={!shown![key].trim() || !Number.isFinite(Number(shown![key])) || undefined}
        onChange={event => set(key, event.target.value)} />
      <span id={`${id}-limits-${key}`} className="sr-only">From {limits[0]} to {limits[1]}</span>
    </label>;

  return <section className="measure-hand" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Hand assist</h3>
    <p className="measure-note">A ring with a soft lining on each finger, a back-of-hand piece, and a cable from each finger to a constant-force spring on the cuff. Raising the wrist pulls the cables and opens the hand; lowering it lets the fingers close. Nothing is powered.</p>

    <fieldset className="measure-hand-size" disabled={locked}>
      <legend>The hand</legend>
      <div className="measure-grid">
        <label>Length, crease to fingertip ({units.unit('length')})
          <LengthField label="Hand length, wrist crease to middle fingertip" value={hand.lengthMm} units={units} disabled={locked}
            onType={value => setHand('lengthMm', value)} onLeave={session.endField} />
        </label>
        <label>Breadth at the knuckles ({units.unit('length')})
          <LengthField label="Hand breadth across the knuckles" value={hand.breadthMm} units={units} disabled={locked}
            onType={value => setHand('breadthMm', value)} onLeave={session.endField} />
        </label>
      </div>
      {sampleHand && (hand.lengthMm !== sampleHand.lengthMm || hand.breadthMm !== sampleHand.breadthMm) && <div className="measure-actions">
        <button type="button" onClick={() => session.change(next => { next.hand = { ...sampleHand }; }, 'Take the sample hand')}>
          Use the sample arm’s hand, {units.text('length', sampleHand.lengthMm)} by {units.text('length', sampleHand.breadthMm)}
        </button>
      </div>}
    </fieldset>
    {handMissing && <p className="measure-note">{handMissing}</p>}
    {!handMissing && !assembly && <p className="measure-note">Propose the forearm cuff first: the hand assist is worn with it, in its design.</p>}
    {!handMissing && assembly && !cuffPlaced && <p className="measure-note">Accept the forearm cuff first: the springs sit on its shell.</p>}

    {shown && !handMissing && cuffPlaced && <>
      <div className="measure-grid" role="group" aria-label="The wearer’s figures">
        {field('openPullN', 'Pull that straightens a finger (N)', ASSIST_LIMITS.openPullN)}
        {field('wristEffortNm', 'Comfortable wrist lift (N·m)', ASSIST_LIMITS.wristEffortNm)}
        {field('wristRaiseDeg', 'Comfortable wrist raise (°)', ASSIST_LIMITS.wristRaiseDeg)}
        {field('graspsPerDay', 'Grasps a day', ASSIST_LIMITS.graspsPerDay)}
        <label className="measure-hand-wide">Spring on each cable
          <select value={shown.springItemId} disabled={locked} onChange={event => set('springItemId', event.target.value)}>
            <option value="">Chosen by the design</option>
            {SPRINGS.map(spring => <option key={spring.itemId} value={spring.itemId}>{springLabel(spring.itemId)}</option>)}
          </select>
        </label>
      </div>
      <p className="measure-note">The pull, the lift and the raise are starting values: measure the wearer’s, with a clinician. Measure the pull with the wrist level: the stuck finger’s stiffness alone, as the relaxed wrist’s own pull is added for you.</p>
      {typedProblem && <p className="measure-problem" role="alert">{typedProblem}</p>}
      {worked?.problem && <p className="measure-problem" role="alert">{worked.problem}</p>}
      {figures && <Figures figures={figures} units={units} />}
      {figures?.needsSensors && <div className="measure-worn" role="alert">
        <p>The wrist alone cannot open this hand without strain. The other way is the wrist motion sensors: Wrist control reads the wrist and drives a gripper. No motor is added here.</p>
        <div className="measure-actions"><button type="button" onClick={onOpenWrist}>Open Wrist control</button></div>
      </div>}

      {pending && <>
        <p className="measure-drawn" role="status">A hand assist is waiting in Proposals.</p>
        <div className="measure-actions"><button type="button" className="is-primary" disabled={locked} onClick={onReview}>Review hand assist</button></div>
      </>}
      {!pending && !placed.length && <div className="measure-actions">
        <button type="button" className="is-primary" disabled={locked || !figures} onClick={() => onPropose(settings!)}>Propose hand assist</button>
      </div>}
      {placed.length > 0 && <>
        <Pieces placed={placed} locked={locked} onOpenPart={onOpenPart} />
        <div className="measure-actions">
          <button type="button" className="is-primary" disabled={!figures || changes > 0} onClick={() => onPlay(settings!)}>Play the cup grab</button>
          <button ref={trigger} type="button" className={changes ? 'is-primary' : undefined} disabled={locked || !changes || asking}
            onClick={() => plan!.edited.length ? setAsking(true) : onUpdate(settings!, false)}>Update hand assist</button>
        </div>
        <p className="measure-note" role="status">
          {!figures ? 'Correct the figures above to update the hand assist.'
            : changes ? 'The hand, the cuff or a figure changed since the hand assist was made: update it to play the cup grab.' : 'The hand assist matches the hand, the cuff and these figures.'}
        </p>
        {asking && plan && <AskReplace question={`Edited by hand: ${plan.edited.map(item => item.instance.name).join(', ')}. Replace ${plan.edited.length === 1 ? 'it' : 'them'} with the new shape?`}
          onAnswer={answer => {
            setAsking(false);
            if (answer !== null) onUpdate(settings!, answer);
            trigger.current?.focus();
          }} />}
      </>}
      <details className="measure-how">
        <summary>Linings: washing and replacing</summary>
        <ul className="measure-relief">{LINING_CARE.map(line => <li key={line}>{line}</li>)}</ul>
      </details>
    </>}
  </section>;
}

/** The figures the design was asked for, then every check with its pass or fail. */
function Figures({ figures, units }: { figures: AssistFigures; units: Units }) {
  const id = useId();
  const tension = Math.max(...figures.fingers.map(item => item.openTensionN));
  const atRest = Math.max(...figures.fingers.map(item => item.steadyN[0]));
  const worst = figures.fingers.flatMap(item => Object.entries(item.opening).map(([where, kPa]) => ({ finger: item.finger, where, kPa })))
    .reduce((a, b) => b.kPa > a.kPa ? b : a);
  const places: Record<string, string> = { anchorKPa: 'middle ring', guideKPa: 'first ring', knuckleKPa: 'knuckle', middleKnuckleKPa: 'middle knuckle' };
  const passed = figures.checks.filter(check => check.pass).length;
  return <div className="measure-hand-figures">
    <dl aria-label="What the design asks">
      <div><dt>Cable per degree of wrist</dt><dd>{units.text('length', figures.perDegreeMm[0], { digits: 2 })} to {units.text('length', figures.perDegreeMm[1], { digits: 2 })}</dd></div>
      <div><dt>Cable tension, opening</dt><dd>up to {figures.fingers.length ? tension.toFixed(2) : '0'} N</dd></div>
      <div><dt>Finger force at rest</dt><dd>{atRest.toFixed(2)} N, against {SKIN.fingerN.toFixed(2)} N</dd></div>
      <div><dt>Skin under the padding</dt><dd>up to {mmHg(worst.kPa).toFixed(0)} mmHg, {fingerNames[worst.finger].toLowerCase()} {places[worst.where]}</dd></div>
      <div><dt>Spring</dt><dd>{springLabel(figures.spring.itemId)}, about {figures.springMonths.toFixed(0)} months</dd></div>
    </dl>
    <p id={`${id}-summary`} className={passed === figures.checks.length ? 'measure-drawn' : 'measure-worn'} role="status">
      {passed === figures.checks.length ? `All ${figures.checks.length} checks pass.` : `${figures.checks.length - passed} of ${figures.checks.length} checks fail.`}
    </p>
    <ul className="measure-hand-checks" aria-describedby={`${id}-summary`}>
      {figures.checks.map(check => <li key={check.id} data-pass={check.pass}>
        <span className="measure-hand-verdict">{check.pass ? 'Pass' : 'Fail'}</span>
        <div>
          <strong>{check.label}</strong>
          <p>{check.text}</p>
          <details><summary>Where the limit comes from</summary><p>{check.basis}</p></details>
        </div>
      </li>)}
    </ul>
  </div>;
}

/** The pieces in the design, grouped as they were proposed. */
function Pieces({ placed, locked, onOpenPart }: { placed: PlacedPiece[]; locked: boolean; onOpenPart: (part: PartDocument) => void }) {
  // A part placed more than once, as the axles and the springs are, is listed once.
  const seen = new Set<string>();
  const unique = placed.filter(item => !seen.has(item.part.versionId) && seen.add(item.part.versionId));
  return <details className="measure-how">
    <summary>{unique.length} parts, {placed.length} pieces worn</summary>
    <ul className="measure-ring-list" aria-label="Hand assist parts">
      {unique.map(item => <li key={item.instance.id}>
        <span>{item.part.name}{item.edited && <em> edited by hand</em>}</span>
        <button type="button" aria-label={`Open ${item.part.name}`} disabled={locked} onClick={() => onOpenPart(item.part)}>Open</button>
      </li>)}
    </ul>
  </details>;
}

