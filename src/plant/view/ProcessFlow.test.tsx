/* The process flow drawing as a person sees and uses it, on the lemonade plant of src/test/lemonadePlant.ts. The
 * states it is drawn in are the ones the layer's own tests work out (../sim/flowsheet.test.ts). */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lemonadeShift } from '../../test/lemonadePlant';
import { advance, perform, type Simulation } from '../sim';
import { ProcessFlow } from './ProcessFlow';

const draw = (sim: Simulation, playing = false) => {
  const onOpen = vi.fn();
  const view = render(<ProcessFlow sim={sim} playing={playing} selected={null} onOpen={onOpen} />);
  const drawing = screen.getByRole('group', { name: 'Lemonade blending process flow drawing' });
  const symbol = (name: string | RegExp) => within(drawing).getByRole('button', { name });
  const redraw = (next: boolean) => view.rerender(<ProcessFlow sim={sim} playing={next} selected={null} onOpen={onOpen} />);
  return { drawing, symbol, onOpen, redraw };
};

/** A symbol's stack light, top to bottom: the lit lamp by its colour, the others dark. */
const lampsOf = (symbol: HTMLElement): string[] =>
  [...symbol.querySelectorAll('.plant-lamp rect')].map(lamp => [...lamp.classList].find(name => name.startsWith('lamp-'))?.slice(5) ?? 'dark');

const pipe = (drawing: HTMLElement, id: string): Element => drawing.querySelector(`[data-pipe="${id}"]`)!;

describe('the process flow drawing', () => {
  // Intent (requirement 4): a stack light per machine, one lamp lit: red at the top, then blue, amber and green. The
  // design asks that colour never stands alone, so the lamp's place, a badge and the machine's name say it too.
  it('lights one lamp of each machine\'s stack light in its own place and says the state in words', () => {
    const sim = lemonadeShift();
    // The first batch is pumped over by 1,800 s and waits for quality; the filling line still has nothing to fill.
    advance(sim, 1801);
    const { symbol } = draw(sim);
    const pump = symbol('P-11 Transfer pump: held for quality');
    expect(lampsOf(pump)).toEqual(['dark', 'blue', 'dark', 'dark']);
    expect(pump.querySelector('.plant-flowsymbol-badge')).not.toBeNull();
    const line = symbol('L-30 Drum filling line: Drum filler is starved');
    expect(lampsOf(line)).toEqual(['dark', 'dark', 'amber', 'dark']);
    expect(line.querySelector('.plant-flowsymbol-badge')).toBeNull();
    expect(lampsOf(symbol('EL-1 Electrical supply: not simulated'))).toEqual(['dark', 'dark', 'dark', 'dark']);
  });

  // Intent (this step): tank levels move as the simulation runs. The holding tank is 60 units tall with 1.5 units of
  // wall at each end, so 1,800 kg of its 5,000 kg stand 0.36 x 57 = 20.52 units high.
  it('fills a tank to its level, and draws a batch that waits for its release apart from it', () => {
    const sim = lemonadeShift();
    advance(sim, 1801);
    const { symbol, redraw } = draw(sim);
    const waiting = symbol('TK-20 Holding tank: low: Drum filler waits for it, 0% full');
    expect(waiting.querySelector('.plant-shape-level')).toBeNull();
    // The 2,000 kg batch is 0.4 of the tank: 0.4 x 57 = 22.8 units.
    expect(Number(waiting.querySelector('.plant-shape-arriving')!.getAttribute('height'))).toBeCloseTo(22.8, 6);

    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    redraw(false);
    const released = symbol('TK-20 Holding tank: in service, 36% full');
    expect(released.querySelector('.plant-shape-arriving')).toBeNull();
    expect(Number(released.querySelector('.plant-shape-level')!.getAttribute('height'))).toBeCloseTo(20.52, 6);
  });

  // Intent (this step): flows move as the simulation runs. At 10 s the vessel is charging water and no syrup yet,
  // and the lines run only while the shift's clock does.
  it('marks a pipe as moving while its station moves what it carries, and runs it only while the clock plays', () => {
    const sim = lemonadeShift();
    advance(sim, 10);
    const { drawing, redraw } = draw(sim);
    expect(pipe(drawing, 'water-in')).toHaveClass('is-moving');
    expect(pipe(drawing, 'syrup-in')).not.toHaveClass('is-moving');
    expect(drawing).not.toHaveClass('is-playing');
    redraw(true);
    expect(drawing).toHaveClass('is-playing');
  });

  // Intent (this step): the batch and its phase. At 600 s the first batch is in its second phase of four.
  it('writes the batch and the phase it has reached under the vessel that makes it', () => {
    const sim = lemonadeShift();
    advance(sim, 600);
    const { symbol } = draw(sim);
    const vessel = symbol(/^V-10 Mixing vessel: working/);
    expect([...vessel.querySelectorAll('.plant-flowsymbol-note')].map(note => note.textContent)).toEqual(['Batch 1, phase 2 of 4', 'Dose syrup']);
    expect(symbol('P-11 Transfer pump: starved').querySelectorAll('.plant-flowsymbol-note')).toHaveLength(0);
  });

  // Intent (this step): each machine opens its data sheet, by the mouse or by the keyboard.
  it('opens a machine by a click, by Enter and by Space', () => {
    const sim = lemonadeShift();
    advance(sim, 10);
    const { symbol, onOpen } = draw(sim);
    fireEvent.click(symbol('TK-2 Syrup tank: in service, 100% full'));
    fireEvent.keyDown(symbol('P-11 Transfer pump: starved'), { key: 'Enter' });
    fireEvent.keyDown(symbol('CV-31 Drum conveyor: idle'), { key: ' ' });
    fireEvent.keyDown(symbol('EL-1 Electrical supply: not simulated'), { key: 'Tab' });
    expect(onOpen.mock.calls).toEqual([['syrup'], ['pump'], ['belt']]);
  });

  // Intent (this step: words on screen that say what the view is for; the design's rule that the drawing writes no
  // state words): a machine that waits for material or room is outlined dashed, one that runs with a maintenance
  // warning in amber, and the legend says what the dashes mean. The line is starved until the first batch is released
  // at 1,801 s; by 1,900 s its labeller has worn past its warning limit (../sim/flowsheet.test.ts).
  it('outlines a waiting machine dashed and a warned one in amber, and says in the legend what the dashes mean', () => {
    const sim = lemonadeShift();
    advance(sim, 1801);
    const { symbol, redraw } = draw(sim);
    expect(symbol('L-30 Drum filling line: Drum filler is starved')).toHaveClass('is-waiting');
    const legend = within(screen.getByRole('list', { name: 'How to read the drawing' })).getAllByRole('listitem').map(item => item.textContent);
    expect(legend).toContain('Dashed outline: waiting for material or room.');
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    advance(sim, 1900);
    redraw(false);
    expect(symbol('L-30 Drum filling line: Drum labeller is working, with a maintenance warning')).toHaveClass('is-warned');
  });

  // Intent (this step): the flow ends at the plant's output. A drum that has left is in no buffer any more, so the
  // drawing counts what the simulation finished: the first drum is labelled by 1,891 s and the second by 1,951 s.
  it('counts the units that have left the plant where the flow ends', () => {
    const sim = lemonadeShift();
    advance(sim, 1801);
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    advance(sim, 1900);
    const { drawing, redraw } = draw(sim);
    expect(within(drawing).getByRole('img', { name: '1 drum finished' })).toBeInTheDocument();
    advance(sim, 2000);
    redraw(false);
    expect(within(drawing).getByRole('img', { name: '2 drums finished' })).toBeInTheDocument();
  });
});
