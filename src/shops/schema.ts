/* Fabrication shops the user keeps, and what they decided about sourcing each part.
 * Everything here is typed in or imported by the user: a price or lead time is an estimate
 * with a date, never a quote. Lengths are millimetres, money US dollars, times days.
 *
 * Files are untrusted input. A missing optional field reads as "not stated"; an unknown
 * field is refused, so a misspelled limit is never silently left unchecked. */

import type { ProcessId } from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import type { Vec3 } from '../precision/model';
import { processIds } from '../precision/processRules';

/** A lowest and highest value. */
export type Range = [number, number];
export interface Coordinates { latitudeDeg: number; longitudeDeg: number }
export interface UserLocation extends Coordinates { label: string }

export interface ShopRate {
  /** Once per order. */
  setupUsd: Range | null;
  /** Per hour of machine time. */
  hourUsd: Range | null;
  /** Typical price of one piece, used where machine time is not known. */
  pieceUsd: Range | null;
}
export interface ShopMachine {
  id: string;
  name: string;
  process: ProcessId;
  /** Catalog materials. Empty when the shop has not stated them. */
  materialIds: string[];
  /** Largest part; for sheet metal the flat blank and its thickest stock. */
  sizeMm: Vec3 | null;
  minWallMm: number | null;
  minHoleMm: number | null;
  tolerancePlusMinusMm: number | null;
  rate: ShopRate;
}
export interface ShopDelivery {
  flatUsd: Range | null;
  /** Applied to straight-line distance, not road distance. */
  perKmUsd: Range | null;
  transitDays: Range | null;
}
/** What a shop does for the user: makes a part to order, or sells parts over a counter (hardware, electronics or electrical supplies). */
export type ShopKind = 'fabrication' | 'hardware' | 'electronics' | 'electrical';
export const shopKinds: readonly ShopKind[] = ['fabrication', 'hardware', 'electronics', 'electrical'];
export const shopKindNames: Readonly<Record<ShopKind, string>> = {
  fabrication: 'Fabrication shop', hardware: 'Hardware store', electronics: 'Electronics supplier', electrical: 'Electrical supplier',
};
/** A shop of this kind sells over a counter: it is shown, but never matched to the parts you have made to order. */
export const sellsOverCounter = (kind: ShopKind): boolean => kind !== 'fabrication';
/** Whether the user can collect an order. Hours are a note the shop gave, not a schedule the app reads. */
export interface ShopPickup { offered: boolean; hours: string }
/** What a shop has said about pickup, apart from the hours. */
export type PickupState = 'offered' | 'not-offered' | 'not-stated';
export const pickupState = (shop: Pick<Shop, 'pickup'>): PickupState => !shop.pickup ? 'not-stated' : shop.pickup.offered ? 'offered' : 'not-offered';
/** How an order reaches the user: sent for the delivery charge, or collected by them. */
export type Handover = 'deliver' | 'pickup';
export type ShopProvenance = 'user-entered' | 'imported';
/** The public services a record may be fetched from. Only OpenStreetMap is built in. */
export type SourceService = 'openstreetmap';
/** Where a record came from when the user did not type it or bring it in from their own file: a lookup they asked for.
 *  It stays on the record, through edits and exports, so nobody mistakes it for a checked fact. */
export interface ShopSource {
  service: SourceService;
  /** The service's own identity for the place, such as an OpenStreetMap `node/123`. */
  reference: string;
  /** What the service calls this kind of place, such as `shop=hardware`. */
  tag: string;
  /** The day it was fetched. */
  fetchedOn: string;
  /** The day the user confirmed the details themselves, for example by calling. Null while nobody has. */
  confirmedOn: string | null;
}
export interface Shop {
  id: string;
  name: string;
  /** Not stated reads as a fabrication shop, which is what every record before this field was. */
  kind: ShopKind;
  /** What it sells or stocks, in the user's words: fasteners, bearings, small motors. */
  supplies: string[];
  /** City or region, as the user would say it. */
  place: string;
  location: Coordinates | null;
  url: string;
  email: string;
  phone: string;
  /** Finishing, heat treatment, engraving and the like. */
  services: string[];
  machines: ShopMachine[];
  leadTimeDays: Range | null;
  /** Fewest and most pieces per order. */
  quantity: Range | null;
  delivery: ShopDelivery | null;
  /** Null when the shop has not said. */
  pickup: ShopPickup | null;
  /** The day the facts here were true. */
  asOf: string;
  /** The last day the shop or the user stands by them. */
  validUntil: string | null;
  provenance: ShopProvenance;
  /** Set for a record a lookup found. Such a record is unverified until `confirmedOn` says otherwise. */
  source: ShopSource | null;
  notes: string;
}

