// The electronics reference set (LIB2): a controller board, stepper drivers, a power supply, a DC-DC converter,
// an emergency stop, a relay, limit switches and a fuse, each with sourced facts, a picture, an envelope, pins
// and a stated basis for them. See docs/standard-parts.md.
import { describe, expect, it } from 'vitest';
import { newAssembly } from '../precision/documents';
import { connectorsOf, connectPins, signalOf } from '../precision/wiring';
import {
  electronicsCategories, isElectronics, itemById, items, ratingOf, sourceById, type ElectronicsCategory, type LibraryItem,
} from './catalog';
import { searchItems } from './find';
import { insertItem, libraryPartDocument } from './part';
import { describeOutline, outlineOf } from './outline';
import { readRecord, recordBytes, standardRecord } from './records';

const electronics = items.filter(entry => isElectronics(entry.category));
const ids = (query: string, category?: ElectronicsCategory) => searchItems(query, category).map(entry => entry.itemId);
const one = (itemId: string): LibraryItem => itemById(itemId)!;

describe('the electronics reference set', () => {
  it('has at least one part in each category: the eight an arm needs, and motion sensors for a wrist control', () => {
    for (const category of electronicsCategories) {
      expect(electronics.filter(entry => entry.category === category).length, category).toBeGreaterThan(0);
    }
    expect(electronicsCategories).toHaveLength(9);
  });

  it('cites a source with a link and the day it was read for every item, rating and pinout', () => {
    for (const entry of electronics) {
      expect(entry.sourceIds.length, entry.itemId).toBeGreaterThan(0);
      for (const id of entry.sourceIds) {
        const source = sourceById(id);
        expect(source.url, id).toMatch(/^https:\/\/\S+$/);
        expect(source.retrievedOn, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
      for (const rating of entry.ratings) {
        expect(entry.sourceIds, `${entry.itemId} ${rating.label}`).toContain(rating.sourceId);
        expect(rating.basis.length, `${entry.itemId} ${rating.label}`).toBeGreaterThan(10);
      }
      for (const connector of entry.connectors ?? []) expect(entry.sourceIds, `${entry.itemId} ${connector.id}`).toContain(connector.sourceId);
      if (entry.price) expect(entry.price.url, entry.itemId).toMatch(/^https:\/\//);
    }
  });

  it('draws a picture and an envelope for every item, with the sizes in its facts', () => {
    for (const entry of electronics) {
      const outline = outlineOf(entry);
      expect(outline.slabs.length, entry.itemId).toBeGreaterThan(0);
      expect(describeOutline(entry, mm => `${mm} mm`), entry.itemId).toContain(entry.name);
      expect(entry.facts.find(([label]) => label === 'Envelope'), entry.itemId).toBeTruthy();
      expect(['box', 'stack']).toContain(entry.geometry.kind);
    }
    // The emergency stop is a panel part: a Ø40 head in front of the plane and the contact block behind it.
    const stop = outlineOf(one('estop-maple-pbs113'));
    expect(stop.primary).toBe('side');
    expect(stop.slabs.map(slab => [slab.shape, slab.sizeMm, slab.z0, slab.z1])).toEqual([['square', 34, -47, 0], ['circle', 40, 0, 28.5]]);
  });

  it('says where an envelope height was chosen here and not published', () => {
    for (const id of ['controller-arduino-uno-r3', 'driver-pololu-a4988', 'driver-pololu-drv8825']) {
      const basis = one(id).facts.find(([label]) => label === 'Envelope basis');
      expect(basis?.[1], id).toMatch(/chosen here/);
      expect(basis?.[1], id).toMatch(/not a published figure/);
    }
  });

  it('gives a mass only where it is published, with its source, and says nothing else', () => {
    expect(one('supply-meanwell-lrs-150-24').mass).toEqual({ g: 420, sourceId: 'meanwell-lrs150' });
    expect(one('driver-pololu-a4988').mass).toEqual({ g: 1.3, sourceId: 'pololu-1182-specs' });
    for (const id of ['estop-maple-pbs113', 'limit-switch-pololu-1403', 'fuse-eaton-atc-10']) {
      expect(one(id).mass, id).toBeNull();
      expect(one(id).facts.some(([label]) => label === 'Mass'), id).toBe(false);
    }
  });

  it('gives each connector distinct pins, a stated pinout basis and a way out of the body', () => {
    for (const entry of electronics) {
      expect(entry.connectors?.length, entry.itemId).toBeGreaterThan(0);
      for (const connector of entry.connectors!) {
        expect(new Set(connector.pins).size, `${entry.itemId} ${connector.id}`).toBe(connector.pins.length);
        expect(['published', 'generic']).toContain(connector.pinout);
        expect(connector.basis.length, `${entry.itemId} ${connector.id}`).toBeGreaterThan(40);
        expect(Math.hypot(...connector.directionAxis)).toBeCloseTo(1);
        if (connector.pinNotes) expect(connector.pinNotes).toHaveLength(connector.pins.length);
      }
    }
  });

  it('calls a pinout published only where the maker lists it, and generic where it does not', () => {
    const pinouts = Object.fromEntries(electronics.map(entry => [entry.itemId, [...new Set(entry.connectors!.map(connector => connector.pinout))]]));
    expect(pinouts['driver-pololu-a4988']).toEqual(['published']);
    expect(pinouts['supply-meanwell-lrs-150-24']).toEqual(['published']);
    expect(pinouts['controller-arduino-uno-r3']).toEqual(['published']);
    expect(pinouts['estop-maple-pbs113']).toEqual(['generic']);
    expect(pinouts['relay-omron-g2r-1-e-dc24']).toEqual(['generic']);
    expect(pinouts['limit-switch-pololu-1403']).toEqual(['generic']);
    expect(pinouts['fuse-eaton-atc-10']).toEqual(['generic']);
    expect(one('driver-pololu-a4988').connectors![0].pins).toEqual(['VMOT', 'GND-1', '2B', '2A', '1A', '1B', 'VDD', 'GND-2']);
    expect(one('supply-meanwell-lrs-150-24').connectors![0].pins).toEqual(['AC/L', 'AC/N', 'FG', '-V', '+V']);
  });

  it('says the part has no price when none is recorded, and never makes a stock claim', () => {
    const unpriced = electronics.filter(entry => !entry.price).map(entry => entry.itemId);
    expect(unpriced).toEqual(expect.arrayContaining(['supply-meanwell-lrs-150-24', 'relay-omron-g2r-1-e-dc24', 'fuse-eaton-atc-10', 'limit-switch-omron-ss-5gl-f']));
    expect(one('driver-pololu-a4988').price).toMatchObject({ amountUsd: 8.95, retrievedOn: '2026-12-17', url: 'https://www.pololu.com/product/1182' });
    const recorded = JSON.stringify([electronics, electronics.flatMap(entry => entry.sourceIds.map(sourceById))]);
    expect(recorded).not.toMatch(/in stock|out of stock|back-?order|availability|lead time|ships /i);
  });
});

describe('finding electronics by the words people use', () => {
  it('finds each kind by its everyday name', () => {
    expect(ids('driver')).toEqual(['driver-pololu-a4988', 'driver-pololu-drv8825']);
    expect(ids('power supply')).toEqual(['supply-meanwell-lrs-150-24']);
    expect(ids('emergency stop')).toEqual(['estop-maple-pbs113']);
    expect(ids('limit switch')).toEqual(['limit-switch-omron-ss-5gl-f', 'limit-switch-pololu-1403']);
    expect(ids('fuse')).toEqual(['fuse-eaton-atc-10']);
  });

  it('finds them by other names for them', () => {
    expect(ids('e-stop')).toEqual(['estop-maple-pbs113']);
    expect(ids('end stop')).toEqual(['limit-switch-omron-ss-5gl-f', 'limit-switch-pololu-1403']);
    expect(ids('psu')).toEqual(['supply-meanwell-lrs-150-24']);
    // 'buck' alone is also the start of 'buckle', so it finds the harness buckles with the converter.
    expect(ids('buck').sort()).toEqual(['buckle-cobra-pro-style-50', 'buckle-z-25-one-side', 'converter-pololu-d36v50f6']);
    expect(ids('buck converter')).toEqual(['converter-pololu-d36v50f6']);
    expect(ids('contactor')).toEqual(['relay-omron-g2r-1-e-dc24']);
    expect(ids('arduino')).toEqual(['controller-arduino-uno-r3']);
    expect(ids('a4988')).toEqual(['driver-pololu-a4988']);
    expect(ids('electronics')).toHaveLength(electronics.length);
  });

  it('narrows by part type, and does not turn up in a search for a motor or a screw', () => {
    expect(ids('', 'driver')).toHaveLength(2);
    expect(searchItems('driver', 'motor')).toEqual([]);
    expect(searchItems('motor').every(entry => entry.category === 'motor')).toBe(true);
    expect(searchItems('bolt').every(entry => !isElectronics(entry.category))).toBe(true);
  });
});

describe('electronics in a design', () => {
  it('turns the pins into electrical ports of the part, placed from the envelope', () => {
    const part = libraryPartDocument('driver-pololu-drv8825');
    expect(part.ports.map(port => port.name)).toEqual(['Motor and supply side', 'Control side']);
    expect(part.ports[0].pins).toEqual(['VMOT', 'GND-1', 'B2', 'B1', 'A1', 'A2', 'FLT', 'GND-2']);
    expect(part.ports[0].metadata).toMatchObject({ pinout: 'published' });
    expect(part.source).toMatchObject({ kind: 'library', itemId: 'driver-pololu-drv8825', version: '2' });
  });

  it('wires a supply to a driver and a driver to a controller, pin by pin', () => {
    let assembly = insertItem(insertItem(insertItem(newAssembly('Arm'), 'supply-meanwell-lrs-150-24'), 'driver-pololu-a4988'), 'controller-arduino-uno-r3');
    const named = (name: string) => connectorsOf(assembly).find(item => item.port.name === name)!;
    const supply = named('Terminal strip'), power = named('Motor and supply side'), control = named('Control side'), digital = named('Digital header');
    const end = (connector: typeof supply, pin: string) => ({ instanceId: connector.instanceId, portId: connector.portId, pin });
    assembly = connectPins(assembly, [
      [end(supply, '+V'), end(power, 'VMOT')], [end(supply, '-V'), end(power, 'GND-1')],
      [end(digital, 'D2'), end(control, 'STEP')], [end(digital, 'D3'), end(control, 'DIR')],
    ]);
    expect(assembly.nets.map(net => [net.signal, net.pins.map(pin => pin.pin)])).toEqual([
      ['power', ['+V', 'VMOT']], ['ground', ['-V', 'GND-1']], ['signal', ['D2', 'STEP']], ['signal', ['D3', 'DIR']],
    ]);
  });

  it('reads the pins of electronics as supply, ground, signal or mains', () => {
    expect(['+V', 'VMOT', 'VOUT', 'AC/L', 'AC/N', '5V', '3V3', 'VIN'].map(signalOf)).toEqual(Array(8).fill('power'));
    expect(['-V', 'FG', 'GND-1', 'GND-2'].map(signalOf)).toEqual(Array(4).fill('ground'));
    expect(['STEP', 'DIR', 'EN', 'C', 'NO', 'NC', 'NC-1', 'D2'].map(signalOf)).toEqual(Array(8).fill('signal'));
  });

  it('keeps the pins and basis through a stored or shared copy', () => {
    const record = standardRecord('estop-maple-pbs113')!;
    expect(readRecord(recordBytes(record))).toEqual(record);
    expect(record.item.category).toBe('estop');
    expect(record.sources.map(source => source.issuingBody)).toEqual(['Maple Systems', 'Maple Systems']);
    expect(record.license.attribution).toBe('Maple Systems');
  });

  it('fills the controller and power supply nodes of a design plan', async () => {
    const { partsFitting } = await import('./breakdown');
    expect(partsFitting('controller-board').map(entry => entry.itemId)).toEqual(['controller-arduino-uno-r3']);
    expect(partsFitting('power-supply').map(entry => entry.itemId)).toEqual(['supply-meanwell-lrs-150-24']);
  });
});

describe('what the figures say about the arm they are for', () => {
  const range = (id: string, label: string) => one(id).ratings.find(rating => rating.label === label)!;

  it('reads a 24 V supply inside the stepper drivers’ motor range and the converter’s input, and 6 V inside the servo’s', () => {
    const supply = ratingOf(one('supply-meanwell-lrs-150-24'), 'voltageV')!.limit;
    expect(supply).toBe(24);
    for (const id of ['driver-pololu-a4988', 'driver-pololu-drv8825']) {
      const motor = range(id, 'Motor supply voltage');
      expect(supply).toBeGreaterThanOrEqual(motor.min!);
      expect(supply).toBeLessThanOrEqual(motor.limit);
    }
    const converter = range('converter-pololu-d36v50f6', 'Input voltage');
    expect(supply).toBeGreaterThanOrEqual(converter.min!);
    expect(supply).toBeLessThanOrEqual(converter.limit);
    const servo = ratingOf(one('servo-mg996r'), 'voltageV')!;
    expect(ratingOf(one('converter-pololu-d36v50f6'), 'voltageV')!.limit).toBeGreaterThanOrEqual(servo.min!);
    expect(ratingOf(one('converter-pololu-d36v50f6'), 'voltageV')!.limit).toBeLessThanOrEqual(servo.limit);
  });

  it('records a driver’s current with and without cooling, so a 2 A motor is not read as inside the uncooled figure', () => {
    for (const id of ['driver-pololu-a4988', 'driver-pololu-drv8825']) {
      const [plain, cooled] = one(id).ratings.filter(rating => rating.quantity === 'currentA');
      expect(plain.label).toMatch(/no heat sink/);
      expect(cooled.label).toMatch(/extra cooling/);
      expect(plain.limit).toBeLessThan(2);
      expect(cooled.limit).toBeGreaterThanOrEqual(2);
    }
  });

  it('does not give the unrated pieces a rating they do not publish', () => {
    expect(ratingOf(one('estop-maple-pbs113'), 'voltageV')!.label).toBe('Isolation voltage Ui');
    expect(one('estop-maple-pbs113').facts).toContainEqual(['Switching ratings', expect.stringMatching(/None is given at 24 V DC/)]);
    expect(ratingOf(one('limit-switch-pololu-1403'), 'voltageV')).toBeUndefined();
    expect(ratingOf(one('limit-switch-pololu-1403'), 'currentA')!.basis).toMatch(/no voltage/);
  });
});
