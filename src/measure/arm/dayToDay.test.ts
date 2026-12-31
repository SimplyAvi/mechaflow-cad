// @vitest-environment node
/* What a day of wearing the arm assist asks of it beyond lifting (docs/arm-assist-standard.md, "Day to day"). Intent:
 * the aspects the standard was asked to add, each a check or a stated limit with its figure worked out from the design's
 * own inputs: the liners washing, the battery lasting a day and charging overnight, the 100 Wh a battery may hold to fly
 * without the airline's approval, the weight the harness carries, a finger caught at the elbow hinge, and splashed water.
 * Each expected figure is typed from the maker's or the source's numbers. The designs are those the standard draws for the
 * six simulated arms: the left arms 01, 12 and 24 and the right arms 03, 06 and 22. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { updateStandIn } from '../../layout/edit';
import { newAssembly } from '../../precision/documents';
import { SAMPLE_ARMS } from '../sample/arms';
import { carriedBy, dayChecks, dayDraw, hingeGap, weightOn, type DayInput } from './dayToDay';
import { drawArm, inputsOf, withSimulatedArm } from './progress';
import { armDesign, type ArmDesign } from './standard';

const WHOLE_ARM = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
function designFor(id: string, side: 'left' | 'right'): ArmDesign {
  const drawn = drawArm(withSimulatedArm(withPerson(newAssembly(`Arm ${id}`), personBrief(WHOLE_ARM, side)), SAMPLE_ARMS.find(arm => arm.id === id)!), 2);
  return armDesign(inputsOf(drawn, 2)!);
}
const ARMS = {
  'arm-01': designFor('arm-01', 'left'), 'arm-12': designFor('arm-12', 'left'), 'arm-24': designFor('arm-24', 'left'),
  'arm-03': designFor('arm-03', 'right'), 'arm-06': designFor('arm-06', 'right'), 'arm-22': designFor('arm-22', 'right'),
};
const check = (design: ArmDesign, id: string) => design.dayToDay.find(item => item.id === id)!;
/** The day's checks for arm 12's design with some of its inputs changed. */
function changed(more: Partial<DayInput>) {
  const design = ARMS['arm-12'];
  return dayChecks({
    machine: design.machine, ids: design.ids, parts: design.parts, machineKg: design.budget.totalKg,
    cuffs: [{ name: 'Forearm cuff', settings: design.forearmCuff.settings }, { name: 'Upper arm cuff', settings: design.upperCuff.settings }], ...more,
  });
}

describe('the battery', () => {
  // The pack: 8 Molicel P45B cells in series, 3.6 V and 4.5 Ah typical, 4.35 Ah at the least the maker guarantees.
  const typicalWh = 8 * 3.6 * 4.5, leastWh = 8 * 3.6 * 4.35;

  it.each(Object.keys(ARMS))('on %s holds more than the 100 Wh that flies without the airline’s approval, and within the 160 Wh that flies with it', id => {
    const flight = check(ARMS[id as keyof typeof ARMS], 'day-battery-flight');
    expect(flight.pass).toBe(false);
    expect(flight.text).toContain(`${typicalWh} Wh, over the 100 Wh`);
    expect(flight.text).toContain('up to 160 Wh it flies only with it');
    expect(flight.fix).toContain(`${typicalWh / 2} Wh each`);
    expect(flight.basis).toMatch(/faa\.gov.*iata\.org/);
  });

  it('works a day’s draw out from the motors’ current and winding, and the hours of an active arm', () => {
    // Arm 12 has two NEMA 23 23HS22-2804S motors, 2.8 A and 0.92 Ω a phase, both phases held: 2 × 2 × 2.8² × 0.92 = 28.8512 W,
    // through the 9.1 h an arm is active, and the controller's 2 W through the 24 − 7 waking hours.
    const motorW = 2 * 2 * 2.8 ** 2 * 0.92, needWh = 2 * 17 + motorW * 9.1;
    expect(dayDraw(ARMS['arm-12'])).toMatchObject({ motorW: expect.closeTo(motorW, 9), wakingH: 17, activeH: 9.1, needWh: expect.closeTo(needWh, 9) });
    const day = check(ARMS['arm-12'], 'day-battery-day');
    expect(day.pass).toBe(false);
    expect(day.text).toContain(`A day takes ${Number(needWh.toFixed(1))} Wh`);
    // What is left of the least capacity after the controller's day, through the motors' draw.
    expect(day.text).toContain(`enough for ${Number(((leastWh - 34) / motorW).toFixed(1))} hours of an active arm`);
    expect(day.fix).toMatch(/^Carry 3 packs/);
    // Arm 01 has that motor at the shoulder and a NEMA 17 17HS19-2004S1 at the elbow, 2.0 A and 1.6 Ω a phase.
    expect(dayDraw(ARMS['arm-01'])!.motorW).toBeCloseTo(2 * 2.8 ** 2 * 0.92 + 2 * 2.0 ** 2 * 1.6, 9);
  });

  it('says a day’s draw is not worked out where the motor’s maker gives no winding resistance', () => {
    // Arm 12's machine with a RobStride RS03 actuator for each motor: its maker gives a rated current and no phase resistance.
    const design = ARMS['arm-12'], motor = 'RobStride RS03 actuator';
    const machine = { ...design.machine, parts: design.machine.parts.map(part => part.source.kind === 'library' && part.source.itemId === 'motor-nema23-23hs22-2804s' ? { ...part, source: { ...part.source, itemId: 'motor-robstride-rs03' } } : part) };
    expect(dayDraw({ machine, ids: design.ids })).toBeNull();
    const day = changed({ machine }).find(item => item.id === 'day-battery-day')!;
    expect(day).toMatchObject({ pass: false, text: expect.stringMatching(new RegExp(`^Not worked out: the maker of the ${motor} gives no winding resistance`)) });
    expect(day.fix).toBe(`Ask the maker of the ${motor} for its rated current and winding resistance, so a day’s draw can be worked out.`);
    expect(day.text).toContain(`${Number(leastWh.toFixed(1))} Wh at the least`);
  });

  it('charges within a night at the cells’ standard charge', () => {
    // 4.5 A, the standard charge, puts in the 4.5 Ah in an hour; held at 4.2 V after, the maker's standard charge ends by 1.5 h.
    const charge = check(ARMS['arm-12'], 'day-battery-charge');
    expect(charge).toMatchObject({ pass: true, fix: null });
    expect(charge.text).toContain('4.5 Ah goes in at full current in 1 h');
    expect(charge.text).toContain('full within 1.5 h, inside a 7 h night');
  });
});

