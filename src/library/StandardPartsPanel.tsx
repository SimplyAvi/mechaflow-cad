/* The standard-parts dock: find an existing part and insert it, check what the design
 * asks of it against its rating, and read the bill of materials. */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import { nearestUsThread } from '../units/nearestUs';
import { type AssemblyDocument, type AssemblyInstance, type InstanceDemand, type PartDocument, type ShearPlane } from '../precision/documents';
import type { Documents } from '../precision/useDocuments';
import { billOfMaterials, bomCsv, type BomLine } from './bom';
import { asLoaded, pinLoading, planesInJoint } from './shearPlanes';
import { unfilledNodes } from './breakdown';
import {
  categoryLabels, isElectrical, LIBRARY_ID, LIBRARY_NOTE, quantities, usd, type Category, type LibraryItem, type LoadQuantity,
} from './catalog';
import { harnessBill } from '../precision/harness';
import { removeInstance } from '../precision/mates';
import { isUnchosen, setDemand, setShearPlane, standardInstances, type Placed } from './part';
import { dragsPart, libraryItemSource, nodeChoiceSource, ownPartSource, type PlaceSource } from '../precision/placeSources';
import { ropeOf, updateCable } from '../layout/edit';
import { nodeInstanceId } from './breakdown';
import { DriverCoolingSection } from './DriverCooling';
import { setDriverCooling, type Cooling } from './driverCheck';
import { gripperOf } from '../precision/grasp';
import { GripSection } from './GripCheck';
import { gripperServo, setGripCheck, type GripCheck } from './gripForce';
import { MotorDriveSection, type MotorContext } from './MotorDrive';
import type { MotorDrive } from './driveRecord';
import { setMotorDrive } from './motorTorque';
import type { UserRecord } from './records';
import type { ProjectLibrary } from './useProjectLibrary';
import { UserLibraryView } from './UserLibraryView';
import { sharedView, type LibraryView as PinnedView } from './view';
import { aliasesOf, searchItems } from './find';
import { hasNuts, jointsOf, misfits, missingHoles, threads, type Joint } from './joints';
import { followsHole, screwOfItemId } from './standards';
import { pinDiameters, pinShearMpa } from './pinStandards';
import { pinJointsOf, type PinJoint } from './pinJoints';
import { pinSizesAsked } from './pinCheck';
import { lengthFromInput, lengthText, needFromInput, TOLERANCE_MM, type NeedQuantity, type PartFilter } from './measure';
import { drawingNote, PartDrawing, PartThumbnail } from './PartPicture';
import { amount, checkSelection, checkText, DEFAULT_SAFETY_FACTOR, limitText, verdictLabels, type Verdict } from './selection';
import './library.css';

export type PartsView = 'library' | 'check' | 'bom';
const viewLabels: Record<PartsView, string> = { library: 'Library', check: 'Check', bom: 'Materials' };

interface Props {
  documents: Documents;
  /** The open design is worn, so its materials list carries the clinician note. */
  worn: boolean;
  open: boolean;
  view: PartsView;
  onView: (view: PartsView) => void;
  /** Goes up each time the panel is asked for, so the search box takes focus again. */
  request: number;
  /** A kind of part asked for by name, such as from a check that says what to add; `request` goes up each time. */
  ask: { category: Category; request: number } | null;
  /** The instance selected in the model, if any. */
  selectedId: string | null;
  onSelect: (instanceId: string) => void;
  onClose: () => void;
  /** Take a part in hand, to be put where the user points. */
  onPlace: (source: PlaceSource) => void;
  /** A part is being dragged toward the view, or no longer is. */
  onDragPart: (source: PlaceSource | null) => void;
  /** A sketch is open, so the document cannot be changed. */
  locked: boolean;
  /** The system tree node a part is being chosen for, if any. */
  choosing: Choosing | null;
  onChoose: (itemId: string) => void;
  onBrowse: () => void;
  library: ProjectLibrary;
  /** Show the newer versions there are of what this project uses. */
  onReview: () => void;
  /** What a motor's torque is worked out from: the stated needs, the solids, and the required safety factor. */
  motor: Omit<MotorContext, 'library'>;
  /** Put a change of screw size, with its holes, hardware and drawings, in the review queue. */
  onChangeScrews: (jointIds: string[], thread: string) => void;
  /** The same for a change of pin size. */
  onChangePins: (jointIds: string[], diameterMm: number) => void;
}
export interface Choosing { nodeId: string; name: string; itemIds: string[] }

function Source({ id, library = sharedView }: { id: string; library?: PinnedView }) {
  const source = library.source(id);
  return source && <a href={source.url} target="_blank" rel="noreferrer" title={source.title}>
    {source.issuingBody}, {source.identifier}<span className="sr-only">, opens in a new tab</span>
  </a>;
}

