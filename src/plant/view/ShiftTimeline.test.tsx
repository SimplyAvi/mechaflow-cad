/* The shift timeline as drawn: where each mark sits and how long it runs, the rows of marks that overlap in time, and
 * the look of each stretch of a work order with the key that names it. */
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
/** A percentage of the track, to two places. */
const percent = (value: string) => Math.round(Number.parseFloat(value) * 100) / 100;

describe('the shift timeline as drawn', () => {
  // Intent: each mark sits at its time and runs for its length against the shift's 8 hours (28,800 s), and the line
  // at now sits at now. At 06:30, 1,800 s in, the framing station's stop and its work order have run from 06:12 (720 s)
  // to now, the work order in four stretches: 60 s for the team leader to send Sam Ortiz, 240 s for him to walk there,
  // 120 s to lock out and the repair under way since. By 09:00 the stop has ended at 06:48 (2,920 s).
  it('draws each mark at its time and for its length, and the line at now', () => {
    const early = draw(shiftAt(1800));
    expect(percent(early.container.querySelector<HTMLElement>('.plant-timeline-body')!.style.getPropertyValue('--plant-now'))).toBe(6.25);
    const stop = within(early.getByRole('group', { name: 'Body shop' })).getByRole('button', { name: /^Framing station / }).parentElement!;
    expect([percent(stop.style.left), percent(stop.style.width)]).toEqual([2.5, 3.75]);
    const order = within(early.getByRole('group', { name: 'Repairs' })).getByRole('button', { name: /^WO-0001 / });
    expect([percent(order.parentElement!.style.left), percent(order.parentElement!.style.width)]).toEqual([2.5, 3.75]);
    expect([...order.querySelectorAll('span')].map(part => [percent(part.style.left), percent(part.style.width)]))
      .toEqual([[0, 5.56], [5.56, 22.22], [27.78, 11.11], [38.89, 61.11]]);
    early.unmount();

    const later = draw(shiftAt(3 * 3600));
    const ended = within(later.getByRole('group', { name: 'Body shop' })).getByRole('button', { name: /^Framing station / }).parentElement!;
    expect([percent(ended.style.left), percent(ended.style.width)]).toEqual([2.5, 7.64]);
  });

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
