/* The everyday activities, played on the person wearing the arm assist: which activity, play and the moment shown, what
 * the activity is for and where its angles come from, where the person stops a reach short because their hand or what it
 * wears meets their body, the part nearest the skin (marked in the view), and which of the everyday step's checks fail in
 * it. It changes nothing in the design and saves nothing. Under reduced motion nothing plays: an activity picked is shown
 * at its furthest moment, and the slider moves it. See docs/arm-assist-standard.md, "Out of the wearer's way". */
import { useEffect, useId, useState } from 'react';
import {
  Armchair, ArrowLeftRight, ArrowRightToLine, ArrowUpToLine, BedSingle, BicepsFlexed, Brush, Car, CupSoda, DoorOpen, Footprints, Pause, Play,
  PersonStanding, Shirt, ShowerHead, Undo2, Weight, type LucideIcon,
} from 'lucide-react';
import type { ActivityId } from '../../body/activities';
import '../measure.css';
import './arm.css';
import { poseWords, stopWords, type ActivityReading, type Everyday } from './everyday';
import type { Units } from '../../units/units';
import type { ArmCheck } from './standard';
import { frameAt } from '../../body/activities';

const ICONS: Readonly<Record<ActivityId, LucideIcon>> = {
  rest: PersonStanding, walk: Footprints, mouth: CupSoda, comb: Brush, wash: ShowerHead, reach: ArrowRightToLine, across: ArrowLeftRight,
  shelf: ArrowUpToLine, behind: Undo2, chair: Armchair, car: Car, doorway: DoorOpen, bed: BedSingle, coat: Shirt, bend: BicepsFlexed, lift: Weight,
};

/** Whole millimetres from 10, a tenth below, as the checks' sentences give them: the project's units convert these
 * rounded figures, so the bar reads as the check beside it does. */
const round = (mm: number) => (Math.abs(mm) >= 10 ? Math.round(mm) : Math.round(mm * 10) / 10);
const length = (units: Units, mm: number) => units.prose(`${round(mm)} mm`);

/** The part nearest the skin at the checked moment nearest `share`, or null where the activity has none. */
export function nearestAt(reading: ActivityReading, share: number): ActivityReading['nearest'][number] | null {
  return reading.nearest.reduce<ActivityReading['nearest'][number] | null>((best, item) => !best || Math.abs(item.share - share) < Math.abs(best.share - share) ? item : best, null);
}

/** What is worn nearest the skin, in words for the mark in the view. */
export const nearestNote = (gapMm: number, units: Units) => gapMm >= 0 ? `nearest, ${length(units, gapMm)} from the skin` : `nearest, ${length(units, -gapMm)} into the skin`;

export interface ActivityPlay { activity: ActivityId; share: number; playing: boolean }

/** Which activity is shown, at what moment, and whether it plays: from the start of the first activity for each worked
 * result. */
