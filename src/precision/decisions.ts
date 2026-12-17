/* Decision records: the options at a design choice, what each was compared by, which
 * was chosen and why the others were not. Figures are a snapshot taken when the
 * decision was recorded. Without a solver run every one of them is an estimate. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import materials from '../../schema/materials.json';
import { labelValues } from '../fabrication/label';
import { catalogProcessOf, choiceName } from '../fabrication/recommend';
import { kernelPart, type KernelSolid } from '../kernel/types';
import { requirementText } from '../intent/brief';
import { editDocument } from './documentFile';
import {
  canonicalJson, type CadDocument, type CitedReference, type Decision, type DecisionAuthor, type DecisionMetric,
  type DecisionOption, type DecisionRequirement, type ParameterField, type PartDocument,
} from './documents';
import { poseMatrix } from './mates';
import type { Vec3 } from './model';
import { FDM_DEFAULT_INFILL_PERCENT, weighShape } from './printedMaterial';
import { screenBlock } from './screening';
import { matesOf, studyFor, type StudySubject } from './studies';

export const processLabels: Record<string, string> = {
  additive_fdm: 'FDM 3D printing', additive_sla: 'SLA 3D printing', additive_sls: 'SLS 3D printing', cnc_machining: 'CNC machining',
  sheet_metal: 'Sheet metal', pcb_fabrication: 'PCB fabrication',
};

/** Each material with each process the catalog says can make it, as the material
 * substitution preview checks. */
export interface MaterialChoice { key: string; label: string; materialId: string; name: string; process: string }
export const materialChoices: MaterialChoice[] = materials.flatMap(material => material.processes.map(process => ({
  key: `${material.materialId}|${process}`, materialId: material.materialId, name: material.name, process,
  label: `${material.name}, ${processLabels[process] ?? process}`,
})));

export interface SweepParameter { featureId: string; field: ParameterField; label: string; valueMm: number }
const fieldNames: Record<ParameterField, string> = { depthMm: 'depth', diameterMm: 'diameter', radiusMm: 'radius', distanceMm: 'distance' };

/** The feature dimensions of a part that can be swept. Sketch dimensions are not. */
export function sweepParameters(part: PartDocument): SweepParameter[] {
  return part.features.flatMap(feature => (Object.keys(fieldNames) as ParameterField[]).flatMap(field => {
    const value = (feature as unknown as Record<string, unknown>)[field];
    return typeof value === 'number' ? [{ featureId: feature.id, field, label: `${feature.name} ${fieldNames[field]}`, valueMm: value }] : [];
  }));
}

export function withParameter(part: PartDocument, featureId: string, field: ParameterField, valueMm: number): PartDocument {
  return editDocument(part, draft => {
    const feature = draft.features.find(item => item.id === featureId);
    if (!feature || !(field in feature)) throw Error('That dimension is no longer on the part.');
    (feature as unknown as Record<ParameterField, number>)[field] = valueMm;
  });
}

/** A short fingerprint of what the figures depend on besides the material: the part's
 * solid, and the loads and fixtures of its study. */
export function inputsKey(document: CadDocument, instanceId: string | null, part: PartDocument): string {
  const study = studyFor(document, instanceId);
  return fingerprint([kernelPart(part), study?.loads ?? [], study?.fixtures ?? []]);
}

