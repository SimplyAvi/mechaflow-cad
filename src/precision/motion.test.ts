import { describe, expect, it } from 'vitest';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, newPart, type AssemblyDocument, type MateDrive, type PartDocument } from './documents';
import { addMate, driveMates, drivenJoint, mateValues, mobility, setGrounded, setMateLimits, type MateInput } from './mates';
import {
  componentMotions, drivePastLimits, movingJoints, previewAssembly, previewDuration, previewSlowed, previewValues,
  setMateDrive, setMateMotion, setMotionRole,
} from './motion';
import { insertComponent } from './placeSources';

const bar = (name: string): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  return part;
};

/** Links mated end to end along X; the first is grounded. */
function chain(kinds: MateInput['kind'][], limits: MateInput['limits'] = null) {
  let assembly = newAssembly();
  const ids = Array.from({ length: kinds.length + 1 }, (_, i) => {
    const next = insertComponent(assembly, bar(`Link ${i + 1}`));
    assembly = next.assembly;
    return next.instanceId;
  });
  const mates = kinds.map((kind, i) => {
    const next = addMate(assembly, { kind, axis: 'Z', limits, base: { instanceId: ids[i], anchorId: '+X' }, moving: { instanceId: ids[i + 1], anchorId: '-X' } });
    assembly = next.assembly;
    return next.mateId;
  });
  return { assembly, ids, mates };
}

const roles = (assembly: AssemblyDocument) => assembly.instances.map(item => componentMotions(assembly).get(item.id)!.role);
const drive = (more: Partial<MateDrive>): MateDrive => ({ rotationRadPerS: null, translationMmPerS: null, rotationRad: null, translationMm: null, ...more });
const quarter = Math.PI / 2;

describe('motion roles', () => {
  it('reads ground from the instance and the rest from the joint a component hangs from', () => {
    const { assembly } = chain(['revolute', 'fastened']);
    expect(roles(assembly)).toEqual(['ground', 'free', 'static']);
    expect(roles(setMateMotion(assembly, assembly.mates[0].id, 'driven'))).toEqual(['ground', 'driven', 'static']);
  });

  it('calls a component with nothing to hang from free, and a loop unsolved', () => {
    const { assembly, ids } = chain(['revolute']);
    expect(roles(setGrounded(assembly, ids[0], false))).toEqual(['free', 'free']);
    const looped = structuredClone(assembly);
    looped.instances[0].grounded = false;
    looped.mates.push({ ...structuredClone(looped.mates[0]), id: 'extra', ends: [looped.mates[0].ends[1], looped.mates[0].ends[0]] });
    expect(roles(looped)).toEqual([null, null]);
  });

  it('declares a role on the component through its joint, and releases it from ground first', () => {
    const { assembly, ids } = chain(['revolute', 'revolute']);
    const driven = setMotionRole(assembly, ids[2], 'driven');
    expect(driven.mates.map(mate => mate.motion)).toEqual([null, 'driven']);
    expect(roles(setMotionRole(driven, ids[2], 'static'))).toEqual(['ground', 'free', 'static']);
    const floated = setMotionRole(assembly, ids[0], 'free');
    expect(floated.instances[0].grounded).toBe(false);
    expect(roles(setMotionRole(floated, ids[1], 'ground'))).toEqual(['free', 'ground', 'free']);
  });

  it('refuses a role the assembly cannot give', () => {
    const { assembly, ids } = chain(['fastened']);
    expect(() => setMotionRole(assembly, ids[1], 'free')).toThrow('fastened, so it cannot move');
    expect(() => setMotionRole(assembly, ids[1], 'ground')).toThrow('already held by anchored Link 1');
    expect(() => setMotionRole(assembly, ids[0], 'driven')).toThrow('Link 1 has no mate to move against');
  });

  it('keeps a drive only on a driven mate', () => {
    const { assembly, mates } = chain(['revolute']);
    expect(() => setMateDrive(assembly, mates[0], drive({ rotationRadPerS: 1 }))).toThrow('Only a driven mate');
    const driven = setMateDrive(setMateMotion(assembly, mates[0], 'driven'), mates[0], drive({ rotationRad: [-1, 1] }));
    expect(openDocument(saveDocument(driven)).document).toEqual(driven);
    expect(setMateMotion(driven, mates[0], 'free').mates[0]).not.toHaveProperty('drive');
  });

  it('holds a static joint through driving, dragging and the freedom count', () => {
    const built = chain(['revolute', 'revolute']);
    const bent = driveMates(built.assembly, { [built.mates[1]]: { rz: quarter } });
    const held = setMateMotion(bent, built.mates[1], 'static');
    expect(mobility(bent).dof).toBe(2);
    expect(mobility(held).dof).toBe(1);
    const asked = driveMates(held, { [built.mates[1]]: { rz: 0 } });
    asked.instances.forEach((item, i) => item.positionMm.forEach((value, axis) => expect(value).toBeCloseTo(held.instances[i].positionMm[axis], 6)));
    // Dragging the tip moves the joint before the held one.
    expect(drivenJoint(held, built.ids[2])!.mate.id).toBe(built.mates[0]);
  });
});

