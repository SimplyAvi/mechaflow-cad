/* A proposal's diff in words, read from the changes themselves and never from
 * the recipe, so the queue shows what accepting would actually do. */

import type {
  AssemblyDocument, CadDocument, DatumPlane, Mate, PartChange, PartDocument, PartFeature, Port, Proposal,
  SketchFeature, StudyChange, StudyProvenance,
} from './documents';
import { quantities } from '../library/catalog';
import { amount } from '../library/selection';
import { itemFor } from '../library/view';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';
import { amountText, studiesOf, subjectOf, targetOf } from './studies';
import { segmentNames } from '../fabrication/label';
import { choiceName } from '../fabrication/recommend';
import { processes } from './processRules';
import type { Vec3 } from './model';
import { lengthText } from './useModeling';
import type { AuthoringUnit } from '../types';

export interface DiffLine {
  kind: 'add' | 'change' | 'remove'; text: string; detail?: DiffLine[];
  /** Where a load or fixture came from. */
  provenance?: StudyProvenance;
}

const verb = (before: unknown, after: unknown): DiffLine['kind'] => !before ? 'add' : !after ? 'remove' : 'change';

function describeSketch(sketch: SketchFeature, planes: DatumPlane[], units: AuthoringUnit): string {
  const plane = planes.find(item => item.id === sketch.planeId)?.name;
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

function describeFeature(feature: PartFeature, planes: DatumPlane[], units: AuthoringUnit): string {
  if (feature.kind === 'sketch') return describeSketch(feature, planes, units);
  if (feature.kind === 'extrude') return `Extrude ${lengthText(feature.depthMm, units)} ${units}`;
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
  ...part.features.map(feature => ({ kind: 'add' as const, text: describeFeature(feature, part.datumPlanes, units) })),
  ...portLine(part.ports, 'add'),
];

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

export function describeProposal(document: CadDocument, proposal: Proposal, units: AuthoringUnit): DiffLine[] {
  if (document.kind === 'part') {
    const changes = proposal.changes as PartChange[];
    const lines: DiffLine[] = changes.flatMap(change => change.collection === 'features'
      ? [{
        kind: verb(change.before, change.after),
        text: change.before?.kind === 'hole' && change.after?.kind === 'hole'
          ? `${change.after.name}: Ø${lengthText(change.before.diameterMm, units)} becomes Ø${lengthText(change.after.diameterMm, units)} ${units}`
          : describeFeature((change.after ?? change.before)!, document.datumPlanes, units),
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
  return changes.flatMap((change): DiffLine[] => {
    if (change.collection === 'studyLoads' || change.collection === 'studyFixtures') return [describeStudyChange(document, change)];
    const kind = verb(change.before, change.after);
    if (change.collection === 'parts') {
      const part = (change.after ?? change.before)!;
      return [{ kind, text: `Part “${part.name}”`, detail: change.after ? partDetail(change.after, units) : undefined }];
    }
    if (change.collection === 'instances') {
      const instance = (change.after ?? change.before)!;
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
      return [{ kind, text: `${node.kind === 'part' ? 'Part' : 'Subassembly'} “${node.name}” in the system tree` }];
    }
    return [{ kind, text: describeMate((change.after ?? change.before)!, names) }];
  });
}
