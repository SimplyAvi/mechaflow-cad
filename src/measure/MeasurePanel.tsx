/* The measurement sheet beside the model: a row for each cross-section of the arm, the points to
 * keep clear of, the test rings that check the numbers on the person, and the cuff made to them. The
 * arm in the view is drawn from it as it is typed. */
import type { Side } from '../body/sides';
import { Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AroundArm, BodyPoint, BodyPointKind, CadDocument, PartDocument, ReadingMethod } from '../precision/documents';
import type { Units } from '../units/units';
import type { Rebuilt } from '../precision/partSolid';
import { PhotoDialog } from './photo/PhotoDialog';
import { sampleArm } from './sample/arms';
import { samplePhotos } from './sample/camera';
import { applyPhotos, isFromPhoto, photoNote, typedOver } from './photoValues';
import { armShape, drawableReadings, pointPlace, readingState, type ArmShape } from './armShape';
import { aroundNames, methodNames, newPoint, newReading, pointKindNames, SUGGESTED_DISTANCES_MM } from './reference';
import { cuffSettingsOf, pendingCuff, placedCuff, type CuffSettings } from './cuff';
import { CuffSection } from './CuffSection';
import { HandAssistSection } from './hand/HandAssistSection';
import type { HandAssistSettings } from './hand/assist';
import { AskReplace, LengthField, useSteadyDocuments } from './fields';
import { placedRings, RING, ringPlan } from './testRings';
import { WORN_NOTE } from './worn';
import type { MeasureSession } from './useMeasure';
import './measure.css';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What the view and the panel both say about how far the arm is drawn. */
export function drawnText(shape: ArmShape | null, units: Units): string {
  if (!shape || shape.readings.length < 2) return 'Two complete readings draw the arm. Nothing is guessed before the first or past the last.';
  return `Drawn only from ${units.text('length', shape.fromMm)} to ${units.text('length', shape.toMm)} above the wrist crease. Nothing is guessed before the first reading or past the last.`;
}

/** The same, in the few words the view has room for. */
export function chipText(shape: ArmShape, units: Units): string {
  if (shape.readings.length < 2) return 'One section drawn. A second reading draws the arm between them.';
  return `Measured arm, ${units.text('length', shape.fromMm)} to ${units.text('length', shape.toMm)} only. Nothing is guessed past the readings.`;
}

interface Props {
  session: MeasureSession;
  document: CadDocument;
  /** The project's documents as they are now, a ring's own among them. */
  documents: readonly CadDocument[];
  units: Units;
  locked: boolean;
  /** A design for both arms: the radios switch the arm whose readings are shown, instead of saying which arm the readings are of. */
  armTabs?: { sides: readonly Side[]; active: Side; onChange: (side: Side) => void; /** The cuff, rings and hand beside the readings are of the first arm measured only. */ readingsOnly: boolean; /** Whether this arm has readings in the design, which Remove measurements takes off. */ held: boolean };
  /** The project's required safety factor and the solids built so far: what the cuff shell is checked and weighed by. */
  safetyFactor: number;
  rebuilt: Rebuilt;
  onMakeRings: (replaceEdited: boolean) => void;
  onOpenRing: (part: PartDocument) => void;
  onProposeCuff: () => void;
  onReviewCuff: () => void;
  onUpdateCuff: (settings: CuffSettings, replaceEdited: boolean) => void;
  onProposeHand: (settings: HandAssistSettings) => void;
  onUpdateHand: (settings: HandAssistSettings, replaceEdited: boolean) => void;
  onPlayHand: (settings: HandAssistSettings) => void;
  onRemove: () => void;
  onClose: () => void;
  /** The sample arm this design was started from: its photos are drawn rather than asked for. */
  sample?: { armId: string; /** Open the photos at once, as choosing the sample arm does. */ open: boolean; onOpened: () => void };
  /** Open the photos at once, as the hand assist standard asks for a design of any arm. */
  askPhotos?: { open: boolean; onOpened: () => void };
  /** The design is for a person's hand or wrist: measuring leads on to the hand assist standard. */
  onStandard?: () => void;
}

