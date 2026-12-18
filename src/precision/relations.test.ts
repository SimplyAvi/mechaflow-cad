import { describe, expect, it } from 'vitest';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from './documents';
import { addMate, driveMates, setGrounded, type MateInput } from './mates';
import { setMateCoupling, setMateMotion } from './motion';
import { jointSentence, relationOf } from './relations';
import { insertComponent } from './placeSources';

const bar = (name: string): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  return part;
};

function build(...names: string[]) {
  let assembly = newAssembly();
  const id: Record<string, string> = {};
  for (const name of names) {
    const next = insertComponent(assembly, bar(name));
    assembly = next.assembly;
    id[name] = next.instanceId;
  }
  return { assembly, id };
}

function join(assembly: AssemblyDocument, base: string, moving: string, kind: MateInput['kind'], limits: MateInput['limits'] = null, axis: MateInput['axis'] = 'Z') {
  const next = addMate(assembly, { kind, axis, limits, base: { instanceId: base, anchorId: '+X' }, moving: { instanceId: moving, anchorId: '-X' } });
  return { assembly: next.assembly, mate: next.mateId };
}

const turns = (from: number, to: number) => ({ translationMm: null, rotationRad: [from * Math.PI / 180, to * Math.PI / 180] as [number, number] });
const travel = (from: number, to: number) => ({ translationMm: [from, to] as [number, number], rotationRad: null });

/** An anchored base, an upper arm that turns on it and a forearm that turns on the upper arm. */
function arm() {
  const { assembly, id } = build('Base plate', 'Upper arm', 'Forearm', 'Gripper', 'Spare');
  const shoulder = join(assembly, id['Base plate'], id['Upper arm'], 'revolute', turns(-90, 90));
  const elbow = join(shoulder.assembly, id['Upper arm'], id.Forearm, 'revolute', turns(-30, 120));
  const wrist = join(elbow.assembly, id.Forearm, id.Gripper, 'fastened');
  return { assembly: wrist.assembly, id, shoulder: shoulder.mate, elbow: elbow.mate, wrist: wrist.mate };
}

const names = (assembly: AssemblyDocument, ids: string[]) => ids.map(id => assembly.instances.find(item => item.id === id)!.name).sort();
const mateOf = (assembly: AssemblyDocument, id: string) => assembly.mates.find(item => item.id === id)!;

describe('what a part is joined to, in words', () => {
  it('says who turns on whom, with the range of the turn', () => {
    const { assembly, shoulder, elbow, wrist } = arm();
    expect(jointSentence(assembly, mateOf(assembly, shoulder), 'mm')).toBe('Upper arm turns on Base plate, ±90°');
    expect(jointSentence(assembly, mateOf(assembly, elbow), 'mm')).toBe('Forearm turns on Upper arm, -30 to 120°');
    expect(jointSentence(assembly, mateOf(assembly, wrist), 'mm')).toBe('Gripper is fixed to Forearm');
  });

  it('gives a range from the moving part, whichever side of the mate that is', () => {
    const { assembly, id } = build('Base plate', 'Arm');
    // The mate is made the other way round: its second side is the part that stays.
    const made = join(assembly, id.Arm, id['Base plate'], 'revolute', turns(-30, 120));
    const anchored = setGrounded(setGrounded(made.assembly, id['Base plate'], true), id.Arm, false);
    expect(jointSentence(anchored, mateOf(anchored, made.mate), 'mm')).toBe('Arm turns on Base plate, -120 to 30°');
  });

  it('says a slide in the units on screen, a face it rests on, and a jaw carried by a pinion', () => {
    const { assembly, id } = build('Body', 'Pinion', 'Jaw', 'Motor');
    const pinion = join(assembly, id.Body, id.Pinion, 'revolute', turns(0, 90));
    const jaw = join(pinion.assembly, id.Body, id.Jaw, 'slider', travel(-20, 20), 'Y');
    expect(jointSentence(jaw.assembly, mateOf(jaw.assembly, jaw.mate), 'cm')).toBe('Jaw slides on Body, ±2 cm');
    const followed = setMateCoupling(jaw.assembly, jaw.mate, { mateId: pinion.mate, pinionRadiusMm: 8 });
    expect(jointSentence(followed, mateOf(followed, jaw.mate), 'mm')).toBe('Jaw slides on Body as Pinion turns, ±20 mm');
    const rested = join(followed, id.Body, id.Motor, 'planar');
    const held = setMateMotion(rested.assembly, rested.mate, 'static');
    expect(jointSentence(held, mateOf(held, rested.mate), 'mm')).toBe('Motor rests on Body');
  });
});

