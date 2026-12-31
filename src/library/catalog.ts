/* The standard-parts library: existing parts with published ratings, so a design can
 * pick one and check it instead of analyzing it. The data is facts from the sources
 * it lists; fastener families are expanded here from their size tables.
 * See docs/standard-parts.md. */
import data from '../../data/standard-parts.seed.json';
import type { CableConstruction } from '../precision/documents';
import type { PrimitiveFeature, Vec3 } from '../precision/model';
import type { Quantity as UnitQuantity } from '../units/units';
import { fittingItemId, insertLengths, insertThreads } from './fittingStandards';
import { listedPins, pinTypeIds, pinTypes } from './pinStandards';
import type { FittingReference } from '../precision/documents';
import { packItem } from './packs';
import { componentSources, pinItemId, standardItem } from './standards';

export const LIBRARY_ID = data.libraryId;
export const LIBRARY_TITLE = data.title;
export const LIBRARY_NOTE = data.note;

/** What a design can ask of a part and have checked against its rating. */
export type LoadQuantity = 'axialN' | 'shearN' | 'radialN' | 'torqueNm' | 'speedRpm' | 'temperatureC';
/** What a part is rated to be powered with. These are recorded and shown; a rule that compares a
 * rail or a wire with them is a later check, so a design does not state them as a demand. */
export type ElectricalQuantity = 'voltageV' | 'currentA' | 'powerW';
export type Quantity = LoadQuantity | ElectricalQuantity;
/** What each is stored in (`unit`) and, where it has a US customary form, what it is measured as (`kind`). */
export const quantities: Record<Quantity, { label: string; unit: string; kind: UnitQuantity | null }> = {
  axialN: { label: 'Axial load', unit: 'N', kind: 'force' },
  shearN: { label: 'Shear load', unit: 'N', kind: 'force' },
  radialN: { label: 'Radial load', unit: 'N', kind: 'force' },
  torqueNm: { label: 'Torque', unit: 'N·m', kind: 'torque' },
  speedRpm: { label: 'Speed', unit: 'rpm', kind: null },
  temperatureC: { label: 'Temperature', unit: '°C', kind: 'temperature' },
  voltageV: { label: 'Voltage', unit: 'V', kind: 'voltage' },
  currentA: { label: 'Current', unit: 'A', kind: 'current' },
  powerW: { label: 'Power', unit: 'W', kind: 'power' },
};
export const electricalQuantities: readonly ElectricalQuantity[] = ['voltageV', 'currentA', 'powerW'];
export const isElectrical = (quantity: Quantity): quantity is ElectricalQuantity => electricalQuantities.includes(quantity as ElectricalQuantity);
export const loadQuantities = (Object.keys(quantities) as Quantity[]).filter((quantity): quantity is LoadQuantity => !isElectrical(quantity));
export type Duty = 'continuous' | 'peak' | 'stall';
export interface Rating {
  /** A stable machine key for what the figure is (`motor-supply-range`, `coil-range`), so a check finds it by role and not by the words of its label. Not every rating has one. */
  role?: string;
  quantity: Quantity;
  /** The upper limit, or the one figure when a part has no range. */
  limit: number;
  /** The low end of a range; temperature and voltage have one. */
  min?: number;
  label: string;
  /** Where the figure comes from and what it does not cover. */
  basis: string;
  /** What to read before trusting a figure that rests on something set by hand. */
  caution?: string;
  sourceId: string;
  /** Worked out here from published figures rather than published itself. */
  derived?: boolean;
  /** Worked out from a strength the designer stated, so `sourceId` does not give it. */
  stated?: boolean;
  /** A stall figure: the part cannot be held there. */
  stall?: boolean;
  /** A peak figure: the part can draw it for a short time only. */
  peak?: boolean;
  /** A speed with no load, or the most the part reaches: not one it keeps under its rated torque, so no check judges it. */
  unloaded?: boolean;
  /** The supply voltage, V, a speed is rated at: of the figure at `limit`, and of the one at `min` where it rates two. */
  supplyV?: { min?: number; limit: number };
}
/** A current or power is rated more than once: for good, for a short time, or only at stall. A rating that says neither is continuous. */
export const dutyOf = (rating: Rating): Duty => rating.stall ? 'stall' : rating.peak ? 'peak' : 'continuous';
/** The speed a part keeps under load, rpm, with the maker's figures it is taken from: one with no load, or the most it
 * reaches, is not one it keeps. Where the rating says its supply and `supplyV` is lower, the speed follows a straight line
 * down to it: between the maker's two figures, or in proportion to the one. It is an estimate, never above the higher
 * figure. With no supply known it is the lower figure. */
