/* The arm assist in use, on the person wearing it: make a fault happen, see it as the wearer and as a helper, stop the
 * arm and watch it lower, open the repair, record it as a technician and look over the use as a clinician. Each role
 * sees and does only its own (oversight.ts); what another role may do is refused, saying who may. The clock is the
 * page's own, so the arm holds and lowers in real time. It changes nothing in the design and saves nothing. A fault, its
 * repair and what the log says of it are written in metric (faults.ts, oversight.ts) and shown in the project's units,
 * but for a spare's name and a printed spare's file, which stay as the parts library and the export give them. See
 * docs/arm-assist-standard.md, "In use: faults, stop, repair and who may do what". */
import { useEffect, useEffectEvent, useId, useMemo, useState } from 'react';
import {
  ArrowUp, ClipboardCheck, Hand, HandHelping, OctagonX, Play, RotateCcw, Shirt, Stethoscope, TriangleAlert, Undo2, Unlink, Wrench,
  PersonStanding, type LucideIcon,
} from 'lucide-react';
import { REACH_SOURCE } from '../../body/reach';
import type { ArmPose } from '../../body/lifelike/joints';
import { lowerFirst } from '../../library/holeFit';
import type { Units } from '../../units/units';
import '../measure.css';
import './arm.css';
import { standingPose, withTheArm, type Everyday } from './everyday';
import { ALERT_SOURCES, faultsOf, HOLD_UP_SOURCE, LIMIT_RANGE, LIMITS_SOURCE, SENSING, SEVERITY, type Fault, type JointLimits } from './faults';
import { act, alertOf, openFaults, overviewOf, ROLES, roleName, sees, startSession, type Act, type ActionId, type Role, type Session } from './oversight';
import type { ArmDesign } from './standard';
import { armAt, AT_THE_SIDE, downAfter, HELD_OUT, pushBack, reachWords, STOP, STOP_SOURCES, stopReach, takingOff, type Phase, type PushBack as JointPush } from './stopping';

const ROLE_ICONS: Readonly<Record<Role, LucideIcon>> = { wearer: PersonStanding, helper: HandHelping, clinician: Stethoscope, technician: Wrench };

/** The light's colours as the lens is drawn on the person. */
const LIGHT_COLOURS = { green: '#2e9e44', yellow: '#f2b600', red: '#d62828' } as const;

interface InUseState { session: Session; role: Role; repairOf: string | null; said: { done: boolean; text: string } | null; reaching: boolean }

/**
 * The arm assist in use from `openedAt`, the page's clock when it was opened, or nothing while it is closed. The session
 * starts again each time it is opened, and for another design.
 */
