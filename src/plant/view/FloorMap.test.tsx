/* The floor map as each role sees it, at the car plant's framing fault, and where the whole car plant's map sets each
 * amount. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, perform } from '../sim';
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
});
