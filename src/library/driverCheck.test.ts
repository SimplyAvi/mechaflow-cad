// The driver check (ANA3): a motor's rated current per phase and the supply's voltage against the driver's
// published ratings, with the cooling the user says the driver has. See docs/checks.md.
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import type { CheckEntry, CheckInput } from '../checks/types';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { newAssembly, type AssemblyDocument, type NetPin } from '../precision/documents';
import { connectorsOf, connectPins } from '../precision/wiring';
import { METRIC, US_CUSTOMARY as US } from '../units/units';
import { itemById, sourceById, type LibraryItem } from './catalog';
import { carriersOf, coolingOf, driverRatings, judgeCurrent, judgeDriver, setDriverCooling } from './driverCheck';
import { insertItem, insertLibraryPart } from './part';
import { railSources } from './rail';
import { libraryView, sharedView } from './view';
import { partFromRecord, standardRecord, type LibraryRecord } from './records';

const A4988 = 'driver-pololu-a4988', DRV8825 = 'driver-pololu-drv8825', NEMA17 = 'motor-nema17-17hs19-2004s1', NEMA23 = 'motor-nema23-23hs22-2804s';
const SUPPLY = 'supply-meanwell-lrs-150-24', CONVERTER = 'converter-pololu-d36v50f6', FUSE = 'fuse-eaton-atc-10', STOP = 'estop-maple-pbs113', RELAY = 'relay-omron-g2r-1-e-dc24';

const placed = (assembly: AssemblyDocument, name: RegExp) => assembly.instances.find(instance => name.test(instance.name))!;
const end = (assembly: AssemblyDocument, name: RegExp, connector?: RegExp): Omit<NetPin, 'pin'> => {
  const instance = placed(assembly, name);
  const found = connectorsOf(assembly).filter(item => item.instanceId === instance.id).find(item => !connector || connector.test(item.port.name))!;
  return { instanceId: found.instanceId, portId: found.portId };
};
const wire = (assembly: AssemblyDocument, from: [RegExp, RegExp | undefined, string], to: [RegExp, RegExp | undefined, string]): AssemblyDocument =>
  connectPins(assembly, [[{ ...end(assembly, from[0], from[1]), pin: from[2] }, { ...end(assembly, to[0], to[1]), pin: to[2] }]]);

/** A driver, a motor and a supply, wired coil to coil and VMOT to +V, as the Wiring panel would. */
function arm(driver = A4988, motor = NEMA17, source = SUPPLY, pins: 'all' | 'motor' | 'none' = 'all'): AssemblyDocument {
  let assembly = [driver, motor, source].reduce((current, itemId) => insertItem(current, itemId), newAssembly('Arm'));
  const D = /driver|stepper driver/i, M = /NEMA/i, P = /supply|converter/i;
  if (pins !== 'none') {
    const coils: [string, string][] = driver === A4988 ? [['1A', 'A+'], ['1B', 'A-'], ['2A', 'B+'], ['2B', 'B-']] : [['A1', 'A+'], ['A2', 'A-'], ['B1', 'B+'], ['B2', 'B-']];
    for (const [coil, lead] of coils) assembly = wire(assembly, [D, /motor and supply/i, coil], [M, undefined, lead]);
  }
  if (pins === 'all') assembly = wire(assembly, [D, /motor and supply/i, 'VMOT'], [P, undefined, source === SUPPLY ? '+V' : 'VOUT']);
  return assembly;
}

const checks = (document: AssemblyDocument, units = METRIC, library = sharedView): CheckEntry[] => runChecks({
  document, units, library, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
} satisfies CheckInput).checks;
const driverRow = (document: AssemblyDocument, units = METRIC, library = sharedView) => checks(document, units, library).find(check => check.id.startsWith('driver:'));
const withCooling = (assembly: AssemblyDocument, cooling: 'none' | 'extra' | null) => setDriverCooling(assembly, placed(assembly, /driver/i).id, cooling);

