/* The outline of a standard part, read from its own geometry: the prisms it is built of,
 * stacked along its axis. A picture of the part is drawn from this, never from a maker's
 * photograph, so it shows what the workspace inserts and nothing more. */
import type { LibraryItem } from './catalog';

export type SlabShape = 'circle' | 'hexagon' | 'square' | 'box';
/** One prism, from `z0` to `z1` along the axis. */
export interface Slab {
  shape: SlabShape;
  /** A circle's diameter, a hexagon's width across flats, a square's or box's width. */
  sizeMm: number;
  /** What it measures across, in the other direction of the end view. */
  depthMm: number;
  /** How wide it looks from the side. A hexagon is drawn with corners to the side, so it is wider than its flats. */
  widthMm: number;
  boreMm: number | null;
  /** The diameter at the lower end of a cone, which widens to `sizeMm`. */
  fromMm?: number;
  z0: number;
  z1: number;
}
export interface Outline {
  /** Lowest first. The highest is the end nearest a viewer looking down the axis. */
  slabs: Slab[];
  /** The hexagon socket in a screw's head, across flats. */
  socketMm?: number;
  /** The view that tells the part apart: a washer or nut from its face, a screw, pin or motor from its side. */
  primary: 'side' | 'end';
}

const ACROSS_CORNERS = 2 / Math.sqrt(3);

export function outlineOf(item: LibraryItem): Outline {
  const { geometry } = item;
  const socket = item.facts.find(([label]) => label === 'Hex socket')?.[1].match(/[\d.]+/)?.[0];
  const primary = ['screw', 'pin', 'insert', 'rivet', 'spring', 'coupling', 'motor', 'estop', 'plunger', 'constant-force'].includes(item.category) ? 'side' : 'end';
  const socketMm = socket ? Number(socket) : undefined;
  if (geometry.kind === 'box') {
    const [x, y, z] = geometry.size;
    return { slabs: [{ shape: 'box', sizeMm: x, depthMm: y, widthMm: x, boreMm: null, z0: 0, z1: z }], primary };
  }
  if (geometry.kind !== 'stack') throw Error(`${item.itemId} has no outline: its geometry is a ${geometry.kind}.`);
  let z = geometry.baseMm;
  const slabs = geometry.sections.map((section): Slab => {
    const slab: Slab = {
      shape: section.shape, sizeMm: section.sizeMm, depthMm: section.sizeMm,
      widthMm: section.shape === 'hexagon' ? section.sizeMm * ACROSS_CORNERS : section.sizeMm,
      boreMm: section.boreMm, z0: z, z1: z + section.lengthMm, ...section.fromSizeMm !== undefined && { fromMm: section.fromSizeMm },
    };
    z = slab.z1;
    return slab;
  });
  return { slabs, primary, ...socketMm ? { socketMm } : {} };
}

/** The part in words, for a person who cannot see the picture. */
export function describeOutline(item: LibraryItem, text: (mm: number) => string): string {
  // A cable is drawn as a short piece: only how thick it is means anything.
  if (item.cable) return `Simplified outline of ${item.name}: Ø${text(item.cable.diameterMm)}, cut to whatever length is needed.`;
  const parts = outlineOf(item).slabs.map(slab => {
    const across = slab.fromMm !== undefined ? `a countersunk head widening from Ø${text(slab.fromMm)} to Ø${text(slab.sizeMm)}`
      : slab.shape === 'hexagon' ? `${text(slab.sizeMm)} across flats`
      : slab.shape === 'circle' ? `Ø${text(slab.sizeMm)}`
        : slab.shape === 'box' ? `${text(slab.sizeMm)} × ${text(slab.depthMm)}` : `${text(slab.sizeMm)} square`;
    return `${across}, ${text(slab.z1 - slab.z0)} long${slab.boreMm ? `, with a Ø${text(slab.boreMm)} hole` : ''}`;
  });
  return `Simplified outline of ${item.name}, from the bottom up: ${parts.join('; then ')}.`;
}
