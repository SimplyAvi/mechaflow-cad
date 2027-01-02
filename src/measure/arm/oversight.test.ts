// @vitest-environment node
/* Who may do what with the arm assist in use. Intent (the goal: "roles for the wearer, a helper, a clinician and a
 * technician, each seeing and doing only what it may; only a clinician signs off the fit and changes limits; only a
 * technician records a repair; the wearer and a helper can always stop it", "recording a repair clears the fault and logs
 * it", "restarting takes a deliberate two-step action", "on a stop or a power loss the arm holds, then lowers", and "an
 * overview with hours of use, lifts, faults, repairs and sign-offs"): on the design for simulated arm 12, each role's
 * actions and views are its own and another role's are refused, saying who may, and logged; a broken cable made to happen
 * stops the arm, and a technician's repair clears it; one press never restarts the arm; an empty battery lowers it on the
 * hold-up bank; and the overview adds up what happened. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { newAssembly } from '../../precision/documents';
import { SAMPLE_ARMS } from '../sample/arms';
import { faultsOf, LIMITS } from './faults';
import { act, alertOf, HISTORY, overviewOf, phaseAt, sees, startSession, type Act, type Role, type Session } from './oversight';
import { drawArm, inputsOf, withSimulatedArm } from './progress';
import { armDesign } from './standard';
import { armAt, AT_THE_SIDE, HELD_OUT } from './stopping';

const design = armDesign(inputsOf(drawArm(withSimulatedArm(withPerson(newAssembly('Arm arm-12'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(arm => arm.id === 'arm-12')!), 2), 2)!);
const faults = faultsOf({ design, limits: LIMITS });
const ROLES: Role[] = ['wearer', 'helper', 'clinician', 'technician'];

/** Each step in turn, as [who, what, when]: the session after them, and what each was told. */
function run(steps: readonly [Role, Act, number][], from: Session = startSession()) {
  let session = from;
  const said: { done: boolean; said: string }[] = [];
  for (const [role, what, atS] of steps) {
    const outcome = act(session, faults, role, what, atS);
    session = outcome.session;
    said.push({ done: outcome.done, said: outcome.said });
  }
  return { session, said };
}

describe('each role does only its own', () => {
  it('lets every role stop the arm', () => {
    for (const role of ROLES) {
      const { session, said } = run([[role, { action: 'stop' }, 1]]);
      expect(said[0]!.done, role).toBe(true);
      expect(session.stopped).toMatchObject({ atS: 1, by: role, cause: role === 'wearer' ? 'button' : 'app' });
    }
  });

  it('refuses a helper’s repair, saying only a technician may, and leaves the fault open', () => {
    const { session, said } = run([['helper', { action: 'make-fault', faultId: 'cable-slack:elbow' }, 1], ['helper', { action: 'record-repair', faultId: 'cable-slack:elbow' }, 20]]);
    expect(said[1]).toEqual({ done: false, said: 'Only a technician may record a repair.' });
    expect(session.open.map(item => item.faultId)).toEqual(['cable-slack:elbow']);
    expect(session.repairs).toEqual([]);
    expect(session.log.at(-1)).toEqual({ atS: 20, role: 'helper', action: 'record-repair', outcome: 'refused', text: 'Only a technician may record a repair.' });
  });

  it('refuses a technician’s or a helper’s sign-off and limit change; only a clinician’s is done', () => {
    for (const role of ['wearer', 'helper', 'technician'] as const) {
      const { session, said } = run([[role, { action: 'sign-off' }, 5], [role, { action: 'set-limit', limits: { elbowDeg: 120 } }, 6]]);
      expect(said.map(item => item.said)).toEqual(['Only a clinician may sign off the fit.', 'Only a clinician may change the limits.']);
      expect(session.signOffs).toHaveLength(1);
      expect(session.limits).toEqual(LIMITS);
    }
    const { session } = run([['clinician', { action: 'sign-off' }, 5], ['clinician', { action: 'set-limit', limits: { elbowDeg: 120 } }, 6]]);
    expect(session.signOffs.at(-1)).toEqual({ atS: 5, text: 'Fit signed off' });
    expect(session.limits).toEqual({ shoulderDeg: 142, elbowDeg: 120 });
  });

  it('keeps a limit inside the range daily activities take', () => {
    const { session } = run([['clinician', { action: 'set-limit', limits: { shoulderDeg: 170, elbowDeg: 10 } }, 1]]);
    expect(session.limits).toEqual({ shoulderDeg: 142, elbowDeg: 30 });
  });

  it('refuses a clinician’s restart and taking it off, and the shoulder release to the wearer', () => {
    const { said } = run([['clinician', { action: 'stop' }, 0], ['clinician', { action: 'reset-stop' }, 12], ['clinician', { action: 'harness-off' }, 12], ['wearer', { action: 'free-cables' }, 12]]);
    expect(said.map(item => item.said)).toEqual([
      'Stopped in the app: the arm holds, then lowers to the side.',
      'The wearer, a helper or a technician may reset the stop.',
      'A helper or a technician may take the harness off.',
      'A helper or a technician may pull the shoulder release.',
    ]);
  });

  it('shows the wearer what they notice, a helper the faults, a technician the overview and a clinician the limits too', () => {
    const views = ['notice', 'faults', 'repair', 'overview', 'limits'] as const;
    const seen = (role: Role) => views.filter(view => sees(role, view));
    expect(seen('wearer')).toEqual(['notice']);
    expect(seen('helper')).toEqual(['faults', 'repair']);
    expect(seen('technician')).toEqual(['faults', 'repair', 'overview']);
    expect(seen('clinician')).toEqual(['faults', 'repair', 'overview', 'limits']);
  });
});

