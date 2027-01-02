// @vitest-environment node
/* The suit in use (docs/suit-standard.md, "The suit in use"). Intent, from the ask: the suit bends to one arm, two arms,
 * one leg, two legs and the whole body, so the arm assist's in-use model and the hip assist's monitor are one for the
 * suit: one alert list on one scale, one list of roles with the overseer as the helper, one log and one battery, every
 * alert either standard raises today still raised, and the stops by what is worn: nothing powered, the pull-tabs and no
 * stop button; one arm, the belt button by the free hand; two arms or the whole body, the chin pad, beside the belt
 * button, the helper's Stop in the app and pushing against an arm for 2 s. Every stop holds for 2 s, then lowers at no
 * more than 10° a second; restart takes two steps. Suits are the middling simulated wearer's. */
import { describe, expect, it } from 'vitest';
import { faultsOf, LIMITS, SENSING } from '../measure/arm/faults';
import { armAt, STOP } from '../measure/arm/stopping';
import { REPAIRS } from '../measure/hips/standard';
import type { AlertId } from '../measure/hips/suit';
import { ARMS, ARM_AND_LEG, LEGS, RIGHT_ARM, RIGHT_LEG, WHOLE, suitOf } from './fixtures';
import {
  SUIT_ROLES, act, actionsFor, alertsOf, asHelper, batteryOf, can, lightOf, nextStep, overviewOf, ownStop, phaseAt, raisedAs, settled, startSession,
  stoppedBy, stopsOf, type Act, type Role, type Session, type SuitAlert,
} from './monitor';
import type { SuitDesign } from './standard';

const suits = { whole: suitOf(WHOLE), arms: suitOf(ARMS), rightArm: suitOf(RIGHT_ARM), legs: suitOf(LEGS), rightLeg: suitOf(RIGHT_LEG), armAndLeg: suitOf(ARM_AND_LEG) };
const alerts = Object.fromEntries(Object.entries(suits).map(([name, suit]) => [name, alertsOf(suit)])) as Record<keyof typeof suits, SuitAlert[]>;
const HIP_ALERTS = Object.keys(REPAIRS) as AlertId[];
const ids = (list: readonly SuitAlert[]) => list.map(alert => alert.id);

/** A session run through steps, each a role doing something at a time; the outcomes are kept. */
function run(suit: SuitDesign, list: readonly SuitAlert[], steps: readonly [number, Role, Act][]) {
  let session: Session = startSession(suit.config);
  const said: { done: boolean; text: string }[] = [];
  for (const [at, role, what] of steps) {
    const outcome = act(session, list, role, what, at);
    session = outcome.session;
    said.push({ done: outcome.done, text: outcome.said });
  }
  return { session, said };
}

