/* Standard parallel keys (DIN 6885, ASME B17.1) and retaining rings for shafts (DIN 471) and bores (DIN 472): what a
 * shaft's diameter makes of a referenced key or ring. A feature stores only the reference; the key
 * section, keyseat depths, groove and published load capacities all come from the cited table that the
 * screws are in. See docs/shafts.md. */
import data from '../../data/standard-components.seed.json';
import type { Span } from '../kernel/types';
import type { KeyReference, KeySteel, KeyStandard, RingReference } from '../precision/documents';

const INCH_MM = 25.4;
/** What a shaft's standard parts are, in the bill of materials and when buying them. */
export type ShaftPartKind = 'key' | 'retaining-ring';
export const shaftPartLabels: Record<ShaftPartKind, string> = { key: 'Parallel keys', 'retaining-ring': 'Retaining rings' };

/** Diameters are exact numbers from sketches and the kernel: this takes up only rounding. */
const SAME_MM = 0.01;
const round = (value: number, places = 4) => Math.round(value * 10 ** places) / 10 ** places;
const mm = (value: number) => Number(value.toFixed(3));

interface MetricKey { over: number; upTo: number; width: number; height: number; shaftDepth: number; hubDepth: number; lengthRange: number[] }
interface InchKey { over: number; upTo: number; width: number }
const metric = data.shaftKeys.din6885;
const inch = data.shaftKeys['asme-b17.1'];

export const keyStandardNames: Record<KeyStandard, string> = { din6885: metric.standard, 'asme-b17.1': inch.standard };
export const keyStandards = Object.keys(keyStandardNames) as KeyStandard[];
/** Every length the standard makes keys in; none where they are cut from stock. */
export const keyLengthsMm = (standard: KeyStandard): number[] => standard === 'din6885' ? metric.lengthsMm : [];
export const keySourceId = (standard: KeyStandard): string => data.shaftKeys[standard].sourceId;

export const shearYield = data.shearYield;

/** A shaft or bore as messages write it: `20 mm`. */
const across = (diameterMm: number) => `${mm(diameterMm)} mm`;

/** A key as it sits on a shaft or in a bore of one diameter. */
export interface KeySeat {
  widthMm: number;
  heightMm: number;
  /** The radius of the keyseat floor in the shaft, and in the hub. */
  shaftFloorMm: number;
  hubFloorMm: number;
  /** How much of the key's height presses on the side of each keyseat. */
  shaftContactMm: number;
  hubContactMm: number;
  /** The depth the standard tables, for the shaft and the hub. */
  shaftDepthMm: number;
  hubDepthMm: number;
  /** The lengths the standard makes this section in; absent where keys are cut from stock. */
  lengthsMm?: number[];
}

/** The key the standard puts on this diameter, or undefined where it has none. */
export function keySeat(standard: KeyStandard, diameterMm: number): KeySeat | undefined {
  const radius = diameterMm / 2;
  // The bore or shaft surface at the sides of a slot of this width lies this far out.
  const sideAt = (widthMm: number) => Math.sqrt(Math.max(0, radius ** 2 - (widthMm / 2) ** 2));
  if (standard === 'din6885') {
    const row = (metric.sizes as MetricKey[]).find(size => diameterMm > size.over + SAME_MM && diameterMm <= size.upTo + SAME_MM);
    if (!row) return undefined;
    const { width, height, shaftDepth, hubDepth } = row;
    return {
      widthMm: width, heightMm: height, shaftDepthMm: shaftDepth, hubDepthMm: hubDepth,
      shaftFloorMm: radius - shaftDepth, hubFloorMm: radius + hubDepth,
      shaftContactMm: shaftDepth - (radius - sideAt(width)), hubContactMm: height - shaftDepth,
      lengthsMm: metric.lengthsMm.filter(length => length >= row.lengthRange[0] && length <= row.lengthRange[1]),
    };
  }
  const row = (inch.sizes as InchKey[]).find(size => diameterMm > size.over * INCH_MM + SAME_MM && diameterMm <= size.upTo * INCH_MM + SAME_MM);
  if (!row) return undefined;
  const width = round(row.width * INCH_MM), half = round(width / 2), clearance = round(inch.hubClearanceIn * INCH_MM);
  return {
    widthMm: width, heightMm: width, shaftDepthMm: half, hubDepthMm: round(half + clearance),
    shaftFloorMm: sideAt(width) - half, hubFloorMm: sideAt(width) + half + clearance,
    shaftContactMm: half, hubContactMm: half,
  };
}

const diameterRange = (standard: KeyStandard): string => {
  const sizes = data.shaftKeys[standard].sizes, first = sizes[0].over, last = sizes.at(-1)!.upTo;
  return standard === 'din6885' ? `over ${first} mm up to ${last} mm` : `over ${first} in up to ${last} in`;
};
/** Why the standard has no key here. */
export const keyProblem = (standard: KeyStandard, diameterMm: number): string | null => keySeat(standard, diameterMm)
  ? null : `${keyStandardNames[standard]} has no key for a ${across(diameterMm)} diameter: its keys are for ${diameterRange(standard)}.`;

/** Where a key lies: on a shaft it starts `atMm` along `material`, the stretches the round surface is in. */
export interface KeyPlace { internal: boolean; atMm: number; material: Span[] }
/** The key's length that carries load: its straight part, where it lies on material. A bore does not say where
 * along it the key sits, so there it is taken to sit where the most of it bears. */