/** How coarsely a location is rounded before a lookup sends it: to a tenth of a degree (about 11 km) or a hundredth (about 1 km). */
export type CoarseArea = 'about-10-km' | 'about-1-km';
export const coarseAreas: Readonly<Record<CoarseArea, { label: string; stepDeg: number }>> = {
  'about-10-km': { label: 'About 10 km', stepDeg: 0.1 },
  'about-1-km': { label: 'About 1 km', stepDeg: 0.01 },
};
/** An area already asked about, so the same question is not put to the service twice in a day. */
export interface RecentLookup { cell: string; area: CoarseArea; at: string; found: number }
/** What the user chose about looking for stores online. Off until they turn it on. */
export interface NearbyLookup {
  enabled: boolean;
  area: CoarseArea;
  /** Another server that answers like Nominatim, or null for the public one. */
  serviceUrl: string | null;
  recent: RecentLookup[];
}
export const MAX_RECENT_LOOKUPS = 20;

export interface ShopDirectory { location: UserLocation | null; shops: Shop[]; lookup?: NearbyLookup | null }

/** What the user needs of a part they mean to have made, and the shop they settled on. */
export interface PartSourcing {
  /** The part's `definitionId`, so the record follows it across revisions. */
  partId: string;
  /** Pieces to order. Null orders as many as the design places. */
  quantity: number | null;
  tolerancePlusMinusMm: number | null;
  maxDistanceKm: number | null;
  maxLeadTimeDays: number | null;
  /** Machine time for one piece, for processes the app cannot estimate. */
  hoursEach: Range | null;
  pinnedShopId: string | null;
}
export interface SourcingPlan {
  parts: PartSourcing[];
  /** When the whole build is needed: a longest lead time for every part. */
  neededWithinDays?: number;
}

export const newSourcing = (partId: string): PartSourcing => ({
  partId, quantity: null, tolerancePlusMinusMm: null, maxDistanceKm: null, maxLeadTimeDays: null, hoursEach: null, pinnedShopId: null,
});

export const MAX_SHOPS = 500;
const MAX_MACHINES = 100;

/* Reading */

export type Fields = Record<string, unknown>;
export const fail = (message: string): never => { throw Error(message); };

export function object(value: unknown, what: string, keys: readonly string[]): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(`${what} must be an object.`);
  const extra = Object.keys(value).find(key => !keys.includes(key));
  if (extra !== undefined) fail(`${what} has a field this version does not know: ${extra}.`);
  return value as Fields;
}
export function list(value: unknown, what: string, max: number): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) return fail(`${what} must be a list of at most ${max}.`);
  return value;
}
const absent = (value: unknown): value is undefined | null | '' => value === undefined || value === null || value === '';
function text(value: unknown, what: string, max = 200): string {
  if (absent(value)) return '';
  if (typeof value !== 'string' || value.length > max) return fail(`${what} must be text of at most ${max} characters.`);
  return value.trim();
}
function required(value: unknown, what: string): string {
  return text(value, what) || fail(`${what} is missing.`);
}
function amount(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return fail(`${what} must be a number from ${min} to ${max}.`);
  return value;
}
const positive = (value: unknown, what: string): number | null =>
  absent(value) ? null : amount(value, what, 0.001, 1e6);