describe('kinematic preview', () => {
  const limits = { translationMm: null, rotationRad: [-quarter, quarter] as [number, number] };

  it('places the components where the mate solver does, inside every limit, without editing', () => {
    const { assembly, mates } = chain(['revolute', 'revolute'], limits);
    const saved = structuredClone(assembly);
    for (const seconds of [0, 0.7, 2, 5.3, 11]) {
      const values = previewValues(assembly, seconds);
      const posed = previewAssembly(assembly, seconds);
      expect(posed.instances).toEqual(driveMates(assembly, values).instances);
      for (const [i, id] of mates.entries()) {
        const rz = mateValues(posed, posed.mates[i]).rz;
        expect(rz).toBeCloseTo(values[id].rz!, 6);
        expect(Math.abs(rz)).toBeLessThanOrEqual(quarter + 1e-9);
      }
    }
    expect(assembly).toEqual(saved);
  });

  it('starts where the joints are and leaves anchored and static components still', () => {
    const { assembly, ids, mates } = chain(['revolute', 'fastened', 'revolute']);
    const held = setMateMotion(assembly, mates[0], 'static');
    expect(movingJoints(held).map(joint => joint.mate.id)).toEqual([mates[2]]);
    expect(previewAssembly(held, 0).instances).toEqual(held.instances);
    const later = previewAssembly(held, 1);
    expect(later.instances.slice(0, 3)).toEqual(held.instances.slice(0, 3));
    expect(later.instances.find(item => item.id === ids[3])!.positionMm).not.toEqual(held.instances[3].positionMm);
  });

  it('sweeps a drive at its speed, there and back across its range', () => {
    const built = chain(['revolute']);
    const assembly = setMateDrive(setMateMotion(built.assembly, built.mates[0], 'driven'), built.mates[0], drive({ rotationRadPerS: 0.5, rotationRad: [0, 1] }));
    const rz = (seconds: number) => previewValues(assembly, seconds)[built.mates[0]].rz!;
    expect(rz(1)).toBeCloseTo(0.5);
    expect(rz(2)).toBeCloseTo(1);
    expect(rz(3)).toBeCloseTo(0.5);
    expect(previewDuration(assembly)).toBeCloseTo(4);
    expect(previewSlowed(assembly)).toBe(false);
  });

  it('lets the joint limits win over the drive, and caps a speed too fast to see', () => {
    const built = chain(['revolute'], limits);
    const assembly = setMateDrive(setMateMotion(built.assembly, built.mates[0], 'driven'), built.mates[0], drive({ rotationRadPerS: 300, rotationRad: [0, 3] }));
    expect(drivePastLimits(assembly.mates[0])).toBe(true);
    expect(previewSlowed(assembly)).toBe(true);
    for (let seconds = 0; seconds < 3; seconds += 0.13) {
      const rz = previewValues(assembly, seconds)[built.mates[0]].rz!;
      expect(rz).toBeGreaterThanOrEqual(0);
      expect(rz).toBeLessThanOrEqual(quarter);
    }
    expect(previewValues(assembly, 0.25)[built.mates[0]].rz).toBeCloseTo(Math.PI / 4);
    expect(drivePastLimits(setMateLimits(assembly, built.mates[0], null).mates[0])).toBe(false);
  });

  it('turns an unlimited joint all the way round and slides an unlimited one a short way', () => {
    const turn = chain(['revolute']), slide = chain(['slider']);
    expect(previewValues(turn.assembly, 6)[turn.mates[0]].rz).toBeCloseTo(6 * Math.PI / 4);
    for (let seconds = 0; seconds < 5; seconds += 0.3) {
      expect(Math.abs(previewValues(slide.assembly, seconds)[slide.mates[0]].tz!)).toBeLessThanOrEqual(25);
    }
  });
});
