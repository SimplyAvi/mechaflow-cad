/* The dish soap plant's safety and roles, through the engine: an emergency stop needs a person to reset it and then to
 * restart; a tank or the reactor that reaches its high-high limit trips and waits for a person; protective equipment,
 * permits, bypasses and spill response follow the order the design gives (docs/dish-soap-plant.md, "Safety" and
 * "People in the loop"); each role does only its own part and is told whom to ask. Expected values are typed here. */
import { describe, expect, it } from 'vitest';
import { advance, causeTime, createSimulation, materialBalance, pendingSteps, perform, ROLES, type PlantDefinition, type RoleId, type Simulation } from '../../sim';
import { dishSoapPlant } from './index';

const everyoneBut = (...roles: RoleId[]): RoleId[] => ROLES.filter(role => !roles.includes(role));

/** The plant with machines that neither wear nor break, so only what a test starts happens. */
const sound: PlantDefinition = {
  ...dishSoapPlant,
  stations: dishSoapPlant.stations.map(station => ({ ...station, equipment: station.equipment.map(item => ({ ...item, failureModes: [], signals: [], tasks: [] })) })),
  disturbances: [],
};

/** Steps the plant on until the station trips, so a test acts while the reading is still above its limit. */
function untilTripped(sim: Simulation, station: string, limit = 3 * 3600): void {
  const end = sim.now + limit;
  while (sim.stations[station].status !== 'tripped' && sim.now < end) advance(sim, sim.now + 30);
  expect(sim.stations[station].status).toBe('tripped');
}

describe('an emergency stop', () => {
  // Intent: "emergency stops ... that need a person to reset and then restart": nothing starts by itself.
  it('stops the zone, is reset by a floor role, and then waits for a person to restart each station', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'admin') });
    advance(sim, 3000);
    expect(perform(sim, 'kofi', 'emergency-stop', { station: 'filler' })).toEqual({
      ok: true, text: 'Kofi Mensah pressed the emergency stop at FL-403 filler and CP-404 capper; Packaging line L-401 stopped (11 stations).',
    });
    expect(sim.stations.filler.status).toBe('safety-stop');
    expect(perform(sim, 'kofi', 'restart', { station: 'filler' })).toEqual({ ok: false, reason: 'reset the safety stop at the cell first.' });
    expect(perform(sim, 'noor', 'reset', { station: 'filler' })).toEqual({ ok: false, reason: 'an administrator may not reset a safety stop; ask an operator, team leader or maintenance technician.' });
    expect(perform(sim, 'kofi', 'reset', { station: 'filler' }).ok).toBe(true);
    advance(sim, sim.now + 300);
    expect(sim.stations.filler.status).toBe('safety-stop');
    expect(perform(sim, 'kofi', 'restart', { station: 'filler' }).ok).toBe(true);
    expect(sim.stations.filler.status).toBe('working');
  });
});

describe('the downtime of a stop for safety', () => {
  // Intent: downtime by cause: an emergency stop is a safety stop, even while a repair an operator asked
  // for at the station still waits for its technician, which stops nothing yet.
  it('counts an emergency stop as a safety stop while a repair asked for at the station waits for its technician', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'maintenance', 'admin') });
    advance(sim, 3000);
    const heads = dishSoapPlant.stations.find(station => station.id === 'filler')!.equipment.find(item => item.id === 'filling-heads')!;
    const mode = heads.failureModes.find(candidate => candidate.cause !== 'jam')!;
    expect(perform(sim, 'kofi', 'call-maintenance', { station: 'filler', equipment: heads.id, mode: mode.id, reason: 'One head drips' }).ok).toBe(true);
    expect(perform(sim, 'kofi', 'emergency-stop', { station: 'filler' }).ok).toBe(true);
    advance(sim, 3600);
    expect(sim.stations.filler.status).toBe('safety-stop');
    expect(causeTime(sim, 'filler')).toMatchObject({ 'safety-stop': 600 });
    expect(Object.keys(causeTime(sim, 'filler'))).not.toContain('waiting-technician');
  });

  // Intent: safety and downtime by cause: a high-high trip waits for its reading to come back and for the
  // supervisor's approval, which is lost to the trip, not to a minor stop or to the want of an operator.
  it('counts a reactor trip on its temperature as a trip on a process limit until the restart', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'engineer', 'supervisor') });
    advance(sim, 900);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', reading: 'tt-311b' }).ok).toBe(true);
    untilTripped(sim, 'reactor');
    const trippedAt = sim.now;
    advance(sim, sim.now + 1800);
    expect(perform(sim, 'owen', 'approve-restart', { station: 'reactor' }).ok).toBe(true);
    expect(perform(sim, 'ines', 'restart', { station: 'reactor' }).ok).toBe(true);
    const time = causeTime(sim, 'reactor');
    expect(time['process-trip']).toBeGreaterThanOrEqual(sim.now - trippedAt - 30);
    expect(time['process-trip']).toBeLessThanOrEqual(sim.now - trippedAt);
    expect(Object.keys(time)).not.toContain('minor-stop');
    expect(Object.keys(time)).not.toContain('waiting-operator');
  });
});

