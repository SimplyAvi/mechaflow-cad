// The parts of a light wearable arm: five joint modules, a battery cell and the pack made of it, and two carbon tubes.
// Every figure is the one the study of a 5 kg arm took from the maker's page (data/standard-parts.seed.json names each source).
import { describe, expect, it } from 'vitest';
import { dutyOf, itemById, items, ratingOf, sourceById, type LibraryItem } from './catalog';
import { searchItems } from './find';
import { candidateMass, candidateMassText, candidateSpeedText, candidates, capacityOf, judge, supplyOf, verdictText, type TorqueNeed } from './motorTorque';
import { insertItem, setDemand } from './part';
import { upgradeEffects } from './upgrade';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { fitsFilter } from './measure';
import { packItem } from './packs';
import { checkSelection } from './selection';
import { standardRecord } from './records';
import { METRIC, US_CUSTOMARY } from '../units/units';

const item = (id: string): LibraryItem => itemById(id)!;
const AK80 = 'motor-cubemars-ak80-64', AK60 = 'motor-cubemars-ak60-39', AK45 = 'motor-cubemars-ak45-36', DM = 'motor-damiao-dm-j4340', RS03 = 'motor-robstride-rs03';
const CELL = 'cell-molicel-inr21700-p45b', PACK = 'pack~cell-molicel-inr21700-p45b~8s1p';

