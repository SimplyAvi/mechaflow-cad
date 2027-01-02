/* The suit in use card, without a workspace or a body (docs/suit-standard.md, "The suit in use"). Intent, from the ask
 * that one suit serve one arm, two arms, legs and the whole body, and the approved screen: the card lists the stops for
 * what is worn, a stop is tried from it, each role is told what it may not do, and a suit with nothing powered has no stop
 * button. What a session does is monitor.test.ts's; the whole path in the app is the gate's suit-in-use journey. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { METRIC } from '../units/units';
import { LEGS, WHOLE, suitOf } from './fixtures';
import { SuitInUseBar, useSuitInUse } from './SuitInUseBar';
import type { SuitDesign } from './standard';

afterEach(cleanup);

const whole = suitOf(WHOLE), legs = suitOf(LEGS);

function Shown({ design }: { design: SuitDesign }) {
  const inUse = useSuitInUse(design, 0, true);
  return inUse && <SuitInUseBar inUse={inUse} units={METRIC} reducedMotion onClose={() => undefined} />;
}
const card = () => screen.getByRole('region', { name: 'Suit in use' });
const actions = () => within(within(card()).getByRole('group', { name: 'The suit' }));
const stops = () => within(within(card()).getByRole('region', { name: 'Where the stops are' })).getAllByRole('listitem');

describe('the suit in use card', () => {
  it('lists a whole-body suit’s five stops in order, the chin pad first, and stops by it when the wearer presses the stop', () => {
    render(<Shown design={whole} />);
    expect(stops().map(item => item.querySelector('b')!.textContent)).toEqual(['Chin pad at the collar', 'Belt button', 'Push against an arm for 2 s', 'Stop in the app', 'Pull-tabs on the cords']);
    expect(card().dataset.light).toBe('green');
    fireEvent.click(actions().getByRole('button', { name: 'Press the stop' }));
    expect(card().dataset.stoppedBy).toBe('chin-pad');
    expect(card().dataset.light).toBe('red');
    expect(card().querySelector('.suit-in-use-stopped')!.textContent).toBe('Stopped by the chin pad at the collar.');
  });

  it('refuses the wearer of a whole-body suit the reset, saying who may, and the helper the chin pad', () => {
    render(<Shown design={whole} />);
    fireEvent.click(actions().getByRole('button', { name: 'Press the stop' }));
    fireEvent.click(actions().getByRole('button', { name: 'Reset stop' }));
    const said = () => card().querySelector<HTMLElement>('.in-use-said')!;
    expect(said().dataset.outcome).toBe('refused');
    expect(said().textContent).toBe('A helper or a technician may reset the stop: with both arms in modules the wearer has no hand for it.');
    fireEvent.click(within(card()).getByRole('button', { name: 'Helper' }));
    expect(actions().getByRole('button', { name: 'Stop' })).toBeTruthy();
    fireEvent.click(within(stops()[0]!).getByRole('button'));
    expect(said().textContent).toBe('The chin pad is the wearer’s own.');
  });

  it('gives a suit with nothing powered no stop button: the pull-tabs are its one stop, on the monitor’s coin cell', () => {
    render(<Shown design={legs} />);
    expect(actions().getAllByRole('button').map(button => button.textContent)).toEqual(['Pull the tabs', 'Slide to Steady', 'Hook back on', 'Take it off', 'Put it back on', 'Make a fault']);
    expect(within(card()).getByRole('button', { name: 'Stand up' })).toBeVisible();
    expect(stops().map(item => item.querySelector('b')!.textContent)).toEqual(['Pull-tabs on the cords']);
    expect(within(card()).getByText(/^No motor anywhere in this suit, so nothing needs a stop button\./)).toBeTruthy();
    expect(card().dataset.phase).toBe('unpowered');
    fireEvent.click(within(stops()[0]!).getByRole('button'));
    expect(card().dataset.cords).toBe('let-go');
    expect(card().dataset.openAlerts).toBe('let-go');
  });

  it('keeps both failures visible as the wearer previews standing and sitting with reduced motion', () => {
    render(<Shown design={whole} />);
    const shown = (text: string) => within(card()).getByText(text, { exact: true });
    const notes = () => within(card()).getAllByRole('note').map(note => note.textContent);
    expect(shown('Seated')).toBeVisible();
    expect(notes()).toEqual([
      'Standing check failed. The animation does not show that this wearer can stand in this suit.',
      'Chin pad check failed. Looking down or a pillow can press it by accident.',
    ]);
    fireEvent.click(within(card()).getByRole('button', { name: 'Stand up' }));
    expect(shown('Standing')).toBeVisible();
    expect(notes()[0]).toMatch(/^Standing check failed/);
    fireEvent.click(within(card()).getByRole('button', { name: 'Sit down' }));
    expect(shown('Seated')).toBeVisible();
  });

  it('offers every alert the suit can raise in one list, by severity, and raises the one picked', () => {
    render(<Shown design={whole} />);
    fireEvent.click(actions().getByRole('button', { name: 'Make a fault' }));
    const which = within(card()).getByRole('combobox');
    // Twelve of an arm's own faults for each of two arms, four the arms share, eight of the leg cords', and the app's link.
    expect(which.querySelectorAll('option')).toHaveLength(2 * 12 + 4 + 8 + 1);
    expect([...which.querySelectorAll('optgroup')].map(group => group.label)).toEqual(['Stop', 'Warning', 'Service']);
    fireEvent.change(which, { target: { value: 'left:cable-fraying:elbow' } });
    fireEvent.click(within(card()).getByRole('button', { name: 'Make it happen' }));
    expect(card().dataset.openAlerts).toBe('left:cable-fraying:elbow');
    expect(within(within(card()).getByRole('region', { name: 'Alerts' })).getByText(/Left arm module · from AS-1/)).toBeTruthy();
  });
});