export interface RatedSpeed {
  rating: Rating;
  rpm: number;
  high: { rpm: number; volts: number } | null;
  low: { rpm: number; volts: number } | null;
  /** The supply it was taken at, where one is known and the rating says its own. */
  supplyV: number | null;
}
export function ratedSpeed(item: Pick<LibraryItem, 'ratings'>, supplyV?: number): RatedSpeed | null {
  const rating = item.ratings.find(entry => entry.quantity === 'speedRpm' && !entry.unloaded);
  if (!rating) return null;
  const volts = rating.supplyV;
  const high = volts ? { rpm: rating.limit, volts: volts.limit } : null;
  const low = volts?.min !== undefined && rating.min !== undefined ? { rpm: rating.min, volts: volts.min } : null;
  if (!high) return { rating, rpm: rating.min ?? rating.limit, high, low, supplyV: null };
  if (supplyV === undefined) return { rating, rpm: (low ?? high).rpm, high, low, supplyV: null };
  const from = low ?? { rpm: 0, volts: 0 };
  const along = from.rpm + (high.rpm - from.rpm) * (supplyV - from.volts) / (high.volts - from.volts);
  return { rating, rpm: Math.max(0, Math.min(high.rpm, along)), high, low, supplyV };
}
/** The first rating of a quantity, or the one of that duty for a current or power. */
export const ratingOf = (item: Pick<LibraryItem, 'ratings'>, quantity: Quantity, duty?: Duty): Rating | undefined =>
  item.ratings.find(rating => rating.quantity === quantity && (duty === undefined || dutyOf(rating) === duty));
export interface Price { amountUsd: number; note: string; retrievedOn: string; url: string }
/** A published mass of one piece. `note` says where the figure is for a slightly different part. */
export interface Mass { g: number; sourceId: string; note?: string }
/** US dollars. A fastener bought in a pack costs well under a cent, which must not read as free. */
export const usd = (value: number): string => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: Math.abs(value) < 1 ? 4 : 2,
}).format(value);
export interface Source {
  id: string; issuingBody: string; identifier: string; title: string; url: string; retrievedOn: string; summary: string;
}
export type ElectronicsCategory = 'controller' | 'driver' | 'supply' | 'converter' | 'estop' | 'relay' | 'limit-switch' | 'fuse' | 'sensor';
/** A battery cell, and a pack made of cells. */
export type BatteryCategory = 'cell' | 'battery';
/** Frame stock, a catch, a tube, a spring that keeps a cable taut, a strap's buckle, and the envelope of a thing a design holds. */
export type HardwareCategory = 'extrusion' | 'plunger' | 'phone' | 'tube' | 'constant-force' | 'buckle';
export type Category = 'screw' | 'nut' | 'washer' | 'pin' | 'insert' | 'rivet' | 'spring' | 'coupling' | 'bearing' | 'cable' | 'motor' | ElectronicsCategory | HardwareCategory | BatteryCategory;
/** The loads it makes sense to state for each kind of part. A part with none and no rating has nothing to be checked against. */
export const loadsAsked: Record<Category, LoadQuantity[]> = {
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
  extrusion: [], plunger: [], phone: [], tube: [], 'constant-force': [], buckle: [],
  // A cell or a pack is rated for the temperature it works in; its voltage and current are read from the ratings.
  cell: ['temperatureC'], battery: ['temperatureC'],
  // What makes an arm run is rated for a temperature; its voltage, current and power are read from the ratings, not stated as a load.
  controller: ['temperatureC'], driver: ['temperatureC'], supply: ['temperatureC'], converter: ['temperatureC'],
  estop: ['temperatureC'], relay: ['temperatureC'], 'limit-switch': ['temperatureC'], fuse: ['temperatureC'], sensor: ['temperatureC'],
};
export const categoryLabels: Record<Category, string> = {
  screw: 'Screws', nut: 'Nuts', washer: 'Washers', pin: 'Pins', insert: 'Threaded inserts', rivet: 'Blind rivets', spring: 'Die springs', coupling: 'Shaft couplings',
  bearing: 'Bearings', cable: 'Tension cables', motor: 'Motors',
  controller: 'Controller boards', driver: 'Stepper drivers', supply: 'Power supplies', converter: 'DC-DC converters',
  estop: 'Emergency stops', relay: 'Relays', 'limit-switch': 'Limit switches', fuse: 'Fuses',
  sensor: 'Motion sensors', extrusion: 'Extrusions', plunger: 'Ball plungers', phone: 'Phones', tube: 'Tubes', 'constant-force': 'Constant-force springs', buckle: 'Buckles',
  cell: 'Battery cells', battery: 'Battery packs',
};
/** The parts that make an arm run rather than hold it together: boards, supplies, switches and protection. */
export const electronicsCategories: readonly ElectronicsCategory[] = ['controller', 'driver', 'supply', 'converter', 'estop', 'relay', 'limit-switch', 'fuse', 'sensor'];
export const isElectronics = (category: Category): category is ElectronicsCategory => (electronicsCategories as readonly string[]).includes(category);

