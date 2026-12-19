import { Box3, OrthographicCamera, Vector3 } from 'three';
import type { Vec3 } from './model';

export type StandardView = 'isometric' | 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

/** Direction from the orbit target toward the eye, in Z-up world space. Top and
 * bottom lean a hair toward -Y so screen-up stays defined when looking along Z. */
export const viewDirections: Record<StandardView, Vec3> = {
  isometric: [190, -260, 195],
  front: [0, -1, 0],
  back: [0, 1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, -0.0001, 1],
  bottom: [0, -0.0001, -1],
};

/** The eye direction that looks head-on at a plane with `v` up the screen. Looking along Z,
 * it leans a hair so that screen-up stays defined, as the top and bottom views do. */
export function facingDirection(normal: Vec3, v: Vec3): Vec3 {
  if (Math.abs(normal[2]) < 1 - 1e-9) return normal;
  const lean = -Math.sign(normal[2]) * 0.0001;
  return [normal[0] + v[0] * lean, normal[1] + v[1] * lean, normal[2]];
}

/** Turn the camera around its target without changing distance, zoom or frustum. */
export function orientCamera(camera: OrthographicCamera, target: Vector3, view: StandardView | Vec3): void {
  const distance = camera.position.distanceTo(target) || 100;
  camera.position.copy(target).addScaledVector(new Vector3(...typeof view === 'string' ? viewDirections[view] : view).normalize(), distance);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
}

export function boxCorners(bounds: Box3): Vector3[] {
  return [bounds.min.x, bounds.max.x].flatMap(x =>
    [bounds.min.y, bounds.max.y].flatMap(y =>
      [bounds.min.z, bounds.max.z].map(z => new Vector3(x, y, z))));
}

/** Fit actual world bounds into both viewport axes, preserving viewing direction. */
export function fitCamera(camera: OrthographicCamera, bounds: Box3, aspect: number): Vector3 {
  if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray(), ...camera.position.toArray(), ...camera.quaternion.toArray()].every(Number.isFinite) || !Number.isFinite(aspect) || aspect <= 0) throw new Error('Cannot fit empty bounds or viewport.');
  const center = bounds.getCenter(new Vector3());
  const direction = camera.getWorldDirection(new Vector3());
  const distance = Math.max(bounds.getSize(new Vector3()).length() * 3, 100);
  camera.position.copy(center).addScaledVector(direction, -distance);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  const viewBounds = new Box3().setFromPoints(boxCorners(bounds).map(p => p.applyMatrix4(camera.matrixWorldInverse)));
  const size = viewBounds.getSize(new Vector3());
  const halfHeight = Math.max(size.y, size.x / aspect, 1) / (2 * 0.72);
  camera.left = -halfHeight * aspect;
  camera.right = halfHeight * aspect;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.near = 0.1;
  camera.far = distance * 3;
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  return center;
}

export function resizeCamera(camera: OrthographicCamera, aspect: number): void {
  camera.left = -camera.top * aspect;
  camera.right = camera.top * aspect;
  camera.updateProjectionMatrix();
}

/** Show an area `height` tall around `center`, keeping the viewing direction. Past the furthest the view may be
 * zoomed out, the frustum widens instead; the eye stands back far enough that nothing of that size is cut off. */
export function showHeight(camera: OrthographicCamera, center: Vector3, height: number, minZoom: number): void {
  const distance = Math.max(height * 3, 100);
  camera.position.copy(center).addScaledVector(camera.getWorldDirection(new Vector3()), -distance);
  camera.near = 0.1;
  camera.far = distance * 3;
  const zoom = (camera.top - camera.bottom) / height;
  camera.zoom = Math.max(zoom, minZoom);
  const widen = camera.zoom / zoom;
  camera.left *= widen;
  camera.right *= widen;
  camera.top *= widen;
  camera.bottom *= widen;
  camera.updateProjectionMatrix();
}
