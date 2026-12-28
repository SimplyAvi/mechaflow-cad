import { describe, expect, it } from 'vitest';
import { mf1 } from './design';
import { bySystemLines, nextSort, partLines, search, sorted, sortText, type PartLine, type Sort } from './partsView';

/* The car lab's first step was asked to show the parts list in "Structured and Flattened parts views with search",
 * the search labelled "Find a part, number or material" in the approved design. These hold which lines a search keeps,
 * the order a column header puts them in and how they group under their systems, read against the MF-1's own file. */

const lines = partLines(mf1);
const numbers = (list: readonly PartLine[]): string[] => list.map(line => line.part.number);

describe('the search of the parts list', () => {
  it('keeps every line while it is empty or only spaces', () => {
    expect(search(lines, '')).toHaveLength(251);
    expect(search(lines, '   ')).toHaveLength(251);
  });

  it('finds a part by its name in any letter case', () => {
    expect(numbers(search(lines, 'spark'))).toEqual(['MF1-ENG-062']);
    expect(numbers(search(lines, 'SPARK Plug'))).toEqual(['MF1-ENG-062']);
  });

  it('finds parts by their number', () => {
    const brakes = search(lines, 'mf1-brk');
    expect(brakes).toHaveLength(11);
    expect(new Set(brakes.map(line => line.system.id))).toEqual(new Set(['brakes']));
  });

  it('finds parts by their material, which no name or number holds', () => {
    expect(numbers(search(lines, 'Aluminum casting alloy A319')))
      .toEqual(['MF1-ENG-001', 'MF1-ENG-003', 'MF1-ENG-020', 'MF1-ENG-038', 'MF1-ENG-049', 'MF1-ENG-055', 'MF1-DRV-005']);
  });

  it('keeps only the lines that hold every word, in whichever order the words come', () => {
    // "coil" alone also finds the pencil ignition coil, MF1-ENG-061.
    expect(numbers(search(lines, 'coil'))).toEqual(['MF1-CHS-003', 'MF1-CHS-009', 'MF1-ENG-061']);
    expect(numbers(search(lines, 'coil spring'))).toEqual(['MF1-CHS-003', 'MF1-CHS-009']);
    expect(numbers(search(lines, 'spring coil'))).toEqual(['MF1-CHS-003', 'MF1-CHS-009']);
  });

  it('keeps no line for words no line has', () => {
    expect(search(lines, 'zzz')).toEqual([]);
  });
});

