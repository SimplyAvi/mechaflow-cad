import { CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import type { DragJoint } from './jointDrag';
import type { Vec3 } from './model';
import type { Freedom } from './relations';

/* Unit-sized overlays drawn over the solids; the scene scales them to a constant size on
 * screen. Each stroke is a dark tube inside a white one, so it reads on any part color. */

const STROKE = 0.045;
const HALO = 0.11;
type Shape = (thickness: number) => BufferGeometry;

export const rod = (from: Vector3, to: Vector3): Shape => thickness => {
  const along = to.clone().sub(from), length = along.length();
  return new CylinderGeometry(thickness, thickness, length, 8)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize()))
    .translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
};
/** A ring of the given radius, facing `normal`. */
export const ring = (radius: number, normal = new Vector3(0, 0, 1)): Shape => thickness =>
  new TorusGeometry(radius, thickness, 8, 48).applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal));
export const dot = (at: Vector3, radius: number): Shape => thickness => new SphereGeometry(radius + thickness, 16, 12).translate(at.x, at.y, at.z);

export function draw(shapes: Shape[], color: string): Group {
  const group = new Group();
  for (const [thickness, paint, order] of [[HALO, '#ffffff', 10], [STROKE, color, 11]] as const) {
    for (const shape of shapes) {
      const mesh = new Mesh(shape(thickness), new MeshBasicMaterial({ color: paint, depthTest: false, depthWrite: false, transparent: true }));
      mesh.renderOrder = order;
      group.add(mesh);
    }
  }
  return group;
}

/** The mate axis, with a ring where the joint turns and arrow heads where it slides. */
export function jointMarker({ dofs, origin, axis, xAxis }: DragJoint): Group {
  const z = new Vector3(...axis).normalize(), x = new Vector3(...xAxis).normalize(), y = new Vector3().crossVectors(z, x);
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const shapes = [rod(v(0, 0, -1.6), v(0, 0, 1.6)), dot(v(0, 0, 0), 0.1)];
  if (dofs.includes('rz')) shapes.push(ring(1));
  if (dofs.includes('tz')) for (const end of [-1.6, 1.6]) {
    const back = end - Math.sign(end) * 0.45;
    for (const [a, b] of [[0.28, 0], [-0.28, 0], [0, 0.28], [0, -0.28]]) shapes.push(rod(v(0, 0, end), v(a, b, back)));
  }
  if (dofs.includes('tx')) for (const [from, to] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) {
    shapes.push(rod(v(from[0], from[1], 0), v(to[0], to[1], 0)));
  }
  // A fastened joint has no motion to show: a cross marks where it is.
  if (!dofs.length) shapes.push(rod(v(-0.7, 0, 0), v(0.7, 0, 0)), rod(v(0, -0.7, 0), v(0, 0.7, 0)));
  const group = draw(shapes, '#1b2634');
  group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  group.position.set(...origin);
  return group;
}

/** The colour of relationship marks, apart from the amber of a selection, the blue of a mate pick and the green of a snap. */
export const RELATION_COLOR = '#4b2fa0';

/** The freedom a joint has left: a ring where it turns, cut down to what its limits allow with a dot where it
 * is now, and an arrow for each way it can still slide. Drawn in the joint's own frame, about one unit across. */