describe('the weight the harness carries', () => {
  it('weighs every part of the core with the machine, and shares the weight 70% on the shoulders, 30% on the hips', () => {
    // The core for one arm module on a person 1750 mm tall, typed from its parts: straps 120 g, chest band 9 and its
    // buckle 8.1, monitor 40, belt 113 and its buckle 79, back panel 159, frame 167, one shoulder dock 35, one end link 8,
    // controller 25, battery 560 (8 cells at 70 g each), stop button 60 (its maker gives no mass), wiring 25.
    const core = carriedBy(1.5);
    expect(core.kg).toBeCloseTo(1.5 + 1.4081, 4);
    expect(core.added.filter(item => item.name.startsWith('buckle'))).toEqual([{ name: 'buckle on the chest band', kg: expect.closeTo(0.0081, 9) }, { name: 'buckle on the hip belt', kg: 0.079 }]);
    expect(core.unweighed).toEqual([]);
    expect(core.added.find(item => item.name === 'battery pack')!.kg).toBe(0.56);
    expect(core.added.map(item => item.name)).toEqual(expect.arrayContaining(['back panel, plate with pad and channels', 'back frame to the belt', 'stop button', 'two shoulder straps']));
    expect(weightOn(2)).toEqual({ weightN: expect.closeTo(19.62, 9), shouldersN: expect.closeTo(13.734, 9), hipsN: expect.closeTo(5.886, 9) });
    const weight = check(ARMS['arm-12'], 'day-weight'), kg = ARMS['arm-12'].budget.totalKg + 1.4081;
    expect(weight.pass).toBe(true);
    expect(weight.text).toContain(`${Number((kg * 9.81 * 0.7).toFixed(1))} N on the shoulders and ${Number((kg * 9.81 * 0.3).toFixed(1))} N on the hips`);
    expect(weight.text).toContain('battery pack 560 g');
    expect(weight.text).toContain('buckle on the chest band 8 g');
    expect(weight.text).toContain('buckle on the hip belt 79 g');
    expect(weight.text).not.toContain('have no mass yet');
  });

  it('fails past the 145 N the shoulders may carry, and says the most the device may weigh', () => {
    // 30 kg of machine: (31.4081 × 9.81 × 0.7) N on the shoulders, past 145 N; 145 / 0.7 / 9.81 = 21.1 kg is the most.
    const weight = changed({ machineKg: 30 }).find(item => item.id === 'day-weight')!;
    expect(weight.pass).toBe(false);
    expect(weight.text).toContain(`${Number((31.4081 * 9.81 * 0.7).toFixed(1))} N on the shoulders`);
    expect(weight.fix).toBe('Bring the device under 21.1 kg, the most whose shares stay within both limits.');
  });
});

describe('washing the cuffs', () => {
  it('washes each soft TPU liner by hand below where TPU softens', () => {
    const wash = check(ARMS['arm-12'], 'day-wash');
    expect(wash.pass).toBe(true);
    expect(wash.text).toContain('Each cuff’s soft TPU liner is a part of its own that lifts out of its shell, washed by hand at 40 °C at most, below the 50.3 °C at which soft TPU softens.');
    // Neither cuff has vents (a side-shelled cuff has none), so the liner takes the sweat.
    expect(wash.text).toContain('The shells have no vents');
  });

  it('fails a foam liner, whose softening no maker’s figure gives', () => {
    const design = ARMS['arm-12'], foam = { ...design.forearmCuff.settings, liner: 'foam' as const };
    const wash = changed({ cuffs: [{ name: 'Forearm cuff', settings: foam }, { name: 'Upper arm cuff', settings: design.upperCuff.settings }] }).find(item => item.id === 'day-wash')!;
    expect(wash.pass).toBe(false);
    expect(wash.text).toContain('no maker’s figure says where foam softens');
  });
});

