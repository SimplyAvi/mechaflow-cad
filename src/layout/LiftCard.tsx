/* "What this arm can lift", at the head of the Layout panel's joints: the most load the arm's motors hold in the hand with the arm
 * stretched out and with the elbow bent, the rating the design is held to, and the load the motors are checked at. */
import { useEffect, useState } from 'react';
import { NIOSH_FAR_M, nioshLimitKg, poundsText, pounds, RATED_BENT_LB, RATED_REACH_LB } from '../library/lifting';
import type { AssemblyDocument } from '../precision/documents';
import type { Units } from '../units/units';
import { Figure } from './fields';
import { liftReadout, type LiftReadout, type PoseLift } from './liftReadout';
import type { LoadContext } from './loads';

/** How long the drawing is left alone before it is worked out again, so that dragging a point does not stall. */
const SETTLE_MS = 120;

interface Props {
  assembly: AssemblyDocument;
  context: LoadContext;
  units: Units;
  locked: boolean;
  /** The load in the hand to check the motors at, kg, or null for the default 25 lb. */
  onSetLoad: (kg: number | null) => void;
}

export function LiftReadoutCard({ assembly, context, units, locked, onSetLoad }: Props) {
  const [done, setDone] = useState<{ assembly: AssemblyDocument; context: LoadContext; value: LiftReadout | null } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDone({ assembly, context, value: liftReadout(assembly, context) }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [assembly, context]);
  const readout = done?.value;
  if (!readout) return null;
  const current = done!.assembly === assembly && done!.context === context;
  // A load as the lifting words say it: pounds, with the project's own unit beside it in metric.
  const load = (kg: number) => `${poundsText(kg)}${units.system === 'metric' ? ` (${units.text('mass', Math.round(kg * 10) / 10)})` : ''}`;
  // The gauge runs to a little past the largest figure on it.
  const top = Math.max(1, ...[readout.reach.maxKg, readout.bent?.maxKg].flatMap(kg => kg === null || kg === undefined ? [] : [Math.min(kg, 2 * pounds(RATED_BENT_LB))]), pounds(RATED_BENT_LB), readout.loadKg) * 1.12;
  const metric = (kg: number) => units.system === 'metric' ? units.text('mass', Math.round(kg * 10) / 10) : null;
  const shared = { load, metric, top, loadKg: readout.loadKg };
  return <section className="layout-lift-readout" aria-label="What this arm can lift" aria-busy={!current}>
    <h3>What this arm can lift</h3>
    <ul className={`lift-poses${current ? '' : ' is-updating'}`}>
      <PoseRow pose={readout.reach} title="Arm straight out" ratedLb={RATED_REACH_LB} ratedNote="short holds only" {...shared} />
      {readout.bent
        ? <PoseRow pose={readout.bent} title="Elbow bent" ratedLb={RATED_BENT_LB} ratedNote="forearm level" {...shared} />
        : <li className="lift-pose"><div className="lift-head"><span className="lift-title">Elbow bent</span></div><p className="layout-note">{readout.bentWhy}</p></li>}
    </ul>
    <p className="lift-legend" aria-hidden="true"><span className="lift-key is-rating" />Rating <span className="lift-key is-load" />Motor check load</p>
    <p className="layout-note">
      At the design&rsquo;s safety factor of {Number(context.safetyFactor.toPrecision(3))}, with the person&rsquo;s own arm, the machine&rsquo;s weight on it and the cable stages
      counted. The arm lifts what its weakest motor does.
    </p>
    <BackNote readout={readout} />
    <div className="layout-fields lift-load">
      <Figure label="Load in the hand" quantity="mass" value={assembly.liftLoadKg ?? null} units={units} disabled={locked}
        empty={`${poundsText(readout.loadKg)} (default)`} onApply={onSetLoad} />
    </div>
    <p className="layout-note">The joints below are checked with {load(readout.loadKg)} in the hand{assembly.liftLoadKg === undefined ? ', and a fifth less beside it' : ''}.</p>
  </section>;
}

