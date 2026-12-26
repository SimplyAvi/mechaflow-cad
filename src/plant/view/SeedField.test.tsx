/* The seed field of the shift's toolbar. */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SeedField } from './SeedField';

const field = () => {
  const onRestart = vi.fn();
  render(<SeedField seed={7} onRestart={onRestart} />);
  const type = (text: string) => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Seed' }), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Restart from this seed' }));
  };
  return { onRestart, type };
};

describe('the seed field', () => {
  // Intent (requirement 2 and this step): the shift is deterministic from a seed, and the seed is a control. A seed
  // is a whole number; anything else is refused in words and the shift keeps the seed it has. The field is described
  // by its hint, and by the refusal while one stands.
  it('refuses a seed that is not a whole number from 1 to 999,999, in words', () => {
    const { onRestart, type } = field();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Seed' })).toHaveAccessibleDescription('Same seed, same shift');
    for (const typed of ['7.5', 'twelve', '0', '-3', '1000000', '']) {
      type(typed);
      expect(screen.getByRole('alert')).toHaveTextContent('A seed is a whole number from 1 to 999,999. The shift keeps seed 7.');
      expect(screen.getByRole('textbox', { name: 'Seed' })).toBeInvalid();
      expect(screen.getByRole('textbox', { name: 'Seed' })).toHaveAccessibleDescription('A seed is a whole number from 1 to 999,999. The shift keeps seed 7.');
    }
    expect(onRestart).not.toHaveBeenCalled();
  });

  // Intent: the same. The restart is offered only for a seed other than the running one.
  it('restarts from the whole number typed, and offers no restart for the seed that is running', () => {
    const { onRestart, type } = field();
    expect(screen.queryByRole('button', { name: 'Restart from this seed' })).toBeNull();
    type(' 12 ');
    expect(onRestart.mock.calls).toEqual([[12]]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Seed' })).toHaveValue('12');
  });
});
