/* What a station's panel says about its work, its inputs and how long it has been in its state, on a car plant shift and at
 * the start of the dish soap plant's. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, perform } from '../sim';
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

  // Intent: the panel says who does a station's work. Fault the soap plant showed: a station run by people or by
  // machines read "Robots: None".
  it('says how many robots a cell has, and who runs a station that has none', () => {
    expect(factsAt('closures')).toMatchObject({ Robots: '8' });
    expect(factsAt('closures')).not.toHaveProperty('Run by');
    expect(factsAt('eol-repair')).toMatchObject({ 'Run by': '3 people' });
    expect(factsAt('rework')).toMatchObject({ 'Run by': '1 person' });
    expect(factsAt('engine-test')).toMatchObject({ 'Run by': 'Machines' });
    expect(factsAt('engine-test')).not.toHaveProperty('Robots');
  });
});

describe('a station panel\'s state line', () => {
  // Intent: a station's own panel says how long it has been in its state in the words the overview uses, so one age
  // never reads two ways on the screen: just now under a minute, never a count of seconds, then for 1 min. Fault this
  // fixes: a stop that had just begun read "Stopped by a fault for 0 s" in the panel beside "Just now." in the overview.
  it('says a state under a minute old as just now, then for 1 min', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    advance(sim, 10 * 60);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    const stopped = sim.now;
    const panel = () => <StationPanel sim={sim} station="respot" person="jamal" onAct={() => undefined} onClose={() => undefined} />;
    const { container, rerender, unmount } = render(panel());
    const stateLineAt = (secondsStopped: number): string => {
      advance(sim, stopped + secondsStopped);
      rerender(panel());
      return container.querySelector('.plant-status-line')!.textContent.replace(/\s+/g, ' ').trim();
    };

    expect(stateLineAt(0)).toBe('Stopped by a fault just now');
    expect(stateLineAt(59)).toBe('Stopped by a fault just now');
    expect(stateLineAt(60)).toBe('Stopped by a fault for 1 min');
    unmount();
  });
});

/** The panel's part lists by their summary, each line as the panel writes it. */
const partsAt = (station: string): Record<string, string[]> => {
  const sim = createSimulation(carPlant, { seed: 1, simulated: [] });
  const { container, unmount } = render(<StationPanel sim={sim} station={station} person="jamal" onAct={() => undefined} onClose={() => undefined} />);
  const lists = Object.fromEntries([...container.querySelectorAll('.plant-parts')].map(list => [
    list.querySelector('summary')!.textContent, [...list.querySelectorAll('li')].map(item => item.textContent),
  ]));
  unmount();
  return lists;
};

describe('a station panel\'s parts and machines', () => {
  // Intent: the captain asked how each car part is made and assembled; a station says which parts it works on, what
  // it does to them and where they go next.
  it('names the parts a station makes, what it does to them and where they are fitted', () => {
    expect(partsAt('crank-line')).toEqual({
      'Made here (1)': ['Crankshaft, five main bearings, eight counterweights: machining, induction hardening, grinding, balancing; fitted at Engine assembly line'],
    });
  });

  it('names the parts a station fits and how they are joined', () => {
    expect(partsAt('ga-glazing')).toEqual({
      'Fitted here (3)': ['Windshield: bonded, bought in', 'Tailgate window: bonded, bought in', 'Rear quarter window × 2: bonded, bought in'],
    });
  });

  // Intent: the robots a cell needs are named by make and model, with the data sheet their ratings come from.
  it('names each robot\'s make and model and links the page its ratings come from', () => {
    const sim = createSimulation(carPlant, { seed: 1, simulated: [] });
    const { getAllByText } = render(<StationPanel sim={sim} station="ga-glazing" person="jamal" onAct={() => undefined} onClose={() => undefined} />);
    const link = getAllByText('ABB IRB 6700 data sheet')[0];
    expect(link.closest('p')!.textContent).toBe('Model: ABB IRB 6700-235/2.65, from ABB IRB 6700 data sheet');
    expect(link.getAttribute('href')).toBe('https://library.e.abb.com/public/a2698bc8d34a36a048257d4000330712/IRB_6700_EN.pdf');
  });
});

/** The same facts in the dish soap plant. */
const soapFactsAt = (station: string): Record<string, string> => {
  const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
  const { container, unmount } = render(<StationPanel sim={sim} station={station} person="ines" onAct={() => undefined} onClose={() => undefined} />);
  const facts = Object.fromEntries([...container.querySelectorAll('.plant-facts > div')].map(fact => [fact.querySelector('dt')!.textContent, fact.querySelector('dd')!.textContent]));
  unmount();
  return facts;
};

describe('a station panel in a plant of tanks and machines', () => {
  // Intent: the screen explains itself: an amount says what it counts, where a bare 0 of 12420 does not. The
  // mixer's 12 m3 at 1,035 kg/m3 hold 12,420 kg.
  it('writes what a tank holds in its unit and what a queue holds as a count', () => {
    expect(soapFactsAt('transfer')['M-321 finished batch']).toBe('0 of 12,420 kg');
    const wrapper = soapFactsAt('wrapper');
    expect(wrapper['Pallet conveyor to the wrapper']).toBe('0 of 2');
    expect(wrapper['Stretch film']).toBe('20 of 20');
  });

  // Intent: the panel says who does a station's work. Fault the soap plant showed: a station run by machines read
  // "Robots: None". The palletiser is one robot; the mixer has none and no person's place, so machines run it.
  it('says how many robots a cell has, and who runs a station that has none', () => {
    expect(soapFactsAt('palletiser')).toMatchObject({ Robots: '1' });
    expect(soapFactsAt('palletiser')).not.toHaveProperty('Run by');
    expect(soapFactsAt('mixer')).toMatchObject({ 'Run by': 'Machines' });
    expect(soapFactsAt('mixer')).not.toHaveProperty('Robots');
  });
});
