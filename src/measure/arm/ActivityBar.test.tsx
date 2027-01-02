/* The everyday activities bar shows its lengths in the project's units (the review of the arm assist's merges: the bar
 * said "mm" in a US customary project). Intent: the part nearest the skin reads into or from the skin as its gap says, in
 * the project's units, and so does the 3D mark's note; a failing check names how far, in the same units. The readings
 * here are typed by hand over the real activities of a left arm, since working out a reading takes the whole body. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { activitiesFor } from '../../body/activities';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
import { ActivityBar, nearestAt, nearestNote } from './ActivityBar';
import type { ActivityReading, Everyday, Finding } from './everyday';
import type { ArmCheck } from './standard';

afterEach(cleanup);

const activity = activitiesFor('left').find(item => item.id === 'chair')!;
const arm = { flexionDeg: 0, abductionDeg: 0, rotationDeg: 0, elbowDeg: 0 } as unknown as Finding['arm'];
const finding = (partName: string, mm: number): Finding => ({ check: 'chair', activity: 'chair', share: 1, arm, partId: 'forearm-cuff', partName, against: 'the chair’s arm', mm, fails: true });
const check: ArmCheck = { id: 'everyday-chair', step: 'everyday', label: 'Clear of the chair', pass: false, text: '', basis: '', fix: null };

/** The forearm cuff 4.6 mm into the skin early in the activity, the back plate 120 mm from it at the end. */
const reading: ActivityReading = {
  activity, stop: null, findings: [finding('Forearm cuff', 25.4)],
  nearest: [
    { share: 0.2, partId: 'forearm-cuff', partName: 'Forearm cuff', gapMm: -4.6 },
    { share: 1, partId: 'back-plate', partName: 'Back plate', gapMm: 120 },
  ],
  surroundings: [],
} as unknown as ActivityReading;
const everyday = { readings: [reading], checks: [check] } as unknown as Everyday;

const show = (units: Units, share: number) => render(<ActivityBar everyday={everyday} play={{ activity: 'chair', share, playing: false }} units={units} reducedMotion
  onChoose={() => {}} onPlay={() => {}} onSeek={() => {}} onClose={() => {}} />);
const nearestRow = () => within(screen.getByLabelText('What is going on')).getByText('Nearest the skin').nextElementSibling!;

describe('the everyday activities bar', () => {
  it('picks the part nearest the skin at the moment shown', () => {
    expect(nearestAt(reading, 0.1)?.partName).toBe('Forearm cuff');
    expect(nearestAt(reading, 0.9)?.partName).toBe('Back plate');
  });

  it('says how far the nearest part is into the skin, or from it, in millimetres in a metric project', () => {
    show(METRIC, 0.2);
    expect(nearestRow()).toHaveTextContent('Forearm cuff, 4.6 mm into the skin');
    cleanup();
    show(METRIC, 1);
    expect(nearestRow()).toHaveTextContent('Back plate, 120 mm from the skin');
  });

  it('says it in inches in a US customary project, with no millimetres left', () => {
    show(US_CUSTOMARY, 0.2);
    expect(nearestRow()).toHaveTextContent('Forearm cuff, 0.181 in into the skin');
    cleanup();
    show(US_CUSTOMARY, 1);
    expect(nearestRow()).toHaveTextContent('Back plate, 4.72 in from the skin');
    expect(screen.getByLabelText('Checks in this activity')).not.toHaveTextContent(/\bmm\b/);
  });

  it('gives how far a failing check goes in the project’s units', () => {
    show(US_CUSTOMARY, 1);
    expect(screen.getByLabelText('Checks in this activity')).toHaveTextContent('The forearm cuff, 0.984 in into the chair’s arm.');
    cleanup();
    show(METRIC, 1);
    expect(screen.getByLabelText('Checks in this activity')).toHaveTextContent('The forearm cuff, 25 mm into the chair’s arm.');
  });

  // From reading the coat sleeve between the cuffs: where it is read there is a distance from the elbow, which is a
  // length in the sentence like the one it is past the ease by.
  it('says where between the cuffs a sleeve does not go on, and by how much, in the project’s units', () => {
    const coat = activitiesFor('left').find(item => item.id === 'coat')!;
    const sleeve = (partName: string, against: string, mm: number): Finding => ({ check: 'sleeve', activity: 'coat', share: 0, arm, partId: 'forearm-guard', partName, against, mm, fails: true });
    const worn = {
      readings: [{ ...reading, activity: coat, findings: [sleeve('Forearm bar', 'round the forearm near its cuff’s wrist end', 100), sleeve('Forearm guard plate', 'between the cuffs, 5 mm from the elbow toward the wrist', 127)] }],
      checks: [{ ...check, id: 'everyday-sleeve', label: 'Fits under a coat sleeve' }],
    } as unknown as Everyday;
    const shown = (units: Units) => {
      render(<ActivityBar everyday={worn} play={{ activity: 'coat', share: 1, playing: false }} units={units} reducedMotion onChoose={() => {}} onPlay={() => {}} onSeek={() => {}} onClose={() => {}} />);
      return screen.getByLabelText('Checks in this activity');
    };
    expect(shown(METRIC)).toHaveTextContent('Fails here: Fits under a coat sleeve. Between the cuffs, 5 mm from the elbow toward the wrist, 127 mm past a sleeve’s ease; the forearm guard plate stands furthest out.');
    cleanup();
    const inches = shown(US_CUSTOMARY);
    expect(inches).toHaveTextContent('Between the cuffs, 0.197 in from the elbow toward the wrist, 5 in past a sleeve’s ease; the forearm guard plate stands furthest out.');
    expect(inches).not.toHaveTextContent(/\bmm\b/);
  });

  it('words the 3D mark’s note in the project’s units, into or from the skin', () => {
    expect(nearestNote(-4.6, METRIC)).toBe('nearest, 4.6 mm into the skin');
    expect(nearestNote(120, METRIC)).toBe('nearest, 120 mm from the skin');
    expect(nearestNote(-25.4, US_CUSTOMARY)).toBe('nearest, 0.984 in into the skin');
    expect(nearestNote(120, US_CUSTOMARY)).toBe('nearest, 4.72 in from the skin');
  });
});
