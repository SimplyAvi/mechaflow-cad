/* How the design uses a part (plan task R1): what the assemblies of the project say about one
 * part, read from them and never copied into the part. A decision, a need or a wire is stored
 * once, where it was recorded; the part's page lists it each time, so a part used in two
 * assemblies lists both and none of it can go stale in the part. Reading changes nothing: the
 * part's revision stays. Facts about the part itself (its material, its process, a hole it
 * needs) are written into the part, as they always were. See docs/part-rollup.md. */
import { requirementText } from '../intent/brief';
import type { ChecksReport } from '../checks/types';
import type { AssemblyDocument, CadDocument, Decision, PartDocument, PortEnd, Requirement } from './documents';
import { chosenOption } from './decisions';
import { readEvidence, type Reading } from './evidence';
import { cableRuns, connectorAt, connectorName, signalNames } from './wiring';

/** A decision about the part and what it rests on. */
export interface UsedDecision {
  decision: Decision;
  chosen: string;
  reading: Reading;
  /** False when the decision links analysis that only its own document's Checks can judge and that document is not open.
   * Its standing is then not said: the roll-up never reads such a decision as unanalyzed, or as backed. */
  readable: boolean;
}

/** A need the design states that the part serves, by a decision or by the part's place in the system tree. */
export interface UsedRequirement { id: string; label: string; stated: string; by: string[] }

/** A wire that ends on the part or is routed through a point of it. */
export interface UsedWire { key: string; label: string; signals: string; how: 'ends' | 'routed' }

export interface UsedInstance { id: string; name: string; pinnedRevision: number }

export interface AssemblyUse {
  assemblyId: string;
  assembly: string;
  revision: number;
  instances: UsedInstance[];
  decisions: UsedDecision[];
  requirements: UsedRequirement[];
  /** The analyses its decisions link, by the title they were linked under. They are judged in the assembly. */
  checks: string[];
  wires: UsedWire[];
}

export interface PartRollupData {
  /** What was recorded on the part itself. */
  own: UsedDecision[];
  assemblies: AssemblyUse[];
}

const isAssembly = (document: CadDocument): document is AssemblyDocument => document.kind === 'assembly';

/** A decision and its standing. Linked analysis is read from the Checks of the document the decision is in. */
function readDecision(document: CadDocument, decision: Decision, checks: ChecksReport | null | undefined): UsedDecision {
  const linked = (decision.evidence ?? []).some(item => item.kind === 'analysis');
  return {
    decision, chosen: chosenOption(decision).label, reading: readEvidence(document, decision, checks),
    readable: !linked || checks?.documentId === document.id,
  };
}

function requirementsOf(assembly: AssemblyDocument, partId: string, decisions: Decision[]): UsedRequirement[] {
  const found = new Map<string, UsedRequirement>();
  const add = (id: string, label: string, stated: string, by: string) => {
    const entry = found.get(id) ?? { id, label, stated, by: [] };
    if (!entry.by.includes(by)) entry.by.push(by);
    found.set(id, entry);
  };
  const statedOf = (requirement: Requirement) => requirementText(requirement);
  for (const decision of decisions) {
    for (const item of decision.requirements) {
      // A decision may name a need of another design; that is not this assembly's.
      if (item.documentId !== assembly.id) continue;
      const stated = assembly.brief?.requirements.find(requirement => requirement.id === item.requirementId);
      add(item.requirementId, stated?.label ?? item.label, stated ? statedOf(stated) : item.value, decision.question);
    }
  }
  // The part's place in the system tree says which needs it was planned for.
  for (const node of assembly.nodes.filter(item => item.part?.documentId === partId)) {
    for (const id of node.origin?.requirementIds ?? []) {
      const stated = assembly.brief?.requirements.find(requirement => requirement.id === id);
      if (stated) add(id, stated.label, statedOf(stated), node.name);
    }
  }
  return [...found.values()];
}

/** The wires that end on one of the part's connectors, or are routed through a point of it. Whether a run clears the
 * part, through an opening, is the assembly's check, not this list's. */
function wiresOf(assembly: AssemblyDocument, instanceIds: Set<string>): UsedWire[] {
  const nameOf = (end: PortEnd) => {
    try { return connectorName(connectorAt(assembly, end)); } catch { return 'a connector no longer in the assembly'; }
  };
  const touches = (end: PortEnd) => instanceIds.has(end.instanceId);
  return cableRuns(assembly).flatMap((run): UsedWire[] => {
    const ends = run.ends.some(touches);
    const routed = Boolean(run.route?.via?.some(point => instanceIds.has(point.instanceId)));
    if (!ends && !routed) return [];
    const [from, to] = run.ends.map(nameOf);
    const signals = [...new Set(run.conductors.map(conductor => signalNames[conductor.net.signal]))].join(', ');
    return [{ key: run.key, label: `${from} to ${to}`, signals, how: ends ? 'ends' : 'routed' }];
  });
}

/** What the project says about `part`. `documents` is every document of the project once; `checks` is the Checks of the
 * open document, the only one whose analyses can be read. */
export function partRollup(part: PartDocument, documents: readonly CadDocument[], checks: ChecksReport | null | undefined): PartRollupData {
  const own = (part.decisions ?? []).map(decision => readDecision(part, decision, checks));
  const assemblies = documents.filter(isAssembly).flatMap((assembly): AssemblyUse[] => {
    const placed = assembly.instances.filter(instance => instance.reference.documentId === part.id);
    if (!placed.length) return [];
    const ids = new Set(placed.map(instance => instance.id));
    const about = (assembly.decisions ?? []).filter(decision => decision.instanceId !== null && ids.has(decision.instanceId));
    return [{
      assemblyId: assembly.id, assembly: assembly.name, revision: assembly.revision,
      instances: placed.map(instance => ({ id: instance.id, name: instance.name, pinnedRevision: instance.reference.revision })),
      decisions: about.map(decision => readDecision(assembly, decision, checks)),
      requirements: requirementsOf(assembly, part.id, about),
      checks: [...new Set(about.flatMap(decision => (decision.evidence ?? []).filter(item => item.kind === 'analysis').map(item => item.title)))],
      wires: wiresOf(assembly, ids),
    }];
  });
  return { own, assemblies };
}