function range(value: unknown, what: string, min = 0, max = 1e7): Range | null {
  if (absent(value)) return null;
  if (!Array.isArray(value) || value.length !== 2) return fail(`${what} must be a lowest and a highest value.`);
  const [low, high] = value.map(item => amount(item, what, min, max));
  return low <= high ? [low, high] : fail(`${what} has its lowest value above its highest.`);
}
export function calendarDate(value: unknown, what: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fail(`${what} must be a date like 2026-01-31.`);
  const time = Date.parse(value);
  // Date.parse rolls 30 February into March.
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : fail(`${what} is not a calendar date.`);
}

export function readCoordinates(latitude: unknown, longitude: unknown, what: string): Coordinates | null {
  if (absent(latitude) && absent(longitude)) return null;
  if (absent(latitude) || absent(longitude)) return fail(`${what} needs both a latitude and a longitude.`);
  return { latitudeDeg: amount(latitude, `${what} latitude`, -90, 90), longitudeDeg: amount(longitude, `${what} longitude`, -180, 180) };
}

/** Links are opened from the app, so only web addresses are kept. */
function webAddress(value: unknown, what: string): string {
  const address = text(value, what, 500);
  if (!address) return '';
  const protocol = URL.canParse(address) ? new URL(address).protocol : '';
  return protocol === 'https:' || protocol === 'http:' ? address : fail(`${what} must start with http:// or https://.`);
}

/** An identity made from a name, so reading the same file twice gives the same one. */
export function identityFrom(prefix: string, name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  let hash = 0x811c9dc5;
  for (const character of name) hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193);
  return `${prefix}-${slug ? `${slug}-` : ''}${(hash >>> 0).toString(36)}`;
}

function unique<T extends { id: string }>(items: T[], what: string): T[] {
  const seen = new Set<string>();
  for (const { id } of items) {
    if (seen.has(id)) fail(`Two ${what} have the identity ${id}.`);
    seen.add(id);
  }
  return items;
}

function readRate(value: unknown, what: string): ShopRate {
  const rate = object(value ?? {}, `${what} rate`, ['setupUsd', 'hourUsd', 'pieceUsd']);
  return { setupUsd: range(rate.setupUsd, `${what} setup price`), hourUsd: range(rate.hourUsd, `${what} hourly price`), pieceUsd: range(rate.pieceUsd, `${what} price per piece`) };
}

const MACHINE_KEYS = ['id', 'name', 'process', 'materialIds', 'sizeMm', 'minWallMm', 'minHoleMm', 'tolerancePlusMinusMm', 'rate'];
function readMachine(value: unknown, shop: string): ShopMachine {
  const machine = object(value, `A machine of ${shop}`, MACHINE_KEYS);
  const name = required(machine.name, `A machine of ${shop}: name`), what = `${shop}, ${name}:`;
  const process = processIds.find(id => id === machine.process) ?? fail(`${what} process must be one of ${processIds.join(', ')}.`);
  const materialIds = [...new Set(list(machine.materialIds, `${what} materials`, 100).map(item =>
    materialOptions.find(option => option.materialId === item)?.materialId 
      ?? fail(`${what} ${String(item)} is not a catalog material. Use one of: ${materialOptions.map(option => option.name).join(', ')}.`)))];
  const size = machine.sizeMm;
  return {
    id: text(machine.id, `${what} identity`) || identityFrom('machine', `${process} ${name}`),
    name, process, materialIds,
    sizeMm: absent(size) ? null
      : Array.isArray(size) && size.length === 3 ? size.map(item => amount(item, `${what} size`, 0.001, 1e6)) as unknown as Vec3
        : fail(`${what} size must be three lengths.`),
    minWallMm: positive(machine.minWallMm, `${what} minimum wall`),
    minHoleMm: positive(machine.minHoleMm, `${what} smallest hole`),
    tolerancePlusMinusMm: positive(machine.tolerancePlusMinusMm, `${what} tolerance`),
    rate: readRate(machine.rate, what),
  };
}

