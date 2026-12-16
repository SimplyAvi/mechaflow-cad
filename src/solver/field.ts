/* What a result shows on the part: one value per surface vertex, its colors, and
 * the words for them. Stress and displacement use a perceptually even ramp
 * (viridis); safety factor uses four labelled bands. */

import type { Provenance, SolveResult } from './api';

export type Field = 'stress' | 'displacement' | 'safety';
export const fieldNames: Record<Field, string> = {
  stress: 'Von Mises stress', displacement: 'Displacement', safety: 'Safety factor',
};
export const fieldUnits: Record<Field, string> = { stress: 'MPa', displacement: 'mm', safety: '' };

export const RAMP = ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'];
export const SAFETY_BANDS = [
  { below: 1, label: 'Below 1: yields', color: '#d03b3b' },
  { below: 2, label: '1 to 2: low margin', color: '#ec835a' },
  { below: 4, label: '2 to 4', color: '#fab219' },
  { below: Infinity, label: '4 or more', color: '#0ca30c' },
];

/** The fields this result can show: safety factor needs a strength to divide by. */
export const fieldsOf = (result: SolveResult): Field[] =>
  result.surface.safety_factor && result.summary.min_safety_factor !== null ? ['stress', 'displacement', 'safety'] : ['stress', 'displacement'];

export function fieldValues({ surface }: SolveResult, field: Field): Float32Array {
  const values = new Float32Array(surface.von_mises.length);
  for (let i = 0; i < values.length; i++) {
    values[i] = field === 'stress' ? surface.von_mises[i]
      : field === 'displacement' ? Math.hypot(surface.displacements[i * 3], surface.displacements[i * 3 + 1], surface.displacements[i * 3 + 2])
        : surface.safety_factor?.[i] ?? NaN;
  }
  return values;
}

/** The value at the top of the color scale. */
export const scaleTop = ({ summary }: SolveResult, field: 'stress' | 'displacement'): number =>
  field === 'stress' ? summary.max_von_mises_mpa : summary.max_displacement_mm;

/** Where a value sits along the color strip, 0 to 1. */
export function colorAt(value: number, result: SolveResult, field: Field): number {
  if (field === 'safety') {
    // Each band takes an equal share of the strip, and values keep their order inside it,
    // so a color changes inside a triangle where the value crosses the band's edge.
    const edges = [0, ...SAFETY_BANDS.slice(0, -1).map(band => band.below), 2 * SAFETY_BANDS.at(-2)!.below];
    const band = SAFETY_BANDS.findIndex(item => value < item.below);
    if (band < 0 || value >= edges.at(-1)!) return 1;
    return (band + Math.max(0, value - edges[band]) / (edges[band + 1] - edges[band])) / SAFETY_BANDS.length;
  }
  const top = scaleTop(result, field);
  return top > 0 ? Math.min(1, Math.max(0, value / top)) : 0;
}

const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const tiny = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2, notation: 'scientific' });
export const valueText = (value: number): string => value !== 0 && Math.abs(value) < 0.001 ? tiny.format(value) : number.format(value);
/** A safety factor of thousands means the part is barely loaded; the digits say nothing. */
export const safetyText = (value: number): string => value >= 100 ? 'over 100' : valueText(value);
export const quantity = (value: number, field: Field): string =>
  field === 'safety' ? safetyText(value) : `${valueText(value)} ${fieldUnits[field]}`;

export const provenanceWords: Record<Provenance, string> = { 'user-stated': 'you said', inferred: 'inferred', defaulted: 'assumed', estimated: 'estimated' };

/** What has to be said beside a result's numbers, wherever they are shown. `notes`
 * are what was idealized to make the study solvable. */
export function caveats({ fixtures, loads, warnings }: SolveResult, notes: string[]): string[] {
  const estimates = [...fixtures, ...loads].filter(record => record.provenance !== 'user-stated');
  return [
    ...estimates.length ? [`Some inputs are not your own figures (${estimates.map(record => `${record.name}: ${provenanceWords[record.provenance]}`).join('; ')}). The result is only as good as they are.`] : [],
    ...notes,
    ...warnings,
  ];
}

/** Where the stress and safety factor were read, or nothing for the whole part. */
export function readWhere({ summary }: SolveResult): string | null {
  return summary.read_distance_mm === null ? null
    : `Stress and safety factor are read ${valueText(summary.read_distance_mm)} mm or more from held edges.`;
}

/** The peak nearer a held edge, which rises with a finer mesh. */
export function heldEdgeText({ summary }: SolveResult): string | null {
  const edge = summary.held_edge;
  if (!edge) return null;
  return `${valueText(edge.max_von_mises_mpa)} MPa`
    + (edge.min_safety_factor === null ? '' : `, safety factor ${safetyText(edge.min_safety_factor)}`);
}

/** Whether the figure has settled between meshes, in a few words. */
export function convergenceText({ convergence }: SolveResult): string {
  if (convergence.converged === null) return 'Mesh convergence not checked';
  const apart = `${convergence.change! < 0.01 ? 'under 1' : Math.round(convergence.change! * 100)}%`;
  return convergence.converged
    ? `Mesh converged: ${apart} apart on ${convergence.levels.length} meshes`
    : `Mesh not converged: ${apart} apart on ${convergence.levels.length} meshes`;
}

/** What the safety factor divides by what, or nothing for a material with no strength. */
export function safetyBasis({ material, summary }: SolveResult): string | null {
  if (summary.min_safety_factor === null) return null;
  const { layers } = material;
  if (!layers) return `Safety factor is ${material.name} yield, ${valueText(material.yield_strength_mpa!)} MPa, over the von Mises stress.`;
  return `Safety factor is the lower of two: the assumed strength within a layer, ${valueText(layers.in_layer_strength_mpa!)} MPa, over the von Mises stress, `
    + `and across layers, ${valueText(layers.across_strength_mpa!)} MPa, over the pull and shear between them. `
    + `The lowest here is ${summary.safety_across_layers ? 'across the layers' : 'within a layer'}.`;
}

/** How much to exaggerate movement so the deformed shape can be seen: a round number
 * that makes the largest about a twelfth of the part, and never less than true size. */
export function exaggeration({ surface, summary }: SolveResult): number {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < surface.positions.length; i++) {
    low[i % 3] = Math.min(low[i % 3], surface.positions[i]);
    high[i % 3] = Math.max(high[i % 3], surface.positions[i]);
  }
  const wanted = Math.hypot(...high.map((value, i) => value - low[i])) / 12 / summary.max_displacement_mm;
  if (!Number.isFinite(wanted) || wanted <= 1) return 1;
  const step = 10 ** Math.floor(Math.log10(wanted));
  return [5, 2, 1].map(digit => digit * step).find(nice => nice <= wanted)!;
}
