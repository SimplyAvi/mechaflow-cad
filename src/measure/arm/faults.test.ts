// @vitest-environment node
/* What can go wrong with the arm assist in use. Intent (the goal: "faults and how each is sensed: a slack or broken cable, a
 * fraying cable counted by its cycles, a motor too hot, a motor stalled or drawing too much current, a low or empty
 * battery, a loose strap or cuff, a joint past its range, and the controller losing its signal", and "for each fault: how
 * to tell, which part, the spare (a library part or a printed part with its print file from the export), the tools and
 * steps, the check afterwards and how often to inspect it"): every one of those faults is listed for the simulated arms 12
 * and right arm 06, each sensed by something at a limit it is past when made to happen, with how serious it is, what it
 * means and what to do, and a whole repair whose spares are library parts or the export's own print files. And (the goal:
 * "what the wearer sees, hears and feels") each severity's light and buzz are the published alarm patterns. */
import { describe, expect, it } from 'vitest';
import type { BodySide } from '../../body/lifelike/joints';
import { personBrief, withPerson } from '../../body/person';
import { updateFitting } from '../../layout/edit';
import { layoutOf } from '../../layout/geometry';
import { itemById } from '../../library/catalog';
import { newAssembly } from '../../precision/documents';
import { SAMPLE_ARMS } from '../sample/arms';
import { faultsOf, holdUpOf, LIMITS, SEVERITY, worstOf } from './faults';
import { drawArm, inputsOf, withSimulatedArm } from './progress';
import { armDesign } from './standard';

const WHOLE_ARM = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
const designFor = (id: string, side: BodySide) =>
  armDesign(inputsOf(drawArm(withSimulatedArm(withPerson(newAssembly(`Arm ${id}`), personBrief(WHOLE_ARM, side)), SAMPLE_ARMS.find(arm => arm.id === id)!), 2), 2)!);

/** The faults the goal names, at each place the arm assist has one. */
const EVERY_FAULT = [
  'cable-slack:elbow', 'cable-fraying:elbow', 'cable-slack:shoulder', 'cable-fraying:shoulder',
  'motor-hot:shoulder', 'motor-stall:shoulder', 'motor-hot:elbow', 'motor-stall:elbow',
  'battery-low', 'battery-empty', 'loose:upper-cuff', 'loose:forearm-cuff', 'loose:harness',
  'joint-range:shoulder', 'joint-range:elbow', 'signal-lost',
];
/** A number at the start of a reading, as "27.2 V (3.4 V a cell)" or "40,000". */
const figure = (text: string) => Number(text.replace(/,/g, '').match(/[\d.]+/)![0]);

/** The most each arm's wound cables carry, N: the most the motor pulls at the drum in the design's lift over the share of it
 * the pulleys and the sheath pass on, their friction counted the way that adds to the pull. Arm 12's shoulder motor pulls
 * 1,791.25 N and its guide pulley and sector pass on 94.08%, so 1,903.97 N; its elbow motor pulls 1,139.84 N and the sheath
 * and the elbow's sector pass on 82.58%, so 1,380.33 N. */
const PULLS = { 'arm-12': { elbow: 1380, shoulder: 1904 }, 'arm-06': { elbow: 1357, shoulder: 1846 } } as const;

