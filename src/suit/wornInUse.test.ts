// @vitest-environment node
/* The suit in use as drawn on the wearer (docs/suit-standard.md, "The suit in use"). Intent, from the approved screen: the
 * arms in modules are drawn where the session has them, held out or down; the monitor's light on the chest band shows its
 * colour; and each stop with a place on the body carries the number it has in the card's list. */
import { describe, expect, it } from 'vitest';
import { bodyFrames, carried } from '../body/lifelike/body';
import { AT_THE_SIDE, HELD_OUT } from '../measure/arm/stopping';
import { METRIC } from '../units/units';
import { LEFT_ARM, LEGS, WHOLE, suitOf } from './fixtures';
import { bodyFor, suitWorn } from './worn';
import { stopNumbers, suitInUseWorn } from './wornInUse';

const view = { arm: HELD_OUT, light: 'green', off: false, selected: null } as const;

describe('the suit in use on the wearer', () => {
  it('holds each arm in a module out in front, level with its shoulder and straight, and leaves the other arm hanging', () => {
    const design = suitOf(LEFT_ARM), skeleton = bodyFor(design).skeleton;
    const worn = suitInUseWorn(design, METRIC, view), frames = bodyFrames(skeleton, worn.pose);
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
    expect(suitInUseWorn(design, METRIC, { ...view, arm: AT_THE_SIDE }).pose.turns).toEqual(suitWorn(design, METRIC, false, null).pose.turns);
  });

  it('numbers each stop as the list does, and marks those with a place on the body: the app’s Stop has none', () => {
    const whole = suitOf(WHOLE);
    expect(stopNumbers(whole)).toEqual([{ id: 'chin-pad', number: 1 }, { id: 'belt-button', number: 2 }, { id: 'push-arm', number: 3 }, { id: 'app', number: 4 }, { id: 'pull-tabs', number: 5 }]);
    const worn = suitInUseWorn(whole, METRIC, { ...view, selected: 'belt-button' });
    expect(worn.marks!.map(mark => [mark.number, mark.state, mark.selected])).toEqual([[1, 'stop', false], [2, 'stop', true], [3, 'stop', false], [5, 'stop', false]]);
    // The chin pad's mark is on the pad, and the belt button's on the button.
    expect(worn.marks![0]!.at).toEqual(worn.boxes.find(box => box.id === 'chin-pad')!.at);
    expect(worn.marks![1]!.at).toEqual(worn.boxes.find(box => box.id === 'stop-button')!.at);
    expect(suitInUseWorn(suitOf(LEGS), METRIC, { ...view, arm: AT_THE_SIDE }).marks!.map(mark => mark.number)).toEqual([1]);
  });

  it('shows the monitor’s light on the chest band in the light’s colour', () => {
    const red = suitInUseWorn(suitOf(LEGS), METRIC, { ...view, arm: AT_THE_SIDE, light: 'red' });
    expect(red.light).toBe('red');
    expect(red.boxes.find(box => box.id === 'monitor-light')!.color).toBe('#d62828');
    expect(suitInUseWorn(suitOf(LEGS), METRIC, { ...view, arm: AT_THE_SIDE, light: 'yellow' }).boxes.find(box => box.id === 'monitor-light')!.color).toBe('#f2b600');
  });

  it('leaves the wearer standing without the suit once it is taken off', () => {
    const off = suitInUseWorn(suitOf(WHOLE), METRIC, { ...view, arm: AT_THE_SIDE, off: true });
    expect([off.lines, off.boxes, off.marks, off.labels, off.light]).toEqual([[], [], [], [], null]);
  });
});
