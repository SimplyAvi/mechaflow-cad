import { OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { Dof, JointValues } from './mates';
import type { Vec3 } from './model';

/** The joint a component hangs from, in world coordinates. */
export interface DragJoint {
  dofs: Dof[]; origin: Vec3; axis: Vec3; xAxis: Vec3; followPartId?: string;
  /** The joints of the layout the component can be put on instead, while it is dragged over one. */
  mounts?: string[];
}
export interface Point { x: number; y: number }
/** Dragging a part that no joint holds: it is carried, and everything mated to it with it. */
export interface FreeDrag {
  free: true;
  /** What it does not snap to: what moves with it, or everything when it can only go to a joint. */
  carried: string[];
  /** The joints of the layout it can be put on. */
  mounts?: string[];
}

/** Radians per pixel when the rotation plane is seen edge-on. */
const EDGE_ON_RADIANS_PER_PIXEL = 0.01;

/**
 * Turn a pointer drag into motion of one joint, measured from where the drag began.
 * Points are CSS pixels from the canvas corner. Rotation accumulates step by step, so
 * it can pass half a turn and stops exactly at a limit until the pointer comes back.
 * A cylindrical joint slides or turns according to the way the drag first goes.
 */
export function jointDrag(joint: DragJoint, camera: OrthographicCamera, size: { width: number; height: number }, start: Point): (to: Point) => JointValues {
  const origin = new Vector3(...joint.origin), axis = new Vector3(...joint.axis).normalize();
  const x = new Vector3(...joint.xAxis).normalize(), y = new Vector3().crossVectors(axis, x);
  camera.updateMatrixWorld(true);
  const toEye = camera.getWorldDirection(new Vector3()).negate();
  const screen = (world: Vector3) => {
    const p = world.clone().project(camera);
    return new Vector2((p.x + 1) * size.width / 2, (1 - p.y) * size.height / 2);
  };
  const perMm = size.height / ((camera.top - camera.bottom) / camera.zoom);
  // Screen pixels covered by one millimetre of travel along the axis.
  const along = screen(origin.clone().add(axis)).sub(screen(origin));
  // The way the near side of the part moves on screen for a positive turn.
  const sweep = screen(origin.clone().add(new Vector3().crossVectors(axis, toEye))).sub(screen(origin));
  if (sweep.lengthSq() < 1e-12) sweep.set(1, 0);
  sweep.normalize();
  const plane = new Plane().setFromNormalAndCoplanarPoint(axis, origin);
  const faces = Math.abs(toEye.dot(axis)) > 0.25;
  const onPlane = (point: Point) => {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(point.x / size.width * 2 - 1, 1 - point.y / size.height * 2), camera);
    // With an orthographic camera the pick ray starts in front of everything, but the plane may be behind it.
    ray.ray.origin.addScaledVector(ray.ray.direction, -1e5);
    return ray.ray.intersectPlane(plane, new Vector3())?.sub(origin) ?? null;
  };
  const angle = (point: Point) => {
    const hit = onPlane(point);
    return hit && hit.lengthSq() > 1e-6 ? Math.atan2(hit.dot(y), hit.dot(x)) : null;
  };
  const first = onPlane(start);
  let lastAngle = angle(start), turned = 0, previous = start;
  let cylinderMode: 'tz' | 'rz' | null = null;

  return to => {
    const delta = new Vector2(to.x - start.x, to.y - start.y);
    const values: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    if (joint.dofs.includes('tx')) {
      const now = onPlane(to);
      if (faces && first && now) {
        now.sub(first);
        values.tx = now.dot(x);
        values.ty = now.dot(y);
      }
      return values;
    }
    let { dofs } = joint;
    if (dofs.length > 1) {
      cylinderMode ??= along.lengthSq() > 1e-6 && Math.abs(delta.dot(along.clone().normalize())) > Math.abs(delta.dot(sweep)) ? 'tz' : 'rz';
      dofs = [cylinderMode];
    }
    if (dofs.includes('tz')) {
      // Looking down the axis there is nothing to follow, so up means forward.
      values.tz = along.length() > perMm * 0.15 ? delta.dot(along) / along.lengthSq() : -delta.y / perMm;
    } else if (dofs.includes('rz')) {
      const now = faces ? angle(to) : null;
      if (faces) {
        if (now !== null && lastAngle !== null) turned += Math.atan2(Math.sin(now - lastAngle), Math.cos(now - lastAngle));
        lastAngle = now ?? lastAngle;
      } else turned += new Vector2(to.x - previous.x, to.y - previous.y).dot(sweep) * EDGE_ON_RADIANS_PER_PIXEL;
      values.rz = turned;
    }
    previous = to;
    return values;
  };
}
