import { BufferAttribute, BufferGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import type { Vec3 } from './model';

/* What does not fit, drawn over the assembly where it is: the region two parts share, in red,
 * through whatever hides it, and a ring around a pair of holes that miss. The finding being looked
 * at is drawn strongly and the rest quietly. Positions are in the world, so these are not children
 * of any part and are not drawn while the view is exploded. */

export interface FitView {
  overlaps: { id: string; positions: Float32Array; indices: Uint32Array }[];
  holes: { id: string; at: Vec3; axis: Vec3; radiusMm: number }[];
  /** The finding on show, or none. */
  focus: string | null;
}

const RED = '#d9302a';
const DARK = '#6e0d09';

export function fitMarkers({ overlaps, holes, focus }: FitView): Group {
  const group = new Group();
  const strength = (id: string) => focus === null || focus === id ? 1 : 0.35;
  for (const overlap of overlaps) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(overlap.positions.slice(), 3));
    geometry.setIndex(new BufferAttribute(overlap.indices.slice(), 1));
    geometry.computeVertexNormals();
    const solid = new Mesh(geometry, new MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.62 * strength(overlap.id), side: DoubleSide, depthTest: false, depthWrite: false }));
    solid.renderOrder = 8;
    solid.userData.fitId = overlap.id;
    const edges = new LineSegments(new EdgesGeometry(geometry, 25), new LineBasicMaterial({ color: DARK, transparent: true, opacity: strength(overlap.id), depthTest: false, depthWrite: false }));
    edges.renderOrder = 9;
    group.add(solid, edges);
  }
  for (const hole of holes) {
    const ring = new Mesh(new TorusGeometry(hole.radiusMm + 1.4, 0.45, 8, 48), new MeshBasicMaterial({ color: RED, transparent: true, opacity: strength(hole.id), depthTest: false, depthWrite: false }));
    ring.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...hole.axis).normalize());
    ring.position.set(...hole.at);
    ring.renderOrder = 9;
    ring.userData.fitId = hole.id;
    group.add(ring);
  }
  return group;
}

/** Where a point was pinned on a part to give a cable a way through: a ring lying on the surface and a dot at its middle, in amber. */
export interface PinView { at: Vec3; normal: Vec3 }
const AMBER = '#e09a2b';
export function pinMarker({ at, normal }: PinView): Group {
  const group = new Group();
  const material = () => new MeshBasicMaterial({ color: AMBER, depthTest: false, depthWrite: false });
  const ring = new Mesh(new TorusGeometry(3.2, 0.5, 8, 40), material());
  ring.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...normal).normalize());
  const dot = new Mesh(new SphereGeometry(0.9, 12, 8), material());
  for (const mark of [ring, dot]) {
    mark.position.set(...at);
    mark.renderOrder = 10;
    group.add(mark);
  }
  return group;
}