function readDelivery(value: unknown, what: string): ShopDelivery | null {
  if (absent(value)) return null;
  const delivery = object(value, `${what} delivery`, ['flatUsd', 'perKmUsd', 'transitDays']);
  const read: ShopDelivery = {
    flatUsd: range(delivery.flatUsd, `${what} delivery price`),
    perKmUsd: range(delivery.perKmUsd, `${what} delivery price per km`),
    transitDays: range(delivery.transitDays, `${what} transit days`, 0, 3650),
  };
  return read.flatUsd || read.perKmUsd || read.transitDays ? read : null;
}

function readPickup(value: unknown, what: string): ShopPickup | null {
  if (absent(value)) return null;
  const pickup = object(value, `${what} pickup`, ['offered', 'hours']);
  if (typeof pickup.offered !== 'boolean') return fail(`${what} pickup must say whether it is offered (true or false).`);
  return { offered: pickup.offered, hours: text(pickup.hours, `${what} pickup hours`, 200) };
}

const SOURCE_KEYS = ['service', 'reference', 'tag', 'fetchedOn', 'confirmedOn'];
function readSource(value: unknown, what: string): ShopSource | null {
  if (absent(value)) return null;
  const source = object(value, `${what} source`, SOURCE_KEYS);
  if (source.service !== 'openstreetmap') return fail(`${what} source must be openstreetmap.`);
  const reference = text(source.reference, `${what} source reference`, 40), tag = text(source.tag, `${what} source tag`, 60);
  if (!/^(node|way|relation)\/\d{1,15}$/.test(reference)) fail(`${what} source reference must look like node/123.`);
  if (!/^[a-z_]+=[a-z_:-]+$/.test(tag)) fail(`${what} source tag must look like shop=hardware.`);
  const fetchedOn = calendarDate(source.fetchedOn, `${what} source fetch date`);
  const confirmedOn = absent(source.confirmedOn) ? null : calendarDate(source.confirmedOn, `${what} confirmed on`);
  return { service: 'openstreetmap', reference, tag, fetchedOn, confirmedOn };
}

const SHOP_KEYS = ['id', 'name', 'kind', 'supplies', 'pickup', 'place', 'location', 'url', 'email', 'phone', 'services', 'machines', 'leadTimeDays', 'quantity', 'delivery', 'asOf', 'validUntil', 'provenance', 'source', 'notes'];
export function readShop(value: unknown): Shop {
  const shop = object(value, 'A shop', SHOP_KEYS);
  const name = required(shop.name, 'A shop: name'), what = `${name}:`;
  const location = absent(shop.location) ? null : object(shop.location, `${what} location`, ['latitudeDeg', 'longitudeDeg']);
  const quantity = range(shop.quantity, `${what} order quantity`, 1, 1e9);
  if (quantity && !quantity.every(Number.isInteger)) fail(`${what} order quantity must be whole numbers.`);
  const asOf = calendarDate(shop.asOf, `${what} the date the facts are from (asOf)`);
  const validUntil = absent(shop.validUntil) ? null : calendarDate(shop.validUntil, `${what} valid until`);
  if (validUntil && validUntil < asOf) fail(`${what} valid until is before the date of the facts.`);
  return {
    id: text(shop.id, `${what} identity`) || identityFrom('shop', name),
    name,
    kind: absent(shop.kind) ? 'fabrication' : shopKinds.find(kind => kind === shop.kind) ?? fail(`${what} kind must be one of ${shopKinds.join(', ')}.`),
    supplies: [...new Set(list(shop.supplies, `${what} supplies`, 100).map(item => text(item, `${what} supply`)).filter(Boolean))],
    place: text(shop.place, `${what} place`),
    location: location && readCoordinates(location.latitudeDeg, location.longitudeDeg, what),
    url: webAddress(shop.url, `${what} web address`),
    email: text(shop.email, `${what} email`),
    phone: text(shop.phone, `${what} phone`, 60),
    services: [...new Set(list(shop.services, `${what} services`, 100).map(item => text(item, `${what} service`)).filter(Boolean))],
    machines: unique(list(shop.machines, `${what} machines`, MAX_MACHINES).map(item => readMachine(item, name)), `machines of ${name}`),
    leadTimeDays: range(shop.leadTimeDays, `${what} lead time`, 0, 3650),
    quantity,
    delivery: readDelivery(shop.delivery, what),
    pickup: readPickup(shop.pickup, what),
    asOf, validUntil,
    provenance: shop.provenance === 'user-entered' ? 'user-entered' : 'imported',
    source: readSource(shop.source, what),
    notes: text(shop.notes, `${what} notes`, 2000),
  };
}