describe('a zone restart', () => {
  // Intent: restart is each station's and nothing starts by itself: restarting one station of a reset zone leaves a
  // station whose guard someone opened since, which still waits for its own restart.
  it('restarts only the station asked, and leaves a neighbour with an open guard stopped and waiting', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator') });
    advance(sim, 3000);
    expect(perform(sim, 'kofi', 'emergency-stop', { station: 'filler' }).ok).toBe(true);
    expect(perform(sim, 'kofi', 'reset', { station: 'filler' }).ok).toBe(true);
    expect(perform(sim, 'kofi', 'open-guard', { station: 'labeller' }).ok).toBe(true);
    expect(perform(sim, 'kofi', 'restart', { station: 'filler' })).toEqual({ ok: true, text: 'Kofi Mensah restarted FL-403 filler and CP-404 capper.' });
    expect(sim.stations.filler.status).toBe('working');
    expect(sim.stations.labeller).toMatchObject({ status: 'safety-stop', guardOpen: true, needsRestart: true });
  });
});

describe('a spill and protective equipment', () => {
  // Intent: "chemical hazards with protective equipment" and "spill response": a person at the screen dresses for the
  // chemical first, and what is cleaned up out of the bund goes to wastewater, so the balance still closes.
  it('is cleaned up only by someone wearing what the sheet asks for, and the balance closes', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'engineer') });
    advance(sim, 1000);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'unload-caustic', tank: 'tk-113' }).ok).toBe(true);
    expect(sim.safety.spills).toMatchObject([{ id: 'SP-01', tank: 'tk-113', bund: 'bund-caustic', quantity: 200, cleanedAt: null }]);
    expect(perform(sim, 'ines', 'clean-spill', { station: 'unload-caustic' })).toEqual({
      ok: false, reason: 'put on protective equipment first: nitrile gloves, chemical goggles and a face shield, for sodium hydroxide 50%.',
    });
    expect(perform(sim, 'ines', 'wear-ppe', { station: 'unload-caustic' }).ok).toBe(true);
    expect(perform(sim, 'ines', 'wear-ppe', { station: 'unload-caustic' })).toEqual({ ok: false, reason: 'you are wearing it already.' });
    expect(perform(sim, 'ines', 'clean-spill', { station: 'unload-caustic' })).toEqual({
      ok: true, text: 'Inés Duarte cleaned up SP-01: 200 kg pumped from the bund to WW-601 equalisation tank.',
    });
    advance(sim, sim.now + 3600);
    expect(Math.abs(materialBalance(sim)!.unaccounted)).toBeLessThan(0.001);
  });
});

