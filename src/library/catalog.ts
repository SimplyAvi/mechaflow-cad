/* The standard-parts library: existing parts with published ratings, so a design can
 * pick one and check it instead of analyzing it. The data is facts from the sources
 * it lists; fastener families are expanded here from their size tables.
 * See docs/standard-parts.md. */
import data from '../../data/standard-parts.seed.json';
import type { PrimitiveFeature } from '../precision/model';

export const LIBRARY_ID = data.libraryId;
export const LIBRARY_TITLE = data.title;
export const LIBRARY_NOTE = data.note;

export type Quantity = 'axialN' | 'shearN' | 'radialN' | 'torqueNm' | 'speedRpm' | 'temperatureC';
export const quantities: Record<Quantity, { label: string; unit: string }> = {
  axialN: { label: 'Axial load', unit: 'N' },
  shearN: { label: 'Shear load', unit: 'N' },
  radialN: { label: 'Radial load', unit: 'N' },
  torqueNm: { label: 'Torque', unit: 'N·m' },
  speedRpm: { label: 'Speed', unit: 'rpm' },
  temperatureC: { label: 'Temperature', unit: '°C' },
};
export interface Rating {
  quantity: Quantity;
  limit: number;
  /** The low end of a range; only temperature has one. */
  min?: number;
  label: string;
  /** Where the figure comes from and what it does not cover. */
  basis: string;
  sourceId: string;
  /** Worked out here from published figures rather than published itself. */
  derived?: boolean;
  /** A stall figure: the part cannot be held there. */
  stall?: boolean;
}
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
export type Category = 'screw' | 'nut' | 'washer' | 'bearing' | 'motor';
export const categoryLabels: Record<Category, string> = { screw: 'Screws', nut: 'Nuts', washer: 'Washers', bearing: 'Bearings', motor: 'Motors' };

export interface LibraryItem {
  itemId: string;
  version: string;
  category: Category;
  name: string;
  designation: string;
  /** M3, M4… for fasteners. */
  thread?: string;
  /** NEMA 17… for motors that have a standard face. */
  frame?: string;
  /** A screw's length under the head, or a washer's or nut's thickness. */
  lengthMm?: number;
  facts: [string, string][];
  /** A simplified envelope: the sizes that matter for fit, not the maker's model. */
  geometry: PrimitiveFeature;
  color: string;
  ratings: Rating[];
  price: Price | null;
  mass: Mass | null;
  sourceIds: string[];
}

export const sources: Source[] = data.sources.map(({ id, issuingBody, identifier, title, url, retrievedOn, summary }) =>
  ({ id, issuingBody, identifier, title, url, retrievedOn, summary }));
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

const STEEL = '#9aa7b5', BEARING = '#7d8a9b', MOTOR = '#465365';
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

interface EnvelopeData { kind: string; body?: string; faceMm?: number; lengthMm?: number; sizeMm?: number[]; shaftMm?: number; shaftLengthMm?: number | null }
/** A motor with its mounting face at the origin and its shaft along +Z; a servo is a box. */
function motorGeometry({ kind, body, faceMm, lengthMm, sizeMm, shaftMm, shaftLengthMm }: EnvelopeData): PrimitiveFeature {
  if (kind === 'box') return { kind: 'box', size: sizeMm as [number, number, number] };
  const shape = body === 'square' ? 'square' : 'circle';
  return shaftLengthMm
    ? stack(-lengthMm!, [shape, faceMm!, lengthMm!], ['circle', shaftMm!, shaftLengthMm])
    : stack(-lengthMm!, [shape, faceMm!, lengthMm!]);
}

function motors(): LibraryItem[] {
  return data.motors.map((motor): LibraryItem => {
    const envelope = motor.envelope as EnvelopeData;
    return withSources({
      itemId: motor.itemId, version: motor.version, category: 'motor',
      name: motor.name, designation: motor.designation, frame: motor.frame,
      facts: [
        ['Envelope', envelope.kind === 'box' ? `${envelope.sizeMm!.join(' × ')} mm` : `${envelope.body === 'square' ? '' : 'Ø'}${envelope.faceMm} mm face, ${envelope.lengthMm} mm long`],
        ...motor.facts as [string, string][],
      ],
      geometry: motorGeometry(envelope),
      color: MOTOR,
      ratings: motor.ratings as Rating[],
      price: price(motor.price),
      mass: massOf(motor.massG, motor.massSourceId),
      sourceIds: motor.sourceIds,
    });
  });
}

export const items: readonly LibraryItem[] = [...screws(), ...nuts(), ...washers(), ...bearings(), ...motors()];
const byId = new Map(items.map(item => [item.itemId, item]));

export const itemById = (itemId: string): LibraryItem | undefined => byId.get(itemId);

/** Every word of the query must appear in the item's name, designation or category. */
export function searchItems(query: string, category: Category | 'all' = 'all'): LibraryItem[] {
  const words = query.toLowerCase().replace(/×/g, 'x').split(/\s+/).filter(Boolean);
  return items.filter(item => {
    if (category !== 'all' && item.category !== category) return false;
    const text = [item.name, item.designation, item.frame ?? '', categoryLabels[item.category], item.thread && item.lengthMm ? `${item.thread}x${item.lengthMm}` : '']
      .join(' ').toLowerCase().replace(/×/g, 'x');
    return words.every(word => text.includes(word));
  });
}
