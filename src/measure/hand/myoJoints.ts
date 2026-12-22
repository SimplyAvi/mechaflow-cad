/* The hand's bending joints as MyoHand has them: how far each bends toward the palm and how far the other way.
 * Read from the MyoHand model by scripts/hand-assets/build.mjs (Apache-2.0, MyoHub/myo_sim; the source and commit
 * are in myoHand.json and docs/dependency-license-verification.md). */
import manifestJson from './myoHand.json';

interface JointRecord { name: string; axis: number[]; rangeRad: number[]; positiveBends: boolean }
const source = manifestJson as unknown as { joints: JointRecord[] };

export type JointGroup = 'index' | 'middle' | 'ring' | 'little' | 'thumb';
const FLEXION_JOINT: Record<JointGroup, readonly [string, string, string]> = {
  index: ['mcp2_flexion_r', 'pm2_flexion_r', 'md2_flexion_r'],
  middle: ['mcp3_flexion_r', 'pm3_flexion_r', 'md3_flexion'],
  ring: ['mcp4_flexion_r', 'pm4_flexion', 'md4_flexion_r'],
  little: ['mcp5_flexion_r', 'pm5_flexion_r', 'md5_flexion_r'],
  thumb: ['cmc_flexion', 'mp_flexion_r', 'ip_flexion_r'],
};

/**
 * The widest bend of a finger's middle joint. MyoHand stops it at 90°, but a stuck-closed hand is drawn with the
 * middle joint at 95°, and a living finger goes further: the American Academy of Orthopaedic Surgeons' joint motion
 * chart (Green and Heckman, The Clinical Measurement of Joint Motion, 1994) gives the proximal interphalangeal joint
 * 0° to 100°. So that joint's range is widened to 100°; the only other range widened is the wrist's extension, WRIST_EXTENSION_MAX_DEG.
 */
export const MIDDLE_JOINT_MAX_DEG = 100;

/** How far MyoHand's wrist goes either way, read from its flexion_r joint: past that the relaxed-wrist pull table holds its
 * last row. */
export const MYO_WRIST_RANGE_DEG = Math.round(Math.max(...source.joints.find(item => item.name === 'flexion_r')!.rangeRad.map(r => Math.abs(r)) ) * 180 / Math.PI);

/** How far a living wrist extends: about 70°, from the same joint motion chart as the middle joint's range. */
export const WRIST_EXTENSION_MAX_DEG = 70;

export interface FlexionJoint {
  name: string;
  /** The most it bends toward the palm, degrees, and the most it goes the other way. */
  flexDeg: number; extendDeg: number;
}

/** A finger's knuckle, middle and end joints, or the thumb's three, in MyoHand's own words. */
export function flexionJoints(group: JointGroup): [FlexionJoint, FlexionJoint, FlexionJoint] {
  return FLEXION_JOINT[group].map((name, i) => {
    const joint = source.joints.find(item => item.name === name)!;
    const sense = joint.positiveBends ? 1 : -1;
    const [low, high] = joint.rangeRad.map(r => r * 180 / Math.PI) as [number, number];
    const flexDeg = sense === 1 ? high : -low, extendDeg = sense === 1 ? -low : high;
    return { name, flexDeg: i === 1 && group !== 'thumb' ? Math.max(flexDeg, MIDDLE_JOINT_MAX_DEG) : flexDeg, extendDeg } satisfies FlexionJoint;
  }) as [FlexionJoint, FlexionJoint, FlexionJoint];
}
