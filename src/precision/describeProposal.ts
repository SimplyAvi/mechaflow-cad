/* A proposal's diff in words, read from the changes themselves and never from
 * the recipe, so the queue shows what accepting would actually do. */

import type {
  AssemblyDocument, CadDocument, Mate, PartChange, PartDocument, PartFeature, Port, Proposal,
  SketchFeature, StudyChange, StudyProvenance,
} from './documents';
import { quantities } from '../library/catalog';
import { amount } from '../library/selection';
import { holeKey, holesOf } from '../library/fasteners';
import { holeCallouts } from '../library/joints';
import { itemFor } from '../library/view';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';
import { amountText, studiesOf, subjectOf, targetOf } from './studies';
import { segmentNames } from '../fabrication/label';
import { choiceName } from '../fabrication/recommend';
import { processes } from './processRules';
import type { Vec3 } from './model';
import { lengthText } from './useModeling';
import { WIRE_PASSAGE, type PassageMark } from './wirePassage';
import type { AuthoringUnit } from '../types';

export interface DiffLine {
  kind: 'add' | 'change' | 'remove'; text: string; detail?: DiffLine[];
  /** Where a load or fixture came from. */
  provenance?: StudyProvenance;
}

const verb = (before: unknown, after: unknown): DiffLine['kind'] => !before ? 'add' : !after ? 'remove' : 'change';

type Planes = Pick<PartDocument, 'datumPlanes' | 'features'>;

function describeSketch(sketch: SketchFeature, part: Planes, units: AuthoringUnit): string {
  const plane = part.datumPlanes.find(item => item.id === sketch.planeId)?.name ?? part.features.find(item => item.id === sketch.planeId)?.name;
  const name = `Sketch “${sketch.name}”${plane ? ` on ${plane}` : ''}`;
  try {
    const outline = profileOf(sketch);
    const { bounds: [min, max], holes } = closedProfile(outline);
    const size = `${lengthText(max[0] - min[0], units)} × ${lengthText(max[1] - min[1], units)} ${units}`;
    if (!holes.length) return `${name}: ${size}`;
    // Holes are the circles of the outline, less the rim when the outline is itself a circle.
    const circles = outline.entities.flatMap(entity => entity.kind === 'circle' ? [2 * entity.radius] : []);
    if (circles.length > holes.length) circles.splice(circles.indexOf(Math.max(...circles)), 1);
    const counts = new Map<number, number>();
    for (const diameter of circles) counts.set(diameter, (counts.get(diameter) ?? 0) + 1);
    const listed = [...counts].map(([diameter, count]) => `${count} × Ø${lengthText(diameter, units)}`).join(', ');
    return `${name}: ${size}, holes ${listed} ${units}`;
  } catch {
    return name;
  }
}

function describeFeature(feature: PartFeature, part: Planes, units: AuthoringUnit): string {
  if (feature.kind === 'sketch') return describeSketch(feature, part, units);
  if (feature.kind === 'extrude') return `Extrude ${lengthText(feature.depthMm, units)} ${units}`;
  if (feature.kind === 'revolve') return `${feature.name}: ${feature.angleDeg}°`;
  if (feature.kind === 'loft') return `${feature.name}: ${feature.sketchIds.length} profiles`;
  if (feature.kind === 'hole') return `${feature.name}: Ø${lengthText(feature.diameterMm, units)} ${units}`;
  return feature.name;
}

const portLine = (ports: Port[], kind: DiffLine['kind']): DiffLine[] =>
  ports.length ? [{ kind, text: `Connection points: ${ports.map(port => port.name).join(', ')}` }] : [];

/** The sketch, solid and connection points of a part being added. A standard part
 * is what the library says it is, so it is named by its designation instead. */
const partDetail = (part: PartDocument, units: AuthoringUnit): DiffLine[] => part.source.kind === 'library' ? [
  { kind: 'add', text: `From the standard-parts library: ${itemFor(part)?.designation ?? part.source.itemId}` },
] : [
  ...withoutLoftSections(part.features).map(feature => ({ kind: 'add' as const, text: describeFeature(feature, part, units) })),
  ...portLine(part.ports, 'add'),
];

