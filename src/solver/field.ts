/* What a result shows on the part: one value per surface vertex, its colors, and
 * the words for them. Stress and displacement use a perceptually even ramp
 * (viridis); safety factor uses four labelled bands that follow the safety factor
 * the project asks for. What is new here shows its numbers through `src/units`
 * (`quantity` and the `Units` a caller passes); the older figures below still
 * write MPa and mm and move over with the screens that show them. */

import { DEFAULT_REQUIRED_SAFETY_FACTOR } from '../lib/requiredSafetyFactor';
import { METRIC, type Units } from '../units/units';
import type { Provenance, SolveResult, Vector } from './api';

export type Field = 'stress' | 'displacement' | 'safety';
export const fieldNames: Record<Field, string> = {
  stress: 'Von Mises stress', displacement: 'Displacement', safety: 'Safety factor',
};

export const RAMP = ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'];
/** What the result shows where the stress runs past the top of its scale. Viridis ends in
 * yellow, so this is a different hue, not the top of the same ramp. */
export const ABOVE_SCALE = '#ff2d78';

export interface SafetyBand { below: number; label: string; color: string }
const bandNumber = (value: number): string => String(Number(value.toPrecision(3)));

/** The four bands of the safety factor view: yields, short of what the project asks,
 * meets it, and comfortably above. They move with the required safety factor. */
export function safetyBands(required: number = DEFAULT_REQUIRED_SAFETY_FACTOR): SafetyBand[] {
  const need = bandNumber(required), double = bandNumber(required * 2);
  return [
    { below: 1, label: 'Below 1: yields', color: '#d03b3b' },
    // Asking for no more than 1 leaves nothing between yielding and meeting it.
    ...required > 1 ? [{ below: required, label: `1 to ${need}: below the ${need} you need`, color: '#ec835a' }] : [],
    { below: required * 2, label: `${need} to ${double}: meets it`, color: '#fab219' },
    { below: Infinity, label: `${double} or more`, color: '#0ca30c' },
  ];
}
export const SAFETY_BANDS = safetyBands();

/** The fields this result can show, safety factor first because it says whether the part
 * holds. It needs a strength to divide by. */
export const fieldsOf = (result: SolveResult): Field[] =>
  result.surface.safety_factor && result.summary.min_safety_factor !== null ? ['safety', 'stress', 'displacement'] : ['stress', 'displacement'];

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

/** How far past the top of the stress scale a value must be to count as above it. */
const SCALE_SLACK = 1.001;
/** What `colorAt` returns for a stress above the scale: past the end of the strip. */
export const ABOVE = 2;

/** The highest stress on the surface and where it is, when it runs past the top of the
 * scale (the highest away from held edges), as it does near a held edge. */
export function aboveScale(result: SolveResult): { max: number; at: Vector; nearHeldEdge: boolean } | null {
  const { von_mises: stress, positions } = result.surface;
  let at = -1;
  for (let i = 0; i < stress.length; i++) if (at < 0 || stress[i] > stress[at]) at = i;
  if (at < 0 || !(stress[at] > result.summary.max_von_mises_mpa * SCALE_SLACK)) return null;
  return { max: stress[at], at: [positions[at * 3], positions[at * 3 + 1], positions[at * 3 + 2]], nearHeldEdge: result.surface.near_held_edge[at] > 0.5 };
}

/** Where a value sits along the color strip, 0 to 1, or `ABOVE` past the top of the stress scale. */
export function colorAt(value: number, result: SolveResult, field: Field, required: number = DEFAULT_REQUIRED_SAFETY_FACTOR): number {
  if (field === 'safety') {
    // Each band takes an equal share of the strip, and values keep their order inside it,
    // so a color changes inside a triangle where the value crosses the band's edge.
    const bands = safetyBands(required);
    const edges = [0, ...bands.slice(0, -1).map(band => band.below), 2 * bands.at(-2)!.below];
    const band = bands.findIndex(item => value < item.below);
    if (band < 0 || value >= edges.at(-1)!) return 1;
    return (band + Math.max(0, value - edges[band]) / (edges[band + 1] - edges[band])) / bands.length;
  }
  const top = scaleTop(result, field);
  // Clamping a stress to the top color would make a value several times the top read as the top.
  if (field === 'stress' && value > top * SCALE_SLACK) return ABOVE;
  return top > 0 ? Math.min(1, Math.max(0, value / top)) : 0;
}

const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const tiny = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2, notation: 'scientific' });
export const valueText = (value: number): string => value !== 0 && Math.abs(value) < 0.001 ? tiny.format(value) : number.format(value);
/** A safety factor of thousands means the part is barely loaded; the digits say nothing. */
export const safetyText = (value: number): string => value >= 100 ? 'over 100' : valueText(value);
export const quantity = (value: number, field: Field, units: Units = METRIC): string =>
  field === 'safety' ? safetyText(value) : units.text(field === 'stress' ? 'stress' : 'length', value);
