/* The dish soap plant's process flow drawing: the soap's way from a bulk tank to the warehouse is drawn in the order
 * the plant moves it, and at the first quality hold the drawing shows where the batch waits and who it waits for.
 * That the drawing leaves no machine out is the definition check's, which plant.test.ts runs on this plant. */
import { describe, expect, it } from 'vitest';
import { contents, createSimulation, ROLES, runUntil, stackLight, type FlowSymbol, type StationDef } from '../../sim';
import { dishSoapPlant } from './index';

const drawing = dishSoapPlant.flowsheet!;
const drawn = (id: string): FlowSymbol => drawing.symbols.find(candidate => candidate.id === id)!;
const stationsOf = (symbol: FlowSymbol | undefined): StationDef[] =>
  (symbol?.stations ?? []).map(id => dishSoapPlant.stations.find(station => station.id === id)!);

describe('the dish soap plant drawn as a process flow', () => {
  // Intent (this step): the process flow from tank farm to pallet. The acid's way to the filler is the plant's
  // spine: storage, dosing, reactor, mixer, filter, deaerator, holding tanks, filler.
  it('joins the LABSA tank to the filler by pipes, machine by machine', () => {
    const route = ['tk-112', 'wd-301', 'r-311', 'p-312', 'm-321', 'p-322', 'f-331', 'da-341', 'tk-361', 'p-361', 'fl-403'];
    const legs = route.slice(1).map((to, index) => `${route[index]} to ${to}`);
    const piped = new Set(drawing.pipes.map(pipe => `${pipe.from} to ${pipe.to}`));
    expect(legs.filter(leg => !piped.has(leg))).toEqual([]);
  });

  // Intent: the same, for the packaging line: its machines stand left to right in the order a bottle passes them,
  // and each stretch of conveyor lies between the machine that fills it and the machine that empties it.
  it('sets the packaging line out in the order a bottle passes it, each conveyor between its two machines', () => {
    const lineY = drawn('fl-403').y;
    const machines = drawing.symbols.filter(symbol => symbol.y === lineY && symbol.shape !== 'conveyor').sort((a, b) => a.x - b.x);
    expect(machines.map(symbol => symbol.id)).toEqual([
      'un-401', 'ar-402', 'fl-403', 'cp-404', 'lb-405', 'cd-406', 'cw-407', 'vi-408', 'pk-411', 'cs-412', 'pz-413', 'sw-414', 'pl-415',
    ]);
    const belts = drawing.symbols.filter(symbol => symbol.shape === 'conveyor' && symbol.w > symbol.h);
    expect(belts).toHaveLength(11);
    const misplaced = belts.filter(belt => {
      const before = stationsOf(machines.find(symbol => symbol.x + symbol.w === belt.x));
      const after = stationsOf(machines.find(symbol => symbol.x === belt.x + belt.w));
      return !before.some(station => station.output.buffer === belt.buffer) || !after.some(station => station.inputs.some(input => input.buffer === belt.buffer));
    });
    expect(misplaced.map(belt => belt.id)).toEqual([]);
  });

  // Intent (this step): every machine and its stack light, and tank levels as the simulation runs. With quality
  // played by a person, seed 7 holds the first batch at 09:05, three hours and five minutes into the shift: the
  // 9,960 kg the transfer made waits on the holding tanks, and the transfer's machines ask for a person. The filler
  // feed pump is locked out by then for the bearings its vibration warned of (docs/dish-soap-plant.md, "The shift's
  // wear"), so its lamp is red, the tanks it draws from are not run low, and the filler behind it is starved.
  it('shows the first held batch waiting on the holding tanks, blue at the transfer, red at the feed pump in repair and amber at the filler', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 7, simulated: ROLES.filter(role => role !== 'quality') });
    runUntil(sim, current => current.stations.transfer.status === 'held', dishSoapPlant.shiftSeconds);
    expect(sim.now).toBe(3 * 3600 + 5 * 60);

    for (const id of ['p-322', 'f-331', 'da-341']) {
      expect(stackLight(sim, drawn(id))).toEqual({ lamp: 'blue', state: 'held for quality', says: 'held for quality', warning: false });
    }
    expect(contents(sim, drawn('tk-361'))).toMatchObject({ arriving: 9960 });
    expect(stackLight(sim, drawn('tk-361'))).toEqual({ lamp: 'green', state: 'in service', says: 'in service', warning: false });
    expect(stackLight(sim, drawn('p-361'))).toEqual({ lamp: 'red', state: 'in repair', says: 'in repair', warning: false });
    expect(stackLight(sim, drawn('fl-403'))).toEqual({ lamp: 'amber', state: 'starved', says: 'starved', warning: false });
    expect(stackLight(sim, drawn('plc-801'))).toEqual({ lamp: null, state: 'not simulated', says: 'not simulated', warning: false });
  }, 30_000);
});