export function useActivityPlay(everyday: Everyday | null) {
  const [state, setState] = useState<{ for: Everyday; play: ActivityPlay } | null>(null);
  const play: ActivityPlay | null = everyday ? state?.for === everyday ? state.play : { activity: everyday.readings[0]!.activity.id, share: 0, playing: false } : null;
  const reading = everyday && play ? everyday.readings.find(item => item.activity.id === play.activity)! : null;
  const seconds = reading?.activity.seconds ?? 1, playing = play?.playing ?? false;
  const update = (change: (play: ActivityPlay) => ActivityPlay) => { if (everyday && play) setState({ for: everyday, play: change(play) }); };
  useEffect(() => {
    if (!playing || !everyday) return;
    let last = performance.now(), frame = requestAnimationFrame(function tick(now) {
      const passed = Math.max(0, now - last) / 1000 / seconds;
      last = now;
      // It stops at the end, where it can be played again from the start.
      setState(current => current && current.for === everyday ? { for: everyday, play: current.play.share + passed >= 1
        ? { ...current.play, share: 1, playing: false } : { ...current.play, share: current.play.share + passed } } : current);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, everyday, seconds]);
  return {
    play, reading,
    // Played, an activity starts from its first moment; shown still, at the last moment it is checked at, its furthest.
    choose: (activity: ActivityId, playing: boolean) => update(() => ({
      activity, playing, share: playing ? 0 : everyday!.readings.find(item => item.activity.id === activity)!.activity.looks.at(-1)!,
    })),
    seek: (share: number) => update(current => ({ ...current, share: Math.max(0, Math.min(1, share)), playing: false })),
    setPlaying: (on: boolean) => update(current => ({ ...current, playing: on, share: on && current.share >= 1 ? 0 : current.share })),
  };
}

export function ActivityBar({ everyday, play, units, reducedMotion, onChoose, onPlay, onSeek, onClose }: {
  everyday: Everyday; play: ActivityPlay; units: Units; reducedMotion: boolean;
  onChoose: (id: ActivityId) => void; onPlay: (on: boolean) => void; onSeek: (share: number) => void; onClose: () => void;
}) {
  const id = useId();
  const reading = everyday.readings.find(item => item.activity.id === play.activity)!, activity = reading.activity;
  const near = nearestAt(reading, play.share);
  const failing = failingIn(reading, everyday.checks, units);
  const percent = Math.round(play.share * 100);
  return <section className="hand-bar activity-bar" aria-label="Everyday activities" data-workspace-overlay="true" data-covers-left="true" data-activity={activity.id}>
    <div className="hand-bar-head">
      <strong>Everyday activities</strong>
      <span className="hand-bar-power">Simulated person</span>
      <button type="button" className="hand-bar-close" aria-label="Close the everyday activities" onClick={onClose}>×</button>
    </div>
    <p className="activity-bar-lead">The person wearing the arm assist goes through each activity, with what it needs round them. Pick one and play it.</p>
    <div className="activity-bar-choices" role="group" aria-label="Activity">
      {everyday.readings.map(({ activity: item }) => {
        const Icon = ICONS[item.id];
        return <button key={item.id} type="button" aria-pressed={item.id === activity.id} onClick={() => onChoose(item.id)}>
          <Icon aria-hidden="true" />{item.label}
        </button>;
      })}
    </div>
    <p className="hand-bar-caption activity-bar-caption" id={`${id}-purpose`}>{activity.purpose}</p>
    <div className="motion-bar-controls">
      {!reducedMotion && <button type="button" onClick={() => onPlay(!play.playing)}>
        {play.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{play.playing ? 'Pause' : play.share >= 1 ? 'Play again' : 'Play'}
      </button>}
      <input type="range" aria-label="Moment of the activity" aria-valuetext={`${percent}% through`} min={0} max={1} step={0.01} value={play.share}
        onChange={event => onSeek(Number(event.target.value))} />
      <span className="activity-bar-time">{percent}%</span>
    </div>
    <dl className="activity-bar-now" aria-label="What is going on">
      <div><dt>The worn arm</dt><dd>{poseWords(frameAt(activity, play.share).arm)}</dd></div>
      {reading.stop && <div data-stop="true"><dt>Stops short of the study</dt><dd>{stopWords(reading.stop, true)}</dd></div>}
      <div data-marked={near?.partId}><dt>Nearest the skin</dt><dd>{near ? `${near.partName}, ${length(units, Math.abs(near.gapMm))} ${near.gapMm < 0 ? 'into' : 'from'} the skin` : 'Nothing near'}</dd></div>
    </dl>
    <section aria-label="Checks in this activity" className="activity-bar-checks">
      {failing.length === 0 ? <p className="hips-bar-note">Every out-of-the-way check passes in this activity.</p> : <ul>
        {failing.map(item => <li key={item.check.id} data-pass="false"><strong>Fails here: {item.check.label}.</strong> {item.what}</li>)}
      </ul>}
    </section>
    <details className="activity-bar-source"><summary>Where the angles come from</summary><p>{activity.source}</p></details>
    <p className="hand-bar-note">Next: pick another activity, or read every check in the standard’s panel. Simulated person, not a real one. Nothing is saved.</p>
  </section>;
}

/** The everyday checks that fail in an activity, each with its worst part there. */
function failingIn(reading: ActivityReading, checks: readonly ArmCheck[], units: Units): { check: ArmCheck; what: string }[] {
  const worst = new Map<string, ActivityReading['findings'][number]>();
  for (const finding of reading.findings) {
    if (!finding.fails) continue;
    const held = worst.get(finding.check);
    if (!held || finding.mm > held.mm) worst.set(finding.check, finding);
  }
  return [...worst.values()].flatMap(finding => {
    const check = checks.find(item => item.id === `everyday-${finding.check}`);
    return check ? [{ check, what: failureWords(finding, units) }] : [];
  });
}

/** A failure in this activity, in a few words: what goes how far into what. */
function failureWords(finding: ActivityReading['findings'][number], units: Units): string {
  const mm = length(units, finding.mm), part = finding.partName.toLowerCase();
  if (finding.check === 'joints') return `The two halves of the device’s joint ${finding.against} come ${mm} apart.`;
  if (finding.check === 'doorway-width') return `With the device, the person is ${mm} wider than the doorway; the ${part} sets it.`;
  // Between the cuffs, where it is read is a distance from the elbow, written in millimetres.
  if (finding.check === 'sleeve') return `${units.prose(`${finding.against[0]!.toUpperCase()}${finding.against.slice(1)}`)}, ${mm} past a sleeve’s ease; the ${part} stands furthest out.`;
  return `The ${part}, ${mm} into ${finding.against}.`;
}
