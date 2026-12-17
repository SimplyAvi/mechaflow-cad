/* How much material an FDM part is made of: a solid shell on every surface and infill inside.
 * One formula for the print estimate (time and cost) and for the part's printed weight, so
 * both say the same about the same part. The shell is the generic profile's, from
 * data/print-processes.seed.json. */

import data from '../../data/print-processes.seed.json';

/** The thickness of the solid skin the slicer lays on every surface, in millimetres. */
export const FDM_SHELL_MM: number = data.processes.fdm.shellMm;
/** The infill share a part gets when FDM printing is chosen for it. */
export const FDM_DEFAULT_INFILL_PERCENT: number = data.processes.fdm.defaultInfillPercent;

/** Material laid for one copy, without support: the shell, and the infill share of what is inside. */
export function filamentMm3(volumeMm3: number, areaMm2: number, infillPercent: number): number {
  const shell = Math.min(volumeMm3, areaMm2 * FDM_SHELL_MM);
  return shell + (volumeMm3 - shell) * infillPercent / 100;
}

/** What a shape weighs, worked out once for everything that shows a weight: the part panel, a decision's
 * figures and the report. Printing is a solid shell with infill inside; anything else is solid. The
 * working is kept as sentences in metric, one step each, for `units.prose` to show in the project's units. */
export interface ShapeWeight {
  kg: number;
  /** What it would weigh solid, the figure beside a printed estimate. */
  solidKg: number;
  /** The infill share of a printed estimate, or null for a solid figure. */
  infillPercent: number | null;
  steps: string[];
}

const figure = (value: number) => Number(value.toPrecision(4));

export function weighShape({ volumeMm3, areaMm2, densityKgM3, infillPercent }: {
  volumeMm3: number; areaMm2: number; densityKgM3: number;
  /** FDM printing at this infill share, or null for a solid part. */
  infillPercent: number | null;
}): ShapeWeight {
  const solidKg = volumeMm3 * 1e-9 * densityKgM3;
  const grams = (kg: number) => figure(kg * 1000);
  const start = [`Volume of the modeled solid: ${figure(volumeMm3)} mm³.`, `Density from the catalog: ${densityKgM3} kg/m³.`];
  if (infillPercent === null) {
    return { kg: solidKg, solidKg, infillPercent, steps: [...start, `Solid mass: ${figure(volumeMm3)} mm³ × ${densityKgM3} kg/m³ = ${grams(solidKg)} g.`] };
  }
  const shell = Math.min(volumeMm3, areaMm2 * FDM_SHELL_MM), inside = volumeMm3 - shell, laid = filamentMm3(volumeMm3, areaMm2, infillPercent);
  const kg = laid * 1e-9 * densityKgM3;
  const same = Math.abs(kg - solidKg) < solidKg * 1e-9;
  return {
    kg, solidKg, infillPercent,
    steps: [
      start[0], `Surface area of the modeled solid: ${figure(areaMm2)} mm².`, start[1],
      `Shell: ${figure(areaMm2)} mm² × ${FDM_SHELL_MM} mm thick = ${figure(shell)} mm³, printed solid.`,
      `Inside the shell: ${figure(inside)} mm³ at ${infillPercent}% infill = ${figure(inside * infillPercent / 100)} mm³.`,
      `Material laid: ${figure(laid)} mm³ × ${densityKgM3} kg/m³ = ${grams(kg)} g, the printed estimate.`,
      same ? 'That is as heavy as solid.' : `If it were solid it would weigh ${grams(solidKg)} g.`,
    ],
  };
}
