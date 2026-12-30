/* The floor map as each role sees it, at the car plant's framing fault, and the whole car plant's map: where it sets
 * each amount, the line carried on into the next band, and what reaches a station from other shops. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, perform, runUntil } from '../sim';
import { FloorMap } from './FloorMap';

const atFramingFault = () => {
  const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
  advance(sim, 12 * 60 + 1);
  return sim;
};

describe('the floor map', () => {
  /** Each station's alarm marker as drawn: its station, the number in it and the priority it is drawn for. */
  const markers = (sim: ReturnType<typeof createSimulation>, role: 'operator' | 'admin') => {
    const { container, unmount } = render(<FloorMap sim={sim} role={role} selected={null} onSelect={() => undefined} />);
    const shown = [...container.querySelectorAll('.plant-station-alarm')].map(marker => ({
      station: marker.closest('.plant-station')!.getAttribute('aria-label'),
      number: marker.textContent,
      priority: [...marker.classList].find(name => name.startsWith('priority-')),
    }));
    unmount();
    return shown;
  };

  // Intent: each role sees only what it may (standing direction on roles); an administrator sees no alarms. Review
  // finding: the map showed the administrator each station's alarm count.
  it('marks the faulted station for an operator and nothing for the administrator', () => {
    const sim = atFramingFault();
    expect(markers(sim, 'operator')).toEqual([
      { station: 'Framing station: stopped by a fault, alarm priority 2, high', number: '2', priority: 'priority-high' },
    ]);
    expect(markers(sim, 'admin')).toEqual([]);
  });

  // Intent: goal item 3: the map mark follows the alarm list, so an alarm the operator shelved drops off the map.
  // Soap plant drill: the palletiser gripper's vacuum loss raises an alarm there, and the operator shelves it.
  it('drops the mark of an alarm that is shelved', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
    advance(sim, 3600);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'palletiser', equipment: 'gripper', mode: 'vacuum-loss' }).ok).toBe(true);
    const alarm = sim.alarms.find(candidate => candidate.station === 'palletiser')!;
    const palletiser = () => markers(sim, 'operator').filter(marker => marker.station!.startsWith('PZ-413 palletiser'));
    expect(palletiser()).toHaveLength(1);
    expect(perform(sim, 'ines', 'shelve', { station: 'palletiser', alarm: alarm.id, reason: 'Known and being repaired', minutes: 30 }).ok).toBe(true);
    expect(palletiser()).toEqual([]);
  });

  // Intent: after ISA-101, only an abnormal station takes a mark, and the mark
  // is its most urgent alarm's priority number, 1 the most urgent, in that priority's own shape. The press bearing
  // failure is critical, the framing clamp high and the measuring sensor's calibration medium; a wear warning is low.
  it('marks each station with its most urgent open alarm\'s priority number', () => {
    const at = 10 * 60;
    const sim = createSimulation({ ...carPlant, scenario: [
      { at, station: 'press-outer', equipment: 'presses', mode: 'bearing' },
      { at, station: 'framing', equipment: 'gate', mode: 'clamp-cylinder' },
      { at, station: 'inspection', equipment: 'gauging', mode: 'calibration' },
    ] }, { seed: 7, simulated: [] });
    advance(sim, at + 1);
    expect(markers(sim, 'operator').map(({ number, priority }) => [number, priority])).toEqual([
      ['1', 'priority-critical'], ['2', 'priority-high'], ['3', 'priority-medium'],
    ]);
    expect(markers(sim, 'operator').map(marker => marker.station)).toEqual([
      'Press line A: stopped by a fault, alarm priority 1, critical',
      'Framing station: stopped by a fault, alarm priority 2, high',
      'Inline measuring: stopped by a fault, alarm priority 3, medium',
    ]);

    const warned = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(warned, current => current.alarms.some(alarm => alarm.priority === 'low' && alarm.active), 4 * 3600)).toBe(true);
    const low = warned.alarms.find(alarm => alarm.priority === 'low' && alarm.active)!;
    expect(markers(warned, 'operator').find(marker => marker.priority === 'priority-low')).toMatchObject({ number: '4' });
    expect(markers(warned, 'operator').find(marker => marker.priority === 'priority-low')!.station)
      .toMatch(new RegExp(`^${carPlant.stations.find(station => station.id === low.station)!.name}: .*, alarm priority 4, low$`));

    // The respot line's wear warning stays open when a weld gun servo fault, high, stops it: the high one is shown.
    expect(low.station).toBe('respot');
    expect(perform(warned, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    expect(low.active).toBe(true);
    expect(markers(warned, 'operator').filter(marker => marker.station!.startsWith('Respot line:'))).toEqual([
      { station: 'Respot line: stopped by a fault, alarm priority 2, high', number: '2', priority: 'priority-high' },
    ]);
  });
});