export function bearingLengthMm({ form, lengthMm }: Pick<KeyReference, 'form' | 'lengthMm'>, widthMm: number, { internal, atMm, material }: KeyPlace): number {
  const end = form === 'A' ? widthMm / 2 : 0, straight = Math.max(0, lengthMm - 2 * end);
  const from = (start: number) => material.reduce((sum, span) => sum + Math.max(0, Math.min(span.toMm, start + straight) - Math.max(span.fromMm, start)), 0);
  return internal ? Math.max(0, ...material.flatMap(span => [from(span.fromMm), from(span.toMm - straight)])) : from(atMm + end);
}

export const keySteels = data.keySteels as unknown as Record<KeySteel, { label: string; sourceId: string; yieldByThicknessMm: number[][] }>;
export const keySteelIds = Object.keys(data.keySteels) as KeySteel[];
/** The published yield strength of cold drawn key stock of this height. */
export function keyYieldMpa(grade: KeySteel, heightMm: number): number {
  const bands = keySteels[grade].yieldByThicknessMm;
  return (bands.find(([upTo]) => heightMm <= upTo) ?? bands.at(-1)!)[1];
}

/** "6 × 6 × 25 parallel key, DIN 6885 form A". */
export function keyName(reference: Pick<KeyReference, 'standard' | 'form' | 'lengthMm'>, seat: Pick<KeySeat, 'widthMm' | 'heightMm'> | undefined): string {
  const size = (value: number) => reference.standard === 'din6885' ? `${mm(value)}` : `${round(value / INCH_MM, 5)}`;
  const unit = reference.standard === 'din6885' ? '' : ' in';
  const section = seat ? `${size(seat.widthMm)} × ${size(seat.heightMm)} × ${size(reference.lengthMm)}${unit} parallel key` : `Parallel key, ${mm(reference.lengthMm)} mm long`;
  return `${section}, ${keyStandardNames[reference.standard]} form ${reference.form}`;
}

/** A ring and its groove on a shaft (DIN 471) or in a bore (DIN 472) of one diameter. Loads are the standard's, with no safety factor. */
export interface RingSize {
  diameterMm: number;
  ringThicknessMm: number;
  grooveDiameterMm: number;
  grooveWidthMm: number;
  /** The least material between the groove and the shaft's end. */
  edgeMarginMm: number;
  /** What the groove wall takes where the shaft yields at `grooveYieldMpa`; it goes as the yield strength. */
  grooveLoadN: number;
  /** What the ring takes against a sharp-edged abutment, and against one chamfered `chamferMm`. */
  ringLoadN: number;
  chamferMm: number;
  ringLoadChamferedN: number;
}
/** DIN 471 rings go round a shaft, DIN 472 rings into a bore. */
export type RingStandard = RingReference['standard'];
export const ringStandardNames: Record<RingStandard, string> = { din471: data.retainingRings.din471.standard, din472: data.retainingRings.din472.standard };
export const ringStandardFor = (internal: boolean): RingStandard => internal ? 'din472' : 'din471';
export const ringSourceIdOf = (standard: RingStandard): string => data.retainingRings[standard].sourceId;
export const grooveYieldMpa = data.retainingRings.din471.grooveYieldMpa;
const ringsOf = (standard: RingStandard): RingSize[] => Object.entries(data.retainingRings[standard].sizes as unknown as Record<string, number[]>)
  .map(([diameter, [ringThicknessMm, grooveDiameterMm, grooveWidthMm, edgeMarginMm, grooveLoadKn, ringLoadKn, chamferMm, chamferedKn]]) => ({
    diameterMm: Number(diameter), ringThicknessMm, grooveDiameterMm, grooveWidthMm, edgeMarginMm,
    grooveLoadN: round(grooveLoadKn * 1000, 1), ringLoadN: round(ringLoadKn * 1000, 1), chamferMm, ringLoadChamferedN: round(chamferedKn * 1000, 1),
  })).sort((a, b) => a.diameterMm - b.diameterMm);
const rings: Record<RingStandard, RingSize[]> = { din471: ringsOf('din471'), din472: ringsOf('din472') };
const diametersOf = (standard: RingStandard): number[] => rings[standard].map(ring => ring.diameterMm);
/** The shaft diameters DIN 471 has a ring for. */
export const ringDiametersMm = diametersOf('din471');
export const ringMarginsMm = [...rings.din471, ...rings.din472].map(ring => ring.edgeMarginMm);
export const ringSize = (diameterMm: number, standard: RingStandard = 'din471'): RingSize | undefined =>
  rings[standard].find(ring => Math.abs(ring.diameterMm - diameterMm) <= SAME_MM);
/** Why the standard has no ring here. */
export function ringProblem(diameterMm: number, standard: RingStandard = 'din471'): string | null {
  if (ringSize(diameterMm, standard)) return null;
  const sizes = diametersOf(standard), below = sizes.filter(size => size < diameterMm).at(-1), above = sizes.find(size => size > diameterMm);
  const near = [below, above].filter(size => size !== undefined).map(size => `${size} mm`).join(' and ');
  return `${ringStandardNames[standard]} has no ring for a ${across(diameterMm)} ${standard === 'din472' ? 'bore' : 'shaft'} in this table. The nearest ${near.includes(' and ') ? 'sizes are' : 'size is'} ${near}.`;
}
/** "DIN 471 - 20 × 1.2 retaining ring", as the standard writes it: shaft or bore diameter by ring thickness. */
export const ringName = (diameterMm: number, standard: RingStandard = 'din471'): string => {
  const ring = ringSize(diameterMm, standard), name = ringStandardNames[standard];
  return ring ? `${name} - ${ring.diameterMm} × ${ring.ringThicknessMm} retaining ring` : `${name} retaining ring`;
};
