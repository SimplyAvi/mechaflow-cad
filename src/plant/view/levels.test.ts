/* What the shop and cell levels say about the car plant: how the framing fault spreads along the body shop's line,
 * the framing cell's robots and machines by group, its readings the most urgent first, and what its alarm means. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, perform, runUntil } from '../sim';
import { alarmMeaning, cellGroups, readingsAt, shopOnly, spreadWords } from './levels';

/** The car plant with nobody acting, at the framing station's clamp cylinder failure, 12 minutes into the shift, or a
 * span after it. */
const afterFramingFault = (seconds = 1) => {
  const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
  advance(sim, 12 * 60 + seconds);
  return sim;
};

/** The car plant with nobody acting, a minute into the shift, with a drill started at one station. */
const drilled = (station: string, equipment: string, mode: string) => {
  const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
  advance(sim, 60);
  expect(perform(sim, 'ken', 'inject-fault', { station, equipment, mode }).ok).toBe(true);
  return sim;
};

describe('a shop level', () => {
  // Intent: a shop's level draws only that shop's line.
  it('keeps only the shop\'s own stations and area', () => {
    const shop = shopOnly(carPlant, 'body');
    expect(shop.areas.map(area => area.id)).toEqual(['body']);
    expect(shop.stations.map(station => station.id)).toEqual(['underbody', 'sides', 'framing', 'respot', 'closures', 'inspection', 'rework']);
  });

  // Intent: option A's line view says in words that a stop spreads both ways: the stations before it block once the
  // buffers between fill, and the ones after it starve. Half an hour after the framing gate fails, with nobody acting,
  // the underbody and body side conveyors (4 bodies each) are full and the three conveyors after framing (3 each) are
  // empty. The rework booth waits only for rejects, so the stop does not explain it.
  it('says the framing fault blocks the cells before it and starves the line after it', () => {
    const sim = afterFramingFault(30 * 60);
    expect(spreadWords(sim, 'body')).toEqual([
      'Framing station is stopped by a fault.',
      'Before it, Underbody cell and Body side cell are blocked: full, with nowhere to send.',
      'After it, Respot line, Closures cell and Inline measuring are starved: nothing arrives.',
    ]);
  });

  it('says the stations before and after still work while the buffers between fill and empty', () => {
    const sim = afterFramingFault();
    expect(spreadWords(sim, 'body')).toEqual([
      'Framing station is stopped by a fault.',
      'Before it, Underbody cell and Body side cell still work while the buffers between fill up.',
      'After it, Respot line, Closures cell and Inline measuring still work through what is already past it.',
    ]);
  });

  // Intent: every stopped station is named. The paint repair booth only sands out what the paint scan rejects, so its
  // stop holds up the rejects alone: they queue in its 4-body buffer, and only once that is full does the scan block.
  it('names a stopped repair booth and what its stop holds up', () => {
    const sim = drilled('paint-repair', 'polishers', 'pad');
    expect(spreadWords(sim, 'paint')).toEqual([
      'Paint repair booth is stopped by a fault.',
      'Rejects wait for it in Bodies for paint repair, and the rest of the line runs on until that is full; then Paint scan blocks.',
    ]);
  });

  // Intent: a station waiting for another reason is still said, even before or after a stop. Five minutes after the
  // framing fault, with nobody acting, the paint shop's pretreatment has run out of bodies from the body shop; a
  // stuck colour valve then stops the paint booth after it. The repair booth feeds the booth's queue, so it sits
  // before the stop, while the oven and the scan after it work on.
  it('names a station before a stop that another shop starves', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    expect(runUntil(sim, now => now.stations.pretreat.status === 'starved', carPlant.shiftSeconds)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'topcoat', equipment: 'exterior', mode: 'colour-valve' }).ok).toBe(true);
    expect(spreadWords(sim, 'paint')).toEqual([
      'Paint booth is stopped by a fault.',
      'Before it, Sealing line and Paint repair booth still work while the buffers between fill up.',
      'After it, Paint oven and Paint scan still work through what is already past it.',
      'Pretreatment and electrocoat is starved, waiting on another shop.',
    ]);
  });
});

