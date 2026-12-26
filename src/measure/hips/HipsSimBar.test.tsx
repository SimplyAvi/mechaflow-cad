/* The overseer's tablet for the hip assist, as each role uses it. The captain asked for human-in-the-loop controls: how a
 * person sees a fault, stops it, repairs it and oversees it. The standard's roles say who may do what. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WEARERS, hipsDesign } from './design';
import type { HipsBody } from './HipsLayer';
import { HipsSimBar } from './HipsSimBar';
import { play, scenariosOf } from './scenarios';
import { openAlerts } from './useHipsRun';

afterEach(cleanup);

const design = hipsDesign(WEARERS[1]);

/** The tablet at the end of the drill where the left cord breaks, its alert open. */
function tablet(body: HipsBody = 'shown') {
  const played = play(design, 'drill-cord-off'), shown = played.frames.at(-1)!;
  const onPress = vi.fn();
  render(<HipsSimBar scenarios={scenariosOf(design)} played={played} shown={shown} seconds={shown.t} playing={false} open={openAlerts(shown)} body={body}
    reducedMotion={false} seeThrough={false} onSeeThrough={() => {}} onChoose={() => {}} onPlay={() => {}} onSeek={() => {}} onPress={onPress} onClose={() => {}} />);
  return onPress;
}
const pressedBy = (role: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Pressed by' }), { target: { value: role } });
const enabled = () => ['Slide to Steady', 'Pull the tabs', 'Hook the cords on', 'Sign off the repair']
  .filter(name => !(screen.getByRole('button', { name }) as HTMLButtonElement).disabled);

describe('the overseer’s tablet', () => {
  // A fixed bug: anyone at the tablet could sign off a repair, though the standard's roles leave that to a technician.
  it('lets each role make only its own presses', () => {
    tablet();
    expect(enabled()).toEqual(['Slide to Steady', 'Pull the tabs']);
    expect(screen.getByText('Only a technician signs off a repair.')).toBeTruthy();
    pressedBy('Overseer');
    expect(enabled()).toEqual(['Pull the tabs']);
    pressedBy('Clinician');
    expect(enabled()).toEqual([]);
    expect(screen.getByText('The clinician presses nothing on the tablet.')).toBeTruthy();
    pressedBy('Technician');
    expect(enabled()).toEqual(['Sign off the repair']);
    expect(screen.queryByText('Only a technician signs off a repair.')).toBeNull();
  });

  it('signs off the repair when a technician presses it', () => {
    const onPress = tablet();
    pressedBy('Technician');
    fireEvent.click(screen.getByRole('button', { name: 'Sign off the repair' }));
    expect(onPress).toHaveBeenCalledWith('repaired');
  });

  // A fixed bug: when the lifelike body did not load, the suit hung in the air and nothing said why.
  it('says when the wearer’s body could not be loaded', () => {
    tablet('failed');
    expect(screen.getByRole('alert').textContent).toContain('The lifelike body could not be loaded, so the wearer and the suit are not drawn.');
  });
});