describe('the driver check', () => {
  it('fails a 2.0 A phase motor on a driver that gives 1.5 A bare, says it needs cooling and shows the working', () => {
    const assembly = arm(DRV8825);
    const entry = driverRow(assembly)!;
    expect(entry).toMatchObject({ state: 'fail', title: 'DRV8825 stepper driver carrier (Pololu 2133): motor current and supply voltage' });
    expect(entry.why).toContain('rated 2 A per phase and DRV8825 stepper driver carrier (Pololu 2133) gives 1.5 A on the bare board: it needs cooling');
    expect(entry.why).toContain('With a heat sink or fan the maker gives up to 2.2 A');
    expect(entry.fix).toMatch(/Fit a heat sink or fan to .* under Cooling in Standard parts/);
    expect(entry.figures!.rows[0]).toMatchObject({ takes: '2 A', limit: '1.5 A', note: expect.stringMatching(/needs cooling/) });
    expect(entry.figures!.rows[0].share).toBeCloseTo(2 / 1.5);
    expect(entry).toMatchObject({ show: { kind: 'driver', instanceId: placed(assembly, /driver/i).id }, components: [placed(assembly, /driver/i).id], needs: [] });
  });

  it('passes the same motor once a heat sink is said to be fitted, relying on it, and names the figure', () => {
    const entry = driverRow(withCooling(arm(DRV8825), 'extra'))!;
    expect(entry.state).toBe('pass');
    expect(entry.why).toContain('with the cooling you stated');
    expect(entry.figures!.rows[0]).toMatchObject({ takes: '2 A', limit: '2.2 A' });
    expect(entry.working!.steps.join(' ')).toContain('does not check that a heat sink or fan is big enough');
    // Taking the cooling away again fails it.
    expect(driverRow(withCooling(withCooling(arm(DRV8825), 'extra'), null))!.state).toBe('fail');
  });

  it('passes a driver rated for the motor on the bare board, with no cooling needed', () => {
    // A TMC2209-class driver: a made-up item of 2.0 A per phase bare, for a 2.0 A motor.
    const base = standardRecord(DRV8825)! as Extract<LibraryRecord, { tier: 'standard' }>;
    const tmc: LibraryItem = {
      ...base.item, itemId: 'driver-test-tmc2209-class', name: 'TMC2209-class driver (test fixture)',
      ratings: base.item.ratings.map(rating => rating.label.includes('no heat sink') ? { ...rating, limit: 2.0 } : rating.label.includes('extra cooling') ? { ...rating, limit: 2.8 } : rating),
    };
    const ratings = driverRatings(tmc);
    expect(judgeCurrent(2.0, ratings, 'none')).toMatchObject({ verdict: 'bare' });
    expect(judgeCurrent(2.0, ratings, 'extra')).toMatchObject({ verdict: 'bare' });
    expect(judgeCurrent(2.4, ratings, 'none')).toMatchObject({ verdict: 'needs-cooling' });
    expect(judgeCurrent(2.4, ratings, 'extra')).toMatchObject({ verdict: 'cooled' });
    expect(judgeCurrent(2.9, ratings, 'extra')).toMatchObject({ verdict: 'over' });
  });

  it('passes the library drivers that carry the motor, and takes the heat sink only from the ones that need it', () => {
    // The A4988 gives 1 A bare and 2 A cooled: a 2.0 A motor is exactly at its cooled limit, which is a pass, and no more.
    expect(driverRow(arm(A4988))!.state).toBe('fail');
    const cooled = driverRow(withCooling(arm(A4988), 'extra'))!;
    expect(cooled.state).toBe('pass');
    expect(cooled.figures!.rows[0]).toMatchObject({ takes: '2 A', limit: '2 A' });
    // A 2.8 A motor is over what either gives, even cooled.
    const over = driverRow(withCooling(arm(DRV8825, NEMA23), 'extra'))!;
    expect(over.state).toBe('fail');
    expect(over.why).toContain('more than the 2.2 A');
    expect(over.why).toContain('No cooling makes up the difference');
    expect(over.fix).toMatch(/Choose a driver rated for at least 2\.8 A per phase/);
  });

  it('fails a supply outside the driver\'s motor supply range, naming both', () => {
    const converter = driverRow(withCooling(arm(DRV8825, NEMA17, CONVERTER), 'extra'))!;
    expect(converter.state).toBe('fail');
    expect(converter.why).toMatch(/gives 6 V and .* motor supply takes 8\.2 V to 45 V: too low for the board to run/);
    expect(converter.figures!.rows.find(row => row.name.includes('voltage'))).toMatchObject({ takes: '6 V', limit: '8.2 V to 45 V' });
    expect(converter.figures!.rows.find(row => row.name.includes('voltage'))!.share).toBeGreaterThan(1);
    // The 24 V supply is inside both drivers' ranges.
    for (const driver of [A4988, DRV8825]) {
      const entry = driverRow(withCooling(arm(driver), 'extra'))!;
      expect(entry.figures!.rows.find(row => row.name.includes('voltage'))!.share).toBeLessThan(1);
    }
  });

  it('fails a supply that is too high, and names the library drivers whose range takes it', () => {
    // A driver whose motor supply ends at 12 V, pinned in the project, on the 24 V supply.
    const base = standardRecord(A4988)! as Extract<LibraryRecord, { tier: 'standard' }>;
    const small: LibraryItem = { ...base.item, itemId: 'driver-test-low', ratings: base.item.ratings.map(rating => rating.label === 'Motor supply voltage' ? { ...rating, min: 5, limit: 12 } : rating) };
    const record: LibraryRecord = { ...base, itemId: small.itemId, item: small };
    const view = libraryView({ pins: [record] });
    let assembly = insertLibraryPart(insertItem(insertItem(newAssembly('Arm'), NEMA17), SUPPLY), partFromRecord(record));
    for (const [coil, lead] of [['1A', 'A+'], ['1B', 'A-'], ['2A', 'B+'], ['2B', 'B-']]) assembly = wire(assembly, [/stepper driver/i, /motor and supply/i, coil], [/NEMA/, undefined, lead]);
    assembly = wire(assembly, [/stepper driver/i, /motor and supply/i, 'VMOT'], [/supply/i, undefined, '+V']);
    const entry = driverRow(withCooling(assembly, 'extra'), METRIC, view)!;
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/gives 24 V and .* motor supply takes 5 V to 12 V: too high, and it can damage the board/);
    expect(entry.fix).toContain('Feed the motor supply from a supply or converter inside 5 V to 12 V');
    // Both library drivers take 24 V; only the DRV8825 takes 40 V.
    expect(entry.fix).toMatch(/A4988.*DRV8825/);
    expect(carriersOf(null, 40, true, METRIC).map(candidate => candidate.item.itemId)).toEqual([DRV8825]);
    expect(carriersOf(2.0, 24, false, METRIC)).toEqual([]);
    expect(carriersOf(1.5, 24, false, METRIC).map(candidate => candidate.item.itemId)).toEqual([DRV8825]);
  });

  it('is Not checked, never Pass, until the driver is wired to a motor and to a supply', () => {
    const unwired = driverRow(arm(A4988, NEMA17, SUPPLY, 'none'))!;
    expect(unwired.state).toBe('not-checked');
    expect(unwired.why).toMatch(/not wired to a motor: none of its motor coil pins \(2B, 2A, 1A, 1B\)/);
    expect(unwired.why).toMatch(/motor supply pin is not wired to a supply or converter/);
    expect(unwired.fix).toMatch(/Wire the driver in Wiring/);
    const noSupply = driverRow(withCooling(arm(A4988, NEMA17, SUPPLY, 'motor'), 'extra'))!;
    expect(noSupply.state).toBe('not-checked');
    expect(noSupply.why).not.toMatch(/not wired to a motor/);
    expect(noSupply.why).toMatch(/motor supply pin is not wired/);
    // A supply voltage out of range is a Fail even while the motor is still unwired.
    const converterOnly = arm(DRV8825, NEMA17, CONVERTER, 'all');
    expect(driverRow(converterOnly)!.state).toBe('fail');
  });

  it('reads the supply through a fuse, an emergency stop and a relay, and says what it went through', () => {
    let assembly = [A4988, NEMA17, SUPPLY, FUSE, STOP, RELAY].reduce((current, itemId) => insertItem(current, itemId), newAssembly('Arm'));
    const driver = /stepper driver/i;
    for (const [coil, lead] of [['1A', 'A+'], ['1B', 'A-'], ['2A', 'B+'], ['2B', 'B-']]) assembly = wire(assembly, [driver, /motor and supply/i, coil], [/NEMA/, undefined, lead]);
    assembly = wire(assembly, [/power supply/i, /terminal/i, '+V'], [/fuse/i, /blade/i, 'Blade 1']);
    assembly = wire(assembly, [/fuse/i, /blade/i, 'Blade 2'], [/emergency/i, /contact/i, 'NC-1']);
    assembly = wire(assembly, [/emergency/i, /contact/i, 'NC-2'], [/relay/i, /contacts/i, 'C']);
    assembly = wire(assembly, [/relay/i, /contacts/i, 'NO'], [driver, /motor and supply/i, 'VMOT']);
    const supplyPin = { ...end(assembly, driver, /motor and supply/i), pin: 'VMOT' };
    const [source] = railSources(assembly, supplyPin, sharedView);
    expect(source).toMatchObject({ name: expect.stringMatching(/power supply/), pin: '+V' });
    expect(source.via).toEqual([expect.stringMatching(/relay/i), expect.stringMatching(/stop/i), expect.stringMatching(/fuse/i)]);
    expect(railSources(assembly, { ...supplyPin, pin: 'GND-1' }, sharedView)).toEqual([]);
    const entry = driverRow(withCooling(assembly, 'extra'))!;
    expect(entry.state).toBe('pass');
    expect(entry.working!.steps.join(' ')).toMatch(/wired through .* to .* \+V\. Output voltage: 24 V\./);
  });

  it('gives every figure its source, in the working', () => {
    const entry = driverRow(withCooling(arm(DRV8825), 'extra'))!;
    const steps = entry.working!.steps;
    for (const sourceId of ['stepperonline-17hs19', 'pololu-2133-specs', 'meanwell-lrs150']) {
      expect(steps.join('\n'), sourceId).toContain(sourceById(sourceId).url);
    }
    expect(steps.join('\n')).toMatch(/read 20\d\d-\d\d-\d\d/);
    expect(steps.find(step => step.startsWith('Motor '))).toContain('Source:');
    expect(steps.find(step => step.startsWith('Supply:'))).toContain('Source:');
    expect(steps.at(-1)).toMatch(/does not know the current limit you set on the driver.*not a thermal or electrical simulation/);
  });

  it('shows figures in US customary where the project asks for it, and amperes and volts are the same there', () => {
    const entry = driverRow(arm(DRV8825), US)!;
    expect(entry.why).toContain('2 A per phase');
    expect(entry.figures!.rows.find(row => row.name.includes('voltage'))).toMatchObject({ takes: '24 V' });
  });

  it('is judged from the design as it is: a new motor wired later changes the row', () => {
    const before = driverRow(withCooling(arm(A4988), 'extra'))!;
    expect(before.state).toBe('pass');
    const after = driverRow(withCooling(arm(A4988, NEMA23), 'extra'))!;
    expect(after.state).toBe('fail');
  });

  it('reads the cooling a driver says it has, and nothing when it says nothing', () => {
    const assembly = arm(A4988);
    const driver = placed(assembly, /driver/i);
    expect(coolingOf(driver)).toEqual({ cooling: 'none', stated: false });
    const cooled = withCooling(assembly, 'extra');
    expect(coolingOf(placed(cooled, /driver/i))).toEqual({ cooling: 'extra', stated: true });
    expect(judgeDriver(cooled, placed(cooled, /driver/i), { library: sharedView, units: METRIC })!.stated).toBe(true);
    expect(judgeDriver(cooled, placed(cooled, /NEMA/), { library: sharedView, units: METRIC })).toBeNull();
    expect(Object.keys(placed(withCooling(cooled, null), /driver/i).metadata)).not.toContain('driverCooling');
  });
});

