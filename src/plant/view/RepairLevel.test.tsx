/* What the repair level says about the step under way: whose turn it is, or that it waits on something else. */
import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { createSimulation, perform, runUntil, type Simulation, type WorkOrder } from '../sim';
import { RepairLevel } from './RepairLevel';

/** The step under way as the repair level writes it: its line in the Steps list, and in the relay's lit box what a
 * screen reader hears after the step's name and what the box shows under it. */
const underWay = (sim: Simulation, order: WorkOrder): { step: string; heard: string; shown: string } => {
  const { getByRole, unmount } = render(<RepairLevel sim={sim} order={order} person="priya" onAct={() => undefined} />);
  const step = within(getByRole('region', { name: 'Steps' })).getAllByRole('listitem').find(item => item.getAttribute('aria-current') === 'step')!;
  const box = within(getByRole('list', { name: `Who takes each step of ${order.id}` })).getAllByRole('listitem').find(item => item.getAttribute('aria-current') === 'step')!;
  const [heard, shown] = [...box.querySelectorAll('span')].map(span => span.textContent!);
  const words = { step: step.querySelector('p')!.textContent!, heard, shown };
  unmount();
  return words;
};

describe('the repair level', () => {
  // Intent: the relay shows whose turn it is (the plant screen's repair level). Fault found beside the words for a
  // repair held by another technician's lock: the lit step read "Now: Sam Ortiz" while Sam could do nothing until
  // Grace Kim's lock came off. Two repairs at the Respot line: Sam changes the electrode caps the wear warning asked
  // for, and Grace the gun servo drilled to fail, each under their own lock.
  it('names whose turn it is while someone is at work on the step, and says it waits while another lock holds it', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    const [caps, servo] = sim.workOrders;
    const at = (order: WorkOrder) => ({ station: 'respot', workOrder: order.id });
    expect(perform(sim, 'priya', 'dispatch', { ...at(caps), technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { ...at(servo), technician: 'grace' }).ok).toBe(true);
    expect(runUntil(sim, () => caps.state === 'on-site' && servo.state === 'on-site', sim.now + 900)).toBe(true);
    expect(perform(sim, 'sam', 'lock', at(caps)).ok).toBe(true);
    expect(perform(sim, 'grace', 'lock', at(servo)).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', at(caps)).ok).toBe(true);
    expect(underWay(sim, caps)).toEqual({ step: 'Repaired Maintenance technician · Now: Sam Ortiz', heard: ': Maintenance technician, under way', shown: 'now' });

    expect(runUntil(sim, () => caps.state === 'repaired', sim.now + 3600)).toBe(true);
    expect(perform(sim, 'sam', 'unlock', at(caps)).ok).toBe(true);
    expect(sim.stations.respot.locks.map(lock => lock.person)).toEqual(['grace']);
    // Which step is under way then is the words' to say (words.ts); whichever it is, it waits for Grace's lock.
    const held = underWay(sim, caps);
    expect(held.step).toMatch(/ · Waiting, then Sam Ortiz$/);
    expect([held.heard, held.shown]).toEqual([': Maintenance technician, waiting', 'waiting']);
  });
});