export function freedomMarker({ dofs, origin, axis, xAxis, turn, slides }: Freedom): Group {
  const z = new Vector3(...axis).normalize(), x = new Vector3(...xAxis).normalize(), y = new Vector3().crossVectors(z, x);
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const around = (angle: number, radius: number) => v(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
  const shapes: Shape[] = [dot(v(0, 0, 0), 0.1)];
  if (dofs.includes('rz')) {
    shapes.push(rod(v(0, 0, -0.7), v(0, 0, 0.7)));
    if (turn) {
      const sweep = turn.to - turn.from;
      if (sweep > 1e-3) shapes.push(thickness => new TorusGeometry(1, thickness, 8, 48, sweep).rotateZ(turn.from));
      // A stop at each end of the turn, and where the joint is now.
      for (const end of [turn.from, turn.to]) shapes.push(rod(around(end, 0.75), around(end, 1.25)));
      shapes.push(dot(around(turn.at, 1), 0.14));
    } else shapes.push(ring(1));
  }
  const directions = { tx: v(1, 0, 0), ty: v(0, 1, 0), tz: v(0, 0, 1) };
  for (const [dof, ways] of Object.entries(slides) as [keyof typeof directions, [boolean, boolean]][]) {
    const along = directions[dof], across = dof === 'tz' ? [directions.tx, directions.ty] : [dof === 'tx' ? directions.ty : directions.tx];
    ways.forEach((open, i) => {
      if (!open) return;
      const sign = i ? 1 : -1, tip = along.clone().multiplyScalar(sign * 1.7), back = along.clone().multiplyScalar(sign * 1.25);
      shapes.push(rod(v(0, 0, 0), tip));
      for (const side of across) for (const flare of [0.24, -0.24]) shapes.push(rod(tip, back.clone().addScaledVector(side, flare)));
    });
  }
  const group = draw(shapes, RELATION_COLOR);
  group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  group.position.set(...origin);
  return group;
}

/** Where a wire plugs in, and which way it leaves. */
export function connectorMarker(origin: Vec3, axis: Vec3, color: string): Group {
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const group = draw([dot(v(0, 0, 0), 0.22), ring(0.55), rod(v(0, 0, 0), v(0, 0, 1.3))], color);
  group.quaternion.setFromUnitVectors(v(0, 0, 1), v(...axis).normalize());
  group.position.set(...origin);
  return group;
}

export function centerOfMassMarker(at: Vec3): Group {
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const group = draw([
    dot(v(0, 0, 0), 0.3), rod(v(-1.3, 0, 0), v(1.3, 0, 0)), rod(v(0, -1.3, 0), v(0, 1.3, 0)), rod(v(0, 0, -1.3), v(0, 0, 1.3)),
  ], '#1b2634');
  group.position.set(...at);
  return group;
}

/** Where the gripper holds a part: a ring with a cross, in the gripper's own colour so it is not taken for the center of mass. */
export function graspPointMarker(at: Vec3): Group {
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const group = draw([ring(0.9), dot(v(0, 0, 0), 0.18), rod(v(-1.3, 0, 0), v(-0.6, 0, 0)), rod(v(0.6, 0, 0), v(1.3, 0, 0)), rod(v(0, -1.3, 0), v(0, -0.6, 0)), rod(v(0, 0.6, 0), v(0, 1.3, 0))], '#b3261e');
  group.position.set(...at);
  return group;
}

/** A load: an arrow of unit length along +Z, its tip at z = 1. A torque has a head at each end. */
export function loadArrowMarker(kind: 'force' | 'moment' | 'gravity', color: string): Group {
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const head = (tip: number, toward: number) => [[0.13, 0], [-0.13, 0], [0, 0.13], [0, -0.13]]
    .map(([a, b]) => rod(v(0, 0, tip), v(a, b, tip - toward * 0.26)));
  return draw([rod(v(0, 0, 0), v(0, 0, 1)), ...head(1, 1), ...kind === 'moment' ? head(0, -1) : []], color);
}

/** A held face: a bar across it with hatching into the part, as a fixed support is drawn.
 * Unit sized, facing +Z, which is out of the part. */
export function heldMarker(color: string): Group {
  const v = (a: number, b: number, c: number) => new Vector3(a, b, c);
  const shapes: Shape[] = [rod(v(-0.55, 0, 0), v(0.55, 0, 0)), rod(v(0, -0.55, 0), v(0, 0.55, 0)), dot(v(0, 0, 0), 0.07)];
  for (const at of [-0.4, -0.133, 0.133, 0.4]) {
    shapes.push(rod(v(at, 0, 0), v(at - 0.2, 0, -0.3)), rod(v(0, at, 0), v(0, at - 0.2, -0.3)));
  }
  return draw(shapes, color);
}
