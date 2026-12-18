/* How a placed screw is cut across: the planes its joint shows, unless the designer says otherwise on the
 * screw. Every place that judges a shear load reads the screw through this, so they agree. */
import { resolvePart, type AssemblyDocument, type AssemblyInstance } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { LibraryItem } from './catalog';
import { shankReaches } from './fasteners';
import { jointsOf, type Joint } from './joints';
import { acrossPlanes, type ShearLoading } from './standards';
import type { LibraryView } from './view';

/** The holes of a joint the shank goes into, with the component and the part each is in. */
export function spansOf(assembly: AssemblyDocument, joint: Joint) {
  return joint.holes.filter(hole => shankReaches(joint.item.lengthMm!, hole.low, hole.high)).map(hole => {
    const owner = assembly.instances.find(item => item.id === hole.instanceId)!;
    return { ...hole, owner, part: resolvePart(assembly, owner.reference) };
  });
}
export type Span = ReturnType<typeof spansOf>[number];

/** The planes that cut a screw: one between each part it holds and the next, so two through a clevis. */
export function planesOf(spans: Span[]): number {
  const order = [...spans].sort((a, b) => a.low - b.low).map(span => span.owner.id);
  return Math.max(1, order.filter((id, i) => i > 0 && id !== order[i - 1]).length);
}

/** How many planes cut this screw, read from the parts its joint clamps. */
export const planesInJoint = (assembly: AssemblyDocument, joint: Joint): number => planesOf(spansOf(assembly, joint));

/** What to read before trusting a count set higher than what is drawn, or nothing. */
export const planesCaution = (stated: number | null | undefined, shown: number | null, where = 'the joint'): string | undefined =>
  stated && shown !== null && stated > shown ? `Set to ${stated} shear planes; ${where} shows ${shown}.` : undefined;

/** The planes a placed screw is judged across: as the designer says, or as its joint shows. */
export function shearLoading(instance: AssemblyInstance, shown: number): ShearLoading {
  const stated = instance.shearPlane, caution = planesCaution(stated?.count, shown);
  return { count: stated?.count ?? shown, through: stated?.through ?? 'threads', ...caution && { caution } };
}

/** The planes each placed screw is judged across, with the joints read once, when first asked for. */
export function shearLoadings(assembly: AssemblyDocument, view: LibraryView, rebuilt: Rebuilt | undefined): (instance: AssemblyInstance) => ShearLoading {
  let joints: Joint[] | undefined;
  return instance => {
    const joint = (joints ??= jointsOf(assembly, view, rebuilt)).find(found => found.id === instance.id);
    return shearLoading(instance, joint ? planesInJoint(assembly, joint) : 1);
  };
}

/** A screw as it is loaded here: its shear rating across the planes that cut it. */
export function asLoaded(assembly: AssemblyDocument, view: LibraryView, rebuilt: Rebuilt | undefined): (instance: AssemblyInstance, item: LibraryItem) => LibraryItem {
  const loading = shearLoadings(assembly, view, rebuilt);
  return (instance, item) => item.category === 'screw' && instance.demand?.shearN ? acrossPlanes(item, loading(instance)) : item;
}
