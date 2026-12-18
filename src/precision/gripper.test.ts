import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from './documents';
import { gripperOf, graspWorld, localPoint, midpoint, setGraspPoint } from './grasp';
import { addMate, clampValues, driveMates, jointSweep, mateTree, mateValues, mobility, movableDofs, removeInstance, removeMate } from './mates';
import { couplingRefusal, movingJoints, previewAssembly, previewDuration, setMateCoupling, setMateDrive } from './motion';
import { componentBounds } from './useAssembly';
import { insertComponent } from './placeSources';

const block = (name: string, size: [number, number, number]): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  return part;
};

const PINION_MM = 8;
const QUARTER = Math.PI / 2;

/** A parallel gripper: a grounded body, a pinion on a revolute mate, and two jaws on sliders that follow it. */
function gripper() {
  let assembly: AssemblyDocument = newAssembly('Gripper');
  const add = (name: string, size: [number, number, number]) => {
    const next = insertComponent(assembly, block(name, size));
    assembly = next.assembly;
    return next.instanceId;
  };
  const body = add('Gripper body', [60, 40, 30]), pinion = add('Drive pinion', [16, 16, 6]);
  const left = add('Left jaw', [50, 8, 10]), right = add('Right jaw', [50, 8, 10]);
  const mate = (base: string, baseAnchor: string, moving: string, movingAnchor: string, kind: 'revolute' | 'slider', axis: 'Y' | 'Z', limits: NonNullable<AssemblyDocument['mates'][number]['limits']>) => {
    const next = addMate(assembly, { kind, axis, limits, motion: 'driven', base: { instanceId: base, anchorId: baseAnchor }, moving: { instanceId: moving, anchorId: movingAnchor } });
    assembly = next.assembly;
    return next.mateId;
  };
  const turn = mate(body, '+Z', pinion, '-Z', 'revolute', 'Z', { translationMm: null, rotationRad: [0, QUARTER] });
  const slideLeft = mate(body, '+Y', left, '-Y', 'slider', 'Y', { translationMm: [0, 20], rotationRad: null });
  const slideRight = mate(body, '-Y', right, '+Y', 'slider', 'Y', { translationMm: [-20, 0], rotationRad: null });
  return { assembly, ids: { body, pinion, left, right }, mates: { turn, slideLeft, slideRight } };
}

/** The same gripper with both jaws riding the pinion: the right one the other way. */
function coupled() {
  const built = gripper();
  let { assembly } = built;
  assembly = setMateCoupling(assembly, built.mates.slideLeft, { mateId: built.mates.turn, pinionRadiusMm: PINION_MM });
  assembly = setMateCoupling(assembly, built.mates.slideRight, { mateId: built.mates.turn, pinionRadiusMm: PINION_MM, opposite: true });
  return { ...built, assembly };
}

const travel = (assembly: AssemblyDocument, mateId: string) => mateValues(assembly, assembly.mates.find(item => item.id === mateId)!).tz;
const yOf = (assembly: AssemblyDocument, id: string) => componentBounds(assembly, id).getCenter(new Vector3()).y;

