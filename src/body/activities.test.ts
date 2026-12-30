/* The everyday activities a worn arm assist is checked through. Intent: everyday activities as simulated motions of the
 * worn body, with joint angles from published studies of upper-limb activities of daily living, each cited, and at least
 * the activities the arm assist's everyday checks name (docs/arm-assist-standard.md, "Out of the wearer's way"). */
import { describe, expect, it } from 'vitest';
import { activitiesFor, activityBody, frameAt, fromGlobe, FULL_BEND_DEG, reachesOut, reachShare, SWING, type ActivityId } from './activities';
import { crownOf, legJoints, poseAtJoints, STANDING, type ArmPose, type PosedBody } from './lifelike/joints';
import { measuredSkeleton, proportionalArm } from './lifelike/measured';

const activity = (id: ActivityId) => activitiesFor('left').find(item => item.id === id)!;
const peak = (id: ActivityId) => frameAt(activity(id), 0.5).arm;

describe('the everyday activities', () => {
  it('are the ones the everyday checks name, each citing where its angles come from', () => {
    expect(activitiesFor('left').map(item => item.id)).toEqual(['rest', 'walk', 'mouth', 'comb', 'wash', 'reach', 'across', 'shelf', 'behind', 'chair', 'car', 'doorway', 'bed', 'coat', 'bend', 'lift']);
    for (const item of activitiesFor('right')) {
      // A published study by its year and link, or the project's own document for a pose of the standard's own.
      expect(item.source, item.id).toMatch(/(\b(19|20)\d{2}\b.*https:\/\/)|docs\/[a-z-]+\.md/);
      expect(item.looks.length, item.id).toBeGreaterThan(0);
    }
    expect(activity('doorway').surroundings).toEqual(['doorway']);
    expect(activity('chair').surroundings).toEqual(['chair', 'armrests']);
    expect(activity('car')).toMatchObject({ posture: 'sitting', surroundings: ['car-seat'] });
    expect(activity('mouth').surroundings).toEqual(['chair', 'table']);
    expect(activity('bed').posture).toBe('lying');
  });

  it('reads a shoulder pose given by the globe onto the body’s angles', () => {
    // Raised forward to level with the elbow's bend still forward, the globe's turn is -90 (its turn is about the raised arm).
    expect(fromGlobe(90, 90, -90)).toEqual({ flexionDeg: expect.closeTo(90, 6), abductionDeg: expect.closeTo(0, 6), rotationDeg: expect.closeTo(0, 6) });
    expect(fromGlobe(0, 90, 0)).toEqual({ flexionDeg: expect.closeTo(0, 6), abductionDeg: expect.closeTo(90, 6), rotationDeg: expect.closeTo(0, 6) });
    expect(fromGlobe(90, 0, -90)).toEqual({ flexionDeg: expect.closeTo(0, 6), abductionDeg: expect.closeTo(0, 6), rotationDeg: expect.closeTo(0, 6) });
    // Back 30° in the plane straight behind, not turned: the bend faces out to the side, which is turned 90° outward.
    expect(fromGlobe(-90, 30, 0)).toEqual({ flexionDeg: expect.closeTo(-30, 6), abductionDeg: expect.closeTo(0, 6), rotationDeg: expect.closeTo(-90, 6) });
  });

  it('reaches each published peak', () => {
    // Gates et al. 2016, drinking from a cup; Morrey et al. 1981 for the elbow combing the hair; Oosterwijk et al. 2018.
    expect(peak('mouth')).toMatchObject({ elbowDeg: 121, forearmDeg: -22 });
    expect(peak('comb')).toMatchObject({ elbowDeg: 144 });
    expect(peak('wash')).toMatchObject({ elbowDeg: 104, forearmDeg: -28 });
    expect(peak('reach')).toMatchObject({ elbowDeg: 15 });
    expect(peak('shelf')).toMatchObject({ flexionDeg: expect.closeTo(142, 6), abductionDeg: expect.closeTo(0, 6), elbowDeg: 18 });
    expect(peak('behind')).toMatchObject({ elbowDeg: 101, forearmDeg: -32 });
    expect(peak('bend')).toMatchObject({ elbowDeg: 150 });
    expect(FULL_BEND_DEG).toBe(150);
    // Kahn et al. 2019, the people without injury: 7.7° back to 16.7° forward, the elbow to 27.4°.
    expect(SWING).toEqual({ backDeg: 7.7, forwardDeg: 16.7, elbowForwardDeg: 27.4 });
    expect(frameAt(activity('walk'), 0).arm).toMatchObject({ flexionDeg: -7.7, elbowDeg: 0 });
    expect(frameAt(activity('walk'), 0.5).arm).toMatchObject({ flexionDeg: 16.7, elbowDeg: 27.4 });
    // The standard's own lift ratings: the elbow bent square, then the arm stretched out level.
    expect(frameAt(activity('lift'), 0.4).arm).toMatchObject({ flexionDeg: 0, elbowDeg: 90, forearmDeg: 90 });
    expect(frameAt(activity('lift'), 1).arm).toMatchObject({ flexionDeg: 90, elbowDeg: 0, forearmDeg: 90 });
  });

  it('starts and ends where it rests, and bends on steadily to its peak half way', () => {
    const mouth = activity('mouth'), start = frameAt(mouth, 0).arm, end = frameAt(mouth, 1).arm;
    expect(end).toEqual(start);
    const elbow = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map(share => frameAt(mouth, share).arm.elbowDeg);
    for (let i = 1; i < elbow.length; i++) expect(elbow[i]!).toBeGreaterThan(elbow[i - 1]!);
  });

  // A reach is what a person stops short where their hand meets their own body (docs/arm-assist-standard.md, decision 8):
  // the arm out to one pose and back with the legs still. Walking swings the arm out and back too, but steps.
  it('tells the reaches from the motions that are not reaches', () => {
    expect(activitiesFor('left').filter(reachesOut).map(item => item.id)).toEqual(['mouth', 'comb', 'wash', 'reach', 'across', 'shelf', 'behind', 'coat', 'bend']);
  });

  // Where a reach stops is looked for at even steps of the arm's angles (decision 8), so a step never hides a long stretch
  // of the way the hand moves.
  it('finds the share of a reach at which each joint is part of its way to the peak', () => {
    const comb = activity('comb'), [rest, peak] = comb.frames.map(frame => frame.arm) as [ArmPose, ArmPose];
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const arm = frameAt(comb, reachShare(progress)).arm;
      for (const key of Object.keys(rest) as (keyof ArmPose)[]) expect(arm[key], `${key} at ${progress}`).toBeCloseTo(rest[key] + progress * (peak[key] - rest[key]), 6);
    }
  });

  describe('moves the whole body as its posture needs', () => {
    const body = measuredSkeleton({ heightMm: 1750, arm: proportionalArm(1750) }), standing: PosedBody = poseAtJoints(body, STANDING), at = [0, 0, 1450] as const;
    const hips = (posed: PosedBody) => { const l = legJoints(posed, 'left').hip, r = legJoints(posed, 'right').hip; return [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2]; };

    it('sits on a chair, lying in bed is on the back, and goes through a doorway a stride either side of it', () => {
      const seated = activityBody(body, activity('chair'), 0, 'left', at).posed;
      // Seated with the thighs level, the hips are lower than standing by about the thigh's length.
      expect(hips(standing)[2] - hips(seated)[2]).toBeGreaterThan(300);
      const lying = activityBody(body, activity('bed'), 0, 'left', at).posed;
      // On the back, the head toward -x, the hips 610 mm up at 1750 mm tall.
      expect(hips(lying)[2]).toBeCloseTo(610, 0);
      expect(crownOf(lying)[0]).toBeLessThan(hips(lying)[0] - 700);
      expect(Math.abs(crownOf(lying)[2] - hips(lying)[2])).toBeLessThan(150);
      const before = hips(activityBody(body, activity('doorway'), 0, 'left', at).posed), after = hips(activityBody(body, activity('doorway'), 1, 'left', at).posed);
      // 0.8 of the standing height each way.
      expect(after[0] - before[0]).toBeCloseTo(2 * 0.8 * 1750, 0);
    });
  });
});
