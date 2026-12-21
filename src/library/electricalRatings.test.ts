// Electrical ratings (LIB1): voltage as a range, current and power as numbers with their basis
// and source, shown in V, A, W and mA through the units module, and the motors and servos at
// version 3 for them. See docs/standard-parts.md.
import { describe, expect, it } from 'vitest';
import { insertPart, newAssembly, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { METRIC, US_CUSTOMARY } from '../units/units';
import {
  dutyOf, electricalQuantities, isElectrical, items, itemById, quantities, ratingOf, sourceById, type LibraryItem, type Rating,
} from './catalog';
import { insertItem } from './part';
import { partFromRecord, standardRecord, type StandardRecord } from './records';
import { amount, checkSelection, limitText } from './selection';
import { recordDiff } from './upgrade';
import { libraryView, updatesFor } from './view';

const item = (itemId: string): LibraryItem => itemById(itemId)!;
const NEMA17 = 'motor-nema17-17hs19-2004s1', MG996R = 'servo-mg996r';
const powered = items.filter(entry => entry.category === 'motor');
const electrical = (entry: LibraryItem): Rating[] => entry.ratings.filter(rating => isElectrical(rating.quantity));

describe('electrical ratings in the library', () => {
  it('reads the NEMA 17 at 2.0 A per phase and the MG996R at 4.8 to 7.2 V and 2.5 A stall, as numbers', () => {
    expect(ratingOf(item(NEMA17), 'currentA')).toMatchObject({ quantity: 'currentA', limit: 2, label: 'Rated current per phase' });
    expect(ratingOf(item(MG996R), 'voltageV')).toMatchObject({ quantity: 'voltageV', min: 4.8, limit: 7.2 });
    expect(ratingOf(item(MG996R), 'currentA', 'stall')).toMatchObject({ limit: 2.5, stall: true });
    for (const rating of electrical(item(MG996R))) expect(typeof rating.limit).toBe('number');
  });

  it('records current as continuous or stall, and says which a rating is', () => {
    const mg996r = item(MG996R);
    expect(mg996r.ratings.filter(rating => rating.quantity === 'currentA').map(dutyOf)).toEqual(['continuous', 'stall']);
    expect(ratingOf(mg996r, 'currentA', 'continuous')!.limit).toBe(0.9);
    expect(ratingOf(mg996r, 'currentA', 'peak')).toBeUndefined();
    expect(dutyOf({ ...ratingOf(mg996r, 'currentA')!, peak: true })).toBe('peak');
    expect(dutyOf({ ...ratingOf(mg996r, 'currentA')!, stall: true, peak: true })).toBe('stall');
  });

  it('gives every electrical rating a basis and a source that exists, a different label from its neighbours, and a low end under its limit', () => {
    for (const entry of powered) {
      const labels = entry.ratings.map(rating => rating.label);
      expect(new Set(labels).size, `${entry.itemId} labels`).toBe(labels.length);
      for (const rating of electrical(entry)) {
        expect(rating.basis.length, `${entry.itemId} ${rating.label}`).toBeGreaterThan(10);
        expect(() => sourceById(rating.sourceId), `${entry.itemId} ${rating.label}`).not.toThrow();
        expect(entry.sourceIds, `${entry.itemId} lists ${rating.sourceId}`).toContain(rating.sourceId);
        expect(rating.limit).toBeGreaterThan(0);
        if (rating.min !== undefined) expect(rating.quantity).toBe('voltageV');
        if (rating.min !== undefined) expect(rating.min).toBeLessThan(rating.limit);
      }
    }
  });

  it('says a power worked out from a voltage and a current is an estimate, and that it is only at stall', () => {
    const powers = powered.flatMap(entry => entry.ratings.filter(rating => rating.quantity === 'powerW').map(rating => ({ entry, rating })));
    expect(powers.length).toBeGreaterThan(0);
    for (const { entry, rating } of powers) {
      expect(rating.derived, `${entry.itemId} power`).toBe(true);
      expect(rating.stall, `${entry.itemId} power`).toBe(true);
      // The working is volts times amperes, both of them recorded on the same part.
      const volts = ratingOf(entry, 'voltageV')!.limit;
      const stall = ratingOf(entry, 'currentA', 'stall')!.limit;
      expect(rating.limit).toBeCloseTo(volts === 7.2 ? 6 * stall : volts * stall, 6);
    }
  });

  it('puts every motor and servo past version 3 (their electrical ratings), at 4 for the role keys and 5 for the NEMA 17, which also gave a winding voltage', () => {
    // The joint modules came after, at version 1 with their electrical ratings from the start.
    const earlier = powered.filter(entry => entry.kind !== 'actuator');
    expect(earlier.map(entry => [entry.itemId, entry.version])).toEqual(earlier.map(entry => [entry.itemId, entry.itemId === 'motor-nema17-17hs19-2004s1' ? '5' : '4']));
    expect(powered.filter(entry => entry.kind === 'actuator').map(entry => entry.version)).toEqual(['1', '1', '1', '1', '1']);
  });

  it('keeps electrical ratings out of what a design states, so a rating with no demand is not a check', () => {
    expect(checkSelection(item(MG996R), undefined).checks.map(check => check.quantity)).toEqual(['torqueNm', 'speedRpm']);
    expect(checkSelection(item(MG996R), { safetyFactor: 2, torqueNm: 0.2 }).verdict).toBe('within');
    expect(electricalQuantities.filter(quantity => items.some(entry => ratingOf(entry, quantity)))).toEqual(['voltageV', 'currentA', 'powerW']);
  });
});

describe('voltage, current and power in the project’s units', () => {
  const rating = (entry: string, quantity: 'voltageV' | 'currentA' | 'powerW', duty?: 'stall') => ratingOf(item(entry), quantity, duty)!;

  it('formats volts, amperes, watts and milliamperes the same in both systems', () => {
    for (const units of [METRIC, US_CUSTOMARY]) {
      expect(units.text('voltage', 7.2)).toBe('7.2 V');
      expect(units.text('voltage', 0.5)).toBe('500 mV');
      expect(units.text('current', 2)).toBe('2 A');
      expect(units.text('current', 0.05)).toBe('50 mA');
      expect(units.text('power', 15)).toBe('15 W');
      expect(units.text('power', 0.25)).toBe('250 mW');
      expect(units.text('power', 1500)).toBe('1.5 kW');
      expect(units.unit('voltage')).toBe('V');
      expect(units.unit('power')).toBe('W');
      expect(units.label('Supply', 'voltage')).toBe('Supply (V)');
    }
  });

  it('reads what is typed, with or without a unit', () => {
    for (const units of [METRIC, US_CUSTOMARY]) {
      expect(units.parse('voltage', '24')).toMatchObject({ ok: true, value: 24 });
      expect(units.parse('voltage', '4800 mV')).toMatchObject({ ok: true });
      expect(units.parse('voltage', '4800 mV')).toHaveProperty('value', expect.closeTo(4.8, 9));
      expect(units.parse('power', '15 watts')).toMatchObject({ ok: true, value: 15 });
      expect(units.parse('power', '1.5 kW')).toMatchObject({ ok: true, value: 1500 });
      expect(units.parse('current', '2500 mA')).toMatchObject({ ok: true, value: 2.5 });
      expect(units.parse('voltage', '5 lbf')).toMatchObject({ ok: false });
    }
  });

  it('shows the library’s ratings through the same module, as a range where there is one', () => {
    expect(amount('currentA', rating(NEMA17, 'currentA').limit, US_CUSTOMARY)).toBe('2 A');
    expect(limitText(rating(MG996R, 'voltageV'), METRIC)).toBe('4.8 to 7.2 V');
    expect(limitText(rating(MG996R, 'voltageV'), US_CUSTOMARY)).toBe('4.8 to 7.2 V');
    expect(limitText(rating(MG996R, 'currentA', 'stall'), US_CUSTOMARY)).toBe('2.5 A');
    expect(limitText(rating(MG996R, 'powerW'), METRIC)).toBe('15 W');
    expect(limitText(rating('motor-teknic-cpm-sdsk-2321s', 'voltageV'), METRIC)).toBe('24 to 75 V');
    expect(quantities.voltageV).toMatchObject({ unit: 'V', kind: 'voltage' });
    expect(quantities.currentA).toMatchObject({ unit: 'A', kind: 'current' });
    expect(quantities.powerW).toMatchObject({ unit: 'W', kind: 'power' });
  });
});

describe('a project that pinned version 2', () => {
  /** The MG996R as version 2 had it: the same item without the electrical ratings. */
  function versionTwo(): StandardRecord {
    const current = standardRecord(MG996R)!;
    const earlier = structuredClone(current.item);
    earlier.version = '2';
    earlier.ratings = earlier.ratings.filter(rating => !isElectrical(rating.quantity));
    return { ...current, version: '2', item: earlier };
  }
  const assemblyOf = (...parts: PartDocument[]): AssemblyDocument => parts.reduce((assembly, part) => insertPart(assembly, part), newAssembly('Arm'));

  it('is offered the newer version, and the review lists the electrical ratings that are new', () => {
    const old = versionTwo();
    const view = libraryView({ pins: [old] });
    expect(view.record({ libraryId: 'mechaflow-standard', itemId: MG996R, version: '2' })).toBe(old);

    const [update] = updatesFor(assemblyOf(partFromRecord(old)), view);
    expect(update).toMatchObject({ from: { itemId: MG996R, version: '2' }, to: { version: '4' } });

    const rows = recordDiff(old, update.to);
    expect(rows).toEqual(expect.arrayContaining([
      { label: 'Operating voltage', before: 'none', after: '4.8 to 7.2 V' },
      { label: 'Stall current at 6 V', before: 'none', after: '2.5 A' },
    ]));
    // What did not change is not listed.
    expect(rows.map(row => row.label)).not.toContain('Stall torque at 4.8 V');
  });

  it('keeps to version 2 when more are inserted, so nothing moves until it is updated', () => {
    const old = versionTwo();
    const more = insertItem(assemblyOf(partFromRecord(old)), MG996R, 1, partFromRecord(old));
    expect(more.parts.map(part => part.source)).toMatchObject([{ itemId: MG996R, version: '2' }]);
  });
});
