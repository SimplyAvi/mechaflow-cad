/* The standard-parts dock: find an existing part and insert it, check what the design
 * asks of it against its rating, and read the bill of materials. */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { type AssemblyDocument, type InstanceDemand, type PartDocument } from '../precision/documents';
import type { Documents } from '../precision/useDocuments';
import { billOfMaterials, bomCsv, type BomLine } from './bom';
import { unfilledNodes } from './breakdown';
import {
  categoryLabels, LIBRARY_ID, LIBRARY_NOTE, quantities, searchItems, usd, type Category, type LibraryItem, type Quantity,
} from './catalog';
import { removeInstance } from '../precision/mates';
import { insertItem, insertLibraryPart, isUnchosen, setDemand, standardInstances, type Placed } from './part';
import type { UserRecord } from './records';
import type { ProjectLibrary } from './useProjectLibrary';
import { UserLibraryView } from './UserLibraryView';
import { sharedView, type LibraryView as PinnedView } from './view';
import { amount, checkSelection, checkText, DEFAULT_SAFETY_FACTOR, limitText, verdictLabels, type Verdict } from './selection';
import './library.css';

export type PartsView = 'library' | 'check' | 'bom';
const viewLabels: Record<PartsView, string> = { library: 'Library', check: 'Check', bom: 'Materials' };

interface Props {
  documents: Documents;
  open: boolean;
  view: PartsView;
  onView: (view: PartsView) => void;
  /** Goes up each time the panel is asked for, so the search box takes focus again. */
  request: number;
  /** The instance selected in the model, if any. */
  selectedId: string | null;
  onSelect: (instanceId: string) => void;
  onClose: () => void;
  /** A sketch is open, so the document cannot be changed. */
  locked: boolean;
  /** The system tree node a part is being chosen for, if any. */
  choosing: Choosing | null;
  onChoose: (itemId: string) => void;
  onBrowse: () => void;
  library: ProjectLibrary;
  /** Show the newer versions there are of what this project uses. */
  onReview: () => void;
}
export interface Choosing { nodeId: string; name: string; itemIds: string[] }

function Source({ id, library = sharedView }: { id: string; library?: PinnedView }) {
  const source = library.source(id);
  return source && <a href={source.url} target="_blank" rel="noreferrer" title={source.title}>
    {source.issuingBody}, {source.identifier}<span className="sr-only">, opens in a new tab</span>
  </a>;
}

function ItemDetail({ item, assembly, locked, choosing, held, onInsert }: {
  item: LibraryItem; assembly: AssemblyDocument | null; locked: boolean; choosing: Choosing | null;
  /** The version of this item the project already builds with. */
  held: string | undefined;
  onInsert: (count: number) => void;
}) {
  const id = useId();
  const [count, setCount] = useState('1');
  const [problem, setProblem] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      onInsert(Number(count));
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };
  return <section className="parts-detail" aria-labelledby={`${id}-title`}>
    <div className="parts-detail-scroll" tabIndex={0} role="group" aria-label={`Details of ${item.name}`}>
      <h3 id={`${id}-title`}>{item.name}</h3>
      <p className="parts-basis">Version {item.version}{held && held !== item.version && `. This project builds with version ${held}, and inserting keeps to it.`}</p>
      <dl className="parts-facts">
        {item.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {!item.mass && <div><dt>Mass</dt><dd>No published mass</dd></div>}
      </dl>
      {item.mass && <p className="parts-basis">Mass from <Source id={item.mass.sourceId} />. {item.mass.note}</p>}
      <h4>Rated limits</h4>
      {item.ratings.length ? <ul className="parts-ratings">
        {item.ratings.map(rating => <li key={rating.quantity}>
          <p><span>{rating.label}{rating.derived && <em> estimate</em>}{rating.stall && <em> stall</em>}</span><strong>{limitText(rating)}</strong></p>
          <p className="parts-basis">{rating.basis} <Source id={rating.sourceId} /></p>
        </li>)}
      </ul> : <p className="parts-basis">No load rating is recorded for this part, so a load on it cannot be checked.</p>}
      <h4>Price</h4>
      {item.price
        ? <p><strong>{usd(item.price.amountUsd)}</strong> each. <span className="parts-basis">{item.price.note} Seen {item.price.retrievedOn}. <a href={item.price.url} target="_blank" rel="noreferrer">Listing<span className="sr-only">, opens in a new tab</span></a></span></p>
        : <p className="parts-basis">No price recorded. The bill of materials lists it as not priced.</p>}
      <h4>Sources</h4>
      <ul className="parts-sources">{item.sourceIds.map(sourceId => <li key={sourceId}><Source id={sourceId} /></li>)}</ul>
      <p className="parts-basis">The view shows a simplified envelope, not the maker's model. {LIBRARY_NOTE}</p>
    </div>
    <form className="parts-insert" onSubmit={submit} noValidate>
      {!choosing && <>
        <label htmlFor={`${id}-count`}>Quantity</label>
        <input id={`${id}-count`} name="part-quantity" type="number" min={1} max={100} step={1} value={count} onChange={event => { setCount(event.target.value); setProblem(''); }} />
      </>}
      <button type="submit" className="is-primary" disabled={locked}>{choosing ? 'Use this part' : 'Insert'}</button>
      <p className="parts-basis">{locked ? 'Finish or cancel the sketch first.' : choosing ? `Fills “${choosing.name}” in the part tree and places it.` : assembly ? `Adds to ${assembly.name}.` : 'Starts a new assembly.'}</p>
      {problem && <p className="parts-problem" role="alert">{problem}</p>}
    </form>
  </section>;
}

