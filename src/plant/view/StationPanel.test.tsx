/* What a station's panel says its inputs hold, at the start of the car plant's shift. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { createSimulation } from '../sim';
import { StationPanel } from './StationPanel';

/** The panel's facts, name against value. */
const factsAt = (station: string): Record<string, string> => {
  const sim = createSimulation(carPlant, { seed: 1, simulated: [] });
  const { container, unmount } = render(<StationPanel sim={sim} station={station} person="jamal" onAct={() => undefined} onClose={() => undefined} />);
  const facts = Object.fromEntries([...container.querySelectorAll('.plant-facts > div')].map(fact => [fact.querySelector('dt')!.textContent, fact.querySelector('dd')!.textContent]));
  unmount();
  return facts;
};

describe('a station panel', () => {
  // Intent: the goal's "figures sourced or labelled" and "the app must look good and explain itself": a tank's
  // amount was written as a bare number. The fill station's tanks start the shift full, 2,000 L of oil and 200 kg
  // of refrigerant, and it has taken the one car in its queue and that car's 4.2 L of oil and 0.45 kg of refrigerant.
  it('writes what a tank holds in its unit and what a queue holds as a count', () => {
    const fill = factsAt('ga-fill');
    expect(fill['Engine oil tank']).toBe('1,996 of 2,000 L');
    expect(fill['Refrigerant R-1234yf tank']).toBe('200 of 200 kg');
    expect(fill['Cars to the fluid fill']).toBe('0 of 3');
  });
});