function PoseRow({ pose, title, ratedLb, ratedNote, load, metric, top, loadKg }: {
  pose: PoseLift; title: string; ratedLb: number; ratedNote: string; load: (kg: number) => string; metric: (kg: number) => string | null; top: number; loadKg: number;
}) {
  const rated = pounds(ratedLb), has = pose.maxKg !== null;
  const spareKg = has ? pose.maxKg! - rated : 0;
  const covers = has && spareKg >= 0;
  const text = has ? `${pose.capped ? 'At least ' : ''}${poundsText(pose.maxKg!)}` : 'Not worked out';
  const percent = (kg: number) => `${Math.min(100, Math.max(0, kg / top * 100))}%`;
  return <li className="lift-pose">
    <div className="lift-head">
      <span className="lift-title">{title}</span>
      <strong className={`lift-value${has ? '' : ' is-none'}`}>{text}</strong>
      {has && metric(pose.maxKg!) && <span className="lift-alt">{metric(pose.maxKg!)}</span>}
    </div>
    {has && <div className="lift-gauge" role="img" aria-label={`${title}: ${text}, against a rating of ${ratedLb} lb`}>
      <span className={`lift-fill ${covers ? 'is-covered' : 'is-short'}`} style={{ width: percent(pose.maxKg!) }} />
      <span className="lift-tick is-rating" style={{ left: percent(rated) }} />
      <span className="lift-tick is-load" style={{ left: percent(loadKg) }} />
    </div>}
    {has && pose.limit && <p className="lift-meta">Limited by <strong>{pose.limit.name}</strong>, {pose.limit.motor}.</p>}
    {has && <p className="lift-meta">
      <span className={`layout-tag ${covers ? 'is-pass' : 'is-fail'}`}>{covers ? 'Covers the rating' : 'Short of the rating'}</span>
      {' '}Rated {ratedLb} lb, {ratedNote}: {covers ? `${poundsText(spareKg)} to spare` : `short by ${poundsText(-spareKg)}`}.
    </p>}
    {has && pose.joints.length > 1 && <details className="layout-working">
      <summary>Each motor</summary>
      <ul>{pose.joints.map(joint => <li key={joint.pointId}><strong>{joint.name}</strong>, {joint.motor}: {joint.capped ? 'at least ' : ''}{load(joint.maxKg)}</li>)}</ul>
    </details>}
    {!has && pose.why && <p className="layout-note is-warning">{pose.why}</p>}
    {pose.slow.length > 0 && <p className="layout-note is-warning">{pose.slow.join(' and ')} too slow for the move whatever the load: see the joint.</p>}
    {pose.cautions.map(line => <p key={line} className="layout-note is-warning">{line}</p>)}
  </li>;
}

/** The wearer's back, not the motors, limits the reach: NIOSH's weight limit at the distance of the hand. */
function BackNote({ readout }: { readout: LiftReadout }) {
  const far = readout.reach.handM, near = readout.bent?.handM ?? null;
  if (far === null) return null;
  const cm = (m: number) => `${Math.round(m * 100)} cm`;
  return <p className="layout-note lift-back">
    <strong>The wearer&rsquo;s back, not the motors, limits full reach.</strong>{' '}
    {far > NIOSH_FAR_M
      ? `NIOSH allows 20 lb at ${cm(NIOSH_FAR_M)} from the body and nothing farther. This arm reaches ${cm(far)}, so 20 lb is for short holds only.`
      : `NIOSH allows ${poundsText(nioshLimitKg(far))} at ${cm(far)} from the body.`}
    {near !== null && near <= NIOSH_FAR_M && ` With the elbow bent the hand is ${cm(near)} out, where it allows ${poundsText(nioshLimitKg(near))}.`}
    {' '}It is for two-handed lifts: a warning, not an approval.
  </p>;
}