/** Where a motor's wires leave its body, and the pins at that point. A connector's pins
 * are the ends a wire can be run to; the point is where that wire meets the body. */
export interface LibraryConnector {
  id: string;
  name: string;
  /** What is fitted, for the harness bill of materials. */
  connector: string;
  pins: string[];
  /** What each pin is, in the maker's words, when it says. */
  pinNotes?: string[];
  /** What each pin is for, as a stable machine key by pin name (`motor-supply`, `rail-out`, `normally-open`), so a check finds a pin by role and not by its label or the maker's words. */
  pinRoles?: Record<string, string>;
  /** `published` when the maker's own listing gives these pins; `generic` when they are the usual ones for this kind of part. */
  pinout: 'published' | 'generic';
  /** What the pinout rests on and what it leaves out. */
  basis: string;
  sourceId: string;
  /** Where the leads leave the body, in the part's coordinates, and the way they point. */
  atMm: Vec3;
  directionAxis: Vec3;
}

/** What a motor is: the kinds the library records. Parts of versions that predate it carry none. */
/** An `actuator` is a robot joint module: motor, planetary gearbox and driver in one body, rated at its output. */
export type MotorKind = 'stepper' | 'dc-gearmotor' | 'servo' | 'industrial-servo' | 'actuator';
export interface LibraryItem {
  itemId: string;
  version: string;
  category: Category;
  /** For a motor, which kind. */
  kind?: MotorKind;
  name: string;
  designation: string;
  /** M3, M4… for fasteners. */
  thread?: string;
  /** NEMA 17… for motors that have a standard face. */
  frame?: string;
  /** What a tension cable is made of and how thick it is. Its breaking strength is its rating. */
  cable?: { construction: CableConstruction; diameterMm: number };
  /** A screw's length under the head, or a washer's or nut's thickness. */
  lengthMm?: number;
  facts: [string, string][];
  /** A simplified envelope: the sizes that matter for fit, not the maker's model. */
  geometry: PrimitiveFeature;
  /** Where a wire can end on this part. Motors and electronics have them; screws, nuts and bearings do not. */
  connectors?: LibraryConnector[];
  color: string;
  ratings: Rating[];
  price: Price | null;
  mass: Mass | null;
  /** A motor with its gearbox built in: the reduction inside it, which its ratings already include and its mass carries. */
  internalRatio?: number;
  /** What a stock length of tube weighs per metre, g/m. */
  massPerMetreG?: number;
  /** A cell or a pack: its electrical figures, so that a design can add up voltage, charge and energy. */
  battery?: Battery;
  sourceIds: string[];
}
/** What a cell or a pack of cells holds. Energy is nominal voltage times typical capacity. */
export interface Battery {
  /** Cells in series and in parallel; a cell is 1 and 1. */
  series: number;
  parallel: number;
  nominalV: number;
  /** Typical capacity of the whole pack, and the least the cell's maker guarantees, Ah. */
  capacityAh: number;
  minCapacityAh: number;
  energyWh: number;
}

export const sources: Source[] = [...data.sources.map(({ id, issuingBody, identifier, title, url, retrievedOn, summary }) =>
  ({ id, issuingBody, identifier, title, url, retrievedOn, summary })), ...componentSources];
