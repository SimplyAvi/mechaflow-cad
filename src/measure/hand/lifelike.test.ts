// @vitest-environment node
/// <reference types="node" />
/* The lifelike forearm and hand, on the 24 simulated arms, both sides: MyoHand's bones under a MakeHuman skin, fitted
 * to each arm's measured hand and forearm and moved by the pose. Guards that the skin sits on the arm's middle line
 * with the bones inside it, a left hand mirrors the right, and the stuck-closed pose stays within MyoHand's ranges. */
import { readFileSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { MeasuredReference } from '../../precision/documents';
import { AXIS_HEIGHT_MM, ovalAround, ovalSized } from '../armShape';
import { SAMPLE_ARMS } from '../sample/arms';
import { sampleReference } from '../sample/reference';
import './assist';
import { poseAt } from './device';
import { CLOSED_DEG, FINGERS, handModel, poseHand, toRadians, type HandModel } from './handShape';
import { fitBody, groupFrames, manifest, parseHandAssets, poseSkin } from './lifelike';
import { flexionJoints, MIDDLE_JOINT_MAX_DEG } from './myoJoints';
import { forearmSections } from './view';

const file = (name: string) => { const bytes = readFileSync(new URL(`../../../public/hand/${name}`, import.meta.url)); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); };
const assets = parseHandAssets(file('skin.bin'), file('bones.bin'));