describe('a high-high trip', () => {
  // Intent: "high-high trips for tank overfill": the unloading station stops at 95 % of the brim, and it will not
  // restart while the tank is still above its high limit of 90 %.
  it('stops an unloading station at an overfilling tank and refuses a restart until the level is back under high', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'engineer') });
    advance(sim, 1000);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'unload-caustic', reading: 'level-tk-113' }).ok).toBe(true);
    untilTripped(sim, 'unload-caustic');
    expect(sim.alarms.filter(alarm => alarm.priority === 'critical').map(alarm => alarm.text)).toEqual([
      expect.stringMatching(/^TK-113 level reached its high-high limit \(9[5-9]\.\d % of the brim, trip at 95\): U-101 unloading caustic soda tripped\.$/),
    ]);
    const refused = perform(sim, 'ines', 'restart', { station: 'unload-caustic' });
    expect(refused).toEqual({ ok: false, reason: 'TK-113 level is still 95.4 % of the brim, above its high level of 90: wait for it to come down.' });
    expect(sim.safety.trips).toBe(1);
  });

  // Intent: "high-high trips for ... the neutralization temperature", restart approved by a supervisor: the supervisor
  // approves, then an operator restarts; nobody else approves and an operator cannot restart before the approval.
  it('stops the reactor at a temperature of 40 °C, and a supervisor approves the restart that an operator then makes', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'engineer', 'supervisor') });
    advance(sim, 900);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', reading: 'tt-311b' }).ok).toBe(true);
    untilTripped(sim, 'reactor');
    expect(sim.alarms.some(alarm => alarm.priority === 'critical' && alarm.text.startsWith('R-311 temperature reached its high-high limit'))).toBe(true);
    expect(perform(sim, 'owen', 'approve-restart', { station: 'reactor' })).toEqual({ ok: false, reason: 'R-311 temperature is still 40.5 °C, above its high level of 35: wait for it to come down.' });
    advance(sim, sim.now + 1800);
    expect(perform(sim, 'ines', 'restart', { station: 'reactor' })).toEqual({ ok: false, reason: 'R-311 premix reactor tripped: a shift supervisor approves the restart first.' });
    expect(perform(sim, 'ines', 'approve-restart', { station: 'reactor' })).toEqual({ ok: false, reason: 'an operator may not approve a restart after a repair; ask a team leader or shift supervisor.' });
    expect(perform(sim, 'owen', 'approve-restart', { station: 'reactor' })).toEqual({
      ok: true, text: 'Owen Clarke approved the restart of R-311 premix reactor after its trip; an operator restarts it.',
    });
    expect(sim.stations.reactor.status).toBe('tripped');
    expect(perform(sim, 'ines', 'restart', { station: 'reactor' })).toEqual({ ok: true, text: 'Inés Duarte restarted R-311 premix reactor.' });
    expect(sim.stations.reactor.status).not.toBe('tripped');
  });
});

describe('a repair inside a vessel', () => {
  // Intent: "permits (confined space ...)" and "lockout enforced": the lock waits for a permit a supervisor signed, and
  // the restart waits for the permit to be closed.
  it('needs a signed confined space permit before the lock, and a closed one before the restart', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'engineer', 'supervisor', 'maintenance') });
    advance(sim, 1000);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload' }).ok).toBe(true);
    const order = 'WO-0001';
    expect(perform(sim, 'owen', 'dispatch', { station: 'reactor', workOrder: order, technician: 'marta' }).ok).toBe(true);
    advance(sim, sim.now + 1800);
    expect(perform(sim, 'marta', 'lock', { station: 'reactor', workOrder: order })).toEqual({
      ok: false, reason: 'put on protective equipment first: nitrile gloves, chemical goggles, a face shield, rubber gloves and an apron, for sodium hydroxide 50%.',
    });
    expect(perform(sim, 'marta', 'wear-ppe', { station: 'reactor' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'lock', { station: 'reactor', workOrder: order })).toEqual({
      ok: false, reason: 'this is confined space entry: ask for a permit and have the shift supervisor sign it before the lockout.',
    });
    expect(perform(sim, 'marta', 'request-permit', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'marta', 'issue-permit', { station: 'reactor', permit: 'P-001' })).toEqual({ ok: false, reason: 'a maintenance technician may not sign a work permit; ask a shift supervisor.' });
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'lock', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'marta', 'try-start', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'marta', 'find-cause', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'marta', 'close-permit', { station: 'reactor', permit: 'P-001' })).toEqual({ ok: false, reason: 'WO-0001 is not finished: close P-001 once the work is done and everyone is out.' });
    advance(sim, sim.now + 600);
    expect(perform(sim, 'marta', 'repair', { station: 'reactor', workOrder: order }).ok).toBe(true);
    advance(sim, sim.now + 3600);
    expect(perform(sim, 'marta', 'unlock', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'marta', 'verify', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'ines', 'sign-off', { station: 'reactor', workOrder: order }).ok).toBe(true);
    expect(perform(sim, 'owen', 'approve-restart', { station: 'reactor', workOrder: order })).toMatchObject({ ok: false, reason: expect.stringContaining('P-001') });
    expect(perform(sim, 'marta', 'close-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    expect(perform(sim, 'owen', 'approve-restart', { station: 'reactor', workOrder: order }).ok).toBe(true);
  });
});

