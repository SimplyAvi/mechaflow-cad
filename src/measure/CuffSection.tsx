/* The forearm cuff in the Measure panel: asking for one, and keeping the accepted one in step with
 * the table and its own numbers. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CadDocument, MeasuredReference, PartDocument, Proposal } from '../precision/documents';
import type { Units } from '../units/units';
import {
  CUFF_RECIPE, cuffLayout, cuffPlan, cuffRecord, cuffSettingsOf, linerChoiceNames, pendingCuff, pendingCuffOutdated, placedCuff,
  PRESSURE_NOT_CHECKED, reliefNotes, startingSettings, type CuffSettings, type LinerKind, type PlacedCuff,
} from './cuff';
import { CuffShellStrength } from './CuffShellStrength';
import { AskReplace, LengthField } from './fields';
import { CUFF_SHELL_MATERIALS, openingNames, type CuffOpening } from './cuff';
import { statureOf } from '../library/lifting';
import { partMassKg } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';

interface Props {
  reference: MeasuredReference;
  document: CadDocument;
  /** The project's documents as they are now, a cuff part's own among them. */
  documents: readonly CadDocument[];
  units: Units;
  locked: boolean;
  ready: number;
  /** The project's required safety factor, and the solids built so far, to weigh the shell by. */
  safetyFactor: number;
  rebuilt: Rebuilt;
  onPropose: () => void;
  onReview: () => void;
  onUpdate: (settings: CuffSettings, replaceEdited: boolean) => void;
  onOpenPart: (part: PartDocument) => void;
}

const problemOf = (work: () => unknown): string => {
  try { work(); return ''; } catch (cause) { return cause instanceof Error ? cause.message : String(cause); }
};

/** What the numbers of a waiting cuff were drawn with. */
const waitingSettings = (document: CadDocument): CuffSettings | undefined => document.kind !== 'assembly' ? undefined
  : (document.proposals as Proposal[]).filter(item => item.status === 'pending' && item.source.recipeId === CUFF_RECIPE)
    .flatMap(item => item.changes).flatMap(change => 'collection' in change && change.collection === 'parts' && change.after ? [cuffRecord(change.after)?.settings] : [])[0];

/** Settings as text, a blank number (NaN) kept apart from an empty one (null). */
const settingsKey = (settings: CuffSettings): string => JSON.stringify(settings, (_key, value: unknown) => Number.isNaN(value) ? 'NaN' : value);

/** What the marked points mean for the cuff these numbers would make. On screen only. */
function Reliefs({ reference, settings }: { reference: MeasuredReference; settings: CuffSettings }) {
  const asked = settingsKey(settings);
  const notes = useMemo(() => {
    try { return reliefNotes(reference, cuffLayout(reference, settings)); } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the settings' text: they are made afresh each render.
  }, [reference, asked]);
  if (!notes) return null;
  return <ul className="measure-relief" aria-label="Relief over marked points">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>;
}

/** Asked every time before a cuff is proposed. */
const CONCERNS = ['Numb areas', 'Swelling', 'Sores', 'Stiff joints'] as const;