/** A loft's profiles and the planes they stand on are told by the loft's own line. */
function withoutLoftSections(features: PartFeature[]): PartFeature[] {
  const profiles = new Set(features.flatMap(feature => feature.kind === 'loft' ? feature.sketchIds : []));
  const inside = new Set(features.flatMap(feature => feature.kind === 'sketch' && profiles.has(feature.id) ? [feature.id, feature.planeId] : []));
  return features.filter(feature => !inside.has(feature.id));
}

function describeMate(mate: Mate, names: Map<string, string>): string {
  const [first, second] = mate.ends.map(end => names.get(end.instanceId) ?? 'a missing component');
  // Hardware comes with one of these each, so it reads as the one thing it does.
  if (mate.kind === 'fastened') return `Fasten “${second}” to “${first}”`;
  if (mate.kind === 'unspecified') return `Joint “${mate.name}” between ${first} and ${second}, which constrains no motion`;
  const kind = mate.kind[0].toUpperCase() + mate.kind.slice(1);
  return `${kind} joint “${mate.name}” between ${first} and ${second}${mate.motion ? `, ${mate.motion}` : ''}`;
}

const vectorText = (vector: Vec3, unit: string) => `${amountText(Math.hypot(...vector))} ${unit}`;

/** A load or fixture in words, with the size it applies. */
function describeStudyChange(document: CadDocument, change: StudyChange): DiffLine {
  const record = (change.after ?? change.before)!;
  const study = studiesOf(document).find(item => item.id === change.studyId);
  const subject = study && subjectOf(document, study.instanceId);
  const on = subject ? ` in the study of ${subject.name}` : '';
  const target = targetOf(record);
  const bound = target ? target.kind === 'mate' ? ', at a mate' : ', on a face' : ', on the whole part';
  const size = change.collection === 'studyFixtures' || !change.after ? ''
    : change.after.kind === 'gravity' ? `: ${vectorText(change.after.accelerationMS2, 'm/s²')}`
      : change.after.kind === 'force' ? change.after.forceN ? `: ${vectorText(change.after.forceN, 'N')}` : ': size not decided'
        : change.after.momentNm ? `: ${vectorText(change.after.momentNm, 'N·m')}` : ': size not decided';
  return {
    kind: verb(change.before, change.after), provenance: record.provenance,
    text: `${change.collection === 'studyFixtures' ? 'Fixture' : 'Load'} “${record.name}”${size}${bound}${on}`,
  };
}

/** The bearing a seat is remade for. */
const seatChange = (before: PartFeature | null | undefined, after: PartFeature | null | undefined): DiffLine[] =>
  before?.kind === 'bearing-seat' && after?.kind === 'bearing-seat' && before.standard.designation !== after.standard.designation
    ? [{ kind: 'change', text: `${after.name}: ${before.standard.designation} becomes ${after.standard.designation}` }] : [];