describe('a permit that lapsed', () => {
  // Intent: a permit that ran out before the lockout is no permit: the lock is refused and a new one can be asked for,
  // so the repair is never stuck behind a permit nobody may close or replace.
  it('is replaced by a new request, and the lock waits for the new signature', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'engineer', 'supervisor', 'maintenance') });
    advance(sim, 1000);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload' }).ok).toBe(true);
    expect(perform(sim, 'owen', 'dispatch', { station: 'reactor', workOrder: 'WO-0001', technician: 'marta' }).ok).toBe(true);
    advance(sim, sim.now + 1800);
    expect(perform(sim, 'marta', 'wear-ppe', { station: 'reactor' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'request-permit', { station: 'reactor', workOrder: 'WO-0001' }).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    advance(sim, sim.now + 121 * 60);
    expect(perform(sim, 'marta', 'lock', { station: 'reactor', workOrder: 'WO-0001' })).toEqual({
      ok: false, reason: 'this is confined space entry: ask for a permit and have the shift supervisor sign it before the lockout.',
    });
    expect(perform(sim, 'marta', 'request-permit', { station: 'reactor', workOrder: 'WO-0001' }).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-002' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'lock', { station: 'reactor', workOrder: 'WO-0001' }).ok).toBe(true);
  });

  // Intent: a permit holds for the whole job: it cannot be closed while the repair goes on, and once it has run out
  // after the lockout, nobody verifies zero energy, finds the cause or repairs under it until a new one is signed.
  it('stops each later step once it has run out, and cannot be closed during the repair', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: everyoneBut('operator', 'engineer', 'supervisor', 'maintenance') });
    advance(sim, 1000);
    const order = { station: 'reactor', workOrder: 'WO-0001' };
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload' }).ok).toBe(true);
    expect(perform(sim, 'owen', 'dispatch', { ...order, technician: 'marta' }).ok).toBe(true);
    advance(sim, sim.now + 1800);
    expect(perform(sim, 'marta', 'wear-ppe', { station: 'reactor' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'request-permit', order).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'lock', order).ok).toBe(true);
    advance(sim, sim.now + 121 * 60);
    const lapsed = { ok: false, reason: 'this is confined space entry and its permit is no longer in force: ask for a new one and have the shift supervisor sign it before going on.' };
    expect(perform(sim, 'marta', 'try-start', order)).toEqual(lapsed);
    expect(pendingSteps(sim).filter(step => step.target.workOrder === 'WO-0001').map(step => step.action)).toEqual(['request-permit']);
    expect(perform(sim, 'marta', 'request-permit', order).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-002' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'try-start', order).ok).toBe(true);
    advance(sim, sim.now + 121 * 60);
    expect(perform(sim, 'marta', 'find-cause', order)).toEqual(lapsed);
    expect(perform(sim, 'marta', 'request-permit', order).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-003' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'find-cause', order).ok).toBe(true);
    advance(sim, sim.now + 121 * 60);
    expect(perform(sim, 'marta', 'repair', order)).toEqual(lapsed);
    expect(perform(sim, 'marta', 'request-permit', order).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-004' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'repair', order).ok).toBe(true);
    expect(perform(sim, 'marta', 'close-permit', { station: 'reactor', permit: 'P-004' })).toEqual({ ok: false, reason: 'WO-0001 is not finished: close P-004 once the work is done and everyone is out.' });
  });
});