describe('a fault, its repair and the restart', () => {
  it('stops the arm on a broken cable, and a technician’s recorded repair clears it and logs it', () => {
    const made = run([['helper', { action: 'make-fault', faultId: 'cable-slack:elbow' }, 1]]);
    expect(made.session.stopped).toMatchObject({ atS: 1, cause: 'fault', faultId: 'cable-slack:elbow', reset: false });
    expect(made.session.motion).toMatchObject({ kind: 'lower', power: 'motors', from: HELD_OUT, to: AT_THE_SIDE });
    expect(alertOf(made.session, faults)).toEqual({ colour: 'red', flashHz: 2, pulses: 10, severity: 'stop' });
    const { session, said } = run([['technician', { action: 'record-repair', faultId: 'cable-slack:elbow' }, 20]], made.session);
    expect(said[0]).toEqual({ done: true, said: 'Repair recorded: elbow cable slack or broken is cleared.' });
    expect(session.open).toEqual([]);
    expect(session.faults).toEqual([{ faultId: 'cable-slack:elbow', name: 'Elbow cable slack or broken', severity: 'stop', atS: 1, clearedS: 20 }]);
    expect(session.repairs).toEqual([{ atS: 20, faultId: 'cable-slack:elbow', name: 'Elbow cable slack or broken', spares: [expect.objectContaining({ kind: 'bought', name: '3.2 mm (1/8 in) HMPE braided cord' })] }]);
    expect(session.log.map(line => [line.role, line.action, line.outcome])).toEqual([['helper', 'make-fault', 'done'], ['technician', 'record-repair', 'done']]);
    // Repaired, the arm stays stopped, its light red and steady, until it is restarted.
    expect(alertOf(session, faults)).toEqual({ colour: 'red', flashHz: null, pulses: 1, severity: null });
  });

  it('keeps a stopped arm’s light red and steady when a fault that leaves the arm working happens meanwhile', () => {
    // The bug this guards: a warning's yellow light, which tells the wearer the arm still helps at half, shown on a stopped arm.
    const working = run([['helper', { action: 'make-fault', faultId: 'motor-hot:elbow' }, 4]]);
    expect(alertOf(working.session, faults)).toEqual({ colour: 'yellow', flashHz: 0.6, pulses: 3, severity: 'warning' });
    const stopped = run([['wearer', { action: 'stop' }, 0], ['helper', { action: 'make-fault', faultId: 'motor-hot:elbow' }, 4]]);
    expect(alertOf(stopped.session, faults)).toEqual({ colour: 'red', flashHz: null, pulses: 1, severity: null });
  });

  it('never restarts on one press: the stop is reset, then the arm restarted, once it is down at the side', () => {
    // Stopped at 0 s from held out: held 2 s, then 9 s down at 10° a second, so down at 11 s.
    const { session, said } = run([
      ['wearer', { action: 'stop' }, 0],
      ['wearer', { action: 'restart' }, 12],
      ['wearer', { action: 'reset-stop' }, 12],
      ['wearer', { action: 'restart' }, 12],
    ]);
    expect(said.map(item => item.done)).toEqual([true, false, true, true]);
    expect(said[1]!.said).toBe('Reset the stop first: restarting takes two steps, so one press can never start the arm.');
    expect(said[2]!.said).toBe('Stop button twisted out. It does not start the arm: press Restart for that.');
    expect(session.stopped).toBeNull();
    expect(session.motion).toEqual({ kind: 'still', arm: AT_THE_SIDE });
  });

  it('will not restart while the arm is still coming down, or with a fault that stops it still open', () => {
    const lowering = run([['helper', { action: 'stop' }, 0], ['helper', { action: 'reset-stop' }, 3], ['helper', { action: 'restart' }, 5]]);
    expect(lowering.said[2]).toEqual({ done: false, said: 'Wait until the arm is down at the side.' });
    const faulty = run([['helper', { action: 'make-fault', faultId: 'motor-stall:elbow' }, 0], ['helper', { action: 'reset-stop' }, 12], ['helper', { action: 'restart' }, 12]]);
    expect(faulty.said[2]).toEqual({ done: false, said: 'Repair first: elbow motor stalled or over current.' });
    expect(faulty.session.stopped).not.toBeNull();
  });

  it('pulls the shoulder release and takes the harness off only once the arm is down, and restarts only once it is back on', () => {
    const { session, said } = run([
      ['helper', { action: 'stop' }, 0],
      ['helper', { action: 'free-cables' }, 4],
      ['helper', { action: 'free-cables' }, 11],
      ['helper', { action: 'harness-off' }, 12],
      ['helper', { action: 'reset-stop' }, 13],
      ['helper', { action: 'restart' }, 13],
      ['helper', { action: 'refit' }, 30],
      ['helper', { action: 'restart' }, 31],
    ]);
    expect(said.map(item => item.done)).toEqual([true, false, true, true, true, false, true, true]);
    expect(said[1]!.said).toBe('Stop the arm and wait until it is down at the side: the release frees the cables, which would let a raised arm fall.');
    expect(said[5]!.said).toBe('The arm assist is not on: put the harness back on and the arm back on its frame first.');
    expect(session.stopped).toBeNull();
  });

  it('lowers the arm on the hold-up bank when the battery goes empty, at the same speed', () => {
    const { session } = run([['wearer', { action: 'make-fault', faultId: 'battery-empty' }, 4]]);
    expect(session.stopped).toMatchObject({ atS: 4, cause: 'power', faultId: 'battery-empty' });
    expect(session.motion).toMatchObject({ kind: 'lower', power: 'reserve', seconds: 9 });
    // Held to 6 s, then 90° of shoulder in 9 s: halfway, 45°, at 10.5 s; down at 15 s.
    expect(armAt(session.motion, 5.9).arm).toEqual(HELD_OUT);
    expect(armAt(session.motion, 10.5).arm.flexionDeg).toBeCloseTo(45, 6);
    expect(phaseAt(session, 15)).toBe('down');
    expect(alertOf(session, faults)).toMatchObject({ colour: 'red', flashHz: 2 });
  });
});

