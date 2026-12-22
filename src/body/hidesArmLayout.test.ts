// The arm Layout stays out of a design for the forearm, wrist or hand; a design for the rest of the arm keeps it for arm-length work.
import { describe, expect, it } from 'vitest';
import { hidesArmLayout, personBrief } from './person';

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