describe('what goes with a part', () => {
  it('is what a drag of it would move, with the joint that drag would turn', () => {
    const { assembly, id, elbow, shoulder } = arm();
    const upper = relationOf(assembly, { kind: 'component', id: id['Upper arm'] }, 'mm')!;
    expect(names(assembly, upper.moves)).toEqual(['Forearm', 'Gripper', 'Upper arm']);
    expect(upper.freedom).toMatchObject({ dofs: ['rz'], turn: { from: -Math.PI / 2, to: Math.PI / 2, at: 0 } });
    expect(upper.text).toBe('Upper arm turns on Base plate, ±90°');
    expect(upper.hint).toBe('Drag to try it. Undo takes it back.');
    // The mates on the part itself are linked, the one it turns on among them.
    expect(upper.links.map(link => link.id).sort()).toEqual([shoulder, elbow].sort());

    // A part fastened to another goes with it, about the joint further up.
    const gripper = relationOf(assembly, { kind: 'component', id: id.Gripper }, 'mm')!;
    expect(names(assembly, gripper.moves)).toEqual(['Forearm', 'Gripper']);
    expect(gripper.text).toBe('Gripper moves with Forearm: Forearm turns on Upper arm, -30 to 120°');
    expect(gripper.links).toHaveLength(2);
  });

  it('follows the joint as it moves, and keeps the angle inside its range', () => {
    const { assembly, id, elbow } = arm();
    const bent = driveMates(assembly, { [elbow]: { rz: 100 * Math.PI / 180 } });
    const forearm = relationOf(bent, { kind: 'component', id: id.Forearm }, 'mm')!;
    expect(forearm.freedom!.turn!.at).toBeCloseTo(100 * Math.PI / 180);
    expect(forearm.freedom!.origin).toEqual(relationOf(assembly, { kind: 'component', id: id.Forearm }, 'mm')!.freedom!.origin);
  });

  it('shows the ways a slide can still go', () => {
    const { assembly, id } = build('Rail', 'Carriage');
    const made = join(assembly, id.Rail, id.Carriage, 'slider', travel(0, 40), 'X');
    const relation = relationOf(made.assembly, { kind: 'component', id: id.Carriage }, 'mm')!;
    expect(relation.freedom).toMatchObject({ dofs: ['tz'], turn: null, slides: { tz: [false, true] } });
    const out = driveMates(made.assembly, { [made.mate]: { tz: 40 } });
    expect(relationOf(out, { kind: 'component', id: id.Carriage }, 'mm')!.freedom!.slides).toEqual({ tz: [true, false] });
  });

  it('takes the racks a pinion carries along with the pinion', () => {
    const { assembly, id } = build('Body', 'Pinion', 'Jaw', 'Pad');
    const pinion = join(assembly, id.Body, id.Pinion, 'revolute', turns(0, 90));
    const jaw = join(pinion.assembly, id.Body, id.Jaw, 'slider', travel(-20, 20), 'Y');
    const pad = join(jaw.assembly, id.Jaw, id.Pad, 'fastened');
    const coupled = setMateCoupling(pad.assembly, jaw.mate, { mateId: pinion.mate, pinionRadiusMm: 8 });
    expect(names(coupled, relationOf(coupled, { kind: 'component', id: id.Pinion }, 'mm')!.moves)).toEqual(['Jaw', 'Pad', 'Pinion']);
    // The jaw cannot be dragged on its own: it shows what is held to it, and what turns it.
    const alone = relationOf(coupled, { kind: 'component', id: id.Jaw }, 'mm')!;
    expect(names(coupled, alone.moves)).toEqual(['Jaw', 'Pad']);
    expect(alone.freedom).toBeNull();
    expect(alone.text).toBe('Jaw slides on Body as Pinion turns, ±20 mm. It is held where it is.');
    expect(alone.hint).toBeNull();
  });

  it('says when nothing moves, and when a part is carried freely', () => {
    const { assembly, id } = arm();
    const base = relationOf(assembly, { kind: 'component', id: id['Base plate'] }, 'mm')!;
    expect(base).toMatchObject({ text: 'Base plate is anchored and stays put', freedom: null, hint: null });
    expect(names(assembly, base.moves)).toEqual(['Base plate']);
    expect(relationOf(assembly, { kind: 'component', id: id.Spare }, 'mm')).toMatchObject({
      text: 'Spare is not mated to anything', moves: [id.Spare], freedom: null, links: [], hint: 'Drag to move it. Undo takes it back.',
    });
    const loose = setGrounded(assembly, id['Base plate'], false);
    const carried = relationOf(loose, { kind: 'component', id: id['Base plate'] }, 'mm')!;
    expect(carried.text).toBe('Base plate moves with 3 mated parts');
    expect(carried.moves).toHaveLength(4);
  });

  it('shows one mate on its own, and nothing for what is gone', () => {
    const { assembly, shoulder, wrist } = arm();
    const turned = relationOf(assembly, { kind: 'mate', id: shoulder }, 'mm')!;
    expect(names(assembly, turned.moves)).toEqual(['Forearm', 'Gripper', 'Upper arm']);
    expect(turned).toMatchObject({ text: 'Upper arm turns on Base plate, ±90°', hint: 'Drag Upper arm to try it. Undo takes it back.' });
    expect(turned.links).toMatchObject([{ id: shoulder, round: true, ends: [{}, {}] }]);
    const fixed = relationOf(assembly, { kind: 'mate', id: wrist }, 'mm')!;
    expect(names(assembly, fixed.moves)).toEqual(['Forearm', 'Gripper']);
    expect(fixed).toMatchObject({ freedom: null, hint: null });
    expect(relationOf(assembly, { kind: 'component', id: 'gone' }, 'mm')).toBeNull();
    expect(relationOf(assembly, { kind: 'mate', id: 'gone' }, 'mm')).toBeNull();
  });
});