describe('a servo drive for the jaws: a slider that rides a rack on a pinion', () => {
  it('moves both jaws by the pinion radius times its turn, one the other way', () => {
    const { assembly, mates, ids } = coupled();
    const closed = [yOf(assembly, ids.left), yOf(assembly, ids.right)];
    const turned = driveMates(assembly, { [mates.turn]: { rz: 1 } });
    expect(travel(turned, mates.slideLeft)).toBeCloseTo(PINION_MM * 1);
    expect(travel(turned, mates.slideRight)).toBeCloseTo(-PINION_MM * 1);
    // They open together: each moves away from the body, the same distance.
    expect(yOf(turned, ids.left) - closed[0]!).toBeCloseTo(8);
    expect(yOf(turned, ids.right) - closed[1]!).toBeCloseTo(-8);
    // Back to the start closes them again.
    const shut = driveMates(turned, { [mates.turn]: { rz: 0 } });
    expect(travel(shut, mates.slideLeft)).toBeCloseTo(0);
    expect(yOf(shut, ids.left)).toBeCloseTo(closed[0]!);
  });

  it('stops a jaw at its own travel limit, though the pinion may turn on', () => {
    const { assembly, mates } = coupled();
    // A quarter turn is 12.6 mm of rack at 8 mm; limit the jaw to 10.
    const limited = { ...assembly, mates: assembly.mates.map(mate => mate.id === mates.slideLeft ? { ...mate, limits: { translationMm: [0, 10] as [number, number], rotationRad: null } } : mate) };
    const turned = driveMates(limited, { [mates.turn]: { rz: QUARTER } });
    expect(travel(turned, mates.slideLeft)).toBeCloseTo(10);
    expect(travel(turned, mates.slideRight)).toBeCloseTo(-PINION_MM * QUARTER);
    // The pinion keeps to its own limits.
    expect(mateValues(driveMates(assembly, { [mates.turn]: { rz: 9 } }), assembly.mates.find(item => item.id === mates.turn)!).rz).toBeCloseTo(QUARTER);
  });

  it('leaves the jaws no freedom of their own: one control opens and closes the gripper', () => {
    const { assembly, mates } = coupled();
    for (const id of [mates.slideLeft, mates.slideRight]) {
      expect(movableDofs(assembly.mates.find(item => item.id === id)!)).toEqual([]);
      // A request to move a jaw by itself is ignored: the pinion decides.
      const asked = driveMates(assembly, { [id]: { tz: 15 } });
      expect(travel(asked, id)).toBeCloseTo(0);
    }
    // The body is anchored, so the pinion's turn is the one freedom left.
    expect(mobility(assembly).dof).toBe(1);
    expect(mobility(gripper().assembly).dof).toBe(3);
    // Declared driven by the actuator, and with no drive of its own.
    expect(assembly.mates.filter(mate => mate.coupling).map(mate => mate.motion)).toEqual(['driven', 'driven']);
  });

  it('previews opening and closing as one motion, and does not sweep a jaw on its own', () => {
    const { assembly, mates, ids } = coupled();
    expect(movingJoints(assembly).map(joint => joint.mate.id)).toEqual([mates.turn]);
    const duration = previewDuration(assembly);
    expect(duration).toBeGreaterThan(0);
    const gaps = Array.from({ length: 9 }, (_, i) => {
      const at = previewAssembly(assembly, (duration * i) / 8);
      return yOf(at, ids.left) - yOf(at, ids.right);
    });
    const closed = gaps[0]!, widest = Math.max(...gaps);
    // Both jaws leave the closed gap by the same amount at every step, and come back.
    expect(widest - closed).toBeGreaterThan(10);
    expect(gaps[8]).toBeCloseTo(closed);
    for (let i = 0; i < 9; i++) {
      const at = previewAssembly(assembly, (duration * i) / 8);
      expect(yOf(at, ids.left) - yOf(assembly, ids.left)).toBeCloseTo(-(yOf(at, ids.right) - yOf(assembly, ids.right)));
    }
  });

  it('sweeps coupled jaws in a joint sweep too, from the pinion turn it is given', () => {
    const { assembly, mates, ids } = coupled();
    const sweep = jointSweep(assembly);
    const left = (rz: number) => sweep.at(new Map([[mates.turn, { tx: 0, ty: 0, tz: 0, rz }]])).get(ids.left)!.elements[13]!;
    expect(left(1) - left(0)).toBeCloseTo(PINION_MM);
  });

  it('takes a coupling off again, and drops it when the pinion goes', () => {
    const { assembly, mates, ids } = coupled();
    const free = setMateCoupling(assembly, mates.slideLeft, null);
    expect(free.mates.find(mate => mate.id === mates.slideLeft)!.coupling).toBeUndefined();
    expect(movableDofs(free.mates.find(mate => mate.id === mates.slideLeft)!)).toEqual(['tz']);
    expect(removeMate(assembly, mates.turn).mates.some(mate => mate.coupling)).toBe(false);
    expect(removeInstance(assembly, ids.pinion).mates.some(mate => mate.coupling)).toBe(false);
  });

  it('refuses a coupling that has nothing to follow', () => {
    const { assembly, mates } = gripper();
    expect(couplingRefusal(assembly, mates.turn, mates.slideLeft)).toContain('not a slider');
    expect(couplingRefusal(assembly, mates.slideLeft, mates.slideRight)).toContain('not a revolute');
    expect(couplingRefusal(assembly, mates.slideLeft, 'gone')).toContain('no longer');
    expect(() => setMateCoupling(assembly, mates.slideLeft, { mateId: mates.turn, pinionRadiusMm: 0 })).toThrow('above zero');
    expect(() => setMateCoupling(assembly, mates.slideLeft, { mateId: mates.turn, pinionRadiusMm: Number.NaN })).toThrow('above zero');
    const joined = setMateCoupling(assembly, mates.slideLeft, { mateId: mates.turn, pinionRadiusMm: PINION_MM });
    // A pinion that is followed cannot itself be made to follow, and a follower cannot be a pinion.
    expect(couplingRefusal(joined, mates.slideRight, mates.slideLeft)).toContain('not a revolute');
  });

  it('puts the jaw where the pinion says as soon as the coupling is made, and a drive is not kept', () => {
    const built = gripper();
    const turned = driveMates(built.assembly, { [built.mates.turn]: { rz: 1 } });
    const driven = setMateDrive(turned, built.mates.slideLeft, { rotationRadPerS: null, translationMmPerS: 5, rotationRad: null, translationMm: null });
    const next = setMateCoupling(driven, built.mates.slideLeft, { mateId: built.mates.turn, pinionRadiusMm: PINION_MM });
    expect(travel(next, built.mates.slideLeft)).toBeCloseTo(PINION_MM);
    expect(next.mates.find(mate => mate.id === built.mates.slideLeft)).not.toHaveProperty('drive');
  });
});

