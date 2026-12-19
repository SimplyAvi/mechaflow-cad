/* Where to have a design's parts made and what to buy instead: shops ranked for each custom
 * part and for the whole design, one-shop batching, make against buy, and quote packets.
 * Every price and lead time shown is an estimate from figures the user holds, with its date. */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { kernelPart, type KernelEvaluation, type KernelPart, type MeshTolerance } from '../kernel/types';
import { usd } from '../library/catalog';
import type { Rebuilt } from '../precision/partSolid';
import type { LibraryView } from '../library/view';
import { isPrintSetup, type CadDocument, type PartDocument } from '../precision/documents';
import { needsKernel } from '../precision/partSolid';
import type { ProjectDirectory } from '../precision/projectDirectory';
import { fabricationLabel } from '../fabrication/label';
import { processes } from '../precision/processRules';
import { exportMesh, printFile } from '../print/printFile';
import { stlBytes } from '../print/formats';
import { saveFile } from '../print/saveFile';
import { useUnits } from '../units/UnitsContext';
import { fromStored, toStored, type Units } from '../units/units';
import { ChoiceSwitch } from '../shops/ChoiceSwitch';
import { distanceKm, freshness } from '../shops/estimate';
import { LocationControl } from '../shops/LocationControl';
import { matchProblem, type ShopFit } from '../shops/match';
import { pickupState, sellsOverCounter, shopKindNames, shopKinds, type Handover, type Range, type Shop, type ShopKind } from '../shops/schema';
import { ShopContact } from '../shops/ShopContact';
import { SourceNote } from '../shops/SourceNote';
import { ShopDirectoryDialog } from '../shops/ShopDirectoryDialog';
import { ShopMap } from '../shops/ShopMap';
import { useShops } from '../shops/useShops';
import { buildPacket, packetName, packetZip, type PacketInput } from './packet';
import { designNeeds, sourcingDocuments, type DesignNeeds, type SourcedPart } from './parts';
import { currentPlan, orderOf, rankNames, rankShops, shopsForDesign, suggestBatch, type Batch, type Order, type PartMatches, type RankBy } from './rank';
import { useMatches, type MatchRow, type PartState } from './useMatches';
import { useSourcingPlan, type SourcingChoices } from './useSourcingPlan';
import { WhereToBuy } from './WhereToBuy';
import { WORN_HEADER, wornGate, wornIn, wornStep } from '../measure/worn';
import { WornCheck } from '../measure/WornCheck';
import './sourcing.css';

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;
const price = ([low, high]: Range) => low === high ? usd(low) : `${usd(low)} to ${usd(high)}`;
const days = ([soonest, latest]: Range) => soonest === latest ? count(latest, 'day') : `${soonest} to ${latest} days`;
const fitNames = { match: 'Can make', unknown: 'Ask first', excluded: 'Cannot make' };

/** What a shop says about collecting an order, in its own words where it gave them. */
const pickupText = (shop: Shop): string => {
  const state = pickupState(shop);
  return state === 'not-stated' ? 'not stated' : state === 'not-offered' ? 'not offered' : `yes${shop.pickup!.hours ? `, ${shop.pickup!.hours}` : ''}`;
};
/** The delivery charge and days a shop recorded, with the charge by distance in the project's unit. */
function deliveryText(shop: Shop, units: Units): string {
  const { flatUsd = null, perKmUsd = null, transitDays = null } = shop.delivery ?? {};
  const perUnit = units.system === 'us' ? 1.609344 : 1;
  const charge = [flatUsd && price(flatUsd), perKmUsd && `${price(perKmUsd.map(value => value * perUnit) as Range)} per ${units.unit('distance')}`].filter(Boolean).join(' plus ');
  return [charge, transitDays && `${days(transitDays)} in transit`].filter(Boolean).join(', ') || 'not stated';
}
const handoverNames: Record<Handover, string> = { pickup: 'Pick up', deliver: 'Deliver' };

interface Row extends SourcedPart, MatchRow {
  /** How many pieces the design places, which is what is ordered unless the user says. */
  designQuantity: number;
}

