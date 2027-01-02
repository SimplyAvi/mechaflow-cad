// @vitest-environment node
/* Putting on and taking off a suit for both arms (docs/arm-assist-standard.md, "Both arms").
 * Intent, from the task's goal ("show how a wearer or helper puts on and takes off a suit for both arms", judged "with
 * neither hand free"): every fastening the one-hand check reads is closed in one step of putting on and opened in one of
 * taking off, each by a helper; the wearer's own step needs no hand; the harness goes on before the arms and comes off
 * after them; and the other arm's cuffs and hand are said to go the same way. Nothing the drawing does not have is
 * fitted: the powered grip, an allowance, has no step. The fastenings' names and the worn parts' ids are the design's
 * own on the six simulated arms; everyday.test.ts makes the same steps from the worn drawing itself. */
import { describe, expect, it } from 'vitest';
import { donningBothArms, donningTables, type Fastened } from './donning';

const FASTENED: Fastened[] = [
  { partId: 'chest-strap', name: 'Chest strap buckle' }, { partId: 'waist-belt', name: 'Waist belt buckle' },
  { partId: 'upper-straps', name: 'Upper arm cuff strap nearest the elbow' }, { partId: 'upper-straps', name: 'Upper arm cuff strap nearest the shoulder' },
  { partId: 'forearm-straps', name: 'Forearm cuff strap nearest the elbow' }, { partId: 'forearm-straps', name: 'Forearm cuff strap nearest the wrist' },
];
/** What the design wears with the hand assist as its hand end, and with the powered grip. */
const WITH_HAND_ASSIST = ['back-plate', 'chest-strap', 'waist-belt', 'upper-cuff', 'upper-straps', 'forearm-cuff', 'forearm-straps', 'hand-assist', 'palm-hook'];
const WITH_POWERED_GRIP = WITH_HAND_ASSIST.map(id => id === 'hand-assist' ? 'powered-grip' : id);

describe('putting on a suit for both arms', () => {
  it('goes on seated, the harness first, then each strap of the worked arm by name, a helper doing all that needs a hand', () => {
    expect(donningBothArms('left', FASTENED, WITH_HAND_ASSIST).on.map(step => `${step.who}: ${step.text}`)).toEqual([
      'Wearer: Sit upright on a chair with armrests, clear of its back, and let each forearm rest on its armrest.',
      'Helper: From behind, lift the suit on by its back frame with each arm’s part hanging open at its side, slip a shoulder strap over each shoulder and set the back plate against the back.',
      'Helper: Close the chest strap buckle.',
      'Helper: Close the waist belt buckle.',
      'Helper: Set the upper arm cuff’s shell against the outer side of the left upper arm and close the upper arm cuff strap nearest the elbow and the upper arm cuff strap nearest the shoulder.',
      'Helper: With the left forearm level on its armrest, palm down, set the forearm cuff’s shell against its back and outer side and close the forearm cuff strap nearest the elbow and the forearm cuff strap nearest the wrist.',
      'Helper: Fit the hand assist on the left hand: the back-of-hand piece, a ring on each finger, and the thumb ring with its strap.',
      'Helper: Fit the right arm’s cuffs and hand the same way, with the straps its own reading of this step names.',
    ]);
  });

  it('names the right arm’s own parts for a right arm, and the left as the other', () => {
    const texts = donningBothArms('right', FASTENED, WITH_HAND_ASSIST).on.map(step => step.text);
    expect(texts.filter(text => /\b(left|right)\b/.test(text))).toEqual([
      'Set the upper arm cuff’s shell against the outer side of the right upper arm and close the upper arm cuff strap nearest the elbow and the upper arm cuff strap nearest the shoulder.',
      'With the right forearm level on its armrest, palm down, set the forearm cuff’s shell against its back and outer side and close the forearm cuff strap nearest the elbow and the forearm cuff strap nearest the wrist.',
      'Fit the hand assist on the right hand: the back-of-hand piece, a ring on each finger, and the thumb ring with its strap.',
      'Fit the left arm’s cuffs and hand the same way, with the straps its own reading of this step names.',
    ]);
  });

  it('has no step for the powered grip, an allowance with nothing drawn to fit, and so none for the hand', () => {
    const { on, off } = donningBothArms('left', FASTENED, WITH_POWERED_GRIP);
    expect([...on, ...off].map(step => step.text).filter(text => /\b(grip|hand assist|hand)\b/.test(text))).toEqual([
      'Fit the right arm’s cuffs and hand the same way, with the straps its own reading of this step names.',
      'Free the right arm’s hand and cuffs the same way.',
    ]);
    expect(on).toHaveLength(7);
    expect(off).toHaveLength(8);
  });
});

describe('taking off a suit for both arms', () => {
  it('comes off seated once it is stopped, the hand first, then each arm out of its cuffs and the harness last', () => {
    expect(donningBothArms('left', FASTENED, WITH_HAND_ASSIST).off.map(step => `${step.who}: ${step.text}`)).toEqual([
      'Wearer: Sit upright on a chair with armrests, clear of its back, and let each forearm rest on its armrest.',
      'Helper: See that the suit is stopped before anything is opened.',
      'Helper: Take the hand assist off the left hand: the thumb ring and its strap, the ring on each finger, then the back-of-hand piece.',
      'Helper: Open the forearm cuff strap nearest the elbow and the forearm cuff strap nearest the wrist and lift the forearm cuff’s shell off the left forearm.',
      'Helper: Open the upper arm cuff strap nearest the elbow and the upper arm cuff strap nearest the shoulder and lift the upper arm cuff’s shell off the left upper arm.',
      'Helper: Free the right arm’s hand and cuffs the same way.',
      'Helper: Open the waist belt buckle.',
      'Helper: Open the chest strap buckle.',
      'Helper: Slip both shoulder straps off and lift the suit away backwards by its back frame, each arm’s part with it.',
    ]);
  });
});

describe('with no hand free', () => {
  const NAMES = FASTENED.map(fastening => fastening.name);
  it.each([['putting it on', 'on'], ['taking it off', 'off']] as const)('a helper works every fastening the check reads once %s, and the wearer none', (_, way) => {
    const steps = donningBothArms('left', FASTENED, WITH_HAND_ASSIST)[way];
    expect(steps.filter(step => step.who === 'Helper').flatMap(step => step.fastenings).sort()).toEqual([...NAMES].sort());
    expect(steps.filter(step => step.who === 'Wearer').flatMap(step => step.fastenings)).toEqual([]);
  });
});

describe('the steps as tables', () => {
  it('numbers each step under its way and says who does it', () => {
    const [on, off] = donningTables(donningBothArms('left', FASTENED, WITH_HAND_ASSIST));
    expect(on).toMatchObject({ caption: 'Putting it on, seated', columns: ['Who'] });
    expect(on!.rows[0]).toEqual({ label: '1. Sit upright on a chair with armrests, clear of its back, and let each forearm rest on its armrest.', cells: [{ text: 'Wearer' }] });
    expect(on!.rows[2]).toEqual({ label: '3. Close the chest strap buckle.', cells: [{ text: 'Helper' }] });
    expect(off).toMatchObject({ caption: 'Taking it off, seated', columns: ['Who'] });
    expect(off!.rows.at(-1)).toEqual({ label: '9. Slip both shoulder straps off and lift the suit away backwards by its back frame, each arm’s part with it.', cells: [{ text: 'Helper' }] });
  });
});
