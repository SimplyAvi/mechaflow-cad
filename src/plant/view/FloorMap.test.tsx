/* The floor map as each role sees it, at the car plant's framing fault. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation } from '../sim';
import { FloorMap } from './FloorMap';

const atFramingFault = () => {
  const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
  advance(sim, 12 * 60 + 1);
  return sim;
};

describe('the floor map', () => {
  // Intent: each role sees only what it may (standing direction on roles); an administrator sees no alarms. Review
  // finding: the map showed the administrator each station's alarm count.
  it('shows a station its alarm count for an operator and none for the administrator', () => {
    const sim = atFramingFault();
    const badges = (role: 'operator' | 'admin') => {
      const { container, unmount } = render(<FloorMap sim={sim} role={role} selected={null} onSelect={() => undefined} />);
      const shown = [...container.querySelectorAll('.plant-station-alarm')].map(badge => badge.textContent);
      unmount();
      return shown;
    };
    expect(badges('operator')).toEqual(['1']);
    expect(badges('admin')).toEqual([]);
  });
});
