/* A link drawn as a round tube: what its section weighs and carries, and the thinnest wall that carries a load.
 * The figures are the textbook ones for a thin or thick round tube in bending; nothing here knows about the
 * layout, so the same functions serve the links of a layout and, with their own section, the cuff shell.
 * See docs/layout.md#hollow-links. */
import type { HollowSection, StandIn } from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import type { Link } from './geometry';

/** The thinnest wall the search offers, mm. A thinner tube is not a stock section or a printable one. */
export const MIN_WALL_MM = 0.5;
/** The search offers walls in whole tenths of a millimetre. */
export const WALL_STEP_MM = 0.1;

/** Links are taken to be printed in PLA until a material is chosen for them. */
export const DEFAULT_LINK_MATERIAL_ID = 'mat-pla-generic';

export type MaterialOption = (typeof materialOptions)[number];
export const materialById = (materialId: string | undefined): MaterialOption | undefined =>
  materialOptions.find(item => item.materialId === materialId);

/** The material a link is weighed and checked in: the one chosen, else printed PLA. */
export const linkMaterial = (item: StandIn): MaterialOption =>
  materialById(item.materialId) ?? materialById(DEFAULT_LINK_MATERIAL_ID)!;

/** What a material can be loaded to before it is permanently bent or breaks, MPa, and which figure that is.
 * A brittle one with no yield figure is held to its tensile strength. Null when the table gives neither. */
export function strengthOf(material: MaterialOption): { mpa: number; basis: 'yield' | 'tensile' } | null {
  if (material.yieldStrengthMpa) return { mpa: material.yieldStrengthMpa, basis: 'yield' };
  if (material.tensileStrengthMpa) return { mpa: material.tensileStrengthMpa, basis: 'tensile' };
  return null;
}

export interface TubeFigures {
  boreMm: number;
  /** Cross-section, mm². */
  areaMm2: number;
  /** Second moment of area about a diameter, mm⁴. */
  inertiaMm4: number;
  /** Section modulus, mm³: bending moment in N·mm over this is the stress in N/mm². */
  modulusMm3: number;
}

/** A round tube of this outside diameter and wall. A wall of half the diameter is a solid rod. */
export function tubeFigures({ outerMm, wallMm }: HollowSection): TubeFigures {
  const boreMm = Math.max(0, outerMm - 2 * wallMm);
  const inertiaMm4 = Math.PI / 64 * (outerMm ** 4 - boreMm ** 4);
  return {
    boreMm, areaMm2: Math.PI / 4 * (outerMm ** 2 - boreMm ** 2), inertiaMm4, modulusMm3: inertiaMm4 / (outerMm / 2),
  };
}

/** What a tube of this section, length and density weighs, kg. */
export const tubeKg = (section: HollowSection, lengthMm: number, densityKgM3: number): number =>
  tubeFigures(section).areaMm2 * lengthMm * 1e-9 * densityKgM3;

/** What a link weighs from its size alone, and how that was worked out. A stated mass is not read here. */
export function linkKg(lengthMm: number, item: Link): { kg: number; hollow: boolean; material: MaterialOption } {
  const material = linkMaterial(item), { hollow, widthMm, thicknessMm } = item.shape;
  return hollow
    ? { kg: tubeKg(hollow, lengthMm, material.densityKgM3), hollow: true, material }
    : { kg: lengthMm * widthMm * thicknessMm * 1e-9 * material.densityKgM3, hollow: false, material };
}

/** The stress at the surface of a tube under a bending moment, MPa. */
export const bendingStressMpa = (momentNm: number, section: HollowSection): number => momentNm * 1000 / tubeFigures(section).modulusMm3;

const tenth = (value: number) => Math.round(value * 10) / 10;

/** The thinnest wall from `minMm` to `maxMm`, in whole tenths of a millimetre, for which `passes` holds; or null when not even
 * the thickest passes. `passes` is taken to hold for every wall thicker than the one it first holds for, which is so while the
 * moment does not grow faster than the section does. A thickest wall that is not a whole tenth is tried as itself last. */
export function thinnestWall(minMm: number, maxMm: number, passes: (wallMm: number) => boolean): number | null {
  let low = Math.ceil(minMm / WALL_STEP_MM - 1e-9), high = Math.floor(maxMm / WALL_STEP_MM + 1e-9);
  const at = (step: number) => tenth(step * WALL_STEP_MM);
  if (low > high) return passes(maxMm) ? maxMm : null;
  if (passes(at(low))) return at(low);
  if (!passes(at(high))) return maxMm > at(high) && passes(maxMm) ? maxMm : null;
  // `low` fails and `high` passes.
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (passes(at(middle))) high = middle; else low = middle;
  }
  return at(high);
}
