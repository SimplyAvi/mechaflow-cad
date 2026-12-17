/* The cable check as the Checks panel reads it: Not checked, Pass, Fail and Out of date, and what each says. */
import { describe, expect, it } from 'vitest';
import { sharedView } from '../library/view';
import type { AssemblyDocument } from '../precision/documents';
import { editDocument } from '../precision/documentFile';
import { wireFingerprint, type BlockedCrossing, type OpeningCrossing, type WireFitResult } from '../precision/wireFit';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { connectPins } from '../precision/wiring';
import { METRIC } from '../units/units';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { markedComponents, runChecks } from './run';
import type { CheckInput, WireState } from './types';

const pins = ['V+', 'GND'];
const board = (name: string) => plate(name, [60, 40, 10], [{ id: 'out', name: 'Out', pins, face: 'end' }]);
const rig = (): AssemblyDocument => connectPins(assemblyOf([board('From'), [0, 0, 0]], [board('To'), [200, 0, 0]]), pins.map(pin => [{ instanceId: 'From', portId: 'out', pin }, { instanceId: 'To', portId: 'out', pin }]));
const noFaces = () => ({ faces: [], known: { keys: new Set<string>() }, solid: null });
const input = (document: AssemblyDocument, wires: WireState | undefined): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
  stated: statedNeeds(document, null), facesOf: noFaces, solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, wires,
});
const blocked = (over: Partial<BlockedCrossing> = {}): BlockedCrossing => ({
  kind: 'blocked', id: 'wire:run:Wall:1', runKey: 'run', instanceId: 'Wall', partName: 'Wall', segment: 1,
  entryMm: [100, 20, 29], exitMm: [110, 20, 29], direction: [1, 0, 0], wallMm: 10, volumeMm3: 80,
  entryFace: { faceKey: 'face-0', label: 'Left face', pointMm: [0, 20, 29], normal: [-1, 0, 0] },
  exitFace: { faceKey: 'face-1', label: 'Right face', pointMm: [10, 20, 29], normal: [1, 0, 0] },
  nearestOpening: null, region: { positions: new Float32Array(), indices: new Uint32Array(), bounds: [[100, 18, 27], [110, 22, 31]] }, ...over,
});
const through = (): OpeningCrossing => ({
  kind: 'opening', id: 'wire:run:Wall:hole:1', runKey: 'run', instanceId: 'Wall', partName: 'Wall', segment: 1,
  opening: { diameterMm: 8, lengthMm: 10, centreMm: [105, 20, 29], axis: [1, 0, 0], offsetMm: 0, fits: true }, clearanceMm: 2.42, atMm: [105, 20, 29],
});
const result = (assembly: AssemblyDocument, crossings: WireFitResult['runs'][number]['crossings'] = [], extra: Partial<WireFitResult> = {}): WireFitResult => ({
  fingerprint: wireFingerprint(assembly), unbuilt: [], unjudged: [], unrouted: [], holesSkipped: [], ...extra,
  runs: [{ key: 'run', names: ['From', 'To'], instanceIds: ['From', 'To'], bundleMm: 3.15, crossings }],
});
const state = (assembly: AssemblyDocument, run?: WireFitResult, extra: Partial<WireState> = {}): WireState => ({ current: wireFingerprint(assembly), run, running: false, error: null, ...extra });
const rows = (assembly: AssemblyDocument, wires: WireState | undefined) => runChecks(input(assembly, wires)).checks.filter(check => check.id.startsWith('wires:'));

