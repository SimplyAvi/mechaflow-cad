import { useUnits } from '../units/UnitsContext';
import { gripperOf } from './grasp';
import { mateValues } from './mates';
import type { Assembling } from './useAssembly';

/** The transport for the kinematic preview. Under reduced motion only the slider moves it. */
export function MotionPreviewBar({ assembling, reducedMotion, onStop }: { assembling: Assembling; reducedMotion: boolean; onStop: () => void }) {
  const units = useUnits();
  const motion = assembling.motion;
  if (!motion) return null;
  // What the gripper is doing at this moment, from the posed assembly the preview shows.
  const posed = assembling.shown;
  const gripper = posed && gripperOf(posed);
  const jaws = gripper && posed ? gripper.jawMateIds.map(id => Math.abs(mateValues(posed, posed.mates.find(mate => mate.id === id)!).tz)) : [];
  const { seconds, duration, playing, slowed } = motion;
  // Playing runs on past one length; the slider shows where in it the slowest joint is.
  const at = seconds > duration ? seconds % duration : seconds;
  return <section className="motion-bar" aria-label="Motion preview" data-workspace-overlay="true">
    <div className="motion-bar-controls">
      {!reducedMotion && <button type="button" autoFocus onClick={() => assembling.playMotion(!playing)}>{playing ? 'Pause' : 'Play'}</button>}
      <input type="range" autoFocus={reducedMotion} aria-label="Preview time" aria-valuetext={`${at.toFixed(1)} of ${duration.toFixed(1)} seconds`}
        min={0} max={duration} step={duration / 100} value={at} onChange={event => assembling.seekMotion(Number(event.target.value))} />
      <button type="button" onClick={onStop}>Stop preview</button>
    </div>
    {gripper && <p className="motion-gripper">Gripper: {jaws.map(travel => units.text('length', travel, { digits: 3 })).join(' and ')} of travel on {jaws.length === 1 ? 'its jaw' : 'its jaws'} from closed.</p>}
    <p>Kinematic only: no forces or collisions, and nothing is saved.{slowed && ' Fast drives are shown slowed.'}</p>
  </section>;
}