/** A tension cable is not placed like a part: it is what one of the layout's cables is made of. */
function UseCable({ item, assembly, locked, onUse }: { item: LibraryItem; assembly: AssemblyDocument | null; locked: boolean; onUse: (cableId: string) => void }) {
  const id = useId();
  const cables = assembly?.layout?.cables ?? [];
  const [chosen, setChosen] = useState('');
  const [problem, setProblem] = useState('');
  const cable = cables.find(entry => entry.id === chosen) ?? cables[0];
  if (!cable) return <div className="parts-insert"><p className="parts-basis">Draw a cable in the Layout panel, then choose this one for it there or here.</p></div>;
  const used = cable.rope?.itemId === item.itemId && cable.rope.itemVersion === item.version;
  return <form className="parts-insert" onSubmit={event => {
    event.preventDefault();
    try {
      onUse(cable.id);
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  }}>
    <label htmlFor={`${id}-cable`}>For</label>
    <select id={`${id}-cable`} name="part-cable" value={cable.id} onChange={event => setChosen(event.target.value)}>
      {cables.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
    </select>
    <button type="submit" className="is-primary" disabled={locked}>Use this cable</button>
    <p className="parts-basis" role="status">{locked ? 'Finish or cancel the sketch first.' : used ? `${cable.name} is made of this.` : `Sets what ${cable.name} is made of, checked with its tension.`}</p>
    {problem && <p className="parts-problem" role="alert">{problem}</p>}
  </form>;
}

function ItemDetail({ item, assembly, locked, choosing, held, onInsert, onUseCable }: {
  item: LibraryItem; assembly: AssemblyDocument | null; locked: boolean; choosing: Choosing | null;
  /** The version of this item the project already builds with. */
  held: string | undefined;
  onInsert: (count: number) => void;
  onUseCable: (cableId: string) => void;
}) {
  const id = useId();
  const units = useUnits();
  // The library stays metric; a US customary project is shown the nearest inch size beside it.
  const usSize = units.system === 'us' ? nearestUsThread(item.thread) : null;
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
      <figure className="parts-figure">
        <PartDrawing item={item} />
        <figcaption className="parts-basis">{drawingNote(units)}</figcaption>
      </figure>
      <p className="parts-basis">Version {item.version}{held && held !== item.version && `. This project builds with version ${held}, and inserting keeps to it.`}</p>
      <dl className="parts-facts">
        {item.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{units.prose(value)}</dd></div>)}
        {usSize && <div><dt>Nearest US size</dt><dd>{usSize.name} ({units.text('length', usSize.diameterIn * 25.4, { unit: 'in' })})</dd></div>}
        {!item.mass && <div><dt>Mass</dt><dd>No published mass</dd></div>}
      </dl>
      <p className="parts-basis parts-aliases">Also called {aliasesOf(item).join(', ')}.</p>
      {item.mass && <p className="parts-basis">Mass from <Source id={item.mass.sourceId} />. {item.mass.note}</p>}
      <h4>Rated limits</h4>
      {item.ratings.length ? <ul className="parts-ratings">
        {item.ratings.map(rating => <li key={rating.label}>
          <p><span>{rating.label}{rating.derived && <em> estimate</em>}{rating.stall && <em> stall</em>}{rating.peak && <em> peak</em>}</span><strong>{limitText(rating, units)}</strong></p>
          <p className="parts-basis">{units.prose(rating.basis)} <Source id={rating.sourceId} /></p>
        </li>)}
      </ul> : <p className="parts-basis">No load rating is recorded for this part, so a load on it cannot be checked.</p>}
      {item.connectors && <>
        <h4>Wire connections</h4>
        <ul className="parts-ratings">
          {item.connectors.map(connector => <li key={connector.id}>
            <p><span>{connector.name}</span><strong>{connector.pins.join(', ')}</strong></p>
            <p className="parts-basis">
              {connector.connector}. {connector.pinout === 'published' ? 'Pinout from the maker’s listing.' : 'Generic pinout, check the maker’s datasheet.'} {connector.basis} <Source id={connector.sourceId} />
            </p>
          </li>)}
        </ul>
        <p className="parts-basis">Wires leave the body where the envelope’s marker shows, not where the maker’s drawing puts them. Wire it in the Wiring panel.</p>
      </>}
      <h4>Price</h4>
      {item.price
        ? <p><strong>{usd(item.price.amountUsd)}</strong> each. <span className="parts-basis">{item.price.note} Seen {item.price.retrievedOn}. <a href={item.price.url} target="_blank" rel="noreferrer">Listing<span className="sr-only">, opens in a new tab</span></a></span></p>
        : <p className="parts-basis">No price recorded. The bill of materials lists it as not priced.</p>}
      <h4>Sources</h4>
      <ul className="parts-sources">{item.sourceIds.map(sourceId => <li key={sourceId}><Source id={sourceId} /></li>)}</ul>
      <p className="parts-basis">The view shows a simplified envelope, not the maker's model. {LIBRARY_NOTE}</p>
    </div>
    {item.category === 'cable' ? <UseCable item={item} assembly={assembly} locked={locked} onUse={onUseCable} /> : <form className="parts-insert" onSubmit={submit} noValidate>
      {!choosing && <>
        <label htmlFor={`${id}-count`}>Quantity</label>
        <input id={`${id}-count`} name="part-quantity" type="number" min={1} max={100} step={1} value={count} onChange={event => { setCount(event.target.value); setProblem(''); }} />
      </>}
      <button type="submit" className="is-primary" disabled={locked}>{choosing ? 'Use this part' : 'Insert'}</button>
      <p className="parts-basis">{locked ? 'Finish or cancel the sketch first.' : choosing ? `Fills “${choosing.name}” in the part tree and places it.` : assembly ? `Adds to ${assembly.name}.` : 'Starts a new assembly.'}</p>
      {problem && <p className="parts-problem" role="alert">{problem}</p>}
    </form>}
  </section>;
}

const needQuantities: readonly NeedQuantity[] = ['torqueNm', 'speedRpm', 'axialN', 'radialN', 'shearN'];
interface FilterFields { hole: string; shaft: string; length: string; need: NeedQuantity; atLeast: string }
const noFilter: FilterFields = { hole: '', shaft: '', length: '', need: 'torqueNm', atLeast: '' };
const filterOf = (fields: FilterFields, units: Units): PartFilter => {
  const atLeast = needFromInput(fields.need, fields.atLeast, units);
  return {
    holeMm: lengthFromInput(fields.hole, units), shaftMm: lengthFromInput(fields.shaft, units), lengthMm: lengthFromInput(fields.length, units),
    need: atLeast === undefined ? undefined : { quantity: fields.need, atLeast },
  };
};
const activeFilters = (filter: PartFilter) => Object.values(filter).filter(value => value !== undefined).length;
/** The unit a need is typed in: torque and load follow the unit system, speed is always rpm. */
const needUnit = (quantity: NeedQuantity, units: Units) => quantity === 'speedRpm' ? 'rpm' : units.unit(quantity === 'torqueNm' ? 'torque' : 'force');

function Filters({ fields, onChange, active }: { fields: FilterFields; onChange: (next: FilterFields) => void; active: number }) {
  const units = useUnits();
  const set = (key: keyof FilterFields) => (event: { target: { value: string } }) => onChange({ ...fields, [key]: event.target.value });
  const lengthUnit = units.unit('length');
  const measure = (key: 'hole' | 'shaft' | 'length', short: string, full: string, hint: string) => <label title={hint}>
    <span aria-hidden="true">{short}</span>
    {/* Text, so a unit can be typed with the number: "0.25 in" in a metric project. */}
    <input type="text" inputMode="decimal" name={`part-${key}`} aria-label={units.label(full, 'length')} placeholder={lengthUnit}
      aria-invalid={fields[key].trim() !== '' && lengthFromInput(fields[key], units) === undefined || undefined} value={fields[key]} onChange={set(key)} />
  </label>;
  const unit = needUnit(fields.need, units);
  return <details className="parts-filters">
    <summary title={`Sizes match within ${lengthText(TOLERANCE_MM, units)}`}>Filter by size or need{active > 0 && <span className="parts-filter-count"> · {active} on</span>}</summary>
    <div className="parts-filter-grid">
      {measure('hole', 'Hole Ø', 'Hole diameter', 'The part’s own hole: bearings, washers and nuts')}
      {measure('shaft', 'Shaft Ø', 'Shaft diameter', 'The part’s shaft or thread: screws and motors')}
      {measure('length', 'Length', 'Length', 'A screw’s length under the head, or the thickness or body length of the others')}
      <div className="parts-need">
        <select name="part-need" aria-label="Rated for at least" title="The part’s rating must reach this, before any safety factor" value={fields.need} onChange={set('need')}>
          {needQuantities.map(quantity => <option key={quantity} value={quantity}>{quantities[quantity].label} at least</option>)}
        </select>
        <input type="text" inputMode="decimal" name="part-need-amount" aria-label={`${quantities[fields.need].label} needed (${unit})`} placeholder={unit}
          aria-invalid={fields.atLeast.trim() !== '' && needFromInput(fields.need, fields.atLeast, units) === undefined || undefined} value={fields.atLeast} onChange={set('atLeast')} />
      </div>
    </div>
  </details>;
}

function LibraryView({ assembly, request, ask, locked, choosing, heldVersion, onInsert, onUseCable, onBrowse, dragging }: {
  assembly: AssemblyDocument | null; request: number; ask: { category: Category; request: number } | null; locked: boolean; choosing: Choosing | null;
  heldVersion: (itemId: string) => string | undefined;
  onInsert: (item: LibraryItem, count: number) => void; onUseCable: (item: LibraryItem, cableId: string) => void; onBrowse: () => void;
  /** What makes an item's option draggable into the view, if it is. */
  dragging: (item: LibraryItem) => ReturnType<typeof dragsPart> | undefined;
}) {
  const id = useId();
  const units = useUnits();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'all'>(ask?.category ?? 'all');
  const [fields, setFields] = useState<FilterFields>(noFilter);
  const [layout, setLayout] = useState<'pictures' | 'list'>('pictures');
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
      setFields(noFilter);
      setChosen(null);
    }
  }
  // A kind of part asked for by name shows on its own, whatever was searched before.
  const [asked, setAsked] = useState(ask?.request);
  if (ask && asked !== ask.request) {
    setAsked(ask.request);
    setQuery('');
    setCategory(ask.category);
    setFields(noFilter);
    setChosen(null);
  }
  const filter = filterOf(fields, units);
  const filters = activeFilters(filter);
  const results = searchItems(query, category, filter).filter(entry => !choosing || choosing.itemIds.includes(entry.itemId));
  const item = results.find(entry => entry.itemId === chosen) ?? (query.trim() || filters ? results[0] : undefined);
  /** The option Tab lands on: the chosen one, or the first. */
  const tabStop = item?.itemId ?? results[0]?.itemId;
  const clearAll = () => { setQuery(''); setCategory('all'); setFields(noFilter); search.current?.focus(); };

  useEffect(() => {
    if (request) search.current?.focus();
  }, [request]);

  const choose = (next: LibraryItem) => {
    setChosen(next.itemId);
    const option = list.current?.querySelector<HTMLElement>(`[data-item="${next.itemId}"]`);
    option?.focus();
    option?.scrollIntoView?.({ block: 'nearest' });
  };
  /** How many pictures sit in one row of the grid; a plain list has one column. */
  const columns = () => {
    if (layout === 'list') return 1;
    const options = [...list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []];
    const inFirstRow = options.filter(option => option.offsetTop === options[0]?.offsetTop).length;
    // One row, or no layout to measure: Down and Up simply step on.
    return inFirstRow === options.length ? 1 : Math.max(1, inFirstRow);
  };
  const onKey = (event: KeyboardEvent) => {
    const at = results.findIndex(entry => entry.itemId === (event.target as HTMLElement).dataset.item);
    const across = layout === 'pictures' ? columns() : 1;
    const next = event.key === 'ArrowDown' ? at + across : event.key === 'ArrowUp' ? at - across
      : event.key === 'ArrowRight' && layout === 'pictures' ? at + 1 : event.key === 'ArrowLeft' && layout === 'pictures' ? at - 1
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
      <input ref={search} type="search" name="part-search" aria-label="Search parts" placeholder="bolt, M5, wheel bearing" value={query}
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
      <Filters fields={fields} onChange={setFields} active={filters} />
      <div className="parts-count-row">
        <p className="parts-count" role="status">{results.length} {results.length === 1 ? 'part' : 'parts'}</p>
        {filters > 0 && <button type="button" className="parts-clear" onClick={() => setFields(noFilter)}>Clear filters</button>}
        <div className="parts-layout" role="group" aria-label="Browse as">
          {(['pictures', 'list'] as const).map(value => <button key={value} type="button" aria-pressed={layout === value} onClick={() => setLayout(value)}>{value === 'pictures' ? 'Pictures' : 'List'}</button>)}
        </div>
      </div>
    </div>
    {results.length ? <ul ref={list} id={`${id}-list`} className={`parts-list is-${layout}`} role="listbox" aria-label="Parts" onKeyDown={onKey}>
      {results.map(entry => <li key={entry.itemId} role="option" data-item={entry.itemId} aria-selected={entry === item}
        tabIndex={entry.itemId === tabStop ? 0 : -1} title={layout === 'pictures' ? entry.name : undefined} onClick={() => choose(entry)} {...dragging(entry)}>
        <PartThumbnail item={entry} />
        <span className="parts-text">
          <span className="parts-name">{entry.name}</span>
          <span className="parts-meta">{entry.designation} · {entry.price ? usd(entry.price.amountUsd) : 'not priced'}{units.system === 'us' && nearestUsThread(entry.thread) && ` · nearest US ${nearestUsThread(entry.thread)!.name}`}</span>
        </span>
      </li>)}
    </ul> : <div id={`${id}-list`} className="parts-empty">
      <p>{query.trim() || filters ? 'No standard part matches.' : 'No standard part is here.'} The library is a starting set: fasteners M3 to M8, common ball bearings and a few motors and servos.</p>
      <p className="parts-basis">Try everyday words such as bolt, nut, washer, bearing, stepper or servo, a size such as M5 or 8mm, or loosen a filter.</p>
      <button type="button" onClick={clearAll}>Show all parts</button>
    </div>}
    {item ? <ItemDetail key={item.itemId} item={item} assembly={assembly} locked={locked} choosing={choosing} held={heldVersion(item.itemId)} onInsert={count => onInsert(item, count)} onUseCable={cableId => onUseCable(item, cableId)} />
      : results.length > 0 && <p className="parts-hint">Choose a part to see its ratings and insert it. {LIBRARY_NOTE}</p>}
  </>;
}