export const sourceById = (id: string): Source => {
  const source = sources.find(item => item.id === id);
  if (!source) throw Error(`The library names a missing source: ${id}.`);
  return source;
};

interface PriceData { amountUsd: number; note: string; retrievedOn: string; sourceId: string | null; url?: string }
const price = (value: PriceData | null): Price | null => value && {
  amountUsd: value.amountUsd, note: value.note, retrievedOn: value.retrievedOn,
  url: value.sourceId ? sourceById(value.sourceId).url : value.url!,
};

/** A size table keyed by length; a length with no published figure has no key. */
const bySize = <T,>(table: object): Partial<Record<string, T>> => table as Partial<Record<string, T>>;

/** A pack listing, priced per piece. */
const packPrice = (pack: { packUsd: number; url: string } | undefined, packQuantity: number, { note, retrievedOn }: { note: string; retrievedOn: string }): Price | null => pack ? {
  amountUsd: Math.round(pack.packUsd / packQuantity * 1e6) / 1e6,
  note: `Pack of ${packQuantity.toLocaleString('en-US')} at ${usd(pack.packUsd)}. ${note}`,
  retrievedOn, url: pack.url,
} : null;

const massOf = (g: number | undefined, sourceId: string, note?: string): Mass | null =>
  g === undefined ? null : { g, sourceId, ...note ? { note } : {} };

/** The sources an item's figures come from, its mass and price included. */
const withSources = (item: Omit<LibraryItem, 'facts'> & { facts: [string, string][] }, priceSourceId?: string): LibraryItem => ({
  ...item,
  facts: item.mass ? [...item.facts, ['Mass', `${item.mass.g.toLocaleString('en-US', { maximumFractionDigits: 2 })} g`]] : item.facts,
  sourceIds: [...new Set([...item.sourceIds, ...item.mass ? [item.mass.sourceId] : [], ...item.price && priceSourceId ? [priceSourceId] : []])],
});

const STEEL = '#9aa7b5', BEARING = '#7d8a9b', CABLE = '#b4540a', MOTOR = '#465365';
const stack = (baseMm: number, ...sections: [shape: 'circle' | 'hexagon' | 'square', sizeMm: number, lengthMm: number, boreMm?: number][]): PrimitiveFeature =>
  ({ kind: 'stack', baseMm, sections: sections.map(([shape, sizeMm, lengthMm, boreMm]) => ({ shape, sizeMm, boreMm: boreMm ?? null, lengthMm })) });
const diameterOf = (thread: string) => Number(thread.slice(1));
const newtons = (value: number) => Math.round(value);

function screws(): LibraryItem[] {
  const { version, standard, propertyClass, tensileStrengthMpa, shearFactor, sourceIds, massSourceId, priceSource, sizes } = data.screws;
  return sizes.flatMap(size => size.lengthsMm.map((lengthMm): LibraryItem => withSources({
    itemId: `iso4762-${size.thread.toLowerCase()}x${lengthMm}-${propertyClass}`,
    version, category: 'screw',
    name: `${size.thread} × ${lengthMm} socket head cap screw, class ${propertyClass}`,
    designation: `${standard} ${size.thread} × ${lengthMm} ${propertyClass}`,
    thread: size.thread, lengthMm,
    facts: [
      ['Thread', `${size.thread} × ${size.pitchMm} mm`], ['Length under head', `${lengthMm} mm`],
      ['Head', `Ø${size.headDiameterMm} × ${size.headHeightMm} mm`], ['Hex socket', `${size.socketMm} mm`],
      ['Stress area', `${size.stressAreaMm2} mm²`],
    ],
    // Origin under the head: the screw is placed on the face it clamps.
    geometry: stack(-lengthMm, ['circle', diameterOf(size.thread), lengthMm], ['circle', size.headDiameterMm, size.headHeightMm]),
    color: STEEL,
    ratings: [
      { quantity: 'axialN', limit: size.proofLoadN, label: 'Proof load (tension)', basis: `Published proof load for property class ${propertyClass}: the load the screw carries without permanent stretch.`, sourceId: 'optimas-proof-load' },
      { quantity: 'shearN', limit: newtons(shearFactor * tensileStrengthMpa * size.stressAreaMm2), label: 'Shear, estimated', basis: `Estimate worked out here: ${shearFactor} × ${tensileStrengthMpa} MPa tensile strength × stress area, with the threads in the shear plane.`, sourceId: 'fastenal-mechanical', derived: true },
    ],
    price: packPrice(bySize<{ packUsd: number; url: string }>(size.price)[lengthMm], priceSource.packQuantity, priceSource),
    mass: massOf(bySize<number>(size.massG)[lengthMm], massSourceId),
    sourceIds,
  }, priceSource.sourceId)));
}

