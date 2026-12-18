import { Box3, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createGeometry, type SolidFeature } from './model';
import { viewDirections } from './camera';
import { bestSnap, dropOnto, fitTargets, placeTarget, snapAt, targetsOfMesh, type Target } from './snap';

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

describe('straight edges', () => {
  const edges = (targets: Target[]) => targets.filter(target => target.kind === 'edge');

  it('finds the twelve edges of a box, each with the two faces that meet in it', () => {
    const found = edges(placed(box([40, 30, 10]), 'box', [0, 0, 0]));
    expect(found).toHaveLength(12);
    expect(found.map(edge => edge.kind === 'edge' && Math.round(edge.lengthMm)).sort((a, b) => Number(a) - Number(b))).toEqual([10, 10, 10, 10, 30, 30, 30, 30, 40, 40, 40, 40]);
    for (const edge of found) {
      if (edge.kind !== 'edge') continue;
      expect(new Vector3(...edge.normals[0]).dot(new Vector3(...edge.normals[1]))).toBeCloseTo(0, 6);
    }
  });

  it('takes no edge from the rim of a hole or the side of a shaft', () => {
    expect(edges(placed(plate, 'plate', [0, 0, 0]))).toHaveLength(12);
    expect(edges(placed({ kind: 'cylinder', radius: 2.5, length: 16 }, 'screw', [0, 0, 0]))).toHaveLength(0);
  });

  it('lays one edge along another, without putting the part inside the other', () => {
    const base = placed(box([40, 40, 10]), 'base', [0, 0, 0]), block = placed(box([10, 10, 10]), 'block', [0, 0, 40]);
    /** The edge along X where the faces pointing along `y` and `z` meet. */
    const along = (targets: Target[], y: number, z: number) => edges(targets).find(edge => edge.kind === 'edge' && Math.abs(edge.direction[0]) > 0.99
      && edge.normals.some(n => n[1] * y > 0.9) && edge.normals.some(n => n[2] * z > 0.9))!;
    const top = along(base, -1, 1);
    // The block's own top front edge onto the base's: straight across, the two would share their material.
    const fit = fitTargets(along(block, -1, 1), top)!;
    const center = new Box3();
    for (const face of block.filter(target => target.kind === 'face')) center.expandByPoint(new Vector3(...face.center).applyMatrix4(fit.transform));
    const at = center.getCenter(new Vector3()), line = new Vector3(...top.center);
    expect(at.y < line.y - 4 || at.z > line.z + 4).toBe(true);
    expect(new Vector3().setFromMatrixColumn(fit.frame, 2).x).toBeCloseTo(1, 6);
    expect(new Vector3().setFromMatrixPosition(fit.frame).y).toBeCloseTo(line.y, 6);
    expect(new Vector3().setFromMatrixPosition(fit.frame).z).toBeCloseTo(line.z, 6);
  });
});

describe('dropping a part onto another', () => {
  it('stacks a hole on a hole rather than passing one plate through the other', () => {
    const under = placed(plate, 'under', [0, 0, 0]).find(target => target.kind === 'round')!;
    const over = placed(plate, 'over', [3, 2, 0]).find(target => target.kind === 'round')!;
    const fit = fitTargets(over, under)!;
    const at = new Vector3(...over.center).applyMatrix4(fit.transform);
    expect([at.x, at.y]).toEqual([expect.closeTo(under.center[0], 3), expect.closeTo(under.center[1], 3)]);
    expect(Math.abs(at.z - under.center[2])).toBeCloseTo(10, 2);
  });

  it('puts a level plate on top when it is dragged in the Top view, whichever way the pointer drifts', () => {
    const under = placed(plate, 'under', [0, 0, 0]).find(target => target.kind === 'round')!;
    const eye = new Vector3(...viewDirections.top).normalize();
    const restsAt = (from: [number, number, number], to: [number, number, number]) => {
      // A free drag slides the part across the screen, so it follows the view's slight lean.
      const drag = new Vector3(...to).sub(new Vector3(...from)).projectOnPlane(eye);
      const over = placed(plate, 'over', new Vector3(...from).add(drag).toArray()).find(target => target.kind === 'round')!;
      return new Vector3(...over.center).applyMatrix4(fitTargets(over, under)!.transform).z - under.center[2];
    };
    for (const drift of [-1, 0, 1]) expect(restsAt([60, 0, 0], [1, drift, 0]), `drift ${drift} mm`).toBeCloseTo(10, 2);
    // A drag right across a large robot leans no further than that.
    expect(restsAt([0, 800, 0], [0, 0, 0])).toBeCloseTo(10, 2);
    expect(restsAt([0, -800, 0], [0, 0, 0])).toBeCloseTo(10, 2);
    // A plate that really was lower still goes underneath.
    expect(restsAt([60, 0, -1], [1, 0, -1])).toBeCloseTo(-10, 2);
  });

  it('gives the face under the pointer the dragged face that already looks at it', () => {
    const base = placed(box([40, 40, 10]), 'base', [0, 0, 0]);
    const block = placed(box([10, 10, 10]), 'block', [0, 0, 80]);
    const found = dropOnto(block, base.find(faceUp)!)!;
    expect(found.moving.kind === 'face' && found.moving.normal[2]).toBeCloseTo(-1, 6);
    // Nothing of its own kind to join it to is no drop at all.
    expect(dropOnto(block, placed(plate, 'plate', [0, 0, 0]).find(target => target.kind === 'round')!)).toBeNull();
  });

  it('prefers a shaft over its hole to what the pointer is on, and the pointer to a near face', () => {
    const holes = placed(plate, 'plate', [0, 0, 0]);
    const top = holes.find(faceUp)!;
    const screw = placed({ kind: 'cylinder', radius: 2.5, length: 16 }, 'screw', [21, 14, 20]);
    expect(snapAt(screw, holes, top, { distanceMm: 4 })?.base.kind).toBe('round');
    const block = placed(box([10, 10, 10]), 'block', [0, 0, 11]);
    const other = placed(box([20, 20, 5]), 'other', [100, 0, 0]);
    expect(snapAt(block, [...holes, ...other], other.find(faceUp)!, { distanceMm: 5 })?.base.instanceId).toBe('other');
    expect(snapAt(block, holes, null, { distanceMm: 5 })?.base.instanceId).toBe('plate');
  });
});
