/* A design for a person lists the checks that matter on its part of the body, and never hides what fails or what a need rests on. */
import { afterEach, describe, expect, it } from 'vitest';
import { sharedView } from '../library/view';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { narrowChecks, runChecks } from './run';
import { registerChecks } from './registry';
import type { CheckEntry, CheckInput, CheckState } from './types';
import { METRIC } from '../units/units';
import { newAssembly, type CadDocument } from '../precision/documents';

const entry = (id: string, state: CheckState, needs: CheckEntry['needs'] = []): CheckEntry =>
  ({ id, title: id, state, why: 'Test.', show: { kind: 'design' }, needs, components: [], source: 'Test' });

function input(document: CadDocument): CheckInput {
  return {
    document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
    stated: statedNeeds(document, null), facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
  };
}

afterEach(() => {
  for (const id of ['bearing-seats', 'grip']) registerChecks({ id, run: () => [] });
});

describe('the checks of a design for a person', () => {
  const stubbed = () => {
    registerChecks({ id: 'bearing-seats', run: () => [entry('seat:ok', 'pass'), entry('seat:unchecked', 'not-checked'), entry('seat:fail', 'fail'), entry('seat:old', 'out-of-date'), entry('seat:payload', 'pass', ['payload'])] });
    registerChecks({ id: 'grip', run: () => [entry('grip:ok', 'pass'), entry('grip:note', 'note')] });
    return newAssembly('Hand');
  };

  it('lists every check for a machine', () => {
    const report = runChecks(input(stubbed()));
    expect(report.checks.map(item => item.id)).toEqual(expect.arrayContaining(['seat:ok', 'seat:unchecked', 'seat:fail', 'seat:old', 'seat:payload', 'grip:ok', 'grip:note']));
    expect(report.narrowedTo).toBeUndefined();
  });

  it('leaves out only what passes, is not checked or is a note, among the checks that do not matter on that part of the body', () => {
    const full = runChecks(input(stubbed()));
    const report = narrowChecks(full, ['hand']);
    const ids = report.checks.map(item => item.id);
    // The bearing seat check does not apply to a hand: a failure, a stale result and a need's check stay, the rest go.
    expect(ids).toEqual(expect.arrayContaining(['seat:fail', 'seat:old', 'seat:payload']));
    expect(ids).not.toContain('seat:ok');
    expect(ids).not.toContain('seat:unchecked');
    // The grip checks matter on a hand, so all of them stay.
    expect(ids).toEqual(expect.arrayContaining(['grip:ok', 'grip:note']));
    expect(report.narrowedTo).toEqual({ regions: ['hand'], hidden: 2 });
    expect(report.toFix).toBe(2);
    // Only the panel's view is narrowed: the full report still holds every check, for evidence, the report and export notes.
    expect(full.checks.map(item => item.id)).toEqual(expect.arrayContaining(['seat:ok', 'seat:unchecked']));
    expect(full.narrowedTo).toBeUndefined();
  });

  it('leaves the grip checks out of a design for the upper arm, and says how many it left out', () => {
    const report = narrowChecks(runChecks(input(stubbed())), ['upper-arm']);
    expect(report.checks.map(item => item.id)).not.toContain('grip:ok');
    expect(report.narrowedTo).toEqual({ regions: ['upper-arm'], hidden: 4 });
  });

  it('keeps what matters on any of the parts a design is for', () => {
    const report = narrowChecks(runChecks(input(stubbed())), ['upper-arm', 'hand']);
    // The grip checks matter on the hand, so a design for the upper arm and hand keeps them.
    expect(report.checks.map(item => item.id)).toEqual(expect.arrayContaining(['grip:ok', 'grip:note']));
    expect(report.narrowedTo).toEqual({ regions: ['upper-arm', 'hand'], hidden: 2 });
  });
});
