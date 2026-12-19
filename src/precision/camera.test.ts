import { Box3, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boxCorners, fitCamera, orientCamera, resizeCamera, showHeight, viewDirections, type StandardView } from './camera';

function zUpCamera() {
  const camera = new OrthographicCamera();
  camera.up.set(0, 0, 1);
  camera.position.set(190, -260, 215);
  camera.lookAt(0, 0, 20);
  camera.updateMatrixWorld();
  return camera;
}
const bounds = new Box3(new Vector3(-82, -46, 0), new Vector3(82, 46, 58));

describe('Z-up orthographic camera', () => {
  it.each([1440 / 722, 390 / 722, 2.8])('fits all real world bounds at aspect %s', aspect => {
    const camera = zUpCamera();
    const center = fitCamera(camera, bounds, aspect);
    expect(center.toArray()).toEqual([0, 0, 29]);
    camera.updateMatrixWorld();
    for (const corner of boxCorners(bounds)) {
      const p = corner.project(camera);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(0.721);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(0.721);
      expect(Math.abs(p.z)).toBeLessThan(1);
    }
    const direction = camera.getWorldDirection(new Vector3());
    camera.zoom = 2;
    fitCamera(camera, bounds, aspect);
    expect(camera.zoom).toBe(1);
    expect(camera.getWorldDirection(new Vector3()).distanceTo(direction)).toBeLessThan(1e-10);
    const top = camera.top;
    resizeCamera(camera, 1);
    expect(camera.top).toBe(top);
    expect(camera.right).toBe(top);
  });

  it.each([320, 1080, 2250, 9000])('shows an area %s mm tall whole, without zooming out past the limit', height => {
    const camera = zUpCamera();
    fitCamera(camera, bounds, 1.5);
    const center = new Vector3(100, 0, height / 2), direction = camera.getWorldDirection(new Vector3());
    showHeight(camera, center, height, 0.15);
    camera.updateMatrixWorld();
    expect(center.clone().project(camera).setZ(0).length()).toBeLessThan(1e-9);
    expect(camera.getWorldDirection(new Vector3()).distanceTo(direction)).toBeLessThan(1e-9);
    // Half the area up the screen is its top edge.
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    expect(center.clone().addScaledVector(up, height / 2).project(camera).y).toBeCloseTo(1, 6);
    // What stands a whole area toward the viewer, or away, is not cut off.
    for (const side of [-1, 1]) expect(Math.abs(center.clone().addScaledVector(direction, side * height).project(camera).z)).toBeLessThan(1);
    expect(camera.zoom).toBeGreaterThanOrEqual(0.15);
  });

  it('rejects empty bounds and invalid viewports', () => {
    expect(() => fitCamera(zUpCamera(), new Box3(), 1)).toThrow();
    expect(() => fitCamera(zUpCamera(), bounds, 0)).toThrow();
  });

  const screenAxes: [StandardView, number[], number[]][] = [
    ['front', [1, 0, 0], [0, 0, 1]],
    ['back', [-1, 0, 0], [0, 0, 1]],
    ['right', [0, 1, 0], [0, 0, 1]],
    ['left', [0, -1, 0], [0, 0, 1]],
    ['top', [1, 0, 0], [0, 1, 0]],
    ['bottom', [1, 0, 0], [0, -1, 0]],
  ];
  it.each(screenAxes)('shows the %s view with the expected screen axes, keeping distance', (view, right, up) => {
    const camera = zUpCamera(), target = new Vector3(0, 0, 20);
    const distance = camera.position.distanceTo(target);
    orientCamera(camera, target, view);
    expect(camera.position.distanceTo(target)).toBeCloseTo(distance, 8);
    expect(camera.position.clone().sub(target).normalize().distanceTo(new Vector3(...viewDirections[view]).normalize())).toBeLessThan(1e-8);
    new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).toArray().forEach((v, i) => expect(v).toBeCloseTo(right[i], 3));
    new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).toArray().forEach((v, i) => expect(v).toBeCloseTo(up[i], 3));
  });
});