describe('the library the driver check reads', () => {
  const drivers = ['driver-pololu-a4988', 'driver-pololu-drv8825'].map(id => itemById(id)!);
  it('gives every driver a bare current, an extra-cooling current and a motor supply range, each with a source', () => {
    for (const driver of drivers) {
      const ratings = driverRatings(driver);
      expect(ratings.bare, driver.itemId).not.toBeNull();
      expect(ratings.cooled, driver.itemId).not.toBeNull();
      expect(ratings.cooled!.limit, driver.itemId).toBeGreaterThan(ratings.bare!.limit);
      expect(ratings.supply, driver.itemId).toMatchObject({ min: expect.any(Number) });
      for (const rating of [ratings.bare!, ratings.cooled!, ratings.supply!]) expect(driver.sourceIds).toContain(rating.sourceId);
    }
  });
  it('gives each supply and converter the output pin and voltage the rail walk reads, and the steppers a current per phase', () => {
    const supply = itemById(SUPPLY)!, converter = itemById(CONVERTER)!;
    expect(supply.connectors!.flatMap(connector => connector.pins)).toContain('+V');
    expect(converter.connectors!.flatMap(connector => connector.pins)).toContain('VOUT');
    expect(supply.ratings.find(rating => rating.label === 'Output voltage')!.limit).toBe(24);
    expect(converter.ratings.find(rating => rating.label === 'Output voltage')!.limit).toBe(6);
    for (const id of [NEMA17, NEMA23]) expect(itemById(id)!.ratings.find(rating => rating.label === 'Rated current per phase')).toBeDefined();
    const fuse = itemById(FUSE)!, stop = itemById(STOP)!, relay = itemById(RELAY)!;
    expect(fuse.connectors!.flatMap(connector => connector.pins)).toEqual(expect.arrayContaining(['Blade 1', 'Blade 2']));
    expect(stop.connectors!.flatMap(connector => connector.pins)).toEqual(expect.arrayContaining(['NC-1', 'NC-2']));
    expect(relay.connectors!.flatMap(connector => connector.pins)).toEqual(expect.arrayContaining(['C', 'NO', 'NC']));
  });
});
