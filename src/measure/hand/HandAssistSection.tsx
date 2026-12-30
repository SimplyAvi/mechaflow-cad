/* The hand assist in the Measure panel: the hand's two sizes, the wearer's figures, what the design asks of the springs,
 * the wearer's grip and the skin with a plain pass or fail for each, and asking for it, keeping it in step and playing
 * the cup grab. Nothing it adds is powered. */
import { useId, useMemo, useRef, useState } from 'react';
import type { CadDocument, MeasuredReference, PartDocument } from '../../precision/documents';
import type { Units } from '../../units/units';
import { cuffSettingsOf, placedCuff } from '../cuff';
import { AskReplace, LengthField, Problem } from '../fields';
import type { MeasureSession } from '../useMeasure';
import { mmHg, settingsProblem, SKIN, SPRINGS, type AssistFigures, type HandAssistSettings, type Pressures } from './assist';
import { handProblem } from './handShape';
import {
  assistFor, handAssistPlan, handAssistSettingsOf, LINING_CARE, PALM_CUFF_NEEDED, pendingHandAssist, placedHandAssist, springLabel, type PlacedPiece,
} from './parts';
import { figureLabel, figureLimits, figureText, figureValue, typedSettings, typeFigure, WEARER_FIGURES, type Typing, type WearerFigure } from './wearerFigures';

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
  /** Makes the cuff again, open along the palm side, which the forearm piece needs. */
  onPalmSide: () => void;
  onOpenPart: (part: PartDocument) => void;
}

