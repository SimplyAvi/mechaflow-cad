// The wiring-coverage check: pins that matter wired or left alone on purpose. See docs/wiring-electronics.md.
import { describe, expect, it } from 'vitest';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { armParts, pinCoverage, planArmWiring, wireTheArm } from '../library/armWiring';
import { sharedView } from '../library/view';
import { markUnused } from '../precision/wiring';
import { placedArm } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { runChecks } from './run';
import type { CheckEntry, CheckInput } from './types';

const row = (document: AssemblyDocument): CheckEntry | undefined => runChecks({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
} satisfies CheckInput).checks.find(check => check.id === 'wiring-coverage');

describe('the wiring coverage check', () => {
  it('says nothing about a design with none of the arm\u2019s electronics', () => {
    expect(row(newAssembly('Empty'))).toBeUndefined();
  });

  it('is Not checked while a pin that matters is open, names the pins, and shows the Wiring panel', () => {
    const assembly = placedArm();
    expect(armParts(assembly, sharedView).size).toBeGreaterThan(8);
    const entry = row(assembly)!;
    expect(entry.state).toBe('not-checked');
    expect(entry.why).toMatch(/pins that matter are neither wired nor marked unused: /);
    expect(entry.show).toEqual({ kind: 'wire', runKey: null, crossingId: null });
    expect(entry.fix).toMatch(/Wire the arm/);
  });

  it('passes once the arm is wired, counting each pin with its reason, and says it does not judge the wiring', () => {
    const wired = wireTheArm(placedArm(), sharedView);
    const entry = row(wired)!;
    expect(entry.state).toBe('pass');
    const rows = pinCoverage(wired, planArmWiring(wired, sharedView));
    expect(entry.why).toContain(`All ${rows.length} pins that matter are accounted for`);
    expect(entry.why).toMatch(/Whether the wiring is right is not judged here/);
  });

  it('is Not checked again when a unused mark is cleared, and an open pin can be marked with a reason', () => {
    const wired = wireTheArm(placedArm(), sharedView);
    const [first] = wired.unusedPins!;
    const { reason: _reason, ...pin } = first;
    const cleared = { ...wired, unusedPins: wired.unusedPins!.slice(1) };
    expect(row(cleared)!.state).toBe('not-checked');
    expect(row(markUnused(cleared, pin, 'Left off on purpose'))!.state).toBe('pass');
  });
});