describe('one alert list', () => {
  it('raises every fault of the arm standard for each arm worn, what the arms share once', () => {
    for (const suit of [suits.rightArm, suits.arms, suits.whole, suits.armAndLeg]) {
      const list = ids(alertsOf(suit));
      for (const arm of suit.arms) {
        for (const fault of faultsOf({ design: arm.design!, limits: LIMITS })) {
          const as = raisedAs(suit.config, { standard: 'AS-1', id: fault.id, side: arm.side });
          expect(list.filter(id => id === as), `${suit.name}: ${arm.side} ${fault.id}`).toHaveLength(1);
        }
      }
    }
    // Two arms: twelve faults of each arm's own and four shared, where one arm has its sixteen.
    const own = (list: SuitAlert[]) => list.filter(alert => alert.from.standard === 'AS-1');
    expect(own(alerts.rightArm)).toHaveLength(16);
    expect(own(alerts.arms)).toHaveLength(28);
    expect(ids(own(alerts.arms)).filter(id => !id.includes(':') || id === 'loose:harness')).toEqual(['battery-low', 'battery-empty', 'loose:harness', 'signal-lost']);
  });

  it('raises every alert of the hip monitor where a leg is worn', () => {
    for (const suit of [suits.rightLeg, suits.legs, suits.whole, suits.armAndLeg]) {
      const list = ids(alertsOf(suit));
      for (const id of HIP_ALERTS) expect(list, `${suit.name}: ${id}`).toContain(raisedAs(suit.config, { standard: 'HU-2', id }));
    }
    expect(ids(alerts.legs)).toEqual(['fall', 'gave-way', 'tries', 'cord-off', 'breakaway', 'strap-slip', 'cord-worn', 'let-go', 'monitor-battery', 'link-lost']);
    // Arms only: no cord to watch, and the monitor's link to the app is still watched.
    expect(ids(alerts.arms).filter(id => HIP_ALERTS.includes(id as AlertId))).toEqual(['link-lost']);
  });

  it('puts the legs’ alerts on the arms’ scale: a fall stops, a cord that gives no help warns, wear is for service', () => {
    const severity = (id: string) => alerts.whole.find(alert => alert.id === id)!.severity;
    expect(['fall', 'gave-way', 'tries', 'cord-off', 'breakaway', 'strap-slip', 'cord-worn', 'let-go'].map(severity)).toEqual(['stop', 'warning', 'warning', 'warning', 'warning', 'warning', 'service', 'service']);
    // The hip monitor calls the overseer for these three, and still does, as the helper.
    expect(alerts.whole.filter(alert => alert.from.standard === 'HU-2' && alert.call).map(alert => alert.id)).toEqual(['fall', 'gave-way', 'tries']);
    // Losing the app matters more where its Stop is one of the stops.
    expect([severity('link-lost'), alerts.legs.find(alert => alert.id === 'link-lost')!.severity]).toEqual(['warning', 'service']);
  });

  it('reads the hip standard’s overseer as the helper everywhere', () => {
    expect(asHelper('Overseer, then technician')).toBe('Helper, then technician');
    expect(asHelper('The tablet calls the overseer at once')).toBe('The app calls the helper at once');
    for (const alert of alerts.whole) expect(`${alert.who} ${alert.repair} ${alert.toDo} ${alert.meaning}`).not.toMatch(/overseer|the tablet/i);
  });
});

describe('one list of roles and one battery', () => {
  it('has the wearer, the helper, the clinician and the technician', () => {
    expect(SUIT_ROLES.map(role => role.name)).toEqual(['Wearer', 'Helper', 'Clinician', 'Technician']);
  });

  it('has one battery: the pack where an arm is worn, which feeds the monitor too, else the monitor’s coin cell', () => {
    expect([batteryOf(WHOLE).kind, batteryOf(RIGHT_ARM).kind, batteryOf(LEGS).kind]).toEqual(['pack', 'pack', 'coin-cell']);
    expect(raisedAs(WHOLE, { standard: 'HU-2', id: 'monitor-battery' })).toBe('battery-low');
    expect(ids(alerts.whole)).not.toContain('monitor-battery');
    expect(raisedAs(LEGS, { standard: 'HU-2', id: 'monitor-battery' })).toBe('monitor-battery');
    expect(suits.whole.core.parts.find(part => part.id === 'monitor')!.basis).toContain('fed from the battery pack');
    expect(suits.legs.core.parts.find(part => part.id === 'monitor')!.basis).toContain('coin cell');
  });

  it('gives each role its own limits', () => {
    const may = (config: typeof WHOLE, role: Role) => actionsFor(config).filter(action => can(config, role, action));
    expect(may(RIGHT_ARM, 'wearer')).toEqual(['stop', 'reset-stop', 'restart', 'lift', 'stand-up', 'sit-down', 'make-fault']);
    // With both arms in modules no hand is free to reset the stop or restart.
    expect(may(WHOLE, 'wearer')).toEqual(['stop', 'lift', 'stand-up', 'sit-down', 'pull-tabs', 'steady', 'hook-on', 'make-fault']);
    expect(may(WHOLE, 'helper')).toEqual(['stop', 'reset-stop', 'restart', 'free-cables', 'pull-tabs', 'steady', 'hook-on', 'take-off', 'put-on', 'make-fault']);
    expect(may(WHOLE, 'clinician')).toEqual(['stop', 'make-fault', 'sign-off', 'set-limit']);
    expect(may(WHOLE, 'technician')).toEqual(['stop', 'reset-stop', 'restart', 'free-cables', 'take-off', 'put-on', 'make-fault', 'record-repair']);
    expect(may(LEGS, 'wearer')).toEqual(['stand-up', 'sit-down', 'pull-tabs', 'steady', 'hook-on', 'take-off', 'put-on', 'make-fault']);
  });
});