describe('sorting the flattened parts list', () => {
  const press = (sort: Sort, ...keys: Parameters<typeof nextSort>[1][]): Sort => keys.reduce(nextSort, sort);

  it('starts in the order of the downloaded files: the systems and their assemblies in the design’s order', () => {
    expect(numbers(lines).slice(0, 3)).toEqual(['MF1-BDY-001', 'MF1-BDY-002', 'MF1-BDY-003']);
    expect(numbers(lines).at(-1)).toBe('MF1-FLD-007');
    expect(sorted(lines, null)).toEqual(lines);
  });

  it('sorts a mass from the largest on the first press, from the smallest on the second, and lets go on the third', () => {
    expect(press(null, 'line')).toEqual({ key: 'line', descending: true });
    expect(press(null, 'line', 'line')).toEqual({ key: 'line', descending: false });
    expect(press(null, 'line', 'line', 'line')).toBeNull();
  });

  it('sorts words from A on the first press and from Z on the second', () => {
    expect(press(null, 'name')).toEqual({ key: 'name', descending: false });
    expect(press(null, 'name', 'name')).toEqual({ key: 'name', descending: true });
    expect(press(null, 'name', 'name', 'name')).toBeNull();
  });

  it('starts over on another column', () => {
    expect(press(null, 'line', 'line', 'name')).toEqual({ key: 'name', descending: false });
  });

  it('puts the heaviest line first and the lightest last, as numbers', () => {
    const heaviest = sorted(lines, { key: 'line', descending: true });
    // The two 28 kg body side outer panels are the heaviest line; the piston pin circlips, 0.008 kg together, the lightest.
    expect(heaviest[0]!.part.number).toBe('MF1-BDY-005');
    expect(heaviest[0]!.lineKg).toBe(56);
    expect(heaviest.at(-1)!.part.number).toBe('MF1-ENG-013');
    // Read as text, 9.6 kg would come before 56 kg and 10.5 kg after 100 kg; as numbers no line outweighs the one before it.
    expect(heaviest.every((line, index) => index === 0 || line.lineKg <= heaviest[index - 1]!.lineKg)).toBe(true);
    expect(numbers(sorted(lines, { key: 'line', descending: false })).at(-1)).toBe('MF1-BDY-005');
  });

  it('keeps every line once, whichever way it sorts', () => {
    for (const sort of [{ key: 'line', descending: true }, { key: 'name', descending: false }, { key: 'quantity', descending: true }] as const) {
      expect(new Set(numbers(sorted(lines, sort)))).toEqual(new Set(numbers(lines)));
      expect(sorted(lines, sort)).toHaveLength(251);
    }
  });

  it('sorts names from A to Z, the one that starts with a number first', () => {
    const byName = sorted(lines, { key: 'name', descending: false });
    expect(byName[0]!.part.name).toBe('12 V battery, 60 Ah, AGM for stop-start');
    expect(byName.at(-1)!.part.name).toBe('Windshield');
  });

  it('reads a number in a word as a number: nylon 6 comes before nylon 12', () => {
    const materials = sorted(lines, { key: 'material', descending: false }).map(line => line.material);
    // Read one character at a time, "Nylon 12" and "Nylon 46" would come before "Nylon 6".
    expect([...new Set(materials)].filter(material => material.startsWith('Nylon')))
      .toEqual(['Nylon 6, 30 percent glass fiber', 'Nylon 12', 'Nylon 46', 'Nylon 66, 35 percent glass fiber']);
  });

  it('leaves lines that tie in the order of the downloaded files', () => {
    const bySource = sorted(lines, { key: 'source', descending: false });
    // 213 lines are bought and 38 made; "Buy" sorts before "Make".
    expect(bySource.slice(0, 213).every(line => line.source === 'Buy')).toBe(true);
    expect(numbers(bySource.slice(213))).toEqual(numbers(lines.filter(line => line.source === 'Make')));
  });

  it('says how the lines are sorted', () => {
    expect(sortText(null)).toBe('in the order of the downloaded files');
    expect(sortText({ key: 'line', descending: true })).toBe('sorted by line mass, largest first');
    expect(sortText({ key: 'line', descending: false })).toBe('sorted by line mass, smallest first');
    expect(sortText({ key: 'name', descending: true })).toBe('sorted by part name, Z to A');
  });
});

describe('the structured parts list', () => {
  it('lists the thirteen systems in the design’s order, their lines adding up to the whole list', () => {
    const systems = bySystemLines(mf1, lines);
    expect(systems.map(item => item.system.id)).toEqual(['body', 'chassis', 'brakes', 'wheels', 'engine', 'drivetrain', 'fuel', 'exhaust', 'cooling',
      'electrical', 'controls', 'interior', 'fluids']);
    expect(systems.reduce((sum, item) => sum + item.lines, 0)).toBe(251);
    expect(systems.reduce((sum, item) => sum + item.pieces, 0)).toBe(517);
    expect(systems.reduce((sum, item) => sum + item.massKg, 0)).toBeCloseTo(1170.808, 3);
  });

  it('puts the engine’s 76 lines under its ten assemblies and no other system’s line among them', () => {
    const engine = bySystemLines(mf1, lines).find(item => item.system.id === 'engine')!;
    expect(engine.assemblies).toHaveLength(10);
    const under = engine.assemblies.flatMap(group => group.lines);
    expect(under).toHaveLength(76);
    expect(under.every(line => line.part.number.startsWith('MF1-ENG-'))).toBe(true);
    expect([engine.lines, engine.pieces, engine.kept]).toEqual([76, 251, 76]);
    expect(engine.massKg).toBeCloseTo(102.848, 3);
  });

  it('lists only the systems a search finds a line in, with the lines it found and the whole system’s totals', () => {
    const found = bySystemLines(mf1, search(lines, 'coil'));
    expect(found.map(item => [item.system.id, item.kept, item.lines])).toEqual([['chassis', 2, 15], ['engine', 1, 76]]);
    expect(found[1]!.assemblies.map(group => [group.assembly.name, numbers(group.lines)]))
      .toEqual([['Fuel injection, ignition and engine control', ['MF1-ENG-061']]]);
    expect(bySystemLines(mf1, search(lines, 'zzz'))).toEqual([]);
  });
});