/** Equal content, in any key order, gives the same short fingerprint. */
export function fingerprint(value: unknown): string {
  let hash = 0x811c9dc5;
  for (const char of canonicalJson(value)) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface MetricInput {
  document: CadDocument;
  subject: StudySubject;
  materialId: string | null;
  /** The kernel's solid of the variant compared, when it is an extruded part. */
  solid: KernelSolid | null;
  /** The variant's volume, or null while it cannot be built. */
  volumeMm3: number | null;
  /** The variant's surface area, which a printed weight needs for its shell. Null while it is not known. */
  areaMm2?: number | null;
  /** The process the option makes it by, in the catalog's names. Null when the option does not say: the part's own. */
  process?: string | null;
}

const figure = (value: number) => Number(value.toPrecision(4));
const estimate = (key: string, label: string, value: number | string | null, unit: string | null, method: string): DecisionMetric =>
  ({ key, label, value: typeof value === 'number' ? figure(value) : value, unit, basis: 'estimate', method, source: null });

/** What one option is compared by. A figure that cannot be worked out is kept, empty,
 * with the reason, so an option never looks compared on something it was not. */
export function optionMetrics({ document, subject, materialId, solid, volumeMm3, areaMm2 = solid?.areaMm2 ?? null, process = null }: MetricInput): DecisionMetric[] {
  const material = materials.find(item => item.materialId === materialId);
  const catalog = 'Typical value from the built-in material catalog, not a supplier certificate or coupon test.';
  const noMaterial = 'No material in the catalog is assigned.';
  // The weight the part panel shows for the same shape: a printed estimate where it is FDM printed, and solid otherwise.
  const setup = subject.part.manufacturing;
  const printed = (process ?? (setup?.process === 'fdm' ? 'additive_fdm' : null)) === 'additive_fdm';
  const infillPercent = !printed ? null : setup?.process === 'fdm' ? setup.infillPercent : FDM_DEFAULT_INFILL_PERCENT;
  const weight = material && volumeMm3 !== null && (!printed || areaMm2 !== null)
    ? weighShape({ volumeMm3, areaMm2: areaMm2 ?? 0, densityKgM3: material.densityKgM3, infillPercent }) : null;
  // The study's own weight is the modeled solid, as the solver loads it.
  const mass = weight ? weight.solidKg : null;
  const temperature = material?.maxServiceTempC ?? material?.heatDeflectionTempC ?? null;
  const metrics = [
    estimate('mass', 'Mass', weight ? weight.kg * 1000 : null, 'g', !material ? noMaterial : volumeMm3 === null ? 'The solid does not build.'
      : !weight ? 'The surface area is not known, so the printed weight cannot be worked out.' : weight.steps.join(' ')),
    estimate('modulus', 'Stiffness (elastic modulus)', material?.elasticModulusGpa ?? null, 'GPa', material ? catalog : noMaterial),
    estimate('yield', 'Yield strength', material?.yieldStrengthMpa ?? null, 'MPa', !material ? noMaterial : material.yieldStrengthMpa ? catalog : 'The catalog gives none.'),
    estimate('temperature', material?.maxServiceTempC ? 'Service temperature limit' : 'Heat deflection temperature', temperature, '°C',
      !material ? noMaterial : temperature === null ? 'The catalog gives none.' : catalog),
  ];
  const study = studyFor(document, subject.instanceId);
  if (!study) return metrics;

  const instance = document.kind === 'assembly' ? document.instances.find(item => item.id === subject.instanceId) : undefined;
  const turn = new Quaternion().setFromRotationMatrix(instance ? poseMatrix(instance) : new Matrix4()).invert();
  const screened = !material?.elasticModulusGpa || mass === null ? { reason: 'No stiffness or mass is known for this option.' }
    : !solid ? { reason: 'Only extruded parts are estimated.' }
      : screenBlock({
        solid, loads: study.loads, fixtures: study.fixtures, massKg: mass,
        modulusGpa: material.elasticModulusGpa, yieldMpa: material.yieldStrengthMpa,
        toPart: vector => new Vector3(...vector).applyQuaternion(turn).toArray(),
        mateOrigin: mateId => {
          const end = matesOf(document, subject.instanceId).find(mate => mate.id === mateId)?.ends.find(item => item.instanceId === subject.instanceId);
          const frame = end && (end.frame ?? subject.part.ports.find(port => port.id === end.portId)?.frame);
          return frame ? frame.originMm as Vec3 : null;
        },
      });
  const missing = 'reason' in screened ? `Not estimated: ${screened.reason}` : null;
  const result = 'reason' in screened ? null : screened;
  return [
    ...metrics,
    estimate('deflection', `Deflection under ${study.name}`, result?.deflectionMm ?? null, 'mm', missing ?? result!.method),
    estimate('stress', `Peak stress under ${study.name}`, result?.stressMpa ?? null, 'MPa', missing ?? result!.method),
    estimate('margin', 'Yield strength over stress', result?.yieldMargin ?? null, '×', missing ?? (result!.yieldMargin === null
      ? 'No yield strength or no stress to divide.' : 'Catalog yield strength over the hand-calculated stress. Not a safety factor from analysis.')),
  ];
}

/** "3.2 g, estimate". A missing figure says so. */
export const metricText = ({ value, unit }: DecisionMetric): string => value === null ? 'Not estimated'
  : `${typeof value === 'number' ? value.toLocaleString('en-US', { maximumSignificantDigits: 4 }) : value}${unit ? ` ${unit}` : ''}`;
export const basisLabels = { result: 'Result', estimate: 'Estimate' } as const;

export const decisionsOf = (document: CadDocument): Decision[] => document.decisions ?? [];
export const chosenOption = (decision: Decision): DecisionOption => decision.options.find(option => option.id === decision.chosenId)!;

export type DecisionDraft = Omit<Decision, 'history' | 'author'>;

/** Add a decision, or revise the one with its identity, keeping what was chosen before. */
export function recordDecision<T extends CadDocument>(document: T, draft: DecisionDraft, at: string, author: DecisionAuthor = 'user'): T {
  return editDocument(document, next => {
    const earlier = decisionsOf(next).find(item => item.id === draft.id);
    const chosen = draft.options.find(option => option.id === draft.chosenId)?.label ?? '';
    const decision: Decision = { ...draft, author, history: [...earlier?.history ?? [], { at, chosen, reason: draft.reason, author }] };
    // A decision that rests on nothing but the user's word carries no evidence list.
    if (!decision.evidence?.length) delete decision.evidence;
    next.decisions = earlier ? decisionsOf(next).map(item => item.id === draft.id ? decision : item) : [...decisionsOf(next), decision];
  });
}

export function removeDecision<T extends CadDocument>(document: T, decisionId: string): T {
  return editDocument(document, next => {
    const rest = decisionsOf(next).filter(item => item.id !== decisionId);
    if (rest.length) next.decisions = rest;
    else delete next.decisions;
  });
}

/** Why a record may no longer describe its part, or nothing. */
export function outdated(document: CadDocument, decision: Decision, part: PartDocument | undefined): string[] {
  // A choice about the design itself has no part to drift from.
  if (decision.instanceId === null && document.kind === 'assembly') return [];
  if (!part) return ['Its component is no longer in the design.'];
  const chosen = chosenOption(decision);
  const notes: string[] = [];
  if (chosen.material && part.material?.materialId !== chosen.material.materialId) {
    notes.push(`The part's material is ${part.material?.name ?? 'not set'}, not the ${decision.kind === 'fabrication' ? 'assumed' : 'chosen'} ${chosen.material.name}.`);
  }
  // A fabrication choice is one of the part's own settings, not a figure to fall out of date.
  if (decision.aspect) {
    const current = labelValues(part)[decision.aspect];
    if (current !== chosen.id) notes.push(`The part now has ${current ? choiceName(decision.aspect, current) : 'nothing decided'} here, not ${chosen.label}.`);
    else if (decision.aspect !== 'process' && chosen.process !== catalogProcessOf(labelValues(part).process)) {
      notes.push('The part’s process has changed since this was chosen.');
    }
    return notes;
  }
  if (decision.parameter && chosen.valueMm !== null) {
    const current = sweepParameters(part).find(item => item.featureId === decision.parameter!.featureId && item.field === decision.parameter!.field);
    if (!current) notes.push('The swept dimension is no longer on the part.');
    else if (current.valueMm !== chosen.valueMm) notes.push(`The part has ${current.label} ${current.valueMm} mm, not the chosen ${chosen.valueMm} mm.`);
  }
  if (decision.inputs !== null && decision.inputs !== inputsKey(document, decision.instanceId, part)) {
    notes.push('The geometry or the study has changed since it was recorded, so its figures may be out of date.');
  }
  return notes;
}

/** How the options' figures were obtained, each method once. A method that only some
 * options used names them. */
export function methodNotes(options: { label: string; metrics: DecisionMetric[] }[]): string[] {
  const notes = new Map<string, { figures: Set<string>; used: Set<string> }>();
  for (const option of options) {
    for (const metric of option.metrics) {
      const note = notes.get(metric.method) ?? { figures: new Set<string>(), used: new Set<string>() };
      notes.set(metric.method, note);
      note.figures.add(metric.label);
      note.used.add(option.label);
    }
  }
  return [...notes].map(([method, { figures, used }]) =>
    `${[...figures].join(', ')}${used.size < options.length ? ` (${[...used].join('; ')})` : ''}: ${method}`);
}

/** Every document of the project once: as saved, or as an open tab has it. */
export function projectDocuments(saved: CadDocument[], open: CadDocument[]): CadDocument[] {
  return [...new Map([...saved, ...open].map(document => [document.id, document])).values()];
}

/** Requirements and references the project's designs record, for a decision to link to. */
export function linkable(documents: CadDocument[]): { requirements: (DecisionRequirement & { design: string })[]; references: CitedReference[] } {
  const designs = documents.filter(document => document.kind === 'assembly');
  const requirements = designs.flatMap(design => (design.brief?.requirements ?? []).map(requirement => ({
    documentId: design.id, requirementId: requirement.id, label: requirement.label, value: requirementText(requirement), design: design.name,
  })));
  const references = new Map(designs.flatMap(design => design.referenceLinks ?? []).map(link => [link.reference.entryId, link.reference]));
  return { requirements, references: [...references.values()] };
}