export function useInUse(everyday: Everyday | null, design: ArmDesign | null, openedAt: number | null) {
  const [held, setHeld] = useState<{ for: Everyday; at: number; state: InUseState; nowS: number } | null>(null);
  const current = everyday && openedAt !== null && held?.for === everyday && held.at === openedAt ? held : null;
  const state: InUseState = current?.state ?? { session: startSession(), role: 'wearer', repairOf: null, said: null, reaching: false };
  const nowS = current?.nowS ?? 0;
  const limits = state.session.limits;
  const faults = useMemo(() => design ? faultsOf({ design, limits }) : [], [design, limits]);
  const reach = useMemo(() => everyday && openedAt !== null ? stopReach(everyday.prep.input.wearer, everyday.prep.input.parts) : null, [everyday, openedAt]);
  const { arm, phase } = armAt(state.session.motion, nowS);
  const moving = openedAt !== null && (phase === 'lifting' || phase === 'holding' || phase === 'lowering');
  const update = (change: (state: InUseState, nowS: number) => InUseState, at?: number) => {
    if (!everyday || openedAt === null) return;
    const s = at ?? (performance.now() - openedAt) / 1000;
    setHeld(before => {
      const base = before?.for === everyday && before.at === openedAt ? before : { for: everyday, at: openedAt, state, nowS };
      return { ...base, state: change(base.state, s), nowS: Math.max(base.nowS, s) };
    });
  };
  // While the arm moves, the clock is read every frame, so the view follows it.
  const tickTo = useEffectEvent((s: number) => update(same => same, s));
  useEffect(() => {
    if (!moving || openedAt === null) return;
    let frame = requestAnimationFrame(function tick(time) {
      tickTo((time - openedAt) / 1000);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [moving, openedAt]);
  const stoppedByButton = state.session.stopped?.cause === 'button' && phase === 'holding';
  return {
    open: openedAt !== null && Boolean(everyday) && Boolean(design),
    state, nowS, phase, arm, faults, reach,
    /** The other arm: on the stop button while the wearer presses it or asks to see it, otherwise where it hangs. */
    free: (state.reaching || stoppedByButton) && reach ? reach.arm : undefined as ArmPose | undefined,
    alert: alertOf(state.session, faults),
    act: (what: Act) => update((before, s) => {
      const outcome = act(before.session, faults, before.role, what, s);
      return { ...before, session: outcome.session, said: { done: outcome.done, text: outcome.said }, reaching: false };
    }),
    setRole: (role: Role) => update(before => ({ ...before, role, said: null, repairOf: sees(role, 'repair') ? before.repairOf : null })),
    openRepair: (faultId: string | null) => update(before => ({ ...before, repairOf: faultId })),
    showReach: (on: boolean) => update(before => ({ ...before, reaching: on })),
  };
}
export type InUse = ReturnType<typeof useInUse>;

const PHASE_WORDS: Readonly<Record<Phase, string>> = {
  still: 'Helping', lifting: 'Lifting', holding: 'Stopped: held where it was', lowering: 'Lowering to the side', down: 'Down at the side, the motors let go',
};
const round1 = (value: number) => Math.round(value * 10) / 10;

/** What is next, in a sentence, for the state the arm is in. */
function nextStep(session: Session, phase: Phase, faults: readonly Fault[]): string {
  const open = openFaults(session, faults);
  if (session.harnessOff) return 'Next: put the arm assist back on, as a helper or a technician, then restart it in two steps.';
  if (session.cablesFree) return 'Next: as a helper or a technician, take it off with Take it off, or pin the arm back on its frame with Put it back on and restart it in two steps.';
  if (session.stopped) {
    if (phase === 'holding' || phase === 'lowering') return `The arm is coming down at ${STOP.degPerS}° a second and cannot drop. Hold it under the elbow and wait until it is down.`;
    if (open.some(fault => fault.severity === 'stop')) return 'Next: as a technician, open the repair of the fault and record it once it is done.';
    if (!session.stopped.reset) return 'Next: reset the stop, the first of the two steps that restart the arm.';
    return 'Next: press Restart, the second step.';
  }
  if (open.length) return 'Next: as a helper, read what the fault means and what to do, and open its repair.';
  if (session.motion.kind === 'still' && session.motion.arm === AT_THE_SIDE) return 'Next: lift as the wearer, or make a fault happen.';
  return 'Next: make a fault happen, or press Stop.';
}

const ACTIONS: readonly { id: ActionId; label: string; Icon: LucideIcon }[] = [
  { id: 'stop', label: 'Stop', Icon: OctagonX },
  { id: 'reset-stop', label: 'Reset stop', Icon: RotateCcw },
  { id: 'restart', label: 'Restart', Icon: Play },
  { id: 'lift', label: 'Lift', Icon: ArrowUp },
  { id: 'free-cables', label: 'Pull the release', Icon: Unlink },
  { id: 'harness-off', label: 'Take it off', Icon: Shirt },
  { id: 'refit', label: 'Put it back on', Icon: Undo2 },
];

/** What a fault's texts keep as written whatever the units: each spare by its name, so a library part reads as the
 * parts library lists it, and a printed spare's file by its path in the export. None is empty, since an empty one would
 * be found everywhere, and the longest comes first, so a name inside a longer one does not split it. */
const keptOf = (fault: Fault): string[] => fault.repair.spares.map(spare => spare.kind === 'printed' ? spare.file : spare.name).filter(Boolean)
  .sort((a, b) => b.length - a.length);

/** `text` in the project's units, with each of `kept` left as written. */
function proseKeeping(units: Units, text: string, kept: readonly string[]): string {
  const name = kept.find(item => text.includes(item));
  if (name === undefined) return units.prose(text);
  const at = text.indexOf(name);
  return `${proseKeeping(units, text.slice(0, at), kept)}${name}${proseKeeping(units, text.slice(at + name.length), kept)}`;
}

/** One of a fault's texts in the project's units, its spares named as written. */
type Say = (text: string) => string;
const sayOf = (fault: Fault, units: Units): Say => {
  const kept = keptOf(fault);
  return text => proseKeeping(units, text, kept);
};

export function InUseBar({ inUse, everyday, design, units, reducedMotion, onClose }: {
  inUse: InUse; everyday: Everyday; design: ArmDesign; units: Units; reducedMotion: boolean; onClose: () => void;
}) {
  const id = useId();
  const { state, nowS, phase, arm, faults, alert, reach } = inUse, { session, role } = state;
  const [making, setMaking] = useState(faults[0]?.id ?? '');
  const open = openFaults(session, faults);
  const repair = state.repairOf ? faults.find(fault => fault.id === state.repairOf) ?? null : null;
  const free = everyday.prep.side === 'left' ? 'right' : 'left';
  const lowering = session.motion.kind === 'lower' ? session.motion : null;
  const lightWords = `${alert.colour[0]!.toUpperCase()}${alert.colour.slice(1)}, ${alert.flashHz ? `flashing ${alert.flashHz} times a second` : 'steady'}`;
  return <section className="hand-bar activity-bar in-use-bar" aria-label="Arm assist in use" data-workspace-overlay="true" data-covers-left="true"
    data-role={role} data-phase={phase} data-light={alert.colour} data-shoulder-deg={Math.round(arm.flexionDeg)} data-open-faults={open.map(fault => fault.id).join(' ')}>
    <div className="hand-bar-head">
      <strong>Arm assist in use</strong>
      <span className="hand-bar-power">Simulated</span>
      <button type="button" className="hand-bar-close" aria-label="Close the arm assist in use" onClick={onClose}>×</button>
    </div>
    <p className="activity-bar-lead">Use the arm assist as it is worn: make a fault happen, see it as each person, stop the arm, repair it and look over its use. Roles here are for trying it out, not a sign-in.</p>
    <div className="activity-bar-choices in-use-roles" role="group" aria-label="Looking as">
      {ROLES.map(item => {
        const Icon = ROLE_ICONS[item.id];
        return <button key={item.id} type="button" aria-pressed={item.id === role} onClick={() => inUse.setRole(item.id)}><Icon aria-hidden="true" />{item.name}</button>;
      })}
    </div>
    <p className="hand-bar-caption activity-bar-caption">{ROLES.find(item => item.id === role)!.duty}</p>

    <dl className="activity-bar-now" aria-label="What is going on">
      <div data-phase={phase}><dt>The arm</dt><dd>{PHASE_WORDS[phase]}{phase === 'still' && session.motion.kind === 'still' && session.motion.arm === AT_THE_SIDE ? ', at the side' : ''}</dd></div>
      <div><dt>Shoulder raised, elbow bent</dt><dd className="in-use-figure">{Math.round(arm.flexionDeg)}°, {Math.round(arm.elbowDeg)}°{phase === 'lowering' ? `, coming down at ${STOP.degPerS}° a second` : ''}</dd></div>
      {session.stopped && lowering && <div><dt>Since the stop</dt><dd className="in-use-figure">{round1(Math.max(0, nowS - session.stopped.atS)).toFixed(1)} s, down after {round1(downAfter(lowering))} s{lowering.power === 'reserve' ? ', on the hold-up bank' : ''}</dd></div>}
      <div><dt>Light and buzzer</dt><dd><span className="in-use-light" data-colour={alert.colour} data-flash={alert.flashHz && !reducedMotion ? 'true' : undefined}
        style={alert.flashHz ? { animationDuration: `${1 / alert.flashHz}s` } : undefined} aria-hidden="true" />{lightWords}; {alert.pulses ? `${alert.pulses} buzz${alert.pulses > 1 ? 'es' : ''}` : 'no buzz'}</dd></div>
    </dl>

    <div className="in-use-actions" role="group" aria-label="Arm">
      {ACTIONS.map(({ id: action, label, Icon }) => <button key={action} type="button" className={action === 'stop' ? 'is-stop' : undefined} onClick={() => inUse.act({ action })}>
        <Icon aria-hidden="true" />{action === 'stop' && role === 'wearer' ? 'Press the stop' : label}
      </button>)}
    </div>
    {state.said && <p className="in-use-said" role="status" data-outcome={state.said.done ? 'done' : 'refused'}>{units.prose(state.said.text)}</p>}
    <p className="hand-bar-note in-use-next">{nextStep(session, phase, faults)}</p>

    <div className="in-use-make">
      <label htmlFor={`${id}-fault`}>Make a fault happen</label>
      <select id={`${id}-fault`} value={making} onChange={event => setMaking(event.target.value)}>
        {faults.map(fault => <option key={fault.id} value={fault.id}>{fault.name}</option>)}
      </select>
      <button type="button" onClick={() => inUse.act({ action: 'make-fault', faultId: making })}><TriangleAlert aria-hidden="true" />Make it happen</button>
    </div>

    {sees(role, 'notice') && <section className="in-use-section" aria-label="What the wearer notices">
      <h4>What you notice</h4>
      <p>{alert.severity ? `${SEVERITY[alert.severity].name}: the light on your shoulder strap is ${lightWords.toLowerCase()}, and it buzzes ${alert.pulses} time${alert.pulses > 1 ? 's' : ''}. ${SEVERITY[alert.severity].feel}`
        : session.stopped ? 'The light on your shoulder strap is red and steady: the arm is stopped. It holds, lowers slowly to your side and lets go.'
          : 'The light on your shoulder strap is green: the arm helps as you lift.'}</p>
      {reach && <p>Your stop is the red button on the front of your belt, toward your {free} hand. Checked on the body, your {free} hand reaches it with {reachWords(reach.arm)}.</p>}
      {reach && <button type="button" aria-pressed={state.reaching} onClick={() => inUse.showReach(!state.reaching)}><Hand aria-hidden="true" />{state.reaching ? 'Put the hand down' : 'Show my hand on the stop'}</button>}
      <PushBack design={design} units={units} />
    </section>}

    {sees(role, 'faults') && <section className="in-use-section" aria-label="Faults">
      <h4>Faults</h4>
      {open.length === 0 ? <p className="in-use-muted">No faults: the light is {session.stopped ? 'red and steady, as the arm is stopped' : 'green'}.</p> : <ul className="in-use-faults">
        {open.map(fault => {
          const say = sayOf(fault, units);
          return <li key={fault.id} data-severity={fault.severity} data-fault={fault.id}>
            <strong>{SEVERITY[fault.severity].name}: {fault.name}</strong>
            <p><b>What it means.</b> {say(fault.meaning)}</p>
            <p><b>What to do.</b> {say(fault.toDo)}</p>
            <p className="in-use-muted">{say(`${fault.sensedBy} Read ${fault.reading.happened}, past ${fault.reading.limit}.`)}</p>
            <details className="activity-bar-source"><summary>Where the limit comes from</summary><p>{say(fault.basis)}</p></details>
            {sees(role, 'repair') && <button type="button" onClick={() => inUse.openRepair(fault.id)}><Wrench aria-hidden="true" />Open the repair</button>}
          </li>;
        })}
      </ul>}
    </section>}

    {sees(role, 'repair') && repair && <RepairOf fault={repair} say={sayOf(repair, units)} onRecord={() => inUse.act({ action: 'record-repair', faultId: repair.id })} />}

    {(session.cablesFree || session.harnessOff) && role !== 'wearer' && <TakingOff parts={everyday.prep.input.parts} all={session.harnessOff} />}

    {sees(role, 'overview') && <Overview session={session} nowS={nowS} units={units} onSignOff={() => inUse.act({ action: 'sign-off' })} />}
    {sees(role, 'limits') && <Limits limits={session.limits} onSet={limits => inUse.act({ action: 'set-limit', limits })} />}

    <details className="activity-bar-source"><summary>Where the figures come from</summary>
      <p>{STOP_SOURCES.category}</p><p>{STOP_SOURCES.speed}</p><p>{STOP_SOURCES.restart}</p><p>{HOLD_UP_SOURCE}</p><p>{ALERT_SOURCES.light}</p><p>{ALERT_SOURCES.buzz}</p><p>{REACH_SOURCE}</p><p>{LIMITS_SOURCE}</p>
    </details>
    <p className="hand-bar-note">Simulated person, arm assist and faults, not real ones. Nothing is saved.</p>
  </section>;
}

/** The push at the hand that a joint gives way to. Metric adds the mass that weighs as much, since a newton is not
 * felt as a weight; US customary gives pounds-force alone, a pound-force being what a pound weighs, so a mass beside it
 * would say the same figure twice. */
const pushAtHand = (item: JointPush, units: Units): string => units.system === 'metric'
  ? `${Math.round(item.handN)} N at the hand, about ${Math.round(item.asKg)} kg`
  : `${units.text('force', item.handN)} at the hand`;

function PushBack({ design, units }: { design: ArmDesign; units: Units }) {
  const joints = pushBack(design);
  if (!joints.length) return null;
  return <p>You can always move against the motors. A cable only pulls, so the arm goes on freely the way it is helped. Against the help, {joints.map(item =>
    `the ${item.joint} gives way to ${pushAtHand(item, units)}`).join(' and ')}; held against it for {SENSING.stallS} s, the arm stops and lowers. {units.prose(joints[0]!.unpowered)}</p>;
}

function TakingOff({ parts, all }: { parts: Everyday['prep']['input']['parts']; all: boolean }) {
  const steps = takingOff(parts, withTheArm), seconds = steps.reduce((sum, step) => sum + step.seconds, 0);
  return <section className="in-use-section" aria-label="Taking it off">
    <h4>Taking it off: {steps.length} steps, about {seconds} s</h4>
    <ol className="in-use-steps">{steps.map((step, i) => <li key={step.text} data-done={all || i === 0 && step.frees.some(withTheArm) ? 'true' : 'false'}>{step.text} <span className="in-use-muted">{step.seconds} s</span></li>)}</ol>
  </section>;
}

function RepairOf({ fault, say, onRecord }: { fault: Fault; say: Say; onRecord: () => void }) {
  const { repair } = fault;
  return <section className="in-use-section in-use-repair" aria-label="Repair">
    <h4>Repair: {fault.name}</h4>
    <dl>
      <div><dt>How to tell</dt><dd>{say(repair.howToTell)}</dd></div>
      <div><dt>The part</dt><dd>{say(repair.part)}</dd></div>
      <div><dt>Spares</dt><dd><ul>{repair.spares.map(spare => <li key={spare.name}>{spare.kind === 'printed'
        ? <>Print <span className="inf-mono in-use-file">{spare.file}</span> from the export</>
        : spare.kind === 'bought' ? <>{spare.name}, {say(spare.amount)}, from the parts library</> : spare.name}</li>)}</ul></dd></div>
      <div><dt>Tools</dt><dd>{say(repair.tools.join(', '))}</dd></div>
    </dl>
    <ol>{repair.steps.map(step => <li key={step}>{say(step)}</li>)}</ol>
    <dl>
      <div><dt>Check afterwards</dt><dd>{say(repair.checkAfter)}</dd></div>
      <div><dt>Inspect</dt><dd>{say(repair.inspectEvery)}</dd></div>
    </dl>
    <button type="button" className="is-primary" onClick={onRecord}><ClipboardCheck aria-hidden="true" />Record the repair</button>
  </section>;
}

function Overview({ session, nowS, units, onSignOff }: { session: Session; nowS: number; units: Units; onSignOff: () => void }) {
  const overview = overviewOf(session, nowS), at = (s: number) => `at ${Math.round(s)} s`;
  return <section className="in-use-section" aria-label="Overview">
    <h4>Overview</h4>
    <dl className="in-use-figures">
      <div><dt>Hours of use</dt><dd>{overview.hours.toFixed(2)}</dd></div>
      <div><dt>Lifts</dt><dd>{overview.lifts.toLocaleString('en-US')}</dd></div>
      <div><dt>Faults</dt><dd>{overview.faults.length}{overview.open ? `, ${overview.open} open` : ''}</dd></div>
      <div><dt>Repairs</dt><dd>{overview.repairs.length}</dd></div>
      <div><dt>Sign-offs</dt><dd>{overview.signOffs.length}</dd></div>
    </dl>
    {overview.faults.length > 0 && <ul aria-label="Faults this session">{overview.faults.map(line => <li key={`${line.faultId}-${line.atS}`}>{line.name}, {at(line.atS)}{line.clearedS === null ? ', open' : `, cleared ${at(line.clearedS)}`}</li>)}</ul>}
    {overview.repairs.length > 0 && <ul aria-label="Repairs">{overview.repairs.map(line => <li key={`${line.faultId}-${line.atS}`}>Repaired: {line.name.toLowerCase()} {at(line.atS)}, with {line.spares.map(lowerFirst).join(', ')}</li>)}</ul>}
    <ul aria-label="Sign-offs">{overview.signOffs.map(line => <li key={`${line.atS}`}>{line.atS === null ? line.text : `${line.text} ${at(line.atS)}`}</li>)}</ul>
    <button type="button" onClick={onSignOff}><ClipboardCheck aria-hidden="true" />Sign off the fit</button>
    <details className="activity-bar-source"><summary>Log, {session.log.length} lines</summary>
      <ol className="in-use-log">{session.log.map((line, i) => <li key={i} data-outcome={line.outcome}>{at(line.atS)}, {roleName(line.role).toLowerCase()}: {line.outcome === 'done' ? '' : 'refused. '}{units.prose(line.text)}</li>)}</ol>
    </details>
  </section>;
}

/** The joint limits as bars to drag; each is set where it is let go. */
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
    <p className="in-use-muted">Past its limit a joint gets no more help, and the fault list says so. Drag a bar and let go to set it.</p>
  </section>;
}

/** What the in-use view frames: the arm assist on the person, with the arm held out and down at the side, a hand's
 * breadth round it, so the light on the shoulder strap and the stop button on the belt are large enough to see. */
export function inUseBounds(prep: Everyday['prep']): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const arm of [HELD_OUT, AT_THE_SIDE]) for (const part of standingPose(prep, arm).parts) {
    for (const point of [part.label.at, ...(part.at ? [part.at] : []), ...(part.path ?? [])]) for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis]!, point[axis]! - 100);
      max[axis] = Math.max(max[axis]!, point[axis]! + 100);
    }
  }
  return { min, max };
}

/** The arm assist's parts with the light's lens in the alert's colour. The light comes first: names are kept in part
 * order where two would overlap, and in use the light's name matters more than the names of the straps round it. */
export function litParts<T extends { id: string; shapes: readonly { color: string }[] }>(parts: readonly T[], colour: keyof typeof LIGHT_COLOURS): T[] {
  const lit = parts.map(part => part.id !== 'alert-light' || part.shapes.length < 2 ? part
    : { ...part, shapes: part.shapes.map((shape, i) => i === 1 ? { ...shape, color: LIGHT_COLOURS[colour] } : shape) });
  return [...lit.filter(part => part.id === 'alert-light'), ...lit.filter(part => part.id !== 'alert-light')];
}