describe.each([['arm-12', 'left'], ['arm-06', 'right']] as const)('the faults of the design for %s (%s)', (id, side) => {
  const design = designFor(id, side), faults = faultsOf({ design, limits: LIMITS });
  const howToTell = (set: typeof faults, faultId: string) => set.find(fault => fault.id === faultId)!.repair.howToTell;

  it('lists every fault the goal names, each one once', () => {
    expect(faults.map(fault => fault.id)).toEqual(EVERY_FAULT);
  });

  it('senses each by something, at a limit the reading is past when the fault is made to happen', () => {
    for (const fault of faults) {
      expect(fault.sensedBy, fault.id).not.toBe('');
      const { normal, limit, happened } = fault.reading;
      // A battery's voltage and a buckle's count fall to their fault; everything else rises to it.
      if (fault.kind === 'battery-low' || fault.kind === 'battery-empty' || fault.id === 'loose:harness') {
        expect(figure(happened), fault.id).toBeLessThan(figure(limit));
        expect(figure(normal), fault.id).toBeGreaterThanOrEqual(figure(limit));
      } else {
        expect(figure(happened), fault.id).toBeGreaterThan(figure(limit));
        expect(figure(normal), fault.id).toBeLessThan(figure(limit));
      }
    }
  });

  it('stops the arm for a broken cable, a stalled motor, an empty battery and a lost signal, and warns or asks for service otherwise', () => {
    expect(faults.filter(fault => fault.severity === 'stop').map(fault => fault.id))
      .toEqual(['cable-slack:elbow', 'cable-slack:shoulder', 'motor-stall:shoulder', 'motor-stall:elbow', 'battery-empty', 'signal-lost']);
    expect(faults.filter(fault => fault.severity === 'service').map(fault => fault.id)).toEqual(['cable-fraying:elbow', 'cable-fraying:shoulder']);
    // Only the power going lowers the arm on the hold-up bank.
    expect(faults.filter(fault => fault.powerLoss).map(fault => fault.id)).toEqual(['battery-empty']);
    expect(worstOf(faults.filter(fault => fault.kind === 'loose' || fault.kind === 'signal-lost'))!.id).toBe('signal-lost');
  });

  it('tells a helper what each means and what to do, and gives each a whole repair', () => {
    for (const fault of faults) {
      for (const text of [fault.meaning, fault.toDo, fault.basis, fault.repair.howToTell, fault.repair.part, fault.repair.checkAfter, fault.repair.inspectEvery]) expect(text, fault.id).not.toBe('');
      expect(fault.repair.spares.length, fault.id).toBeGreaterThan(0);
      expect(fault.repair.tools.length, fault.id).toBeGreaterThan(0);
      expect(fault.repair.steps.length, fault.id).toBeGreaterThan(0);
    }
  });

  it('names each bought spare as a part of the library, and the cable cut to the route with its splices', () => {
    for (const fault of faults) for (const spare of fault.repair.spares) if (spare.kind === 'bought') expect(itemById(spare.itemId), `${fault.id}: ${spare.itemId}`).toBeTruthy();
    const spare = (faultId: string) => faults.find(fault => fault.id === faultId)!.repair.spares;
    expect(spare('cable-slack:elbow')).toEqual([expect.objectContaining({ kind: 'bought', itemId: 'cable-amsteel-blue-1-8', amount: expect.stringMatching(/^\d+ mm: the \d+ mm route and 150 mm at each end/) })]);
    const [cut, route] = (spare('cable-slack:elbow')[0] as { amount: string }).amount.match(/\d+/g)!.map(Number);
    expect(cut).toBe(route! + 2 * 150);
    expect(spare('motor-stall:elbow')).toEqual([expect.objectContaining({ kind: 'bought', itemId: 'motor-nema23-23hs22-2804s' })]);
    expect(spare('battery-empty').map(item => item.kind === 'bought' && item.itemId)).toEqual(['pack~cell-molicel-inr21700-p45b~8s1p', 'fuse-eaton-atc-10']);
    expect(spare('signal-lost')).toEqual([expect.objectContaining({ kind: 'bought', itemId: 'controller-arduino-uno-r3' })]);
  });

  // The goal: "the highest pull the driven cable carries in the design's lift, not the 1 N the cable is drawn with".
  it('tells a broken cable by the most it carries in the design’s lift, not by the 1 N it is drawn with', () => {
    const layout = layoutOf(design.machine);
    for (const [joint, cableId] of [['elbow', design.ids.elbowCable], ['shoulder', design.ids.shoulderCable]] as const) {
      expect(layout.cables.find(cable => cable.id === cableId)!.tensionN, joint).toBe(1);
      const told = howToTell(faults, `cable-slack:${joint}`).match(/ It carries at most (\d+) N against the 10231 N it breaks at\.$/);
      expect(told, joint).not.toBeNull();
      const stage = design.loads.find(load => load.winding?.cableId === cableId)!.need!.stage!;
      expect(Number(told![1]), joint).toBe(Math.round(stage.peakN / stage.efficiency));
      expect(Number(told![1]), joint).toBe(PULLS[id][joint]);
    }
  });

  it('leaves the pull out for a cable that pulls the way gravity does, and does not say it carries nothing', () => {
    // Passed the other side of the shoulder's sector, the shoulder cable lowers the arm, so its motor pulls nothing.
    const flipped = armDesign({ ...design.inputs, machine: updateFitting(design.machine, design.ids.shoulderCable, design.ids.shoulder, { otherSide: false }), ids: design.ids });
    expect(flipped.loads.find(load => load.winding?.cableId === design.ids.shoulderCable)!.winding).toMatchObject({ wrongWay: true, peakN: 0 });
    const told = faultsOf({ design: flipped, limits: LIMITS });
    expect(howToTell(told, 'cable-slack:shoulder')).toBe('The shoulder sags while its drum still turns; along the cable there is a break, a pulled-out splice or a loop off a pulley.');
    expect(howToTell(told, 'cable-slack:elbow')).toMatch(new RegExp(` It carries at most ${PULLS[id].elbow} N against the 10231 N it breaks at\\.$`));
  });

  it('gives a loose cuff’s liner as the export’s own print file', () => {
    const printed = (faultId: string) => faults.find(fault => fault.id === faultId)!.repair.spares.find(spare => spare.kind === 'printed');
    expect(printed('loose:upper-cuff')).toEqual({ kind: 'printed', name: 'Upper arm cuff liner', file: `arm-assist-${design.code}/print/Upper arm cuff liner.stl` });
    expect(printed('loose:forearm-cuff')).toEqual({ kind: 'printed', name: 'Forearm cuff liner', file: `arm-assist-${design.code}/print/Forearm cuff liner.stl` });
  });

  // The ask: "make the spares list carry a buckle that fits the belt's 50 mm webbing, not only one 25 mm buckle". The
  // harness closes with two buckles, one on the chest strap's 25 mm webbing and one on the waist belt's 50 mm.
  it('gives an open harness strap a spare buckle for the chest strap’s 25 mm webbing and one for the belt’s 50 mm', () => {
    const notInTheLibrary = faults.find(fault => fault.id === 'loose:harness')!.repair.spares.filter(spare => spare.kind === 'other');
    expect(notInTheLibrary.map(spare => spare.name)).toEqual([
      '25 mm side-release buckle for the chest strap (not in the parts library)',
      '50 mm side-release buckle for the waist belt (not in the parts library)',
    ]);
  });

  it('reads the stall from the stepper’s rated current of 2.8 A a phase, its library entry', () => {
    expect(faults.find(fault => fault.id === 'motor-stall:elbow')!.reading).toMatchObject({ limit: '2.8 A for 2 s' });
  });

  // The goal: "on a stop or a power loss the arm holds and then lowers to the wearer's side at a slow set speed, with its
  // source, and never drops".
  it('keeps enough in the hold-up bank, at the end of its cells’ life, to hold the arm and lower it from its highest limit with the supply lost', () => {
    // Both phases of both 2.8 A steppers through 0.92 Ω: 4 × 2.8² × 0.92 = 28.8512 W, and 2 W for the controller. Held 2 s,
    // then the shoulder's 142° down at 10° a second, 14.2 s: 30.8512 × 16.2 = 499.78944 J. 13 cells of 60 F keeping 70% are
    // 3.23 F, from 8 × 3.0 − 1 = 23 V to the DRV8825's 8.2 V: ½ × 42 / 13 × (23² − 8.2²) = 745.92 J.
    expect(holdUpOf(design)).toEqual({ watts: expect.closeTo(30.8512, 6), seconds: expect.closeTo(16.2, 6), needJ: expect.closeTo(499.78944, 6), heldJ: expect.closeTo(745.92, 6), fromV: 23, toV: 8.2 });
  });

  it('warns at a joint past the limit the clinician set', () => {
    const set = faultsOf({ design, limits: { shoulderDeg: 100, elbowDeg: 120 } });
    expect(set.find(fault => fault.id === 'joint-range:shoulder')!.reading).toMatchObject({ limit: '100°', happened: '105°' });
    expect(set.find(fault => fault.id === 'joint-range:elbow')!.reading).toMatchObject({ limit: '120°', happened: '125°' });
  });
});

describe('what the wearer sees and hears', () => {
  it('flashes red fast for a stop, yellow slowly for a warning and steady yellow for service, with 10, 3 and 1 buzzes', () => {
    // ISO 9703-1, Table 1: high priority 1.4 to 2.8 Hz red, medium 0.4 to 0.8 Hz yellow, low steady yellow; IEC 60601-1-8's
    // bursts of 10, 3 and 1 pulses.
    expect(SEVERITY.stop.light.colour).toBe('red');
    expect(SEVERITY.stop.light.flashHz).toBeGreaterThanOrEqual(1.4);
    expect(SEVERITY.stop.light.flashHz).toBeLessThanOrEqual(2.8);
    expect(SEVERITY.warning.light.colour).toBe('yellow');
    expect(SEVERITY.warning.light.flashHz).toBeGreaterThanOrEqual(0.4);
    expect(SEVERITY.warning.light.flashHz).toBeLessThanOrEqual(0.8);
    expect(SEVERITY.service.light).toEqual({ colour: 'yellow', flashHz: null });
    expect([SEVERITY.stop.pulses, SEVERITY.warning.pulses, SEVERITY.service.pulses]).toEqual([10, 3, 1]);
  });
});
