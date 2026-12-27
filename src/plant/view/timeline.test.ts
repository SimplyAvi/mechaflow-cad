/* The shift timeline's marks for the car plant's seeded shift, with every role played by the simulated crew: the framing
 * station's clamp failure at 06:12, the Respot line's electrode caps changed from 07:10, two jams at 07:52 and the
 * block machining line's tools changed from 08:34, and the waits they caused in the shops either side. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, perform, type RoleId } from '../sim';
import { stopsOf, timelineOf } from './timeline';

/** The seeded shift this many seconds in. */
const shiftAt = (seconds: number) => {
  const sim = createSimulation(carPlant, { seed: 7 });
  advance(sim, seconds);
  return sim;
};
const THREE_HOURS = 3 * 3600;
const shop = (role: RoleId, area: string, sim = shiftAt(THREE_HOURS)) => timelineOf(sim, role).shops.find(lane => lane.area === area)!;

describe('the shift timeline', () => {
  // Intent: the plant screen's timeline (the shift swimlanes of plant design C, MEC-90) marks each stop in its shop's
  // lane from the status it stopped in to the one it ran again from, naming each status it went through once. The
  // framing station also dressed its weld tips for 25 s at 06:09, a routine that is part of running and no stop.
  it("marks each stop in its shop's lane from when it stopped to when it ran again", () => {
    expect(shop('team-leader', 'body').stops).toEqual([
      {
        station: 'framing', from: 720, to: 2920, statuses: ['faulted', 'locked-out', 'in-repair', 'awaiting-restart'],
        words: 'Framing station stopped by a fault, then locked out, in repair and waiting for restart approval, 06:12 to 06:48, 37 min',
      },
      {
        station: 'respot', from: 4234, to: 5234, statuses: ['planned-stop', 'locked-out', 'in-repair', 'awaiting-restart'],
        words: 'Respot line stopped for planned maintenance, then locked out, in repair and waiting for restart approval, 07:10 to 07:27, 17 min',
      },
    ]);
  });

  // Intent: a stop names every status it went through, one that lasted no time included. With the clock paused, a
  // person at the screen locks the cell out and starts the repair in one instant, and later takes the lock off, tests
  // and has the restart approved in another: the lockout and the wait for approval are still named.
  it('names each status a stop went through, one that lasted no time included', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    const framing = { station: 'framing' };
    advance(sim, 12 * 60 + 1);
    expect(perform(sim, 'priya', 'dispatch', { ...framing, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', framing).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', framing).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    expect(perform(sim, 'sam', 'unlock', framing).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', framing).ok).toBe(true);
    expect(perform(sim, 'dana', 'approve-restart', framing).ok).toBe(true);
    // Stopped at 720 s; sent at 721 s, on site 4 min later and repairing for 25 min: running again at 2461 s.
    expect(stopsOf(sim, 'framing')).toEqual([{
      station: 'framing', from: 720, to: 2461, statuses: ['faulted', 'locked-out', 'in-repair', 'awaiting-restart'],
      words: 'Framing station stopped by a fault, then locked out, in repair and waiting for restart approval, 06:12 to 06:41, 29 min',
    }]);
  });

  // Intent: a stop still going on, and its work order, run to now on the timeline.
  it('runs a stop and its work order to now while they last', () => {
    const sim = shiftAt(1800);
    expect(shop('team-leader', 'body', sim).stops).toEqual([{
      station: 'framing', from: 720, to: null, statuses: ['faulted', 'locked-out', 'in-repair'],
      words: 'Framing station stopped by a fault, then locked out and in repair, 06:12 to now, 18 min',
    }]);
    expect(timelineOf(sim, 'team-leader').repairs).toEqual([{
      order: 'WO-0001', station: 'framing', from: 720, to: null,
      parts: [
        { from: 720, to: 780, lane: 'team-leader', current: false },
        { from: 780, to: 1020, lane: 'maintenance', current: false },
        { from: 1020, to: 1140, lane: 'maintenance', current: false },
        { from: 1140, to: 1800, lane: 'maintenance', current: true },
      ],
      words: 'WO-0001 at Framing station, 06:12 to now, 18 min: Sam Ortiz is repairing the framing gate, done at 06:44.',
    }]);
  });

  // Intent: a shop's lane shows when the whole shop waited on its neighbours, so a stop's knock-on effect up and down
  // the plant reads at a glance: the press shop had no room while the body shop was stopped and the paint shop had
  // nothing to paint.
  it('marks when a whole shop waited on its neighbours', () => {
    expect(shop('team-leader', 'press').waits.map(wait => wait.words)).toEqual([
      'Press shop had no room for its work, 06:34 to 06:49, 15 min',
      'Press shop had no room for its work, 07:13 to 07:27, 14 min',
    ]);
    expect(shop('team-leader', 'paint').waits.map(wait => wait.words)).toEqual([
      'Paint shop had nothing to work on, 06:24 to 06:51, 27 min',
      'Paint shop had nothing to work on, 07:17 to 07:29, 13 min',
    ]);
  });

  // Intent: the gap between one unit and the next on a line is no wait. Every station of the engine and gearbox
  // assembly shop waits together for up to about a minute at a time between engines, and its lane stays clear.
  it('counts no wait shorter than two minutes', () => {
    expect(shop('team-leader', 'powertrain').waits).toEqual([]);
  });

  // Intent: the repairs lane lays each work order out from report to close in the steps it took, each part in the lane
  // of the role that took the step it leads up to: the team leader sends a technician after a minute, the technician
  // walks 4 min, locks out, repairs for 25 min, takes the lock off and runs the test, and the team leader approves.
  it('lays out each work order in the steps it took, each in the lane of who took it', () => {
    const repair = timelineOf(shiftAt(THREE_HOURS), 'team-leader').repairs!.find(item => item.order === 'WO-0001')!;
    expect(repair.parts.map(part => [part.from, part.to, part.lane])).toEqual([
      [720, 780, 'team-leader'], [780, 1020, 'maintenance'], [1020, 1140, 'maintenance'], [1140, 2650, 'maintenance'],
      [2650, 2680, 'maintenance'], [2680, 2860, 'maintenance'], [2860, 2920, 'team-leader'],
    ]);
    expect(repair.words).toBe('WO-0001 at Framing station, 06:12 to 06:48, 37 min: Closed at 06:48.');
  });

  // Intent: the alarms lane marks each alarm at its time, with its priority and what it said.
  it('marks each alarm at its time with its priority', () => {
    expect(timelineOf(shiftAt(THREE_HOURS), 'team-leader').alarms!.map(alarm => alarm.words)).toEqual([
      'A-0001 at 06:12, priority 2, high: Framing station stopped: Framing gate, clamp cylinder failure.',
      'A-0002 at 07:05, priority 4, low: Maintenance due soon: 16 spot welding robots, electrode cap face diameter 7.44 mm (warning at 7.4, limit 8).',
      'A-0003 at 07:52, priority 3, medium: Bumper moulding cell stopped: 2 take-out robots, fascia dropped.',
      'A-0004 at 07:52, priority 3, medium: Press line A stopped: 6 crossbar transfer feeders, double blank or misfeed.',
      'A-0005 at 08:34, priority 4, low: Maintenance due soon: 6 horizontal machining centres, cutting tool wear 85.02 % of life (warning at 85, limit 100).',
    ]);
  });

  // Intent: each role sees on the timeline only what it sees elsewhere on the screen (the standing direction on roles
  // with limits on what each may see): every role sees the shops' lanes, the repairs lane only a role that sees work
  // orders and the alarms lane only a role that sees alarms.
  it('shows each role only the lanes it may see', () => {
    const sim = shiftAt(THREE_HOURS);
    const lanes = (role: RoleId) => {
      const line = timelineOf(sim, role);
      return [...line.shops.map(lane => lane.name), ...(line.repairs ? ['Repairs'] : []), ...(line.alarms ? ['Alarms'] : [])];
    };
    const shops = ['Press shop', 'Body shop', 'Paint shop', 'Foundry and forge', 'Machining shop', 'Engine and gearbox assembly', 'Module shop', 'General assembly', 'End of line'];
    expect(lanes('team-leader')).toEqual([...shops, 'Repairs', 'Alarms']);
    expect(lanes('operator')).toEqual([...shops, 'Alarms']);
    expect(lanes('admin')).toEqual(shops);
  });
});