const attempt = <T,>(work: () => T): { value: T | null; problem: string } => {
  try { return { value: work(), problem: '' }; } catch (cause) { return { value: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
};

/** The settings as changed here and not yet in the design: the figures typed, and the spring if one was chosen. */
type Draft = { typing: Typing; springItemId?: string | null };

export function HandAssistSection({ reference, document, documents, session, units, locked, sampleHand, onPropose, onReview, onUpdate, onPlay, onPalmSide, onOpenPart }: Props) {
  const id = useId();
  const assembly = document.kind === 'assembly' ? document : null;
  const saved = assembly ? JSON.stringify(handAssistSettingsOf(assembly)) : null;
  const [draft, setDraft] = useState<Draft>({ typing: {} });
  // The numbers saved with the design change under the fields by Undo or an update: they are shown afresh.
  const [from, setFrom] = useState(saved);
  if (from !== saved) { setFrom(saved); setDraft({ typing: {} }); }
  const savedSettings = useMemo(() => saved ? JSON.parse(saved) as HandAssistSettings : null, [saved]);
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const hand = reference.hand ?? { lengthMm: null, breadthMm: null };
  const handMissing = handProblem(reference.hand);
  const cuff = useMemo(() => assembly ? placedCuff(assembly, reference.id, documents) : [], [assembly, reference.id, documents]);
  const cuffPlaced = cuff.some(item => item.role === 'shell');
  const palmSide = !!assembly && cuffPlaced && cuffSettingsOf(assembly, cuff).openOn === 'palm';
  const settings = savedSettings
    ? { ...typedSettings(savedSettings, draft.typing), ...draft.springItemId !== undefined && { springItemId: draft.springItemId } }
    : null;
  const typedProblem = settings && settingsProblem(settings);
  // Settings are made afresh from the draft each render, so the work is keyed by their text.
  const asked = JSON.stringify(settings);
  const worked = useMemo(() => assembly && settings && !typedProblem && !handMissing && palmSide ? attempt(() => assistFor(assembly, settings, documents)) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the settings' text, as above.
    [assembly, asked, typedProblem, handMissing, palmSide, documents]);
  const figures = worked?.value?.figures ?? null;
  const placed = useMemo(() => assembly ? placedHandAssist(assembly, reference.id, documents) : [], [assembly, reference.id, documents]);
  const pending = pendingHandAssist(document);
  const plan = useMemo(() => assembly && settings && worked?.value && placed.length ? attempt(() => handAssistPlan(assembly, documents, settings, worked.value!)).value : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above.
    [assembly, asked, worked, placed.length, documents]);
  const changes = plan ? plan.stale.length + plan.moved.length + plan.missing.length + plan.added.length : 0;

  const setHand = (key: 'lengthMm' | 'breadthMm', value: number | null) => session.change(next => {
    next.hand = { ...(next.hand ?? { lengthMm: null, breadthMm: null }), [key]: value };
  }, 'Edit hand size', `hand.${key}`);
  const change = (next: Draft) => { setDraft(next); setAsking(false); };
  const field = (figure: WearerFigure) =>
    <label key={figure.key}>{figureLabel(figure, units)}
      <input type="text" inputMode="decimal" value={figureText(figure, savedSettings!, draft.typing, units)} disabled={locked} aria-describedby={`${id}-limits-${figure.key}`}
        aria-invalid={!Number.isFinite(figureValue(figure, savedSettings!, draft.typing)) || undefined}
        onChange={event => change({ ...draft, typing: typeFigure(figure, event.target.value, savedSettings!, draft.typing, units) })} />
      <span id={`${id}-limits-${figure.key}`} className="sr-only">{figureLimits(figure, units)}</span>
    </label>;

  return <section className="measure-hand" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Hand assist</h3>
    <p className="measure-note">A ring with a soft lining on each finger, a back-of-hand piece, and a cable from each finger over the back of the hand and wrist to a constant-force spring on the forearm piece. The springs hold the fingers open; the wearer grips to close them, and letting go opens them again. Nothing sits in the palm or under the wrist, and nothing is powered.</p>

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
    {handMissing && <p className="measure-note">{units.prose(handMissing)}</p>}
    {!handMissing && !assembly && <p className="measure-note">Propose the forearm cuff first: the hand assist is worn with it, in its design.</p>}
    {!handMissing && assembly && !cuffPlaced && <p className="measure-note">Accept the forearm cuff first: the forearm piece is made from its shell.</p>}
    {!handMissing && cuffPlaced && !palmSide && <div className="measure-worn" role="status">
      <p>{PALM_CUFF_NEEDED}</p>
      <div className="measure-actions"><button type="button" disabled={locked} onClick={onPalmSide}>Open the cuff along the palm side</button></div>
    </div>}

    {settings && !handMissing && palmSide && <>
      <div className="measure-grid" role="group" aria-label="The wearer’s figures">
        {WEARER_FIGURES.map(field)}
        <label className="measure-hand-wide">Spring on each cable
          <select value={settings.springItemId ?? ''} disabled={locked} onChange={event => change({ ...draft, springItemId: event.target.value || null })}>
            <option value="">Chosen by the design</option>
            {SPRINGS.map(spring => <option key={spring.itemId} value={spring.itemId}>{units.prose(springLabel(spring.itemId))}</option>)}
          </select>
        </label>
      </div>
      <p className="measure-note">The stiffness, the grip and the raise are starting values: measure the wearer’s, with a clinician. Measure the stiffness with the wrist level, as the torque that holds the knuckle straight: the stuck finger’s own, as the relaxed wrist’s pull is added for you. Measure the grip with a spring scale hooked under a middle ring.</p>
      {typedProblem && <Problem units={units} className="measure-problem" text={typedProblem} />}
      {worked?.problem && <Problem units={units} className="measure-problem" text={worked.problem} />}
      {figures && <Figures figures={figures} gripN={settings!.gripN} units={units} />}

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
const PLACES: Record<keyof Pressures, string> = { anchorKPa: 'middle ring', middleKnuckleKPa: 'middle knuckle' };

/** The springs' spare force as the springs check gives it, to two places in newtons, except that a little over nothing is
 * said so: rounded it would read 0.00 N, which converts to 0 lbf to spare. */
const spare = (newtons: number) => newtons < 0 ? `${(-newtons).toFixed(2)} N short`
  : newtons > 0 && newtons < 0.005 ? 'under 0.01 N to spare' : `${newtons.toFixed(2)} N to spare`;

function Figures({ figures, gripN, units }: { figures: AssistFigures; gripN: number; units: Units }) {
  const id = useId();
  const travel = figures.fingers.map(item => item.travelMm);
  const [where, kPa] = (Object.entries(figures.closing) as [keyof Pressures, number][]).reduce((a, b) => b[1] > a[1] ? b : a);
  const passed = figures.checks.filter(check => check.pass).length;
  // Whole millimetres, as the springs check's sentence gives the lever, rounded before the unit system converts them.
  // units.text's digits are significant figures, so they cannot ask for this.
  const mm = (value: number) => units.text('length', Math.round(value));
  // Forces in newtons to two places, as the checks' sentences give them, then converted as those sentences are. The
  // wearer's grip is given to six figures: one typed in lbf is stored in newtons to twelve, and fewer would read back
  // converted as another number, 1 lbf as 0.989 lbf.
  const force = units.prose;
  return <div className="measure-hand-figures">
    <dl aria-label="What the design asks">
      <div><dt>Springs opening the hand</dt><dd>{force(spare(figures.openSpareN))}</dd></div>
      <div><dt>Cable’s lever over a knuckle</dt><dd>{mm(figures.leverMm.rest)} straight, {mm(figures.leverMm.least)} or more as it closes</dd></div>
      <div><dt>Grip to close the hand</dt><dd>{force(`up to ${figures.closeN.toFixed(2)} N at a middle ring, against ${Number(gripN.toPrecision(6))} N`)}</dd></div>
      <div><dt>Finger force at rest</dt><dd>{force(`${figures.restN.toFixed(2)} N, against ${SKIN.fingerN.toFixed(2)} N`)}</dd></div>
      <div><dt>Skin while gripping</dt><dd>{force(`up to ${mmHg(kPa).toFixed(0)} mmHg (${kPa.toFixed(1)} kPa), under a ${PLACES[where]}`)}</dd></div>
      <div><dt>Cable taken up opening</dt><dd>{mm(Math.min(...travel))} to {mm(Math.max(...travel))}</dd></div>
      <div><dt>Spring</dt><dd>{force(springLabel(figures.spring.itemId))}, about {figures.springMonths.toFixed(0)} months</dd></div>
    </dl>
    <p id={`${id}-summary`} className={passed === figures.checks.length ? 'measure-drawn' : 'measure-worn'} role="status">
      {passed === figures.checks.length ? `All ${figures.checks.length} checks pass.` : `${figures.checks.length - passed} of ${figures.checks.length} checks fail.`}
    </p>
    <ul className="measure-hand-checks" aria-describedby={`${id}-summary`}>
      {figures.checks.map(check => <li key={check.id} data-pass={check.pass}>
        <span className="measure-hand-verdict">{check.pass ? 'Pass' : 'Fail'}</span>
        <div>
          <strong>{check.label}</strong>
          <p>{units.prose(check.text)}</p>
          <details><summary>Where the limit comes from</summary><p>{units.prose(check.basis)}</p></details>
        </div>
      </li>)}
    </ul>
  </div>;
}

/** The pieces in the design, grouped as they were proposed. */
function Pieces({ placed, locked, onOpenPart }: { placed: PlacedPiece[]; locked: boolean; onOpenPart: (part: PartDocument) => void }) {
  // A part placed more than once, as the carriers, the bearings and the springs are, is listed once.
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