function nuts(): LibraryItem[] {
  const { version, standard, propertyClass, sourceIds, proofLoadSourceId, massSourceId, sizes } = data.nuts;
  return sizes.map((size): LibraryItem => withSources({
    itemId: `iso4032-${size.thread.toLowerCase()}-${propertyClass}`,
    version, category: 'nut',
    name: `${size.thread} hex nut, class ${propertyClass}`,
    designation: `${standard} ${size.thread} ${propertyClass}`,
    thread: size.thread, lengthMm: size.heightMm,
    facts: [['Across flats', `${size.acrossFlatsMm} mm`], ['Height', `${size.heightMm} mm`]],
    geometry: stack(0, ['hexagon', size.acrossFlatsMm, size.heightMm, diameterOf(size.thread)]),
    color: STEEL,
    ratings: size.proofLoadN === null ? [] : [
      { quantity: 'axialN', limit: size.proofLoadN, label: 'Proof load', basis: `Published proof load of a class ${propertyClass} coarse thread nut.`, sourceId: proofLoadSourceId },
    ],
    price: price(size.price),
    mass: massOf(size.massG, massSourceId),
    sourceIds: size.proofLoadN === null ? sourceIds : [...sourceIds, proofLoadSourceId],
  }));
}

function washers(): LibraryItem[] {
  const { version, standard, sourceIds, massSourceId, massNote, priceSource, sizes } = data.washers;
  return sizes.map((size): LibraryItem => withSources({
    itemId: `iso7089-${size.thread.toLowerCase()}`,
    version, category: 'washer',
    name: `${size.thread} plain washer`,
    designation: `${standard} ${size.thread}`,
    thread: size.thread, lengthMm: size.thicknessMm,
    facts: [['Hole', `Ø${size.holeMm} mm`], ['Outside', `Ø${size.outerMm} mm`], ['Thickness', `${size.thicknessMm} mm`]],
    geometry: stack(0, ['circle', size.outerMm, size.thicknessMm, size.holeMm]),
    color: STEEL,
    ratings: [],
    price: packPrice(size.price, size.price.packQuantity, priceSource),
    mass: massOf(size.massG, massSourceId, massNote),
    sourceIds,
  }, priceSource.sourceId));
}

/** The pins the browser lists, in each type's first steel; a hole or a pin part reaches every size in the table. */
const listedPinItems = (): LibraryItem[] => pinTypeIds.flatMap(type => listedPins[type].map(size => {
  const [diameterMm, lengthMm] = size.split('x').map(Number);
  return standardItem(pinItemId({ component: 'pin', type, diameterMm, lengthMm, grade: pinTypes[type].grades[0] }))!;
}));

/** The inserts, rivets, springs and couplings the browser lists: every insert, and the common sizes of the rest.
 * A hole or a part made for one reaches every size in its table. */
const listedFittingItems = (): LibraryItem[] => [
  ...insertThreads.flatMap(thread => insertLengths(thread).map((lengthMm): FittingReference => ({ component: 'insert', thread, lengthMm }))),
  ...([[3, 8], [4, 10], [4, 12], [4.8, 12]] as const).map(([diameterMm, lengthMm]): FittingReference => ({ component: 'rivet', diameterMm, lengthMm, strengthClass: 'L' })),
  ...([['light', 16, 38], ['medium', 16, 38], ['heavy', 16, 38], ['medium', 20, 51]] as const).map(([series, holeMm, lengthMm]): FittingReference => ({ component: 'spring', series, holeMm, lengthMm })),
  ...([[19.1, 5, 5], [19.1, 5, 8], [19.1, 8, 8], [25.4, 8, 10]] as const).map(([sizeMm, boreMm, matingBoreMm]): FittingReference => ({ component: 'coupling', sizeMm, boreMm, matingBoreMm, spider: '92Y' })),
].map(reference => standardItem(fittingItemId(reference))!);

