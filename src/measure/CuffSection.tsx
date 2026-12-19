/* The forearm cuff in the Measure panel: asking for one, and keeping the accepted one in step with
 * the table and its own numbers. */
import { useId, useMemo, useRef, useState } from 'react';
import type { CadDocument, MeasuredReference, PartDocument } from '../precision/documents';
import type { Units } from '../units/units';
import {
  CUFF_DEFAULTS, cuffLayout, cuffPlan, cuffSettingsOf, linerChoiceNames, pendingCuff, pendingCuffOutdated, placedCuff, PRESSURE_NOT_CHECKED,
  type CuffSettings, type LinerKind, type PlacedCuff,
} from './cuff';
import { AskReplace, LengthField } from './fields';

interface Props {
  reference: MeasuredReference;
  document: CadDocument;
  /** The project's documents as they are now, a cuff part's own among them. */
  documents: readonly CadDocument[];
  units: Units;
  locked: boolean;
  ready: number;
  onPropose: () => void;
  onReview: () => void;
  onUpdate: (settings: CuffSettings, replaceEdited: boolean) => void;
  onOpenPart: (part: PartDocument) => void;
}

const problemOf = (work: () => unknown): string => {
  try { work(); return ''; } catch (cause) { return cause instanceof Error ? cause.message : String(cause); }
};

export function CuffSection({ reference, document, documents, units, locked, ready, onPropose, onReview, onUpdate, onOpenPart }: Props) {
  const id = useId();
  const placed = document.kind === 'assembly' ? placedCuff(document, reference.id, documents) : [];
  const pending = pendingCuff(document);
  const outdated = useMemo(() => pending && document.kind === 'assembly' && pendingCuffOutdated(document), [pending, document]);
  // What stops a cuff being drawn to these readings at all, such as an arm measured over too short a length.
  const unfit = ready < 2 ? '' : problemOf(() => cuffLayout(reference, { ...CUFF_DEFAULTS, straps: 0, ventMm: 0 }));

  return <section className="measure-cuff" aria-labelledby={`${id}-cuff`}>
    <h3 id={`${id}-cuff`}>Forearm cuff</h3>
    <p className="measure-note">A padded, vented cuff with straps, open along the top, shaped to these numbers. It arrives as a proposal to check and change before anything is made.</p>
    <p className="measure-note">{PRESSURE_NOT_CHECKED}</p>

    {pending && <>
      <p className="measure-drawn" role="status">{outdated ? 'A cuff is waiting in Proposals, drawn before the table changed.' : 'A cuff is waiting in Proposals.'}</p>
      <div className="measure-actions">
        {outdated && <button type="button" className="is-primary" disabled={locked} onClick={onPropose}>Draw it again</button>}
        <button type="button" className={outdated ? undefined : 'is-primary'} disabled={locked} onClick={onReview}>Review cuff</button>
      </div>
    </>}

    {!pending && !placed.length && <>
      <div className="measure-actions">
        <button type="button" disabled={locked || ready < 2 || Boolean(unfit)} onClick={onPropose}>
          Propose forearm cuff{document.kind === 'part' && ready >= 2 ? ' in a new design' : ''}
        </button>
      </div>
      {ready < 2 && <p className="measure-note">Two complete readings are needed.</p>}
      {unfit && <p className="measure-note">{unfit}</p>}
    </>}

    {placed.length > 0 && document.kind === 'assembly' && <>
      <ul className="measure-ring-list" aria-label="Cuff parts">
        {placed.map(item => <li key={item.instance.id}>
          <span>{item.instance.name}{item.edited && <em> edited by hand</em>}</span>
          <button type="button" aria-label={`Open ${item.instance.name}`} disabled={locked} onClick={() => onOpenPart(item.part)}>Open</button>
        </li>)}
      </ul>
      <Numbers key={JSON.stringify(cuffSettingsOf(document, placed))} saved={cuffSettingsOf(document, placed)} reference={reference}
        assembly={document} documents={documents} units={units} locked={locked} onUpdate={onUpdate} />
    </>}
  </section>;
}

/** The plan for these numbers, or what stops one. */
function planned(...given: Parameters<typeof cuffPlan>): { made: ReturnType<typeof cuffPlan> | null; problem: string } {
  try { return { made: cuffPlan(...given), problem: '' }; } catch (cause) { return { made: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
}

type Draft = { [K in Exclude<keyof CuffSettings, 'liner' | 'openingPercent' | 'straps'>]: number | null } & { openingPercent: string; straps: string; liner: LinerKind };

/** The accepted cuff's numbers, and remaking it from them. */
function Numbers({ saved, reference, assembly, documents, units, locked, onUpdate }: {
  saved: CuffSettings; reference: MeasuredReference; assembly: Extract<CadDocument, { kind: 'assembly' }>; documents: readonly CadDocument[];
  units: Units; locked: boolean; onUpdate: Props['onUpdate'];
}) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>({ ...saved, openingPercent: String(saved.openingPercent), straps: String(saved.straps) });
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
  const { made, problem } = planned(assembly, reference, documents, settings);
  const changes = made ? made.missing.length + made.stale.length + made.orphaned.length : 0;
  const names = (items: PlacedCuff[]) => items.map(item => item.instance.name).join(', ');

  const length = (key: 'gapMm' | 'wallMm' | 'fromMm' | 'toMm' | 'ventMm' | 'ventSpacingMm' | 'strapWidthMm', label: string, placeholder?: string) =>
    <label>{label} ({unit})
      <LengthField label={label} value={draft[key]} units={units} disabled={locked} placeholder={placeholder} onType={value => set(key, value)} />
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
      <label>Liner
        <select value={draft.liner} disabled={locked} onChange={event => set('liner', event.target.value as LinerKind)}>
          {Object.entries(linerChoiceNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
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
    {made?.layout.notes.map(note => <p key={note} className="measure-note">{note}</p>)}
    <div className="measure-actions">
      <button ref={trigger} type="submit" className={changes ? 'is-primary' : undefined} disabled={locked || !changes || asking} aria-describedby={`${id}-state`}>Update cuff</button>
    </div>
    <p id={`${id}-state`} className="measure-note" role="status">
      {problem ? 'Correct the number above to update the cuff.' : changes ? 'The table or a number changed since the cuff was made.' : 'The cuff matches the table and these numbers.'}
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