/** The health questions. The answers live here only: they are not saved or exported. */
export function Screening({ onClear, onCancel, action = 'Propose cuff' }: { onClear: () => void; onCancel: () => void; action?: string }) {
  const id = useId();
  const box = useRef<HTMLFormElement>(null);
  const [answers, setAnswers] = useState<Partial<Record<typeof CONCERNS[number], boolean>>>({});
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => { box.current?.querySelector('input')?.focus(); }, []);
  const answered = CONCERNS.every(concern => answers[concern] !== undefined);
  const concern = CONCERNS.some(item => answers[item]);
  const clear = answered && (!concern || reviewed);
  return <form ref={box} className="measure-ask measure-screen" aria-labelledby={id} onSubmit={event => { event.preventDefault(); if (clear) onClear(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
    <p id={id}>Before a cuff is designed: does this arm or hand have any of these? The answers are not saved.</p>
    {CONCERNS.map(item => <fieldset key={item}>
      <legend>{item}</legend>
      {([['Yes', true], ['No', false]] as const).map(([label, value]) => <label key={label}>
        <input type="radio" name={`${id}-${item}`} checked={answers[item] === value} onChange={() => { setAnswers(current => ({ ...current, [item]: value })); setReviewed(false); }} />{label}
      </label>)}
    </fieldset>)}
    {concern && <>
      <p className="measure-worn" role="alert">See a clinician first. A cuff is designed only after a clinician has looked at this arm.</p>
      <label className="measure-screen-check"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
        A clinician has reviewed this and said to go ahead</label>
    </>}
    <div className="measure-actions">
      <button type="submit" className={clear ? 'is-primary' : undefined} disabled={!clear}>{action}</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

export function CuffSection({ reference, document, documents, units, locked, ready, safetyFactor, rebuilt, onPropose, onReview, onUpdate, onOpenPart }: Props) {
  const id = useId();
  const placed = useMemo(() => document.kind === 'assembly' ? placedCuff(document, reference.id, documents) : [], [document, reference.id, documents]);
  const pending = pendingCuff(document);
  const outdated = useMemo(() => pending && document.kind === 'assembly' && pendingCuffOutdated(document), [pending, document]);
  // What stops a cuff being drawn to these readings at all, such as an arm measured over too short a length.
  const starting = useMemo(() => startingSettings(reference), [reference]);
  const unfit = useMemo(() => ready < 2 ? '' : problemOf(() => cuffLayout(reference, starting)), [ready, reference, starting]);
  const shellKg = useMemo(() => shellWeight(placed, rebuilt), [placed, rebuilt]);
  const [screening, setScreening] = useState(false);
  const asked = useRef<HTMLButtonElement>(null);
  const screen = screening && !locked && <Screening onClear={() => { setScreening(false); onPropose(); }}
    onCancel={() => { setScreening(false); asked.current?.focus(); }} />;

  return <section className="measure-cuff" aria-labelledby={`${id}-cuff`}>
    <h3 id={`${id}-cuff`}>Forearm cuff</h3>
    <p className="measure-note">A padded, vented cuff with straps, open along the top, shaped to these numbers. It arrives as a proposal to check and change before anything is made.</p>
    <p className="measure-note">{PRESSURE_NOT_CHECKED}</p>

    {pending && <>
      <p className="measure-drawn" role="status">{outdated ? 'A cuff is waiting in Proposals, drawn before the table changed.' : 'A cuff is waiting in Proposals.'}</p>
      <div className="measure-actions">
        {outdated && <button ref={asked} type="button" className={screening ? undefined : 'is-primary'} disabled={locked} aria-expanded={screening} onClick={() => setScreening(true)}>Draw it again</button>}
        <button type="button" className={outdated ? undefined : 'is-primary'} disabled={locked} onClick={onReview}>Review cuff</button>
      </div>
      {outdated && screen}
      {waitingSettings(document) && <Reliefs reference={reference} settings={waitingSettings(document)!} />}
    </>}

    {!pending && !placed.length && <>
      <div className="measure-actions">
        <button ref={asked} type="button" disabled={locked || ready < 2 || Boolean(unfit)} aria-expanded={screening} onClick={() => setScreening(true)}>
          Propose forearm cuff{document.kind === 'part' && ready >= 2 ? ' in a new design' : ''}
        </button>
      </div>
      {ready < 2 && <p className="measure-note">Two complete readings are needed.</p>}
      {unfit && <p className="measure-note">{unfit}</p>}
      {!unfit && screen}
      {ready >= 2 && !unfit && <Reliefs reference={reference} settings={starting} />}
    </>}

    {placed.length > 0 && document.kind === 'assembly' && <>
      <ul className="measure-ring-list" aria-label="Cuff parts">
        {placed.map(item => <li key={item.instance.id}>
          <span>{item.instance.name}{item.edited && <em> edited by hand</em>}</span>
          <button type="button" aria-label={`Open ${item.instance.name}`} disabled={locked} onClick={() => onOpenPart(item.part)}>Open</button>
        </li>)}
      </ul>
      <Numbers key={JSON.stringify(cuffSettingsOf(document, placed))} saved={cuffSettingsOf(document, placed)} reference={reference}
        assembly={document} documents={documents} units={units} locked={locked} onUpdate={onUpdate}
        safetyFactor={safetyFactor} shellKg={shellKg} />
    </>}
  </section>;
}

/** What the placed shell weighs, kg, or null while it is not built. */
function shellWeight(placed: readonly PlacedCuff[], rebuilt: Rebuilt): number | null {
  const shell = placed.find(item => item.role === 'shell');
  return shell ? partMassKg(shell.part, rebuilt) : null;
}

/** The plan for these numbers, or what stops one. */
function planned(...given: Parameters<typeof cuffPlan>): { made: ReturnType<typeof cuffPlan> | null; problem: string } {
  try { return { made: cuffPlan(...given), problem: '' }; } catch (cause) { return { made: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
}

type Draft = { [K in Exclude<keyof CuffSettings, 'liner' | 'openingPercent' | 'openOn' | 'straps' | 'shellMaterialId' | 'shellSpanDeg' | 'shellTurnDeg'>]: number | null } & { openingPercent: string; openOn: CuffOpening; straps: string; liner: LinerKind; shellMaterialId: string };

/** The accepted cuff's numbers, and remaking it from them. */
function Numbers({ saved, reference, assembly, documents, units, locked, onUpdate, safetyFactor, shellKg }: {
  saved: CuffSettings; reference: MeasuredReference; assembly: Extract<CadDocument, { kind: 'assembly' }>; documents: readonly CadDocument[];
  units: Units; locked: boolean; onUpdate: Props['onUpdate']; safetyFactor: number; shellKg: number | null;
}) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>({ ...saved, openingPercent: String(saved.openingPercent), straps: String(saved.straps) });
  /** Labels of the fields holding text that is not a length, which the draft does not have. */
  const [refused, setRefused] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setDraft(current => ({ ...current, [key]: value })); setAsking(false); };
  const unit = units.unit('length');

  const number = (text: string) => text.trim() ? Number(text) : Number.NaN;
  const settings: CuffSettings = {
    ...draft,
    gapMm: draft.gapMm ?? Number.NaN, wallMm: draft.wallMm ?? Number.NaN, ventMm: draft.ventMm ?? Number.NaN,
    ventSpacingMm: draft.ventSpacingMm ?? Number.NaN, strapWidthMm: draft.strapWidthMm ?? Number.NaN,
    openingPercent: number(draft.openingPercent), straps: number(draft.straps),
  };
  const asked = settingsKey(settings);
  const { made, problem } = useMemo(() => refused.length
    ? { made: null, problem: `${refused[0]} is not a length that can be used. Type a number like 2.8, with a point for decimals.` }
    : planned(assembly, reference, documents, settings),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the settings' text: they are made afresh each render.
  [assembly, reference, documents, asked, refused]);
  const changes = made ? made.missing.length + made.stale.length : 0;
  const asSaved = (Object.keys(saved) as (keyof CuffSettings)[]).every(key => Object.is(saved[key], settings[key]));
  const names = (items: PlacedCuff[]) => items.map(item => item.instance.name).join(', ');

  const refuse = (label: string, now: boolean) => {
    setRefused(current => current.includes(label) === now ? current : now ? [...current, label] : current.filter(item => item !== label));
    if (now) setAsking(false);
  };
  const length = (key: 'gapMm' | 'wallMm' | 'fromMm' | 'toMm' | 'ventMm' | 'ventSpacingMm' | 'strapWidthMm', label: string, placeholder?: string) =>
    <label>{label} ({unit})
      <LengthField label={label} value={draft[key]} units={units} disabled={locked} placeholder={placeholder}
        onType={value => set(key, value)} onRefused={now => refuse(label, now)} />
    </label>;

  return <form className="measure-cuff-numbers" aria-label="Cuff numbers" onSubmit={event => {
    event.preventDefault();
    if (locked || !changes) return;
    if (made!.edited.length) setAsking(true);
    else onUpdate(settings, false);
  }}>
    <div className="measure-grid">
      {length('gapMm', 'Gap for the liner')}
      {length('wallMm', 'Shell wall')}
      {length('fromMm', 'Starts from wrist', 'First reading')}
      {length('toMm', 'Ends from wrist', 'Last reading')}
      <label>Opening (% of width)
        <input type="text" inputMode="decimal" value={draft.openingPercent} disabled={locked} onChange={event => set('openingPercent', event.target.value)} />
      </label>
      <label>Open
        <select value={draft.openOn} disabled={locked} onChange={event => set('openOn', event.target.value as CuffOpening)}>
          {Object.entries(openingNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Liner
        <select value={draft.liner} disabled={locked} onChange={event => set('liner', event.target.value as LinerKind)}>
          {Object.entries(linerChoiceNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Shell material
        <select value={draft.shellMaterialId} disabled={locked} onChange={event => set('shellMaterialId', event.target.value)}>
          {CUFF_SHELL_MATERIALS.map(item => <option key={item.materialId} value={item.materialId}>{item.name}</option>)}
        </select>
      </label>
      {length('ventMm', 'Vent size')}
      {length('ventSpacingMm', 'Vent spacing')}
      <label>Straps
        <input type="text" inputMode="numeric" value={draft.straps} disabled={locked} onChange={event => set('straps', event.target.value)} />
      </label>
      {length('strapWidthMm', 'Strap width')}
    </div>
    {problem && <p className="measure-problem" role="alert">{problem}</p>}
    {made && <CuffShellStrength reference={reference} settings={settings} safetyFactor={safetyFactor} statureM={statureOf(assembly)} shellKg={asSaved ? shellKg : null} units={units} locked={locked}
      onUseWall={wallMm => set('wallMm', wallMm)} />}
    {made?.layout.notes.map(note => <p key={note} className="measure-note">{note}</p>)}
    {made && <Reliefs reference={reference} settings={settings} />}
    <div className="measure-actions">
      <button ref={trigger} type="submit" className={changes ? 'is-primary' : undefined} disabled={locked || !changes || asking} aria-describedby={`${id}-state`}>Update cuff</button>
    </div>
    <p id={`${id}-state`} className="measure-note" role="status">
      {problem ? 'Correct the number above to update the cuff.'
        : made!.missing.length && !made!.stale.length ? `The cuff has no ${made!.missing.join(' or ')}. Update cuff adds it.`
          : changes ? 'The table or a number changed since the cuff was made.' : 'The cuff matches the table and these numbers.'}
    </p>
    {asking && made && <AskReplace
      question={`Edited by hand: ${names(made.edited)}. Replace ${made.edited.length === 1 ? 'it' : 'them'} with the new shape?`}
      onAnswer={answer => {
        setAsking(false);
        if (answer !== null) onUpdate(settings, answer);
        trigger.current?.focus();
      }} />}
  </form>;
}
