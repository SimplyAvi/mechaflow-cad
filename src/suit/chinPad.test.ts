// @vitest-environment node
/* The chin pad at the collar, tried on the simulated body (docs/suit-standard.md, "The chin pad, tried"). Intent, from
 * the ask: the hands-free stop chosen for two arms and the whole body is tried on the simulated body in the fifteen
 * everyday activities, seated and lying, for reach and for presses by accident, and what fails is reported, not hidden.
 * The wearers are the hip standard's simulated ones, with both arms in modules. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY, GROUP_NAMES, parseBodySkin } from '../body/lifelike/body';
import { armJoints, poseAtJoints, STANDING } from '../body/lifelike/joints';
import { measuredSkeleton, proportionalArm } from '../body/lifelike/measured';
import { reachFor } from '../body/reach';
import { WEARERS } from '../measure/hips/design';
import { CHIN_PAD, chinAt, chinGapMm, chinPadTrial, nearestToPad, padAt, REACH_DEG } from './chinPad';
import { ARMS } from './fixtures';

const bodyOf = (id: string) => { const w = WEARERS.find(wearer => wearer.id === id)!; return measuredSkeleton({ heightMm: w.heightMm, arm: proportionalArm(w.heightMm) }); };
const middling = bodyOf('middling'), trial = chinPadTrial(middling, ARMS);
const failed = (kind: string) => trial.rows.filter(row => row.kind === kind && !row.pass).map(row => row.id);

describe('the chin and the back of the head on the body', () => {
  it('are the skin’s own: the lowest point of the middle line the head alone carries, and the head’s rearmost point', () => {
    const file = readFileSync(new URL('../../public/body/skin.bin', import.meta.url));
    const skin = parseBodySkin(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), head = GROUP_NAMES.indexOf('head');
    let chin: number[] | null = null, occiput: number[] | null = null;
    for (let k = 0; k < skin.positions.length / 3; k++) {
      if (skin.groups[k * 4] !== head) continue;
      const p = [0, 1, 2].map(i => Math.round(skin.positions[k * 3 + i]! * 10) / 10);
      if (skin.weights[k * 4] === 255 && Math.abs(p[1]!) < 0.05 && (!chin || p[2]! < chin[2]!)) chin = p;
      if (!occiput || p[0]! < occiput[0]!) occiput = p;
    }
    expect(BODY.chin).toEqual(chin);
    expect(BODY.occiput).toEqual(occiput);
  });
});

describe('the pad under the chin', () => {
  it('closes at 25°, the most an older wearer can be counted on to bend: 35.2° less one standard deviation of 9.51°', () => {
    expect(REACH_DEG).toBeCloseTo(25.69, 2);
    expect(CHIN_PAD.pressDeg).toBe(25);
  });

  it('stands where the chin arrives at that bend, below and behind where the chin is with the head up', () => {
    const pad = padAt(middling), chin = middling.chin;
    expect(chinAt(middling, 0)).toEqual(chin);
    expect(pad[2]).toBeLessThan(chin[2] - 40);
    expect(pad[0]).toBeLessThan(chin[0]);
    expect(pad[1]).toBe(0);
  });

  it('is nearer the chin the further the neck bends, and is pressed at the press angle and not before', () => {
    const gaps = [0, 10, 20, 24, 25, 30].map(deg => chinGapMm(middling, deg));
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]!).toBeLessThan(gaps[i - 1]!);
    expect(gaps[3]!).toBeGreaterThan(0);
    expect(gaps[4]!).toBeCloseTo(0, 6);
    expect(gaps[5]!).toBeLessThan(0);
  });

  it('counts a hand put on it as a press, and the arms hanging as clear', () => {
    const standing = poseAtJoints(middling, STANDING), pad = padAt(middling);
    expect(nearestToPad(standing, ARMS).gapMm).toBeGreaterThan(100);
    const on = reachFor(standing, 'left', { at: pad, facing: [1, 0, 0], base: [pad[0] - 6, pad[1], pad[2]] }, {});
    // The hand comes as near the pad as an arm within its daily range brings it.
    expect(Math.hypot(...armJoints(on.posed, 'left').fingertip.map((v, i) => v - pad[i]!))).toBeLessThan(40);
    const found = nearestToPad(on.posed, ARMS);
    expect(found.gapMm).toBeLessThan(CHIN_PAD.clearMm);
    expect(found.what).toMatch(/^left /);
  });
});

describe('the trial', () => {
  it('reaches the pad standing, seated, in a car seat and lying', () => {
    expect(trial.rows.filter(row => row.kind === 'reach').map(row => [row.id, row.pass])).toEqual([['reach-standing', true], ['reach-seated', true], ['reach-car', true], ['reach-lying', true]]);
  });

  it('tries a hand, a forearm and the arm modules on the pad in the arm at rest and each of the fifteen activities, and none comes onto it', () => {
    expect(trial.rows.filter(row => row.kind === 'hand').map(row => row.id)).toEqual(
      ['rest', 'walk', 'mouth', 'comb', 'wash', 'reach', 'across', 'shelf', 'behind', 'chair', 'car', 'doorway', 'bed', 'coat', 'bend', 'lift'].map(id => `hand-${id}`));
    expect(failed('hand')).toEqual([]);
  });

  it('fails looking down: daily life bends the neck past the bend that presses the pad', () => {
    // 13° and 20° stay short of 25°; 32°, 42.9° and 66.7° pass it.
    expect(failed('looking-down')).toEqual(['down-daily-most', 'down-hair', 'down-shoes']);
    expect(trial.rows.filter(row => row.kind === 'looking-down' && row.pass).map(row => row.id)).toEqual(['down-daily-least', 'down-daily-median']);
  });

  it('fails lying on a pillow: one of ordinary height cannot be shown to stay under the height that presses', () => {
    expect(failed('lying')).toEqual(['lying-pillow']);
    const need = Number(/head (\d+) mm up/.exec(trial.rows.find(row => row.id === 'lying-pillow')!.value)![1]);
    // Pillows are 110 to 170 mm high before a head lies on them.
    expect(need).toBeGreaterThan(60);
    expect(need).toBeLessThan(170);
  });

  it('does not pass, says no place on the chin’s path passes both reach and looking down, and lists what was not tried', () => {
    expect(trial.passes).toBe(false);
    expect(trial.reachFails).toEqual([]);
    expect(trial.accidentFails.map(row => row.id)).toEqual(['down-daily-most', 'down-hair', 'down-shoes', 'lying-pillow']);
    // Reach allows at most 25.69°; staying clear of daily life needs more than 32°.
    expect(trial.anyAngle.passes).toBe(false);
    expect(trial.fix).toContain('No place on the chin’s forward path passes both');
    expect(trial.notTried.length).toBe(5);
  });

  it('gives the same result on the small and the large wearer: the pad is fitted under each one’s own chin', () => {
    for (const id of ['small', 'large']) {
      const other = chinPadTrial(bodyOf(id), ARMS);
      expect(other.rows.map(row => [row.id, row.pass])).toEqual(trial.rows.map(row => [row.id, row.pass]));
    }
    expect(chinPadTrial(bodyOf('large'), ARMS).dropMm).toBeGreaterThan(trial.dropMm);
  });
});
