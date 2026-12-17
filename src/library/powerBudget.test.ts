// The power budget and the fuse against the wire (ANA2): each rail's loads against its source's rating, and the fuse against the thinnest wire
// behind it. See docs/checks.md.
import { describe, expect, it } from 'vitest';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { runChecks } from '../checks/run';
import type { CheckEntry, CheckInput } from '../checks/types';
import { insertPart, resolvePart, type AssemblyDocument, type NetPin } from '../precision/documents';
import { connectPins, updateNet } from '../precision/wiring';
import { wireRating } from '../precision/wireRatings';
import { chosen, node, placedArm } from '../test/armFixtures';
import { plate } from '../test/wiringFixtures';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { wireTheArm } from './armWiring';
import { choosePart } from './breakdown';
import { libraryPartDocument } from './part';
import { itemById, sourceById, type LibraryItem, type Rating } from './catalog';
import { lowestEfficiency, railHeads, STEPPER_ALLOWANCE, windingVoltage } from './powerBudget';
import { standardRecord } from './records';
import { libraryView, sharedView, type LibraryView } from './view';

const SUPPLY = 'supply-meanwell-lrs-150-24', CONVERTER = 'converter-pololu-d36v50f6', MG996R = 'servo-mg996r', NEMA17 = 'motor-nema17-17hs19-2004s1';

const checks = (document: AssemblyDocument, library: LibraryView = sharedView, units = METRIC): CheckEntry[] => runChecks({
  document, units, library, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
} satisfies CheckInput).checks;
const rail = (document: AssemblyDocument, name: RegExp, library?: LibraryView, units = METRIC) => checks(document, library, units).find(check => check.id.startsWith('power:') && name.test(check.title))!;
const fuse = (document: AssemblyDocument, library?: LibraryView) => checks(document, library).find(check => check.id.startsWith('fuse:'))!;
/** The arm as the film builds it, with some nodes filled differently or left empty, wired as the plan wires it, then edited. */
const armed = (leave: string[] = [], swaps: Record<string, string> = {}, after: (assembly: AssemblyDocument) => AssemblyDocument = assembly => assembly): AssemblyDocument =>
  after(wireTheArm(Object.entries(swaps).reduce((assembly, [name, itemId]) => swap(assembly, name, itemId), placedArm(leave))));

/** The library as it is, with one item's ratings changed: a design pins its parts' versions, and a pinned copy is read first. */
function changed(itemId: string, edit: (rating: Rating) => Rating): LibraryView {
  const record = standardRecord(itemId)!;
  return libraryView({ pins: [{ ...record, item: { ...record.item, ratings: record.item.ratings.map(edit) } }] });
}
const rated = (label: RegExp, limit: number) => (rating: Rating): Rating => label.test(rating.label) ? { ...rating, limit } : rating;
const swap = (assembly: AssemblyDocument, nodeName: string, itemId: string) => choosePart(assembly, node(assembly, nodeName).id, itemId);