describe('the cable check', () => {
  it('is not there for a part, or an assembly with no wire', () => {
    const assembly = rig();
    expect(rows(assembly, undefined)).toEqual([]);
    expect(rows({ ...assembly, nets: [] }, state(assembly))).toEqual([]);
  });

  it('is Not checked until Wiring has been open, and says how', () => {
    const assembly = rig();
    const [row] = rows(assembly, state(assembly));
    expect(row).toMatchObject({ state: 'not-checked', show: { kind: 'wire', runKey: null, crossingId: null } });
    expect(row.fix).toMatch(/Wiring/);
    expect(rows(assembly, state(assembly, undefined, { running: true }))[0].why).toMatch(/Checking/);
    expect(rows(assembly, state(assembly, undefined, { error: 'The kernel stopped.' }))[0]).toMatchObject({ state: 'not-checked' });
  });

  it('fails a run through a part with no opening, naming the part and both faces, with a Show me and a mark on the part', () => {
    const assembly = rig();
    const report = runChecks(input(assembly, state(assembly, result(assembly, [blocked()]))));
    const row = report.checks.find(check => check.id === 'wires:wire:run:Wall:1')!;
    expect(row).toMatchObject({ state: 'fail', title: 'From to To cable goes through Wall', components: ['Wall'], show: { kind: 'wire', runKey: 'run', crossingId: 'wire:run:Wall:1' } });
    expect(row.why).toMatch(/3\.15 mm cable runs through 10 mm of Wall in at its left face and out at its right face\. Wall has no opening there\./);
    expect(row.fix).toMatch(/at least 3\.35 mm across/);
    expect(report.toFix).toBeGreaterThanOrEqual(1);
    expect(markedComponents(report).get('Wall')).toMatchObject({ state: 'fail' });
  });

  it('says whether the nearest hole is too narrow or only out of line', () => {
    const assembly = rig();
    const hole = (diameterMm: number, fits: boolean, offsetMm: number) => ({ diameterMm, lengthMm: 10, centreMm: [105, 20, 29] as [number, number, number], axis: [1, 0, 0] as [number, number, number], offsetMm, fits });
    const [narrow] = rows(assembly, state(assembly, result(assembly, [blocked({ nearestOpening: hole(3, false, 0.4) })])));
    expect(narrow.why).toMatch(/nearest hole, 3 mm across, is too narrow for it/);
    const [off] = rows(assembly, state(assembly, result(assembly, [blocked({ nearestOpening: hole(8, true, 6) })])));
    expect(off.why).toMatch(/nearest hole, 8 mm across, is wide enough, but the cable is 6 mm out of line/);
  });

  it('passes a run that meets nothing, and one through a hole wide enough, which it names', () => {
    const assembly = rig();
    const [clear] = rows(assembly, state(assembly, result(assembly)));
    expect(clear).toMatchObject({ state: 'pass', title: 'From to To cable clears the parts', components: [] });
    expect(clear.why).toMatch(/meets no part/);
    const [hole] = rows(assembly, state(assembly, result(assembly, [through()])));
    expect(hole.state).toBe('pass');
    expect(hole.why).toMatch(/goes through the 8 mm hole in Wall, with 2\.42 mm to spare all round/);
    expect(hole.show).toMatchObject({ kind: 'wire', crossingId: 'wire:run:Wall:hole:1' });
  });

  it('is never Pass while a part was left out, but a run that already fails still fails', () => {
    const assembly = rig();
    const left = { unbuilt: [{ instanceId: 'Odd', name: 'Odd', message: 'The hole misses the solid.' }] };
    const [row] = rows(assembly, state(assembly, result(assembly, [], left)));
    expect(row).toMatchObject({ state: 'not-checked', components: ['From', 'To', 'Odd'] });
    expect(row.why).toMatch(/Odd could not be built \(The hole misses the solid\.\)/);
    expect(rows(assembly, state(assembly, result(assembly, [blocked()], left))).map(item => item.state)).toEqual(['fail']);
    const unplaced = rows(assembly, state(assembly, result(assembly, [], { unrouted: ['run'] })));
    expect(unplaced[0]).toMatchObject({ state: 'not-checked' });
    expect(unplaced[0].why).toMatch(/has no position on its part/);
    const waiting = rows(assembly, state(assembly, result(assembly, [], { holesSkipped: ['Wall'] })));
    expect(waiting[0]).toMatchObject({ state: 'not-checked' });
    expect(waiting[0].why).toMatch(/holes of Wall were not read/);
  });

  it('is Out of date when the wiring or a part changes after it, still marking where it found a problem', () => {
    const assembly = rig();
    const found = result(assembly, [blocked()]);
    const moved = editDocument(assembly, draft => { draft.instances[1].positionMm = [210, 0, 0]; });
    const [row] = rows(moved, state(moved, found));
    expect(row).toMatchObject({ state: 'out-of-date', components: expect.arrayContaining(['Wall', 'From', 'To']) });
    expect(row.fix).toMatch(/Wiring/);
    const regauged = editDocument(assembly, draft => { draft.nets[0].gaugeAwg = 14; });
    expect(rows(regauged, state(regauged, found))[0].state).toBe('out-of-date');
    expect(rows(assembly, state(assembly, found))[0].state).toBe('fail');
  });
});