/** The loads it makes sense to state for each kind of part. */
const asked: Record<LibraryItem['category'], LoadQuantity[]> = {
  screw: ['axialN', 'shearN', 'temperatureC'],
  nut: ['axialN'],
  pin: ['shearN', 'temperatureC'],
  insert: ['axialN', 'temperatureC'],
  rivet: ['shearN', 'axialN'],
  spring: ['axialN'],
  coupling: ['torqueNm', 'speedRpm'],
  washer: ['axialN'],
  bearing: ['radialN', 'axialN', 'speedRpm'],
  cable: ['axialN'],
  motor: ['torqueNm', 'speedRpm', 'radialN', 'axialN', 'temperatureC'],
  // What makes an arm run is rated for a temperature; its voltage, current and power are read from the ratings, not stated as a load.
  controller: ['temperatureC'], driver: ['temperatureC'], supply: ['temperatureC'], converter: ['temperatureC'],
  estop: ['temperatureC'], relay: ['temperatureC'], 'limit-switch': ['temperatureC'], fuse: ['temperatureC'],
};
/** A field's label names the unit it is read in, in the project's unit system. */
const fieldLabel = (quantity: LoadQuantity, units: Units) => {
  const { label, unit, kind } = quantities[quantity];
  return `${label} (${kind ? units.unit(kind) : unit})`;
};

