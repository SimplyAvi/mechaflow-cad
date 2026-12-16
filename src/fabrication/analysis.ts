/* Whether a part has been analyzed. Until it has, or the user says how it is made, no
 * process is recommended. A solved study counts only while it is still of the part and
 * the study as they are now. */

import { kernelPart } from '../kernel/types';
import {
  canonicalJson, type CadDocument, type PartDocument, type Study,
} from '../precision/documents';
import { loadVector, studiesOf, vectorSize } from '../precision/studies';

export interface PartAnalysis {
  /** The study's name, as the user sees it. */
  study: string;
  /** The lowest safety factor the solver found. Null where the material states no yield strength. */
  safetyFactor: number | null;
}

/** The parts of a solve's fingerprint that can be checked without rebuilding the part. */
interface Solved {
  materialId: string;
  fixtures: { name: string }[];
  loads: { name: string; kind: string; vector: number[] }[];
}

const names = (items: string[]) => canonicalJson([...items].sort());
// Rotating a load into the part's axes keeps its size.
const loadText = (name: string, kind: string, vector: readonly number[]) => `${name}|${kind}|${vectorSize([vector[0]!, vector[1]!, vector[2]!]).toPrecision(6)}`;

function current(study: Study, part: PartDocument): PartAnalysis | null {
  const run = study.solvedResult;
  if (!run) return null;
  try {
    if (canonicalJson(JSON.parse(run.geometryRevision)) !== canonicalJson(kernelPart(part))) return null;
    const solved = JSON.parse(run.fingerprint) as Solved;
    if (solved.materialId !== part.material?.materialId) return null;
    if (names(solved.fixtures.map(item => item.name)) !== names(study.fixtures.map(item => item.name))) return null;
    if (names(solved.loads.map(item => loadText(item.name, item.kind, item.vector)))
      !== names(study.loads.map(item => loadText(item.name, item.kind, loadVector(item) ?? [0, 0, 0])))) return null;
  } catch {
    return null;
  }
  return { study: study.name, safetyFactor: run.result.summary.min_safety_factor };
}

/** The weakest current result among the studies of a part: its own, and those of the
 * components that place it in a design. Null while it has none. */
export function analysisOf(part: PartDocument, documents: CadDocument[]): PartAnalysis | null {
  const own = [part, ...documents.filter((item): item is PartDocument => item.kind === 'part' && item.id === part.id && item !== part)];
  const studies = [
    ...own.flatMap(item => studiesOf(item).filter(study => study.instanceId === null)),
    ...documents.flatMap(design => design.kind !== 'assembly' ? [] : studiesOf(design).filter(study =>
      design.instances.some(instance => instance.id === study.instanceId && instance.reference.documentId === part.id))),
  ];
  const found = studies.flatMap(study => current(study, part) ?? []);
  return found.sort((a, b) => (a.safetyFactor ?? Infinity) - (b.safetyFactor ?? Infinity))[0] ?? null;
}
