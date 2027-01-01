/* The limb picker (docs/suit-standard.md). Intent, from the ask and the approved picker: any mix of one arm, two arms, one
 * leg and two legs is picked on the body or from five sets; what will be worn is listed with its motors, weight and the
 * wearer's stop; Continue waits for a limb; then the simulated wearer is chosen and the suit starts. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SuitStart } from './SuitStart';

afterEach(cleanup);

const open = () => {
  const onStart = vi.fn(), onHandOnly = vi.fn();
  const { container } = render(<SuitStart onStart={onStart} onBack={() => {}} onHandOnly={onHandOnly} />);
  return { onStart, onHandOnly, container };
};
const worn = () => within(screen.getByRole('list', { name: 'What they will wear' })).getAllByRole('listitem').map(item => item.querySelector('strong')!.textContent);
const tile = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling!.textContent;
const limb = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });

describe('the limb picker', () => {
  it('waits for a limb before it continues', () => {
    open();
    expect(screen.getByRole('heading', { name: 'Which limbs need help?' })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Click an arm or a leg on the body, or pick a set below.');
    expect(tile('Motors')).toBe('0');
  });

  it('picks the whole body from its set: the core, a module for each limb and the battery, four motors and the chin pad', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Whole body' }));
    expect(worn()).toEqual(['Core', 'Right arm module · AS-1 with hand end HS-5', 'Left arm module · AS-1 with hand end HS-5', 'Right leg module · HU-2', 'Left leg module · HU-2', 'Battery and controller']);
    expect(tile('Motors')).toBe('4');
    expect(tile('Wearer’s stop')).toBe('Chin pad');
    expect(screen.getByRole('button', { name: 'Whole body' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status').textContent).toContain('Whole body suit. Both arms are in modules, so no hand is free');
  });

  it('takes a mix limb by limb, on the figure or from the list, and presses no set for it', () => {
    const { container } = open();
    fireEvent.click(screen.getByRole('button', { name: 'One leg' }));
    expect(limb('Right leg').checked).toBe(true);
    expect(tile('Wearer’s stop')).toBe('Pull-tab');
    // The wearer's left arm, clicked on the figure.
    fireEvent.click(container.querySelector('[data-limb="arm-left"]')!);
    expect(limb('Left arm').checked).toBe(true);
    expect(worn()).toEqual(['Core', 'Left arm module · AS-1 with hand end HS-5', 'Right leg module · HU-2', 'Battery and controller']);
    expect(tile('Wearer’s stop')).toBe('Belt button');
    expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
    // Dropping the leg from the list leaves one arm.
    fireEvent.click(limb('Right leg'));
    expect(screen.getByRole('button', { name: 'One arm' }).getAttribute('aria-pressed')).toBe('true');
    expect(tile('Motors')).toBe('2');
  });

  it('starts the suit for the limbs picked on the simulated wearer chosen', () => {
    const { onStart } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Two arms' }));
    fireEvent.click(limb('Left leg'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { name: 'Who is the both arms and left leg suit sized on?' })).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Large/ }));
    expect(onStart).toHaveBeenCalledWith({ arms: ['left', 'right'], legs: ['left'] }, 'large');
  });

  it('sends a hand worn alone to the design for a person’s forearm, wrist and fingers', () => {
    const { onHandOnly } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Forearm, wrist and fingers' }));
    expect(onHandOnly).toHaveBeenCalledTimes(1);
  });
});
