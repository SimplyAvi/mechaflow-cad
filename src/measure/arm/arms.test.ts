/* Intent (the captain's words, MEC-353): "one design can hold one arm, two arms, ..." with "one arm standard record per chosen arm",
 * each arm's own measurements. Fixture: a design for the left arm saved before 2.55 with its machine drawn (v253-arm-designed). */
import { describe, expect, it } from 'vitest';
import saved from '../../../tests/fixtures/documents/v253-arm-designed.mfassembly.json';
import { openDocument } from '../../precision/documentFile';
import type { AssemblyDocument } from '../../precision/documents';
import { SAMPLE_ARMS } from '../sample/arms';
import { armMerge, armSlot, armView, referenceFor, withArmsChosen, withoutReferenceFor, withReferenceFor, workedArm } from './arms';
import { drawArm, simulatedReference } from './progress';

const left = (() => {
  const opened = openDocument(saved).document;
  if (opened.kind !== 'assembly') throw new Error('expected an assembly');
  return opened;
})();
const rightArm = SAMPLE_ARMS.find(arm => arm.side === 'right')!;
const both = (): AssemblyDocument => withReferenceFor(withArmsChosen(left, 'both'), 'right', simulatedReference(rightArm));
const machine = (assembly: AssemblyDocument) => ({ points: assembly.layout!.points.length, standIns: assembly.layout!.standIns.length, cables: assembly.layout!.cables.length, instances: assembly.instances.length });

describe('a design for both arms', () => {
  it('keeps the arm the design was for in the main slot and puts the other arm\'s reading beside it', () => {
    const design = both();
    expect(design.person).toMatchObject({ arms: 'both' });
    expect(armSlot(design, 'left')).toBe('main');
    expect(armSlot(design, 'right')).toBe('other');
    expect(design.measuredReference).toEqual(left.measuredReference);
    expect(referenceFor(design, 'right')?.arm).toBe('right');
    expect(design.otherReference?.arm).toBe('right');
  });

  it('shows the right arm alone: its reading, none of the left arm\'s record, and none of the left arm\'s machine', () => {
    const view = armView(both(), 'right');
    expect(view.person).toMatchObject({ arms: 'right' });
    expect(view.measuredReference?.arm).toBe('right');
    expect(view.metadata.armStandard).toBeUndefined();
    expect(machine(view)).toEqual({ points: 0, standIns: 0, cables: 0, instances: 0 });
  });

  it('shows the left arm as the design for one arm always was, with its record and its machine', () => {
    const view = armView(both(), 'left');
    expect(view.metadata.armStandard).toEqual(left.metadata.armStandard);
    expect(machine(view)).toEqual(machine(left));
    expect(machine(view)).toEqual({ points: 8, standIns: 8, cables: 2, instances: 2 });
  });

  it('puts an edit made on the right arm in its own record and leaves the left arm\'s record and machine as they were', () => {
    const design = both();
    const edited = { ...armView(design, 'right'), metadata: { armStandard: { handEnd: 'right-arm-record' } } } as unknown as AssemblyDocument;
    const merged = armMerge(design, 'right', edited);
    expect(merged.metadata.armStandardOther).toEqual({ handEnd: 'right-arm-record' });
    expect(merged.metadata.armStandard).toEqual(left.metadata.armStandard);
    expect(machine(merged)).toEqual(machine(left));
    expect(merged.measuredReference).toEqual(left.measuredReference);
  });

  it('goes back to one arm by keeping the arm chosen as the design\'s own, with the other arm\'s reading kept for choosing it again', () => {
    const one = withArmsChosen(both(), 'right');
    expect(one.person).toMatchObject({ arms: 'right' });
    expect(one.measuredReference?.arm).toBe('right');
    expect(one.otherReference).toEqual(left.measuredReference);
    expect(one.metadata.armStandardOther).toEqual(left.metadata.armStandard);
    expect(one.layout!.standIns).toHaveLength(0);
    expect(one.instances).toHaveLength(0);
  });

  it('works the first arm the design names when none is asked for, and the asked arm when the design is for it', () => {
    expect(workedArm(both(), null)).toBe('left');
    expect(workedArm(both(), 'right')).toBe('right');
    expect(workedArm(left, 'right')).toBe('left');
  });

  it('keeps each arm\'s readings with that arm through Both, Left, then Right', () => {
    const rightRef = both().otherReference;
    const chosen = withArmsChosen(withArmsChosen(both(), 'left'), 'right');
    expect(chosen.person).toMatchObject({ arms: 'right' });
    expect(chosen.measuredReference).toEqual(rightRef);
    expect(armView(withArmsChosen(chosen, 'both'), 'left').measuredReference?.arm).toBe('left');
  });

  it('files a reading taken with no arm named under the arm the design was for when the other arm is added', () => {
    const unlabelled = { ...left, measuredReference: { ...left.measuredReference!, arm: null } } as AssemblyDocument;
    const added = withArmsChosen(unlabelled, 'both');
    expect(referenceFor(added, 'left')?.arm).toBe('left');
    expect(referenceFor(added, 'right')).toBeNull();
  });

  it('takes the readings off the arm shown, and brings the other arm\'s into the main slot', () => {
    const second = withoutReferenceFor(both(), 'right');
    expect(second.otherReference).toBeUndefined();
    expect(second.measuredReference).toEqual(left.measuredReference);
    const first = withoutReferenceFor(both(), 'left');
    expect(first.measuredReference?.arm).toBe('right');
    expect(first.otherReference).toBeUndefined();
    // The first arm keeps its records, in the other slot, and its machine goes with them out of the remaining arm's view.
    expect(first.metadata.armStandardOther).toEqual(left.metadata.armStandard);
    expect(first.metadata.armStandard).toBeUndefined();
    expect(machine(armView(first, 'right'))).toEqual({ points: 0, standIns: 0, cables: 0, instances: 0 });
    expect(referenceFor(first, 'right')?.arm).toBe('right');
    expect(referenceFor(first, 'left')).toBeNull();
  });
  // The fixture's machine was drawn by an older drawing with eight points; the current drawing makes eleven, and a view that
  // missed the three added ones left them in the other arm's view (found when main's new drawing came in).
  it('takes the whole of a machine drawn by the current drawing out of the other arm\'s view and back', () => {
    const drawn = drawArm(left, 2);
    const design = withReferenceFor(withArmsChosen(drawn, 'both'), 'right', simulatedReference(rightArm));
    expect(machine(drawn).points).toBe(11);
    expect(machine(armView(design, 'right'))).toEqual({ points: 0, standIns: 0, cables: 0, instances: 0 });
    expect(machine(armMerge(design, 'right', armView(design, 'right')))).toEqual(machine(drawn));
  });
});
