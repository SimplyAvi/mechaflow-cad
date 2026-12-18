import { Box3, Euler, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createGeometry, type SolidFeature } from './model';
import { aimAt, footOf, restAt, turned, turnedBox, turnRotation, unturned, type AimInput } from './placement';
import { placeTarget, targetsOfMesh, type Target } from './snap';

const box = (size: [number, number, number]): SolidFeature => ({ kind: 'box', size });
const solid = (feature: SolidFeature) => {
  const geometry = createGeometry(feature);
  geometry.computeBoundingBox();
  return { box: geometry.boundingBox!, targets: targetsOfMesh(geometry) };
};
const targetsAt = (feature: SolidFeature, position: [number, number, number]): Target[] =>
  solid(feature).targets.map(target => placeTarget(target, new Matrix4().makeTranslation(...position), 'base'));
const up = new Vector3(0, 0, 1);
const aim = (carried: SolidFeature, over: AimInput['over'], floor = new Vector3(), turn = unturned) =>
  aimAt({ instanceId: 'held', ...solid(carried), turn, floor, over, toViewer: up });
const close = (actual: readonly number[], expected: readonly number[]) => actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 2));

describe('where a carried part stands', () => {
  it('rests its underside on the point, centred over it, in whole millimetres', () => {
    expect(aim(box([20, 10, 6]), null, new Vector3(30.4, -12.6, 0))).toEqual({ positionMm: [30, -13, 3], snap: null });
  });

  it('turns by quarters about its own middle, staying over the same spot', () => {
    const { box: bounds } = solid(box([20, 10, 6]));
    const turn = turned(unturned, 'y', 1);
    turnRotation(turn).forEach((angle, i) => expect(angle).toBeCloseTo([0, Math.PI / 2, 0][i], 7));
    close(turnedBox(bounds, turn).getSize(new Vector3()).toArray(), [6, 10, 20]);
    const before = restAt(bounds, unturned, new Vector3(5, 5, 0));
    expect(restAt(bounds, turn, footOf(bounds, unturned, before))).toEqual([5, 5, 10]);
    // Four quarters and one back both bring it round.
    close(turned(turned(turn, 'y', -1), 'z', 1), turned(unturned, 'z', 1));
  });

  it('stands a part whose origin is not its middle by what it looks like', () => {
    const bounds = new Box3(new Vector3(0, 0, -5), new Vector3(10, 4, 15));
    expect(restAt(bounds, unturned, new Vector3(100, 0, 0))).toEqual([95, -2, 5]);
  });
});

describe('met against what is under the pointer', () => {
  const plate = box([100, 80, 10]);

  it('lays its own underside on a face, at the point, and says which faces mate', () => {
    const top = targetsAt(plate, [0, 0, 5]).find(target => target.kind === 'face' && target.normal[2] > 0.99)!;
    const { positionMm, snap } = aim(box([20, 10, 6]), { target: top, at: new Vector3(12.3, -7.8, 10) });
    expect(positionMm).toEqual([12, -8, 13]);
    expect(snap!.moving).toMatchObject({ instanceId: 'held', kind: 'face' });
    expect(snap!.base).toBe(top);
    // The mate it would make moves it no further.
    close(new Vector3(...positionMm).applyMatrix4(snap!.fit.transform).toArray(), positionMm);
  });

  it('meets a side face with the face of its own that points the other way, without turning', () => {
    const side = targetsAt(plate, [0, 0, 5]).find(target => target.kind === 'face' && target.normal[0] > 0.99)!;
    const { positionMm } = aim(box([20, 10, 6]), { target: side, at: new Vector3(50, 4, 5) });
    expect(positionMm).toEqual([60, 4, 5]);
  });

  it('mates a turned part flush along its whole face, on a plane that is no whole micrometre', () => {
    // A side face 1/16 in from the origin, met by a bar turned a quarter so its long side lies along it.
    const x = 1.5875, side = targetsAt(plate, [x - 50, 0, 5]).find(target => target.kind === 'face' && target.normal[0] > 0.99)!;
    const turn = turned(unturned, 'z', 1);
    const { positionMm, snap } = aim(box([100, 20, 10]), { target: side, at: new Vector3(x, 4, 5) }, new Vector3(), turn);
    const recorded = new Matrix4().makeRotationFromEuler(new Euler(...turnRotation(turn))).setPosition(...positionMm).premultiply(snap!.fit.transform);
    for (const end of [-50, 50]) expect(new Vector3(end, 10, 0).applyMatrix4(recorded).x).toBeCloseTo(x, 5);
  });

  it('puts a shaft into a hole, and leaves alone a shaft too big to enter', () => {
    const thick: SolidFeature = { kind: 'cylinder', radius: 5, length: 7 }, pin: SolidFeature = { kind: 'cylinder', radius: 3, length: 20 };
    // A hole is a cylinder seen from inside.
    const hole = { kind: 'round', hole: true, center: [0, 0, 5], axis: [0, 0, 1], radiusMm: 3.2, lengthMm: 10, instanceId: 'base', triangles: [] } satisfies Target;
    const entered = aim(pin, { target: hole, at: new Vector3(3, 0, 10) });
    // It goes in until its end is flush with the mouth, as a pin is pressed home.
    expect(entered.positionMm).toEqual([0, 0, 0]);
    expect(entered.snap).toMatchObject({ moving: { instanceId: 'held', kind: 'round', hole: false }, base: hole });
    const fat = aim(thick, { target: hole, at: new Vector3(3, 0, 10) }, new Vector3(3, 0, 0));
    expect(fat.snap).toBeNull();
  });
});