function LibraryView({ assembly, request, locked, choosing, heldVersion, onInsert, onBrowse }: {
  assembly: AssemblyDocument | null; request: number; locked: boolean; choosing: Choosing | null;
  heldVersion: (itemId: string) => string | undefined;
  onInsert: (item: LibraryItem, count: number) => void; onBrowse: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [chosen, setChosen] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // An earlier search must not hide the parts that can fill a node just asked about.
  const [askedFor, setAskedFor] = useState(choosing?.nodeId);
  if (askedFor !== choosing?.nodeId) {
    setAskedFor(choosing?.nodeId);
    if (choosing) {
      setQuery('');
      setCategory('all');
      setChosen(null);
    }
  }
  const results = searchItems(query, category).filter(entry => !choosing || choosing.itemIds.includes(entry.itemId));
  const item = results.find(entry => entry.itemId === chosen) ?? (query.trim() ? results[0] : undefined);
  /** The option Tab lands on: the chosen one, or the first. */
  const tabStop = item?.itemId ?? results[0]?.itemId;

  useEffect(() => {
    if (request) search.current?.focus();
  }, [request]);

  const choose = (next: LibraryItem) => {
    setChosen(next.itemId);
    const option = list.current?.querySelector<HTMLElement>(`[data-item="${next.itemId}"]`);
    option?.focus();
    option?.scrollIntoView?.({ block: 'nearest' });
  };
  const onKey = (event: KeyboardEvent) => {
    const at = results.findIndex(entry => entry.itemId === (event.target as HTMLElement).dataset.item);
    const next = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? results.length - 1 : null;
    if (next !== null) {
      event.preventDefault();
      if (results[next]) choose(results[next]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (results[at]) setChosen(results[at].itemId);
    }
  };

  return <>
    {choosing && <div className="parts-choosing">
      <p>Choosing the part for <strong>{choosing.name}</strong></p>
      <button type="button" onClick={onBrowse}>Browse all</button>
    </div>}
    <div className="parts-find">
      <input ref={search} type="search" name="part-search" aria-label="Search parts" placeholder="M5, 608, NEMA 17" value={query}
        aria-controls={`${id}-list`} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' || !results.length) return;
          event.preventDefault();
          choose(item ?? results[0]);
        }} />
      <select name="part-category" aria-label="Part type" value={category} onChange={event => setCategory(event.target.value as Category | 'all')}>
        <option value="all">All types</option>
        {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <p className="parts-count" role="status">{results.length} {results.length === 1 ? 'part' : 'parts'}</p>
    </div>
    {results.length ? <ul ref={list} id={`${id}-list`} className="parts-list" role="listbox" aria-label="Parts" onKeyDown={onKey}>
      {results.map(entry => <li key={entry.itemId} role="option" data-item={entry.itemId} aria-selected={entry === item}
        tabIndex={entry.itemId === tabStop ? 0 : -1} onClick={() => choose(entry)}>
        <span className="parts-name">{entry.name}</span>
        <span className="parts-meta">{entry.designation} · {entry.price ? usd(entry.price.amountUsd) : 'not priced'}</span>
      </li>)}
    </ul> : <div id={`${id}-list`} className="parts-empty">
      <p>No standard part matches. The library is a starting set: fasteners M3 to M8, common ball bearings and a few motors and servos.</p>
      <button type="button" onClick={() => { setQuery(''); setCategory('all'); search.current?.focus(); }}>Show all parts</button>
    </div>}
    {item ? <ItemDetail key={item.itemId} item={item} assembly={assembly} locked={locked} choosing={choosing} held={heldVersion(item.itemId)} onInsert={count => onInsert(item, count)} />
      : results.length > 0 && <p className="parts-hint">Choose a part to see its ratings and insert it. {LIBRARY_NOTE}</p>}
  </>;
}

/** The loads it makes sense to state for each kind of part. */
const asked: Record<LibraryItem['category'], Quantity[]> = {
  screw: ['axialN', 'shearN', 'temperatureC'],
  nut: ['axialN'],
  washer: ['axialN'],
  bearing: ['radialN', 'axialN', 'speedRpm'],
  motor: ['torqueNm', 'speedRpm', 'radialN', 'axialN', 'temperatureC'],
};
const fieldLabel = (quantity: Quantity) => `${quantities[quantity].label} (${quantities[quantity].unit})`;

function DemandForm({ placed, locked, onSave }: { placed: Placed & { item: LibraryItem }; locked: boolean; onSave: (demand: InstanceDemand | null) => void }) {
  const { instance, item } = placed;
  const id = useId();
  const fields = [...new Set([...asked[item.category], ...item.ratings.map(rating => rating.quantity)])];
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries([
    ...fields.map(quantity => [quantity, instance.demand?.[quantity]?.toString() ?? '']),
    ['safetyFactor', String(instance.demand?.safetyFactor ?? DEFAULT_SAFETY_FACTOR)],
  ]));
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const refuse = (field: string, text: string) => {
      setProblem({ field, text });
      (event.target as HTMLFormElement).querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
    };
    const factor = Number(values.safetyFactor);
    if (!values.safetyFactor.trim() || !(factor >= 1 && factor <= 100)) return refuse('safetyFactor', 'Safety factor must be between 1 and 100.');
    const demand: InstanceDemand = { safetyFactor: factor };
    for (const quantity of fields) {
      const text = values[quantity].trim();
      if (!text) continue;
      const value = Number(text);
      if (!Number.isFinite(value) || (quantity !== 'temperatureC' && value < 0) || Math.abs(value) > 1e9) {
        return refuse(quantity, `${quantities[quantity].label} must be a number${quantity === 'temperatureC' ? '' : ' of zero or more'}.`);
      }
      demand[quantity] = value;
    }
    setProblem(null);
    onSave(fields.some(quantity => demand[quantity] !== undefined) ? demand : null);
  };
  const field = (name: string, label: string) => <label key={name}>
    <span>{label}</span>
    <input name={name} inputMode="decimal" autoComplete="off" value={values[name]} placeholder={name === 'safetyFactor' ? '' : 'not stated'}
      aria-invalid={problem?.field === name || undefined} aria-describedby={problem?.field === name ? `${id}-problem` : undefined}
      onChange={event => { setValues(current => ({ ...current, [name]: event.target.value })); setProblem(null); }} />
  </label>;

  return <form className="parts-demand" onSubmit={submit} noValidate aria-label={`What the design asks of ${instance.name}`}>
    {fields.map(quantity => field(quantity, fieldLabel(quantity)))}
    {field('safetyFactor', 'Safety factor on loads')}
    {problem && <p id={`${id}-problem`} className="parts-problem" role="alert">{problem.text}</p>}
    <button type="submit" className="is-primary" disabled={locked}>Check against rating</button>
  </form>;
}