describe('an interlock bypass', () => {
  // Intent: "interlock bypass approved by a supervisor": an operator asks with a reason through a permit, the
  // supervisor signs it, the machine keeps running with the guard open while an alarm stays up, and the stop comes
  // back when the permit is closed or its time ends with the guard still open.
  it('is asked for by an operator, signed by a supervisor, shown by an alarm, and ended by Close or by its time', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'supervisor', 'maintenance') });
    advance(sim, 3000);
    expect(perform(sim, 'noor', 'bypass-interlock', { station: 'filler', reason: 'x', minutes: 5 })).toEqual({ ok: false, reason: 'an administrator may not bypass an interlock; ask an operator, team leader or maintenance technician.' });
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', minutes: 10 })).toEqual({ ok: false, reason: 'say why: a bypass is signed with its reason.' });
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', reason: 'clear a label jam', minutes: 45 })).toEqual({ ok: false, reason: 'a bypass lasts 30 minutes at most.' });
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', reason: 'clear a label jam', minutes: 10 })).toEqual({
      ok: true, text: 'Kofi Mensah asked a shift supervisor for a bypass of the interlocks at FL-403 filler and CP-404 capper for 10 minutes (P-001): clear a label jam',
    });
    expect(sim.stations.filler.bypass).toBeNull();
    expect(perform(sim, 'kofi', 'issue-permit', { station: 'filler', permit: 'P-001' })).toEqual({ ok: false, reason: 'an operator may not sign a work permit; ask a shift supervisor.' });
    expect(perform(sim, 'owen', 'issue-permit', { station: 'filler', permit: 'P-001' }).ok).toBe(true);
    expect(sim.safety.permits[0]).toMatchObject({ id: 'P-001', def: 'interlock-bypass', requestedBy: 'kofi', issuedBy: 'owen', reason: 'clear a label jam', closedAt: null });
    expect(sim.alarms.filter(alarm => alarm.active && alarm.text.startsWith('The interlocks of FL-403')).length).toBe(1);
    expect(perform(sim, 'kofi', 'open-guard', { station: 'filler' }).ok).toBe(true);
    advance(sim, sim.now + 300);
    expect(sim.stations.filler.status).toBe('working');
    expect(perform(sim, 'owen', 'close-permit', { station: 'filler', permit: 'P-001' }).ok).toBe(true);
    expect(sim.stations.filler.status).toBe('safety-stop');
    expect(sim.alarms.some(alarm => alarm.active && alarm.text.startsWith('The interlocks of FL-403'))).toBe(false);
  });

  // Intent: a bypass is bounded: with the guard open at the end of its time the machine stops by itself.
  it('ends by itself after its minutes, and a guard still open then stops the machine', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'supervisor') });
    advance(sim, 3000);
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', reason: 'clear a label jam', minutes: 10 }).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'filler', permit: 'P-001' }).ok).toBe(true);
    expect(perform(sim, 'kofi', 'open-guard', { station: 'filler' }).ok).toBe(true);
    advance(sim, sim.now + 400);
    expect(sim.stations.filler.status).toBe('working');
    advance(sim, sim.now + 300);
    expect(sim.stations.filler.status).toBe('safety-stop');
    expect(sim.safety.permits[0].closedAt).not.toBeNull();
  });

  // Intent: a bypass lasts for its own permit's time: one closed early does not end the next one at its old time.
  it('lasts its own minutes when an earlier bypass at the machine was closed early', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'supervisor') });
    advance(sim, 3000);
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', reason: 'clear a label jam', minutes: 10 }).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'filler', permit: 'P-001' }).ok).toBe(true);
    advance(sim, 3120);
    expect(perform(sim, 'owen', 'close-permit', { station: 'filler', permit: 'P-001' }).ok).toBe(true);
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', reason: 'set a guide rail', minutes: 10 }).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'filler', permit: 'P-002' }).ok).toBe(true);
    advance(sim, 3700);
    expect(sim.stations.filler.bypass).toMatchObject({ permit: 'P-002', until: 3720 });
    advance(sim, 3730);
    expect(sim.stations.filler.bypass).toBeNull();
  });
});