describe('a cell level', () => {
  // Intent: option A's cell drawing marks the robots and machines by group and the group that failed. The framing
  // station has 8 spot welding robots around its gate, and its scripted failure is the gate's clamp cylinder.
  it('groups the framing cell\'s robots and machines and marks the failed gate', () => {
    const sim = afterFramingFault();
    expect(cellGroups(sim, 'framing').map(group => ({ letter: group.letter, name: group.equipment.name, count: group.count, place: group.place, state: group.state })))
      .toEqual([
        { letter: 'A', name: '8 spot welding robots', count: 8, place: 'around', state: 'ok' },
        { letter: 'B', name: 'Framing gate', count: 1, place: 'on-line', state: 'failed' },
      ]);
  });

  // Intent: the failed group is marked whatever it is. The trim line's skillet conveyor is the moving floor its team
  // works on, and its drive fault stops the line.
  it('marks a failed conveyor as the group that carries the work', () => {
    const sim = drilled('ga-trim', 'skillet', 'drive');
    expect(cellGroups(sim, 'ga-trim').map(group => [group.letter, group.equipment.name, group.place, group.state])).toEqual([
      ['A', '14 assemblers', 'around', 'ok'],
      ['B', '2 cobots', 'around', 'ok'],
      ['C', 'Skillet conveyor', 'conveyor', 'failed'],
    ]);
  });

  /** The car plant run by its simulated crew until a wear warning at a station. */
  const atWarning = (station: string) => {
    const sim = createSimulation(carPlant, { seed: 7 });
    const warned = runUntil(sim, now => now.alarms.some(alarm => alarm.station === station && alarm.kind === 'warning'), carPlant.shiftSeconds);
    expect(warned).toBe(true);
    return sim;
  };

  // Intent: option A lists a cell's readings against their normal band and marks a part wearing before its alarm.
  // The respot line's caps were last changed late in the shift before (6.85 mm against a fresh 6 and a limit of 8),
  // so they pass their warning level of 7.4 mm early in this one and its robots read as worn.
  it('marks a group worn once its reading passes its warning level', () => {
    const sim = atWarning('respot');
    const [first] = readingsAt(sim, 'respot');
    expect([first.equipment.name, first.signal.name, first.zone]).toEqual(['16 spot welding robots', 'Electrode cap face diameter', 'warning']);
    expect(first.value).toBeGreaterThanOrEqual(7.4);
    expect(cellGroups(sim, 'respot').map(group => group.state)).toEqual(['worn']);
  });

  // Intent: a part that asked for maintenance stays marked until it is put right. Fault found on the cell level:
  // tip dressing takes half a millimetre off the respot caps every ten bodies, so two minutes after their warning the
  // reading was back under 7.4 mm and the drawing said "No fault" beside the open warning.
  it('keeps a group worn after a routine brings its reading back under the warning level', () => {
    const sim = atWarning('respot');
    advance(sim, sim.now + 2 * 60);
    const [first] = readingsAt(sim, 'respot');
    expect(first.value).toBeLessThan(7.4);
    expect([first.zone, first.warned]).toEqual(['normal', true]);
    expect(cellGroups(sim, 'respot').map(group => group.state)).toEqual(['worn']);
  });

  // Intent: option A shows the reading that leads to trouble first. The differential line lists its lathes' tool
  // wear before its backlash probe's drift; when the probe's drift passes its warning level (8 of a limit of 12 µm)
  // the lathes' tools, though further through their life, are short of their warning level of 85%, so the probe leads.
  it('puts a reading past its warning level first, whichever machine it is on', () => {
    const sim = atWarning('diff-line');
    expect(readingsAt(sim, 'diff-line').map(reading => [`${reading.equipment.id}/${reading.signal.id}`, reading.zone])).toEqual([
      ['backlash/probe-drift', 'warning'],
      ['lathes/tool-wear', 'normal'],
    ]);
  });
});

describe('an alarm\'s meaning', () => {
  // Intent: option A's alarm response gives the likely cause and what happens if nobody acts, after ISA-18.2's
  // alarm rationalisation. The framing gate's clamp cylinder fails without warning; the framing station makes a
  // body every 56 s, so each hour it stands about 64 bodies are not made there.
  it('gives the framing fault\'s cause and what a stop costs each hour', () => {
    const sim = afterFramingFault();
    const alarm = sim.alarms.find(candidate => candidate.station === 'framing')!;
    expect(alarmMeaning(sim, alarm)).toEqual({
      cause: 'Framing gate: clamp cylinder failure, a failure no reading warns of.',
      ifNobodyActs: 'Framing station stays stopped: the stations before it block as their buffers fill, and the ones after it starve. Each hour it stands, about 64 bodies are not made here.',
    });
  });

  // Intent: a wear warning says what wears and how long is left before its limit; the respot caps make weak welds
  // past their warning level, more the nearer they get to their limit. Each body adds about 0.052 mm and tip dressing
  // takes 0.5 mm back every ten, so the caps gain 0.002 mm a body: from 7.4 to 7.45 mm the 8 mm limit is 4 h 12 min
  // to 4 h 35 min of 55 s bodies away.
  it('gives a wear warning\'s cause and the time left before its limit', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    runUntil(sim, now => now.alarms.some(alarm => alarm.station === 'respot' && alarm.kind === 'warning'), carPlant.shiftSeconds);
    const alarm = sim.alarms.find(candidate => candidate.station === 'respot' && candidate.kind === 'warning')!;
    const meaning = alarmMeaning(sim, alarm);
    expect(meaning.cause).toBe('Wear: the electrode cap face diameter of the 16 spot welding robots is past its warning level of 7.4 mm.');
    expect(meaning.ifNobodyActs).toMatch(/^It makes some bad parts already, weak spot weld, and more the nearer it gets to its limit of 8 mm, about 4 h \d+ min of running away\.$/);
  });

  // Intent: what a stop costs counts every unit a cycle makes. The cylinder head foundry casts eight heads every
  // 300 s, two in each of its four dies, so each hour it stands 12 cycles of 8, 96 heads, are not made.
  it('counts every casting a cycle makes in what a stop costs each hour', () => {
    const sim = drilled('head-castings', 'core-setters', 'grip');
    const alarm = sim.alarms.find(candidate => candidate.station === 'head-castings')!;
    expect(alarmMeaning(sim, alarm).ifNobodyActs).toMatch(/ Each hour it stands, about 96 cylinder head castings are not made here\.$/);
  });
});
