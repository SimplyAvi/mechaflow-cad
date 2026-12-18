/* How a placed screw is cut across: the planes its joint shows, unless the designer says otherwise on the
 * screw. Every place that judges a shear load reads the screw through this, so they agree. */
import { Euler, Vector3 } from 'three';
import { resolvePart, type AssemblyDocument, type AssemblyInstance } from '../precision/documents';
import { poseMatrix } from '../precision/mates';
import type { Rebuilt } from '../precision/partSolid';
import type { LibraryItem } from './catalog';
import { holeKey, holesOf, shankReaches } from './fasteners';
import { jointsOf, type Joint } from './joints';
import { acrossPlanes, type ShearLoading } from './standards';
import type { LibraryView } from './view';

/** Where each hole of a joint the shank goes into lies along its screw, measured from under the head: the shank runs
 * from -length to 0. */
export function spansOf(assembly: AssemblyDocument, joint: Joint, rebuilt: Rebuilt | undefined) {
  const head = new Vector3(...joint.screw.positionMm), axis = new Vector3(0, 0, 1).applyEuler(new Euler(...joint.screw.rotationRad, 'XYZ'));
  return joint.holes.flatMap(found => {
    const owner = assembly.instances.find(item => item.id === found.instanceId);
    const part = owner && resolvePart(assembly, owner.reference);
    const hole = part && holesOf(part, rebuilt).find(item => holeKey(item.ref) === holeKey(found.ref));
    if (!owner || !part || !hole) return [];
    const matrix = poseMatrix(owner);
    const ends = [new Vector3(...hole.from), new Vector3(...hole.from).addScaledVector(new Vector3(...hole.axis), hole.lengthMm)]
      .map(point => point.applyMatrix4(matrix).sub(head).dot(axis));
    const low = Math.min(...ends), high = Math.max(...ends);
    return shankReaches(joint.item.lengthMm!, low, high) ? [{ owner, part, hole, role: found.role, low, high }] : [];
  });
}
export type Span = ReturnType<typeof spansOf>[number];

/** The planes that cut a screw: one between each part it holds and the next, so two through a clevis. */
export function planesOf(spans: Span[]): number {
  const order = [...spans].sort((a, b) => a.low - b.low).map(span => span.owner.id);
  return Math.max(1, order.filter((id, i) => i > 0 && id !== order[i - 1]).length);
}

/** How many planes cut this screw, read from the parts its joint clamps. */
export const planesInJoint = (assembly: AssemblyDocument, joint: Joint, rebuilt: Rebuilt | undefined): number => planesOf(spansOf(assembly, joint, rebuilt));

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
    return shearLoading(instance, joint ? planesInJoint(assembly, joint, rebuilt) : 1);
  };
}

/** A screw as it is loaded here: its shear rating across the planes that cut it. */
export function asLoaded(assembly: AssemblyDocument, view: LibraryView, rebuilt: Rebuilt | undefined): (instance: AssemblyInstance, item: LibraryItem) => LibraryItem {
  const loading = shearLoadings(assembly, view, rebuilt);
  return (instance, item) => item.category === 'screw' && instance.demand?.shearN ? acrossPlanes(item, loading(instance)) : item;
}