describe('the stops, by what is worn', () => {
  it('gives the wearer the chin pad with two arms, the belt button with one, and no stop button where nothing is powered', () => {
    expect([ownStop(ARMS, 'wearer'), ownStop(WHOLE, 'wearer'), ownStop(RIGHT_ARM, 'wearer'), ownStop(ARM_AND_LEG, 'wearer'), ownStop(LEGS, 'wearer')]).toEqual(['chin-pad', 'chin-pad', 'belt-button', 'belt-button', null]);
    expect(stopsOf(WHOLE, 'wearer')).toEqual(['chin-pad', 'push-arm', 'pull-tabs']);
    expect(stopsOf(WHOLE, 'helper')).toEqual(['belt-button', 'app', 'pull-tabs']);
    expect(stopsOf(RIGHT_ARM, 'wearer')).toEqual(['belt-button', 'push-arm']);
    expect(stopsOf(WHOLE, 'clinician')).toEqual(['app']);
    expect(stopsOf(LEGS, 'wearer')).toEqual(['pull-tabs']);
  });

  it('holds every arm for 2 s on any stop, then lowers at 10° a second or slower, and says which stop it was', () => {
    const tried: [SuitDesign, SuitAlert[], Role, Act['stop'], string][] = [
      [suits.whole, alerts.whole, 'wearer', 'chin-pad', 'Stopped by the chin pad at the collar.'],
      [suits.whole, alerts.whole, 'helper', 'belt-button', 'Stopped by the belt button.'],
      [suits.whole, alerts.whole, 'helper', 'app', 'Stopped by Stop in the app.'],
      [suits.rightArm, alerts.rightArm, 'wearer', 'belt-button', 'Stopped by the belt button.'],
    ];
    for (const [suit, list, role, stop, words] of tried) {
      const { session, said } = run(suit, list, [[1, role, { action: 'stop', stop }]]);
      expect(said[0]!.done, words).toBe(true);
      expect(stoppedBy(session, list)).toBe(words);
      // Stopped at 1 s, held out at 90°: held until 3 s, then 10° a second, so at 40° by 8 s and down at 12 s.
      expect([phaseAt(session, 2.9), phaseAt(session, 3.1), phaseAt(session, 11.9), phaseAt(session, 12.1)]).toEqual(['holding', 'lowering', 'lowering', 'down']);
      expect(armAt(session.motion, 2.9).arm.flexionDeg).toBe(90);
      expect(armAt(session.motion, 8).arm.flexionDeg).toBeCloseTo(40, 6);
      for (let t = 3; t < 12; t += 0.5) expect((armAt(session.motion, t).arm.flexionDeg - armAt(session.motion, t + 0.5).arm.flexionDeg) / 0.5).toBeLessThanOrEqual(STOP.degPerS + 1e-9);
    }
  });

  it('stops on an arm pushed against for 2 s, and not before', () => {
    const { session, said } = run(suits.whole, alerts.whole, [[1, 'wearer', { action: 'stop', stop: 'push-arm', side: 'left' }]]);
    expect(said[0]!.text).toContain('Pushing against the left arm');
    expect(settled(session, 2.9).stopped).toBeNull();
    const stopped = settled(session, 3.5);
    expect(stopped.stopped).toMatchObject({ by: 'push-arm', atS: 1 + SENSING.stallS });
    expect(stoppedBy(stopped, alerts.whole)).toBe('Stopped by pushing against an arm.');
    // Held 2 s from the stall, then lowered.
    expect([phaseAt(stopped, 4.9), phaseAt(stopped, 5.1)]).toEqual(['holding', 'lowering']);
    expect(stopped.log.at(-1)!.text).toContain('pushed against for 2 s');
  });

  it('refuses a stop that is not that person’s, and says which is', () => {
    const refused = (role: Role, stop: Act['stop'], suit = suits.whole, list = alerts.whole) => run(suit, list, [[1, role, { action: 'stop', stop }]]).said[0]!;
    expect(refused('wearer', 'belt-button')).toEqual({ done: false, text: 'Both arms are in modules, so no hand reaches the belt button: dip the chin onto the pad.' });
    expect(refused('helper', 'chin-pad')).toEqual({ done: false, text: 'The chin pad is the wearer’s own.' });
    expect(refused('helper', 'push-arm').done).toBe(false);
    expect(refused('wearer', 'chin-pad', suits.rightArm, alerts.rightArm)).toEqual({ done: false, text: 'This suit has no the chin pad at the collar.' });
  });

  it('needs no stop button where nothing is powered: the pull-tabs let the cords go', () => {
    const { session, said } = run(suits.legs, alerts.legs, [[1, 'wearer', { action: 'stop' }], [2, 'wearer', { action: 'pull-tabs' }], [3, 'wearer', { action: 'stand-up' }], [4, 'wearer', { action: 'hook-on' }]]);
    expect(said[0]).toEqual({ done: false, text: 'Nothing in this suit is powered, so there is nothing to stop or restart: the pull-tabs let the cords go.' });
    expect(said[1]).toEqual({ done: true, text: 'Both tabs pulled: the cords let go at once.' });
    expect(said[2]).toEqual({ done: true, text: 'Standing preview started. The cords are let go and give no help.' });
    // Letting go raises the hip monitor's own alert, and hooking back on closes it.
    expect(session.alerts.map(line => [line.alertId, line.atS, line.clearedS])).toEqual([['let-go', 2, 4]]);
    expect(session.cords).toBe('rise');
    expect(session.stopped).toBeNull();
  });

  it('leaves the app’s Stop out while the app has lost touch, and the belt button still stops', () => {
    const { session, said } = run(suits.whole, alerts.whole, [[1, 'helper', { action: 'make-fault', alertId: 'link-lost' }], [2, 'helper', { action: 'stop', stop: 'app' }], [3, 'helper', { action: 'stop', stop: 'belt-button' }]]);
    expect(said[1]).toEqual({ done: false, text: 'The app has lost touch with the monitor, so its Stop does nothing: use the belt button.' });
    expect(session.stopped).toMatchObject({ by: 'belt-button', atS: 3 });
  });
});

