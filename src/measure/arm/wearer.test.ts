// @vitest-environment node
/// <reference types="node" />
/* The person standing in an arm assist design's 3D view. Intent: a design for a person's shoulder, upper arm, elbow,
 * forearm and hand shows a lifelike body standing at their height with the designed arm where the arm's layout puts it,
 * and the lifelike hand the hand assist is fitted to drawn on at that arm's wrist. Each design is the standard's, drawn for
 * the simulated sample arms 01, 12 and 24 (left) and 06 (right) at the default standing height of 1750 mm; its shoulder is
 * at 81.8% of that, 1432 mm, its upper arm 18.6%, 326 mm, its forearm the sample arm's own, to the millimetre. */
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { parseBodySkin, poseSkin, trimmedIndices } from '../../body/bodySkin';
import { armJoints, crownOf, type Vec } from '../../body/lifelikeBody';
import { personBrief, withPerson } from '../../body/person';
import { movePoint } from '../../layout/edit';
import { newAssembly } from '../../precision/documents';
import { AXIS_HEIGHT_MM } from '../armShape';
import { fitCuff } from '../hand/standard';
import { SAMPLE_ARMS } from '../sample/arms';
import { makeRings } from '../testRings';
import { drawArm, savedOf, withSimulatedArm } from './progress';
import { BODY_FOREARM_KEPT_MM, wearerOf } from './wearer';

const WHOLE_ARM = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
const DESIGNS = [
  { id: 'arm-01', side: 'left', forearmMm: 210 },
  { id: 'arm-12', side: 'left', forearmMm: 267 },
  { id: 'arm-24', side: 'left', forearmMm: 308 },
  { id: 'arm-06', side: 'right', forearmMm: 267 },
] as const;
const SHOULDER: Vec = [0, 0, 1432], UPPER_ARM_MM = 326;
/** How close the body's joints must be to the layout's points: a millimetre, the layout's own rounding. */
const TOLERANCE_MM = 1;
/** How far the lifelike forearm must run over the body's own at the nearest point of the body's cut, so no gap shows. */
const OVERLAP_MM = 10;

