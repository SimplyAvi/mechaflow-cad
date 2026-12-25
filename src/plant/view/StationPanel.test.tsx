/* What a station's panel says its inputs hold, at the start of the dish soap plant's shift. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { dishSoapPlant } from '../plants/dish-soap';
import { createSimulation } from '../sim';
import { StationPanel } from './StationPanel';

/** The panel's facts, name against value. */
const factsAt = (station: string): Record<string, string> => {
  const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
  const { container, unmount } = render(<StationPanel sim={sim} station={station} person="ines" onAct={() => undefined} onClose={() => undefined} />);
  const facts = Object.fromEntries([...container.querySelectorAll('.plant-facts > div')].map(fact => [fact.querySelector('dt')!.textContent, fact.querySelector('dd')!.textContent]));
  unmount();
  return facts;
};

describe('a station panel', () => {
  // Intent: the goal's "figures sourced or labelled" and "the app must look good and explain itself": a tank's
  // amount was written as a bare number, 0 of 12420. The mixer's 12 m3 at 1,035 kg/m3 hold 12,420 kg.
  it('writes what a tank holds in its unit and what a queue holds as a count', () => {
    expect(factsAt('transfer')['M-321 finished batch']).toBe('0 of 12,420 kg');
    const wrapper = factsAt('wrapper');
    expect(wrapper['Pallet conveyor to the wrapper']).toBe('0 of 2');
    expect(wrapper['Stretch film']).toBe('20 of 20');
  });
});