/** A sample arm's true sizes typed in as readings, with its hand, as the other hand tests do. */
function typedIn(id: string, side: 'left' | 'right'): MeasuredReference {
  const arm = SAMPLE_ARMS.find(item => item.id === id)!;
  const reference = sampleReference(arm, '2026-12-21');
  reference.arm = side;
  reference.readings = arm.stations.filter(station => station.atMm >= 10 && station.atMm <= 220).map((station, i) => ({
    id: `r${i}`, distanceMm: station.atMm, widthMm: 2 * station.halfWidthMm,
    circumferenceMm: ovalAround(ovalSized(2 * station.halfWidthMm, 2 * station.halfDepthMm)), method: null,
  }));
  reference.hand = { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
  return reference;
}

/** The skin posed, and the bones' vertices posed, as the view draws them. */
function drawn(model: HandModel, reference: MeasuredReference, wristRad: number, closure: number) {
  const forearm = forearmSections(model, reference);
  const fitted = fitBody(assets, model, forearm);
  const frames = groupFrames(poseHand(model, poseAt(model, wristRad, closure)));
  const skin = new Float32Array(fitted.vertexCount * 3);
  poseSkin(fitted, frames, skin);
  const bones = fitted.bones.map(bone => {
    const points: Vector3[] = [];
    for (let i = 0; i < bone.local.length; i += 3) points.push(new Vector3(bone.local[i], bone.local[i + 1], bone.local[i + 2]).applyMatrix4(frames[bone.group]!));
    return { name: bone.name, group: bone.group, points };
  });
  return { skin, bones, fitted, frames };
}
const boxOf = (flat: Float32Array) => new Box3().setFromArray(flat as unknown as number[]);

describe('the lifelike hand’s assets', () => {
  it('are MyoHand’s 29 bones and 23 joints, with MakeHuman’s skin on 17 moving groups', () => {
    expect(manifest.bones).toHaveLength(29);
    expect(manifest.joints).toHaveLength(23);
    expect(manifest.groups).toHaveLength(17);
    expect(manifest.sources.myoHand!.license).toBe('Apache-2.0');
    expect(manifest.sources.makeHuman!.license).toBe('CC0-1.0');
    expect(assets.skin.indices.length % 3).toBe(0);
    expect(assets.skin.positions.every(Number.isFinite)).toBe(true);
  });

  it('keep the thumb on the right hand’s -y side, the back of the hand on +z and the fingers toward -x', () => {
    const { knuckles } = manifest;
    expect(knuckles.index![1]!).toBeLessThan(knuckles.little![1]!);
    expect(Object.values(knuckles).every(knuckle => knuckle[0]! < -60)).toBe(true);
    const back = manifest.bones.find(b => b.name === '3midph')!;
    const points = Array.from({ length: back.vertexCount }, (_, i) => assets.bones[manifest.bones.indexOf(back)]!.positions[i * 3 + 2]!);
    expect(Math.max(...points)).toBeGreaterThan(-Math.min(...points) - 6);
  });
});

describe('a simulated person’s forearm and hand', () => {
  for (const arm of SAMPLE_ARMS) for (const side of ['right', 'left'] as const) {
    it(`${arm.id}, ${side}: finite, filling the measured hand and forearm, open and closed`, () => {
      const reference = typedIn(arm.id, side), model = handModel({ lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm }, reference);
      for (const [wrist, closure] of [[0, 0], [0, 1], [toRadians(40), 0.5]] as const) {
        const { skin, bones, fitted } = drawn(model, reference, wrist, closure);
        expect(skin.every(Number.isFinite)).toBe(true);
        // Each bone lies in the part of the skin that moves with it: the skin weighted to its own group, a few mm out.
        for (const bone of bones) {
          const own: number[] = [];
          for (let v = 0; v < fitted.vertexCount; v++) for (let k = 0; k < 4; k++) if (fitted.group[v * 4 + k] === bone.group && fitted.weight[v * 4 + k]! >= 0.25) own.push(skin[v * 3]!, skin[v * 3 + 1]!, skin[v * 3 + 2]!);
          const around = boxOf(Float32Array.from(own)).expandByScalar(8);
          expect(Math.max(...bone.points.map(point => around.distanceToPoint(point))), `${bone.name} outside its own skin by`).toBe(0);
        }
      }
      // Open, the skin reaches the measured hand length from the crease: past the middle fingertip by no more than a pad.
      const open = drawn(model, reference, 0, 0), box = boxOf(open.skin);
      expect(-box.min.x).toBeGreaterThan(model.sizes.lengthMm * 0.97);
      expect(-box.min.x).toBeLessThan(model.sizes.lengthMm * 1.12);
      // The palm's little-finger edge is half the measured breadth from the middle, where the hand group is the skin.
      const knuckleX = model.fingers.middle.knuckle.x, edge: number[] = [];
      for (let i = 0; i < open.skin.length; i += 3) if (open.skin[i]! < knuckleX * 0.3 && open.skin[i]! > knuckleX * 0.5) edge.push(-model.toThumb * open.skin[i + 1]!);
      expect(Math.max(...edge)).toBeGreaterThan(model.palm.widthMm * 0.5 * 0.9);
      expect(Math.max(...edge)).toBeLessThan(model.palm.widthMm * 0.5 * 1.15);
      // The palm and the forearm skin (not the thumb's, which sits low) are centred on the arm's middle line, as the fingers and the parts are.
      const middle = (from: number, to: number) => {
        const zs: number[] = [];
        for (let v = 0; v < open.fitted.vertexCount; v++) {
          const own = [0, 1, 2, 3].some(k => open.fitted.group[v * 4 + k]! < 2 && open.fitted.weight[v * 4 + k]! >= 0.5), x = open.skin[v * 3]!;
          if (own && x >= from && x <= to) zs.push(open.skin[v * 3 + 2]!);
        }
        return (Math.max(...zs) + Math.min(...zs)) / 2;
      };
      expect(middle(model.fingers.middle.knuckle.x * 0.5, 0), "palm").toBeCloseTo(AXIS_HEIGHT_MM, -1);
      expect(Math.abs(middle(10, 80) - AXIS_HEIGHT_MM)).toBeLessThan(10);
      // The forearm ends where the measured arm does.
      expect(box.max.x).toBeCloseTo(forearmSections(model, reference).at(-1)!.atMm, 0);
    });
  }

  it('is a mirror image on the left of the right hand', () => {
    const arm = SAMPLE_ARMS.find(item => item.id === 'arm-12')!;
    const right = typedIn(arm.id, 'right'), left = typedIn(arm.id, 'left');
    const sizes = { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
    const a = drawn(handModel(sizes, right), right, 0, 1), b = drawn(handModel(sizes, left), left, 0, 1);
    expect(b.skin).toHaveLength(a.skin.length);
    // The same hand, so the same heights and lengths, across from the other side of its middle.
    for (let i = 0; i < a.skin.length; i += 3) {
      expect(b.skin[i]).toBeCloseTo(a.skin[i]!, 1);
      expect(b.skin[i + 1]).toBeCloseTo(-a.skin[i + 1]!, 1);
      expect(b.skin[i + 2]).toBeCloseTo(a.skin[i + 2]!, 1);
    }
  });

  it('closes the fingers into the palm: closed, a fingertip is back over its knuckle', () => {
    const reference = typedIn('arm-12', 'right'), model = handModel({ lengthMm: 189, breadthMm: 87 }, reference);
    const open = drawn(model, reference, 0, 0), closed = drawn(model, reference, 0, 1);
    const tip = (d: typeof open) => d.bones.find(b => b.name === '3distph')!.points.reduce((best, p) => p.x < best.x ? p : best);
    expect(tip(closed).x).toBeGreaterThan(tip(open).x + 60);
  });
});

describe('the stuck-closed pose', () => {
  it('keeps every joint within MyoHand’s range, the middle joint within the range widened to its cited 100 degrees', () => {
    const closed = { mcp: CLOSED_DEG.mcp, pip: CLOSED_DEG.pip, dip: CLOSED_DEG.dip };
    for (const finger of FINGERS) {
      const [knuckle, middle, end] = flexionJoints(finger);
      expect(closed.mcp).toBeLessThanOrEqual(knuckle.flexDeg);
      expect(closed.pip).toBeLessThanOrEqual(middle.flexDeg);
      expect(closed.dip).toBeLessThanOrEqual(end.flexDeg);
    }
    expect(MIDDLE_JOINT_MAX_DEG).toBe(100);
    // Only that range was widened: the model's own is still 90.
    const own = manifest.joints.find(j => j.name === 'pm3_flexion_r')!;
    expect(Math.round(own.rangeRad[1]! * 180 / Math.PI)).toBe(90);
    // The thumb, held by its strap, is bent 15 and 20 degrees: within its ranges.
    expect(15).toBeLessThanOrEqual(flexionJoints('thumb')[1].flexDeg);
    expect(20).toBeLessThanOrEqual(flexionJoints('thumb')[2].flexDeg);
  });

  it('turns a left hand’s fingers the same way, toward its palm', () => {
    const right = typedIn('arm-12', 'right'), left = typedIn('arm-12', 'left');
    const sizes = { lengthMm: 189, breadthMm: 87 };
    // Where the middle joint sits once the knuckle has turned: below the knuckle, toward the palm, on either hand.
    const middleJointHeight = (reference: MeasuredReference) => {
      const model = handModel(sizes, reference), posed = poseHand(model, poseAt(model, 0, 1));
      return new Vector3().setFromMatrixPosition(posed.fingers.middle[1]).z - new Vector3().setFromMatrixPosition(posed.fingers.middle[0]).z;
    };
    expect(middleJointHeight(left)).toBeCloseTo(middleJointHeight(right), 3);
    expect(middleJointHeight(right)).toBeLessThan(-30);
  });
});

