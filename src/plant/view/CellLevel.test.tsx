/* What the cell level draws for a reading that falls toward trouble, the palletiser gripper's vacuum, and which
 * alarms it answers: one that is shelved is not the cell's open alarm. */
import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, perform, type Simulation } from '../sim';
import { CellLevel } from './CellLevel';

/** The soap plant a little way into its shift, the gripper's vacuum put at a value of a real, worn gripper. */
const withVacuum = (value: number): Simulation => {
  const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
  advance(sim, 3600);
  sim.stations.palletiser.signals['gripper/vacuum-loss'] = value;
  return sim;
};

const cellOf = (sim: Simulation) => render(<CellLevel sim={sim} station="palletiser" person="marta" onAct={() => undefined} />);

describe('the cell level for a reading that falls', () => {
  // Intent: goal item 2: a reading with falls: true was read as rising: its band was drawn zero or negative wide and
  // the trend chart marked the first point as past its warning level. The gripper vacuum starts at 25.6% and warns
  // as it sinks, so a value above its warning level is normal and below its limit is at its limit.
  it('draws the normal, warning and limit bands of the gripper vacuum with a width each, and the zone it reads', () => {
    const sim = withVacuum(25.6);
    const signal = sim.def.stations.find(station => station.id === 'palletiser')!.equipment.find(item => item.id === 'gripper')!.signals!.find(item => item.id === 'vacuum-loss')!;
    expect(signal.falls).toBe(true);
    const { getByRole, container } = cellOf(sim);
    const item = within(getByRole('region', { name: 'Readings' })).getAllByRole('listitem').find(entry => entry.textContent!.includes('gripper vacuum'))!;
    expect(item).toHaveTextContent('Normal');
    const [normal, warning, limit] = ['normal', 'warning', 'limit'].map(band => item.querySelector(`.plant-band-${band}`)!);
    for (const rect of [normal, warning, limit]) expect(Number(rect.getAttribute('width'))).toBeGreaterThan(0);
    expect(container.querySelector('.plant-trend-band')).not.toBeNull();
    expect(Number(container.querySelector('.plant-trend-band')!.getAttribute('height'))).toBeGreaterThan(0);
    expect(container.querySelector('.plant-trend-crossed')).toBeNull();
  });

  it('puts the worn gripper in its warning band and the trend chart marks where it crossed', () => {
    const sim = withVacuum(25.6);
    const run = sim.stations.palletiser;
    const signal = sim.def.stations.find(station => station.id === 'palletiser')!.equipment.find(item => item.id === 'gripper')!.signals!.find(item => item.id === 'vacuum-loss')!;
    run.signals['gripper/vacuum-loss'] = signal.warn - 1;
    sim.trends['palletiser/gripper/vacuum-loss'] = [[sim.now - 600, signal.start], [sim.now - 300, signal.warn + 1], [sim.now, signal.warn - 1]];
    const { getByRole, container } = cellOf(sim);
    const item = within(getByRole('region', { name: 'Readings' })).getAllByRole('listitem').find(entry => entry.textContent!.includes('gripper vacuum'))!;
    expect(item).toHaveTextContent('Past its warning level');
    const [circle] = [...container.querySelectorAll('.plant-trend-crossed circle')];
    const cx = Number(circle.getAttribute('cx'));
    const points = container.querySelector('.plant-trend-line')!.getAttribute('points')!.split(' ').map(point => Number(point.split(',')[0]));
    expect(cx).toBeCloseTo(points[2], 1);
    expect(Number(item.querySelector('.plant-band-now')!.getAttribute('cx'))).toBeGreaterThan(Number(item.querySelector('.plant-band-warning')!.getAttribute('x')));
  });
});

describe('the cell level\'s alarm response', () => {
  // Intent: goal item 3: shelved and held-back alarms are not the cell's open alarm, as in the alarm list.
  it('says no alarm is open once the operator shelves the one at the station', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
    advance(sim, 3600);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'palletiser', equipment: 'gripper', mode: 'vacuum-loss' }).ok).toBe(true);
    const alarm = sim.alarms.find(candidate => candidate.station === 'palletiser')!;
    expect(alarm).toBeDefined();
    const { getByRole, unmount } = cellOf(sim);
    expect(getByRole('region', { name: 'Alarm response' })).toHaveTextContent(alarm.id);
    unmount();
    expect(perform(sim, 'ines', 'shelve', { station: 'palletiser', alarm: alarm.id, reason: 'Known and being repaired', minutes: 30 }).ok).toBe(true);
    const again = cellOf(sim);
    expect(again.getByRole('region', { name: 'Alarm response' })).toHaveTextContent('No alarm is open at');
  });
});