describe('a finger at the elbow hinge', () => {
  it('works out where the bars close to between a fingertip’s 4 mm and a finger’s 25 mm', () => {
    // Bent to 150°, arm 12's 25 mm and 22 mm bars are 30° apart; their sides are 4 mm apart where (4 + 23.5) / sin 30° = 55 mm
    // out, 25 mm apart at (25 + 23.5) / sin 30° = 97 mm.
    expect(hingeGap(25, 22, 150)).toEqual({ angleDeg: 30, fromMm: expect.closeTo(55, 9), toMm: expect.closeTo(97, 9) });
  });
  // Intent (the task to guard the elbow): the elbow pinch check passes on all six simulated arms, the guard's plates
  // reaching past the 97 mm where the gap is a finger's 25 mm and passing each other closer than a fingertip's 4 mm.
  it.each(Object.keys(ARMS))('passes on %s with the elbow guard over the hinge', id => {
    const pinch = check(ARMS[id as keyof typeof ARMS], 'day-pinch');
    expect(pinch.pass).toBe(true);
    expect(pinch.text).toContain('the 25 mm and 22 mm bars close to 30° apart: from 55 to 97 mm out from the hinge');
    expect(pinch.text).toContain('The elbow guard covers it: a plate on each bar reaching 100 mm from the hinge, which between them fill the angle between the bars at every bend and pass each other 1.5 mm apart.');
    expect(pinch.fix).toBeNull();
  });
  it('fails a machine drawn before the guard, with the reach a guard needs', () => {
    const pinch = changed({ ids: { ...ARMS['arm-12'].ids, elbowGuardBox: undefined } }).find(item => item.id === 'day-pinch')!;
    expect(pinch.pass).toBe(false);
    expect(pinch.text).toMatch(/so a finger there would be crushed\. Nothing covers it\.$/);
    // The guard reaches to where the gap is a finger's 25 mm: 97 mm, as worked out above.
    expect(pinch.fix).toBe('Cover the hinge with a guard that reaches 97 mm along both bars and leaves no opening wider than 4 mm between them.');
  });
  // Intent (the task to guard the elbow): the guard passes the check only where it reaches past where the bars close on a
  // finger.
  it('fails where thicker bars close on a finger past the guard’s reach, with the reach it needs', () => {
    // An upper bar made a 29 mm tube and the 22 mm forearm bar are a fingertip's 4 mm apart at (4 + 25.5) / sin 30° = 59 mm
    // out and a finger's 25 mm at (25 + 25.5) / sin 30° = 101 mm, past the guard's 100 mm.
    const { machine, ids } = ARMS['arm-12'];
    const thicker = updateStandIn(machine, ids.upperLink, { hollow: { outerMm: 29, wallMm: 2 } });
    const pinch = changed({ machine: thicker }).find(item => item.id === 'day-pinch')!;
    expect(pinch.pass).toBe(false);
    expect(pinch.text).toContain('the 29 mm and 22 mm bars close to 30° apart: from 59 to 101 mm out from the hinge');
    expect(pinch.text).toContain('The elbow guard covers only part of it: a plate on each bar reaching 100 mm from the hinge');
    expect(pinch.fix).toBe('Make the elbow guard reach 101 mm along both bars and leave no opening wider than 4 mm between them.');
  });
});

describe('splashed water', () => {
  it('states IPX4 for the electrical parts, naming those whose makers give no rating', () => {
    const splash = ARMS['arm-12'].limits.find(item => item.id === 'day-splash')!;
    expect(splash.step).toBe('motor');
    expect(splash.text).toMatch(/^The motors, controller, battery pack and stop button must each keep out water splashed from any direction, IPX4/);
    expect(splash.text).toContain('no rating for the motors, the controller and the battery pack');
    expect(splash.basis).toContain('IEC 60529');
  });
});

describe('every day-to-day check and limit', () => {
  it.each(Object.keys(ARMS))('on %s says why it matters, where its limit comes from and, failing, what would pass', id => {
    const design = ARMS[id as keyof typeof ARMS];
    expect(design.dayToDay.map(item => item.id)).toEqual(['day-wash', 'day-battery-day', 'day-battery-charge', 'day-battery-flight', 'day-weight', 'day-pinch']);
    for (const item of [...design.dayToDay, ...design.limits]) {
      expect(item.matters, item.id).toMatch(/^[A-Z].{30,}\.$/);
      expect(item.basis, item.id).toMatch(/\b(19|20)\d{2}\b.*https:\/\//);
    }
    for (const item of design.dayToDay) if (item.pass) expect(item.fix, item.id).toBeNull(); else expect(item.fix, item.id).toBeTruthy();
    // Read beside the result: none of them is one of the standard's checks.
    expect(design.checks.some(item => item.id.startsWith('day-'))).toBe(false);
  });
});