function DemandForm({ placed, locked, onSave }: { placed: Placed & { item: LibraryItem }; locked: boolean; onSave: (demand: InstanceDemand | null) => void }) {
  const { instance, item } = placed;
  const id = useId();
  const units = useUnits();
  // A part's voltage, current and power are shown beside its ratings; a design does not state them as a demand.
  const fields = [...new Set([...asked[item.category], ...item.ratings.map(rating => rating.quantity).filter((quantity): quantity is LoadQuantity => !isElectrical(quantity))])];
  const prefill = (quantity: LoadQuantity) => {
    const stored = instance.demand?.[quantity];
    if (stored === undefined) return '';
    const { kind } = quantities[quantity];
    return kind ? units.value(kind, stored) : stored.toString();
  };
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries([
    ...fields.map(quantity => [quantity, prefill(quantity)]),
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
      // "5 lbf" and "44 lbf in" work in either system; a figure left as it was stays the number it was.
      const { kind } = quantities[quantity];
      const read = kind ? units.read(kind, text, instance.demand?.[quantity]) : { ok: true as const, value: Number(text) };
      const value = read.ok ? read.value : NaN;
      if (!Number.isFinite(value) || (quantity !== 'temperatureC' && value < 0) || Math.abs(value) > 1e9) {
        return refuse(quantity, `${quantities[quantity].label} must be a number${quantity === 'temperatureC' ? '' : ' of zero or more'}${read.ok ? '' : `: ${read.reason}`}.`.replace(/\.\.$/, '.'));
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
    {fields.map(quantity => field(quantity, fieldLabel(quantity, units)))}
    {field('safetyFactor', 'Safety factor on loads')}
    {problem && <p id={`${id}-problem`} className="parts-problem" role="alert">{problem.text}</p>}
    <button type="submit" className="is-primary" disabled={locked}>Check against rating</button>
  </form>;
}

/** How a screw is cut across: the planes its joint shows, or what the designer says instead. */
function ShearPlanes({ instance, counted, locked, onChange }: { instance: AssemblyInstance; counted: number; locked: boolean; onChange: (shearPlane: ShearPlane | null) => void }) {
  const count = instance.shearPlane?.count ?? null, through = instance.shearPlane?.through ?? 'threads';
  const save = (next: ShearPlane) => onChange(next.count === null && next.through === 'threads' ? null : next);
  return <fieldset className="parts-demand" disabled={locked}>
    <legend>Shear planes</legend>
    <label><span>Planes cutting the screw</span>
      <select value={count ?? ''} onChange={event => save({ count: event.target.value ? Number(event.target.value) : null, through })}>
        <option value="">From the joint ({counted})</option>
        {[1, 2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>
    <label><span>Each plane crosses</span>
      <select value={through} onChange={event => save({ count, through: event.target.value as ShearPlane['through'] })}>
        <option value="threads">The thread</option>
        <option value="shank">The plain shank</option>
      </select>
    </label>
  </fieldset>;
}

/** How a pin is cut across: the planes its joint shows and its steel's strength, or what the designer says instead. */
function PinShear({ instance, joint, locked, onChange }: { instance: AssemblyInstance; joint: PinJoint; locked: boolean; onChange: (shearPlane: ShearPlane | null) => void }) {
  const units = useUnits();
  const stated = instance.shearPlane, count = stated?.count ?? null, strengthMpa = stated?.strengthMpa;
  const { count: counted, strengthMpa: unstated = pinShearMpa(joint.reference.grade) } = pinLoading({ ...instance, shearPlane: undefined }, joint);
  const [text, setText] = useState(strengthMpa === undefined ? '' : units.value('stress', strengthMpa));
  const [problem, setProblem] = useState(false);
  const save = (next: { count: number | null; strengthMpa: number | undefined }) =>
    onChange(next.count === null && next.strengthMpa === undefined ? null : { count: next.count, through: 'shank', ...next.strengthMpa !== undefined && { strengthMpa: next.strengthMpa } });
  const commit = () => {
    const read = text.trim() ? units.read('stress', text, strengthMpa) : null;
    const value = read?.ok && read.value > 0 && read.value <= 1e5 ? read.value : undefined;
    setProblem(read !== null && value === undefined);
    if ((read === null || value !== undefined) && value !== strengthMpa) save({ count, strengthMpa: value });
  };
  return <fieldset className="parts-demand" disabled={locked}>
    <legend>Pin shear</legend>
    <label><span>Planes cutting the pin</span>
      <select value={count ?? ''} onChange={event => save({ count: event.target.value ? Number(event.target.value) : null, strengthMpa })}>
        <option value="">From the joint ({counted})</option>
        {[1, 2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>
    <label><span>Shear strength ({units.unit('stress')})</span>
      <input value={text} inputMode="decimal" autoComplete="off" placeholder={units.value('stress', unstated)} aria-invalid={problem || undefined}
        onChange={event => { setText(event.target.value); setProblem(false); }} onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
    </label>
    {problem && <p className="parts-problem" role="alert">The shear strength must be a number above zero.</p>}
  </fieldset>;
}

/** The holes a pin goes through, with the way to change its size: one review for the holes, the pin and the drawings. */
function PinSize({ joint, alike, locked, onChange }: { joint: PinJoint; alike: PinJoint[]; locked: boolean; onChange: (jointIds: string[], diameterMm: number) => void }) {
  const units = useUnits();
  const id = useId();
  const [diameterMm, setDiameter] = useState(joint.reference.diameterMm);
  const [all, setAll] = useState(false);
  const holes = joint.holes.filter(hole => hole.aligned).map(hole => `a Ø${units.text('length', hole.diameterMm)} hole in ${hole.partName}`);
  const same = diameterMm === joint.reference.diameterMm && !pinSizesAsked(joint).length && joint.holes.every(hole => hole.beside || Math.abs(hole.diameterMm - diameterMm) < 1e-3);
  return <section className="parts-joint" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`}>Joint</h4>
    <p className="parts-basis">{holes.length ? `Through ${holes.join(', ')}.` : 'No hole of your own parts lies on this pin.'}</p>
    <div className="parts-joint-form">
      <label>
        <span>Pin size</span>
        <select value={diameterMm} disabled={locked} onChange={event => setDiameter(Number(event.target.value))}>
          {pinDiameters(joint.reference.type).map(size => <option key={size} value={size}>Ø{units.text('length', size)}</option>)}
        </select>
      </label>
      {alike.length > 1 && <label className="parts-joint-all">
        <input type="checkbox" checked={all} disabled={locked} onChange={event => setAll(event.target.checked)} />
        <span>All {alike.length} pins like this one</span>
      </label>}
      <button type="button" disabled={locked || same} onClick={() => onChange(all ? alike.map(item => item.id) : [joint.id], diameterMm)}>Review the change</button>
    </div>
    <p className="parts-basis">One review changes the holes in every part it joins, the pin and the drawing callouts. Nothing changes until you accept it.</p>
  </section>;
}

function VerdictTag({ verdict }: { verdict: Verdict }) {
  return <span className={`parts-verdict is-${verdict}`}><span aria-hidden="true" />{verdictLabels[verdict]}</span>;
}

/** The joint a screw is in, with the way to change its size: one review for the holes, the hardware and the drawings. */
function JointSize({ joint, alike, locked, onChange }: { joint: Joint; alike: Joint[]; locked: boolean; onChange: (jointIds: string[], thread: string) => void }) {
  const units = useUnits();
  const id = useId();
  const [thread, setThread] = useState(joint.thread);
  const [all, setAll] = useState(false);
  const bad = misfits(joint);
  const holes = joint.holes.map(hole => `a Ø${units.text('length', hole.diameterMm)} hole in ${hole.partName}`);
  const hardware = [...joint.washers, ...joint.nuts].map(entry => entry.instance.name);
  const same = thread === joint.thread && (!hasNuts(joint) || !bad.some(item => item.kind !== 'screw'));
  // A set screw or a tapping screw takes its size from its hole, so there is no joint to resize.
  const fixedToHole = followsHole(screwOfItemId(joint.item.itemId)?.type);
  const options = threads.includes(joint.thread) ? threads : [joint.thread, ...threads];
  return <section className="parts-joint" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`}>Joint</h4>
    <p className="parts-basis">
      {joint.holes.length ? `Through ${holes.join(', ')}.` : 'No hole of your own parts lies on this screw.'}
      {hardware.length > 0 && ` With ${hardware.join(' and ')}.`}
      {bad.length > 0 && <strong> Does not fit: see Checks.</strong>}
      {joint.missing.length > 0 && ` ${missingHoles(joint)}`}
    </p>
    {fixedToHole ? <p className="parts-basis">The size of this screw follows the hole it goes into. Change the hole in its part.</p> : <><div className="parts-joint-form">
      <label>
        <span>Screw size</span>
        <select value={thread} disabled={locked} onChange={event => setThread(event.target.value)}>
          {options.map(option => <option key={option} value={option}>{option}{units.system === 'us' && nearestUsThread(option) ? ` (nearest US ${nearestUsThread(option)!.name})` : ''}</option>)}
        </select>
      </label>
      {alike.length > 1 && <label className="parts-joint-all">
        <input type="checkbox" checked={all} disabled={locked} onChange={event => setAll(event.target.checked)} />
        <span>All {alike.length} {joint.thread} screws like this one</span>
      </label>}
      <button type="button" disabled={locked || same} onClick={() => onChange(all ? alike.map(item => item.id) : [joint.id], thread)}>Review the change</button>
    </div>
    <p className="parts-basis">One review changes the holes in every part it joins, the washer, the nut and the drawing callouts. Nothing changes until you accept it.</p></>}
  </section>;
}

function CheckView({ assembly, placed, joints, pins, library, motor, selectedId, locked, onSelect, onDemand, onShearPlane, onDrive, onCool, onGrip, onRemove, onChangeScrews, onChangePins }: {
  assembly: AssemblyDocument;
  library: PinnedView;
  motor: Omit<MotorContext, 'library'>;
  placed: Placed[]; selectedId: string | null; locked: boolean;
  /** The screws of the assembly with what they fasten, and the pins with their holes. */
  joints: Joint[];
  pins: PinJoint[];
  onSelect: (instanceId: string) => void;
  onDemand: (placed: Placed, demand: InstanceDemand | null) => void;
  onShearPlane: (placed: Placed, shearPlane: ShearPlane | null) => void;
  onDrive: (placed: Placed, drive: MotorDrive, announcement: string) => void;
  onCool: (placed: Placed, cooling: Cooling | null, announcement: string) => void;
  onGrip: (placed: Placed, grip: GripCheck, announcement: string) => void;
  onRemove: (placed: Placed) => void;
  onChangeScrews: (jointIds: string[], thread: string) => void;
  onChangePins: (jointIds: string[], diameterMm: number) => void;
}) {
  const units = useUnits();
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
  // A screw's or pin's stated shear load is judged across the planes that cut it here.
  const loaded = asLoaded(assembly, library, motor.rebuilt);
  const rated = item && loaded(chosen.instance, item);
  const result = rated && checkSelection(rated, chosen.instance.demand);
  const joint = joints.find(found => found.id === chosen.instance.id);
  const pin = pins.find(found => found.id === chosen.instance.id);
  const gripper = gripperOf(assembly);
  const isGripperServo = Boolean(gripper && gripperServo(assembly, gripper, library)?.id === chosen.instance.id);

  return <div className="parts-scroll">
    <ul className="parts-placed" aria-label="Standard parts in this assembly">
      {placed.map(entry => <li key={entry.instance.id}>
        <button type="button" aria-pressed={entry === chosen} onClick={() => { setPicked(entry.instance.id); onSelect(entry.instance.id); }}>
          <span className="parts-name">{entry.instance.name}</span>
          {entry.item ? <VerdictTag verdict={checkSelection(loaded(entry.instance, entry.item), entry.instance.demand).verdict} />
            : <span className="parts-meta">{isUnchosen(entry.part) ? 'Nothing chosen' : 'Not in this library'}</span>}
        </button>
      </li>)}
    </ul>
    <section className="parts-check" aria-label={`Selection check for ${chosen.instance.name}`}>
      <h3>{chosen.instance.name}</h3>
      {item && rated && result ? <>
        <p className="parts-basis">{item.designation}. State what the design asks of this one; leave the rest empty.</p>
        {joint && <JointSize key={`${joint.id}:${joint.thread}:${joint.holes.map(hole => hole.diameterMm).join()}`} joint={joint} locked={locked} onChange={onChangeScrews}
          alike={joints.filter(other => other.item.itemId === joint.item.itemId)} />}
        {pin && <PinSize key={`pin-size:${pin.id}:${pin.reference.diameterMm}:${pin.holes.map(hole => hole.diameterMm).join()}`} joint={pin} locked={locked} onChange={onChangePins}
          alike={pins.filter(other => other.item.itemId === pin.item.itemId)} />}
        {/* A driver's own question is its cooling and what it is wired to, so it comes first. */}
        {item.category === 'driver' && <DriverCoolingSection key={`${chosen.instance.id}:${JSON.stringify(chosen.instance.metadata)}:${JSON.stringify(assembly.nets)}`} assembly={assembly}
          placed={chosen} locked={locked} library={library} onChange={(cooling, announcement) => onCool(chosen, cooling, announcement)} />}
        <DemandForm key={`${chosen.instance.id}:${JSON.stringify(chosen.instance.demand)}`} placed={{ ...chosen, item }} locked={locked} onSave={demand => onDemand(chosen, demand)} />
        {item.category === 'screw' && <ShearPlanes instance={chosen.instance} counted={joint ? planesInJoint(assembly, joint) : 1} locked={locked}
          onChange={shearPlane => onShearPlane(chosen, shearPlane)} />}
        {pin && <PinShear key={`pin-shear:${pin.id}:${JSON.stringify(chosen.instance.shearPlane)}`} instance={chosen.instance} joint={pin} locked={locked}
          onChange={shearPlane => onShearPlane(chosen, shearPlane)} />}
        {isGripperServo && <GripSection key={`grip:${chosen.instance.id}:${JSON.stringify(chosen.instance.metadata)}`} assembly={assembly}
          placed={{ ...chosen, item }} locked={locked} context={{ ...motor, library }} onSave={(grip, announcement) => onGrip(chosen, grip, announcement)} />}
        {item.category === 'motor' && <MotorDriveSection key={`${chosen.instance.id}:${JSON.stringify(chosen.instance.metadata)}`} assembly={assembly}
          placed={{ ...chosen, item }} locked={locked} context={{ ...motor, library }} onSave={(drive, announcement) => onDrive(chosen, drive, announcement)} />}
        <div className="parts-result" role="status">
          <VerdictTag verdict={result.verdict} />
          <ul>{result.checks.map(check => <li key={check.quantity} className={`is-${check.state}`}>
            <strong>{quantities[check.quantity].label}</strong>
            <span>{checkText(check, units)}</span>
            {check.utilization !== undefined && <span className="parts-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, check.utilization * 100)}%` }} /></span>}
          </li>)}</ul>
          {!result.checks.length && <p className="parts-basis">No rating is recorded for this part and nothing is stated.</p>}
        </div>
        <p className="parts-basis">
          A comparison with published ratings, not a certification. Each load is taken on its own: combined loads, fatigue, thread engagement and joint stiffness are not checked.
          {rated.ratings.some(rating => rating.stall) && ' A stall figure cannot be held continuously.'}
        </p>
        {rated.ratings.length > 0 && <details className="parts-basis"><summary>Rating sources</summary>
          <ul>{rated.ratings.map(rating => <li key={rating.label}>{rating.label}, {amount(rating.quantity, rating.limit, units)}: {units.prose(rating.basis)} {!rating.stated && <Source id={rating.sourceId} library={library} />}</li>)}</ul>
        </details>}
      </> : <p className="parts-basis">{isUnchosen(chosen.part)
        ? 'No library part is chosen for this one, so there is no rating to check it against. Choose one from its node in the system tree.'
        : 'This part is pinned to a library item or version this library does not have, so it cannot be checked here.'}</p>}
      <button type="button" className="parts-remove" disabled={locked} onClick={() => onRemove(chosen)}>Remove from assembly</button>
    </section>
  </div>;
}

function MaterialsView({ assembly, worn, view, rebuilt, onDownload }: { assembly: AssemblyDocument; worn: boolean; view: PinnedView; rebuilt: MotorContext['rebuilt']; onDownload: (csv: string) => void }) {
  const units = useUnits();
  const bom = billOfMaterials(assembly, view, rebuilt);
  const { lines: harness, unrouted } = useMemo(() => harnessBill(assembly), [assembly]);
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
      {harness.length > 0 && <tbody>
        <tr className="parts-section"><th scope="rowgroup" colSpan={3}>Wire and connectors<span>From your wiring</span></th></tr>
        {harness.map(line => <tr key={line.description}>
          <td>{line.unit === 'mm' ? units.text('length', line.quantity) : line.quantity}</td>
          <th scope="row">
            <span className="parts-name">{line.description}</span>
            <span className="parts-meta">{line.unit === 'mm' ? 'Wire, cut length' : 'Connector, by the piece'}</span>
          </th>
          <td><span className="parts-unpriced">Not priced</span></td>
        </tr>)}
      </tbody>}
      <tfoot><tr><td>{bom.quantity}</td><th scope="row">Priced total</th><td>{usd(bom.pricedUsd)}</td></tr></tfoot>
    </table>
    {bom.unpricedLines > 0 && <p className="parts-hint">
      The total leaves out {bom.unpricedQuantity} {bom.unpricedQuantity === 1 ? 'piece' : 'pieces'} on {bom.unpricedLines} {bom.unpricedLines === 1 ? 'line' : 'lines'} with no price. Custom parts are not priced.
    </p>}
    {harness.length > 0 && <p className="parts-hint">
      Wire and connectors are listed from the wiring and are not priced. {unrouted > 0 && `Wire for ${unrouted} ${unrouted === 1 ? 'run' : 'runs'} with no route yet is not counted. `}Wire is by cut length: buy a little more.
    </p>}
    {unfilled > 0 && <p className="parts-hint">
      {unfilled} standard {unfilled === 1 ? 'part' : 'parts'} in the part tree {unfilled === 1 ? 'has' : 'have'} no library part chosen yet and {unfilled === 1 ? 'is' : 'are'} not listed.
    </p>}
    <p className="parts-basis parts-padded">List prices on the dates in the library, without shipping or tax. Pack prices are divided per piece.</p>
    <p className="parts-padded"><button type="button" onClick={() => onDownload(bomCsv(bom, harness, worn))}>Download CSV</button></p>
  </div>;
}

export function StandardPartsPanel({ documents, worn, open, view, onView, request, ask, selectedId, onSelect, onClose, locked, choosing, onChoose, onBrowse, library, onReview, motor, onChangeScrews, onChangePins, onPlace, onDragPart }: Props) {
  const document = documents.active?.file.document;
  const assembly = document?.kind === 'assembly' ? document : null;
  const customPart: PartDocument | null = document?.kind === 'part' && document.source.kind === 'custom' ? document : null;
  const placed = assembly ? standardInstances(assembly, library.view) : [];
  const [tier, setTier] = useState<'standard' | 'user'>('standard');
  // A part being chosen for the tree comes from the standard library.
  const shownTier = choosing ? 'standard' : tier;
  const [askedTier, setAskedTier] = useState(ask?.request);
  if (ask && askedTier !== ask.request) {
    setAskedTier(ask.request);
    setTier('standard');
  }
  const heldVersion = (itemId: string) => {
    const source = library.projectPart(LIBRARY_ID, itemId)?.source;
    return source?.kind === 'library' ? source.version : undefined;
  };
  const panel = useRef<HTMLElement>(null);

  const itemSource = (item: LibraryItem, count: number) => libraryItemSource(item.itemId, item.name, count, library.projectPart(LIBRARY_ID, item.itemId));
  const insert = (item: LibraryItem, count: number) => {
    if (choosing) {
      onChoose(item.itemId);
      return;
    }
    onPlace(itemSource(item, count));
  };
  const insertOwn = (record: UserRecord) => onPlace(ownPartSource(library.partFor(record)));
  /** What dragging an item would place, or null where a drag has nothing to add: a node already placed keeps its place. */
  const dragSource = (item: LibraryItem): (() => PlaceSource) | null => {
    if (locked || item.category === 'cable') return null;
    if (!choosing) return () => itemSource(item, 1);
    if (assembly?.instances.some(instance => instance.id === nodeInstanceId(choosing.nodeId))) return null;
    return () => nodeChoiceSource(choosing.nodeId, choosing.name, item.itemId, item.name, library.projectPart(LIBRARY_ID, item.itemId));
  };
  const useCable = (item: LibraryItem, cableId: string) => {
    const next = updateCable(assembly!, cableId, { rope: ropeOf(item) });
    documents.apply(next, 'Cable', `${next.layout!.cables.find(cable => cable.id === cableId)!.name}: made of ${item.name}.`);
  };
  const demand = (entry: Placed, value: InstanceDemand | null) => {
    const next = setDemand(assembly!, entry.instance.id, value);
    const item = entry.item && asLoaded(next, library.view, motor?.rebuilt)(next.instances.find(found => found.id === entry.instance.id)!, entry.item);
    documents.apply(next, 'Selection check', item ? `${entry.instance.name}: ${verdictLabels[checkSelection(item, value ?? undefined).verdict].toLowerCase()}.` : '');
  };
  const shearPlane = (entry: Placed, value: ShearPlane | null) => {
    documents.apply(setShearPlane(assembly!, entry.instance.id, value), 'Shear planes', `${entry.instance.name}: shear planes ${value ? 'set as you stated' : 'read from the joint'}.`);
  };
  const drive = (entry: Placed, value: MotorDrive, announcement: string) => {
    documents.apply(setMotorDrive(assembly!, entry.instance.id, value), 'Motor check', announcement);
  };
  const cool = (entry: Placed, cooling: Cooling | null, announcement: string) => {
    documents.apply(setDriverCooling(assembly!, entry.instance.id, cooling), 'Driver cooling', announcement);
  };
  const grip = (entry: Placed, value: GripCheck, announcement: string) => {
    documents.apply(setGripCheck(assembly!, entry.instance.id, value), 'Grip check', announcement);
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
        <LibraryView assembly={assembly} request={request} ask={ask} locked={locked} choosing={choosing} heldVersion={heldVersion} onInsert={insert} onUseCable={useCable} onBrowse={onBrowse}
          dragging={item => { const source = dragSource(item); return source ? dragsPart(source, onDragPart) : undefined; }} />
      </div>
      {shownTier === 'user' && <UserLibraryView library={library} part={customPart} assembly={assembly} locked={locked} onInsert={insertOwn}
        dragging={record => locked ? undefined : dragsPart(() => ownPartSource(library.partFor(record)), onDragPart)} />}
    </div>
    {view === 'check' && (placed.length
      ? <CheckView key={assembly!.id} assembly={assembly!} placed={placed} joints={jointsOf(assembly!, library.view, motor?.rebuilt)} pins={pinJointsOf(assembly!, library.view, motor?.rebuilt)} library={library.view} motor={motor} selectedId={selectedId} locked={locked} onSelect={onSelect} onDemand={demand} onShearPlane={shearPlane} onDrive={drive} onCool={cool} onGrip={grip} onRemove={remove} onChangeScrews={onChangeScrews} onChangePins={onChangePins} />
      : emptyView(assembly ? 'This assembly has no standard parts to check.' : 'Selection checks apply to standard parts in an assembly.'))}
    {view === 'bom' && (assembly?.instances.length
      ? <MaterialsView assembly={assembly} worn={worn} view={library.view} rebuilt={motor?.rebuilt} onDownload={download} />
      : emptyView(assembly ? 'Nothing is in this assembly yet.' : 'A bill of materials lists the parts of an assembly.'))}
  </aside>;
}