describe('the joint modules', () => {
  // [id, mass g, continuous N·m, peak N·m, internal ratio]
  const table: [string, number, number, number, number][] = [
    [AK80, 850, 48, 120, 64], [AK60, 750, 24, 72, 39], [AK45, 349, 8, 24, 36], [DM, 362, 9, 27, 40], [RS03, 880, 20, 60, 9],
  ];

  it.each(table)('%s carries the study\u2019s mass, continuous and peak torque, and gear ratio', (id, grams, continuous, peak, ratio) => {
    const motor = item(id);
    expect(motor.category).toBe('motor');
    expect(motor.kind).toBe('actuator');
    expect(motor.mass!.g).toBe(grams);
    expect(motor.internalRatio).toBe(ratio);
    const torques = motor.ratings.filter(rating => rating.quantity === 'torqueNm');
    expect(torques.map(rating => [rating.limit, dutyOf(rating)])).toEqual([[continuous, 'continuous'], [peak, 'peak']]);
    // The first is the one the motor check reads, so the peak is never taken for what the motor holds.
    expect(capacityOf(motor, 1, 0.9)!.ratedNm).toBe(continuous);
    expect(capacityOf(motor, 1, 0.9)!.peakNm).toBe(peak);
    expect(motor.ratings.some(rating => rating.quantity === 'speedRpm')).toBe(true);
    expect(motor.ratings.some(rating => rating.quantity === 'voltageV')).toBe(true);
    expect(motor.facts).toContainEqual([expect.stringMatching(/^Internal gear ratio$/), expect.stringContaining(`${ratio}:1`)]);
  });

  it('names a source with a link for every one, and the maker\u2019s price where it lists one', () => {
    for (const [id] of table) {
      const motor = item(id);
      expect(motor.sourceIds.length, id).toBeGreaterThan(0);
      for (const sourceId of motor.sourceIds) expect(sourceById(sourceId).url, sourceId).toMatch(/^https:\/\//);
      expect(sourceById(motor.mass!.sourceId).url).toMatch(/^https:\/\//);
    }
    expect(item(AK80).price!.amountUsd).toBe(889.9);
    expect(item(DM).price).toBeNull();
  });

  it('gives the AK80-64 the two speeds the maker rates and says the 28.8 V figure is an estimate', () => {
    const speed = ratingOf(item(AK80), 'speedRpm')!;
    expect([speed.min, speed.limit]).toEqual([23, 48]);
    expect(item(AK80).facts.find(([label]) => label === 'Speed on a 28.8 V pack')![1]).toMatch(/About 28 rpm\. An estimate/);
    // The supply range depends on the driver board version, and the rating says so.
    const supply = item(AK80).ratings.find(rating => rating.role === 'supply-range')!;
    expect([supply.min, supply.limit]).toEqual([18, 52]);
    expect(supply.caution).toMatch(/V2\.2/);
  });

  it('marks the RS03 continuous torque as an estimate, since the datasheet gives only the peak', () => {
    const rating = item(RS03).ratings.find(entry => entry.quantity === 'torqueNm' && dutyOf(entry) === 'continuous')!;
    expect(rating.basis).toMatch(/estimate/);
    expect(item(RS03).facts.map(([label]) => label)).toContain('Estimate');
  });

  it('is found by what people call it', () => {
    expect(searchItems('AK80-64').map(entry => entry.itemId)).toEqual([AK80]);
    expect(searchItems('RS03').map(entry => entry.itemId)).toEqual([RS03]);
    expect(searchItems('DM-J4340').map(entry => entry.itemId)).toEqual([DM]);
    expect(searchItems('robot actuator').map(entry => entry.itemId).sort()).toEqual([AK45, AK60, AK80, DM, RS03].sort());
  });

  it('is pinned as a record, with its connectors', () => {
    for (const [id] of table) {
      const record = standardRecord(id)!;
      expect(record.version).toBe('1');
      expect(record.item.connectors!.length, id).toBeGreaterThan(0);
    }
    // The AK driver manual publishes the power and CAN pins; the others say they are generic.
    expect(item(AK80).connectors!.map(connector => connector.pinout)).toEqual(['published', 'published']);
    expect(item(RS03).connectors!.map(connector => connector.pinout)).toEqual(['generic']);
  });
});

describe('the Molicel P45B cell and the pack made of it', () => {
  it('carries the datasheet figures of one cell', () => {
    const cell = item(CELL);
    expect(cell.category).toBe('cell');
    expect(cell.mass).toMatchObject({ g: 70, sourceId: 'molicel-p45b-datasheet' });
    expect(cell.battery).toEqual({ series: 1, parallel: 1, nominalV: 3.6, capacityAh: 4.5, minCapacityAh: 4.35, energyWh: 16.2 });
    expect(ratingOf(cell, 'currentA')!.limit).toBe(45);
    expect(sourceById('molicel-p45b-datasheet').url).toBe('https://www.kronium.cz/uploads/p45b-datasheet.pdf');
  });

  it('lists the 8-cell pack with its mass and watt-hours: 560 g, 28.8 V, about 130 Wh', () => {
    const pack = item(PACK);
    expect(pack.category).toBe('battery');
    expect(pack.mass!.g).toBe(560);
    expect(pack.battery).toEqual({ series: 8, parallel: 1, nominalV: 28.8, capacityAh: 4.5, minCapacityAh: 4.35, energyWh: 129.6 });
    expect(pack.name).toContain('130 Wh');
    expect(pack.facts).toContainEqual(['Energy', expect.stringContaining('129.6 Wh')]);
    expect(pack.mass!.note).toMatch(/case, wiring and protection board are not included/);
    expect(searchItems('battery pack').map(entry => entry.itemId)).toContain(PACK);
    expect(ratingOf(pack, 'voltageV')).toMatchObject({ min: 20, limit: 33.6, derived: true });
  });

  it('lists only the 8-cell pack, and makes no pack of a cell that is not one', () => {
    expect(items.filter(entry => entry.category === 'battery').map(entry => entry.itemId)).toEqual([PACK]);
    expect(itemById('pack~cell-molicel-inr21700-p45b~4s2p')).toBeUndefined();
    expect(packItem(item(CELL), 8, 1)).toEqual(item(PACK));
    expect(packItem(item('motor-nema17-17hs19-2004s1'), 8, 1)).toBeUndefined();
    expect(packItem(item(CELL), 1.5, 1)).toBeUndefined();
  });

  it('states an envelope that matches the box it draws: eight 21.4 mm cells side by side, 70 mm tall', () => {
    const pack = item(PACK);
    expect(pack.geometry).toEqual({ kind: 'box', size: [8 * 21.4, 21.4, 70] });
    expect(pack.facts).toContainEqual(['Envelope', '171.2 × 21.4 × 70 mm']);
  });
});

describe('the carbon tubes', () => {
  it('carry the mass per metre the seller gives, and no strength figure', () => {
    const big = item('tube-carbon-30x27'), small = item('tube-carbon-25x22');
    expect([big.massPerMetreG, small.massPerMetreG]).toEqual([214, 178]);
    expect([big.mass!.g, small.mass!.g]).toEqual([214, 178]);
    expect(big.geometry).toMatchObject({ kind: 'stack', sections: [{ shape: 'circle', sizeMm: 30, boreMm: 27, lengthMm: 1000 }] });
    expect(small.geometry).toMatchObject({ kind: 'stack', sections: [{ shape: 'circle', sizeMm: 25, boreMm: 22, lengthMm: 1000 }] });
    expect(big.facts.find(([label]) => label === 'Strength')![1]).toMatch(/None published/);
    expect(big.ratings).toEqual([]);
    expect(searchItems('carbon tube').map(entry => entry.itemId)).toEqual(['tube-carbon-30x27', 'tube-carbon-25x22']);
  });
});

/** The torque a joint needs, as the study worked it at 25 lb, and the speed of a quarter turn in 2.5 s. */
const needing = (totalNm: number, speedRpm = 12) => ({ totalNm, speedRpm }) as TorqueNeed;

describe('the motor check with the joint modules', () => {
  it('passes the AK80-64 at the elbow through a 2:1 cable stage, by 6%, as the study found', () => {
    const verdict = judge(needing(42.67), item(AK80), { gearRatio: 2, efficiency: 0.94 }, 2)!;
    expect(verdict.torque).toBe(true);
    expect(verdict.margin).toBeCloseTo(0.057, 2);
    expect(verdict.capacity.outputNm).toBeCloseTo(90.24, 2);
  });

  it('passes it at the shoulder through 2.2:1 by 4%, and fails the direct drive of either', () => {
    const shoulder = judge(needing(48.9), item(AK80), { gearRatio: 2.2, efficiency: 0.96 }, 2)!;
    expect(shoulder.torque).toBe(true);
    expect(shoulder.margin).toBeCloseTo(0.037, 2);
    expect(judge(needing(48.9), item(AK80), { gearRatio: 1, efficiency: 0.9 }, 2)!.torque).toBe(false);
    expect(judge(needing(42.67), item(AK80), { gearRatio: 1, efficiency: 0.9 }, 2)!.torque).toBe(false);
  });

  it('judges the continuous torque and shows the peak beside it, never holds the load on the peak', () => {
    // 40 N·m with the 2x factor is 80 N·m: above the 48 N·m the AK80-64 holds, below its 120 N·m peak.
    const need = needing(40);
    const verdict = judge(need, item(AK80), { gearRatio: 1, efficiency: 0.9 }, 2)!;
    expect(verdict.requiredNm).toBe(80);
    expect(verdict.torque).toBe(false);
    expect(verdict.capacity.peakNm).toBe(120);
    expect(verdictText(verdict, need, METRIC)).toMatch(/Its peak, for a short time only, is 120 N·m\./);
  });

  it('judges the speed at the design\'s 28.8 V pack, about 28 rpm by the straight line, and only names the 48 V figure', () => {
    // The maker's 23 rpm at 24 V and 48 rpm at 48 V give 23 + 25 × 4.8 / 24 = 28 rpm at 28.8 V; through 2:1 that is 14 rpm.
    const need = { ...needing(42.67), supplyV: 28.8 };
    const verdict = judge(need, item(AK80), { gearRatio: 2, efficiency: 0.94 }, 2)!;
    expect(verdict.capacity.speedRpm).toBeCloseTo(14, 9);
    expect(verdict.speed).toBe(true);
    expect(verdictText(verdict, need, METRIC)).toMatch(/On the design's 28\.8 V pack it turns at about 14 rpm, enough for the 12 rpm the move needs\. That is a straight line between the maker's 11\.5 rpm at 24 V and 24 rpm at 48 V, an estimate\./);
  });

  it('judges the lower figure where the design has no pack, so 24 rpm at 48 V never passes a 12 rpm move through 2:1', () => {
    const verdict = judge(needing(42.67), item(AK80), { gearRatio: 2, efficiency: 0.94 }, 2)!;
    expect(verdict.capacity.speedRpm).toBe(11.5);
    expect(verdict.speed).toBe(false);
    expect(verdict.passes).toBe(false);
    expect(verdictText(verdict, needing(42.67), METRIC)).toMatch(/On the lower supply the maker rates, 24 V, it turns at 11\.5 rpm, short of the 12 rpm the move needs\. It rates 24 rpm at 48 V; with no battery pack in the design, the lower is judged\./);
  });

  it('never takes a speed above the higher figure, whatever the pack', () => {
    const verdict = judge({ ...needing(10), supplyV: 60 }, item(AK80), { gearRatio: 1, efficiency: 0.9 }, 2)!;
    expect(verdict.capacity.speedRpm).toBe(48);
  });

  it('does not judge the RS03\'s maximum speed as one it keeps under load', () => {
    const verdict = judge(needing(10), item(RS03), { gearRatio: 1, efficiency: 0.9 }, 2)!;
    expect(verdict.capacity.speedRpm).toBeNull();
    expect(verdict.speed).toBeNull();
    expect(verdictText(verdict, needing(10), METRIC)).toMatch(/No speed under load is published for it, so the speed is not checked\./);
  });

  it('scales the AK60-39\'s one 48 V speed down to the 28.8 V pack, so it no longer carries the shoulder at 12 rpm through 5:1', () => {
    // 70 rpm at 48 V in proportion to 28.8 V is 42 rpm; through 5:1, 8.4 rpm. On its own 48 V it would be 14 rpm.
    const need = { ...needing(48.9), supplyV: 28.8 };
    const verdict = judge(need, item(AK60), { gearRatio: 5, efficiency: 0.9 }, 2)!;
    expect(verdict.torque).toBe(true);
    expect(verdict.capacity.speedRpm).toBeCloseTo(8.4, 9);
    expect(verdict.speed).toBe(false);
    expect(verdictText(verdict, need, METRIC)).toMatch(/On the design's 28\.8 V pack it turns at about 8\.4 rpm, short of the 12 rpm the move needs\. That is the maker's 14 rpm at 48 V scaled down to the pack in proportion, an estimate\./);
    expect(judge(needing(48.9), item(AK60), { gearRatio: 5, efficiency: 0.9 }, 2)!.capacity.speedRpm).toBe(14);
    expect(candidates(need, 0.9, 2).map(entry => entry.item.itemId)).not.toContain(AK60);
    expect(candidates(needing(48.9), 0.9, 2).find(entry => entry.item.itemId === AK60)).toMatchObject({ ratio: 5, speedRpm: 14 });
  });

  it('keeps a speed rated at 24 V on a pack above it', () => {
    expect(judge({ ...needing(1), supplyV: 28.8 }, item(AK45), { gearRatio: 1, efficiency: 0.9 }, 2)!.capacity.speedRpm).toBe(40);
  });

  it('holds a stated speed and the need filter to the same speed: none for the RS03, the lower figure for the AK80-64', () => {
    const speedCheck = (id: string, speedRpm: number) => checkSelection(item(id), { safetyFactor: 1, speedRpm }).checks.find(entry => entry.quantity === 'speedRpm')!;
    expect(speedCheck(RS03, 150).state).toBe('no-rating');
    expect(speedCheck(AK80, 40)).toMatchObject({ state: 'over', rating: { limit: 23 } });
    expect(speedCheck(AK80, 20).state).toBe('within');
    // At the design's 28.8 V pack the AK60-39's 70 rpm at 48 V is about 42 rpm, as the motor check takes it, so 50 rpm is over.
    const atPack = (id: string, speedRpm: number) => checkSelection(item(id), { safetyFactor: 1, speedRpm }, 28.8).checks.find(entry => entry.quantity === 'speedRpm')!;
    expect(speedCheck(AK60, 50).state).toBe('within');
    expect(atPack(AK60, 50)).toMatchObject({ state: 'over', rating: { limit: 42 } });
    expect(atPack(AK80, 27).state).toBe('within');
    const fits = (id: string, atLeast: number) => fitsFilter(item(id), { need: { quantity: 'speedRpm', atLeast } });
    expect(fits(RS03, 100)).toBe(false);
    expect(fits(AK80, 40)).toBe(false);
    expect(fits(AK80, 20)).toBe(true);
  });

  it('predicts an update\'s speed verdict at the design\'s pack, as the checks after it judge it', () => {
    // 70 rpm at 48 V is about 42 rpm on the 28.8 V pack, so a stated 50 rpm is over; with no pack the 70 rpm holds it.
    const withMotor = (assembly: AssemblyDocument) => {
      const placed = insertItem(assembly, AK60), motor = placed.instances[placed.instances.length - 1]!;
      return setDemand(placed, motor.id, { safetyFactor: 1, speedRpm: 50 });
    };
    const record = standardRecord(AK60)!, ref = { libraryId: record.libraryId, itemId: AK60, version: record.version };
    expect(upgradeEffects(withMotor(insertItem(newAssembly('Arm'), PACK)), ref, record).join(' ')).toMatch(/the selection check becomes “Over rating” \(speed\)/);
    expect(upgradeEffects(withMotor(newAssembly('Arm')), ref, record).join(' ')).toMatch(/the selection check becomes “Within rating”/);
  });

  it('reads the supply from the battery pack placed in the design, not from a lone cell', () => {
    expect(supplyOf(newAssembly('Arm'))).toEqual({});
    expect(supplyOf(insertItem(newAssembly('Arm'), PACK))).toEqual({ supplyV: 28.8 });
    expect(supplyOf(insertItem(newAssembly('Arm'), CELL))).toEqual({});
  });

  it('leaves the AK80-64 out of the shoulder at 12 rpm: through 3:1 it turns at 9.3 rpm on the pack and 7.7 rpm without', () => {
    expect(candidates(needing(48.9), 0.9, 2).map(entry => entry.item.itemId)).not.toContain(AK80);
    expect(candidates({ ...needing(48.9), supplyV: 28.8 }, 0.9, 2).map(entry => entry.item.itemId)).not.toContain(AK80);
  });

  it('names the higher speed through the cable stage as well as the gear ratio', () => {
    // The study's elbow: an AK80-64 winding a 2:1 cable on the 28.8 V pack. Its 48 rpm at 48 V reaches the joint as 48 / (1 × 2) = 24 rpm.
    const need = { ...needing(42.67), supplyV: 28.8, stage: { ratio: 2, efficiency: 0.94, wrongWay: false } } as TorqueNeed;
    const ak = candidates(need, 0.9, 2).find(entry => entry.item.itemId === AK80)!;
    expect(ak.ratio).toBe(1);
    expect(candidateSpeedText(ak)).toBe('14 rpm at 28.8 V (24 rpm at 48 V)');
  });

  it('gives the shoulder real candidates, each with what it weighs and what that leaves out', () => {
    const list = candidates(needing(48.9, 6), 0.9, 2);
    const ids = list.map(entry => entry.item.itemId);
    expect(ids).toEqual(expect.arrayContaining([AK80, AK60, RS03]));
    const ak = list.find(entry => entry.item.itemId === AK80)!;
    expect(ak.ratio).toBe(3);
    expect(ak).toMatchObject({ massG: 850, mass: 'with-gearbox' });
    expect(ak.speedRpm).toBeCloseTo(23 / 3, 9);
    expect(candidateSpeedText(ak)).toBe('7.67 rpm at 24 V (16 rpm at 48 V)');
    expect(candidateMassText(ak, METRIC)).toBe('850 g with its 64:1 gearbox and driver');
    expect(candidateMassText(ak, US_CUSTOMARY)).toMatch(/^1\.87 lb with its 64:1 gearbox and driver$/);
    // The RS03 has no speed under load, so it comes after every motor that has one.
    expect(ids.indexOf(RS03)).toBeGreaterThan(ids.indexOf(AK80));
    // The stepper that was the only candidate: its 700 g is without the 100:1 reduction it needs.
    const stepper = list.find(entry => entry.item.itemId === 'motor-nema23-23hs22-2804s')!;
    expect(stepper).toMatchObject({ ratio: 100, massG: 700, mass: 'without-reduction' });
    expect(candidateMassText(stepper, METRIC)).toBe('700 g, without the 100:1 reduction');
    // Each is still the smallest ratio of the ladder that carries it.
    for (const entry of list) expect(entry.outputNm).toBeGreaterThanOrEqual(48.9 * 2 * (1 - 1e-9));
  });

  it('leaves the AK45-36 and the DM-J4340 out of the shoulder: their speed falls short through the ratio they would need', () => {
    const ids = candidates(needing(48.9), 0.9, 2).map(entry => entry.item.itemId);
    expect(ids).not.toContain(AK45);
    expect(ids).not.toContain(DM);
  });

  it('weighs a motor driven direct as itself, and one with no published mass as unknown', () => {
    expect(candidateMass(item(AK80), 1)).toEqual({ massG: 850, mass: 'with-gearbox' });
    expect(candidateMass(item('motor-nema17-17hs19-2004s1'), 1)).toEqual({ massG: 390, mass: 'motor-only' });
    expect(candidateMass({ ...item(AK80), mass: null }, 1)).toEqual({ massG: null, mass: 'unknown' });
  });

  it('every motor of the library still reads its torque from a rating that is not a peak', () => {
    for (const motor of items.filter(entry => entry.category === 'motor')) {
      const capacity = capacityOf(motor, 1, 0.9);
      if (capacity) expect(dutyOf(capacity.rating), motor.itemId).not.toBe('peak');
    }
  });
});