export function readShops(value: unknown): Shop[] {
  return unique(list(value, 'Shops', MAX_SHOPS).map(readShop), 'shops');
}

export function readLocation(value: unknown): UserLocation | null {
  if (absent(value)) return null;
  const location = object(value, 'Your location', ['latitudeDeg', 'longitudeDeg', 'label']);
  const coordinates = readCoordinates(location.latitudeDeg, location.longitudeDeg, 'Your location');
  return coordinates && { ...coordinates, label: text(location.label, 'Your location name') };
}

const LOOKUP_KEYS = ['enabled', 'area', 'serviceUrl', 'recent'];
const RECENT_KEYS = ['cell', 'area', 'at', 'found'];
const coarse = (value: unknown, what: string): CoarseArea =>
  (Object.keys(coarseAreas) as CoarseArea[]).find(area => area === value) ?? fail(`${what} must be one of ${Object.keys(coarseAreas).join(', ')}.`);

/** A server address for lookups: https only, with no sign-in, query or fragment. */
export function readServiceUrl(value: unknown): string | null {
  if (absent(value)) return null;
  const address = text(value, 'The search service address', 300);
  if (!URL.canParse(address)) return fail('The search service address must be a web address, such as https://nominatim.example.org.');
  const url = new URL(address);
  if (url.protocol !== 'https:') fail('The search service address must start with https://.');
  if (url.username || url.password || url.search || url.hash) fail('The search service address must be a plain address, with no sign-in, query or fragment.');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export function readNearbyLookup(value: unknown): NearbyLookup | null {
  if (absent(value)) return null;
  const lookup = object(value, 'The store lookup choice', LOOKUP_KEYS);
  if (typeof lookup.enabled !== 'boolean') return fail('The store lookup choice must say whether it is on (true or false).');
  const recent = list(lookup.recent, 'Recent lookups', MAX_RECENT_LOOKUPS).map(item => {
    const entry = object(item, 'A recent lookup', RECENT_KEYS);
    const at = text(entry.at, 'A recent lookup time', 40);
    if (!Number.isFinite(Date.parse(at))) fail('A recent lookup time must be a date and time.');
    return { cell: required(entry.cell, 'A recent lookup area'), area: coarse(entry.area, 'A recent lookup precision'), at, found: amount(entry.found, 'A recent lookup count', 0, 1e6) };
  });
  return { enabled: lookup.enabled, area: absent(lookup.area) ? 'about-10-km' : coarse(lookup.area, 'The lookup precision'), serviceUrl: readServiceUrl(lookup.serviceUrl), recent };
}

const PART_KEYS = ['partId', 'quantity', 'tolerancePlusMinusMm', 'maxDistanceKm', 'maxLeadTimeDays', 'hoursEach', 'pinnedShopId'];
export const readLeadLimit = (value: unknown): number | null => positive(value, 'Needed within, days');

export function readPartSourcing(value: unknown): PartSourcing {
  const part = object(value, 'A sourced part', PART_KEYS);
  const quantity = absent(part.quantity) ? null : amount(part.quantity, 'Quantity', 1, 1e9);
  if (quantity !== null && !Number.isInteger(quantity)) fail('Quantity must be a whole number.');
  return {
    partId: required(part.partId, 'A sourced part: identity'),
    quantity,
    tolerancePlusMinusMm: positive(part.tolerancePlusMinusMm, 'Tolerance'),
    maxDistanceKm: positive(part.maxDistanceKm, 'Greatest distance'),
    maxLeadTimeDays: positive(part.maxLeadTimeDays, 'Longest lead time'),
    hoursEach: range(part.hoursEach, 'Machine hours', 0, 1e5),
    pinnedShopId: text(part.pinnedShopId, 'Pinned shop') || null,
  };
}
