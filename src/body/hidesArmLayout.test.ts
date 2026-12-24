// The arm Layout stays out of a design for the forearm, wrist or hand; a design for the rest of the arm keeps it for arm-length work.
import { describe, expect, it } from 'vitest';
import { hasNoMotors, hidesArmLayout, personBrief } from './person';
import { leadsToArmStandard } from './regions';

describe('hidesArmLayout', () => {
  it.each([['forearm'], ['wrist'], ['hand']] as const)('hides it for the %s', region => {
    expect(hidesArmLayout(personBrief([region], 'left'))).toBe(true);
  });
  it('hides it when the hand is one of several parts', () => {
    expect(hidesArmLayout(personBrief(['upper-arm', 'hand'], 'right'))).toBe(true);
  });
  it('keeps it for the upper arm and elbow, and for a design with no person', () => {
    expect(hidesArmLayout(personBrief(['upper-arm', 'elbow'], 'right'))).toBe(false);
    expect(hidesArmLayout(null)).toBe(false);
  });
});

describe('the arm layout in a design for the whole arm', () => {
  it('keeps the layout and the motors where the shoulder and elbow are designed for with the forearm', () => {
    const arm = personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left');
    expect(hidesArmLayout(arm)).toBe(false);
    expect(hasNoMotors(arm)).toBe(false);
    expect(leadsToArmStandard(arm.regions)).toBe(true);
  });
  it('leads on to the arm standard only with the shoulder, the elbow and a forearm, wrist or hand together', () => {
    expect(leadsToArmStandard(['shoulder', 'elbow'])).toBe(false);
    expect(leadsToArmStandard(['elbow', 'forearm'])).toBe(false);
    expect(leadsToArmStandard(['shoulder', 'elbow', 'wrist'])).toBe(true);
  });
});