export interface SourcingViewProps {
  documents: CadDocument[];
  /** The document on screen, which is the one first asked about. */
  activeId: string | null;
  openProject: () => Promise<ProjectDirectory>;
  shared: (() => ProjectDirectory) | null;
  library: LibraryView;
  /** The built solids of the open design, which size its shafts' keys and rings. */
  rebuilt?: Rebuilt;
  evaluate: (part: KernelPart) => Promise<KernelEvaluation>;
  /** The solid with its drawing views and STEP file. */
  packetSolid: (part: KernelPart) => Promise<KernelEvaluation>;
  meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>;
  onOpenPart: (part: PartDocument) => void;
  /** Keep the design with the clinician tick a quote packet of a worn part waits for. */
  onWornCheck: (design: CadDocument) => void;
  onClose: () => void;
  today: string;
}

export function SourcingView({ documents, activeId, openProject, shared, library, rebuilt, evaluate, packetSolid, meshSolid, onOpenPart, onWornCheck, onClose, today }: SourcingViewProps) {
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);
  const choices = useSourcingPlan(openProject);
  const [revision, setRevision] = useState(0);
  const shops = useShops(shared, revision);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const directoryButton = useRef<HTMLButtonElement>(null);
  const [rank, setRank] = useState<RankBy>('lead');
  const [handover, setHandover] = useState<Handover>('deliver');
  const [kind, setKind] = useState<ShopKind | 'all'>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const units = useUnits();
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = useId();

  const designs = sourcingDocuments(documents);
  const [designId, setDesignId] = useState(activeId);
  const design = designs.find(item => item.id === designId) ?? designs[0];
  const needs: DesignNeeds = design ? designNeeds(design, documents, library, rebuilt) : { custom: [], notModeled: [], standard: [], harness: [], unroutedRuns: 0, unchosen: [] };

  const needed = choices.plan.neededWithinDays ?? null;
  const rows: Row[] = needs.custom.map(item => {
    const record = choices.record(item.part.definitionId);
    // Two revisions placed side by side share one record, so its count fits neither.
    const revised = needs.custom.filter(other => other.part.definitionId === item.part.definitionId).length > 1;
    const designQuantity = Math.max(1, item.placed);
    const limits = [record.maxLeadTimeDays, needed].filter(value => value !== null);
    return {
      ...item, designQuantity,
      requirement: { ...record, quantity: (revised ? null : record.quantity) ?? designQuantity, maxLeadTimeDays: limits.length ? Math.min(...limits) : null },
    };
  });
  const isWorn = wornIn(documents);
  const worn = design ? wornGate(design, rows.map(row => row.part).filter(isWorn), onWornCheck) : null;
  const wornReason = useId();
  /** The line saying why a packet of these parts is not made yet. */
  const blockedBy = (chosen: Row[]) => worn && !worn.checked && chosen.some(row => isWorn(row.part)) ? wornReason : undefined;
  const ready = shops.status === 'ready' && choices.status !== 'loading';
  const states = useMatches(ready ? rows : [], shops.shops, shops.location, today, evaluate, handover);
  const matched: PartMatches[] = rows.flatMap(row => {
    const state = states.get(row.key);
    return state?.state === 'matched'
      ? [{ key: row.key, name: row.part.name, quantity: row.requirement.quantity, pinnedShopId: row.requirement.pinnedShopId, matches: state.matches }] : [];
  });
  const matching = rows.some(row => !states.has(row.key) || states.get(row.key)!.state === 'building');
  const distanceOf = (shop: Shop) => shops.location && shop.location ? distanceKm(shops.location, shop.location) : null;
  const ranked = shopsForDesign(matched, shops.shops, rank, needed, distanceOf, handover)
    .filter(shop => kind === 'all' || shops.shops.find(item => item.id === shop.shopId)?.kind === kind);
  const visible = shops.shops.filter(shop => kind === 'all' || shop.kind === kind);
  const plan = currentPlan(matched, rank);
  const batch = matching ? null : suggestBatch(matched, shops.shops, rank);
  const shopById = new Map(shops.shops.map(shop => [shop.id, shop]));
  const nameOf = (key: string) => rows.find(row => row.key === key)?.part.name ?? '';

  const download = async (chosen: Row[]) => {
    setBusy(true);
    setProblem('');
    setStatus(`Preparing a quote packet for ${count(chosen.length, 'part')}…`);
    try {
      const inputs: PacketInput[] = [];
      for (const row of chosen) inputs.push(await packetInput(row, isWorn(row.part), packetSolid, meshSolid));
      const packet = buildPacket(inputs, today);
      const saved = await saveFile(packetName(inputs, design?.name ?? 'design'), packetZip(packet), 'application/zip');
      const open = packet.request.parts.filter(part => part.notDecided.length);
      setStatus(saved === null ? '' : `${saved}. Nothing was sent: attach it to your message to the shop.${open.length ? ` Still open: ${open.map(part => `${part.name} (${part.notDecided.join(', ')})`).join('; ')}.` : ''}`);
    } catch (cause) {
      setStatus('');
      setProblem(`No packet was made. ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const applyBatch = (next: Batch) => void choices.change(value => {
    const parts = [...value.parts];
    for (const key of next.keys) {
      const row = rows.find(item => item.key === key)!;
      const index = parts.findIndex(item => item.partId === row.part.definitionId);
      const record = { ...choices.record(row.part.definitionId), pinnedShopId: next.shopId };
      if (index < 0) parts.push(record); else parts[index] = record;
    }
    return { ...value, parts };
  });

  const openDirectory = () => setDirectoryOpen(true);
  const directoryShut = () => {
    setDirectoryOpen(false);
    setRevision(value => value + 1);
    directoryButton.current?.focus();
  };

  return <div ref={view} className="sourcing-view" role="region" aria-labelledby={`${ids}-title`} tabIndex={-1}>
    <header className="sourcing-bar">
      <h2 id={`${ids}-title`}>Sourcing</h2>
      {designs.length > 0 && <label>Design
        <select value={design?.id} onChange={event => setDesignId(event.target.value)}>
          {designs.map(item => <option key={item.id} value={item.id}>{item.name}{item.kind === 'part' ? ' (part)' : ''}</option>)}
        </select>
      </label>}
      <label>Rank by
        <select value={rank} onChange={event => setRank(event.target.value as RankBy)}>
          {Object.entries(rankNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <NumberField label="Needed within, days" value={needed} placeholder="any" disabled={choices.status !== 'ready'}
        onCommit={value => void choices.change(current => {
          const next = { ...current, neededWithinDays: value ?? undefined };
          if (value === null) delete next.neededWithinDays;
          return next;
        })} />
      <button type="button" ref={directoryButton} onClick={openDirectory}>Shop directory…</button>
      <button type="button" className="sourcing-close" onClick={onClose}>Close sourcing</button>
    </header>

    <div className="sourcing-page">
      <p className="sourcing-note">Prices and lead times are estimates from figures you recorded, with their dates. Nothing here is a quote. Nothing is sent anywhere unless you turn on Find nearby stores online, which sends only a rounded location and says so first.</p>
      <p className="sourcing-status" role="status">{status}</p>
      {problem && <p className="sourcing-problem" role="alert">{problem}</p>}
      {choices.problem && <p className="sourcing-problem" role="alert">{choices.problem}</p>}

      {!design ? <p className="sourcing-empty">Nothing to source yet. Model a part, or start a design and place parts in it.</p> : <>
        {worn && <WornCheck gate={worn} reasonId={wornReason} />}
        <MakeOrBuy needs={needs} rows={rows} plan={orderOf(plan)} planned={plan.length} matching={matching && ready} today={today} />

        {batch && <section className="sourcing-batch" aria-label="Batching suggestion">
          <h3>Order {count(batch.keys.length, 'part')} from {batch.shopName}</h3>
          <p>{batch.keys.map(nameOf).join(', ')}.</p>
          <p>{batchText(batch)}</p>
          {batch.unconfirmed > 0 && <p>Ask first: {count(batch.unconfirmed, 'of these parts')} depends on something {batch.shopName} has not stated.</p>}
          <button type="button" className="primary" onClick={() => applyBatch(batch)}>Choose {batch.shopName} for these</button>
        </section>}

        <section aria-labelledby={`${ids}-overview`}>
          <h3 id={`${ids}-overview`}>Shops ranked for this design</h3>
          {shops.status === 'loading' ? <p className="sourcing-quiet" role="status">Reading your shops…</p>
            : shops.status === 'unavailable' ? <p className="sourcing-problem" role="alert">{shops.problem || 'Shops cannot be kept here.'}</p>
              : !shops.shops.length ? <div className="sourcing-empty">
                <p>No shops yet. Add the shops you know, or import a list, and they are ranked here.</p>
                <button type="button" className="primary" onClick={openDirectory}>Open shop directory</button>
              </div> : <>
                <div className="sourcing-shop-tools">
                  <ChoiceSwitch label="Pick up or deliver" value={handover} onChange={setHandover}
                    options={(Object.keys(handoverNames) as Handover[]).map(value => ({ value, label: handoverNames[value] }))} />
                  <ChoiceSwitch label="Show" value={kind} onChange={setKind}
                    options={[{ value: 'all', label: 'All' }, ...shopKinds.filter(value => value === 'fabrication' || value === 'hardware' || shops.shops.some(shop => shop.kind === value)).map(value => ({ value, label: `${shopKindNames[value]}s` }))]} />
                </div>
                <p className="sourcing-quiet">{handover === 'pickup'
                  ? 'Figures below are for collecting the order yourself: no delivery charge and no days in transit. A shop that does not offer pickup is marked and listed last.'
                  : 'Figures below are for delivery: each shop’s delivery charge and its days in transit are counted.'}</p>
                <LocationControl shops={shops} label="Your location" />
                <ShopMap origin={shops.location} shops={visible} selectedId={selected} onSelect={id => setSelected(current => current === id ? null : id)} />
                {!ranked.length && <p className="sourcing-empty">No {kind === 'all' || kind === 'fabrication' ? 'fabrication shop' : shopKindNames[kind].toLowerCase()} in your directory yet. Add one with its kind in the shop directory.</p>}
                <ol className="sourcing-shops" aria-labelledby={`${ids}-overview`}>
                  {ranked.map(shop => {
                    const record = shopById.get(shop.shopId)!, age = freshness(record, today);
                    const takes = [...shop.can, ...shop.ask], hardware = sellsOverCounter(record.kind);
                    return <li key={shop.shopId} aria-current={shop.shopId === selected ? 'true' : undefined} className={shop.shopId === selected ? 'is-chosen' : undefined}>
                      <div className="sourcing-shop-head">
                        <strong>{shop.shopName}</strong>
                        <span className="sourcing-badge is-kind">{shopKindNames[record.kind]}</span>
                        {handover === 'pickup' && shop.pickup === 'not-offered' && <span className="sourcing-badge is-excluded">No pickup</span>}
                        <span className="sourcing-facts">
                          {hardware ? 'Sold over the counter, not matched to your custom parts' : matching ? 'Matching parts…' : matched.length ? [
                            `Can make ${shop.can.length} of ${count(rows.length, 'part')}`,
                            shop.ask.length && `${shop.ask.length} to ask about`,
                            shop.cannot.length && `cannot make ${shop.cannot.length}`,
                          ].filter(Boolean).join(' · ') : 'No part to match yet'}
                        </span>
                      </div>
                      <ShopContact shop={record} />
                      <SourceNote shop={record} />
                      <dl>
                        {record.supplies.length > 0 && <Fact label="Supplies" value={record.supplies.join(', ')} />}
                        <Fact label="Pick up" value={pickupText(record)} />
                        <Fact label="Delivery" value={deliveryText(record, units)} />
                        <Fact label={handover === 'pickup' ? 'Lead time, picked up' : 'Lead time, delivered'} value={shop.leadTimeDays ? days(shop.leadTimeDays) : 'not stated'} warn={shop.inTime === false && 'Too late'} />
                        <Fact label="Distance" value={shop.distanceKm === null ? 'unknown' : units.distance(shop.distanceKm)} />
                        {!hardware && !matching && shop.order && <Fact label={`One order of ${count(takes.length, 'part')}`} value={shop.order.totalUsd ? `about ${price(shop.order.totalUsd)}` : 'no estimate'} />}
                      </dl>
                      <p className={age.state === 'current' ? 'sourcing-quiet' : 'sourcing-old'}>{age.label}{services(record)}</p>
                      {!hardware && !matching && takes.length > 0 && <button type="button" disabled={busy || Boolean(blockedBy(rows.filter(row => takes.includes(row.key))))}
                        aria-describedby={blockedBy(rows.filter(row => takes.includes(row.key)))} onClick={() => void download(rows.filter(row => takes.includes(row.key)))}>
                        Quote packet for {count(takes.length, 'part')} <span className="sr-only">for {shop.shopName}</span>
                      </button>}
                    </li>;
                  })}
                </ol>
              </>}
        </section>

        <section aria-labelledby={`${ids}-custom`}>
          <div className="sourcing-heading">
            <h3 id={`${ids}-custom`}>Shops for custom parts</h3>
            {rows.length > 1 && <button type="button" disabled={busy || Boolean(blockedBy(rows))} aria-describedby={blockedBy(rows)} onClick={() => void download(rows)}>Quote packet for all {rows.length} parts</button>}
          </div>
          {!rows.length && <p className="sourcing-empty">{design.kind === 'assembly' ? 'No custom part is modeled in this design yet.' : 'This part has no solid yet.'}</p>}
          {rows.map(row => <PartCard key={row.key} row={row} state={states.get(row.key)} rank={rank} handover={handover} shops={shopById} shopsReady={shops.status === 'ready'}
            choices={choices} today={today} busy={busy} blockedBy={blockedBy([row])} onDownload={() => void download([row])} onOpenPart={() => onOpenPart(row.part)} />)}
          {needs.notModeled.length > 0 && <p className="sourcing-quiet">Not modeled yet, so no shop can be matched: {needs.notModeled.join(', ')}.</p>}
        </section>

        <StandardParts needs={needs} today={today} />
        <WhereToBuy needs={needs} shops={shops} today={today} />
      </>}
    </div>
    {/* The dialog takes the workspace's own look, which is scoped to that class. */}
    {directoryOpen && <div className="precision-app sourcing-dialog-host"><ShopDirectoryDialog shared={shared} today={today} onClose={directoryShut} /></div>}
  </div>;
}

async function packetInput(row: Row, worn: boolean, packetSolid: SourcingViewProps['packetSolid'], meshSolid: SourcingViewProps['meshSolid']): Promise<PacketInput> {
  const { part } = row;
  const input: PacketInput = {
    part, worn, quantity: row.requirement.quantity, tolerancePlusMinusMm: row.requirement.tolerancePlusMinusMm,
    neededWithinDays: row.requirement.maxLeadTimeDays, geometry: null, step: null, stl: null, problem: null,
  };
  const base = part.features.find(feature => feature.id === part.body?.featureId);
  const exact = base?.kind === 'extrude' || needsKernel(part);
  try {
    if (exact) {
      const result = await packetSolid(kernelPart(part));
      if (!result.step || !result.drawing) throw Error(`${part.name} does not rebuild${result.failure ? `: ${result.failure.message}` : '.'}`);
      input.step = worn ? wornStep(result.step) : result.step;
      input.geometry = result.drawing;
    } else input.problem = 'No drawing: this imported shape has no exact geometry.';
    // A printer takes a mesh; a shape with no exact geometry has nothing else to send.
    if (!exact || isPrintSetup(part.manufacturing)) {
      const file = printFile(part, await exportMesh(part, meshSolid));
      input.stl = stlBytes(file.mesh, file.placement, part.name, worn ? WORN_HEADER : undefined);
    }
  } catch (cause) {
    input.problem = [input.problem, message(cause)].filter(Boolean).join(' ');
  }
  return input;
}

const services = (shop: Shop) => shop.services.length ? `. Also: ${shop.services.join(', ')}` : '';

function batchText({ before, after, cheaper, faster }: Batch): string {
  const money = before.totalUsd && after.totalUsd && before.delivery === after.delivery && before.delivery !== 'some'
    ? `About ${price(after.totalUsd)} for the whole plan, against ${price(before.totalUsd)} from ${before.shops.join(' and ')}.`
    : 'Prices cannot be compared with your current choices: a figure is missing, or only one side counts delivery.';
  const time = before.leadTimeDays && after.leadTimeDays
    ? ` ${faster ? 'Sooner' : after.leadTimeDays[1] > before.leadTimeDays[1] ? 'Later' : 'As soon'}: ${days(after.leadTimeDays)} against ${days(before.leadTimeDays)}.`
    : ' The lead times cannot be compared.';
  const overlap = cheaper && after.totalUsd && before.totalUsd && after.totalUsd[1] >= before.totalUsd[0] ? ' The ranges overlap, so ask before counting on the saving.' : '';
  return `${money}${time}${overlap}`;
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: string | false }) {
  return <div><dt>{label}</dt><dd>{value}{warn && <span className="sourcing-badge is-excluded">{warn}</span>}</dd></div>;
}

/** A number that is written when it is left or Enter is pressed. Empty means "not asked". */
function NumberField({ label, value, onCommit, placeholder, disabled, whole, shown = number => number, kept = number => number }: {
  label: ReactNode; value: number | null; onCommit: (value: number | null) => void; placeholder?: string; disabled?: boolean; whole?: boolean;
  /** For a figure kept in one unit and typed in another: how it reads on screen, and how what is typed is kept. */
  shown?: (kept: number) => number; kept?: (shown: number) => number;
}) {
  const [bad, setBad] = useState(false);
  const onScreen = value === null ? null : shown(value);
  const commit = (text: string) => {
    const trimmed = text.trim(), next = trimmed ? Number(trimmed) : null;
    const valid = next === null || (Number.isFinite(next) && next >= 0.001 && next <= 1e6 && (!whole || Number.isInteger(next)));
    setBad(!valid);
    if (valid && next !== onScreen) onCommit(next === null ? null : kept(next));
  };
  return <label>{label}
    <input key={onScreen ?? ''} inputMode="decimal" autoComplete="off" defaultValue={onScreen ?? ''} placeholder={placeholder} disabled={disabled} aria-invalid={bad}
      onBlur={event => commit(event.target.value)} onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') commit(event.currentTarget.value); }} />
    {bad && <span className="sourcing-old" role="alert">{whole ? 'A whole number, 1 or more.' : 'A number above zero.'}</span>}
  </label>;
}

/** Machine time for one piece, for processes the app cannot estimate itself. */
function Hours({ value, onCommit }: { value: Range | null; onCommit: (value: Range | null) => void }) {
  const [ends, setEnds] = useState<[number | null, number | null]>([value?.[0] ?? null, value?.[1] ?? null]);
  const set = (index: 0 | 1, next: number | null) => {
    const changed: [number | null, number | null] = index ? [ends[0], next] : [next, ends[1]];
    setEnds(changed);
    const [low, high] = [changed[0] ?? changed[1], changed[1] ?? changed[0]];
    onCommit(low === null || high === null ? null : [Math.min(low, high), Math.max(low, high)]);
  };
  return <>
    <NumberField label="Hours each, from" value={ends[0]} placeholder="not known" onCommit={next => set(0, next)} />
    <NumberField label="Hours each, to" value={ends[1]} placeholder="not known" onCommit={next => set(1, next)} />
  </>;
}

function PartCard({ row, state, rank, handover, shops, shopsReady, choices, today, busy, blockedBy, onDownload, onOpenPart }: {
  row: Row;
  state: PartState | undefined;
  rank: RankBy;
  handover: Handover;
  shops: Map<string, Shop>;
  shopsReady: boolean;
  choices: SourcingChoices;
  today: string;
  busy: boolean;
  /** The line saying why this worn part's packet is not made yet. */
  blockedBy?: string;
  onDownload: () => void;
  onOpenPart: () => void;
}) {
  const id = useId();
  const units = useUnits();
  const { part, requirement } = row;
  const record = choices.record(part.definitionId);
  const change = (patch: Parameters<SourcingChoices['changePart']>[1]) => void choices.changePart(part.definitionId, patch);
  const fits = state?.state === 'matched' ? rankShops(state.matches.shops, rank, handover) : [];
  const usable = fits.filter(fit => fit.fit !== 'excluded'), excluded = fits.filter(fit => fit.fit === 'excluded');
  const chosen = fits.find(fit => fit.shopId === record.pinnedShopId);
  const unmatchable = matchProblem(part);
  const about = [
    row.placed ? `${row.placed} in the design` : 'Not placed yet',
    part.manufacturing ? processes[part.manufacturing.process].name : 'No process chosen',
    part.material?.name ?? 'No material',
    // The code a drawing and a quote packet carry, once there is something in it to read.
    ...part.manufacturing || part.fabrication ? [`label ${fabricationLabel(part).code}`] : [],
    `revision ${part.revision}`,
  ].join(' · ');

  const item = (fit: ShopFit) => {
    const shop = shops.get(fit.shopId)!;
    const open = fit.reasons.filter(reason => reason.state !== 'match');
    const estimate = fit.estimate, pinned = fit.shopId === record.pinnedShopId;
    return <li key={fit.shopId} className={pinned ? 'is-chosen' : undefined}>
      <div className="sourcing-shop-head">
        <strong>{fit.shopName}</strong>
        <span className={`sourcing-badge is-${fit.fit}`}>{fitNames[fit.fit]}</span>
        {fit.fit !== 'excluded' && <button type="button" aria-pressed={pinned} onClick={() => change({ pinnedShopId: pinned ? null : fit.shopId })}>
          {pinned ? 'Chosen' : 'Choose'} <span className="sr-only">{fit.shopName} for {part.name}</span>
        </button>}
      </div>
      {fit.fit !== 'excluded' && <dl>
        <Fact label="Estimate" value={estimate?.totalUsd ? `about ${price(estimate.totalUsd)}` : 'no estimate'} />
        <Fact label={handover === 'pickup' ? 'Lead time, picked up' : 'Lead time, delivered'} value={fit.leadTimeDays ? days(fit.leadTimeDays) : 'not stated'} />
        <Fact label="Distance" value={fit.distanceKm === null ? 'unknown' : units.distance(fit.distanceKm)} />
        <Fact label="Pick up" value={pickupText(shop)} warn={handover === 'pickup' && fit.pickup === 'not-offered' && 'No pickup'} />
        <Fact label="Delivery" value={deliveryText(shop, units)} />
      </dl>}
      {fit.fit !== 'excluded' && <ShopContact shop={shop} />}
      {open.length > 0 && <ul className="sourcing-reasons">{open.map(reason => <li key={reason.field}>{units.prose(reason.note)}</li>)}</ul>}
      {estimate && !estimate.totalUsd && <p className="sourcing-quiet">{units.prose(estimate.notes.join(' '))}</p>}
      {fit.fit !== 'excluded' && <p className={estimate && estimate.freshness.state !== 'current' ? 'sourcing-old' : 'sourcing-quiet'}>
        {estimate?.freshness.label ?? freshness(shop, today).label}
      </p>}
      {fit.fit !== 'excluded' && <details>
        <summary>What it rests on<span className="sr-only">, {fit.shopName} for {part.name}</span></summary>
        {fit.machineName && <p>On {fit.machineName}.</p>}
        <ul>{fit.reasons.filter(reason => reason.state === 'match').map(reason => <li key={reason.field}>{units.prose(reason.note)}</li>)}</ul>
        {estimate && estimate.lines.length > 0 && <ul>{estimate.lines.map(line => <li key={line.label}>{units.prose(line.label)}: {price(line.usd)}</li>)}</ul>}
        {estimate?.totalUsd && estimate.notes.map(note => <p key={note}>{units.prose(note)}</p>)}
      </details>}
    </li>;
  };

  return <article className="sourcing-part" aria-labelledby={id}>
    <header>
      <div>
        <h4 id={id}>{part.name}</h4>
        <p className="sourcing-quiet">{about}{row.newer !== null && `. The part is now at revision ${row.newer}; the design places revision ${part.revision}.`}</p>
      </div>
      <button type="button" onClick={onOpenPart}>Open part <span className="sr-only">{part.name}</span></button>
      <button type="button" disabled={busy || Boolean(blockedBy)} aria-describedby={blockedBy} onClick={onDownload}>Quote packet <span className="sr-only">for {part.name}</span></button>
    </header>
    <fieldset className="sourcing-needs" disabled={choices.status !== 'ready'}>
      <legend>What you need <span className="sr-only">of {part.name}</span></legend>
      <NumberField label="Pieces" value={record.quantity} placeholder={String(row.designQuantity)} whole onCommit={quantity => change({ quantity })} />
      <NumberField label="Tolerance, ± mm" value={record.tolerancePlusMinusMm} placeholder="any" onCommit={tolerancePlusMinusMm => change({ tolerancePlusMinusMm })} />
      <NumberField label={`Within, ${units.unit('distance')}`} value={record.maxDistanceKm} placeholder="any"
        shown={km => Number(fromStored('distance', km, units.unit('distance')).toPrecision(6))} kept={value => toStored('distance', value, units.unit('distance'))}
        onCommit={maxDistanceKm => change({ maxDistanceKm })} />
      <NumberField label="Lead time, days" value={record.maxLeadTimeDays} placeholder="any" onCommit={maxLeadTimeDays => change({ maxLeadTimeDays })} />
      {part.manufacturing && !isPrintSetup(part.manufacturing) && <Hours key={choices.status} value={record.hoursEach} onCommit={hoursEach => change({ hoursEach })} />}
    </fieldset>

    {unmatchable ? <p className="sourcing-problem">{unmatchable}</p>
      : !shopsReady ? null
        : !shops.size ? <p className="sourcing-quiet">No shops to rank yet.</p>
          : !state || state.state === 'building' ? <p className="sourcing-quiet" role="status">Matching to your shops…</p>
            : state.state === 'problem' ? <p className="sourcing-problem" role="alert">{state.problem}</p>
              : <>
                {chosen?.fit === 'excluded' && <p className="sourcing-problem">{chosen.shopName} is chosen for this part but cannot make it as asked.</p>}
                {state.matches.partWarnings.length > 0 && <div className="sourcing-warnings">
                  <p>Open on the design, whichever shop makes it:</p>
                  <ul>{state.matches.partWarnings.map(finding => <li key={finding.id}>{finding.title}: {finding.detail}</li>)}</ul>
                </div>}
                {usable.length ? <ol className="sourcing-shops" aria-label={`Shops for ${part.name}`}>{usable.map(item)}</ol>
                  : <p className="sourcing-problem">None of your shops can make {count(requirement.quantity, 'piece')} as asked.</p>}
                {excluded.length > 0 && <details className="sourcing-excluded">
                  <summary>{count(excluded.length, 'shop')} cannot make it</summary>
                  <ul className="sourcing-shops">{excluded.map(item)}</ul>
                </details>}
              </>}
  </article>;
}

function MakeOrBuy({ needs, rows, plan, planned, matching, today }: {
  needs: DesignNeeds; rows: Row[]; plan: Order; planned: number; matching: boolean; today: string;
}) {
  const id = useId();
  const priced = needs.standard.filter(line => line.totalUsd !== null);
  const bought = priced.reduce((total, line) => total + line.totalUsd!, 0);
  const missing = needs.standard.reduce((total, line) => total + (line.totalUsd === null ? line.quantity : 0), 0) + needs.unchosen.length;
  const dates = priced.map(line => line.price!.retrievedOn).sort();
  const old = dates.length > 0 && freshness({ asOf: dates[0], validUntil: null }, today).state !== 'current';
  const unestimated = rows.length - planned + needs.notModeled.length;
  return <section aria-labelledby={id} className="sourcing-summary">
    <h3 id={id}>Make or buy</h3>
    <div>
      <div>
        <h4>Make at a shop</h4>
        <p className="sourcing-figure">{!rows.length ? 'Nothing to make' : matching ? 'Working it out…' : plan.totalUsd ? `about ${price(plan.totalUsd)}` : 'No estimate yet'}</p>
        <p className="sourcing-quiet">
          {count(rows.length + needs.notModeled.length, 'custom part')}
          {planned > 0 && `, ${planned} with a shop that may take it`}
          {!matching && plan.totalUsd && unestimated > 0 && `. ${unestimated} left out of this figure`}
          {!matching && plan.unpriced > 0 && `. ${plan.unpriced} with no price yet, as their cards below explain, so there is no total`}
        </p>
      </div>
      <div>
        <h4>Buy off the shelf</h4>
        <p className="sourcing-figure">{!needs.standard.length && !needs.unchosen.length ? 'Nothing to buy' : priced.length ? `${usd(bought)}${missing ? ' and more' : ''}` : 'No price yet'}</p>
        <p className={old ? 'sourcing-old' : 'sourcing-quiet'}>
          {count(needs.standard.length, 'standard part')}
          {dates.length > 0 && `, list prices recorded ${dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} to ${dates.at(-1)}`}`}
          {old && ' (old)'}
          {missing > 0 && `. ${count(missing, 'piece')} without a price`}
        </p>
      </div>
    </div>
  </section>;
}

function StandardParts({ needs, today }: { needs: DesignNeeds; today: string }) {
  const id = useId();
  return <section aria-labelledby={id}>
    <h3 id={id}>Standard parts to buy</h3>
    {!needs.standard.length ? <p className="sourcing-empty">This design places no standard part.</p>
      : <div className="sourcing-table" role="group" aria-label="Standard parts and prices" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Qty</th><th scope="col">Part</th><th scope="col">Each</th><th scope="col">Total</th><th scope="col">Price from</th></tr></thead>
          <tbody>{needs.standard.map(line => <tr key={line.key}>
            <td>{line.quantity}</td>
            <th scope="row">{line.name}<span>{line.designation}</span></th>
            <td>{line.price ? usd(line.price.amountUsd) : 'not priced'}</td>
            <td>{line.totalUsd === null ? '' : usd(line.totalUsd)}</td>
            <td>{line.price && <>
              <a href={line.price.url} target="_blank" rel="noreferrer">{line.price.retrievedOn}<span className="sr-only">, price source for {line.name}, opens in a new tab</span></a>
              {freshness({ asOf: line.price.retrievedOn, validUntil: null }, today).state !== 'current' && <span className="sourcing-badge is-unknown">Old</span>}
              <span>{line.price.note}</span>
            </>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    {needs.unchosen.length > 0 && <p className="sourcing-quiet">No library part chosen yet: {needs.unchosen.join(', ')}.</p>}
  </section>;
}
