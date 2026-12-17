/* The shops the user knows: add and edit them, bring them in from a file or take them out,
 * and narrow them by straight-line distance from where the user is. */

import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { materialOptions } from '../precision/massProperties';
import type { ProjectDirectory } from '../precision/projectDirectory';
import { processes, processIds } from '../precision/processRules';
import type { ProcessId } from '../precision/documents';
import { useUnits } from '../units/UnitsContext';
import { ChoiceSwitch } from './ChoiceSwitch';
import { distanceKm, freshness, localDay } from './estimate';
import { LocationControl } from './LocationControl';
import { ShopContact } from './ShopContact';
import { SourceNote } from './SourceNote';
import { MAX_IMPORT_BYTES, mergeShops, readShopFile, shopPack, shopsCsv } from './exchange';
import { sellsOverCounter, shopKindNames, shopKinds, type Shop, type ShopKind } from './schema';
import { draftOf, newDraft, newMachine, shopFrom, type MachineDraft, type Pair, type PickupAnswer, type ShopDraft } from './shopDraft';
import { useShops, type Shops } from './useShops';
import './shops.css';

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const count = (value: number, noun = 'shop') => `${value} ${noun}${value === 1 ? '' : 's'}`;

function download(name: string, content: string, type: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

export function ShopDirectoryDialog({ shared, onClose, today = localDay() }: {
  /** The workspace folder, or null where nothing can be kept. */
  shared: (() => ProjectDirectory) | null;
  onClose: () => void;
  today?: string;
}) {
  const shops = useShops(shared);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  /** Unsaved edits in the form, and how to save them. */
  const editing = useRef<Edits>(untouched);
  const onEdits = useCallback((edits: Edits) => { editing.current = edits; }, []);
  /** What waits until the user says what to do with their edits. */
  const [waiting, setWaiting] = useState<{ run: () => void } | null>(null);
  const unlessEditing = (run: () => void) => { if (editing.current.dirty) setWaiting({ run }); else run(); };
  const close = () => dialog.current?.close();

  return <dialog ref={dialog} className="precision-dialog shops-dialog" aria-labelledby="shops-title" onClose={onClose}
    onCancel={event => { if (editing.current.dirty) { event.preventDefault(); setWaiting({ run: close }); } }}>
    <header className="shops-head">
      <div>
        <h2 id="shops-title">Shop directory</h2>
        <p>Fabrication shops and services you know, shared by every project on this computer. Prices and lead times are estimates with a date, not quotes.</p>
      </div>
      <button type="button" className="panel-close" aria-label="Close shop directory" onClick={() => unlessEditing(close)}>×</button>
    </header>
    {shops.status === 'loading' ? <p className="shops-state" role="status">Reading your shops…</p>
      : shops.status === 'unavailable' ? <p className="shops-state" role="alert">{shops.problem || 'Shops cannot be kept here.'}</p>
        : <Directory shops={shops} today={today} onEdits={onEdits} unlessEditing={unlessEditing} />}
    {waiting && <div className="shops-guard" role="alertdialog" aria-label="Unsaved changes">
      <p>This shop has changes that are not saved.</p>
      <button type="button" className="primary" autoFocus onClick={async () => {
        const saved = await editing.current.save();
        setWaiting(null);
        if (saved) waiting.run();
      }}>Save</button>
      <button type="button" onClick={() => { editing.current = untouched; setWaiting(null); waiting.run(); }}>Discard</button>
      <button type="button" onClick={() => setWaiting(null)}>Keep editing</button>
    </div>}
  </dialog>;
}

interface Import { file: string; incoming: Shop[]; replaced: Shop[] }
/** What the form holds unsaved, told to the dialog so that leaving can ask first. */
interface Edits { dirty: boolean; save: () => Promise<boolean> }
const untouched: Edits = { dirty: false, save: async () => true };

function Directory({ shops, today, onEdits, unlessEditing }: { shops: Shops; today: string; onEdits: (edits: Edits) => void; unlessEditing: (run: () => void) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  /** A shop being added, not yet in the list. */
  const [added, setAdded] = useState<ShopDraft | null>(null);
  const [within, setWithin] = useState('');
  const [kind, setKind] = useState<ShopKind | 'all'>('all');
  const units = useUnits();
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState<Import | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const ids = useId();

  const { location } = shops;
  const away = (shop: Shop) => location && shop.location ? distanceKm(location, shop.location) : null;
  const typed = location && within.trim() ? units.parse('distance', within) : null;
  const radius = typed?.ok && typed.value > 0 ? typed.value : null;
  const listed = [...shops.shops]
    .filter(shop => kind === 'all' || shop.kind === kind)
    .filter(shop => radius === null || (away(shop) ?? Infinity) <= radius)
    .sort((a, b) => (away(a) ?? Infinity) - (away(b) ?? Infinity) || a.name.localeCompare(b.name));
  const unplaced = radius === null ? 0 : shops.shops.filter(shop => !shop.location && (kind === 'all' || shop.kind === kind)).length;
  const current = added ? undefined : shops.shops.find(shop => shop.id === selected) ?? listed[0];

  const say = (text: string) => { setProblem(''); setStatus(text); };
  const refuse = (text: string) => { setStatus(''); setProblem(text); };
  const choose = (id: string) => unlessEditing(() => { setAdded(null); setSelected(id); say(''); });
  const add = () => unlessEditing(() => { setAdded(newDraft(today)); say(''); });

  const merge = async ({ file: name, incoming }: Import, keepMine: boolean) => {
    try {
      let result: ReturnType<typeof mergeShops> | null = null;
      await shops.change(directory => {
        const held = new Set(directory.shops.map(shop => shop.id));
        result = mergeShops(directory.shops, keepMine ? incoming.filter(shop => !held.has(shop.id)) : incoming);
        return { ...directory, shops: result.shops };
      });
      const { added: more, replaced } = result!;
      setPending(null);
      setAdded(null);
      if (incoming.length) setSelected(incoming[0].id);
      say(`Added ${count(more.length)}${replaced.length ? ` and replaced ${replaced.length}` : ''} from ${name}.`);
    } catch (cause) {
      setPending(null);
      refuse(message(cause));
    }
  };
  const read = async (event: ChangeEvent<HTMLInputElement>) => {
    const [chosen] = event.target.files ?? [];
    // Choosing the same file again must read it again.
    event.target.value = '';
    if (!chosen) return;
    try {
      if (chosen.size > MAX_IMPORT_BYTES) throw Error('This file is too large for a shop list.');
      const incoming = readShopFile(await chosen.text());
      const next = { file: chosen.name, incoming, replaced: mergeShops(shops.shops, incoming).replaced };
      if (next.replaced.length) { setPending(next); say(''); }
      else await merge(next, false);
    } catch (cause) {
      refuse(`${chosen.name} was not imported. ${message(cause)}`);
    }
  };

  return <>
    <div className="shops-bar">
      <button type="button" ref={addButton} className="primary" onClick={add}>Add shop</button>
      <button type="button" onClick={() => unlessEditing(() => file.current?.click())}>Import…</button>
      <input ref={file} type="file" name="shop-file" aria-label="Shop pack or CSV to import" accept=".json,.csv,application/json,text/csv" hidden onChange={event => void read(event)} />
      <button type="button" disabled={!shops.shops.length} onClick={() => { download('shop-pack.json', shopPack(shops.shops), 'application/json'); say(`Exported ${count(shops.shops.length)}. Your location is not in the file.`); }}>Export JSON</button>
      <button type="button" onClick={() => { download('shops.csv', shopsCsv(shops.shops), 'text/csv'); say(shops.shops.length ? `Exported ${count(shops.shops.length)}. Your location is not in the file.` : 'Downloaded a CSV with the column names.'); }}>
        {shops.shops.length ? 'Export CSV' : 'CSV template'}
      </button>
    </div>
    <div className="shops-notes">
      <p role="status">{status}</p>
      {problem && <p className="shops-problem" role="alert">{problem}</p>}
    </div>
    {pending && <div className="shops-guard" role="alertdialog" aria-label="Replace shops">
      <p>{pending.file} holds {count(pending.replaced.length)} you already have: {pending.replaced.map(shop => shop.name).join(', ')}.</p>
      <button type="button" className="primary" autoFocus onClick={() => void merge(pending, false)}>Replace with the file’s</button>
      <button type="button" onClick={() => void merge(pending, true)}>Keep mine, add the rest</button>
      <button type="button" onClick={() => setPending(null)}>Cancel</button>
    </div>}
    <LocationControl shops={shops} label="Distance">
      <label htmlFor={`${ids}-within`}>Within</label>
      <input id={`${ids}-within`} name="within-distance" className="shops-km" inputMode="decimal" value={within} disabled={!shops.location} autoComplete="off"
        placeholder="any" onChange={event => setWithin(event.target.value)} />
      <span aria-hidden="true">{units.unit('distance')}</span>
      {shops.shops.some(shop => sellsOverCounter(shop.kind)) && shops.shops.some(shop => shop.kind === 'fabrication')
        && <ChoiceSwitch label="Show" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, ...shopKinds.filter(item => item === 'fabrication' || item === 'hardware' || shops.shops.some(shop => shop.kind === item)).map(item => ({ value: item, label: `${shopKindNames[item]}s` }))]} />}
    </LocationControl>
    <div className={shops.shops.length ? 'shops-body' : 'shops-body is-empty'}>
      {shops.shops.length > 0 && <div className="shops-list">
        <p className="shops-count" role="status">
          {radius === null ? count(listed.length) : `${listed.length} of ${count(shops.shops.length)} within ${units.distance(radius)}`}
          {unplaced > 0 && `. ${unplaced} without a location ${unplaced === 1 ? 'is' : 'are'} hidden`}
        </p>
        <ul aria-label="Shops">
          {listed.map(shop => {
            const age = freshness(shop, today), km = away(shop);
            return <li key={shop.id}>
              <button type="button" aria-current={shop.id === current?.id} onClick={() => choose(shop.id)}>
                <span className="shops-name">{shop.name}</span>
                <span className="shops-meta">
                  <span className="shops-kind">{shopKindNames[shop.kind]}</span>
                  {[shop.place, km === null ? location && 'distance unknown' : units.distance(km)].filter(Boolean).join(' · ') || 'No place recorded'}
                </span>
                {shop.source && !shop.source.confirmedOn && <span className="shops-age">Unverified, from OpenStreetMap</span>}
                {age.state !== 'current' && <span className="shops-age">{age.state === 'expired' ? 'Expired' : 'Old figures'}</span>}
              </button>
            </li>;
          })}
        </ul>
      </div>}
      {added ? <ShopForm key={added.id} draft={added} shop={null} shops={shops} today={today} onEdits={onEdits} headingId={`${ids}-form`}
        onSaved={shop => { setAdded(null); setSelected(shop.id); say(`Added ${shop.name}.`); }}
        onRemoved={() => { setAdded(null); addButton.current?.focus(); say(''); }} />
        : current ? <ShopForm key={`${current.id}:${JSON.stringify(current)}`} draft={draftOf(current)} shop={current} shops={shops} today={today} onEdits={onEdits} headingId={`${ids}-form`}
          onSaved={shop => say(`Saved ${shop.name}.`)}
          onRemoved={() => { setSelected(null); addButton.current?.focus(); say(`Deleted ${current.name}.`); }} />
          : <div className="shops-empty">
            {shops.shops.length ? <p>No shop is that close. Widen the distance to see more.</p> : <>
              <h3>No shops yet</h3>
              <p>Add one you know, or import a shop pack (JSON) or a spreadsheet (CSV). “CSV template” downloads the columns to fill in.</p>
            </>}
          </div>}
    </div>
  </>;
}

