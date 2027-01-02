/* The suit in use, on the simulated wearer: one card for whatever is worn. Stop it with each of its stops, see it as the
 * wearer, a helper, a clinician and a technician, restart it in two steps, make an alert happen and put it right. The
 * session, its alerts and who may do what are monitor.ts; this draws them and keeps the page's clock, so the arms hold
 * and lower in real time. An alert's texts and the log are written in metric and shown in the project's units. It changes
 * nothing in the design and saves nothing. docs/suit-standard.md, "The suit in use". */
import { useEffect, useEffectEvent, useId, useMemo, useState } from 'react';
import {
  ArrowDownToLine, ArrowUp, ArrowUpFromLine, ClipboardCheck, HandHelping, Link, OctagonX, PersonStanding, Play, RotateCcw, Shirt, SlidersHorizontal, Stethoscope,
  TriangleAlert, Undo2, Unlink, Unlink2, Wrench, type LucideIcon,
} from 'lucide-react';
import { LIMIT_RANGE, SENSING, SEVERITY, type JointLimits } from '../measure/arm/faults';
import '../measure/measure.css';
import '../measure/arm/arm.css';
import { armAt, AT_THE_SIDE, downAfter, STOP } from '../measure/arm/stopping';
import type { Units } from '../units/units';
import { isPowered } from './core';
import {
  act, actionsFor, alertsOf, batteryOf, can, lightOf, nextStep, openAlerts, overviewOf, roleName, settled, severityWords, startSession, stoppedBy, stopsOf, SUIT_ROLES,
  type Act, type ActionId, type Role, type Session, type SuitAlert,
} from './monitor';
import { stopsFor, type StopId, type SuitDesign } from './standard';
import { bodyFor } from './worn';
import { chairAt, type ChairMotion, type Posture } from './wornInUse';
import './suit.css';

const ROLE_ICONS: Readonly<Record<Role, LucideIcon>> = { wearer: PersonStanding, helper: HandHelping, clinician: Stethoscope, technician: Wrench };

interface InUseState {
  session: Session;
  role: Role;
  said: { done: boolean; text: string } | null;
  making: boolean;
  picked: StopId | null;
  chair: ChairMotion | null;
}

/**
 * The suit in use from `openedAt`, the page's clock when it was opened, or nothing while it is closed. The session starts
 * again each time it is opened, and for another suit.
 */
