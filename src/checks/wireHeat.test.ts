/* The wire heat check as the Checks panel reads it: Not checked until a current is entered, Pass, Fail with a
 * larger opening and a sleeve and the working, and Out of date when the wiring changes. */
import { describe, expect, it } from 'vitest';
import { sharedView } from '../library/view';
import type { AssemblyDocument, PartDocument } from '../precision/documents';
import { editDocument } from '../precision/documentFile';
import { wireFingerprint, type BlockedCrossing, type OpeningCrossing, type WireFitResult } from '../precision/wireFit';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { connectPins, updateNet } from '../precision/wiring';
import { METRIC, US_CUSTOMARY, type Units } from '../units/units';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { markedComponents, runChecks } from './run';
import type { CheckInput, WireState } from './types';

const pins = ['V+', 'GND'];
const board = (name: string) => plate(name, [60, 40, 10], [{ id: 'out', name: 'Out', pins, face: 'end' }]);
const made = (part: PartDocument, materialId: string, name: string): PartDocument => editDocument(part, draft => { draft.material = { materialId, name }; });
const rig = (materialId = 'mat-petg-generic'): AssemblyDocument => connectPins(
  assemblyOf([board('From'), [0, 0, 0]], [board('To'), [200, 0, 0]], [made(plate('Wall', [10, 40, 40]), materialId, materialId), [100, 0, 0]]),
  pins.map(pin => [{ instanceId: 'From', portId: 'out', pin }, { instanceId: 'To', portId: 'out', pin }]));
const carrying = (assembly: AssemblyDocument, amps: number | null, over: { gaugeAwg?: number; insulationC?: number | null } = {}): AssemblyDocument =>
  assembly.nets.reduce((next, net) => updateNet(next, net.id, { currentA: amps, ...over.insulationC !== undefined && { insulationC: over.insulationC }, ...over.gaugeAwg !== undefined && { gaugeAwg: over.gaugeAwg } }), assembly);

const noFaces = () => ({ faces: [], known: { keys: new Set<string>() }, solid: null });
const input = (document: AssemblyDocument, wires: WireState | undefined, units: Units = METRIC): CheckInput => ({
  document, units, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
  stated: statedNeeds(document, null), facesOf: noFaces, solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, wires,
});
const blocked = (): BlockedCrossing => ({
  kind: 'blocked', id: 'wire:run:Wall:1', runKey: 'run', instanceId: 'Wall', partName: 'Wall', segment: 1,
  entryMm: [100, 20, 20], exitMm: [110, 20, 20], direction: [1, 0, 0], wallMm: 10, volumeMm3: 80,
  entryFace: null, exitFace: null, nearestOpening: null, region: { positions: new Float32Array(), indices: new Uint32Array(), bounds: [[100, 18, 18], [110, 22, 22]] },
});
const through = (diameterMm: number): OpeningCrossing => ({
  kind: 'opening', id: 'wire:run:Wall:hole:1', runKey: 'run', instanceId: 'Wall', partName: 'Wall', segment: 1,
  opening: { diameterMm, lengthMm: 10, centreMm: [105, 20, 20], axis: [1, 0, 0], offsetMm: 0, fits: true }, clearanceMm: 1, atMm: [105, 20, 20],
});
const result = (assembly: AssemblyDocument, crossings: WireFitResult['runs'][number]['crossings'] = [], extra: Partial<WireFitResult> = {}): WireFitResult => ({
  fingerprint: wireFingerprint(assembly), unbuilt: [], unjudged: [], unrouted: [], holesSkipped: [], ...extra,
  runs: [{ key: RUN_KEY, names: ['From', 'To'], instanceIds: ['From', 'To'], bundleMm: 3.15, crossings: crossings.map(item => ({ ...item, runKey: RUN_KEY })) }],
});
// The key a run has: its two ends, sorted.
const RUN_KEY = [JSON.stringify(['From', 'out']), JSON.stringify(['To', 'out'])].sort().join();
const state = (assembly: AssemblyDocument, run?: WireFitResult, extra: Partial<WireState> = {}): WireState => ({ current: wireFingerprint(assembly), run, running: false, error: null, ...extra });
const heatRows = (assembly: AssemblyDocument, wires: WireState | undefined, units?: Units) => runChecks(input(assembly, wires, units)).checks.filter(check => check.id.startsWith('wire-heat:'));

