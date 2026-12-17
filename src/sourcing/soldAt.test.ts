// Where to buy electronics, wire and connectors: the kinds of store that may sell them, the stores of those
// kinds you keep, and the harness lines that join the standard parts. Every shop is made-up test data.
import { describe, expect, it } from 'vitest';
import electronicsPack from '../../tests/fixtures/shops/synthetic-electronics-suppliers.json';
import hardwarePack from '../../tests/fixtures/shops/synthetic-hardware-store.json';
import { billOfMaterials } from '../library/bom';
import { electronicsCategories } from '../library/catalog';
import { insertItem } from '../library/part';
import { newAssembly } from '../precision/documents';
import { harnessBill } from '../precision/harness';
import { connectPins } from '../precision/wiring';
import { readShops } from '../shops/schema';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { buyGroups, mayBeSoldAt, storesFor } from './soldAt';

const shops = readShops([...electronicsPack.shops, ...hardwarePack.shops]);
const wired = () => {
  const motor = plate('Motor', [40, 40, 30], [{ id: 'drive', name: 'Drive', pins: ['V+', 'GND', 'PWM'], connector: 'JST XH', face: 'end' }]);
  const board = plate('Controller', [60, 40, 10], [{ id: 'out', name: 'Motor output', pins: ['V+', 'GND', 'PWM'], face: 'end' }]);
  const pin = (instanceId: string, portId: string, name: string) => ({ instanceId, portId, pin: name });
  return connectPins(assemblyOf([motor, [0, 0, 0]], [board, [200, 0, 0]]), ['V+', 'GND', 'PWM'].map(name => [pin('Motor', 'drive', name), pin('Controller', 'out', name)]));
};

describe('the stores that may sell each kind of part', () => {
  it('names an electronics or electrical store type for every electronics category, and none of them a store type the lookup cannot search', () => {
    for (const category of electronicsCategories) {
      const { types } = mayBeSoldAt[category];
      expect(types.some(type => type === 'electronics' || type === 'electrical'), category).toBe(true);
      expect(mayBeSoldAt[category].note, category).not.toMatch(/no store type|does not search/);
    }
  });

  it('puts the controller, the drivers and the supply with electronics suppliers, and the fuse with electrical ones first', () => {
    const arm = ['controller-arduino-uno-r3', 'driver-pololu-a4988', 'driver-pololu-drv8825', 'supply-meanwell-lrs-150-24', 'fuse-eaton-atc-10']
      .reduce((assembly, itemId) => insertItem(assembly, itemId, 1), newAssembly('Arm'));
    const groups = buyGroups(billOfMaterials(arm).lines);
    expect(groups.map(group => group.label)).toEqual(['Controller boards', 'Stepper drivers', 'Power supplies', 'Fuses']);
    expect(groups.map(group => group.pieces)).toEqual([1, 2, 1, 1]);
    expect(groups.find(group => group.category === 'controller')!.types).toEqual(['electronics']);
    expect(groups.find(group => group.category === 'fuse')!.types[0]).toBe('electrical');
    const names = (category: string) => storesFor(groups.find(group => group.category === category)!, shops, null).map(option => option.shop.name);
    expect(names('driver')).toEqual(['Synthetic Board and Driver Supply (test data)']);
    expect(names('supply')).toEqual(['Synthetic Board and Driver Supply (test data)', 'Synthetic Switch and Fuse Counter (test data)']);
    expect(names('fuse')).toEqual(['Synthetic Board and Driver Supply (test data)', 'Synthetic Switch and Fuse Counter (test data)', 'Synthetic Hardware Counter (test data)']);
  });

  it('notes which listed stores mention the part among what they supply', () => {
    const driver = { category: 'driver' as const, types: mayBeSoldAt.driver.types };
    expect(storesFor(driver, shops, null)[0]!.mentions).toBe(true);
    expect(storesFor({ category: 'supply', types: ['hardware'] }, shops, null)[0]!.mentions).toBe(false);
  });
});

describe('wire and connectors from the wiring', () => {
  it('are counted by gauge, colour and cut length, and by connector type and pins', () => {
    const { lines, unrouted } = harnessBill(wired());
    expect(unrouted).toBe(0);
    expect(lines.filter(line => line.item === 'Connector')).toEqual([{ item: 'Connector', description: 'JST XH, 3 pins', quantity: 1, unit: 'pcs' }, { item: 'Connector', description: 'Unspecified connector, 3 pins', quantity: 1, unit: 'pcs' }]);
    const wire = lines.filter(line => line.item === 'Wire');
    expect(wire.map(line => line.description)).toEqual(['20 AWG red wire', '20 AWG black wire', '24 AWG yellow wire']);
    for (const line of wire) expect(line.quantity).toBeGreaterThanOrEqual(200);
  });

  it('join the standard parts as wire and connector groups, sold by electronics and electrical suppliers and some hardware stores', () => {
    const { lines } = harnessBill(wired());
    const groups = buyGroups([], lines);
    expect(groups.map(group => group.category)).toEqual(['wire', 'connector']);
    const wire = groups[0]!;
    expect(wire.pieces).toBeNull();
    expect(wire.lengthMm).toBeCloseTo(lines.filter(line => line.item === 'Wire').reduce((sum, line) => sum + line.quantity, 0));
    expect(groups[1]!.pieces).toBe(2);
    expect(wire.types).toEqual(['electronics', 'electrical', 'hardware']);
    expect(storesFor(wire, shops, null).map(option => option.type)).toEqual(['electronics', 'electrical', 'hardware']);
    // The hardware counter lists wire among what it supplies, the electrical counter lists cable.
    expect(storesFor(wire, shops, null).every(option => option.mentions)).toBe(true);
  });

  it('are nothing for an assembly with no wiring', () => {
    expect(harnessBill(newAssembly('Bare'))).toEqual({ lines: [], unrouted: 0 });
    expect(buyGroups([], [])).toEqual([]);
  });
});
