/* The shift timeline as drawn: marks that overlap in time each keep a row of their own. */
import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation } from '../sim';
import { ShiftTimeline } from './ShiftTimeline';

describe('the shift timeline as drawn', () => {
  // Intent: every mark on the timeline can be seen and picked, so marks that overlap in time go to rows of their own.
  // At 07:52 the bumper moulding cell and press line A jammed 32 s apart, each cleared in about 5 min: their work
  // orders overlap, and so do their alarms.
  it('gives marks that overlap in time rows of their own', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 3 * 3600);
    const { getByRole } = render(<ShiftTimeline sim={sim} role="team-leader" selected={null} onStation={() => undefined} onOrder={() => undefined} />);
    const rows = (lane: string) => within(getByRole('group', { name: lane })).getAllByRole('button')
      .map(button => [button.getAttribute('aria-label')!.split(' ')[0], button.parentElement!.style.getPropertyValue('--plant-row')]);
    expect(rows('Repairs')).toEqual([['WO-0001', '0'], ['WO-0002', '0'], ['WO-0003', '0'], ['WO-0004', '1'], ['WO-0005', '0']]);
    expect(rows('Alarms')).toEqual([['A-0001', '0'], ['A-0002', '0'], ['A-0003', '0'], ['A-0004', '1'], ['A-0005', '0']]);
  });
});
