/* The process label: five codes that say how a custom part is made, as
 * PROCESS-MATERIAL-TREATMENT-FINISH-MARKING. It is worked out from the part each time and never
 * stored, so it cannot disagree with the part. The codes are in data/fabrication.seed.json and
 * the scheme is documented in docs/fabrication.md. A drawing's title block takes
 * `fabricationLabel(part).code`. */

import data from '../../data/fabrication.seed.json';
import materials from '../../schema/materials.json';
import { isMoldSetup, type PartDocument, type StepAspect } from '../precision/documents';
import { moldRules, processIds } from '../precision/processRules';

export type SegmentKey = 'process' | 'material' | StepAspect;
export const segmentKeys: SegmentKey[] = ['process', 'material', 'heat-treatment', 'finish', 'marking'];
export const stepAspects: StepAspect[] = ['heat-treatment', 'finish', 'marking'];
export const segmentNames: Record<SegmentKey, string> = {
  process: 'Process', material: 'Material', 'heat-treatment': 'Heat treatment', finish: 'Finish', marking: 'Marking',
};
/** Stands in a label for a segment nobody has decided. A decided "none" is `0`. */
export const UNDECIDED = 'X';

export interface StepChoice { code: string; name: string; meaning: string }
export const stepChoices = (aspect: StepAspect): Record<string, StepChoice> => data.steps[aspect].choices;

/** The id each segment holds: a process, a material or casting/molding feedstock, or a step choice. */
export type LabelValues = Partial<Record<SegmentKey, string>>;

interface Term { id: string; code: string; name: string; meaning: string }

const materialMeaning = 'What the part is made of.';
const feedstockMeaning = 'What is poured or injected into the mold.';
const feedstockNames = new Map((['sand-casting', 'injection-molding'] as const)
  .flatMap(process => moldRules(process).feedstocks.map(item => [item.id, item.name] as const)));

const terms: Record<SegmentKey, Term[]> = {
  process: Object.entries(data.processes).map(([id, { code, name }]) => ({ id, code, name, meaning: 'How the shape is formed.' })),
  material: [
    ...Object.entries(data.materials).map(([id, code]) => ({ id, code, name: materials.find(item => item.materialId === id)!.name, meaning: materialMeaning })),
    ...Object.entries(data.feedstocks).map(([id, code]) => ({ id, code, name: feedstockNames.get(id)!, meaning: feedstockMeaning })),
  ],
  'heat-treatment': Object.entries(stepChoices('heat-treatment')).map(([id, choice]) => ({ id, ...choice })),
  finish: Object.entries(stepChoices('finish')).map(([id, choice]) => ({ id, ...choice })),
  marking: Object.entries(stepChoices('marking')).map(([id, choice]) => ({ id, ...choice })),
};

export const termOf = (key: SegmentKey, id: string | undefined): Term | undefined => terms[key].find(term => term.id === id);

export const encodeLabel = (values: LabelValues): string =>
  segmentKeys.map(key => termOf(key, values[key])?.code ?? UNDECIDED).join('-');

export interface Segment {
  key: SegmentKey;
  code: string;
  /** Null while undecided. */
  id: string | null;
  name: string;
  meaning: string;
}

/** What each part of a label says. Throws, naming the part that is not a code. */
export function decodeLabel(label: string): Segment[] {
  const codes = label.trim().toUpperCase().split('-');
  if (codes.length !== segmentKeys.length) {
    throw Error(`A label has ${segmentKeys.length} codes joined by hyphens: ${segmentKeys.map(key => segmentNames[key].toLowerCase()).join(', ')}.`);
  }
  return segmentKeys.map((key, index) => {
    const code = codes[index];
    if (code === UNDECIDED) return { key, code, id: null, name: 'Not decided', meaning: 'Nobody has chosen this yet.' };
    const term = terms[key].find(item => item.code === code);
    if (!term) throw Error(`“${code}” is not a ${segmentNames[key].toLowerCase()} code.`);
    return { key, ...term };
  });
}

/** Whether a part's material is a circuit board laminate, which has its own process. */
export const isLaminate = (materialId: string | undefined): boolean =>
  Boolean((materials.find(item => item.materialId === materialId)?.processes as string[] | undefined)?.includes('pcb_fabrication'));

/** What the part itself records: only what has been decided. */
export function labelValues(part: PartDocument): LabelValues {
  const setup = part.manufacturing, materialId = part.material?.materialId;
  const values: LabelValues = {
    process: setup?.process ?? (isLaminate(materialId) ? 'pcb' : undefined),
    // A mold is filled with its feedstock, whatever material the part is set to.
    material: setup && isMoldSetup(setup) ? setup.feedstock : materialId,
  };
  for (const step of part.fabrication ?? []) values[step.id] = step.choice;
  return Object.fromEntries(Object.entries(values).filter(([key, id]) => termOf(key as SegmentKey, id)));
}

export function fabricationLabel(part: PartDocument): { code: string; complete: boolean } {
  const values = labelValues(part);
  return { code: encodeLabel(values), complete: segmentKeys.every(key => values[key] !== undefined) };
}

/** Every process a label can name, for filtering. */
export const labelProcesses: { id: string; name: string }[] = [...processIds, 'pcb'].map(id => ({ id, name: termOf('process', id)!.name }));