describe('the gripper, read from its mates', () => {
  it('finds the body, the jaws and the pinion', () => {
    const { assembly, ids, mates } = coupled();
    expect(gripperOf(gripper().assembly)).toBeNull();
    expect(gripperOf(assembly)).toEqual({
      bodyId: ids.body, jawIds: [ids.left, ids.right], pinionMateId: mates.turn, jawMateIds: [mates.slideLeft, mates.slideRight], pinionRadiusMm: PINION_MM,
    });
    expect(mateTree(assembly).joints.find(joint => joint.mate.id === mates.slideLeft)!.parentId).toBe(ids.body);
  });
});

describe('the grasp point', () => {
  it('is kept on the component that holds it, so it moves with it', () => {
    const { assembly, ids } = coupled();
    const middle = midpoint([[0, 10, 0], [0, -10, 0]]);
    expect(middle).toEqual([0, 0, 0]);
    const at = localPoint(assembly, ids.body, [30, 0, 40]);
    const set = setGraspPoint(assembly, { instanceId: ids.body, atMm: at, basis: 'entered' });
    expect(graspWorld(set)).toEqual([30, 0, 40]);
    const moved = { ...set, instances: set.instances.map(item => item.id === ids.body ? { ...item, positionMm: [item.positionMm[0] + 100, item.positionMm[1], item.positionMm[2]] as [number, number, number] } : item) };
    expect(graspWorld(moved)).toEqual([130, 0, 40]);
    expect(graspWorld(assembly)).toBeNull();
    expect(graspWorld(setGraspPoint(set, null))).toBeNull();
  });

  it('is refused on a component the assembly does not have, or without a number', () => {
    const { assembly } = coupled();
    expect(() => setGraspPoint(assembly, { instanceId: 'gone', atMm: [0, 0, 0], basis: 'entered' })).toThrow('Choose a component');
    expect(() => localPoint(assembly, 'gone', [0, 0, 0])).toThrow('Choose a component');
    expect(() => setGraspPoint(assembly, { instanceId: assembly.instances[0]!.id, atMm: [0, Number.NaN, 0], basis: 'entered' })).toThrow('a number for each');
  });

  it('goes when its component is removed', () => {
    const { assembly, ids } = coupled();
    const set = setGraspPoint(assembly, { instanceId: ids.left, atMm: [0, 0, 0], basis: 'between-jaws' });
    expect(removeInstance(set, ids.left).graspPoint).toBeUndefined();
  });
});

describe('saving a gripper', () => {
  it('keeps the coupling and the grasp point through a save and an open, and refuses the ones that cannot be', () => {
    const { assembly, ids, mates } = coupled();
    const set = setGraspPoint(assembly, { instanceId: ids.body, atMm: [30, 20, 45], basis: 'between-jaws' });
    const file = JSON.parse(JSON.stringify(saveDocument(set)));
    const opened = openDocument(file).document as AssemblyDocument;
    expect(opened.graspPoint).toEqual({ instanceId: ids.body, atMm: [30, 20, 45], basis: 'between-jaws' });
    expect(opened.mates.find(mate => mate.id === mates.slideRight)!.coupling).toEqual({ mateId: mates.turn, pinionRadiusMm: PINION_MM, opposite: true });
    const broken = (change: (document: AssemblyDocument) => void) => {
      const copy = JSON.parse(JSON.stringify(file));
      change(copy.document);
      return () => openDocument(copy);
    };
    expect(broken(document => { document.mates.find(mate => mate.id === mates.turn)!.coupling = { mateId: mates.turn, pinionRadiusMm: 8 } as never; })).toThrow();
    expect(broken(document => { document.mates.find(mate => mate.id === mates.slideLeft)!.coupling!.mateId = 'gone'; })).toThrow();
    expect(broken(document => { document.mates.find(mate => mate.id === mates.slideLeft)!.coupling!.mateId = mates.slideRight; })).toThrow();
    expect(broken(document => { document.mates.find(mate => mate.id === mates.slideLeft)!.coupling!.pinionRadiusMm = 0; })).toThrow();
    expect(broken(document => { document.graspPoint!.instanceId = 'gone'; })).toThrow();
    expect(broken(document => { document.graspPoint!.basis = 'guess' as never; })).toThrow();
  });

  it('opens a document saved before couplings, with neither', () => {
    const { assembly } = gripper();
    const file = JSON.parse(JSON.stringify(saveDocument(assembly)));
    file.schema_version = '2.23';
    const opened = openDocument(file).document as AssemblyDocument;
    expect(opened.graspPoint).toBeUndefined();
    expect(opened.mates.every(mate => !mate.coupling)).toBe(true);
    expect(clampValues(opened.mates[0]!, { tx: 0, ty: 0, tz: 0, rz: 5 }).rz).toBeCloseTo(QUARTER);
  });
});