function bearings(): LibraryItem[] {
  return data.bearings.map((bearing): LibraryItem => withSources({
    itemId: bearing.itemId, version: bearing.version, category: 'bearing',
    name: `${bearing.designation} deep groove ball bearing`,
    designation: bearing.designation,
    facts: [
      ['Bore', `${bearing.boreMm} mm`], ['Outside', `${bearing.outerMm} mm`], ['Width', `${bearing.widthMm} mm`],
      ['Dynamic load rating C', `${bearing.dynamicLoadN.toLocaleString('en-US')} N`],
    ],
    geometry: stack(0, ['circle', bearing.outerMm, bearing.widthMm, bearing.boreMm]),
    color: BEARING,
    ratings: [
      { quantity: 'radialN', limit: bearing.staticLoadN, label: 'Static radial rating C0', basis: 'Basic static load rating. Service life under a turning load depends on the dynamic rating and is not checked.', sourceId: bearing.sourceId },
      { quantity: 'speedRpm', limit: bearing.limitingSpeedRpm, label: 'Limiting speed', basis: 'Catalog limiting speed with grease.', sourceId: bearing.sourceId },
    ],
    price: price(bearing.price),
    mass: massOf(bearing.massG, bearing.massSourceId),
    sourceIds: [bearing.sourceId],
  }));
}

/** Cord and wire rope sold by the length, for the tendons of a layout: chosen there, not placed as a part. */
function cables(): LibraryItem[] {
  return data.cables.map((cable): LibraryItem => withSources({
    itemId: cable.itemId, version: cable.version, category: 'cable',
    name: cable.name, designation: cable.designation,
    cable: { construction: cable.construction as CableConstruction, diameterMm: cable.diameterMm },
    facts: cable.facts as [string, string][],
    // A short piece, to show what it is; a layout sets how long it has to be.
    geometry: stack(0, ['circle', cable.diameterMm, 40]),
    color: CABLE,
    ratings: [{ role: 'breaking-strength', quantity: 'axialN', limit: cable.breakingN, label: 'Minimum breaking strength', basis: cable.basis, sourceId: cable.sourceIds[0]! }],
    price: null,
    mass: null,
    sourceIds: cable.sourceIds,
  }));
}

interface EnvelopeData { kind: string; body?: string; faceMm?: number; lengthMm?: number; sizeMm?: number[]; shaftMm?: number; shaftLengthMm?: number | null }
/** A motor with its mounting face at the origin and its shaft along +Z; a servo is a box. */
function motorGeometry({ kind, body, faceMm, lengthMm, sizeMm, shaftMm, shaftLengthMm }: EnvelopeData): PrimitiveFeature {
  if (kind === 'box') return { kind: 'box', size: sizeMm as [number, number, number] };
  const shape = body === 'square' ? 'square' : 'circle';
  return shaftLengthMm
    ? stack(-lengthMm!, [shape, faceMm!, lengthMm!], ['circle', shaftMm!, shaftLengthMm])
    : stack(-lengthMm!, [shape, faceMm!, lengthMm!]);
}

interface LeadsData {
  exit: 'rear' | 'end';
  connectors: { id: string; name: string; connector: string; pins: string[]; pinNotes?: string[]; pinRoles?: Record<string, string>; pinout: string; basis: string; sourceId: string; offsetMm?: [number, number] }[];
}
const round1 = (value: number) => Math.round(value * 10) / 10 || 0;
/** Where the leads leave the body. A motor with a shaft has them at the back, on its axis;
 * a servo, a box with the shaft on top, has them low on the short end. Both are placed from
 * the envelope, not taken from a maker's drawing, and say so. */
function leadExit(envelope: EnvelopeData, exit: LeadsData['exit'], [dx, dy]: [number, number]): Pick<LibraryConnector, 'atMm' | 'directionAxis'> {
  const [width, , height] = envelope.kind === 'box' ? envelope.sizeMm! : [0, 0, envelope.lengthMm!];
  // A box is centred on the origin; a motor body runs back from its mounting face.
  const back = envelope.kind === 'box' ? -height / 2 : -height;
  if (exit === 'end') return { atMm: [round1(-width / 2), round1(dy), round1(-height / 4)], directionAxis: [-1, 0, 0] };
  return { atMm: [round1(dx), round1(dy), round1(back)], directionAxis: [0, 0, -1] };
}

