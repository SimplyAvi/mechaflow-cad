/* The overseer's tablet for the hip assist, as each role uses it. The captain asked for human-in-the-loop controls: how a
 * person sees a fault, stops it, repairs it and oversees it. The standard's roles say who may do what. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { METRIC, US_CUSTOMARY, type Units } from '../../units/units';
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
    units={METRIC} reducedMotion={false} seeThrough={false} onSeeThrough={() => {}} onChoose={() => {}} onPlay={() => {}} onSeek={() => {}} onPress={onPress} onClose={() => {}} />);
  return onPress;
}
const pressedBy = (role: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Pressed by' }), { target: { value: role } });
const enabled = () => ['Slide to Steady', 'Pull the tabs', 'Hook the cords on', 'Sign off the repair']
  .filter(name => !(screen.getByRole('button', { name }) as HTMLButtonElement).disabled);

describe('the overseer’s tablet', () => {
  // The standard's roles leave a repair's sign-off to a technician, so the tablet gives each role only its own presses.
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

  // Asked: in a US customary project the tablet reads each cord's pull, and the stand-up's peak pull in its words, in
  // pounds-force, as the hip checks beside it do: rounded to the newton, as in metric, then 4.4482216152605 N to the lbf.
  it('reads each cord’s pull and the scenario’s peak pull in the project’s units', () => {
    const played = play(design, 'stand-up'), shown = played.frames.find(frame => frame.t >= 2)!;
    const read = (units: Units) => {
      render(<HipsSimBar scenarios={scenariosOf(design)} played={played} shown={shown} seconds={shown.t} playing={false} open={openAlerts(shown)} body="shown"
        units={units} reducedMotion={false} seeThrough={false} onSeeThrough={() => {}} onChoose={() => {}} onPlay={() => {}} onSeek={() => {}} onPress={() => {}} onClose={() => {}} />);
      const cords = screen.getAllByRole('definition').slice(0, 2).map(item => item.textContent);
      const peak = screen.getByText(/the cords give back the lean’s stretch, up to /).textContent;
      cleanup();
      return { cords, peak };
    };
    const newtons = shown.tension.map(Math.round), peak = Math.round(design.pulls.peak);
    expect(Math.min(...newtons), 'both cords pull as the wearer rises').toBeGreaterThan(0);
    const metric = read(METRIC);
    expect(metric.cords).toEqual(newtons.map(pull => expect.stringMatching(new RegExp(`^\\w[^,]*, ${pull} N$`))));
    expect(metric.peak).toContain(`up to ${peak} N,`);
    const us = read(US_CUSTOMARY);
    const pounds = us.cords.map(text => /^\w[^,]*, ([\d.]+) lbf$/.exec(text ?? ''));
    pounds.forEach((match, i) => expect(Number(match?.[1])).toBeCloseTo(newtons[i]! / 4.4482216152605, 1));
    expect(Number(/up to ([\d.]+) lbf,/.exec(us.peak ?? '')?.[1])).toBeCloseTo(peak / 4.4482216152605, 1);
  });

  // When the lifelike body does not load, the overseer must be told why the view shows no wearer.
  it('says when the wearer’s body could not be loaded', () => {
    tablet('failed');
    expect(screen.getByRole('alert').textContent).toContain('The lifelike body could not be loaded, so the wearer and the suit are not drawn.');
  });
});