describe('the power budget of a rail', () => {
  it('has a row for each rail with its loads, currents, source and margin, and passes the arm as planned', () => {
    const document = armed();
    expect(railHeads(document, sharedView).map(head => head.instance.name)).toEqual(['Power supply', 'Servo converter']);
    const motor = rail(document, /Power supply/);
    expect(motor).toMatchObject({ state: 'pass', title: 'Power supply: 24 V power budget', needs: [] });
    expect(motor.figures!.rows.map(row => row.name)).toEqual(['Yaw motor driver', 'Elbow motor driver', 'Servo converter', 'Motor power relay', 'All together', 'Power, all together']);
    const servo = rail(document, /Servo converter/);
    expect(servo).toMatchObject({ state: 'pass', title: 'Servo converter: 6 V power budget' });
    expect(servo.figures!.rows).toMatchObject([
      { name: 'Gripper actuator', takes: '2.5 A', limit: '5.5 A', note: expect.stringMatching(/stall current; 0\.9 A running/) },
      { name: 'All together', takes: '2.5 A', limit: '4.4 A', note: expect.stringMatching(/80 % of the 5\.5 A rating, so 20 % is kept free/) },
    ]);
    expect(servo.why).toMatch(/2\.5 A at worst, of 5\.5 A rated, which keeps 55 % free/);
    expect(motor.why).toMatch(/free \(this check asks for 20 %\)/);
  });

  it('says its method: a stepper driver is not counted at the sum of its phase currents, and the working reproduces the hand arithmetic', () => {
    const document = armed();
    const motor = rail(document, /Power supply/);
    // Two windings at 3.2 V and 2.0 A make 12.8 W; with the allowance of 2 over 24 V that is 1.0667 A, against the 4 A of the phase currents added.
    // The datasheet (maritex-17hs19-datasheet) gives 2.00 A and 1.60 ohm a phase: 2.00 A x 1.60 ohm = 3.2 V.
    expect(windingVoltage(itemById(NEMA17)!)!.limit).toBeCloseTo(3.2);
    expect(STEPPER_ALLOWANCE).toBe(2);
    const hand = 2 * (2 * 3.2 * 2.0) / 24;
    const steps = motor.working!.steps.join('\n');
    expect(steps).toMatch(/Method\. Each load is counted at what it can draw from this rail, not at the current of its own parts/);
    expect(steps).toMatch(/takes far less from its supply than the sum of its phase currents/);
    expect(steps).toContain('Two windings at 3.2 V and 2 A make 12.8 W');
    expect(steps).toContain('which is 1.07 A');
    expect(steps).toContain('Adding the two phase currents instead would count 4 A');
    expect(motor.figures!.rows[0]).toMatchObject({ name: 'Yaw motor driver', takes: '1.07 A' });
    expect(motor.figures!.rows[0].note).toMatch(/estimated; adding the phase currents would count 4 A/);
    // The converter's input is its output power over its lowest efficiency: 6 V x 2.5 A / 0.8 / 24 V.
    expect(lowestEfficiency(itemById(CONVERTER)!)).toBeCloseTo(0.8);
    expect(motor.figures!.rows[2].takes).toBe('0.781 A');
    // The rail's total: the two drivers, the converter at stall and the relay coil.
    const total = 2 * hand + 6 * 2.5 / 0.8 / 24 + 0.0218;
    expect(motor.figures!.rows.find(row => row.name === 'All together')!.takes).toBe(`${Number(total.toPrecision(3))} A`);
    expect(steps).toMatch(/is an estimate, not a simulation|It is an estimate, not a simulation/);
    expect(motor.source).toMatch(/estimate, not an electrical simulation/);
  });

  it('gives every figure its source, with the link and the day it was read', () => {
    const steps = rail(armed(), /Power supply/).working!.steps.join('\n');
    for (const id of ['stepperonline-17hs19', 'maritex-17hs19-datasheet', 'meanwell-lrs150', 'pololu-4092', 'omron-g2r']) expect(steps, id).toContain(sourceById(id).url);
    expect(steps).toMatch(/read 2026-12-1\d/);
    const servo = rail(armed(), /Servo converter/).working!.steps.join('\n');
    expect(servo).toContain(sourceById('towerpro-mg996r').url);
    expect(servo).toMatch(/counted at stall, as if the servo were held/);
  });

  it('fails when a servo\u2019s stall current is above the converter\u2019s rating, naming both figures and a way out', () => {
    const view = changed(CONVERTER, rated(/maximum continuous output current/i, 2));
    const entry = rail(armed(), /Servo converter/, view);
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/rated 2 A at 6 V, and the loads on it can draw 2\.5 A at worst \(Gripper actuator 2\.5 A\): 0\.5 A more than it gives/);
    expect(entry.fix).toMatch(/Choose a converter rated for at least 3\.13 A/);
    expect(entry.figures!.rows.at(-1)!.share).toBeGreaterThan(1);
    // The 24 V rail sees the larger draw as well, and still passes with room.
    expect(rail(armed(), /Power supply/, view).state).toBe('pass');
  });

  it('fails a rail that is inside its rating but short of the margin', () => {
    const entry = rail(armed(), /Servo converter/, changed(CONVERTER, rated(/maximum continuous output current/i, 2.9)));
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/inside the rating but leaving only 0\.4 A \(14 %\) free, and this check asks for 20 %/);
  });

  it('fails the 24 V supply when the loads on it are over what it gives', () => {
    const entry = rail(armed(), /Power supply/, changed(SUPPLY, rated(/rated output current/i, 2.5)));
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/rated 2\.5 A at 24 V, and the loads on it can draw 2\.94 A at worst/);
    expect(entry.fix).toMatch(/Choose a supply rated for at least 3\.67 A/);
  });

  it('is Not checked, never Pass, when a load\u2019s figure is missing', () => {
    // The SG92R has no current in the library, so what the 6 V rail carries is not known.
    const servo = rail(armed([], { 'Gripper actuator': 'servo-sg92r' }), /Servo converter/);
    expect(servo.state).toBe('not-checked');
    expect(servo.why).toMatch(/The library gives no current for Gripper actuator/);
    expect(servo.why).toMatch(/A rail is not passed while a figure is missing/);
    // The 24 V rail carries the converter, whose own load is then not known.
    const motor = rail(armed([], { 'Gripper actuator': 'servo-sg92r' }), /Power supply/);
    expect(motor.state).toBe('not-checked');
    expect(motor.why).toMatch(/What Servo converter feeds is not fully known/);
    // A stepper with no winding voltage cannot be worked out from its phase current alone.
    const nema23 = rail(armed([], { 'Elbow motor': 'motor-nema23-23hs22-2804s' }), /Power supply/);
    expect(nema23.state).toBe('not-checked');
    expect(nema23.why).toMatch(/The library gives no winding voltage for Elbow motor/);
    // A source with no rated current in the library is Not checked too.
    const none = rail(armed(), /Power supply/, changed(SUPPLY, rating => rating.label === 'Rated output current' ? { ...rating, quantity: 'temperatureC' } : rating));
    expect(none.state).toBe('not-checked');
    expect(none.why).toMatch(/gives no rated output current/);
  });

  it('is Not checked, never Pass, when a part that is not in the library takes power from the rail', () => {
    // A fan of the user's own, with a connector, wired to the motor supply after the relay or to the converter's output.
    const fanOn = (net: string, pin: string) => (assembly: AssemblyDocument) => {
      const withFan = insertPart(assembly, plate('Fan', [40, 40, 10], [{ id: 'power', pins: ['V+', 'GND'], face: 'end' }]));
      const fan = withFan.instances.find(instance => instance.name === 'Fan')!;
      const at = withFan.nets.find(entry => entry.name === net)!.pins.find(entry => entry.pin === pin)!;
      return connectPins(withFan, [[at, { instanceId: fan.id, portId: 'power', pin: 'V+' }]]);
    };
    const switched = armed([], {}, fanOn('24 V switched', 'VIN'));
    const motor = rail(switched, /Power supply/);
    expect(motor.state).toBe('not-checked');
    expect(motor.why).toMatch(/Fan is not a library part, so what it draws from the rail is not known/);
    const protecting = fuse(switched);
    expect(protecting.state).toBe('not-checked');
    expect(protecting.why).toMatch(/Fan is not a library part, so the wires beyond it and what it draws are not known/);
    expect(protecting.figures!.rows.map(row => row.name)).not.toContain('What it carries');
    // The converter's only load is the fan: neither the converter's rail nor the supply that feeds it counts it at 0 A.
    const converted = armed(['Gripper actuator'], {}, assembly => {
      const pads = assembly.nets.find(entry => entry.name === 'Ground (0 V)')!.pins.find(entry => entry.pin === 'GND' && /converter/.test(entry.portId))!;
      const withFan = insertPart(assembly, plate('Fan', [40, 40, 10], [{ id: 'power', pins: ['V+', 'GND'], face: 'end' }]));
      const fan = withFan.instances.find(instance => instance.name === 'Fan')!;
      return connectPins(withFan, [[{ ...pads, pin: 'VOUT' }, { instanceId: fan.id, portId: 'power', pin: 'V+' }]]);
    });
    const servo = rail(converted, /Servo converter/);
    expect(servo.state).toBe('not-checked');
    expect(servo.why).toMatch(/Fan is not a library part/);
    expect(servo.why).not.toMatch(/Nothing that takes power/);
    const supply = rail(converted, /Power supply/);
    expect(supply.state).toBe('not-checked');
    expect(supply.why).toMatch(/What Servo converter feeds is not fully known: Fan is not a library part/);
  });

  it('is Not checked while nothing that takes power is wired to the source, and has no row for a source that is not wired', () => {
    const lone = checks(armed(['Yaw motor driver', 'Elbow motor driver', 'Servo converter', 'Motor power relay', 'Emergency stop', 'Gripper actuator']), sharedView).filter(check => check.id.startsWith('power:'));
    expect(lone).toMatchObject([{ state: 'not-checked', why: expect.stringMatching(/Nothing that takes power is wired to Power supply's \+V output/) }]);
    expect(railHeads(placedArm(), sharedView)).toEqual([]);
    expect(checks(placedArm(), sharedView).filter(check => /^(power|fuse):/.test(check.id))).toEqual([]);
  });

  it('is Out of date by being worked out again: a changed load changes the row', () => {
    const before = rail(armed(), /Servo converter/).figures!.rows[0].takes;
    const after = rail(armed([], { 'Gripper actuator': 'servo-sg5010' }), /Servo converter/);
    expect(before).toBe('2.5 A');
    expect(after.state).toBe('not-checked');
  });

  it('shows the same figures in US customary units', () => {
    const entry = rail(armed(), /Power supply/, sharedView, US_CUSTOMARY);
    expect(entry.figures!.rows.find(row => row.name === 'Power, all together')!.takes).toMatch(/W$/);
  });

  it('reads a converter\u2019s lowest efficiency from the maker\u2019s facts, and nothing from a part that gives none', () => {
    expect(lowestEfficiency(itemById(SUPPLY)!)).toBeCloseTo(0.89);
    const none: LibraryItem = { ...itemById(MG996R)! };
    expect(lowestEfficiency(none)).toBeNull();
  });
});

describe('the fuse against the wire', () => {
  it('compares the fuse with the thinnest wire behind it from the ampacity table and passes the arm as planned', () => {
    const entry = fuse(armed());
    expect(entry).toMatchObject({ state: 'pass', title: 'Motor rail fuse: fuse against the wire it protects', needs: [] });
    expect(entry.why).toMatch(/rated 10 A and the thinnest wire behind it, Stop to relay coil at 20 AWG, may carry 13 A/);
    expect(wireRating(20, 105)).toBe(13);
    expect(entry.figures!.rows.map(row => row.name)).toEqual(['24 V fused (18 AWG)', '24 V switched (18 AWG)', 'Stop to relay coil (20 AWG)', 'Ground (0 V) (18 AWG)', 'What it carries']);
    expect(entry.figures!.rows[2]).toMatchObject({ takes: '10 A fuse', limit: '13 A allowed' });
    expect(entry.figures!.rows[3].note).toMatch(/the return of the rail/);
    expect(entry.figures!.rows.at(-1)).toMatchObject({ takes: '2.94 A', limit: '10 A fuse' });
    const steps = entry.working!.steps.join('\n');
    expect(steps).toContain('awcwire.com');
    expect(steps).toMatch(/read 2026-12-17/);
    expect(steps).toMatch(/protected by the supply's own limit, not by this fuse/);
    expect(steps).toMatch(/time-current curve is not recorded/);
    expect(entry.source).toMatch(/estimate, not an electrical simulation/);
  });

  it('fails when a wire behind the fuse may carry less than the fuse is rated for, and says what to use instead', () => {
    const document = armed([], {}, assembly => updateNet(assembly, assembly.nets.find(net => net.name === 'Stop to relay coil')!.id, { gaugeAwg: 22 }));
    const entry = fuse(document);
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/Stop to relay coil is 22 AWG, and the table allows it 9 A, while Motor rail fuse is rated 10 A: the wire can carry more than it is rated for before the fuse opens/);
    expect(entry.fix).toBe('Use a fuse rated at most 9 A, or a thicker wire (20 AWG or thicker for Stop to relay coil).');
    expect(entry.figures!.rows.find(row => row.name.startsWith('Stop to relay coil'))!.share).toBeCloseTo(10 / 9);
  });

  it('counts the wires bundled in one cable against the ampacity, as the table says', () => {
    // The table allows 20 AWG at 105 °C 13 A, times 0.8 with four to six current-carrying wires in one cable: 10.4 A, under an 11 A fuse.
    const eleven = changed('fuse-eaton-atc-10', rated(/^rated current$/i, 11));
    const thinGround = (assembly: AssemblyDocument) => updateNet(assembly, assembly.nets.find(net => net.name === 'Ground (0 V)')!.id, { gaugeAwg: 20 });
    const ground = (entry: CheckEntry) => entry.figures!.rows.find(row => row.name.startsWith('Ground (0 V)'))!;
    const alone = fuse(armed([], {}, thinGround), eleven);
    expect(alone.state).toBe('pass');
    expect(ground(alone)).toMatchObject({ limit: '13 A allowed', note: expect.not.stringMatching(/wires in the cable/) });
    // Three more wires from the converter's pads to the controller run in the ground's cable between the two.
    const bundled = armed([], {}, assembly => {
      const pins = assembly.nets.find(net => net.name === 'Ground (0 V)')!.pins;
      const converter = pins.find(pin => pin.pin === 'GND' && /converter/.test(pin.portId))!;
      const controller = pins.find(pin => pin.pin === 'GND' && /digital/.test(pin.portId))!;
      return thinGround(connectPins(assembly, ['EN', 'PG', 'VRP'].map((pad, index): [NetPin, NetPin] =>
        [{ ...converter, pin: pad }, { ...controller, pin: ['D10 (SS)', 'D11 (MOSI)', 'D12 (MISO)'][index]! }])));
    });
    const entry = fuse(bundled, eleven);
    expect(ground(entry)).toMatchObject({ limit: '10.4 A allowed', note: expect.stringMatching(/13 A in the table, times 0\.8 for 4 wires in the cable/) });
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/Ground \(0 V\) is 20 AWG, and the table allows it 10\.4 A with 4 wires in its cable, while Motor rail fuse is rated 11 A/);
  });

  it('fails a fuse the load behind it would open in normal use', () => {
    const entry = fuse(armed(), changed('fuse-eaton-atc-10', rated(/^rated current$/i, 2.5)));
    expect(entry.state).toBe('fail');
    expect(entry.why).toMatch(/can draw 2\.94 A at worst, more than its 2\.5 A: it would open in normal use/);
    expect(entry.fix).toMatch(/Use a fuse rated above 2\.94 A/);
  });

  it('is Not checked, never Pass, when a part of the user\u2019s own passes the rail on to a wire thinner than the fuse protects', () => {
    // A terminal block of the user's own takes the motor supply in on one terminal and sends it out on a 22 AWG wire (9 A in the table) to a fan.
    const document = armed([], {}, assembly => {
      let next = insertPart(assembly, plate('Terminal block', [40, 20, 10], [{ id: 'in', pins: ['T1'], face: 'end' }, { id: 'out', pins: ['T2'], face: 'start' }]));
      next = insertPart(next, plate('Fan', [40, 40, 10], [{ id: 'power', pins: ['V+', 'GND'], face: 'end' }]));
      const block = next.instances.find(instance => instance.name === 'Terminal block')!;
      const fan = next.instances.find(instance => instance.name === 'Fan')!;
      const vin = next.nets.find(entry => entry.name === '24 V switched')!.pins.find(entry => entry.pin === 'VIN')!;
      next = connectPins(next, [[vin, { instanceId: block.id, portId: 'in', pin: 'T1' }], [{ instanceId: block.id, portId: 'out', pin: 'T2' }, { instanceId: fan.id, portId: 'power', pin: 'V+' }]]);
      const thin = next.nets.find(entry => entry.pins.some(pin => pin.instanceId === fan.id))!;
      return updateNet(next, thin.id, { gaugeAwg: 22 });
    });
    const entry = fuse(document);
    expect(entry.state).toBe('not-checked');
    expect(entry.why).toMatch(/Terminal block is not a library part, so the wires beyond it and what it draws are not known/);
    expect(entry.fix).toBe('Choose a library part for Terminal block. Or check the wires beyond by hand.');
    expect(entry.why).not.toMatch(/may carry 13 A/);
  });

  it('is Not checked, never Pass, when a library part it cannot follow the rail through sends the motor supply on to a thinner wire', () => {
    // A 5 A limit switch cuts the motor supply on over-travel: the supply in on its common, out on a 22 AWG wire (9 A in the table) from its NO terminal.
    const document = armed([], {}, assembly => {
      let next = insertPart(assembly, libraryPartDocument('limit-switch-omron-ss-5gl-f'));
      next = insertPart(next, plate('Fan', [40, 40, 10], [{ id: 'power', pins: ['V+', 'GND'], face: 'end' }]));
      const cut = next.instances.at(-2)!;
      const fan = next.instances.find(instance => instance.name === 'Fan')!;
      const contacts = resolvePart(next, cut.reference).ports.find(port => port.pins.includes('NO'))!.id;
      const vin = next.nets.find(entry => entry.name === '24 V switched')!.pins.find(entry => entry.pin === 'VIN')!;
      next = connectPins(next, [[vin, { instanceId: cut.id, portId: contacts, pin: 'C' }], [{ instanceId: cut.id, portId: contacts, pin: 'NO' }, { instanceId: fan.id, portId: 'power', pin: 'V+' }]]);
      return updateNet(next, next.nets.find(entry => entry.pins.some(pin => pin.instanceId === fan.id))!.id, { gaugeAwg: 22 });
    });
    const entry = fuse(document);
    expect(entry.state).toBe('not-checked');
    expect(entry.why).toMatch(/The library gives no current for .*limit switch.*, and the rail is not followed through it, so the wires beyond it are not known/i);
    expect(entry.why).not.toMatch(/may carry 17 A/);
    expect(entry.fix).toMatch(/^Wire .*limit switch.* off the fused rail\. Or check the wires beyond by hand\.$/i);
  });

  it('is Not checked when the fuse is not between a supply and its loads, or the library gives it no rating', () => {
    const unwired = checks(wireTheArm(placedArm(['Power supply'])), sharedView).find(check => check.id.startsWith('fuse:'))!;
    expect(unwired.state).toBe('not-checked');
    expect(unwired.why).toMatch(/not wired between a supply and what it feeds: neither blade leads to a supply or converter/);
    const noRating = fuse(armed(), changed('fuse-eaton-atc-10', rating => rating.label === 'Rated current' ? { ...rating, quantity: 'powerW' } : rating));
    expect(noRating.state).toBe('not-checked');
    expect(noRating.why).toMatch(/gives no rated current for Motor rail fuse/);
    // A gauge the table does not list.
    const thin = fuse(armed([], {}, assembly => updateNet(assembly, assembly.nets.find(net => net.name === '24 V switched')!.id, { gaugeAwg: 30 })));
    expect(thin.state).toBe('not-checked');
    expect(thin.why).toMatch(/30 AWG at 105 °C, which the ampacity table has no rating for/);
  });
});

describe('what the arm names', () => {
  it('has each part the budget needs placed from the film\u2019s choices', () => {
    expect(Object.values(chosen)).toContain(SUPPLY);
  });
});