describe('restart, alerts and the log', () => {
  it('restarts in two steps, by someone with a hand free, once the arms are down', () => {
    const { session, said } = run(suits.whole, alerts.whole, [
      [1, 'wearer', { action: 'stop' }], [3, 'helper', { action: 'restart' }], [4, 'wearer', { action: 'reset-stop' }], [5, 'helper', { action: 'reset-stop' }],
      [6, 'helper', { action: 'restart' }], [13, 'helper', { action: 'restart' }], [14, 'wearer', { action: 'lift' }],
    ]);
    expect(said.map(line => line.done)).toEqual([true, false, false, true, false, true, true]);
    expect(said[1]!.text).toBe('Reset the stop first: restarting takes two steps, so one press can never start the arms.');
    expect(said[2]!.text).toBe('A helper or a technician may reset the stop: with both arms in modules the wearer has no hand for it.');
    expect(said[4]!.text).toBe('Wait until the arms are down at the sides.');
    expect(session.stopped).toBeNull();
    expect(session.lifts).toBe(1);
    // One arm leaves a hand free, so that wearer resets and restarts their own suit.
    const one = run(suits.rightArm, alerts.rightArm, [[1, 'wearer', { action: 'stop' }], [13, 'wearer', { action: 'reset-stop' }], [14, 'wearer', { action: 'restart' }]]);
    expect(one.said.map(line => line.done)).toEqual([true, true, true]);
  });

  it('stops every arm on a stop alert from either standard, and will not restart until it is put right', () => {
    for (const alertId of ['left:cable-slack:elbow', 'fall']) {
      const { session, said } = run(suits.whole, alerts.whole, [
        [1, 'helper', { action: 'make-fault', alertId }], [13, 'helper', { action: 'reset-stop' }], [14, 'helper', { action: 'restart' }],
        [15, 'helper', { action: 'record-repair', alertId }], [16, 'technician', { action: 'record-repair', alertId }], [17, 'helper', { action: 'restart' }],
      ]);
      expect(session.log[0]!.text, alertId).toContain('Every arm stops and lowers.');
      expect(said.map(line => line.done), alertId).toEqual([true, true, false, false, true, true]);
      expect(said[2]!.text).toMatch(/^Put right first: /);
      expect(said[3]!.text).toBe('Only a technician may record a repair.');
      expect(session.repairs.map(line => line.alertId)).toEqual([alertId]);
    }
    // A fall in a suit with nothing powered stops nothing, and is still the worst alert.
    const legs = run(suits.legs, alerts.legs, [[1, 'helper', { action: 'make-fault', alertId: 'fall' }]]);
    expect(legs.session.stopped).toBeNull();
    expect(lightOf(legs.session, alerts.legs)).toMatchObject({ colour: 'red', flashHz: 2, severity: 'stop' });
  });

  it('shows one light: green working, the worst open alert’s, and red while stopped', () => {
    const light = (steps: [number, Role, Act][]) => { const { session } = run(suits.whole, alerts.whole, steps); return lightOf(session, alerts.whole); };
    expect(light([])).toMatchObject({ colour: 'green', flashHz: null });
    expect(light([[1, 'helper', { action: 'make-fault', alertId: 'cord-worn' }]])).toMatchObject({ colour: 'yellow', flashHz: null, severity: 'service' });
    expect(light([[1, 'helper', { action: 'make-fault', alertId: 'cord-worn' }], [2, 'helper', { action: 'make-fault', alertId: 'right:motor-hot:elbow' }]])).toMatchObject({ colour: 'yellow', flashHz: 0.6, severity: 'warning' });
    expect(light([[1, 'helper', { action: 'make-fault', alertId: 'cord-worn' }], [2, 'wearer', { action: 'stop' }]])).toMatchObject({ colour: 'red', flashHz: null });
  });

  it('keeps one log of what each role did or was refused, and one overview', () => {
    const { session } = run(suits.whole, alerts.whole, [[1, 'wearer', { action: 'stand-up' }], [2, 'clinician', { action: 'restart' }], [3, 'wearer', { action: 'stop' }], [3600, 'clinician', { action: 'set-limit', limits: { shoulderDeg: 100 } }]]);
    expect(session.log.map(line => [line.atS, line.role, line.action, line.outcome])).toEqual([[1, 'wearer', 'stand-up', 'done'], [2, 'clinician', 'restart', 'refused'], [3, 'wearer', 'stop', 'done'], [3600, 'clinician', 'set-limit', 'done']]);
    expect(session.limits.shoulderDeg).toBe(100);
    const overview = overviewOf(session, 3600);
    // In use for the 3 s before the stop, on top of the 31.5 h before this session.
    expect(overview.hours).toBeCloseTo(31.5 + 3 / 3600, 9);
    expect(overview.stands).toBe(1);
  });

  it('says what to do next', () => {
    const stopped = run(suits.whole, alerts.whole, [[1, 'wearer', { action: 'stop' }]]).session;
    expect(nextStep(stopped, alerts.whole, 2)).toBe('Hold the arms under the elbows until they are down, then reset the stop. Restart takes two steps.');
    expect(nextStep(stopped, alerts.whole, 13)).toBe('Reset the stop, then Restart.');
    expect(nextStep(startSession(LEGS), alerts.legs, 0)).toBe('Stand up, or pull a tab to let a cord go.');
  });
});