function VerdictTag({ verdict }: { verdict: Verdict }) {
  return <span className={`parts-verdict is-${verdict}`}><span aria-hidden="true" />{verdictLabels[verdict]}</span>;
}

function CheckView({ placed, library, selectedId, locked, onSelect, onDemand, onRemove }: {
  library: PinnedView;
  placed: Placed[]; selectedId: string | null; locked: boolean;
  onSelect: (instanceId: string) => void;
  onDemand: (placed: Placed, demand: InstanceDemand | null) => void;
  onRemove: (placed: Placed) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  // Selecting a part in the model or the tree shows it here.
  const [followed, setFollowed] = useState(selectedId);
  if (followed !== selectedId) {
    setFollowed(selectedId);
    if (placed.some(entry => entry.instance.id === selectedId)) setPicked(selectedId);
  }
  const chosen = placed.find(entry => entry.instance.id === picked)
    ?? placed.find(entry => entry.instance.id === selectedId) ?? placed[0];
  const item = chosen.item;
  const result = item && checkSelection(item, chosen.instance.demand);

  return <div className="parts-scroll">
    <ul className="parts-placed" aria-label="Standard parts in this assembly">
      {placed.map(entry => <li key={entry.instance.id}>
        <button type="button" aria-pressed={entry === chosen} onClick={() => { setPicked(entry.instance.id); onSelect(entry.instance.id); }}>
          <span className="parts-name">{entry.instance.name}</span>
          {entry.item ? <VerdictTag verdict={checkSelection(entry.item, entry.instance.demand).verdict} />
            : <span className="parts-meta">{isUnchosen(entry.part) ? 'Nothing chosen' : 'Not in this library'}</span>}
        </button>
      </li>)}
    </ul>
    <section className="parts-check" aria-label={`Selection check for ${chosen.instance.name}`}>
      <h3>{chosen.instance.name}</h3>
      {item && result ? <>
        <p className="parts-basis">{item.designation}. State what the design asks of this one; leave the rest empty.</p>
        <DemandForm key={`${chosen.instance.id}:${JSON.stringify(chosen.instance.demand)}`} placed={{ ...chosen, item }} locked={locked} onSave={demand => onDemand(chosen, demand)} />
        <div className="parts-result" role="status">
          <VerdictTag verdict={result.verdict} />
          <ul>{result.checks.map(check => <li key={check.quantity} className={`is-${check.state}`}>
            <strong>{quantities[check.quantity].label}</strong>
            <span>{checkText(check)}</span>
            {check.utilization !== undefined && <span className="parts-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, check.utilization * 100)}%` }} /></span>}
          </li>)}</ul>
          {!result.checks.length && <p className="parts-basis">No rating is recorded for this part and nothing is stated.</p>}
        </div>
        <p className="parts-basis">
          A comparison with published ratings, not a certification. Each load is taken on its own: combined loads, fatigue, thread engagement and joint stiffness are not checked.
          {item.ratings.some(rating => rating.stall) && ' A stall figure cannot be held continuously.'}
        </p>
        {item.ratings.length > 0 && <details className="parts-basis"><summary>Rating sources</summary>
          <ul>{item.ratings.map(rating => <li key={rating.quantity}>{rating.label}, {amount(rating.quantity, rating.limit)}: {rating.basis} <Source id={rating.sourceId} library={library} /></li>)}</ul>
        </details>}
      </> : <p className="parts-basis">{isUnchosen(chosen.part)
        ? 'No library part is chosen for this one, so there is no rating to check it against. Choose one from its node in the system tree.'
        : 'This part is pinned to a library item or version this library does not have, so it cannot be checked here.'}</p>}
      <button type="button" className="parts-remove" disabled={locked} onClick={() => onRemove(chosen)}>Remove from assembly</button>
    </section>
  </div>;
}

function MaterialsView({ assembly, view, onDownload }: { assembly: AssemblyDocument; view: PinnedView; onDownload: (csv: string) => void }) {
  const bom = billOfMaterials(assembly, view);
  const unfilled = unfilledNodes(assembly).length;
  const sections = [
    { title: 'Buy', note: 'Standard parts', lines: bom.lines.filter(line => !line.made) },
    { title: 'Make', note: 'Your own parts', lines: bom.lines.filter(line => line.made) },
  ].filter(section => section.lines.length);
  const price = (line: BomLine) => line.totalUsd === null ? <span className="parts-unpriced">Not priced</span> : usd(line.totalUsd);
  return <div className="parts-scroll">
    <table className="parts-bom">
      <caption className="sr-only">Bill of materials of {assembly.name}</caption>
      <thead><tr><th scope="col">Qty</th><th scope="col">Part</th><th scope="col">Total</th></tr></thead>
      {sections.map(section => <tbody key={section.title}>
        <tr className="parts-section"><th scope="rowgroup" colSpan={3}>{section.title}<span>{section.note}</span></th></tr>
        {section.lines.map(line => <tr key={line.key}>
          <td>{line.quantity}</td>
          <th scope="row">
            <span className="parts-name">{line.name}</span>
            <span className="parts-meta">{line.made
              ? [line.designation, line.made.process ?? 'No process chosen', line.made.material ?? 'No material'].join(' · ')
              : `${line.designation}${line.price ? ` · ${usd(line.price.amountUsd)} each` : ''}${line.check ? ` · ${line.check}` : ''}`}</span>
          </th>
          <td>{price(line)}</td>
        </tr>)}
      </tbody>)}
      <tfoot><tr><td>{bom.quantity}</td><th scope="row">Priced total</th><td>{usd(bom.pricedUsd)}</td></tr></tfoot>
    </table>
    {bom.unpricedLines > 0 && <p className="parts-hint">
      The total leaves out {bom.unpricedQuantity} {bom.unpricedQuantity === 1 ? 'piece' : 'pieces'} on {bom.unpricedLines} {bom.unpricedLines === 1 ? 'line' : 'lines'} with no price. Custom parts are not priced.
    </p>}
    {unfilled > 0 && <p className="parts-hint">
      {unfilled} standard {unfilled === 1 ? 'part' : 'parts'} in the part tree {unfilled === 1 ? 'has' : 'have'} no library part chosen yet and {unfilled === 1 ? 'is' : 'are'} not listed.
    </p>}
    <p className="parts-basis parts-padded">List prices on the dates in the library, without shipping or tax. Pack prices are divided per piece.</p>
    <p className="parts-padded"><button type="button" onClick={() => onDownload(bomCsv(bom))}>Download CSV</button></p>
  </div>;
}

export function StandardPartsPanel({ documents, open, view, onView, request, selectedId, onSelect, onClose, locked, choosing, onChoose, onBrowse, library, onReview }: Props) {
  const document = documents.active?.file.document;
  const assembly = document?.kind === 'assembly' ? document : null;
  const customPart: PartDocument | null = document?.kind === 'part' && document.source.kind === 'custom' ? document : null;
  const placed = assembly ? standardInstances(assembly, library.view) : [];
  const [tier, setTier] = useState<'standard' | 'user'>('standard');
  // A part being chosen for the tree comes from the standard library.
  const shownTier = choosing ? 'standard' : tier;
  const heldVersion = (itemId: string) => {
    const source = library.projectPart(LIBRARY_ID, itemId)?.source;
    return source?.kind === 'library' ? source.version : undefined;
  };
  const panel = useRef<HTMLElement>(null);

  const insert = (item: LibraryItem, count: number) => {
    if (choosing) {
      onChoose(item.itemId);
      return;
    }
    place(count === 1 ? item.name : `${count} × ${item.name}`, target => insertItem(target, item.itemId, count, library.projectPart(LIBRARY_ID, item.itemId)));
  };
  const insertOwn = (record: UserRecord) => place(record.name, target => insertLibraryPart(target, library.partFor(record)));
  const place = (what: string, build: (target: AssemblyDocument) => AssemblyDocument) => {
    const added = (next: AssemblyDocument) => next.instances[next.instances.length - 1].id;
    if (assembly) {
      const next = build(assembly);
      documents.apply(next, 'Insert part', `Inserted ${what}.`);
      onSelect(added(next));
    } else {
      let id = '';
      documents.startAssembly(blank => {
        const next = build(blank);
        id = added(next);
        return next;
      }, 'Insert part', `Started an assembly with ${what}. Save to keep it.`);
      onSelect(id);
    }
  };

  const demand = (entry: Placed, value: InstanceDemand | null) => {
    const next = setDemand(assembly!, entry.instance.id, value);
    documents.apply(next, 'Selection check', entry.item ? `${entry.instance.name}: ${verdictLabels[checkSelection(entry.item, value ?? undefined).verdict].toLowerCase()}.` : '');
  };
  const remove = (entry: Placed) => {
    // The control goes with the part; focus stays in the panel.
    panel.current?.querySelector<HTMLElement>('.parts-views [aria-pressed="true"]')?.focus();
    documents.apply(removeInstance(assembly!, entry.instance.id), 'Remove part', `Removed ${entry.instance.name}. Undo brings it back.`);
  };
  const download = (csv: string) => {
    const link = window.document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `${assembly!.name.replace(/[^\p{L}\p{N} ._-]+/gu, '-')} materials.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
    documents.announce(`Downloaded ${link.download}`);
  };
  const emptyView = (text: string) => <div className="parts-empty">
    <p>{text}</p>
    <button type="button" onClick={() => onView('library')}>Open the library</button>
  </div>;

  return <aside ref={panel} className="parts-panel" aria-label="Standard parts" hidden={!open}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      // Closes this panel only, not the task panel or a sketch underneath.
      event.stopPropagation();
      onClose();
    }}>
    <header className="parts-header">
      <h2>Standard parts</h2>
      <button type="button" className="parts-close" aria-label="Close standard parts" onClick={onClose}>×</button>
    </header>
    <div className="parts-views" role="group" aria-label="Show">
      {(Object.keys(viewLabels) as PartsView[]).map(key => <button key={key} type="button" aria-pressed={view === key} onClick={() => onView(key)}>{viewLabels[key]}</button>)}
    </div>
    {library.updates.length > 0 && <div className="parts-updates">
      <p role="status">{library.updates.length === 1 ? '1 library update is' : `${library.updates.length} library updates are`} available.</p>
      <button type="button" onClick={onReview}>Review</button>
    </div>}
    {library.error && <p className="parts-problem parts-padded" role="alert">{library.error}</p>}
    {/* Kept mounted, so a search survives a look at the other views. */}
    <div className="parts-body" hidden={view !== 'library'}>
      {!choosing && <div className="parts-tier" role="group" aria-label="Library">
        <button type="button" aria-pressed={tier === 'standard'} onClick={() => setTier('standard')}>Standard library</button>
        <button type="button" aria-pressed={tier === 'user'} onClick={() => setTier('user')}>My library</button>
      </div>}
      <div className="parts-tier-body" hidden={shownTier !== 'standard'}>
        <p className="parts-shared">Shared by every project · read-only</p>
        <LibraryView assembly={assembly} request={request} locked={locked} choosing={choosing} heldVersion={heldVersion} onInsert={insert} onBrowse={onBrowse} />
      </div>
      {shownTier === 'user' && <UserLibraryView library={library} part={customPart} assembly={assembly} locked={locked} onInsert={insertOwn} />}
    </div>
    {view === 'check' && (placed.length
      ? <CheckView key={assembly!.id} placed={placed} library={library.view} selectedId={selectedId} locked={locked} onSelect={onSelect} onDemand={demand} onRemove={remove} />
      : emptyView(assembly ? 'This assembly has no standard parts to check.' : 'Selection checks apply to standard parts in an assembly.'))}
    {view === 'bom' && (assembly?.instances.length
      ? <MaterialsView assembly={assembly} view={library.view} onDownload={download} />
      : emptyView(assembly ? 'Nothing is in this assembly yet.' : 'A bill of materials lists the parts of an assembly.'))}
  </aside>;
}
