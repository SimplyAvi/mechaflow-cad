/* A machine's data sheet as it opens from the drawing, on the lemonade plant of src/test/lemonadePlant.ts. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lemonadeShift } from '../../test/lemonadePlant';
import { advance, type Simulation } from '../sim';
import { MachineSheet } from './MachineSheet';

const open = (sim: Simulation, symbol: string) => {
  const onStation = vi.fn();
  const { container } = render(<MachineSheet sim={sim} symbol={symbol} onStation={onStation} onClose={() => undefined} />);
  const now = Object.fromEntries([...container.querySelectorAll('.plant-facts > div')].map(fact => [fact.querySelector('dt')!.textContent, fact.querySelector('dd')!.textContent]));
  return { now, onStation };
};

describe('a machine\'s data sheet', () => {
  // Intent (this step): each machine opens its data sheet with a drawing of it, and the sheet says what the machine
  // is doing now. At 1,801 s the first 2,000 kg batch is in the 5,000 kg holding tank and not yet released.
  it('draws the machine and says its light, what it holds and what is on its way into it', () => {
    const sim = lemonadeShift();
    advance(sim, 1801);
    const { now } = open(sim, 'holding');
    expect(screen.getByRole('heading', { level: 2, name: 'TK-20 Holding tank' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Drawing of TK-20 Holding tank' })).toBeInTheDocument();
    expect(now).toEqual({
      'Stack light': 'Amber: needs attention', State: 'Low: Drum filler waits for it', Holds: '0 of 5,000 kg (0%)', 'On its way in': '2,000 kg',
    });
  });

  // Intent (this step): the batch and its phase. At 600 s the vessel's first batch is in its second phase of four.
  it('names the batch a vessel is making and its phase', () => {
    const sim = lemonadeShift();
    advance(sim, 600);
    expect(open(sim, 'vessel').now['Batch 1']).toBe('Phase 2 of 4: Dose syrup');
  });

  // Intent (design, "what every machine shows"): a machine the simulation does not run still has its data sheet, and
  // says why it has no state of its own.
  it('says why a machine the simulation does not run has no state', () => {
    const { now } = open(lemonadeShift(), 'supply');
    expect(now).toEqual({ 'Stack light': 'Dark', State: 'Not simulated' });
    const place = screen.getByRole('region', { name: 'In the simulation' });
    expect(place).toHaveTextContent('Its energy is metered at each station; no material passes through it.');
    expect(within(place).queryByRole('button')).toBeNull();
  });

  // Intent (this step): the sheet leads on to the machine's station, where its controls, wear signals and checks are.
  it('opens each station the machine works at', () => {
    const { onStation } = open(lemonadeShift(), 'line');
    const place = screen.getByRole('region', { name: 'In the simulation' });
    expect(within(place).getAllByRole('button').map(button => button.textContent)).toEqual(['Open Drum filler', 'Open Drum labeller']);
    fireEvent.click(within(place).getByRole('button', { name: 'Open Drum labeller' }));
    expect(onStation.mock.calls).toEqual([['labeller']]);
  });
});