function connectorsOf(envelope: EnvelopeData, leads: LeadsData | undefined): LibraryConnector[] | undefined {
  return leads?.connectors.map(({ offsetMm, pinout, ...connector }) => ({
    ...connector, pinout: pinout as LibraryConnector['pinout'], ...leadExit(envelope, leads.exit, offsetMm ?? [0, 0]),
  }));
}

function motors(): LibraryItem[] {
  return data.motors.map((motor): LibraryItem => {
    const envelope = motor.envelope as EnvelopeData;
    const connectors = connectorsOf(envelope, (motor as { leads?: LeadsData }).leads);
    return withSources({
      itemId: motor.itemId, version: motor.version, category: 'motor', kind: motor.kind as MotorKind,
      name: motor.name, designation: motor.designation, frame: motor.frame,
      facts: [
        ['Envelope', envelope.kind === 'box' ? `${envelope.sizeMm!.join(' × ')} mm` : `${envelope.body === 'square' ? '' : 'Ø'}${envelope.faceMm} mm face, ${envelope.lengthMm} mm long`],
        ...motor.facts as [string, string][],
      ],
      geometry: motorGeometry(envelope),
      ...connectors ? { connectors } : {},
      color: MOTOR,
      ratings: motor.ratings as Rating[],
      price: price(motor.price),
      mass: massOf(motor.massG, motor.massSourceId),
      ...(motor as { internalRatio?: number }).internalRatio ? { internalRatio: (motor as { internalRatio?: number }).internalRatio } : {},
      sourceIds: [...new Set([...motor.sourceIds, ...connectors?.map(connector => connector.sourceId) ?? []])],
    });
  });
}

type Envelope = { kind: 'box'; sizeMm: number[]; note?: string } | { kind: 'stack'; baseMm: number; sections: [shape: 'circle' | 'hexagon' | 'square', sizeMm: number, lengthMm: number, boreMm?: number][]; note?: string };
/** A part recorded as an envelope with its facts, mass and price. */
interface EnvelopePartData {
  itemId: string; version: string; category: string; name: string; designation: string;
  massG: number | null; massSourceId: string | null; massNote?: string; massPerMetreG?: number;
  envelope: Envelope;
  facts: [string, string][];
  sourceIds: string[];
  price: PriceData | null;
}
interface ElectronicsData extends EnvelopePartData {
  ratings: Rating[];
  connectors: (Omit<LibraryConnector, 'pinout' | 'atMm' | 'directionAxis'> & { pinout: string; atMm: number[]; directionAxis: number[] })[];
}
const BOARD = '#2f6b57', SUPPLY = '#8d98a6', SWITCH = '#3b4656', STOP = '#c0392b', FUSE = '#d4a017', RELAY = '#2b4a7a';
const electronicsColor: Record<ElectronicsCategory, string> = {
  controller: BOARD, driver: BOARD, supply: SUPPLY, converter: BOARD, estop: STOP, relay: RELAY, 'limit-switch': SWITCH, fuse: FUSE, sensor: BOARD,
};
const vec3 = (values: number[]): Vec3 => [values[0], values[1], values[2]];
const sizeText = (sizeMm: number[]) => `${sizeMm.join(' × ')} mm`;
const envelopeGeometry = (envelope: Envelope): PrimitiveFeature => envelope.kind === 'box'
  ? { kind: 'box', size: vec3(envelope.sizeMm) }
  : stack(envelope.baseMm, ...envelope.sections);
const envelopeFacts = (envelope: Envelope): [string, string][] => [
  ['Envelope', envelope.kind === 'box' ? sizeText(envelope.sizeMm) : envelope.sections.map(([shape, size, length]) => `${shape === 'circle' ? 'Ø' : ''}${size}${shape === 'square' ? ' square' : ''} × ${length} mm`).join(', then ')],
  ...envelope.note ? [['Envelope basis', envelope.note] as [string, string]] : [],
];

/** Boards, supplies, switches and protection. Each carries its connectors, with the pins the maker's own page or drawing
 * gives, and a simplified envelope: a box centred on the origin, or a panel part drawn from its mounting plane. */
