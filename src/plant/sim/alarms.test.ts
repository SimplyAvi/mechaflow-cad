/* An alarm's life on the plant layer, on the lemonade plant with upkeep: a reading that passes its warning and then
 * its alarm level, the list an operator reads, shelving, the return to normal and a flood. */
import { describe, expect, it } from 'vitest';
import { lemonadeFlowsheet } from '../../test/lemonadePlant';
import { FILL_RATE, PUMP_VIBRATION, upkeepShift } from '../../test/lemonadeUpkeep';
import {
  advance, alarmFigures, alarmList, alarmState, flooding, pendingSteps, perform, runUntil, stackLight, type Simulation,
} from './index';

const SHIFT = 8 * 3600;
const vibration = (sim: Simulation): number => sim.stations.transfer.signals['pump/vibration'];
const pumpLight = (sim: Simulation) => stackLight(sim, lemonadeFlowsheet.symbols.find(symbol => symbol.id === 'pump')!);
const pumpAlarms = (sim: Simulation) => sim.alarms.filter(alarm => alarm.station === 'transfer' && alarm.kind !== 'hold');
/** One transfer of a batch runs the pump for 600 s, so each adds this much to a reading that rises by the hour. */
const PER_TRANSFER = PUMP_VIBRATION.risePerHour * 600 / 3600;

const dip = (sim: Simulation) => perform(sim, 'eli', 'inject-fault', { station: 'filler', disturbance: 'dip' });
const restart = (sim: Simulation, station: string) => perform(sim, 'ana', 'restart', { station });

describe('condition readings and their alarms', () => {
  // Intent: requirement 4, a condition reading crosses a warning and then an alarm limit, with a work order from it,
  // while the machine still runs.
  it('warns at the warning level, alarms at the alarm level on the same work order, and stops the machine only at the limit', () => {
    const sim = upkeepShift();
    expect(pumpLight(sim).warning).toBe(false);

    expect(runUntil(sim, current => pumpAlarms(current).length === 1, SHIFT)).toBe(true);
    expect(vibration(sim)).toBeCloseTo(PUMP_VIBRATION.start + 2 * PER_TRANSFER, 9);
    const order = sim.workOrders.find(candidate => candidate.station === 'transfer')!;
    expect(order).toMatchObject({ kind: 'predictive', equipment: 'pump', mode: 'bearing', state: 'requested' });
    expect(pumpAlarms(sim)[0]).toMatchObject({ priority: 'low', kind: 'warning', workOrder: order.id });
    // The batch it moved is held for the laboratory, which lights the pump blue until the release.
    expect(runUntil(sim, current => current.stations.transfer.status !== 'held', SHIFT)).toBe(true);
    expect(pumpLight(sim)).toMatchObject({ lamp: 'amber', warning: true });

    expect(runUntil(sim, current => pumpAlarms(current).length === 2, SHIFT)).toBe(true);
    expect(vibration(sim)).toBeCloseTo(PUMP_VIBRATION.start + 3 * PER_TRANSFER, 9);
    expect(pumpAlarms(sim)[1]).toMatchObject({
      priority: 'medium', kind: 'warning', workOrder: order.id,
      text: 'Lobe pump: bearing vibration 5.8 mm/s, past its alarm level of 5.6 (limit 8.9).',
      next: 'Send a technician now: it stops at 8.9 mm/s.',
    });
    expect(order.history[order.history.length - 1].text).toBe('Bearing vibration passed its alarm level of 5.6 mm/s: do it now.');
    expect(sim.workOrders.filter(candidate => candidate.station === 'transfer')).toHaveLength(1);
    expect(sim.stations.transfer.fault).toBeNull();

    expect(runUntil(sim, current => current.stations.transfer.fault !== null, SHIFT)).toBe(true);
    expect(vibration(sim)).toBe(PUMP_VIBRATION.limit);
    expect(order.kind).toBe('corrective');
    expect(pumpAlarms(sim)[2]).toMatchObject({ priority: 'high', kind: 'fault', workOrder: order.id });
    expect(pumpLight(sim).lamp).toBe('red');
    // The trend the screen draws: one point a transfer, the last held at the limit.
    expect(sim.trends['transfer/pump/vibration'].map(([, value]) => Math.round(value * 10) / 10)).toEqual([3.8, 4.8, 5.8, 6.8, 7.8, 8.8, 8.9]);
  });
});

