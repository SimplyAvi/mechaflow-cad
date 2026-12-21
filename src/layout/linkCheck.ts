/* Whether a hollow link is strong enough, and the thinnest wall that is. The link is a beam fixed at the end nearer the
 * ground, bent by everything it carries: the moment is the one the joint there has to hold (see `linkMoment`), the
 * stress is that moment over the section modulus of the tube, and it passes when the stress times the design's safety
 * factor is no more than what the material is rated to. A screening estimate, not a stress analysis. See docs/layout.md. */
import type { AssemblyDocument, HollowSection } from '../precision/documents';
import { updateStandIn } from './edit';
import { isLink, layoutOf, linkLengthMm, standInOf, type Link } from './geometry';
import { bendingStressMpa, linkMaterial, MIN_WALL_MM, strengthOf, thinnestWall, tubeFigures, tubeKg } from './hollow';
import { linkMoment, type LoadContext } from './loads';
import type { Units } from '../units/units';

export interface LinkStrength {
  linkId: string;
  name: string;
  state: 'pass' | 'fail' | 'not-checked';
  why: string;
  /** The line to act on, when one helps. */
  fix?: string;
  /** What was worked out, step by step. */
  steps: string[];
  /** The figures, once there are some: bending moment N·m, stress and rating N/mm², the factor asked and the factor had. */
  figures?: { momentNm: number; stressMpa: number; strengthMpa: number; factor: number; margin: number };
}

const mm = (units: Units, value: number) => units.text('length', value);
const hollowLinks = (assembly: AssemblyDocument): Link[] => layoutOf(assembly).standIns.filter(isLink).filter(item => item.shape.hollow);

/** The hollow links of a layout, which are the ones judged. */
export const hollowLinkIds = (assembly: AssemblyDocument): string[] => hollowLinks(assembly).map(item => item.id);

/** One hollow link against its load. */
export function linkStrength(assembly: AssemblyDocument, linkId: string, context: LoadContext, units: Units): LinkStrength {
  const link = standInOf(layoutOf(assembly), linkId);
  const base = { linkId, name: link?.name ?? 'Link', steps: [] as string[] };
  if (!link || !isLink(link) || !link.shape.hollow) return { ...base, state: 'not-checked', why: 'Only a hollow link is checked for strength.' };
  const { hollow } = link.shape, material = linkMaterial(link), rated = strengthOf(material);
  if (!rated) return { ...base, state: 'not-checked', why: `${material.name} has no strength figure in the material table, so a tube of it cannot be judged.`, fix: 'Choose a material with a strength figure.' };
  const found = linkMoment(assembly, linkId, context);
  if (!found.ok) return { ...base, state: 'not-checked', why: found.why };
  const stressMpa = bendingStressMpa(found.momentNm, hollow), factor = context.safetyFactor, margin = rated.mpa / (stressMpa * factor || Number.EPSILON);
  const section = tubeFigures(hollow);
  const steps = [
    `Bending moment at ${found.rootName}, where ${link.name} is held: ${units.fixed('torque', found.momentNm, { digits: 3 })}${found.cables.length ? `, with ${found.cables.join(', ')} counted` : ''}. The same estimate as the joint there, with the heaviest of the design's own case and a person lifting.`,
    `Section: ${mm(units, hollow.outerMm)} across, ${mm(units, hollow.wallMm)} wall, so ${Number(section.modulusMm3.toFixed(1))} mm³ to bending.`,
    `Stress at the surface: ${Number(stressMpa.toFixed(1))} N/mm². ${material.name} ${rated.basis === 'yield' ? 'yields' : 'breaks'} at ${rated.mpa} N/mm².`,
    `Safety factor asked: ${factor}. Held: ${Number(margin.toFixed(2))}.`,
    'Bending only. The pull of cables along the link, twisting, buckling and the joints and fittings at its ends are not checked.',
    ...found.missing.length ? [`Left out, no mass yet: ${found.missing.join(', ')}.`] : [],
  ];
  const figures = { momentNm: found.momentNm, stressMpa, strengthMpa: rated.mpa, factor, margin };
  const text = `${Number(stressMpa.toFixed(1))} N/mm² against ${rated.mpa} N/mm² at a safety factor of ${factor}`;
  if (margin >= 1) return { ...base, steps, figures, state: found.missing.length ? 'not-checked' : 'pass', why: found.missing.length ? `Holds so far, ${text}, but only what has been weighed is counted.` : `${link.name} holds: ${text}.` };
  return { ...base, steps, figures, state: 'fail', why: `${link.name} is too weak: ${text}.`, fix: `Thicken its wall, or use Lightest wall to find the least that holds.` };
}

export type WallSearch =
  | { ok: true; wallMm: number; wasMm: number; kg: number; wasKg: number; savedKg: number; holdsNow: boolean; hollow: HollowSection }
  | { ok: false; why: string };

/** The thinnest wall, at the tube's own outside diameter and material, that still holds at the design's safety factor,
 * and what it weighs against the wall now. */
export function lightestWall(assembly: AssemblyDocument, linkId: string, context: LoadContext, units: Units): WallSearch {
  const link = standInOf(layoutOf(assembly), linkId);
  if (!link || !isLink(link) || !link.shape.hollow) return { ok: false, why: 'Only a hollow link has a wall to search for.' };
  const { hollow } = link.shape, material = linkMaterial(link), now = linkStrength(assembly, linkId, context, units);
  if (now.state === 'not-checked' && !now.figures) return { ok: false, why: now.why };
  const holds = (wallMm: number): boolean => {
    const moved = linkStrength(updateStandIn(assembly, linkId, { hollow: { outerMm: hollow.outerMm, wallMm } }), linkId, context, units);
    return moved.figures !== undefined && moved.figures.margin >= 1;
  };
  const wallMm = thinnestWall(MIN_WALL_MM, hollow.outerMm / 2, holds);
  if (wallMm === null) return { ok: false, why: `No wall holds on a tube ${mm(units, hollow.outerMm)} across, not even a solid rod of ${material.name}. Use a larger tube or a stronger material.` };
  const lengthMm = linkLengthMm(layoutOf(assembly), link);
  const kg = tubeKg({ outerMm: hollow.outerMm, wallMm }, lengthMm, material.densityKgM3), wasKg = tubeKg(hollow, lengthMm, material.densityKgM3);
  return { ok: true, wallMm, wasMm: hollow.wallMm, kg, wasKg, savedKg: wasKg - kg, holdsNow: now.state !== 'fail', hollow: { outerMm: hollow.outerMm, wallMm } };
}

export { MIN_WALL_MM };
