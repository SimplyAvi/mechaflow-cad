import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createGeometry, type SolidFeature } from './model';
import { bestSnap, fitTargets, placeTarget, targetsOfMesh, type Target } from './snap';

const box = (size: [number, number, number]): SolidFeature => ({ kind: 'box', size });
/** A 40 by 30 mm plate, 10 mm thick, with one 6 mm hole through its middle. */
const plate: SolidFeature = {
  kind: 'profile-extrusion', plane: 'XY', depthMm: 10,
  profile: {
    points: [{ id: 'a', uv: [0, 0] }, { id: 'b', uv: [40, 0] }, { id: 'c', uv: [40, 30] }, { id: 'd', uv: [0, 30] }, { id: 'h', uv: [20, 15] }],
    entities: [
      { id: 'l1', kind: 'line', start: 'a', end: 'b' }, { id: 'l2', kind: 'line', start: 'b', end: 'c' },
      { id: 'l3', kind: 'line', start: 'c', end: 'd' }, { id: 'l4', kind: 'line', start: 'd', end: 'a' },
      { id: 'hole', kind: 'circle', center: 'h', radius: 3 },
    ],
  },
};
const faceUp = (target: Target) => target.kind === 'face' && target.normal[2] > 0.99;
const placed = (feature: SolidFeature, id: string, at: [number, number, number]): Target[] =>
  targetsOfMesh(createGeometry(feature)).map(target => placeTarget(target, new Matrix4().makeTranslation(...at), id));

describe('targets of a mesh', () => {
  it('finds the six flat faces of a box and no round ones', () => {
    const targets = targetsOfMesh(createGeometry(box([20, 10, 5])));
    expect(targets.filter(target => target.kind === 'face')).toHaveLength(6);
    expect(targets.filter(target => target.kind === 'round')).toHaveLength(0);
    const top = targets.find(target => target.kind === 'face' && target.normal[2] > 0.99);
    expect(top?.kind === 'face' && top.areaMm2).toBeCloseTo(200, 3);
  });

  it('finds the hole through a plate, with its axis, size and that it is a hole', () => {
    const round = targetsOfMesh(createGeometry(plate)).filter(target => target.kind === 'round');
    expect(round).toHaveLength(1);
    const [hole] = round;
    if (hole.kind !== 'round') throw Error('expected a round face');
    expect(hole.hole).toBe(true);
    expect(hole.radiusMm).toBeCloseTo(3, 1);
    expect(Math.abs(hole.axis[2])).toBeCloseTo(1, 3);
    expect(hole.center[0]).toBeCloseTo(20, 2);
    expect(hole.center[1]).toBeCloseTo(15, 2);
    expect(hole.lengthMm).toBeCloseTo(10, 2);
  });

  it('finds the side of a shaft as a round face that is not a hole', () => {
    const round = targetsOfMesh(createGeometry({ kind: 'cylinder', radius: 2.5, length: 16 })).filter(target => target.kind === 'round');
    expect(round).toHaveLength(1);
    expect(round[0].kind === 'round' && round[0].hole).toBe(false);
  });
});

describe('fitting two targets', () => {
  it('turns a face to meet another face to face and lays it on the plane', () => {
    const base = placed(box([40, 40, 10]), 'base', [0, 0, 0]).find(faceUp)!;
    // A block lying on its side a little above the base, one face tilted not at all.
    const block = placed(box([10, 10, 10]), 'block', [0, 0, 8]);
    const underside = block.find(target => target.kind === 'face' && target.normal[2] < -0.99)!;
    const fit = fitTargets(underside, base)!;
    const after = new Vector3(...underside.center).applyMatrix4(fit.transform);
    expect(after.z).toBeCloseTo(base.center[2], 6);
    // Its x and y are where it was dropped.
    expect(after.x).toBeCloseTo(underside.center[0], 6);
    // The frame they meet in has z along the base's outward direction.
    expect(new Vector3().setFromMatrixColumn(fit.frame, 2).z).toBeCloseTo(1, 6);
  });

  it('turns the part when its face is not facing the other', () => {
    const base = placed(box([40, 40, 10]), 'base', [0, 0, 0]).find(faceUp)!;
    const block = placed(box([10, 10, 10]), 'block', [0, 0, 20]);
    // Its +X face is brought to the plane: the part has to turn a quarter about Y.
    const side = block.find(target => target.kind === 'face' && target.normal[0] > 0.99)!;
    const fit = fitTargets(side, base)!;
    const normal = new Vector3(...(side.kind === 'face' ? side.normal : [0, 0, 0] as const)).transformDirection(fit.transform);
    expect(normal.z).toBeCloseTo(-1, 6);
  });

  it('brings a shaft onto the axis of a hole, keeping its place along it', () => {
    const hole = placed(plate, 'plate', [100, 0, 0]).find(target => target.kind === 'round')!;
    const shaft = placed({ kind: 'cylinder', radius: 2.5, length: 16 }, 'screw', [0, 0, 30]).find(target => target.kind === 'round')!;
    const fit = fitTargets(shaft, hole)!;
    const at = new Vector3(...shaft.center).applyMatrix4(fit.transform);
    expect(at.x).toBeCloseTo(120, 2);
    expect(at.y).toBeCloseTo(15, 2);
    expect(at.z).toBeCloseTo(30, 2);
  });

  it('will not mate a face to a round face', () => {
    const [face] = placed(box([4, 4, 4]), 'a', [0, 0, 0]);
    const hole = placed(plate, 'b', [0, 0, 0]).find(target => target.kind === 'round')!;
    expect(fitTargets(face, hole)).toBeNull();
  });
});

describe('what snaps while a part is dragged', () => {
  it('picks the face that is near and facing, and nothing when everything is far', () => {
    const base = placed(box([40, 40, 10]), 'base', [0, 0, 0]);
    const near = placed(box([10, 10, 10]), 'block', [0, 0, 11]);
    expect(bestSnap(near, base, { distanceMm: 5 })?.base.kind).toBe('face');
    const far = placed(box([10, 10, 10]), 'block', [0, 0, 60]);
    expect(bestSnap(far, base, { distanceMm: 5 })).toBeNull();
  });

  it('snaps a shaft that is over a hole, and not one far to the side', () => {
    const holes = placed(plate, 'plate', [0, 0, 0]);
    const over = placed({ kind: 'cylinder', radius: 2.5, length: 16 }, 'screw', [21, 14, 20]);
    expect(bestSnap(over, holes, { distanceMm: 4 })?.moving.kind).toBe('round');
    const aside = placed({ kind: 'cylinder', radius: 2.5, length: 16 }, 'screw', [300, 14, 20]);
    expect(bestSnap(aside, holes, { distanceMm: 4 })).toBeNull();
  });

  it('never snaps a part to itself', () => {
    const own = placed(box([10, 10, 10]), 'same', [0, 0, 0]);
    expect(bestSnap(own, own, { distanceMm: 50 })).toBeNull();
  });
});