describe('the wire heat check', () => {
  it('is not there for a part or an assembly with no wire', () => {
    const assembly = rig();
    expect(heatRows(assembly, undefined)).toEqual([]);
    expect(heatRows({ ...assembly, nets: [] }, state(assembly))).toEqual([]);
  });

  it('reads Not checked, never Pass, while no current is entered, however clear the cable is', () => {
    const assembly = rig();
    const rows = heatRows(assembly, state(assembly, result(assembly)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: 'not-checked', title: 'From to To cable heat' });
    expect(rows[0].why).toMatch(/No current is entered for V\+\./);
    expect(rows[0].why).toMatch(/No current is entered for GND\./);
    expect(rows[0].fix).toMatch(/Enter the current each wire carries in Wiring/);
    // One wire entered is not enough.
    const half = updateNet(assembly, assembly.nets[0].id, { currentA: 2 });
    expect(heatRows(half, state(half, result(half)))[0].state).toBe('not-checked');
  });

  it('reads Not checked for a gauge the table does not list', () => {
    const assembly = carrying(rig(), 1, { gaugeAwg: 28 });
    const [row] = heatRows(assembly, state(assembly, result(assembly)));
    expect(row.state).toBe('not-checked');
    expect(row.why).toMatch(/28 AWG.*no 105 °C rating/);
  });

  it('is Not checked until the cables are compared with the parts, saying how warm the wire is meanwhile', () => {
    const assembly = carrying(rig(), 5);
    const [row] = heatRows(assembly, state(assembly));
    expect(row.state).toBe('not-checked');
    expect(row.why).toMatch(/estimated at/);
    expect(row.why).toMatch(/Which parts it goes through is not known/);
  });

  it('passes a cool wire through PETG, with its working', () => {
    const assembly = carrying(rig(), 5);
    const [row] = heatRows(assembly, state(assembly, result(assembly, [blocked()])));
    expect(row).toMatchObject({ state: 'pass', show: { kind: 'wire', crossingId: 'wire:run:Wall:1' } });
    expect(row.why).toMatch(/warmest wire, V\+, is estimated at 49\.6 °C/);
    expect(row.why).toMatch(/It goes through Generic PETG printed polymer/);
    expect(row.working!.steps.join(' ')).toMatch(/heat deflection temperature of 70 °C/);
    expect(row.working!.source).toMatch(/Not a thermal simulation/);
    expect(row.figures!.rows.map(figure => figure.name)).toEqual(['V+ against its insulation', 'Wall (Generic PETG printed polymer)']);
  });

  it('fails a warm 20 AWG wire through PETG, suggesting a larger opening or a sleeve, labelled estimate, with the working', () => {
    const assembly = carrying(rig(), 10);
    const report = runChecks(input(assembly, state(assembly, result(assembly, [blocked()]))));
    const row = report.checks.find(check => check.id.startsWith('wire-heat:'))!;
    expect(row).toMatchObject({ state: 'fail', components: ['Wall'], show: { kind: 'wire', crossingId: 'wire:run:Wall:1' } });
    expect(row.why).toMatch(/V\+ is estimated at 78\.5 °C/);
    expect(row.why).toMatch(/Wall is Generic PETG printed polymer, whose heat deflection temperature is 70 °C/);
    expect(row.why).toMatch(/kept 10 °C under that: 60 °C/);
    expect(row.fix).toMatch(/an opening at least \d(\.\d+)? mm across where it goes through Wall \(the cable is 2\.74 mm\), or a sleeve or grommet rated for at least 79 °C/);
    expect(row.fix).toMatch(/estimate/);
    expect(row.working!.steps.join('\n')).toMatch(/2π × 0\.0263/);
    expect(row.working!.steps.join('\n')).toMatch(/Estimate|estimate/);
    expect(row.working!.source).toMatch(/Not a thermal simulation/);
    expect(markedComponents(report).get('Wall')).toMatchObject({ state: 'fail' });
    expect(report.toFix).toBeGreaterThanOrEqual(1);
  });

  it('says what to do about a part once, though the cable goes in and out of it', () => {
    const assembly = carrying(rig(), 10);
    const out = { ...blocked(), id: 'wire:run:Wall:2', entryMm: [110, 20, 20] as [number, number, number] };
    const [row] = heatRows(assembly, state(assembly, result(assembly, [blocked(), out])));
    expect(row.state).toBe('fail');
    expect(row.why.match(/V\+ is estimated at/g)).toHaveLength(1);
    expect(row.fix!.match(/Give the cable/g)).toHaveLength(1);
    expect(row.components).toEqual(['Wall']);
    expect(row.working!.steps.at(-1)).toMatch(/^Sources: .*awcwire\.com.*IEC 60028.*Incropera/);
  });

  it('passes the same wire through a hole as wide as the heat asks, and fails it in a narrower one', () => {
    const assembly = carrying(rig(), 10);
    const [wide] = heatRows(assembly, state(assembly, result(assembly, [through(8)])));
    expect(wide.state).toBe('pass');
    const [narrow] = heatRows(assembly, state(assembly, result(assembly, [through(2)])));
    expect(narrow).toMatchObject({ state: 'fail', show: { crossingId: 'wire:run:Wall:hole:1' } });
    expect(narrow.working!.steps.join(' ')).toMatch(/The opening there is 2 mm, too narrow/);
  });

  it('is fine in aluminium and fails a wire over its own rating in anything', () => {
    const metal = carrying(rig('mat-aluminum-6061-t6'), 10);
    expect(heatRows(metal, state(metal, result(metal, [blocked()])))[0].state).toBe('pass');
    const over = carrying(rig('mat-aluminum-6061-t6'), 14);
    const [row] = heatRows(over, state(over, result(over, [blocked()])));
    expect(row.state).toBe('fail');
    expect(row.why).toMatch(/carries 14 A but the table allows 13 A for 20 AWG at 105 °C/);
  });

  it('lets the same wire run hotter with a higher insulation rating, since the table rates it to reach it', () => {
    const hot = carrying(rig(), 10);
    const rated = carrying(rig(), 10, { insulationC: 200 });
    expect(heatRows(hot, state(hot, result(hot)))[0].why).toMatch(/78\.5 °C/);
    const [row] = heatRows(rated, state(rated, result(rated, [blocked()])));
    expect(row.state).toBe('fail');
    expect(row.why).toMatch(/estimated at 122 °C/);
  });

  it('is Not checked where the part has no material, or one with no temperature limit', () => {
    const assembly = carrying(rig('mat-nothing'), 5);
    const [row] = heatRows(assembly, state(assembly, result(assembly, [blocked()])));
    expect(row.state).toBe('not-checked');
    expect(row.why).toMatch(/Wall has/);
  });

  it('turns Out of date when a current, a gauge, an insulation rating or a part changes after the cables were compared', () => {
    const assembly = carrying(rig(), 5);
    const found = result(assembly, [blocked()]);
    expect(heatRows(assembly, state(assembly, found))[0].state).toBe('pass');
    for (const changed of [
      carrying(assembly, 6), carrying(assembly, 5, { gaugeAwg: 18 }), carrying(assembly, 5, { insulationC: 200 }),
      editDocument(assembly, draft => { draft.instances[2].positionMm = [110, 0, 0]; }),
    ]) {
      const [row] = heatRows(changed, state(changed, found));
      expect(row).toMatchObject({ state: 'out-of-date' });
      expect(row.fix).toMatch(/Wiring/);
    }
  });

  it('writes its figures in US customary units', () => {
    const assembly = carrying(rig(), 10);
    const [row] = heatRows(assembly, state(assembly, result(assembly, [blocked()])), US_CUSTOMARY);
    expect(row.why).toMatch(/173 °F/);
    expect(row.why).not.toMatch(/78\.5 °C/);
    expect(row.fix).toMatch(/in across/);
  });
});