/** Each amount's pill on the map: what it says when pointed at, and its edges. */
const pills = (container: HTMLElement) => [...container.querySelectorAll('.plant-chip')].map(chip => {
  const rect = chip.querySelector('rect')!;
  const left = Number(rect.getAttribute('x'));
  const top = Number(rect.getAttribute('y'));
  return { title: chip.querySelector('title')!.textContent!, text: chip.querySelector('text')!.textContent!, left, right: left + Number(rect.getAttribute('width')), top, bottom: top + Number(rect.getAttribute('height')) };
});

/** A station's box on the map: its edges and the height of its middle. */
const box = (container: HTMLElement, name: string) => {
  const rect = [...container.querySelectorAll('.plant-station')].find(station => station.getAttribute('aria-label')!.startsWith(`${name}:`))!.querySelector('rect')!;
  const left = Number(rect.getAttribute('x'));
  const top = Number(rect.getAttribute('y'));
  const height = Number(rect.getAttribute('height'));
  return { left, right: left + Number(rect.getAttribute('width')), top, bottom: top + height, middle: top + height / 2 };
};

const lines = (container: HTMLElement) => [...container.querySelectorAll('path.plant-flow')].map(path => path.getAttribute('d')!);

const drawn = (sim: ReturnType<typeof createSimulation>) => render(<FloorMap sim={sim} role="operator" selected={null} onSelect={() => undefined} />);