/** The unit a field's figures are in, as the key's heading names it. */
export const fieldUnit = (field: Field, units: Units = METRIC): string => field === 'safety' ? '' : units.unit(field === 'stress' ? 'stress' : 'length');
/** A field's scale mark: the figure alone, its unit being in the heading. */
export const scaleFigure = (value: number, field: Field, units: Units = METRIC): string =>
  field === 'safety' ? safetyText(value) : units.figure(field === 'stress' ? 'stress' : 'length', value);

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
export function readWhere({ summary }: SolveResult, units: Units = METRIC): string | null {
  return summary.read_distance_mm === null ? null
    : `Stress and safety factor are read ${units.text('length', summary.read_distance_mm)} or more from held edges.`;
}

/** The peak nearer a held edge, which rises with a finer mesh. */
export function heldEdgeText({ summary }: SolveResult, units: Units = METRIC): string | null {
  const edge = summary.held_edge;
  if (!edge) return null;
  return units.fixed('stress', edge.max_von_mises_mpa)
    + (edge.min_safety_factor === null ? '' : `, safety factor ${safetyText(edge.min_safety_factor)}`);
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** What to say where the figures may be optimistic at the held face, or why that was not estimated. */
export function heldFaceText({ summary }: SolveResult, units: Units = METRIC): { optimistic: boolean; text: string } | null {
  const face = summary.held_face;
  if (!face || face.possibly_optimistic === false) return null;
  if (face.possibly_optimistic === null) {
    return { optimistic: false, text: `How much more the held face carries than is read was not estimated. ${face.note}` };
  }
  const distance = units.text('length', summary.read_distance_mm!);
  const arm = units.text('length', face.load_arm_mm!);
  const size = face.share === null
    ? `The load acts only about ${arm} from the held face and the stress is read ${distance} from it, so how much more the face carries cannot be estimated: it may be far more than shown.`
    : `The stress is read ${distance} from the held face and the load acts about ${arm} from it, so the bending moment at the face is about ${percent(face.share / (1 - face.share))} higher than where it is read. `
      + `Expect about that much more stress at the face${summary.min_safety_factor === null ? '' : `, so a safety factor about ${percent(face.share)} lower`}.`;
  return { optimistic: true, text: `${size} This is estimated from the loads by statics, not solved, and the figures are unchanged. Check the bolt, clamp or glued joint at the held face.` };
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
export function safetyBasis({ material, summary }: SolveResult, units: Units = METRIC): string | null {
  if (summary.min_safety_factor === null) return null;
  const { layers } = material;
  if (!layers) return `Safety factor is ${material.name} yield, ${units.fixed('stress', material.yield_strength_mpa!)}, over the von Mises stress.`;
  return `Safety factor is the lower of two: the assumed strength within a layer, ${units.fixed('stress', layers.in_layer_strength_mpa!)}, over the von Mises stress, `
    + `and across layers, ${units.fixed('stress', layers.across_strength_mpa!)}, over the pull and shear between them. `
    + `The lowest here is ${summary.safety_across_layers ? 'across the layers' : 'within a layer'}.`;
}

export interface Verdict {
  /** Null when the material has no strength to judge by. */
  holds: boolean | null;
  /** One plain sentence: whether it holds, the lowest safety factor, and where. */
  text: string;
  /** What makes the verdict less sure, or null. */
  caution: string | null;
}

/** Whether the part holds against the safety factor the project asks for. `where` says where
 * the lowest safety factor is, in the words of the part's faces. */
export function verdict(result: SolveResult, required: number, where: string | null, units: Units = METRIC): Verdict {
  const { summary, material } = result;
  const caution = [
    result.convergence.converged === true ? null : convergenceText(result),
    heldFaceText(result)?.optimistic ? 'Possibly optimistic at the held face' : null,
  ].filter(Boolean).join('. ') || null;
  const at = where ? `, ${where}` : '';
  if (summary.min_safety_factor === null) {
    return { holds: null, caution, text: `No verdict: ${material.name} has no strength recorded. The highest stress is ${quantity(summary.max_von_mises_mpa, 'stress', units)}${at}.` };
  }
  const factor = safetyText(summary.min_safety_factor), need = bandNumber(required);
  const asked = `${need} needed${summary.safety_across_layers ? ', across the layers' : ''}`;
  return summary.min_safety_factor >= required
    ? { holds: true, caution, text: `Holds. Lowest safety factor ${factor} (${asked})${at}.` }
    : { holds: false, caution, text: `Does not hold. Lowest safety factor ${factor} (${asked})${at}.` };
}

/** The material a result was solved for, as the key and the panel name it. */
export const materialText = ({ material }: SolveResult): string =>
  material.layers ? `${material.name}, ${material.layers.process}` : material.name;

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