/** What a revised part changes that the user sees: each hole size, the bearing of each seat, and the callouts of its drawing. */
function describeRevision(before: PartDocument, after: PartDocument, units: AuthoringUnit): DiffLine[] {
  // A hole feature carries its own size, whatever face it is on; the others are read from their sketches.
  const sizesOf = (part: PartDocument) => new Map([
    ...holesOf(part).map(hole => [holeKey(hole.ref), hole.diameterMm] as const),
    ...part.features.flatMap(feature => feature.kind === 'hole' ? [[holeKey({ kind: 'hole', featureId: feature.id }), feature.diameterMm] as const] : []),
  ]);
  const was = sizesOf(before);
  const moves = new Map<string, number>();
  for (const [key, now] of sizesOf(after)) {
    const old = was.get(key);
    if (old !== undefined && Math.abs(old - now) > 1e-9) moves.set(`${old}>${now}`, (moves.get(`${old}>${now}`) ?? 0) + 1);
  }
  const sizes = [...moves].map(([key, count]): DiffLine => {
    const [from, to] = key.split('>').map(Number);
    return { kind: 'change', text: `${count} ${count === 1 ? 'hole' : 'holes'}: Ø${lengthText(from, units)} becomes Ø${lengthText(to, units)} ${units}` };
  });
  const seats = after.features.flatMap(feature => seatChange(before.features.find(old => old.id === feature.id), feature));
  // What it gives a cable: a hole through a wall, or a straight groove along a surface.
  const openings = after.features.flatMap((feature): DiffLine[] => {
    const mark = feature.metadata?.[WIRE_PASSAGE] as PassageMark | undefined;
    if (!mark || before.features.some(old => old.id === feature.id)) return [];
    return [{
      kind: 'add',
      text: feature.kind === 'hole' ? `${feature.name}: Ø${lengthText(feature.diameterMm, units)} ${units}, ${feature.depthMm === null ? 'through the part' : `${lengthText(feature.depthMm, units)} ${units} deep`}, for the cable`
        : `${feature.name}: a straight cut along the part, for the cable`,
    }];
  });
  const callouts = [holeCallouts(before, units), holeCallouts(after, units)];
  const gone = callouts[0].filter(text => !callouts[1].includes(text)), made = callouts[1].filter(text => !callouts[0].includes(text));
  const drawing: DiffLine[] = gone.length || made.length ? [{
    kind: 'change', text: `Its drawing: hole ${gone.length === 1 ? 'callout' : 'callouts'} ${gone.join(', ') || 'none'} ${made.length === 1 && gone.length <= 1 ? 'becomes' : 'become'} ${made.join(', ') || 'none'} (${units})`,
  }] : [];
  return [...openings, ...sizes, ...seats, ...drawing];
}

