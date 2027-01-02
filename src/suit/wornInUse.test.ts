// @vitest-environment node
/* The suit in use as drawn on the wearer (docs/suit-standard.md, "The suit in use"). Intent, from the approved screen: the
 * arms in modules are drawn where the session has them, held out or down; the monitor's light on the chest band shows its
 * colour; and each stop with a place on the body carries the number it has in the card's list. */
import { describe, expect, it } from 'vitest';
import { bodyFrames, carried } from '../body/lifelike/body';
import { AT_THE_SIDE, HELD_OUT } from '../measure/arm/stopping';
import { METRIC } from '../units/units';
import { ARMS, LEFT_ARM, LEGS, RIGHT_LEG, WHOLE, suitOf } from './fixtures';
import type { SuitDesign } from './standard';
import { bodyFor, suitWorn } from './worn';
import { chairAt, stopNumbers, suitInUseWorn } from './wornInUse';

const view = (design: SuitDesign) => ({
  arm: HELD_OUT, light: 'green', off: false, selected: null, cords: 'rise', changingPosture: false, body: bodyFor(design).runs.rise.frames.at(-1)!,
} as const);

describe('the suit in use on the wearer', () => {
  it('holds each arm in a module out in front, level with its shoulder and straight, and leaves the other arm hanging', () => {
    const design = suitOf(LEFT_ARM), skeleton = bodyFor(design).skeleton;
    const worn = suitInUseWorn(design, METRIC, view(design)), frames = bodyFrames(skeleton, worn.pose);
    const at = (group: 'upperarm.L' | 'forearm.L' | 'hand.L') => carried(frames, group, skeleton.pivots[group]);
    const shoulder = at('upperarm.L'), elbow = at('forearm.L'), wrist = at('hand.L');
    // x is forward and z up: the elbow ahead of the shoulder, the wrist ahead of the elbow, all within 10 mm of one height.
    expect(elbow[0] - shoulder[0]).toBeGreaterThan(200);
    expect(wrist[0] - elbow[0]).toBeGreaterThan(200);
    expect(Math.abs(elbow[2] - shoulder[2])).toBeLessThan(10);
    expect(Math.abs(wrist[2] - shoulder[2])).toBeLessThan(10);
    expect(worn.pose.turns['upperarm.R']).toEqual(suitWorn(design, METRIC, false, null).pose.turns['upperarm.R']);
  });

  it('draws the arms down at the side as the standing wearer’s are', () => {
    const design = suitOf(LEFT_ARM);
    expect(suitInUseWorn(design, METRIC, { ...view(design), arm: AT_THE_SIDE }).pose.turns).toEqual(suitWorn(design, METRIC, false, null).pose.turns);
  });

  it('numbers each stop as the list does, and marks those with a place on the body: the app’s Stop has none', () => {
    const whole = suitOf(WHOLE);
    expect(stopNumbers(whole)).toEqual([{ id: 'chin-pad', number: 1 }, { id: 'belt-button', number: 2 }, { id: 'push-arm', number: 3 }, { id: 'app', number: 4 }, { id: 'pull-tabs', number: 5 }]);
    const worn = suitInUseWorn(whole, METRIC, { ...view(whole), selected: 'belt-button' });
    expect(worn.marks!.map(mark => [mark.number, mark.state, mark.selected])).toEqual([[1, 'stop', false], [2, 'stop', true], [3, 'stop', false], [5, 'stop', false]]);
    // The chin pad's mark is on the pad, and the belt button's on the button.
    expect(worn.marks![0]!.at).toEqual(worn.boxes.find(box => box.id === 'chin-pad')!.at);
    expect(worn.marks![1]!.at).toEqual(worn.boxes.find(box => box.id === 'stop-button')!.at);
    const rising = chairAt(bodyFor(whole), { move: 'rise', atS: 0 }, 1);
    expect(suitInUseWorn(whole, METRIC, { ...view(whole), body: rising.frame, changingPosture: true }).marks).toEqual([]);
    const legs = suitOf(LEGS);
    expect(suitInUseWorn(legs, METRIC, { ...view(legs), arm: AT_THE_SIDE }).marks!.map(mark => mark.number)).toEqual([1]);
  });

  it('shows the monitor’s light on the chest band in the light’s colour', () => {
    const legs = suitOf(LEGS);
    const red = suitInUseWorn(legs, METRIC, { ...view(legs), arm: AT_THE_SIDE, light: 'red' });
    expect(red.light).toBe('red');
    expect(red.boxes.find(box => box.id === 'monitor-light')!.color).toBe('#d62828');
    expect(suitInUseWorn(legs, METRIC, { ...view(legs), arm: AT_THE_SIDE, light: 'yellow' }).boxes.find(box => box.id === 'monitor-light')!.color).toBe('#f2b600');
  });

  it('leaves the chair and wearer in the same pose when the suit comes off', () => {
    const whole = suitOf(WHOLE), body = chairAt(bodyFor(whole), null, 0).frame;
    const seated = suitInUseWorn(whole, METRIC, { ...view(whole), arm: AT_THE_SIDE, body });
    const off = suitInUseWorn(whole, METRIC, { ...view(whole), arm: AT_THE_SIDE, body, off: true });
    expect([off.pose, off.seat, off.boxes]).toEqual([seated.pose, seated.seat, seated.boxes.filter(box => box.kind === 'chair')]);
    expect([off.lines, off.marks, off.labels, off.light]).toEqual([[], [], [], null]);
  });

  it.each([LEFT_ARM, ARMS, RIGHT_LEG, LEGS, WHOLE])('moves the fitted arms $arms and legs $legs with the wearer', config => {
    const design = suitOf(config), hips = bodyFor(design), start = chairAt(hips, null, 0);
    const mid = chairAt(hips, { move: 'rise', atS: 1 }, 2), end = chairAt(hips, { move: 'rise', atS: 1 }, 10);
    const renderAt = (body: typeof start.frame) => suitInUseWorn(design, METRIC, { ...view(design), body });
    const seated = renderAt(start.frame), rising = renderAt(mid.frame), standing = renderAt(end.frame);
    expect([start.posture, mid.posture, end.posture]).toEqual(['seated', 'rising', 'standing']);
    expect(end.frame.sample.points.hip[1] - start.frame.sample.points.hip[1]).toBeGreaterThan(0.3);
    expect(rising.pose.turns['thigh.R']).not.toEqual(seated.pose.turns['thigh.R']);
    expect(rising.pose.turns.spine04).not.toEqual(standing.pose.turns.spine04);
    for (const [name, side] of [['left', 'L'], ['right', 'R']] as const) {
      for (const [id, fitted] of [[`arm-cable-elbow-${side}`, config.arms.includes(name)], [`cord-${side}`, config.legs.includes(name)]] as const) {
        const lineAt = (worn: typeof seated) => worn.lines.find(line => line.id === id);
        expect(Boolean(lineAt(seated))).toBe(fitted);
        expect(Boolean(lineAt(standing))).toBe(fitted);
        if (fitted) expect(lineAt(standing)!.points).not.toEqual(lineAt(seated)!.points);
      }
    }
    expect(standing.seat).toEqual(seated.seat);
    const back = chairAt(hips, { move: 'sit', atS: 10 }, 20);
    expect(back.posture).toBe('seated');
    expect(back.frame.sample.points.hip[1]).toBeCloseTo(start.frame.sample.points.hip[1], 3);
  });
});
