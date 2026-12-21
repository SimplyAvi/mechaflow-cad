/* The accepted cuff's numbers as typed, without a workspace or a kernel. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { METRIC } from '../units/units';
import { CuffSection } from './CuffSection';
import { accepted, measured } from './cuffTestSupport';

afterEach(cleanup);

const open = () => {
  const onUpdate = vi.fn();
  render(<CuffSection reference={measured} document={accepted()} documents={[]} units={METRIC} locked={false} ready={5} safetyFactor={2} rebuilt={() => null}
    onPropose={() => {}} onReview={() => {}} onUpdate={onUpdate} onOpenPart={() => {}} />);
  return onUpdate;
};
/** Each keystroke, as the field reads what is there so far. */
const type = (name: string, value: string) => {
  for (let end = 1; end <= value.length; end++) fireEvent.change(screen.getByRole('textbox', { name }), { target: { value: value.slice(0, end) } });
};
const update = () => screen.getByRole('button', { name: 'Update cuff' });

describe('the numbers of an accepted cuff', () => {
  it.each([
    ['Shell wall', '2,8'], ['Gap for the liner', '-3'], ['Starts from wrist', '20,5'], ['Ends from wrist', '180,5'],
    ['Vent size', '10,5'], ['Vent spacing', '40,5'], ['Strap width', '20,5'],
  ])('refuses %s typed as %s by name, and updates nothing', (name, value) => {
    const onUpdate = open();
    type(name, value);
    fireEvent.blur(screen.getByRole('textbox', { name }));
    expect(screen.getByRole('textbox', { name })).toHaveValue(value);
    expect(screen.getByRole('alert')).toHaveTextContent(name);
    expect(update()).toBeDisabled();
    fireEvent.submit(screen.getByRole('form', { name: 'Cuff numbers' }));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('updates with the number meant once it is typed with a point', () => {
    const onUpdate = open();
    type('Shell wall', '2,8');
    type('Shell wall', '2.8');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(update());
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ wallMm: 2.8 }), false);
  });
});

describe('the shell strength block', () => {
  const block = () => screen.getByRole('region', { name: 'Shell strength' });

  it('judges the wall now against the arm, and says so in the form', () => {
    open();
    expect(block()).toHaveTextContent(/shell wall holds|shell wall is too thin/);
    expect(screen.getByRole('combobox', { name: 'Shell material' })).toBeInTheDocument();
  });

  it('finds a lightest wall and fills the wall field with it, ready to update', () => {
    const onUpdate = open();
    fireEvent.click(screen.getByRole('button', { name: 'Lightest wall' }));
    const use = screen.getByRole('button', { name: /^Use \d+(\.\d)? mm$/ });
    fireEvent.click(use);
    expect(update()).toBeEnabled();
    fireEvent.click(update());
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ wallMm: expect.any(Number) }), false);
  });

  it('asks for a thicker wall under the arm and a 25 lb load than under the arm alone', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Lightest wall' }));
    const alone = Number(/Use (\d+(?:\.\d)?) mm/.exec(block().textContent ?? '')?.[1]);
    fireEvent.change(within(block()).getByRole('combobox'), { target: { value: 'arm-and-load' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lightest wall' }));
    const loaded = Number(/Use (\d+(?:\.\d)?) mm/.exec(block().textContent ?? '')?.[1]);
    expect(loaded).toBeGreaterThan(alone);
  });
});
