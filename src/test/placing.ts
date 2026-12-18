/* Putting down the part a command has taken in hand, through the placement bar. */
import { fireEvent, screen, within } from '@testing-library/react';

export const placementBar = () => within(screen.getByRole('region', { name: /^Placing / }));

/** Place what is in hand: where it is, or with its origin at this X. */
export function placeInHand(x?: number) {
  const bar = placementBar();
  if (x !== undefined) fireEvent.change(bar.getByRole('textbox', { name: 'X' }), { target: { value: String(x) } });
  fireEvent.click(bar.getByRole('button', { name: 'Place' }));
}

/** Take a saved part from the open Insert dialog and place it. */
export function insertFromDialog(part: RegExp, x?: number) {
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Insert a component' })).getByRole('button', { name: part }));
  placeInHand(x);
}
