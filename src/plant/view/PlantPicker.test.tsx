/* The plant picker in the plant screen's header. */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { lemonade } from '../../test/lemonadePlant';
import { carPlant } from '../plants/car';
import { PlantPicker } from './PlantPicker';

describe('the plant picker', () => {
  // Intent (this step): a plant is reachable from the start screen as the layer does for its plants. The start
  // screen links to the plant screen, and the plant screen lists every plant at its own address.
  it('links every plant at its own address and marks the one that is open', () => {
    render(<PlantPicker plants={[carPlant, lemonade()]} open="drinks-flow-sample" />);
    const links = within(screen.getByRole('navigation', { name: 'Plants' })).getAllByRole('link');
    expect(links.map(link => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
      ['Car plant', '/?workspace=plant&plant=car', null],
      ['Lemonade blending', '/?workspace=plant&plant=drinks-flow-sample', 'page'],
    ]);
  });
});
