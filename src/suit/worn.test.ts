// @vitest-environment node
/* The suit drawn on the standing simulated wearer (docs/suit-standard.md). Intent, from the approved screens: the body
 * wears the core and a module on each picked limb, each part named; arm cables run to the motors at the back; the stop
 * for what is worn is on the body; and at the whole-suit step each check's number is marked where it acts. */
import { describe, expect, it } from 'vitest';
import { METRIC } from '../units/units';
import { ARMS, ARM_AND_LEG, LEGS, suitOf } from './fixtures';
import { suitFor } from './progress';
import { suitWorn } from './worn';

const ids = (items: readonly { id: string }[]) => items.map(item => item.id);

// Sizing the arm does not change the standing drawing; it adds a machine search and a second hip simulation under load.
const mixedSuit = () => suitFor({ config: ARM_AND_LEG, wearer: 'middling', arms: { right: null } });

describe('the suit on the wearer', () => {
  it('draws an arm module on the picked arm only, with two cables to two motors at the back, and the one leg’s cord', () => {
    const worn = suitWorn(mixedSuit(), METRIC, false, null);
    expect(ids(worn.lines).filter(id => id.startsWith('arm-cable'))).toEqual(['arm-cable-shoulder-R', 'arm-cable-elbow-R']);
    expect(worn.lines.filter(line => line.kind === 'cable')).toHaveLength(2);
    expect(ids(worn.boxes).filter(id => id.startsWith('motor'))).toEqual(['motor-shoulder-R', 'motor-elbow-R']);
    expect(ids(worn.lines).filter(id => id.startsWith('cord'))).toEqual(['cord-R']);
    expect(ids(worn.boxes)).toContain('battery');
    expect(worn.labels.map(label => label.text)).toEqual(expect.arrayContaining([
      'Right arm module · AS-1', 'Hand end · HS-5, palm clear', 'Belt stop button, by the free left hand', 'Right leg module · HU-2, no motor', 'Chest band and monitor',
    ]));
  });

  it('puts the belt button toward the free hand: to the wearer’s left of the buckle with the right arm in a module', () => {
    const worn = suitWorn(mixedSuit(), METRIC, false, null);
    // y is to the wearer's left.
    expect(worn.boxes.find(box => box.id === 'stop-button')!.at[1]).toBeGreaterThan(0);
    expect(ids(worn.boxes)).not.toContain('chin-pad');
  });

  it('draws the chin pad at the collar with both arms in modules, and no cord, battery or stop where nothing is powered', () => {
    const arms = suitWorn(suitOf(ARMS), METRIC, false, null);
    expect(ids(arms.boxes)).toEqual(expect.arrayContaining(['chin-pad', 'stop-button', 'battery']));
    expect(arms.labels.map(label => label.text)).toContain('Chin pad stop at the collar');
    expect(arms.lines.filter(line => line.kind === 'cord')).toEqual([]);

    const legs = suitWorn(suitOf(LEGS), METRIC, false, null);
    expect(legs.lines.filter(line => line.kind === 'cable')).toEqual([]);
    expect(ids(legs.boxes).filter(id => ['chin-pad', 'stop-button', 'battery'].includes(id))).toEqual([]);
  });

  it('marks each check that is part of the suit with its number and state, and rings the one picked', () => {
    const suit = suitOf(ARMS);
    const worn = suitWorn(suit, METRIC, true, 'mass');
    // Two arm modules have no slide or pull-tab to reach, so check 6 has no mark.
    expect(worn.marks.map(mark => [mark.number, mark.state])).toEqual([[1, 'pass'], [2, 'pass'], [3, 'pass'], [4, 'pass'], [5, 'pass'], [7, 'fail']]);
    expect(worn.marks.filter(mark => mark.selected).map(mark => mark.number)).toEqual([2]);
    expect(worn.labels).toEqual([]);
    expect(suitWorn(suit, METRIC, false, null).marks).toEqual([]);
  });
});
