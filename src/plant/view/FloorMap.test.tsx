/* The floor map as each role sees it, at the car plant's framing fault, and what it draws of a plant too wide for
 * every flow to be a line: the dish soap plant's tanks, feeds and queues. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, perform, type Simulation } from '../sim';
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

/** What the map writes on each buffer it draws: the amount, what it says when pointed at, and whether it is marked full. */
const chipsOf = (sim: Simulation) => {
  const { container, unmount } = render(<FloorMap sim={sim} role="operator" selected={null} onSelect={() => undefined} />);
  const chips = [...container.querySelectorAll('.plant-chip')].map(chip => ({
    text: chip.querySelector('text')!.textContent, title: chip.querySelector('title')!.textContent ?? '', full: chip.classList.contains('is-full'),
  }));
  const stations = container.querySelectorAll('.plant-station').length;
  const areas = [...container.querySelectorAll('.plant-area text')].map(area => area.textContent);
  unmount();
  return { chips, stations, areas };
};

describe('the floor map of a plant wider than the map', () => {
  // Intent: the plant view must look good and explain itself for the dish soap plant: every one of its 34 stations
  // is on the map, in its area, and the packaging line's second band says it is the same line.
  it('draws every station of the dish soap plant in its area', () => {
    const { stations, areas } = chipsOf(createSimulation(dishSoapPlant, { seed: 1 }));
    expect(stations).toBe(34);
    expect(areas).toEqual([
      'Receiving and storage', 'Purified water', 'Processing', 'Packaging line L-401', 'Packaging line L-401, continued',
      'Cleaning', 'Wastewater', 'Utilities',
    ]);
  });

  // Intent: the design asks the map to show tanks and vessels with their level. A tank no neighbour draws from is
  // drawn once, under the station that fills it: the SLES bulk tank opens with 32,000 kg and is drawn at its
  // unloading station, though the mixer that takes from it is in another band.
  it('shows each tank\'s level once, at the station that fills it', () => {
    const { chips } = chipsOf(createSimulation(dishSoapPlant, { seed: 1 }));
    expect(chips.filter(chip => chip.title.startsWith('TK-111 ')).map(chip => chip.text)).toEqual(['32,000 kg']);
    expect(chips.filter(chip => chip.title.startsWith('TK-131 ')).map(chip => chip.text)).toEqual(['3,000 kg']);
    expect(chips.filter(chip => chip.title.startsWith('Chilled glycol buffer tank')).map(chip => chip.text)).toEqual(['20 kWh']);
  });

  // Intent: the same, for what a station takes from elsewhere on the map. The mixer takes from twelve buffers; the
  // premix comes from the reactor beside it on a line of its own, and the other eleven are summed into one chip
  // that names each with its level when pointed at.
  it('sums the mixer\'s feeds from elsewhere into one chip that names them', () => {
    const { chips } = chipsOf(createSimulation(dishSoapPlant, { seed: 1 }));
    const feeds = chips.filter(chip => chip.text === '11 feeds');
    expect(feeds).toHaveLength(1);
    expect(feeds[0].title).toMatch(/^Fed by /);
    expect(feeds[0].title).toContain('TK-111 SLES 70% paste bulk tank: 32,000 kg');
    expect(feeds[0].title).toContain('TK-124 citric acid 50% day tank: 1,000 kg');
    expect(feeds[0].title).toContain('Chilled glycol buffer tank: 20 kWh');
    expect(feeds[0].title).not.toContain('R-311 premix');
    expect(chips.filter(chip => chip.title.startsWith('R-311 premix')).map(chip => chip.text)).toEqual(['3,518 kg']);
  });

  // Intent: the screens follow high-performance HMI practice, colour only for an abnormal state. A tank or a store
  // standing full is as it should be, so only a full queue between stations is marked. With the case packer
  // paused for a quarter of an hour the 240-bottle table before it fills, while the glycol buffer (20 kWh of 20)
  // and the stretch film (20 of 20) stand full unmarked.
  it('marks a full queue and not a full tank or supply', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1 });
    expect(perform(sim, 'kofi', 'pause', { station: 'case-packer' }).ok).toBe(true);
    advance(sim, 900);
    const { chips } = chipsOf(sim);
    const marked = (title: string) => chips.filter(chip => chip.title === title).map(chip => chip.full);
    expect(marked('Accumulation table before the case packer: 240/240')).toEqual([true]);
    expect(marked('Chilled glycol buffer tank: 20 kWh')).toEqual([false]);
    expect(marked('Stretch film: 20/20')).toEqual([false]);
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
