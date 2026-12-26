/* The floor map as each role sees it, at the car plant's framing fault, and what it draws of a plant too wide for
 * every flow to be a line: the dish soap plant's tanks, feeds and queues. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, perform, type PlantDefinition, type Simulation, type StationDef } from '../sim';
import { lemonade } from '../../test/lemonadePlant';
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

/** A chip's pill on the map, by what it says when pointed at: its left and right edges and its middle from the top. */
const pills = (container: HTMLElement, title: string) => [...container.querySelectorAll('.plant-chip')]
  .filter(chip => chip.querySelector('title')!.textContent === title)
  .map(chip => {
    const rect = chip.querySelector('rect')!;
    const left = Number(rect.getAttribute('x'));
    return { left, right: left + Number(rect.getAttribute('width')), middle: Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2 };
  });

/** A station's box on the map: its left edge, top and bottom. */
const box = (container: HTMLElement, name: string) => {
  const rect = [...container.querySelectorAll('.plant-station')].find(station => station.getAttribute('aria-label')!.startsWith(`${name}:`))!.querySelector('rect')!;
  const top = Number(rect.getAttribute('y'));
  return { left: Number(rect.getAttribute('x')), top, bottom: top + Number(rect.getAttribute('height')) };
};

/** The lemonade plant with its drums weighed as they are filled: a drum filled short goes to a bench under the filler
 * to be topped up. The labeller stands in a dispatch hall behind its label printer, two columns on, so no line carries
 * the filled drums to it and their conveyor is drawn under the filler. */
function weighed(): PlantDefinition {
  const def = lemonade();
  const bench: StationDef = {
    id: 'top-up', name: 'Top-up bench', area: 'process', kind: 'rework', cycleSeconds: 120, does: 'Tops a short drum up by hand.',
    inputs: [{ buffer: 'short', take: 1 }], output: { buffer: 'filled', make: 1, unitName: 'Drum' }, quality: { rework: true },
    equipment: [{ id: 'scale', name: 'Bench scale', kind: 'machine', does: 'Weighs the drum.', failureModes: [] }],
  };
  const printer: StationDef = {
    id: 'printer', name: 'Label printer', area: 'dispatch', kind: 'printer', cycleSeconds: 30, does: 'Prints one drum label.',
    inputs: [{ buffer: 'stock', take: 1 }], output: { buffer: 'labels', make: 1, unitName: 'Label' },
    equipment: [{ id: 'head', name: 'Print head', kind: 'machine', does: 'Prints the label.', failureModes: [] }],
  };
  return {
    ...def, flowsheet: undefined, machines: undefined,
    areas: [...def.areas, { id: 'dispatch', name: 'Dispatch hall', does: 'Labels the drums.' }],
    buffers: [
      ...def.buffers,
      { id: 'short', name: 'Short drums', capacity: 5, measure: 'count', kind: 'rack', area: 'process' },
      { id: 'stock', name: 'Label stock', capacity: 500, measure: 'count', kind: 'storage', area: 'dispatch', initial: 500 },
      { id: 'labels', name: 'Printed labels', capacity: 10, measure: 'count', kind: 'rack', area: 'dispatch' },
    ],
    stations: [
      ...def.stations.map((station): StationDef => {
        if (station.id === 'filler') return { ...station, reject: 'short', quality: { inspects: { detection: 1, checks: 'Filled weight', method: 'A scale under the drum' } } };
        if (station.id === 'labeller') return { ...station, area: 'dispatch', inputs: [...station.inputs, { buffer: 'labels', take: 1 }] };
        return station;
      }),
      bench, printer,
    ],
  };
}

describe('where the floor map puts what a buffer holds', () => {
  // Intent (review finding on the floor map): a store's chip jumped between its line and above it as its count
  // passed ten, because its place was decided by how long the amount is. With the labeller paused the drum conveyor,
  // which holds 20, has nine drums at 2,341 s and ten at 2,401 s, and its chip stays above the line.
  it('keeps a queue\'s chip in one place as its count passes ten', () => {
    const def = lemonade();
    const roomy = { ...def, buffers: def.buffers.map(buffer => (buffer.id === 'filled' ? { ...buffer, capacity: 20 } : buffer)) };
    const sim = createSimulation(roomy, { seed: 3, simulated: ['operator', 'maintenance', 'supervisor'] });
    advance(sim, 1801);
    perform(sim, 'ana', 'pause', { station: 'labeller' });
    perform(sim, 'ben', 'release-hold', { station: 'transfer' });
    const chipAt = (seconds: number, title: string) => {
      advance(sim, seconds);
      const { container, unmount } = render(<FloorMap sim={sim} role="operator" selected={null} onSelect={() => undefined} />);
      const [pill] = pills(container, title);
      const filler = box(container, 'Drum filler');
      unmount();
      return { middle: pill.middle, centre: (pill.left + pill.right) / 2, above: pill.middle < filler.top };
    };
    const nine = chipAt(2350, 'Drum conveyor: 9/20');
    const ten = chipAt(2410, 'Drum conveyor: 10/20');
    expect(nine.above).toBe(true);
    expect(ten).toEqual(nine);
  });

  // Intent (review finding on the floor map): on a station with a rework station under it and a product no line
  // carries, the product's chip sat on top of the reject line. The filler's reject line runs straight down from its
  // box to the top-up bench, and the drum conveyor's chip under the filler stands clear of it, to its right.
  it('keeps a product\'s chip off the reject line of a station with a rework station under it', () => {
    const sim = createSimulation(weighed(), { seed: 3, simulated: ['operator', 'maintenance', 'supervisor'] });
    const { container } = render(<FloorMap sim={sim} role="operator" selected={null} onSelect={() => undefined} />);
    const filler = box(container, 'Drum filler');
    const bench = box(container, 'Top-up bench');
    expect(bench.left).toBe(filler.left);
    const rejectLines = [...container.querySelectorAll('path.plant-flow')].map(path => path.getAttribute('d')!.match(/^M([\d.]+),([\d.]+) V([\d.]+)$/))
      .filter(found => found && Number(found[2]) === filler.bottom && Number(found[3]) === bench.top).map(found => Number(found![1]));
    expect(rejectLines).toHaveLength(1);
    const under = pills(container, 'Drum conveyor: 0/3').filter(pill => pill.middle > filler.bottom && pill.middle < bench.top);
    expect(under).toHaveLength(1);
    expect(under[0].left).toBeGreaterThan(rejectLines[0]);
  });
});
