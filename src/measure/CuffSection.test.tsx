/* The accepted cuff's numbers as typed, without a workspace or a kernel. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { METRIC } from '../units/units';
import { CuffSection } from './CuffSection';
import { accepted, measured } from './cuffTestSupport';

afterEach(cleanup);

const open = () => {
  const onUpdate = vi.fn();
  render(<CuffSection reference={measured} document={accepted()} documents={[]} units={METRIC} locked={false} ready={5}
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