function electronics(): LibraryItem[] {
  return (data.electronics as unknown as ElectronicsData[]).map((part): LibraryItem => {
    const category = part.category as ElectronicsCategory;
    return withSources({
      itemId: part.itemId, version: part.version, category,
      name: part.name, designation: part.designation,
      facts: [...envelopeFacts(part.envelope), ...part.facts],
      geometry: envelopeGeometry(part.envelope),
      connectors: part.connectors.map((connector): LibraryConnector => ({
        ...connector, pinout: connector.pinout as LibraryConnector['pinout'], atMm: vec3(connector.atMm), directionAxis: vec3(connector.directionAxis),
      })),
      color: electronicsColor[category],
      ratings: part.ratings,
      price: price(part.price),
      mass: part.massG === null ? null : massOf(part.massG, part.massSourceId!),
      sourceIds: [...new Set([...part.sourceIds, ...part.connectors.map(connector => connector.sourceId)])],
    });
  });
}

const hardwareColor: Record<HardwareCategory, string> = { extrusion: '#b9c0c8', plunger: '#3b4656', phone: '#1f2733', tube: '#20242b', 'constant-force': '#9aa4b1', buckle: '#2b2f36' };

/** Frame stock, ball plungers, constant-force springs, buckles and phones: what a stand, a rig or a worn assist is built from and holds, with nothing rated. */
function hardware(): LibraryItem[] {
  return (data.hardware as unknown as EnvelopePartData[]).map((part): LibraryItem => {
    const category = part.category as HardwareCategory;
    return withSources({
      itemId: part.itemId, version: part.version, category,
      name: part.name, designation: part.designation,
      facts: [...envelopeFacts(part.envelope), ...part.facts],
      geometry: envelopeGeometry(part.envelope),
      color: hardwareColor[category],
      ratings: [],
      price: price(part.price),
      mass: part.massG === null ? null : massOf(part.massG, part.massSourceId!, part.massNote),
      ...part.massPerMetreG ? { massPerMetreG: part.massPerMetreG } : {},
      sourceIds: part.sourceIds,
    });
  });
}

interface CellData extends EnvelopePartData {
  battery: { nominalV: number; capacityAh: number; minCapacityAh: number };
  ratings: Rating[];
}
/** A battery cell, with its voltage, charge and current limits as published, and the capacity a pack adds up. */
function cells(): LibraryItem[] {
  return (data.cells as unknown as CellData[]).map((part): LibraryItem => withSources({
    itemId: part.itemId, version: part.version, category: 'cell',
    name: part.name, designation: part.designation,
    facts: [...envelopeFacts(part.envelope), ...part.facts],
    geometry: envelopeGeometry(part.envelope),
    color: '#1f5fa8',
    ratings: part.ratings,
    price: price(part.price),
    mass: massOf(part.massG ?? undefined, part.massSourceId!, part.massNote),
    battery: { series: 1, parallel: 1, ...part.battery, energyWh: Math.round(part.battery.nominalV * part.battery.capacityAh * 10) / 10 },
    sourceIds: part.sourceIds,
  }));
}

/** The packs the library lists, each made from a listed cell. */
const LISTED_PACKS: readonly (readonly [cellId: string, series: number, parallel: number])[] = [['cell-molicel-inr21700-p45b', 8, 1]];
function listedPacks(cellItems: readonly LibraryItem[]): LibraryItem[] {
  return LISTED_PACKS.flatMap(([cellId, series, parallel]) => {
    const pack = packItem(cellItems.find(cell => cell.itemId === cellId)!, series, parallel);
    return pack ? [pack] : [];
  });
}

const cellItems = cells();
export const items: readonly LibraryItem[] = [...screws(), ...nuts(), ...washers(), ...listedPinItems(), ...listedFittingItems(), ...bearings(), ...cables(), ...motors(), ...cellItems, ...listedPacks(cellItems), ...electronics(), ...hardware()];
const byId = new Map(items.map(item => [item.itemId, item]));

/** A hobby servo: a motor with a signal pin. A version that predates the recorded kind is told by its id. */
export const isServo = (item: LibraryItem | undefined): item is LibraryItem =>
  item?.category === 'motor' && (item.kind ? item.kind === 'servo' : item.itemId.startsWith('servo-'));

/** A listed part, or a screw, nut or washer of a size the tables of `standards.ts` hold. */
export const itemById = (itemId: string): LibraryItem | undefined => byId.get(itemId) ?? standardItem(itemId);