function ShopForm({ draft: initial, shop, shops, today, onEdits, headingId, onSaved, onRemoved }: {
  draft: ShopDraft;
  /** The record being edited, or null for one being added. */
  shop: Shop | null;
  shops: Shops;
  today: string;
  onEdits: (edits: Edits) => void;
  headingId: string;
  onSaved: (shop: Shop) => void;
  onRemoved: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState(false);
  const dirty = !shop || JSON.stringify(draft) !== JSON.stringify(initial);
  const age = shop && freshness(shop, today);

  const save = async () => {
    try {
      const next = shopFrom(draft);
      await shops.change(directory => ({
        ...directory, shops: directory.shops.some(item => item.id === next.id)
          ? directory.shops.map(item => item.id === next.id ? next : item) : [...directory.shops, next],
      }));
      onEdits(untouched);
      setProblem('');
      onSaved(next);
      return true;
    } catch (cause) {
      setProblem(message(cause));
      return false;
    }
  };
  useEffect(() => {
    // A new shop with nothing typed is nothing to lose.
    onEdits({ dirty: dirty && (shop !== null || JSON.stringify(draft) !== JSON.stringify(initial)), save });
    return () => onEdits(untouched);
  });

  const remove = async () => {
    try {
      await shops.change(directory => ({ ...directory, shops: directory.shops.filter(item => item.id !== draft.id) }));
      onRemoved();
    } catch (cause) {
      setProblem(message(cause));
    }
  };

  const set = <K extends keyof ShopDraft>(key: K, value: ShopDraft[K]) => { setDraft(current => ({ ...current, [key]: value })); setProblem(''); };
  const field = (key: 'name' | 'place' | 'position' | 'url' | 'email' | 'phone' | 'services' | 'supplies' | 'asOf' | 'validUntil' | 'pickupHours', label: string, props: Record<string, unknown> = {}) =>
    <label className={key === 'name' || key === 'services' || key === 'supplies' ? 'shops-long' : undefined}>{label}
      <input name={`shop-${key}`} value={draft[key]} autoComplete="off" {...props} onChange={event => set(key, event.target.value)} />
    </label>;
  const pairOf = (key: 'lead' | 'quantity' | 'flat' | 'perKm' | 'transit', label: string) =>
    <PairField label={label} name={`shop-${key}`} value={draft[key]} onChange={value => set(key, value)} />;
  const setMachine = (index: number, machine: MachineDraft) => set('machines', draft.machines.map((item, i) => i === index ? machine : item));

  return <form className="shops-form" aria-labelledby={headingId} noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
    <div className="shops-fields">
      <h3 id={headingId}>{shop ? shop.name : 'New shop'}</h3>
      {age && shop && <p className={age.state === 'current' ? 'shops-hint' : 'shops-problem'}>
        {shopKindNames[shop.kind]}. {age.label}. {shop.source ? (shop.provenance === 'imported' ? 'Found by a lookup.' : 'Found by a lookup, then edited by you.') : shop.provenance === 'imported' ? 'Imported from a file.' : 'Entered by you.'}
      </p>}
      {shop && <ShopContact shop={shop} />}
      {draft.source && shop && <>
        <SourceNote shop={{ name: shop.name, kind: shop.kind, source: draft.source }} />
        <label className="shops-confirm">
          <input type="checkbox" name="shop-confirmed" checked={draft.source.confirmedOn !== null}
            onChange={event => setDraft(current => ({ ...current, source: current.source && { ...current.source, confirmedOn: event.target.checked ? today : null } }))} />
          I confirmed these details myself, for example by calling
        </label>
      </>}
      <Group title="Shop">
        {field('name', 'Name', { maxLength: 200 })}
        <label>Kind
          <select name="shop-kind" value={draft.kind} onChange={event => set('kind', event.target.value as ShopKind)}>
            {shopKinds.map(item => <option key={item} value={item}>{shopKindNames[item]}</option>)}
          </select>
        </label>
        {field('place', 'City or region')}
        {field('position', 'Location (latitude, longitude)', { spellCheck: false, placeholder: 'not set' })}
        {field('url', 'Website', { type: 'url', placeholder: 'https://' })}
        {field('email', 'Email', { type: 'email' })}
        {field('phone', 'Phone', { type: 'tel' })}
        {field('services', 'Services, separated by commas', { placeholder: 'Anodizing, heat treatment' })}
        {field('supplies', 'What it supplies, separated by commas', { placeholder: 'Fasteners, bearings, small motors' })}
      </Group>
      <Group title="Orders">
        {field('asOf', 'Facts true on', { type: 'date' })}
        {field('validUntil', 'Valid until (optional)', { type: 'date' })}
        {pairOf('lead', 'Lead time, days')}
        {pairOf('quantity', 'Pieces per order')}
      </Group>
      <Group title="Pickup">
        <label>Can you pick up an order?
          <select name="shop-pickup" value={draft.pickup} onChange={event => set('pickup', event.target.value as PickupAnswer)}>
            <option value="">Not stated</option>
            <option value="yes">Yes, pickup is offered</option>
            <option value="no">No pickup</option>
          </select>
        </label>
        {field('pickupHours', 'Pickup hours or note', { placeholder: 'Weekdays 9 to 17', disabled: draft.pickup === '' })}
      </Group>
      <Group title="Delivery">
        {pairOf('flat', 'Flat charge, US$')}
        {pairOf('perKm', 'Per straight-line km, US$')}
        {pairOf('transit', 'Days in transit')}
      </Group>
      <section className="shops-machines" aria-label="Machines">
        <h4>Machines</h4>
        {!draft.machines.length && <p className="shops-hint">Add each machine or process the shop offers. Without one it cannot be matched to a part.</p>}
        {draft.machines.map((machine, index) => <Machine key={machine.id} machine={machine} number={index + 1}
          onChange={next => setMachine(index, next)} onRemove={() => set('machines', draft.machines.filter((_, i) => i !== index))} />)}
        <button type="button" className="shops-add" onClick={() => set('machines', [...draft.machines, newMachine()])}>Add machine</button>
      </section>
      <label className="shops-wide">Notes
        <textarea name="shop-notes" rows={2} maxLength={2000} value={draft.notes} onChange={event => set('notes', event.target.value)} />
      </label>
    </div>
    <div className="shops-actions">
      {problem && <p className="shops-problem" role="alert">{problem}</p>}
      <button type="submit" className="primary" disabled={!dirty}>Save shop</button>
      {!shop ? <button type="button" onClick={onRemoved}>Cancel</button>
        : confirming
          ? <><button type="button" onClick={() => void remove()}>Delete {shop.name}</button><button type="button" autoFocus onClick={() => setConfirming(false)}>Keep it</button></>
          : <button type="button" className="shops-delete" onClick={() => setConfirming(true)}>Delete shop</button>}
    </div>
  </form>;
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => <fieldset className="shops-group">
  <legend>{title}</legend>
  <div>{children}</div>
</fieldset>;

function PairField({ label, name, value, onChange }: { label: string; name: string; value: Pair; onChange: (value: Pair) => void }) {
  return <div className="shops-pair" role="group" aria-label={label}>
    <span aria-hidden="true">{label}</span>
    {(['from', 'to'] as const).map((end, index) => <input key={end} name={`${name}-${end}`} aria-label={`${label}, ${end}`} placeholder={end} inputMode="decimal" autoComplete="off"
      value={value[index]} onChange={event => onChange(index ? [value[0], event.target.value] : [event.target.value, value[1]])} />)}
  </div>;
}

function Machine({ machine, number, onChange, onRemove }: { machine: MachineDraft; number: number; onChange: (machine: MachineDraft) => void; onRemove: () => void }) {
  const title = `Machine ${number}`;
  const set = <K extends keyof MachineDraft>(key: K, value: MachineDraft[K]) => onChange({ ...machine, [key]: value });
  const one = (key: 'minWall' | 'minHole' | 'tolerance', label: string) => <label>{label}
    <input name={`machine-${key}`} inputMode="decimal" autoComplete="off" placeholder="not stated" value={machine[key]} onChange={event => set(key, event.target.value)} />
  </label>;
  const two = (key: 'setup' | 'hour' | 'piece', label: string) =>
    <PairField label={label} name={`machine-${key}`} value={machine[key]} onChange={value => set(key, value)} />;

  return <fieldset className="shops-group shops-machine">
    <legend>{title}</legend>
    <div>
      <label>Name
        <input name="machine-name" autoComplete="off" value={machine.name} onChange={event => set('name', event.target.value)} />
      </label>
      <label>Process
        <select name="machine-process" value={machine.process} onChange={event => set('process', event.target.value as ProcessId)}>
          {processIds.map(id => <option key={id} value={id}>{processes[id].name}</option>)}
        </select>
      </label>
      <div className="shops-materials" role="group" aria-label={`${title} materials`}>
        <span aria-hidden="true">Materials it takes</span>
        {materialOptions.map(material => <label key={material.materialId}>
          <input type="checkbox" name="machine-material" checked={machine.materialIds.includes(material.materialId)}
            onChange={event => set('materialIds', event.target.checked ? [...machine.materialIds, material.materialId] : machine.materialIds.filter(id => id !== material.materialId))} />
          {material.name}
        </label>)}
      </div>
      <div className="shops-size" role="group" aria-label={`${title} largest part`}>
        <span aria-hidden="true">Largest part, mm</span>
        {(['X', 'Y', 'Z'] as const).map((axis, index) => <input key={axis} name={`machine-size-${axis}`} aria-label={`Largest part ${axis}, mm`} placeholder={axis} inputMode="decimal" autoComplete="off"
          value={machine.size[index]} onChange={event => set('size', machine.size.map((old, i) => i === index ? event.target.value : old) as MachineDraft['size'])} />)}
      </div>
      {one('minWall', 'Minimum wall, mm')}
      {one('minHole', 'Smallest hole, mm')}
      {one('tolerance', 'Tolerance held, ± mm')}
      {two('setup', 'Setup per order, US$')}
      {two('hour', 'Per machine hour, US$')}
      {two('piece', 'Typical per piece, US$')}
      <button type="button" className="shops-remove" aria-label={`Remove ${title.toLowerCase()}`} onClick={onRemove}>Remove</button>
    </div>
  </fieldset>;
}
