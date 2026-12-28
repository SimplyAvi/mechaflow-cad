import { describe, expect, it } from 'vitest';
import data from '../../data/cars/mf1.json';
import { engineGeometry, mf1, parseCarDesign, tireSize } from './design';
import { partsCsv, partsJson } from './partsFile';

/* The captain asked for a car with "an engine fully designed", with the "control aspects ... for a human intervening",
 * and the car factory builds from this parts list, so these test the figures the engine's design implies, the
 * controls and warnings the list must hold, and that a broken list is refused rather than shown. */

/** A copy of the design file with one change made to it. */
const broken = (change: (copy: typeof data) => void): unknown => {
  const copy = structuredClone(data);
  change(copy);
  return copy;
};

describe('the MF16 engine is designed from its geometry', () => {
  const geometry = engineGeometry(mf1.engine);

  it('has the displacement and clearance its bore, stroke and compression ratio give', () => {
    // π/4 × 7.9² × 8.15 = 399.47 cm³ a cylinder, 1597.9 cm³ for four; 399.47 / (11.5 − 1) = 38.05 cm³ left at top dead center.
    expect(geometry.displacementCc).toBeCloseTo(1597.9, 1);
    expect(geometry.clearancePerCylinderCc).toBeCloseTo(38.05, 2);
    // 131 mm rod over a 40.75 mm throw.
    expect(geometry.rodRatio).toBeCloseTo(3.215, 3);
  });

  it('keeps the mean piston speed at the redline under 18 meters a second', () => {
    // 2 × 0.0815 m × 6500 / 60 s.
    expect(geometry.pistonSpeedAtRedlineMs).toBeCloseTo(17.66, 2);
  });

  it('opens the intake for 240 degrees and the exhaust for 230, overlapping 10', () => {
    expect([geometry.intakeDurationDeg, geometry.exhaustDurationDeg, geometry.overlapDeg]).toEqual([240, 230, 10]);
  });

  it('lists four of each part a cylinder has one of, and sixteen valves', () => {
    const count = (id: string) => mf1.parts.find(part => part.id === id)?.quantity;
    expect([count('engine.piston'), count('engine.connecting-rod'), count('engine.injector'), count('engine.spark-plug')]).toEqual([4, 4, 4, 4]);
    expect((count('engine.intake-valve') ?? 0) + (count('engine.exhaust-valve') ?? 0)).toBe(16);
  });
});

describe('the parts list holds the driver and service controls and what raises each warning', () => {
  const controls = (kind: 'driver' | 'service') => mf1.parts.filter(part => part.control === kind).map(part => part.id);

  it('has every control a driver uses to drive and take over', () => {
    expect(controls('driver')).toEqual(expect.arrayContaining([
      'controls.accelerator-pedal', 'controls.brake-pedal', 'controls.clutch-pedal', 'controls.gear-lever', 'controls.steering-wheel',
      'controls.start-button', 'controls.parking-brake-switch', 'controls.hazard-switch', 'controls.instrument-cluster',
    ]));
  });

  it('has what a technician uses to read faults and service the engine', () => {
    expect(controls('service')).toEqual(expect.arrayContaining([
      'controls.obd-connector', 'engine.oil-filter', 'engine.dipstick', 'engine.spark-plug', 'engine.air-filter', 'fluids.brake-fluid',
    ]));
  });

  it('names the sensor behind each red warning', () => {
    const raisedBy = (warning: string) => mf1.parts.filter(part => part.feeds.includes(warning)).map(part => part.id);
    expect(raisedBy('oil-pressure')).toEqual(['engine.oil-pressure-switch']);
    expect(raisedBy('coolant-temperature')).toEqual(['engine.coolant-temp-sensor']);
    expect(raisedBy('brake-system')).toEqual(['brakes.brake-fluid-switch']);
    expect(raisedBy('reduced-power')).toEqual(expect.arrayContaining(['controls.accelerator-pedal', 'engine.throttle-body']));
  });
});

