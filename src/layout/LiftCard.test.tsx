// The "What this arm can lift" card of the Layout panel: what it says for the study's arm, how it follows a load set for the motors, and
// what it says when there is nothing to work out.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sharedView } from '../library/view';
import { pounds } from '../library/lifting';
import { newAssembly } from '../precision/documents';
import { lightArm, poweredArm } from '../test/lightArm';
import { unitsFor } from '../units/units';
import { LiftReadoutCard } from './LiftCard';
import type { LoadContext } from './loads';

const context: LoadContext = { needs: new Map(), rebuilt: () => null, library: sharedView, safetyFactor: 2 };

afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Shows the card and lets its short wait for the drawing to settle pass. */
function show(props: Partial<React.ComponentProps<typeof LiftReadoutCard>> = {}) {
  vi.useFakeTimers();
  const onSetLoad = vi.fn();
  const view = render(<LiftReadoutCard assembly={poweredArm().assembly} context={context} units={unitsFor('metric')} locked={false} onSetLoad={onSetLoad} {...props} />);
  act(() => { vi.advanceTimersByTime(300); });
  return { ...view, onSetLoad };
}
const card = () => screen.getByRole('region', { name: 'What this arm can lift' });

describe('the lifting card', () => {
  it('shows what the arm lifts stretched out and with the elbow bent, which motor limits each, and the rating beside it', () => {
    show();
    const rows = within(card()).getAllByRole('listitem').filter(item => item.classList.contains('lift-pose'));
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toMatch(/Arm straight out26\.\d lb/);
    expect(rows[0]!.textContent).toContain('Limited by Shoulder');
    expect(rows[0]!.textContent).toContain('Rated 20 lb, short holds only');
    expect(rows[0]!.textContent).toContain('Covers the rating');
    expect(rows[1]!.textContent).toMatch(/Elbow bent14\.\d lb/);
    expect(rows[1]!.textContent).toContain('Limited by Shoulder');
    expect(rows[1]!.textContent).toContain('Short of the rating');
    expect(rows[1]!.textContent).toContain('Rated 25 lb, forearm level');
    expect(within(rows[1]!).getByRole('img', { name: /^Elbow bent: 14\.\d lb, against a rating of 25 lb$/ })).toBeVisible();
  });

  it('says the wearer’s back limits full reach, with the NIOSH figure at the hand’s distance', () => {
    show();
    expect(card().textContent).toContain('The wearer’s back, not the motors, limits full reach.');
    expect(card().textContent).toContain('NIOSH allows 20 lb at 63 cm from the body and nothing farther. This arm reaches 66 cm, so 20 lb is for short holds only.');
    expect(card().textContent).toContain('With the elbow bent the hand is 34 cm out, where it allows 37.1 lb.');
  });

  it('shows the load the motors are checked at, 25 lb until it is set, and passes a new one on', () => {
    const { onSetLoad } = show();
    const field = within(card()).getByRole('textbox', { name: 'Load in the hand (kg)' });
    expect(field).toHaveAttribute('placeholder', '25 lb (default)');
    expect(card().textContent).toContain('The joints below are checked with 25 lb (11.3 kg) in the hand');
    fireEvent.change(field, { target: { value: '9' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSetLoad).toHaveBeenCalledWith(9);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSetLoad).toHaveBeenCalledTimes(1);
  });

  it('follows a load that was set, and leaves the most the arm lifts as it was', () => {
    const before = show();
    const lifts = () => within(card()).getAllByRole('listitem').filter(item => item.classList.contains('lift-pose')).map(item => item.querySelector('.lift-value')!.textContent);
    const plain = lifts();
    before.unmount();
    show({ assembly: { ...poweredArm().assembly, liftLoadKg: pounds(40) } });
    expect(lifts()).toEqual(plain);
    expect(card().textContent).toContain('The joints below are checked with 40 lb (18.1 kg) in the hand, and a fifth less beside it.');
    expect(within(card()).getByRole('textbox', { name: 'Load in the hand (kg)' })).toHaveValue('18.1437');
  });

  it('is short of the rating when a motor is too weak for it', () => {
    show({ assembly: poweredArm({ gearRatio: 12 }).assembly });
    expect(card().textContent).toContain('Short of the rating');
    expect(card().textContent).not.toContain('Covers the rating');
  });

  it('says what to do when a joint has no motor, and shows nothing for a layout that is not an arm', () => {
    show({ assembly: lightArm().assembly });
    expect(card().textContent).toContain('Mount a motor on Shoulder and Elbow to see what the arm can lift.');
    cleanup();
    show({ assembly: newAssembly('Empty') });
    expect(screen.queryByRole('region', { name: 'What this arm can lift' })).not.toBeInTheDocument();
  });

  it('keeps the field from being edited when the design is locked', () => {
    show({ locked: true });
    expect(within(card()).getByRole('textbox', { name: 'Load in the hand (kg)' })).toBeDisabled();
  });
});