export function useSuitInUse(design: SuitDesign | null, openedAt: number | null, reducedMotion: boolean) {
  const [held, setHeld] = useState<{ for: SuitDesign; at: number; state: InUseState; nowS: number } | null>(null);
  const current = design && openedAt !== null && held?.for === design && held.at === openedAt ? held : null;
  const fresh = useMemo((): InUseState | null => design ? { session: startSession(design.config), role: 'wearer', said: null, making: false, picked: null, chair: null } : null, [design]);
  const hips = useMemo(() => design ? bodyFor(design) : null, [design]);
  const state = current?.state ?? fresh;
  const nowS = current?.nowS ?? 0;
  const limits = state?.session.limits;
  const alerts = useMemo(() => design ? alertsOf(design, limits) : [], [design, limits]);
  const { arm, phase } = state ? armAt(state.session.motion, nowS) : { arm: AT_THE_SIDE, phase: 'still' as const };
  const chair = hips && state ? chairAt(hips, state.chair, nowS) : null;
  const changingPosture = chair?.posture === 'rising' || chair?.posture === 'sitting';
  const moving = openedAt !== null && Boolean(state) && (changingPosture || phase === 'lifting' || phase === 'holding' || phase === 'lowering' || Boolean(state!.session.pushing));
  const update = (change: (state: InUseState, nowS: number) => InUseState, at?: number) => {
    if (!design || !state || openedAt === null) return;
    const s = at ?? (performance.now() - openedAt) / 1000;
    setHeld(before => {
      const base = before?.for === design && before.at === openedAt ? before : { for: design, at: openedAt, state, nowS };
      return { ...base, state: change(base.state, s), nowS: Math.max(base.nowS, s) };
    });
  };
  // A single clock keeps the independent arm stop and posture preview on the same rendered frame.
  const tickTo = useEffectEvent((s: number) => update(same => (same.session.pushing ? { ...same, session: settled(same.session, s) } : same), s));
  useEffect(() => {
    if (!moving || openedAt === null) return;
    let frame = requestAnimationFrame(function tick(time) {
      tickTo((time - openedAt) / 1000);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [moving, openedAt]);
  if (!design || !state || !hips || !chair || openedAt === null) return null;
  return {
    design, state, nowS, phase, arm, alerts, chair, changingPosture,
    light: lightOf(state.session, alerts),
    act: (what: Act) => update((before, s) => {
      const move = what.action === 'stand-up' ? 'rise' : what.action === 'sit-down' ? 'sit' : null;
      if (move && chairAt(hips, before.chair, s).posture !== (move === 'rise' ? 'seated' : 'standing')) return before;
      const outcome = act(before.session, alerts, before.role, what, s);
      const atS = move && reducedMotion ? s - hips.runs[move].frames.at(-1)!.t : s;
      return { ...before, session: outcome.session, said: { done: outcome.done, text: outcome.said },
        chair: outcome.done && move ? { move, atS } : before.chair, picked: what.action === 'stop' && what.stop ? what.stop : before.picked };
    }),
    setRole: (role: Role) => update(before => ({ ...before, role, said: null })),
    setMaking: (making: boolean) => update(before => ({ ...before, making })),
  };
}
export type SuitInUse = NonNullable<ReturnType<typeof useSuitInUse>>;

const round1 = (value: number) => Math.round(value * 10) / 10;

/** What the arms are doing, in a few words. */
function armsNow({ state: { session }, phase, nowS }: SuitInUse): string {
  const both = session.config.arms.length === 2, side = both ? 'at the sides' : 'at the side';
  if (session.off) return 'Off';
  if (session.pushing) return `Pushed against for ${round1(Math.min(SENSING.stallS, nowS - session.pushing.sinceS)).toFixed(1)} s of ${SENSING.stallS} s`;
  if (session.stopped) {
    if (phase === 'down') return session.cablesFree ? `Stopped: down ${side}, the cables free` : `Stopped: down ${side}, the motors let go`;
    return `Stopped ${round1(Math.max(0, nowS - session.stopped.atS)).toFixed(1)} s ago: held ${STOP.holdS} s, then down at ${STOP.degPerS}° a second`;
  }
  if (phase === 'lifting') return 'Lifting';
  return session.motion.kind === 'still' && session.motion.arm === AT_THE_SIDE ? `Helping, ${side}` : 'Helping, held out in front';
}

function legsNow(session: Session, posture: Posture): string {
  const n = session.config.legs.length, cords = n === 2 ? 'Cords' : 'Cord', slides = n === 2 ? 'slides' : 'slide';
  if (session.off) return 'Off';
  if (session.cords === 'let-go') return `${cords} let go: no help until hooked back on`;
  if (session.cords === 'steady') return `${cords} at Steady for standing still; nothing powered`;
  return `${cords}${posture === 'standing' ? ' loose' : ''}, the ${slides} at Rise; nothing powered`;
}

const POSTURE_WORDS: Readonly<Record<Posture, string>> = { seated: 'Seated', rising: 'Standing up', standing: 'Standing', sitting: 'Sitting down' };

const ACTIONS: readonly { id: ActionId; label: string; Icon: LucideIcon }[] = [
  { id: 'stop', label: 'Stop', Icon: OctagonX },
  { id: 'reset-stop', label: 'Reset stop', Icon: RotateCcw },
  { id: 'restart', label: 'Restart', Icon: Play },
  { id: 'lift', label: 'Lift', Icon: ArrowUp },
  { id: 'free-cables', label: 'Free the cables', Icon: Unlink },
  { id: 'pull-tabs', label: 'Pull the tabs', Icon: Unlink2 },
  { id: 'steady', label: 'Slide to Steady', Icon: SlidersHorizontal },
  { id: 'hook-on', label: 'Hook back on', Icon: Link },
  { id: 'take-off', label: 'Take it off', Icon: Shirt },
  { id: 'put-on', label: 'Put it back on', Icon: Undo2 },
];

/** What trying a stop from the list is called, for each stop. */
const TRY: Readonly<Record<StopId, string>> = { 'chin-pad': 'Dip the chin', 'belt-button': 'Press it', 'push-arm': 'Push', app: 'Press Stop', 'pull-tabs': 'Pull' };

export function SuitInUseBar({ inUse, units, reducedMotion, onClose }: { inUse: SuitInUse; units: Units; reducedMotion: boolean; onClose: () => void }) {
  const id = useId();
  const { design, state, nowS, phase, arm, alerts, light, chair, changingPosture } = inUse, { session, role } = state, { config } = session;
  const [making, setMaking] = useState(alerts[0]?.id ?? '');
  const powered = isPowered(config), legs = config.legs.length > 0, open = openAlerts(session, alerts);
  const lowering = session.motion.kind === 'lower' ? session.motion : null;
  const shown = actionsFor(config), mine = stopsOf(config, role), stopped = stoppedBy(session, alerts), battery = batteryOf(config);
  const standingCheck = design.checks.find(check => check.id === 'standing');
  const seatNext = chair.posture === 'standing' || chair.posture === 'sitting';
  const PoseIcon = seatNext ? ArrowDownToLine : ArrowUpFromLine;
  const next = !powered && !session.off && session.cords !== 'let-go'
    ? changingPosture ? 'Wait for the motion preview to finish.' : `${seatNext ? 'Sit down to replay the rise' : 'Stand up to preview the motion'}, or pull ${config.legs.length === 2 ? 'a tab' : 'the tab'} to let a cord go.`
    : nextStep(session, alerts, nowS);
  const label = (action: ActionId, fallback: string) => action === 'stop' && role === 'wearer' ? 'Press the stop'
    : action === 'steady' && session.cords === 'steady' ? 'Slide to Rise'
      : action === 'pull-tabs' && config.legs.length === 1 ? 'Pull the tab' : fallback;
  return <section className="hand-bar activity-bar in-use-bar suit-in-use" aria-label="Suit in use" data-workspace-overlay="true" data-covers-left="true"
    data-role={role} data-phase={powered ? phase : 'unpowered'} data-light={light.colour} data-shoulder-deg={powered ? Math.round(arm.flexionDeg) : undefined}
    data-stopped-by={session.stopped?.by} data-cords={legs ? session.cords : undefined} data-off={session.off ? 'true' : undefined} data-open-alerts={open.map(alert => alert.id).join(' ')}>
    <div className="hand-bar-head">
      <strong>Suit in use</strong>
      <span className="hand-bar-power">Simulated</span>
      <button type="button" className="hand-bar-close" aria-label="Close the suit in use" onClick={onClose}>×</button>
    </div>
    <p className="activity-bar-lead">Preview the wearer’s motion and try the suit’s stops. These roles are part of the simulation.</p>
    {standingCheck?.state === 'fail' && <p className="suit-in-use-warn" role="note"><strong>Standing check failed.</strong> The animation does not show that this wearer can stand in this suit.</p>}
    {design.chinPad && !design.chinPad.passes && <p className="suit-in-use-warn" role="note"><strong>Chin pad check failed.</strong> Looking down or a pillow can press it by accident.</p>}
    <div className="suit-motion-preview" role="group" aria-label="Motion preview">
      <span>Motion preview <strong role="status">{POSTURE_WORDS[chair.posture]}</strong></span>
      <button type="button" aria-disabled={changingPosture || undefined}
        onClick={() => { if (!changingPosture) inUse.act({ action: seatNext ? 'sit-down' : 'stand-up' }); }}><PoseIcon aria-hidden="true" />{seatNext ? 'Sit down' : 'Stand up'}</button>
    </div>
    <div className="suit-in-use-scroll">
      <div className="activity-bar-choices in-use-roles" role="group" aria-label="Looking as">
        {SUIT_ROLES.map(item => {
          const Icon = ROLE_ICONS[item.id];
          return <button key={item.id} type="button" aria-pressed={item.id === role} onClick={() => inUse.setRole(item.id)}><Icon aria-hidden="true" />{item.name}</button>;
        })}
      </div>
      <p className="hand-bar-caption activity-bar-caption suit-in-use-duty">{SUIT_ROLES.find(item => item.id === role)!.duty}</p>

      <div className="in-use-actions" role="group" aria-label="The suit">
        {ACTIONS.filter(item => shown.includes(item.id)).map(({ id: action, label: text, Icon }) =>
          <button key={action} type="button" className={action === 'stop' ? 'is-stop' : undefined} onClick={() => inUse.act({ action })}><Icon aria-hidden="true" />{label(action, text)}</button>)}
        <button type="button" aria-expanded={state.making} onClick={() => inUse.setMaking(!state.making)}><TriangleAlert aria-hidden="true" />Make a fault</button>
      </div>

      <dl className="activity-bar-now" aria-label="What is going on">
        {powered && <div data-phase={phase}><dt>{config.arms.length === 2 ? 'The arms' : 'The arm'}</dt><dd className="in-use-figure">{armsNow(inUse)}</dd></div>}
        {powered && <div><dt>Shoulder now</dt><dd className="in-use-figure">{config.arms.map(side => `${side} ${Math.round(arm.flexionDeg)}°`).join(', ')}
          {session.stopped && lowering && phase !== 'down' ? `; down after ${round1(downAfter(lowering))} s${lowering.power === 'reserve' ? ', on the hold-up bank' : ''}` : ''}</dd></div>}
        {legs && <div><dt>{config.legs.length === 2 ? 'The legs' : 'The leg'}</dt><dd>{legsNow(session, chair.posture)}</dd></div>}
        <div><dt>Light, buzzer</dt><dd><span className="in-use-light" data-colour={light.colour} data-flash={light.flashHz && !reducedMotion ? 'true' : undefined}
          style={light.flashHz ? { animationDuration: `${1 / light.flashHz}s` } : undefined} aria-hidden="true" />{light.words}</dd></div>
        <div><dt>Battery</dt><dd>{battery.name}</dd></div>
      </dl>
      {stopped && <p className="suit-in-use-stopped" role="status">{stopped}</p>}

      {state.making && <div className="in-use-make">
        <label htmlFor={`${id}-alert`}>Which alert happens, of the {alerts.length} this suit can raise</label>
        <select id={`${id}-alert`} value={making} onChange={event => setMaking(event.target.value)}>
          {(['stop', 'warning', 'service'] as const).map(severity => <optgroup key={severity} label={SEVERITY[severity].name}>
            {alerts.filter(alert => alert.severity === severity).map(alert => <option key={alert.id} value={alert.id}>{alert.name}</option>)}
          </optgroup>)}
        </select>
        <button type="button" onClick={() => inUse.act({ action: 'make-fault', alertId: making })}><TriangleAlert aria-hidden="true" />Make it happen</button>
      </div>}
      {state.said && <p className="in-use-said" role="status" data-outcome={state.said.done ? 'done' : 'refused'}>{units.prose(state.said.text)}</p>}
      <p className="hand-bar-note in-use-next suit-in-use-next">Next: {lowerStart(next)}</p>

      <section className="in-use-section" aria-label="Where the stops are">
        <h4 className="suit-in-use-heading">Where the stops are</h4>
        <ol className="suit-in-use-stops">
          {stopsFor(config).map((stop, i) => <li key={stop.id} data-stop={stop.id} data-mine={mine.includes(stop.id) ? 'true' : undefined}>
            <span className="suit-badge" data-on-body={stop.onBody ? 'true' : undefined} aria-hidden="true">{i + 1}</span>
            <span><b>{stop.name}</b><br /><span className="in-use-muted">{stop.who}{stop.onBody ? '' : ' Not on the body.'}</span></span>
            <button type="button" aria-label={`${TRY[stop.id]}: ${stop.name}`} onClick={() => inUse.act(stop.id === 'pull-tabs' ? { action: 'pull-tabs' } : { action: 'stop', stop: stop.id })}>{TRY[stop.id]}</button>
          </li>)}
        </ol>
        <p className="in-use-muted">{powered ? `Every stop holds for ${STOP.holdS} s, then lowers at ${STOP.degPerS}° a second or slower. Restart: Reset stop, then Restart.`
          : 'No motor anywhere in this suit, so nothing needs a stop button.'} Stop numbers mark the body between motion previews. Each stop says who can use it.</p>
      </section>

      <section className="in-use-section" aria-label="Alerts">
        <h4>Alerts</h4>
        {open.length === 0 ? <p className="in-use-muted">No alert: the light is {session.stopped ? 'red and steady, as the suit is stopped' : 'green'}.</p> : <ul className="in-use-faults">
          {open.map(alert => <li key={alert.id} data-severity={alert.severity} data-alert={alert.id}>
            <strong>{SEVERITY[alert.severity].name}: {alert.name}</strong>
            <p className="in-use-muted">{alert.module} · from {alert.from.standard}</p>
            <p><b>What it means.</b> {units.prose(alert.meaning)}</p>
            <p><b>What happens.</b> {severityWords(alert.severity, config)}</p>
            {role !== 'wearer' && <p><b>What to do.</b> {units.prose(alert.toDo)}</p>}
            {role !== 'wearer' && <p><b>Who puts it right.</b> {alert.who}. {units.prose(alert.repair)}</p>}
            {role === 'technician' && !alert.hookedOnCloses && <button type="button" onClick={() => inUse.act({ action: 'record-repair', alertId: alert.id })}><ClipboardCheck aria-hidden="true" />Record the repair</button>}
          </li>)}
        </ul>}
        <details className="activity-bar-source"><summary>Every alert this suit can raise, {alerts.length}</summary>
          <AlertList alerts={alerts} />
        </details>
      </section>

      {role === 'clinician' && <Overview session={session} nowS={nowS} powered={powered} onSignOff={() => inUse.act({ action: 'sign-off' })} />}
      {role === 'clinician' && can(config, role, 'set-limit') && <Limits limits={session.limits} onSet={limits => inUse.act({ action: 'set-limit', limits })} />}

      <details className="activity-bar-source"><summary>Log, {session.log.length} {session.log.length === 1 ? 'line' : 'lines'}</summary>
        <ol className="in-use-log">{session.log.map((line, i) => <li key={i} data-outcome={line.outcome}>at {Math.round(line.atS)} s, {line.role ? roleName(line.role).toLowerCase() : 'the monitor'}: {line.outcome === 'done' ? '' : 'refused. '}{units.prose(line.text)}</li>)}</ol>
      </details>
      <p className="hand-bar-note">Simulated person, suit and alerts, not real ones. Nothing is saved.</p>
    </div>
  </section>;
}

const lowerStart = (words: string) => `${words[0]!.toLowerCase()}${words.slice(1)}`;

function AlertList({ alerts }: { alerts: readonly SuitAlert[] }) {
  return <>{(['stop', 'warning', 'service'] as const).map(severity => {
    const of = alerts.filter(alert => alert.severity === severity);
    return of.length > 0 && <div key={severity} data-severity={severity}>
      <p><b>{SEVERITY[severity].name}, {of.length}</b></p>
      <ul className="suit-in-use-all">{of.map(alert => <li key={alert.id} data-alert={alert.id}>{alert.name} <span className="in-use-muted">· {alert.module}</span></li>)}</ul>
    </div>;
  })}</>;
}

function Overview({ session, nowS, powered, onSignOff }: { session: Session; nowS: number; powered: boolean; onSignOff: () => void }) {
  const overview = overviewOf(session, nowS), at = (s: number) => `at ${Math.round(s)} s`;
  return <section className="in-use-section" aria-label="Overview">
    <h4>Overview</h4>
    <dl className="in-use-figures">
      <div><dt>Hours of use</dt><dd>{overview.hours.toFixed(2)}</dd></div>
      {powered && <div><dt>Lifts</dt><dd>{overview.lifts.toLocaleString('en-US')}</dd></div>}
      <div><dt>Stand-up previews</dt><dd>{overview.stands}</dd></div>
      <div><dt>Alerts</dt><dd>{overview.alerts.length}{overview.open ? `, ${overview.open} open` : ''}</dd></div>
      <div><dt>Repairs</dt><dd>{overview.repairs.length}</dd></div>
      <div><dt>Sign-offs</dt><dd>{overview.signOffs.length}</dd></div>
    </dl>
    {overview.alerts.length > 0 && <ul aria-label="Alerts this session">{overview.alerts.map(line => <li key={`${line.alertId}-${line.atS}`}>{line.name}, {at(line.atS)}{line.clearedS === null ? ', open' : `, cleared ${at(line.clearedS)}`}</li>)}</ul>}
    {overview.repairs.length > 0 && <ul aria-label="Repairs">{overview.repairs.map(line => <li key={`${line.alertId}-${line.atS}`}>Repaired: {lowerStart(line.name)} {at(line.atS)}</li>)}</ul>}
    <ul aria-label="Sign-offs">{overview.signOffs.map(line => <li key={`${line.atS}`}>{line.atS === null ? line.text : `${line.text} ${at(line.atS)}`}</li>)}</ul>
    <button type="button" onClick={onSignOff}><ClipboardCheck aria-hidden="true" />Sign off the fit</button>
  </section>;
}

/** The joint limits as bars to drag, for every arm at once; each is set where it is let go. */
function Limits({ limits, onSet }: { limits: JointLimits; onSet: (limits: Partial<JointLimits>) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<JointLimits>(limits);
  const [from, setFrom] = useState(limits);
  if (from !== limits) { setFrom(limits); setDraft(limits); }
  const set = (key: keyof JointLimits) => { if (draft[key] !== limits[key]) onSet({ [key]: draft[key] }); };
  return <section className="in-use-section" aria-label="Joint limits">
    <h4>How far each joint may go</h4>
    {(['shoulderDeg', 'elbowDeg'] as const).map(key => <div key={key} className="in-use-limit">
      <label htmlFor={`${id}-${key}`}>{key === 'shoulderDeg' ? 'Shoulder raised to' : 'Elbow bent to'} <b>{draft[key]}°</b></label>
      <input id={`${id}-${key}`} type="range" min={LIMIT_RANGE[key][0]} max={LIMIT_RANGE[key][1]} step={1} value={draft[key]}
        onChange={event => setDraft({ ...draft, [key]: Number(event.target.value) })} onPointerUp={() => set(key)} onKeyUp={() => set(key)} onBlur={() => set(key)} />
    </div>)}
    <p className="in-use-muted">One setting for every arm module. Past its limit a joint gets no more help, and the alert list says so. Drag a bar and let go to set it.</p>
  </section>;
}