export function MeasurePanel({ session, document, documents: given, units, locked, armTabs, safetyFactor, rebuilt, onMakeRings, onOpenRing, onProposeCuff, onReviewCuff, onUpdateCuff, onProposeHand, onUpdateHand, onPlayHand, onRemove, onClose, sample, askPhotos, onStandard }: Props) {
  const { reference, change, endField, focused, setFocused } = session;
  const documents = useSteadyDocuments(given);
  const id = useId();
  // A row taken off screen never says it lost the focus.
  useEffect(() => () => setFocused(null), [setFocused]);
  const pointerHeld = useHeldPointer();
  const [photos, setPhotos] = useState(false);
  const photosButton = useRef<HTMLButtonElement>(null);
  const arm = sample ? sampleArm(sample.armId) : undefined;
  const drawn = useMemo(() => arm && samplePhotos(arm), [arm]);
  // Choosing a sample arm opens its photos at once, and says so, so closing them leaves them closed.
  const opening = (!!sample?.open || !!askPhotos?.open) && reference !== null;
  if (opening && !photos) setPhotos(true);
  const opened = sample?.open ? sample.onOpened : askPhotos?.onOpened;
  useEffect(() => {
    if (opening && photos) opened!();
  }, [opening, photos, opened]);
  if (!reference) return null;
  const { readings, points } = reference;
  const shape = armShape(readings);
  const ready = drawableReadings(readings).length;
  const length = (mm: number) => units.text('length', mm);
  const unit = units.unit('length');

  const set = (readingId: string, key: 'distanceMm' | 'circumferenceMm' | 'widthMm', value: number | null) =>
    change(draft => {
      const reading = draft.readings.find(item => item.id === readingId)!;
      reading[key] = value;
      if (key !== 'distanceMm') typedOver(reading, key === 'widthMm' ? 'width' : 'around');
    }, 'Edit reading', `${readingId}.${key}`);
  const setPoint = (pointId: string, update: (point: BodyPoint) => void, label: string, field?: string) =>
    change(draft => update(draft.points.find(item => item.id === pointId)!), label, field && `${pointId}.${field}`);
  const focusLast = (selector: string) => requestAnimationFrame(() => [...window.document.querySelectorAll<HTMLElement>(selector)].at(-1)?.focus());

  return <aside className="precision-queue measure-panel" aria-label="Measure">
    <div className="queue-heading">
      <h2>Arm measurements</h2>
      <span>{ready} of {readings.length} drawn</span>
      <button type="button" className="panel-close" aria-label="Close measurements" onClick={onClose}>×</button>
    </div>
    <div className="measure-scroll">
      <details className="measure-how">
        <summary>How to take a reading</summary>
        <ol>
          <li>Rest the arm palm down, relaxed. Mark a line just above the wrist crease, then more up to below the elbow. Five lines are plenty.</li>
          <li>Measure each line’s distance from the wrist crease.</li>
          <li>Wrap a tape round it, snug but not squeezing. Read it twice.</li>
          <li>Measure the width across, with calipers or between two books.</li>
        </ol>
      </details>

      <fieldset className="measure-arm" disabled={locked}>
        <legend>Which arm</legend>
        {(armTabs ? armTabs.sides : ['left', 'right'] as const).map(arm => <label key={arm}>
          <input type="radio" name={`${id}-arm`} checked={(armTabs ? armTabs.active : reference.arm) === arm}
            onChange={() => armTabs ? armTabs.onChange(arm) : change(draft => { draft.arm = arm; }, 'Choose arm')} />
          {arm === 'left' ? 'Left' : 'Right'}
        </label>)}
      </fieldset>

      <table className="measure-table">
        <caption className="sr-only">Readings along the forearm, in {unit}</caption>
        <thead>
          <tr>
            <th scope="col">From wrist ({unit})</th>
            <th scope="col">Around ({unit})</th>
            <th scope="col">Width ({unit})</th>
            <td />
          </tr>
        </thead>
        {readings.map((reading, index) => {
          const found = readingState(reading, readings, length);
          const row = `Reading ${index + 1}`, message = `${id}-${reading.id}`;
          const invalid = found.state === 'invalid' ? found.field : null;
          const typing = focused === reading.id;
          // What is missing is said once the row is left, not while it is being filled.
          const note = found.state === 'invalid' ? found.reason
            : found.state === 'incomplete' && !typing ? `Not drawn yet: needs ${found.missing.join(' and ')}.` : '';
          const fromPhotos = !typing ? photoNote(reading, length) : '';
          const field = (key: 'distanceMm' | 'circumferenceMm' | 'widthMm', label: string, name: 'distance' | 'around' | 'width', placeholder?: string) => {
            // Where a size came from: the photos, or a tape or calipers in the user's hand.
            const source = name === 'distance' || reading[key] === null ? null : isFromPhoto(reading, name) ? 'photo' : 'tape';
            const tag = `${message}-${name}-from`;
            return <td>
              <LengthField label={`${row}, ${label}`} value={reading[key]} units={units} disabled={locked} placeholder={placeholder}
                invalid={invalid === name} describedBy={[note ? message : '', source ? tag : ''].filter(Boolean).join(' ') || undefined}
                onType={value => set(reading.id, key, value)} onLeave={endField} />
              {source && <span id={tag} className="measure-from" data-from={source}>{source}</span>}
            </td>;
          };
          return <tbody key={reading.id} data-state={found.state} data-focused={typing || undefined}
            onFocus={() => setFocused(reading.id)}
            onBlur={event => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              const leave = () => setFocused(current => current === reading.id ? null : current);
              // Leaving a row can add a line under it. Added while a button further down is being
              // pressed, it would move the button from under the pointer and lose the click.
              if (pointerHeld.current) window.addEventListener('pointerup', () => setTimeout(leave), { once: true });
              else leave();
            }}>
            <tr>
              {field('distanceMm', 'distance from wrist', 'distance', index < SUGGESTED_DISTANCES_MM.length ? `e.g. ${units.figure('length', SUGGESTED_DISTANCES_MM[index]!, { digits: 3 })}` : undefined)}
              {field('circumferenceMm', 'around', 'around')}
              {field('widthMm', 'width', 'width')}
              <td>
                <button type="button" className="measure-icon" aria-label={`Remove reading ${index + 1}`} disabled={locked}
                  onClick={() => change(draft => { draft.readings = draft.readings.filter(item => item.id !== reading.id); }, 'Remove reading')}>
                  <Trash2 aria-hidden="true" />
                </button>
              </td>
            </tr>
            <tr>
              <td colSpan={4}>
                <div className="measure-taken">
                  {!isFromPhoto(reading, 'width') && <label>Width taken with
                    <select aria-label={`${row}, width taken with`} value={reading.method ?? ''} disabled={locked}
                      onChange={event => change(draft => { draft.readings[index]!.method = (event.target.value || null) as ReadingMethod | null; }, 'Edit reading')}>
                      <option value="">Not said</option>
                      {Object.entries(methodNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>}
                  {note && <p id={message} className={found.state === 'invalid' ? 'measure-problem' : 'measure-note'}>{note}</p>}
                  {fromPhotos && <p className="measure-problem measure-retake">{fromPhotos}</p>}
                </div>
              </td>
            </tr>
          </tbody>;
        })}
      </table>
      <div className="measure-actions">
        <button type="button" disabled={locked} onClick={() => {
          change(draft => { draft.readings.push(newReading()); }, 'Add reading');
          focusLast('.measure-table tbody tr:first-child input[aria-label$="distance from wrist"]');
        }}>Add reading</button>
        <button ref={photosButton} type="button" disabled={locked} onClick={() => setPhotos(true)}>Measure from photos…</button>
      </div>
      <p className="measure-drawn" role="status">{drawnText(shape, units)}</p>
      {/* A design for a hand goes on to the standard, step by step. */}
      {onStandard && ready >= 2 && <>
        <p className="measure-note">{sample ? 'The simulated arm is measured.' : 'The forearm is measured.'} Next: the hand assist standard takes it from here, step by step.</p>
        <div className="measure-actions">
          <button type="button" className="is-primary" onClick={onStandard}>Continue the hand assist standard</button>
        </div>
      </>}
      {/* The sample walks on to a design, which lies further down the panel than the table just filled. */}
      {!onStandard && sample && ready >= 2 && document.kind === 'assembly' && !pendingCuff(document) && !placedCuff(document, reference.id, documents).length && <>
        <p className="measure-note">The sample arm is measured. Next: design its forearm cuff.</p>
        <div className="measure-actions">
          <button type="button" className="is-primary" onClick={event => {
            const cuff = event.currentTarget.closest('.measure-scroll')!.querySelector('.measure-cuff')!;
            cuff.querySelector('button')!.focus({ preventScroll: true });
            cuff.scrollIntoView?.({ block: 'start' });
          }}>Go to the forearm cuff</button>
        </div>
      </>}

      {armTabs?.readingsOnly && <p className="measure-note">The test rings, forearm cuff and hand assist are made for the first arm measured, {armTabs.sides.find(side => side !== armTabs.active)}. This arm has its readings, its arm assist standard and its hand standard.</p>}
      {!armTabs?.readingsOnly && <>
      <Rings document={document} documents={documents} session={session} units={units} ready={ready} locked={locked} onMakeRings={onMakeRings} onOpenRing={onOpenRing} />
      <CuffSection reference={reference} document={document} documents={documents} units={units} locked={locked} ready={ready} safetyFactor={safetyFactor} rebuilt={rebuilt}
        onPropose={onProposeCuff} onReview={onReviewCuff} onUpdate={onUpdateCuff} onOpenPart={onOpenRing} />
      <HandAssistSection reference={reference} document={document} documents={documents} session={session} units={units} locked={locked}
        sampleHand={arm ? { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm } : null}
        onPropose={onProposeHand} onReview={onReviewCuff} onUpdate={onUpdateHand} onPlay={onPlayHand} onOpenPart={onOpenRing}
        onPalmSide={() => { if (document.kind === 'assembly') onUpdateCuff({ ...cuffSettingsOf(document, placedCuff(document, reference.id, documents)), openOn: 'palm' }, false); }} />
      </>}

      <section aria-labelledby={`${id}-points`}>
        <h3 id={`${id}-points`}>Marked points</h3>
        {!points.length && <p className="measure-note">Bony points and sore spots, for a design to keep clear of.</p>}
        <ul className="measure-points">
          {points.map((point, index) => {
            const place = pointPlace(point, shape, reference.arm), name = `Point ${index + 1}`;
            return <li key={point.id}>
              <div className="measure-point-head">
                <select aria-label={`${name}, kind`} value={point.kind} disabled={locked} data-kind={point.kind}
                  onChange={event => setPoint(point.id, draft => { draft.kind = event.target.value as BodyPointKind; }, 'Edit point')}>
                  {Object.entries(pointKindNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <input type="text" aria-label={`${name}, name`} placeholder="Name, such as wrist bone" value={point.name} disabled={locked} maxLength={200}
                  onChange={event => setPoint(point.id, draft => { draft.name = event.target.value; }, 'Name point', 'name')} onBlur={endField} />
                <button type="button" className="measure-icon" aria-label={`Remove point ${index + 1}`} disabled={locked}
                  onClick={() => change(draft => { draft.points = draft.points.filter(item => item.id !== point.id); }, 'Remove point')}>
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
              <div className="measure-point-place">
                <label>From wrist ({unit})
                  <LengthField label={`${name}, distance from wrist`} value={point.distanceMm} units={units} disabled={locked}
                    onType={value => setPoint(point.id, draft => { draft.distanceMm = value; }, 'Place point', 'distance')} onLeave={endField} />
                </label>
                <label>Where round the arm
                  <select aria-label={`${name}, where round the arm`} value={point.around} disabled={locked}
                    onChange={event => setPoint(point.id, draft => { draft.around = event.target.value as AroundArm; }, 'Place point')}>
                    {Object.entries(aroundNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              {'reason' in place && <p className="measure-note">{place.reason}</p>}
            </li>;
          })}
        </ul>
        <div className="measure-actions">
          <button type="button" disabled={locked} onClick={() => {
            change(draft => { draft.points.push(newPoint()); }, 'Mark point');
            focusLast('.measure-points input[type="text"]');
          }}>Mark a point</button>
        </div>
      </section>

      <section aria-labelledby={`${id}-about`}>
        <h3 id={`${id}-about`}>When and how</h3>
        <label className="measure-field">Posture
          <input type="text" value={reference.posture} placeholder="Palm down, relaxed" disabled={locked} maxLength={4000}
            onChange={event => change(draft => { draft.posture = event.target.value; }, 'Edit posture', 'posture')} onBlur={endField} />
        </label>
        <label className="measure-field">Date taken
          <input type="date" value={reference.takenOn} disabled={locked} max="9999-12-31"
            onChange={event => change(draft => { draft.takenOn = event.target.value; }, 'Edit date', 'date')} onBlur={endField} />
        </label>
        <label className="measure-field">Notes
          <textarea rows={3} value={reference.notes} placeholder="Time of day, swelling, anything that was different" disabled={locked} maxLength={10000}
            onChange={event => change(draft => { draft.notes = event.target.value; }, 'Edit notes', 'notes')} onBlur={endField} />
        </label>
      </section>

      <section aria-label="This measurement">
        <label className="measure-check">
          <input type="checkbox" checked={!session.hidden} onChange={event => session.setHidden(!event.target.checked)} />
          Show the arm in the view
        </label>
        {reference.hand && !session.hidden && <label className="measure-check">
          <input type="checkbox" checked={session.showBones} onChange={event => session.setShowBones(event.target.checked)} />
          Show bones
        </label>}
        <p className="measure-note">The measured arm is health information. It is saved with this design and left out of downloaded or exported copies unless you choose to include it. The one exception is the hand assist standard's exported parts, whose design sheet states the hand and wrist sizes, the forearm girth and the wearer's figures. It is never a part: it has no weight and is not printed.</p>
        <button type="button" className="measure-remove" disabled={locked || !(armTabs ? armTabs.held : document.measuredReference)} onClick={onRemove}>Remove measurements</button>
      </section>
    </div>
    {photos && <PhotoDialog reference={reference} units={units} sample={drawn}
      onFill={values => change(draft => applyPhotos(draft, values), 'Fill from photos')}
      onClose={() => { setPhotos(false); requestAnimationFrame(() => photosButton.current?.focus()); }} />}
  </aside>;
}

/** Whether a mouse button or finger is down anywhere. */
function useHeldPointer() {
  const held = useRef(false);
  useEffect(() => {
    const down = () => { held.current = true; }, up = () => { held.current = false; };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  return held;
}

/** Making the test rings, and keeping them in step with the table. */
function Rings({ document, documents, session, units, ready, locked, onMakeRings, onOpenRing }: {
  document: CadDocument; documents: readonly CadDocument[]; session: MeasureSession; units: Units; ready: number; locked: boolean;
  onMakeRings: (replaceEdited: boolean) => void; onOpenRing: (part: PartDocument) => void;
}) {
  const id = useId();
  const reference = session.reference!;
  const rings = useMemo(() => document.kind === 'assembly' ? placedRings(document, reference.id, documents) : [], [document, reference.id, documents]);
  const plan = useMemo(() => document.kind === 'assembly' ? ringPlan(document, reference, documents) : null, [document, reference, documents]);
  const changes = plan ? plan.missing.length + plan.stale.length + plan.orphaned.length : 0;
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const answer = (replaceEdited: boolean | null) => {
    setAsking(false);
    if (replaceEdited !== null) onMakeRings(replaceEdited);
    trigger.current?.focus();
  };

  return <section className="measure-rings" aria-labelledby={`${id}-rings`}>
    <h3 id={`${id}-rings`}>Test rings</h3>
    <p className="measure-note">Print them, slip them on, and correct the table where one is tight or loose. Each is open on top, {units.text('length', RING.wallMm)} thick and {units.text('length', RING.lengthMm)} long, drawn to the numbers with no padding.</p>
    <p className="measure-worn">{WORN_NOTE}</p>
    {rings.length > 0 && <ul className="measure-ring-list" aria-label="Test rings made">
      {rings.map(ring => <li key={ring.instance.id}>
        <span>{ring.instance.name}{ring.edited && <em> edited by hand</em>}</span>
        <button type="button" aria-label={`Open ${ring.instance.name}`} disabled={locked} onClick={() => onOpenRing(ring.part)}>Open</button>
      </li>)}
    </ul>}
    <div className="measure-actions">
      {rings.length === 0
        ? <button ref={trigger} type="button" className="is-primary" disabled={locked || !ready} onClick={() => onMakeRings(false)}>
          {ready ? `Make ${plural(ready, 'test ring')}` : 'Make test rings'}{document.kind === 'part' && ready ? ' in a new design' : ''}
        </button>
        : <button ref={trigger} type="button" className={changes ? 'is-primary' : undefined} disabled={locked || !changes || asking}
          onClick={() => { if (plan!.edited.length) setAsking(true); else onMakeRings(false); }}>Update test rings</button>}
    </div>
    {!ready && <p className="measure-note">Each complete reading makes one ring.</p>}
    {rings.length > 0 && !changes && <p className="measure-note">The rings match the table.</p>}
    {rings.length > 0 && <p className="measure-note">Open a ring, then use Print file to save it for the printer.</p>}
    {asking && plan && <AskReplace onAnswer={answer}
      question={`${plural(plan.edited.length, 'ring')} you edited by hand no longer match${plan.edited.length === 1 ? 'es' : ''} the table: ${plan.edited.map(ring => ring.instance.name).join(', ')}.`} />}
  </section>;
}
