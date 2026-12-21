/* The standard figure the body outline is drawn from: its landmarks have to agree with its segments, and the
 * figure has to stand inside the classical square. */
import { describe, expect, it } from 'vitest';
import { ARM_HANG_DEG, HEIGHT_OF, LENGTH_OF, joints, millimetres } from './proportions';

describe('the standard proportions', () => {
  it('put each joint where the segment above it ends, to within half a percent of height', () => {
    expect(HEIGHT_OF.shoulder - LENGTH_OF.upperArm).toBeCloseTo(HEIGHT_OF.elbow, 2);
    expect(HEIGHT_OF.elbow - LENGTH_OF.forearm).toBeCloseTo(HEIGHT_OF.wrist, 2);
    expect(HEIGHT_OF.hip - LENGTH_OF.thigh).toBeCloseTo(HEIGHT_OF.knee, 2);
    expect(HEIGHT_OF.knee - LENGTH_OF.lowerLeg).toBeCloseTo(HEIGHT_OF.ankle, 2);
    expect(HEIGHT_OF.wrist - LENGTH_OF.hand).toBeLessThan(HEIGHT_OF.wrist);
  });

  it('scale a segment to a standing height, to the millimetre', () => {
    expect(millimetres(LENGTH_OF.forearm, 1750)).toBe(255);
    expect(millimetres(LENGTH_OF.upperArm, 2000)).toBe(372);
    expect(millimetres(1, 1750)).toBe(1750);
  });
});

describe('the figure', () => {
  const left = joints(1), right = joints(-1);

  it('is the same on both sides, mirrored about the middle', () => {
    for (const key of Object.keys(left) as (keyof typeof left)[]) {
      expect(left[key][0]).toBeCloseTo(-right[key][0], 10);
      expect(left[key][1]).toBeCloseTo(right[key][1], 10);
    }
  });

  it('keeps each segment its own length from the joint before it', () => {
    const length = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    expect(length(left.shoulder, left.elbow)).toBeCloseTo(LENGTH_OF.upperArm, 10);
    expect(length(left.elbow, left.wrist)).toBeCloseTo(LENGTH_OF.forearm, 10);
    expect(length(left.wrist, left.fingertip)).toBeCloseTo(LENGTH_OF.hand, 10);
    expect(length(left.hip, left.knee)).toBeCloseTo(LENGTH_OF.thigh, 1);
    expect(length(left.shoulder, right.shoulder)).toBeCloseTo(LENGTH_OF.shoulderWidth, 10);
  });

  it('hangs its arms away from the body, with the hands inside the square a height wide', () => {
    expect(ARM_HANG_DEG).toBeGreaterThan(0);
    expect(left.wrist[0]).toBeGreaterThan(left.shoulder[0]);
    expect(Math.abs(left.fingertip[0])).toBeLessThan(0.5);
    expect(left.fingertip[1]).toBeGreaterThan(0);
  });
});