describe('the floor map of the whole car plant', () => {
  // Intent: the nine shops' map reads at a glance, so no amount is drawn on top of another, at the start of the
  // shift or halfway through it.
  it('sets every amount clear of every other', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    for (const seconds of [0, 4 * 3600]) {
      advance(sim, seconds);
      const { container, unmount } = drawn(sim);
      const shown = pills(container);
      expect(shown.length).toBeGreaterThan(100);
      const overlapping = shown.flatMap((one, index) => shown.slice(index + 1)
        .filter(other => one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom)
        .map(other => `${one.title} and ${other.title}`));
      expect(overlapping).toEqual([]);
      unmount();
    }
  });

  // Intent: every amount can be read whole. Fault the soap plant showed: a chip summing what comes into a station at
  // the map's left edge, "4 feeds", ran past that edge.
  it('keeps every amount on the map', () => {
    const { container } = drawn(createSimulation(carPlant, { seed: 7 }));
    const width = Number(container.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[2]);
    const off = pills(container).filter(pill => pill.left < 0 || pill.right > width).map(pill => `${pill.text}: ${pill.title}`);
    expect(off).toEqual([]);
  });

  // Intent: a repair bay under a check has its reject line going down, and the rework booth's return line coming up,
  // so the amount the check sends on to the next shop stands to the right of them, where it cannot be read as part
  // of the loop. The paint repair booth sends bodies back to the paint booth, so the paint scan has a reject line only.
  it('sets the amount under a check with a repair bay to the right of its reject and return lines', () => {
    const { container } = drawn(createSimulation(carPlant, { seed: 7 }));
    for (const [check, bay, product, loops] of [['Inline measuring', 'Rework booth', 'Bodies to the paint shop', 2], ['Paint scan', 'Paint repair booth', 'Painted body store', 1]] as const) {
      const above = box(container, check);
      const below = box(container, bay);
      const loop = lines(container).map(d => d.match(/^M([\d.]+),([\d.]+) V([\d.]+)$/)).filter(found => found !== null)
        .filter(found => [found[2], found[3]].map(Number).sort((a, b) => a - b).join() === `${above.bottom},${below.top}`).map(found => Number(found[1]));
      expect(loop).toHaveLength(loops);
      const under = pills(container).filter(pill => pill.title.startsWith(`${product}:`) && pill.top > above.bottom && pill.bottom < below.top);
      expect(under).toHaveLength(1);
      expect(under[0].left).toBeGreaterThan(Math.max(...loop));
    }
  });

  // Intent: a store's amount keeps one place through a shift instead of jumping above its line when its count reaches
  // ten. With the chassis welding cell paused, the chassis pressings store fills from six towards its twenty.
  it('keeps a store\'s amount in one place as its count passes ten', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    const place = () => {
      const { container, unmount } = drawn(sim);
      const [chip] = pills(container).filter(pill => pill.title.startsWith('Chassis pressings:'));
      unmount();
      return { text: chip.text, centre: (chip.left + chip.right) / 2, top: chip.top };
    };
    const before = place();
    expect(Number(before.text.split('/')[0])).toBeLessThan(10);
    expect(perform(sim, 'ana', 'pause', { station: 'chassis-weld' }).ok).toBe(true);
    advance(sim, 10 * 60);
    const after = place();
    expect(Number(after.text.split('/')[0])).toBeGreaterThanOrEqual(10);
    expect({ centre: after.centre, top: after.top }).toEqual({ centre: before.centre, top: before.top });
  });

  // Intent: the general assembly line is longer than a band, so it runs on into the band below and a line carries the
  // cars from the last station of one band to the first of the next.
  it('carries the assembly line from wheel fitting on to seat fitting in the band below', () => {
    const { container } = drawn(createSimulation(carPlant, { seed: 7 }));
    const wheels = box(container, 'Wheel fitting');
    const seats = box(container, 'Seat fitting');
    expect(seats.top).toBeGreaterThan(wheels.bottom);
    const wrap = lines(container).filter(d => d.startsWith(`M${wheels.right},${wheels.middle} `) && d.endsWith(` V${seats.middle} H${seats.left}`));
    expect(wrap).toHaveLength(1);
  });

  // Intent: a station fed from other shops shows what reaches it in one chip that names each buffer, so the engine
  // line's five feeds are counted on its box and named when pointed at.
  it('sums what reaches the engine line from other shops into one chip naming each', () => {
    const { container } = drawn(createSimulation(carPlant, { seed: 7 }));
    const feeds = pills(container).filter(pill => pill.title.startsWith('Fed by Machined block sets:'));
    expect(feeds.map(pill => pill.text)).toEqual(['5 feeds']);
    const named = feeds[0].title.slice('Fed by '.length).split('; ').map(item => item.slice(0, item.lastIndexOf(':')));
    expect(named).toEqual([
      'Machined block sets', 'Finished crankshafts', 'Finished connecting rod sets', 'Finished pistons',
      'Bought parts for the engine\'s bearings, rings, seals, timing drive, oil, cooling, intake, fuel and ignition systems and accessories, in build order',
    ]);
  });
});

describe('one shop\'s line', () => {
  // Intent: a shop's level draws its line on its own, with only that shop's stations. What reaches the body shop from
  // the press shop and its suppliers comes in from outside the line, and the bodies it makes for the paint shop wait
  // under the station that makes them.
  it('draws the body shop\'s stations alone, with what comes in from other shops and what it sends on', () => {
    const { container } = render(<FloorMap sim={createSimulation(carPlant, { seed: 7 })} role="operator" selected={null} onSelect={() => undefined} area="body" />);
    expect(container.querySelector('figure')!.getAttribute('aria-label')).toBe('Body shop line');
    expect(container.querySelector('svg')!.getAttribute('aria-label')).toBe('Body shop line map');
    expect([...container.querySelectorAll('.plant-station')].map(station => station.getAttribute('aria-label')!.split(':')[0])).toEqual([
      'Underbody cell', 'Body side cell', 'Framing station', 'Respot line', 'Closures cell', 'Inline measuring', 'Rework booth',
    ]);
    const amounts = pills(container).map(pill => pill.title.startsWith('Fed by ') ? pill.text : pill.title.slice(0, pill.title.lastIndexOf(':')));
    expect(amounts.sort()).toEqual([
      '2 feeds', 'Bodies to the paint shop', 'Body side buffer', 'Floor panel store', 'Framed body conveyor', 'Hardened pillar store',
      'Measuring queue', 'Outer panel store', 'Rework queue', 'Underbody conveyor', 'Welded body conveyor',
    ]);
    const paint = pills(container).find(pill => pill.title.startsWith('Bodies to the paint shop:'))!;
    expect(paint.top).toBeGreaterThan(box(container, 'Inline measuring').bottom);
  });
});
