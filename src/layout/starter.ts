/* Starter layouts: a machine already drawn for a template, put into an assembly where the user points
 * and then changed like any other drawing. Nothing about it is kept as special afterwards: every point,
 * link and envelope can be moved, renamed or deleted, and more can be drawn beside it. */
import { identity, type AssemblyDocument, type Layout, type SystemNode } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { systemTemplates, type StarterLayout } from '../precision/systemTemplates';
import { changeLayout } from './edit';
import { AXES, layoutOf, tidyVec } from './geometry';

/** What a drag of a starter into the view carries. */
export const STARTER_DRAG = 'application/x-mechaflow-starter';

export interface Starter extends StarterLayout { templateId: string }

/** Every starter layout there is to take. */
export const starterLayouts: readonly Starter[] = systemTemplates.templates.flatMap(template => template.starter ? [{ templateId: template.id, ...template.starter }] : []);

const LENGTHS_MM: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

/** The reach the design says it needs, in millimetres, or null. */
function statedReachMm(assembly: AssemblyDocument): number | null {
  const reach = assembly.brief?.requirements.find(item => item.id === 'reach');
  const mm = typeof reach?.value === 'number' && reach.unit ? reach.value * (LENGTHS_MM[reach.unit] ?? NaN) : NaN;
  return mm > 0 ? mm : null;
}

/** The plan's group of this template with this key: accepted, or still waiting for review. */
function planGroup(assembly: AssemblyDocument, templateId: string, key: string): SystemNode | undefined {
  const waiting = assembly.proposals.filter(proposal => proposal.status === 'pending').flatMap(proposal => proposal.changes)
    .flatMap(change => change.collection === 'nodes' && change.after ? [change.after] : []);
  return [...assembly.nodes, ...waiting].find(node => node.kind === 'subassembly' && node.origin?.templateId === templateId && node.origin.nodeKey === key);
}

/** `name`, or the first "name 2", "name 3" not yet taken. */
function unused(name: string, taken: Set<string>): string {
  let next = name;
  for (let number = 2; taken.has(next); number++) next = `${name} ${number}`;
  taken.add(next);
  return next;
}

/** Where a starter goes when it is not pointed anywhere: the origin, or clear of what is already drawn. */
export function freeSpot(assembly: AssemblyDocument, starter: Starter): Vec3 {
  const drawn = layoutOf(assembly).points;
  if (!drawn.length) return [0, 0, 0];
  const left = Math.min(...starter.points.map(point => point.atMm[0])) * scaleOf(assembly, starter);
  return tidyVec([Math.ceil((Math.max(...drawn.map(point => point.atMm[0])) + 200 - left) / 10) * 10, 0, 0]);
}

/** The middle of a starter put at `atMm` and a view height that shows it whole. */
export function starterFrame(assembly: AssemblyDocument, templateId: string, atMm: Vec3 = [0, 0, 0]): { center: Vec3; heightMm: number } | null {
  const starter = starterLayouts.find(item => item.templateId === templateId);
  if (!starter) return null;
  const scale = scaleOf(assembly, starter);
  const span = [0, 1, 2].map(i => {
    const values = starter.points.map(point => atMm[i]! + point.atMm[i]! * scale);
    return [Math.min(...values), Math.max(...values)] as const;
  });
  const center = tidyVec(span.map(([low, high]) => (low + high) / 2) as unknown as Vec3);
  return { center, heightMm: Math.round(1.5 * Math.max(...span.map(([low, high]) => high - low))) };
}

const scaleOf = (assembly: AssemblyDocument, starter: Starter): number => (statedReachMm(assembly) ?? starter.reachMm) / starter.reachMm;

/** The assembly with a starter drawn with its foot at `atMm`, as one change. Positions and links are scaled
 * to the reach the design states; a stand-in is tied to the plan's group it stands for when that group is
 * in the design and not drawn yet. */
export function addStarter(assembly: AssemblyDocument, templateId: string, atMm: Vec3 = [0, 0, 0]): { assembly: AssemblyDocument; pointIds: string[]; standInIds: string[] } {
  const starter = starterLayouts.find(item => item.templateId === templateId);
  if (!starter) throw Error('There is no starter layout of that kind.');
  const scale = scaleOf(assembly, starter);
  const whole = (value: number) => Math.round(value * scale);
  const pointIds: string[] = [], standInIds: string[] = [];
  const next = changeLayout(assembly, (layout: Layout) => {
    const names = new Set(layout.points.map(item => item.name)), standNames = new Set(layout.standIns.map(item => item.name));
    const drawnGroups = new Set(layout.standIns.map(item => item.nodeId));
    const ids = new Map(starter.points.map(point => [point.key, identity()]));
    for (const point of starter.points) {
      const id = ids.get(point.key)!;
      pointIds.push(id);
      layout.points.push({
        id, name: unused(point.name, names),
        atMm: tidyVec([atMm[0] + whole(point.atMm[0]), atMm[1] + whole(point.atMm[1]), atMm[2] + whole(point.atMm[2])]),
        ...point.fixed && { fixed: true as const },
        ...point.joint && { joint: { kind: 'turns' as const, axis: AXES[point.joint] } },
      });
    }
    const standFor = (group: string, name: string) => {
      const id = identity(), node = planGroup(assembly, templateId, group);
      const tie = node && !drawnGroups.has(node.id);
      standInIds.push(id);
      return { id, name: unused(tie ? node.name : name, standNames), ...tie && { nodeId: node.id } };
    };
    for (const link of starter.links) {
      layout.standIns.push({ ...standFor(link.group, link.name), shape: { kind: 'link', from: ids.get(link.from)!, to: ids.get(link.to)!, widthMm: link.widthMm, thicknessMm: link.thicknessMm } });
    }
    for (const box of starter.boxes) {
      layout.standIns.push({ ...standFor(box.group, box.name), shape: { kind: 'box', atId: ids.get(box.at)!, sizeMm: box.sizeMm } });
    }
  });
  return { assembly: next, pointIds, standInIds };
}