describe('a broken design file is refused', () => {
  it('refuses a part made by a process the file does not list', () => {
    expect(() => parseCarDesign(broken(copy => { copy.parts[0].process = ['welding-by-hand']; }))).toThrow(/process must be one of/);
  });

  it('refuses a part filed under an assembly of another system', () => {
    expect(() => parseCarDesign(broken(copy => { copy.parts.find(part => part.id === 'engine.crankshaft')!.assembly = 'front-brakes'; })))
      .toThrow('Car design: part engine.crankshaft is in engine but its assembly front-brakes is in brakes.');
  });

  it('refuses two parts with one id, and a part with no mass', () => {
    expect(() => parseCarDesign(broken(copy => { copy.parts[1].id = copy.parts[0].id; }))).toThrow(/parts repeats/);
    expect(() => parseCarDesign(broken(copy => { copy.parts[0].unitMassKg = 0; }))).toThrow(/unitMassKg must be a positive number/);
  });

  it('refuses a warning light that no part can turn on', () => {
    expect(() => parseCarDesign(broken(copy => { copy.parts.forEach(part => { if (part.feeds) part.feeds = part.feeds.filter(id => id !== 'oil-pressure'); }); })))
      .toThrow('Car design: nothing in the parts list uses warning oil-pressure.');
  });

  it('refuses a firing order that misses a cylinder', () => {
    expect(() => parseCarDesign(broken(copy => { copy.engine.firingOrder = [1, 3, 3, 2]; }))).toThrow(/firingOrder must name each cylinder once/);
  });

  /* The drag and top speed step works the car's drag out from the form of its body, its tires and its roof spoiler, so a
   * design that leaves one of them unreadable is refused rather than given a drag coefficient. */
  it('refuses a body zone with no whole rating, or one left out', () => {
    expect(() => parseCarDesign(broken(copy => { copy.car.aero.zones.rearEnd.rating = 2.5; })))
      .toThrow('Car design: car aero zones rearEnd rating must be a whole number from 0 to 9.');
    expect(() => parseCarDesign(broken(copy => { delete (copy.car.aero.zones as Partial<typeof copy.car.aero.zones>).underbody; })))
      .toThrow('Car design: car aero zones is missing underbody.');
  });

  it('refuses a roof spoiler tilted further than the study behind its drag went', () => {
    expect(() => parseCarDesign(broken(copy => { copy.car.aero.spoilerPitchDeg = 20; }))).toThrow('Car design: car aero spoilerPitchDeg must be a number from 0 to 15.');
  });

  it('refuses a tire size it cannot read a width and a diameter from', () => {
    expect(() => parseCarDesign(broken(copy => { copy.car.tire.size = '205-55-16'; }))).toThrow('Car design: tire size 205-55-16 must read like 205/55 R16.');
  });

  /* The Service step draws the maintenance schedule against the parts list, so a line that names no part, or a time it
   * cannot read, is refused rather than drawn. */
  it('refuses a maintenance line for a part the list does not hold, or with months to its first time and none between', () => {
    expect(() => parseCarDesign(broken(copy => { copy.maintenance.items[0].parts = ['engine.carburetor']; })))
      .toThrow('Car design: maintenance item engine-oil names the unknown part engine.carburetor.');
    expect(() => parseCarDesign(broken(copy => { (copy.maintenance.items[0].tasks as unknown[]) = [{ action: 'replace', everyKm: 15000, firstMonths: 6 }]; })))
      .toThrow('Car design: maintenance item engine-oil gives a first time in months but no months between.');
    expect(() => parseCarDesign(broken(copy => { copy.maintenance.items[1].tasks[1].action = 'inspect'; })))
      .toThrow('Car design: maintenance item air-filter tasks repeats inspect.');
  });

  it('refuses a front overhang and wheelbase longer than the car', () => {
    // The side view stands the wheels where these put them. 1,700 + 2,640 mm is more than the 4,300 mm the car is long.
    expect(() => parseCarDesign(broken(copy => { copy.car.frontOverhangMm = 1700; }))).toThrow(/must leave a rear overhang within lengthMm/);
  });
});

/* A wheel's drag goes by its tire's width over how far it is across, and the side view draws the tire to that size. */
describe('a tire’s size gives its width and how far it is across', () => {
  it('reads 205/55 R16 as 205 mm wide and 631.9 mm across', () => {
    // A 16 in rim is 406.4 mm, and each sidewall is 55 % of 205 mm: 406.4 + 2 × 112.75.
    const { widthMm, diameterMm } = tireSize(mf1.car.tire.size);
    expect(widthMm).toBe(205);
    expect(diameterMm).toBeCloseTo(631.9, 6);
  });
});

describe('the parts list leaves the app whole', () => {
  it('writes one spreadsheet row a line, with each line mass worked out', () => {
    const rows = partsCsv(mf1).trimEnd().split('\r\n');
    expect(rows).toHaveLength(mf1.parts.length + 1);
    // Sixteen valve springs at 30 g.
    const springs = rows.find(row => row.includes('Valve spring,'))!;
    expect(springs).toContain(',16,0.030,0.480,Spring steel,Spring coiling then Shot peening,buy,');
  });

  it('keeps a spreadsheet from running a part name as a formula', () => {
    const design = parseCarDesign(broken(copy => { copy.parts[0].name = '=HYPERLINK("x")'; }));
    expect(partsCsv(design)).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('writes JSON with the same lines, in the order of the systems, and their total', () => {
    const file = JSON.parse(partsJson(mf1));
    expect(file).toMatchObject({ design: 'mf1', name: 'MF-1', version: 1 });
    // The design lists its systems, and each system's assemblies, in the order a reader takes them.
    const rank = (part: { system: string; assembly: string }) => [mf1.systems.findIndex(item => item.id === part.system), mf1.assemblies.findIndex(item => item.id === part.assembly)];
    const ranks = file.parts.map(rank);
    for (let index = 1; index < ranks.length; index++) {
      const [system, assembly] = ranks[index];
      const [before, beforeAssembly] = ranks[index - 1];
      expect(system > before || (system === before && assembly >= beforeAssembly), file.parts[index].id).toBe(true);
    }
    expect(file.parts.map((part: { id: string }) => part.id).sort()).toEqual(mf1.parts.map(part => part.id).sort());
    const lines = file.parts.reduce((sum: number, part: { lineMassKg: number }) => sum + part.lineMassKg, 0);
    expect(file.totals.massKg).toBeCloseTo(lines, 3);
    // Eight 15 g rod bearing shells.
    expect(file.parts.find((part: { id: string }) => part.id === 'engine.rod-bearing').lineMassKg).toBe(0.12);
  });
});
