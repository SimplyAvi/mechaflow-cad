/* The fit check as the Checks panel reads it: Not checked, Pass, Fail and Out of date, and what an export says. */
import { describe, expect, it } from 'vitest';
import { sharedView } from '../library/view';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { fitFingerprint, type FitResult, type OverlapFinding } from '../precision/fit';
import { partFromPrimitive } from '../precision/documentAdapter';
import { insertComponent } from '../precision/placeSources';
import { METRIC } from '../units/units';
import { assemblyNotes, exportNotes } from './exportNotes';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { markedComponents, runChecks } from './run';
import type { CheckInput, FitState } from './types';

const bar = (name: string) => partFromPrimitive({ id: name, name, feature: { kind: 'box', size: [10, 10, 10] }, position: [0, 0, 0], rotation: [0, 0, 0], color: '#888', separation: [0, 0, 0] });
function pair(): { assembly: AssemblyDocument; ids: [string, string] } {
  let assembly = newAssembly('Joint');
  const ids: string[] = [];
  for (const name of ['Plate', 'Screw']) {
    const next = insertComponent(assembly, bar(name));
    assembly = next.assembly;
    ids.push(next.instanceId);
  }
  return { assembly, ids: ids as [string, string] };
}
const noFaces = () => ({ faces: [], known: { keys: new Set<string>() }, solid: null });
const input = (document: AssemblyDocument, fit: FitState | undefined): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
  stated: statedNeeds(document, null), facesOf: noFaces, solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, fit,
});
const overlap = (ids: [string, string]): OverlapFinding => ({
  kind: 'overlap', id: `overlap:${ids.join(':')}`, parties: [{ instanceId: ids[0], name: 'Plate' }, { instanceId: ids[1], name: 'Screw' }],
  volumeMm3: 341.5, bounds: [[40, 30, 8], [58, 48, 14]], mesh: { positions: new Float32Array(), indices: new Uint32Array() },
});
const run = (assembly: AssemblyDocument, findings: FitResult['findings'] = [], extra: Partial<FitResult> = {}): FitResult => ({
  fingerprint: fitFingerprint(assembly), findings, components: 2, pairs: 1, unbuilt: [], unjudged: [], holesSkipped: [], ...extra,
});
const state = (assembly: AssemblyDocument, result?: FitResult, extra: Partial<FitState> = {}): FitState =>
  ({ current: fitFingerprint(assembly), run: result, running: false, error: null, ...extra });
const fitRows = (assembly: AssemblyDocument, fit: FitState | undefined) => runChecks(input(assembly, fit)).checks.filter(check => check.id.startsWith('fit:'));