describe('a restart after an emergency stop', () => {
  // Intent: ISA-18.2, an alarm clears when its condition ends: a restart leaves the bypass alarm up while the bypass is
  // in force, and a spill alarm up until the spill is cleaned up, and clears the emergency stop's own alarm.
  it('clears the emergency stop\'s alarm and leaves a bypass in force and a spill not cleaned up on the list', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'supervisor', 'engineer') });
    advance(sim, 3000);
    expect(perform(sim, 'kofi', 'bypass-interlock', { station: 'filler', reason: 'clear a label jam', minutes: 20 }).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'filler', permit: 'P-001' }).ok).toBe(true);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'unload-caustic', tank: 'tk-113' }).ok).toBe(true);
    for (const station of ['filler', 'unload-caustic']) {
      expect(perform(sim, 'kofi', 'emergency-stop', { station }).ok).toBe(true);
      expect(perform(sim, 'kofi', 'reset', { station }).ok).toBe(true);
      expect(perform(sim, 'kofi', 'restart', { station }).ok).toBe(true);
    }
    const active = sim.alarms.filter(alarm => alarm.active && alarm.kind === 'safety').map(alarm => alarm.text.split(':')[0]);
    expect(active).toEqual(['The interlocks of FL-403 filler and CP-404 capper are bypassed (P-001)', 'Spill at U-101 unloading caustic soda']);
  });
});

describe('roles', () => {
  // Intent: "each role sees and does only its own part, and is refused with the reason otherwise".
  it('refuses each action to a role that does not own it, and says whom to ask', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: everyoneBut('operator', 'admin', 'engineer', 'maintenance', 'quality', 'supervisor') });
    advance(sim, 600);
    expect(perform(sim, 'noor', 'emergency-stop', { station: 'filler' }).ok).toBe(false);
    expect(perform(sim, 'ines', 'sample', { station: 'transfer' })).toEqual({ ok: false, reason: 'an operator may not draw a batch sample; ask a quality inspector.' });
    expect(perform(sim, 'ines', 'reject-batch', { station: 'transfer' })).toEqual({ ok: false, reason: 'an operator may not reject a batch; ask a quality inspector.' });
    expect(perform(sim, 'hana', 'bypass-interlock', { station: 'filler', reason: 'x', minutes: 5 })).toEqual({ ok: false, reason: 'a quality inspector may not bypass an interlock; ask an operator, team leader or maintenance technician.' });
    expect(perform(sim, 'hana', 'adjust-process', { station: 'filler' })).toEqual({ ok: false, reason: 'a quality inspector may not adjust the process; ask an operator or team leader.' });
    expect(perform(sim, 'ines', 'request-permit', { station: 'reactor' })).toEqual({ ok: false, reason: 'an operator may not ask for a work permit; ask a maintenance technician.' });
  });
});

describe('the hazards of the stations that receive CAPB and dye', () => {
  // Intent: goal item 1: the CAPB tanker's station showed SLES 70% PPE and first aid. CAPB 30% has its own sheet
  // (H318 serious eye damage, H412), and the dye is a 1% solution with no classified hazard.
  it('names CAPB for its unloading station and no hazard for the dye', () => {
    const sim = createSimulation(sound, { seed: 1, simulated: [] });
    const at = (id: string) => sim.def.stations.find(station => station.id === id)!.hazards ?? [];
    expect(at('unload-capb').map(hazard => hazard.name)).toEqual(['CAPB 30% (cocamidopropyl betaine)']);
    expect(at('unload-capb')[0].basis.text).toContain('H318');
    expect(at('decant-dye')).toEqual([]);
    expect(at('unload-sles').map(hazard => hazard.name)).toEqual(['SLES 70%']);
  });
});