export function describeProposal(document: CadDocument, proposal: Proposal, units: AuthoringUnit): DiffLine[] {
  if (document.kind === 'part') {
    const changes = proposal.changes as PartChange[];
    const lines: DiffLine[] = changes.flatMap(change => change.collection === 'features'
      ? [{
        kind: verb(change.before, change.after),
        text: change.before?.kind === 'hole' && change.after?.kind === 'hole'
          ? `${change.after.name}: Ø${lengthText(change.before.diameterMm, units)} becomes Ø${lengthText(change.after.diameterMm, units)} ${units}`
          : seatChange(change.before, change.after)[0]?.text ?? describeFeature((change.after ?? change.before)!, document, units),
      }]
      : []);
    const ports = changes.flatMap(change => change.collection === 'ports' ? [change] : []);
    const fabrication = changes.flatMap((change): DiffLine[] => {
      if (change.collection === 'manufacturing') {
        const process = (change.after ?? change.before)!.process;
        return [{ kind: verb(change.before, change.after), text: `Manufacturing process: ${processes[process].name}` }];
      }
      if (change.collection === 'fabrication') {
        const step = (change.after ?? change.before)!;
        return [{ kind: verb(change.before, change.after), text: `${segmentNames[step.id]}: ${choiceName(step.id, step.choice)}` }];
      }
      if (change.collection === 'decisions') return [{ kind: verb(change.before, change.after), text: 'A decision record of why' }];
      return [];
    });
    return [
      ...fabrication,
      ...changes.flatMap(change => change.collection === 'studyLoads' || change.collection === 'studyFixtures' ? [describeStudyChange(document, change)] : []),
      ...lines,
      ...portLine(ports.flatMap(change => change.after && !change.before ? [change.after] : []), 'add'),
      ...portLine(ports.flatMap(change => change.before && !change.after ? [change.before] : []), 'remove'),
    ];
  }
  const assembly = document as AssemblyDocument;
  const changes = (proposal as Proposal<AssemblyDocument['proposals'][number]['changes'][number]>).changes;
  // A joint may name components that are still proposals themselves.
  const names = new Map([
    ...assembly.proposals.flatMap(item => item.changes).flatMap(change => change.collection === 'instances' && change.after ? [[change.after.id, change.after.name] as const] : []),
    ...assembly.instances.map(instance => [instance.id, instance.name] as const),
  ]);
  // A part a change brings in is named by what the proposal says, before it is in the assembly.
  const pinned = new Map([...assembly.parts, ...changes.flatMap(change => change.collection === 'parts' && change.after ? [change.after] : [])].map(part => [part.versionId, part] as const));
  const designation = (part: PartDocument | undefined) => part ? itemFor(part)?.designation ?? part.name : 'a missing part';
  // Components that change the same way read as one line: four screws, not four lines.
  const grouped = new Map<string, { line: DiffLine; names: string[]; text: (names: string[]) => string }>();
  const together = (key: string, name: string, kind: DiffLine['kind'], text: (names: string[]) => string): DiffLine[] => {
    const found = grouped.get(key);
    if (found) {
      found.names.push(name);
      found.line.text = found.text(found.names);
      return [];
    }
    const entry = { line: { kind, text: text([name]) }, names: [name], text };
    grouped.set(key, entry);
    return [entry.line];
  };
  const subjects = (names: string[]) => names.length === 1 ? `“${names[0]}”`
    : names.length <= 3 ? names.map(name => `“${name}”`).join(', ') : `${names.length} × “${names[0].replace(/ \(\d+\)$/, '')}”`;
  return changes.flatMap((change): DiffLine[] => {
    if (change.collection === 'studyLoads' || change.collection === 'studyFixtures') return [describeStudyChange(document, change)];
    const kind = verb(change.before, change.after);
    if (change.collection === 'parts') {
      const part = (change.after ?? change.before)!;
      // A part with a new revision: what of it changes.
      if (change.before && change.after && part.source.kind === 'custom') {
        return [{ kind, text: `Part “${part.name}”: revision ${change.before.revision} becomes ${change.after.revision}`, detail: describeRevision(change.before, change.after, units) }];
      }
      return [{ kind, text: `Part “${part.name}”`, detail: change.after ? partDetail(change.after, units) : undefined }];
    }
    if (change.collection === 'instances') {
      const instance = (change.after ?? change.before)!;
      // Another part in the same place: hardware of another size, or a part's new revision.
      if (change.before && change.after && change.before.reference.versionId !== change.after.reference.versionId) {
        const [was, now] = [pinned.get(change.before.reference.versionId), pinned.get(change.after.reference.versionId)];
        const moved = change.after.positionMm.some((value, i) => Math.abs(value - change.before!.positionMm[i]) > 1e-6);
        return now?.source.kind === 'library'
          ? together(`${change.before.reference.versionId}>${change.after.reference.versionId}>${moved}`, change.before.name, kind,
            names => `${subjects(names)}: ${designation(was)} becomes ${designation(now)}${moved ? ', moved to keep the parts clamped' : ''}`)
          : together(`follows>${change.after.reference.versionId}`, change.before.name, kind, names => `${subjects(names)} ${names.length === 1 ? 'follows' : 'follow'} the revised part to revision ${now?.revision}`);
      }
      // Sizing changes only what is asked of a part that is already placed.
      const demand = change.before && change.after && change.after.demand;
      if (demand) {
        const loads = (['axialN', 'shearN'] as const).flatMap(key => demand[key] === undefined ? [] : [`${quantities[key].label.toLowerCase()} ${amount(key, demand[key])}`]);
        return [{ kind, text: `“${instance.name}”: record ${loads.join(' and ')}` }];
      }
      const at = instance.positionMm.map(value => lengthText(value, units)).join(', ');
      return [{ kind, text: `Place “${instance.name}” at ${at} ${units}${instance.grounded ? ', fixed to ground' : ''}` }];
    }
    if (change.collection === 'nodes') {
      const node = (change.after ?? change.before)!;
      if (change.before && change.after) return together(`node>${change.after.part?.versionId}`, node.name, kind, names => `${subjects(names)} in the system tree ${names.length === 1 ? 'follows' : 'follow'} the revised part`);
      return [{ kind, text: `${node.kind === 'part' ? 'Part' : 'Subassembly'} “${node.name}” in the system tree` }];
    }
    // A joint renamed for the part it fastens says nothing the part's own line does not.
    if (change.before && change.after) return [];
    return [{ kind, text: describeMate((change.after ?? change.before)!, names) }];
  });
}
