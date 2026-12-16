import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { jointDrag, type DragJoint } from './jointDrag';

const size = { width: 800, height: 800 };
/** 400 mm across 800 px, so 2 px per millimetre, looking from `eye` at the origin. */
function view(eye: [number, number, number], up: [number, number, number] = [0, 0, 1]) {
  const camera = new OrthographicCamera(-200, 200, 200, -200, 0.1, 5000);
  camera.up.set(...up);
  camera.position.set(...eye);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const screen = (x: number, y: number, z: number) => {
    const p = new Vector3(x, y, z).project(camera);
    return { x: (p.x + 1) * 400, y: (1 - p.y) * 400 };
  };
  return { camera, screen };
}
const joint = (dofs: DragJoint['dofs'], axis: [number, number, number] = [0, 0, 1]): DragJoint => ({ dofs, origin: [0, 0, 0], axis, xAxis: axis[0] ? [0, 1, 0] : [1, 0, 0] });

describe('joint drag', () => {
  it('turns with the pointer around the axis, past half a turn', () => {
    const { camera, screen } = view([0, -0.001, 500], [0, 1, 0]);
    const move = jointDrag(joint(['rz']), camera, size, screen(50, 0, 0));
    expect(move(screen(0, 50, 0)).rz).toBeCloseTo(Math.PI / 2);
    expect(move(screen(-50, 0, 0)).rz).toBeCloseTo(Math.PI);
    expect(move(screen(0, -50, 0)).rz).toBeCloseTo(Math.PI * 1.5);
  });

  it('still turns when the rotation plane is seen edge-on', () => {
    const { camera, screen } = view([0, -500, 0]);
    // Looking along -Y at a Z axis: the near side moves toward +X for a positive turn.
    const move = jointDrag(joint(['rz']), camera, size, screen(0, -20, 0));
    expect(move(screen(30, -20, 0)).rz).toBeCloseTo(0.6);
  });

  it('slides by the distance moved along the axis on screen', () => {
    const { camera, screen } = view([0, -500, 0]);
    const move = jointDrag(joint(['tz']), camera, size, screen(0, 0, 0));
    expect(move(screen(40, 0, 25)).tz).toBeCloseTo(25);
  });

  it('slides a cylindrical joint or turns it, according to the first movement', () => {
    const { camera, screen } = view([0, -500, 0]);
    const slide = jointDrag(joint(['tz', 'rz']), camera, size, screen(0, 0, 0));
    expect(slide(screen(2, 0, 30))).toMatchObject({ tz: expect.closeTo(30), rz: 0 });
    const turn = jointDrag(joint(['tz', 'rz']), camera, size, screen(0, 0, 0));
    expect(turn(screen(30, 0, 2))).toMatchObject({ tz: 0, rz: expect.closeTo(0.6) });
  });

  it('moves a planar joint over its plane', () => {
    const { camera, screen } = view([0, -0.001, 500], [0, 1, 0]);
    const move = jointDrag(joint(['tx', 'ty', 'rz']), camera, size, screen(10, 10, 0));
    expect(move(screen(35, -5, 0))).toMatchObject({ tx: expect.closeTo(25), ty: expect.closeTo(-15), rz: 0 });
  });
});