describe('the fit check', () => {
  it('is not there for a part, or an assembly of one component', () => {
    const { assembly } = pair();
    expect(fitRows(assembly, undefined)).toEqual([]);
    expect(fitRows({ ...assembly, instances: assembly.instances.slice(0, 1) }, state(assembly))).toEqual([]);
  });

  it('is Not checked until it is asked for, and says how', () => {
    const { assembly } = pair();
    const [row] = fitRows(assembly, state(assembly));
    expect(row).toMatchObject({ state: 'not-checked', show: { kind: 'fit', findingId: null } });
    expect(row.fix).toMatch(/Check fit/);
    expect(fitRows(assembly, state(assembly, undefined, { running: true }))[0].why).toMatch(/Checking/);
    expect(fitRows(assembly, state(assembly, undefined, { error: 'The kernel stopped.' }))[0]).toMatchObject({ state: 'not-checked' });
  });

  it('passes a clean assembly and says what was compared', () => {
    const { assembly } = pair();
    const rows = fitRows(assembly, state(assembly, run(assembly)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: 'pass' });
    expect(rows[0].why).toMatch(/2 parts compared, 1 pair/);
  });

  it('fails an overlap with the parts involved, a Show me to it, and a mark on each part', () => {
    const { assembly, ids } = pair();
    const report = runChecks(input(assembly, state(assembly, run(assembly, [overlap(ids)]))));
    const row = report.checks.find(check => check.id === `fit:overlap:${ids.join(':')}`)!;
    expect(row).toMatchObject({ state: 'fail', title: 'Plate and Screw overlap', components: ids, show: { kind: 'fit', findingId: `overlap:${ids.join(':')}` } });
    expect(row.why).toMatch(/share .* of material, in a region 18 × 18 × 6 mm/);
    expect(row.fix).toBeTruthy();
    expect(report.toFix).toBeGreaterThanOrEqual(1);
    expect(markedComponents(report).get(ids[0])).toMatchObject({ state: 'fail' });
    expect(markedComponents(report).get(ids[1])).toMatchObject({ state: 'fail' });
  });

  it('goes Out of date when a part or a mate changes, still marking the parts it found', () => {
    const { assembly, ids } = pair();
    const found = run(assembly, [overlap(ids)]);
    const moved: AssemblyDocument = { ...assembly, instances: assembly.instances.map((instance, i) => i ? { ...instance, positionMm: [1, 2, 3] } : instance) };
    const rows = fitRows(moved, state(moved, found));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: 'out-of-date', components: ids });
    const withMate: AssemblyDocument = { ...assembly, mates: [{ id: 'm', name: 'Fastened', kind: 'fastened', ends: [{ instanceId: ids[0], portId: null, frame: null }, { instanceId: ids[1], portId: null, frame: null }], motion: null, limits: null, metadata: {} }] };
    expect(fitRows(withMate, state(withMate, run(assembly)))[0].state).toBe('out-of-date');
  });

  it('does not read Pass while a part could not be built', () => {
    const { assembly, ids } = pair();
    const rows = fitRows(assembly, state(assembly, run(assembly, [], { unbuilt: [{ instanceId: ids[1], name: 'Screw', message: 'It has no solid yet.' }] })));
    expect(rows.map(row => row.state)).toEqual(['not-checked']);
    expect(rows[0].why).toMatch(/Screw could not be built \(It has no solid yet\.\)/);
  });
});

describe('what an export says', () => {
  it('names what fails, what is out of date and what is not checked, worst first', () => {
    const { assembly, ids } = pair();
    const failing = runChecks(input(assembly, state(assembly, run(assembly, [overlap(ids)]))));
    expect(exportNotes(failing).map(note => note.state)).toEqual(['fail', 'not-checked']);
    expect(exportNotes(failing)[0].text).toBe('1 check fails: Plate and Screw overlap.');
    const unchecked = runChecks(input(assembly, state(assembly)));
    expect(exportNotes(unchecked)[0]).toMatchObject({ state: 'not-checked' });
    expect(exportNotes(unchecked)[0].text).toMatch(/have not been made: .*Parts fit together/);
    expect(exportNotes(null)).toEqual([]);
  });

  it('says so when nothing has been checked at all, and nothing when everything passes', () => {
    const { assembly } = pair();
    const clean = runChecks(input(assembly, state(assembly, run(assembly))));
    expect(exportNotes({ ...clean, checks: clean.checks.filter(check => check.state === 'pass'), needs: [] })).toEqual([]);
    expect(exportNotes({ ...clean, checks: [], needs: [] })[0].text).toMatch(/Nothing has been checked/);
  });

  it('reminds a part about the assemblies that use it, but only where the fit is not known to hold', () => {
    expect(assemblyNotes([{ name: 'Arm', standing: 'pass' }])).toEqual([]);
    expect(assemblyNotes([{ name: 'Arm', standing: 'not-checked' }, { name: 'Lift', standing: 'fail' }, { name: 'Hand', standing: 'out-of-date' }]).map(note => note.text)).toEqual([
      'Arm uses this part, and its fit has not been checked.',
      'Lift uses this part, and its parts do not fit together.',
      'Hand uses this part, and changed after its fit was last checked.',
    ]);
  });
});
