/* The shift timeline as drawn: the rows of marks that overlap in time, and the look of each stretch of a work order
 * with the key that names it. */
import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, perform, runUntil, type Simulation } from '../sim';
import { ShiftTimeline } from './ShiftTimeline';

const draw = (sim: Simulation) =>
  render(<ShiftTimeline sim={sim} role="team-leader" selected={null} onStation={() => undefined} onOrder={() => undefined} />);
/** The seeded shift with the crew, this many seconds in. */
const shiftAt = (seconds: number) => {
  const sim = createSimulation(carPlant, { seed: 7 });
  advance(sim, seconds);
  return sim;
};

describe('the shift timeline as drawn', () => {
  // Intent: every mark on the timeline can be seen and picked, so marks that overlap in time go to rows of their own.
  // At 07:52 the bumper moulding cell and press line A jammed 32 s apart, each cleared in about 5 min: their work
  // orders overlap, and so do their alarms.
  it('gives marks that overlap in time rows of their own', () => {
    const { getByRole } = draw(shiftAt(3 * 3600));
    const rows = (lane: string) => within(getByRole('group', { name: lane })).getAllByRole('button')
      .map(button => [button.getAttribute('aria-label')!.split(' ')[0], button.parentElement!.style.getPropertyValue('--plant-row')]);
    expect(rows('Repairs')).toEqual([['WO-0001', '0'], ['WO-0002', '0'], ['WO-0003', '0'], ['WO-0004', '1'], ['WO-0005', '0']]);
    expect(rows('Alarms')).toEqual([['A-0001', '0'], ['A-0002', '0'], ['A-0003', '0'], ['A-0004', '1'], ['A-0005', '0']]);
  });

  // Intent: each stretch of a work order carries the look of the role that took the step it leads up to, and the key
  // names that look, whoever took it: anyone on the floor may open or shut a guard. The plant engineer opens the
  // jammed cell's guard a minute after it stops, an operator clears the jam, and a quality inspector shuts the guard
  // half a minute later; the reset is under way.
  it('shades each stretch of a work order by who took its step, and names each shade in the key', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.kind === 'jam'), 8 * 3600)).toBe(true);
    const jam = sim.workOrders.find(order => order.kind === 'jam')!;
    const at = { station: jam.station };
    advance(sim, sim.now + 60);
    expect(perform(sim, 'ken', 'open-guard', at).ok).toBe(true);
    expect(perform(sim, 'luis', 'clear-jam', at).ok).toBe(true);
    expect(runUntil(sim, () => jam.state === 'repaired', sim.now + 3600)).toBe(true);
    advance(sim, sim.now + 30);
    expect(perform(sim, 'tomas', 'close-guard', at).ok).toBe(true);
    advance(sim, sim.now + 20);

    const { getByRole } = draw(sim);
    const mark = within(getByRole('group', { name: 'Repairs' })).getByRole('button', { name: new RegExp(`^${jam.id} `) });
    expect([...mark.querySelectorAll('span')].map(part => part.className)).toEqual(['is-engineer', 'is-operator', 'is-quality', 'is-current']);
    expect(within(getByRole('list', { name: 'Repair steps' })).getAllByRole('listitem').map(item => [item.querySelector('span')!.className, item.textContent]))
      .toEqual([
        ['is-engineer', "The plant engineer's step"], ['is-operator', "An operator's step"], ['is-quality', "A quality inspector's step"],
        ['is-current', 'The step under way'],
      ]);
  });
});
