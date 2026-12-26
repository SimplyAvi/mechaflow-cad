/* The batches under way, as the strip under the drawing says them, on the lemonade plant of
 * src/test/lemonadePlant.ts, whose drawing follows the mixing vessel's batches. */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { lemonadeShift } from '../../test/lemonadePlant';
import { advance, type Simulation } from '../sim';
import { BatchStrip } from './BatchStrip';

const linesAt = (sim: Simulation): string[] => {
  render(<BatchStrip sim={sim} />);
  const [card] = within(screen.getByRole('list', { name: 'Batches' })).getAllByRole('listitem');
  return [...card.children].map(line => line.textContent ?? '');
};

describe('the batch strip', () => {
  // Intent (this step): the batch and its phase. 600 s into a 1,200 s batch the vessel is dosing, half way through.
  it('names the batch, its phase and how far it has got', () => {
    const sim = lemonadeShift();
    advance(sim, 600);
    expect(linesAt(sim)).toEqual(['Mixing vessel', 'Dose syrup', 'Batch 1, phase 2 of 4', '']);
    expect(screen.getByRole('progressbar', { name: 'Mixing vessel batch progress' })).toHaveAttribute('aria-valuenow', '50');
  });

  // Intent: the same, for a batch that waits. With 300 kg of syrup the fourth 100 kg dose, at 750 s, finds the tank
  // empty; the strip says what the phase waits for where its progress was.
  it('says what a waiting phase waits for', () => {
    const sim = lemonadeShift(300);
    advance(sim, 760);
    expect(linesAt(sim)).toEqual(['Mixing vessel', 'Dose syrup', 'Batch 1, phase 2 of 4', ' Waits for Syrup tank']);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  // Intent: the same, between batches. The second batch is made at 2,400 s, 06:40 on a shift that starts at 06:00,
  // and cannot leave the vessel while the first still waits for quality in the pump's hold.
  it('says why the vessel stands between batches and which batch it made last', () => {
    const sim = lemonadeShift();
    advance(sim, 2500);
    expect(linesAt(sim)).toEqual(['Mixing vessel', 'Waits for what it made to leave', 'Last made: batch 2, at 06:40']);
  });
});