describe('a reading that falls toward trouble', () => {
  // Intent: requirement 3 names readings that fall as a machine wears (a fouled membrane's flow, a gripper's vacuum);
  // they warn, alarm and stop at levels below their healthy value.
  it('warns and alarms as it falls past each level, and never reads past its limit', () => {
    const sim = upkeepShift();
    const fillerAlarms = (current: Simulation) => current.alarms.filter(alarm => alarm.station === 'filler' && alarm.equipment === 'valve');
    expect(runUntil(sim, current => fillerAlarms(current).length === 1, SHIFT)).toBe(true);
    // A point a drum from 100: the tenth drum brings it to its warning level of 90.
    expect(sim.stations.filler.cycles).toBe(10);
    expect(sim.stations.filler.signals['valve/flow']).toBe(FILL_RATE.warn);
    expect(fillerAlarms(sim)[0].priority).toBe('low');
    expect(runUntil(sim, current => fillerAlarms(current).length === 2, SHIFT)).toBe(true);
    expect(sim.stations.filler.cycles).toBe(20);
    expect(fillerAlarms(sim)[1]).toMatchObject({ priority: 'medium', text: 'Filling valve: fill rate 80 % of new, past its alarm level of 80 (limit 70).' });
    advance(sim, SHIFT);
    expect(sim.stations.filler.cycles).toBeGreaterThan(30);
    expect(sim.stations.filler.signals['valve/flow']).toBe(FILL_RATE.limit);
    // A clogged nozzle makes bad drums and does not stop the filler.
    expect(sim.stations.filler.fault).toBeNull();
    expect(sim.stations.filler.madeBad).toBeGreaterThan(0);
  });
});