describe('the overview', () => {
  it('adds the time in use and a lift to the use before, with the fault, its repair and the sign-off', () => {
    // An hour held out, stopped and down by 3611 s, then restarted and one lift.
    const { session } = run([
      ['wearer', { action: 'stop' }, 3600],
      ['wearer', { action: 'reset-stop' }, 3620],
      ['wearer', { action: 'restart' }, 3620],
      ['wearer', { action: 'lift' }, 3620],
      ['helper', { action: 'make-fault', faultId: 'loose:upper-cuff' }, 3700],
      ['technician', { action: 'record-repair', faultId: 'loose:upper-cuff' }, 3800],
      ['clinician', { action: 'sign-off' }, 3900],
    ]);
    const overview = overviewOf(session, 3900);
    // In use from 0 to 3600 s and again from the restart at 3620 s to 3900 s.
    expect(overview.hours).toBeCloseTo(HISTORY.hours + (3600 + 280) / 3600, 9);
    expect(overview.lifts).toBe(HISTORY.lifts + 1);
    expect(overview.faults).toEqual([{ faultId: 'loose:upper-cuff', name: 'Upper arm cuff loose', severity: 'warning', atS: 3700, clearedS: 3800 }]);
    expect(overview.open).toBe(0);
    expect(overview.repairs.map(line => line.faultId)).toEqual(['loose:upper-cuff']);
    expect(overview.signOffs).toEqual([{ atS: null, text: HISTORY.signedOff }, { atS: 3900, text: 'Fit signed off' }]);
  });

  it('will not let a clinician sign off the fit while a fault is open', () => {
    const { said } = run([['helper', { action: 'make-fault', faultId: 'joint-range:elbow' }, 1], ['clinician', { action: 'sign-off' }, 2]]);
    expect(said[1]).toEqual({ done: false, said: 'Clear the open faults first: elbow past its limit.' });
  });
});
