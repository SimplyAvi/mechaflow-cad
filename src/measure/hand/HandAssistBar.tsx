/* The transport for the hand assist's cup grab: play, pause, a step to jump to, and what each step shows, said in
 * words. Under reduced motion only the slider and the steps move it. */
import type { SimStep } from './sim';

const stepNames: Readonly<Record<SimStep['id'], string>> = {
  worn: 'Worn', open: 'Wrist up', reach: 'Reach', close: 'Wrist down', lift: 'Lift', hold: 'Hold', linings: 'Linings',
};

export interface HandRun { seconds: number; playing: boolean; steps: readonly SimStep[]; durationS: number; step: SimStep }

export function HandAssistBar({ run, showBones, onShowBones, reducedMotion, onPlay, onSeek, onClose }: {
  run: HandRun; showBones: boolean; onShowBones: (on: boolean) => void; reducedMotion: boolean; onPlay: (on: boolean) => void; onSeek: (seconds: number) => void; onClose: () => void;
}) {
  const { seconds, playing, steps, durationS, step } = run;
  const index = steps.indexOf(step);
  return <section className="hand-bar" aria-label="Hand assist simulation" data-workspace-overlay="true" data-covers-view="true" data-step={step.id}>
    <div className="hand-bar-head">
      <strong>Cup grab</strong>
      <span className="hand-bar-power">Nothing is powered</span>
      <button type="button" className="hand-bar-close" aria-label="Close the simulation" onClick={onClose}>×</button>
    </div>
    <ol className="hand-bar-steps" aria-label="Steps">
      {steps.map((item, i) => <li key={item.id}>
        <button type="button" aria-current={item === step ? 'step' : undefined} data-done={i < index || undefined}
          onClick={() => onSeek(item.fromS + 0.01)}>{stepNames[item.id]}</button>
      </li>)}
    </ol>
    <p className="hand-bar-caption" aria-live="polite"><span>{index + 1} of {steps.length}.</span> {step.caption}</p>
    <div className="motion-bar-controls">
      {!reducedMotion && <button type="button" autoFocus onClick={() => onPlay(!playing)}>{playing ? 'Pause' : seconds >= durationS ? 'Play again' : 'Play'}</button>}
      <input type="range" autoFocus={reducedMotion} aria-label="Simulation time" aria-valuetext={`${seconds.toFixed(1)} of ${durationS.toFixed(1)} seconds: ${stepNames[step.id]}`}
        min={0} max={durationS} step={durationS / 200} value={seconds} onChange={event => onSeek(Number(event.target.value))} />
      <button type="button" aria-pressed={showBones} onClick={() => onShowBones(!showBones)}>Show bones</button>
    </div>
    <p className="hand-bar-note">Simulated person, not a real one. Moves only: no forces on the skin are drawn, and nothing is saved.</p>
  </section>;
}