const bytes = readFileSync(new URL('../../../public/body/skin-32-groups.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

const drawn = new Map<string, ReturnType<typeof drawArm>>();
const drawnFor = (id: string, side: 'left' | 'right') => {
  if (!drawn.has(id)) {
    const person = withPerson(newAssembly(`Arm, ${id}`), personBrief(WHOLE_ARM, side));
    drawn.set(id, drawArm(withSimulatedArm(person, SAMPLE_ARMS.find(arm => arm.id === id)!), 2));
  }
  return drawn.get(id)!;
};
const expectNear = (actual: readonly number[], expected: readonly number[], tolerance = TOLERANCE_MM) => {
  for (const axis of [0, 1, 2]) expect(Math.abs(actual[axis]! - expected[axis]!), `axis ${axis}: ${actual.map(v => v.toFixed(1))} against ${expected.join(', ')}`).toBeLessThan(tolerance);
};

describe('the person an arm assist design is for', () => {
  for (const { id, side, forearmMm } of DESIGNS) {
    it(`stands ${id}'s body at 1750 mm with the ${side} arm along the drawn layout, level forward from the shoulder`, () => {
      const design = drawnFor(id, side), wearer = wearerOf(design, design.measuredReference!)!;
      const joints = armJoints(wearer.posed, side);
      expect(Math.abs(crownOf(wearer.posed)[2] - 1750)).toBeLessThan(TOLERANCE_MM);
      expectNear(joints.shoulder, SHOULDER);
      expectNear(joints.elbow, [UPPER_ARM_MM, 0, 1432]);
      expectNear(joints.wrist, [UPPER_ARM_MM + forearmMm, 0, 1432]);
      // The layout's own points, as drawn.
      const ids = savedOf(design).made!.ids, at = (pointId: string) => design.layout!.points.find(point => point.id === pointId)!.atMm;
      expectNear(joints.shoulder, at(ids.shoulder));
      expectNear(joints.elbow, at(ids.elbow));
      // The body's other shoulder is across the chest from the designed one, the body standing on the design's side.
      const other = armJoints(wearer.posed, side === 'left' ? 'right' : 'left').shoulder;
      expect(other[1] * (side === 'left' ? 1 : -1)).toBeLessThan(-250);
    });

    it(`draws ${id}'s lifelike hand at the body's wrist, palm down, the thumb toward the body's middle`, () => {
      const design = drawnFor(id, side), wearer = wearerOf(design, design.measuredReference!)!;
      const wrist = new Vector3(UPPER_ARM_MM + forearmMm, 0, 1432), frame = wearer.armFrame!;
      // Arm coordinates: x from the wrist crease toward the elbow, the arm's middle line AXIS_HEIGHT_MM up, z to the back of
      // the hand, y toward the thumb for a left hand and away from it for a right.
      const toThumb = side === 'left' ? 1 : -1, inward = side === 'left' ? -1 : 1;
      expectNear(new Vector3(0, 0, AXIS_HEIGHT_MM).applyMatrix4(frame).toArray(), wrist.toArray());
      expectNear(new Vector3(100, 0, AXIS_HEIGHT_MM).applyMatrix4(frame).toArray(), [wrist.x - 100, 0, 1432]);
      expectNear(new Vector3(0, 0, AXIS_HEIGHT_MM + 10).applyMatrix4(frame).toArray(), [wrist.x, 0, 1442]);
      expectNear(new Vector3(0, toThumb * 10, AXIS_HEIGHT_MM).applyMatrix4(frame).toArray(), [wrist.x, inward * 10, 1432]);
    });

    it(`joins ${id}'s lifelike forearm over the body's own forearm, overlapping it all round`, () => {
      const design = drawnFor(id, side), wearer = wearerOf(design, design.measuredReference!)!;
      const positions = poseSkin(skin, wearer.posed), kept = trimmedIndices(skin, wearer.posed.fitted, side, BODY_FOREARM_KEPT_MM);
      const joints = armJoints(wearer.posed, side), elbow = new Vector3(...joints.elbow);
      const toward = new Vector3(...joints.wrist).sub(elbow).normalize();
      // The body's cut: the points it keeps of the triangles it leaves out.
      const keeps = new Set(kept), cut = new Set<number>();
      for (let t = 0; t < skin.indices.length; t += 3) {
        const triangle = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
        if (triangle.some(i => !keeps.has(i))) for (const i of triangle) if (keeps.has(i)) cut.add(i);
      }
      const pastElbow = [...cut].map(i => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).sub(elbow).dot(toward));
      expect(pastElbow.length).toBeGreaterThan(10);
      // The lifelike forearm runs from the wrist, the forearm's length past the elbow, toward the elbow.
      const lifelikeEnd = forearmMm - wearer.forearmToMm!;
      expect(Math.min(...pastElbow) - lifelikeEnd).toBeGreaterThanOrEqual(OVERLAP_MM);
    });
  }

  it('follows the layout when the elbow is dragged down and back', () => {
    const design = drawnFor('arm-12', 'left'), ids = savedOf(design).made!.ids;
    const hook = design.layout!.points.find(point => point.id === ids.hook)!.atMm;
    // The upper arm swung down 45° from level, forward of the shoulder, and 30° out to the side.
    const r = Math.PI / 180, elbow: Vec = [UPPER_ARM_MM * Math.cos(45 * r) * Math.cos(30 * r), UPPER_ARM_MM * Math.sin(30 * r), 1432 - UPPER_ARM_MM * Math.sin(45 * r) * Math.cos(30 * r)];
    const moved = movePoint(design, ids.elbow, [...elbow]), wearer = wearerOf(moved, moved.measuredReference!)!;
    const joints = armJoints(wearer.posed, 'left');
    expectNear(joints.elbow, elbow);
    const toward = new Vector3(...hook).sub(new Vector3(...elbow)).normalize();
    expectNear(joints.wrist, new Vector3(...elbow).addScaledVector(toward, 267).toArray());
  });

  it('keeps the arm level when the layout\'s elbow is put on its shoulder, or its palm hook on its elbow', () => {
    // Intent: a layout point dragged onto its neighbour must not blank the view. A segment with no length has no direction, so the arm stays as the standard first draws it.
    const design = drawnFor('arm-12', 'left'), ids = savedOf(design).made!.ids;
    const at = (pointId: string) => design.layout!.points.find(point => point.id === pointId)!.atMm;
    for (const [moving, onto] of [[ids.elbow, ids.shoulder], [ids.hook, ids.elbow]]) {
      const moved = movePoint(design, moving, [...at(onto)]), wearer = wearerOf(moved, moved.measuredReference!)!;
      const joints = armJoints(wearer.posed, 'left');
      expectNear(joints.elbow, [UPPER_ARM_MM, 0, 1432]);
      expectNear(joints.wrist, [UPPER_ARM_MM + 267, 0, 1432]);
      expect(wearer.armFrame!.elements.every(Number.isFinite)).toBe(true);
    }
  });

  it('sizes the body from a measured arm with no hand sizes, and cuts no forearm for a lifelike hand that is not drawn', () => {
    // Sample arm 12 with its hand left unmeasured: its forearm is still 267 mm, so the body still meets the drawn layout.
    const design = drawnFor('arm-12', 'left'), reference = { ...design.measuredReference!, hand: undefined };
    const wearer = wearerOf(design, reference)!, joints = armJoints(wearer.posed, 'left');
    expectNear(joints.elbow, [UPPER_ARM_MM, 0, 1432]);
    expectNear(joints.wrist, [UPPER_ARM_MM + 267, 0, 1432]);
    expectNear(new Vector3(0, 0, AXIS_HEIGHT_MM).applyMatrix4(wearer.armFrame!).toArray(), [UPPER_ARM_MM + 267, 0, 1432]);
    expect(wearer.forearmToMm).toBeNull();
  });

  it('stands a body sized from the standard proportions before an arm is measured, the arm level forward', () => {
    const blank = withPerson(newAssembly('Arm'), personBrief(WHOLE_ARM, 'right'));
    const wearer = wearerOf(blank, null)!, joints = armJoints(wearer.posed, 'right');
    expect(wearer.armFrame).toBeNull();
    // At 1750 mm the shoulder is at 1431.5 mm and the upper arm and forearm 18.6% and 14.6% of the height long.
    expectNear(joints.shoulder, [0, 0, 1431.5]);
    expectNear(joints.wrist, [325.5 + 255.5, 0, 1431.5]);
  });

  it('stands no body once the hand assist standard has made its forearm cuff on the measured arm, which the hand is drawn in', () => {
    const design = drawnFor('arm-12', 'left');
    expect(wearerOf(design, design.measuredReference!)).not.toBeNull();
    const cuffed = fitCuff(design);
    expect(wearerOf(cuffed, cuffed.measuredReference!)).toBeNull();
  });

  it('stands no body once test rings are made round the measured arm, which would stay on the floor with no arm in them', () => {
    // Intent: every part made in the measured arm's coordinates is shown with that arm in it, never left behind at the
    // person's feet. Arm 12 has five complete readings, so five rings.
    const design = drawnFor('arm-12', 'left');
    const ringed = makeRings(design, design.measuredReference!, [], mm => `${mm} mm`);
    expect(ringed.instances.length - design.instances.length).toBe(5);
    expect(wearerOf(ringed, ringed.measuredReference!)).toBeNull();
  });

  it('stands no body in a design for the forearm and hand alone, which the hand assist standard draws', () => {
    expect(wearerOf(withPerson(newAssembly('Hand'), personBrief(['forearm', 'hand'], 'left')), null)).toBeNull();
  });
});