describe('the alarm list', () => {
  // Intent: requirement 4, alarms by priority with the ISA-18.2 states; requirement 5, the operator acknowledges.
  it('lists alarms by priority, the newest first, and follows each from unacknowledged to returned to normal', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(dip(sim).ok).toBe(true);
    const [fillerTrip, labellerTrip] = sim.alarms;
    expect([fillerTrip, labellerTrip].map(alarm => [alarm.station, alarm.kind, alarm.priority])).toEqual([['filler', 'trip', 'low'], ['labeller', 'trip', 'low']]);
    expect(alarmState(fillerTrip)).toBe('unacknowledged');

    expect(restart(sim, 'filler').ok).toBe(true);
    expect(alarmState(fillerTrip)).toBe('returned');
    expect(alarmList(sim)).toContain(fillerTrip);
    expect(perform(sim, 'ana', 'acknowledge', { station: 'filler', alarm: fillerTrip.id }).ok).toBe(true);
    expect(alarmState(fillerTrip)).toBe('normal');
    expect(alarmList(sim)).not.toContain(fillerTrip);

    expect(perform(sim, 'ana', 'acknowledge', { station: 'labeller', alarm: labellerTrip.id }).ok).toBe(true);
    expect(alarmState(labellerTrip)).toBe('acknowledged');

    advance(sim, 160);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
    advance(sim, 220);
    expect(restart(sim, 'labeller').ok).toBe(true);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'labeller', equipment: 'head', mode: 'label-jam' }).ok).toBe(true);
    advance(sim, 280);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'transfer', equipment: 'pump', mode: 'bearing' }).ok).toBe(true);
    // The two high alarms lead, the newer first; the labeller's low jam comes last though it is newer than the valve's.
    expect(alarmList(sim).map(alarm => [alarm.priority, alarm.station, alarm.at])).toEqual([['high', 'transfer', 280], ['high', 'filler', 160], ['low', 'labeller', 220]]);
    expect(alarmFigures(sim)).toMatchObject({ open: { critical: 0, high: 2, medium: 0, low: 1 }, unacknowledged: 3, shelved: 0 });
  });

  // Intent: requirement 5, the operator shelves an alarm with a reason and a time limit; requirement 4, the shelved state.
  it('shelves an alarm for a reason and a limited time, and puts it back on the list when the time is up', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => pumpAlarms(current).length === 1, SHIFT)).toBe(true);
    const alarm = pumpAlarms(sim)[0];
    const target = { station: 'transfer', alarm: alarm.id };

    expect(perform(sim, 'cal', 'shelve', { ...target, reason: 'Kit is on its way', minutes: 30 })).toEqual({
      ok: false, reason: 'a maintenance technician may not shelve an alarm; ask an operator, team leader or shift supervisor.',
    });
    expect(perform(sim, 'ana', 'shelve', { ...target, minutes: 30 })).toEqual({ ok: false, reason: 'say why: a shelved alarm carries its reason.' });
    expect(perform(sim, 'ana', 'shelve', { ...target, reason: 'Kit is on its way' })).toEqual({ ok: false, reason: 'say for how long: a shelved alarm comes back by itself.' });
    expect(perform(sim, 'ana', 'shelve', { ...target, reason: 'Kit is on its way', minutes: 90 })).toEqual({ ok: false, reason: 'an alarm is shelved for 60 minutes at most.' });
    expect(alarmState(alarm)).toBe('unacknowledged');

    const at = sim.now;
    expect(perform(sim, 'ana', 'shelve', { ...target, reason: 'Kit is on its way', minutes: 30 }).ok).toBe(true);
    expect(alarm.shelved).toEqual({ person: 'ana', at, until: at + 1800, reason: 'Kit is on its way' });
    expect(alarmState(alarm)).toBe('shelved');
    expect(alarmList(sim)).not.toContain(alarm);
    expect(pendingSteps(sim).some(step => step.target.alarm === alarm.id)).toBe(false);

    advance(sim, at + 1800);
    expect(alarmState(alarm)).toBe('unacknowledged');
    expect(alarmList(sim)).toContain(alarm);
    expect(sim.log.filter(entry => entry.kind === 'alarm' && entry.at === at + 1800).map(entry => entry.text)).toContain(`${alarm.id} is back from the shelf: its time is up.`);

    expect(perform(sim, 'ana', 'shelve', { ...target, reason: 'Kit is on its way', minutes: 30 }).ok).toBe(true);
    expect(perform(sim, 'ana', 'unshelve', target).ok).toBe(true);
    expect(alarmState(alarm)).toBe('unacknowledged');
  });

  // Intent: design decision, an alarm of a priority the plant's rules name is answered, never shelved.
  it('refuses to shelve an alarm of a priority the plant never shelves', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
    const alarm = sim.alarms[0];
    expect(alarm.priority).toBe('high');
    expect(perform(sim, 'ana', 'shelve', { station: 'filler', alarm: alarm.id, reason: 'Busy', minutes: 10 })).toEqual({ ok: false, reason: 'a high alarm is never shelved: answer it.' });
    expect(alarm.shelved).toBeNull();
  });

  // Intent: requirement 4, flood suppression: past ten alarms in ten minutes the alarms that can wait are held back.
  it('holds low alarms back once more than ten come in ten minutes, lets a high one through, and ends the flood when the rate falls', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    for (let round = 0; round < 5; round += 1) {
      expect(dip(sim).ok).toBe(true);
      expect(restart(sim, 'filler').ok).toBe(true);
      expect(restart(sim, 'labeller').ok).toBe(true);
    }
    expect(sim.alarms).toHaveLength(10);
    expect(flooding(sim)).toBe(false);

    expect(dip(sim).ok).toBe(true);
    expect(flooding(sim)).toBe(true);
    const [eleventh, twelfth] = sim.alarms.slice(10);
    expect([alarmState(eleventh), alarmState(twelfth)]).toEqual(['held-back', 'held-back']);
    expect(alarmList(sim)).toHaveLength(10);
    expect(pendingSteps(sim).some(step => step.action === 'acknowledge' && step.target.alarm === eleventh.id)).toBe(false);
    expect(alarmFigures(sim)).toMatchObject({ flooding: true, floods: 1, heldBack: 2 });

    expect(perform(sim, 'eli', 'inject-fault', { station: 'transfer', equipment: 'pump', mode: 'bearing' }).ok).toBe(true);
    const high = sim.alarms[12];
    expect(high.priority).toBe('high');
    expect(alarmState(high)).toBe('unacknowledged');
    expect(alarmList(sim)[0]).toBe(high);

    // The labeller is restarted while the flood lasts: its held-back alarm returned to normal and asks for nothing.
    expect(restart(sim, 'labeller').ok).toBe(true);
    advance(sim, 699);
    expect(flooding(sim)).toBe(true);
    advance(sim, 700);
    expect(flooding(sim)).toBe(false);
    expect(alarmState(eleventh)).toBe('unacknowledged');
    expect(alarmState(twelfth)).toBe('held-back');
    expect(sim.log.filter(entry => entry.kind === 'flood').map(entry => entry.text)).toEqual([
      'Alarm flood: 11 alarms in 10 minutes. Low and medium alarms are held back until it is over.',
      'Alarm flood over after 10 min; 1 held-back alarm is back on the list.',
    ]);
  });
});
