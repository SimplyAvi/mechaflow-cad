/* The strip across the top of the plant screen: what this view is for, what is going on now, and the next step for the person at the screen, with the button that takes it. The steps that
 * wait for someone else are listed beside the map, each with a way to act as that person. */
import { CircleAlert, CircleCheck, FastForward, Square, UserRound } from 'lucide-react';
import { useEffect, useRef, type Ref } from 'react';
import { anyOf, personOf, roleNames, sees, stepKey, type ActionId, type Outcome, type Seconds, type Simulation, type Target } from '../sim';
import type { Level } from './LevelBar';
import { StepButtons } from './StepButton';
import { clockAt, percent, situation, stepsFor } from './words';

interface Props {
  sim: Simulation;
  person: string;
  crew: boolean;
  last: Outcome | null;
  onAct: (action: ActionId, target: Target) => void;
  onRunUntilNeeded: () => void;
  /** Where the clock stood when the run under way started, or null with no run under way. */
  runFrom?: Seconds | null;
  onStopRun?: () => void;
  /** The level the person is looking at, which decides what the view is for. */
  level?: Level;
}

/** A run under way: how far the clock has come from the press toward the shift's end, which is as far as a run goes,
 * where it stops, and a way to stop it there. */
function RunProgress({ sim, from, who, onStop, ref }: { sim: Simulation; from: Seconds; who: string; onStop?: () => void; ref?: Ref<HTMLDivElement> }) {
  const end = sim.def.shiftSeconds;
  const share = end > from ? Math.min(1, (sim.now - from) / (end - from)) : 1;
  return <div ref={ref} className="plant-run-progress" tabIndex={-1}>
    <div className="plant-run-head">
      <span>Running from {clockAt(sim, from)} · <strong>{clockAt(sim)}</strong></span>
      <button type="button" onClick={onStop}><Square size={12} aria-hidden="true" /><span>Stop</span></button>
    </div>
    <div className="plant-run-bar" role="progressbar" aria-label="Run until something needs you" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)} aria-valuetext={`${clockAt(sim)}, ${percent(share)} of the way from ${clockAt(sim, from)} to the shift's end at ${clockAt(sim, end)}`}>
      <span style={{ width: percent(share) }} />
    </div>
    <p className="plant-step-caption">Until something new needs {who}, or the shift ends at {clockAt(sim, end)}.</p>
  </div>;
}

export function Strip({ sim, person, crew, last, onAct, onRunUntilNeeded, runFrom = null, onStopRun, level = 'plant' }: Props) {
  const me = personOf(sim, person);
  const now = situation(sim);
  const { mine, others } = stepsFor(sim, person);
  const alarms = sees(me.role, 'alarms');
  const signals = sees(me.role, 'signals');
  const running = runFrom !== null;
  const progress = useRef<HTMLDivElement>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(running);
  // The run button gives way to the run's progress when a run goes on, and Stop to the run button when it ends, so the
  // focus a keyboard user had on either would fall to the page; it moves to what took their place. The progress takes
  // it rather than Stop, so an Enter held down on the run button does not stop the run it started. Focus the person
  // moved elsewhere stays there, and the page does not scroll to the box.
  useEffect(() => {
    if (wasRunning.current === running) return;
    wasRunning.current = running;
    if (document.activeElement && document.activeElement !== document.body) return;
    (running ? progress.current : runButton.current)?.focus({ preventScroll: true });
  }, [running]);
  // A plant drawn as a process flow is read machine by machine, so its whole-plant words say how to read the flow.
  const purpose = {
    plant: sim.def.flowsheet
      ? 'Run one simulated shift and watch the plant work, fail and be put right; nothing here moves a real machine. Each machine is grey with one lamp lit: green running, amber needs attention, blue needs a person, red stopped. Press Play, or Run until something needs you, and click a machine for its data sheet and its station.'
      : `Watch the whole plant on one screen. Grey is running or a planned stop, a dashed outline is waiting on a neighbour, and colour is a stop that needs people.${alarms ? ' A station\'s number is its most urgent alarm\'s priority, 1 the most urgent.' : ''} Press Play, or Run until something needs you, and click a station to look closer.`,
    shop: 'See one shop\'s line: each station\'s state, the buffers between them, and how a stop spreads, blocking the stations before it and starving the ones after it. Click a station to open its cell.',
    repair: 'Follow one work order from its report to its restart: each step in the lane of the role that takes it, who took it and when, what must be true before the restart, and the record of every entry. Your own step has its button here.',
    cell: `See one cell from above: its robots and machines, its guards and what has failed${signals ? ', each reading against its normal band and the most urgent one over the shift' : ''}${alarms ? ', and what its alarm means with the response' : ''}. Plant, above, goes back to the whole plant.`,
  }[level];
  // The run leaves the steps already waiting and stops at the next one, so with steps waiting the button says "new".
  // Named apart from the plant overview a supervisor opens beside the drawings, so the two are told apart by name.
  return <section className="plant-strip" aria-label="Guide">
    <section className="plant-strip-part plant-for" aria-labelledby="plant-for-title">
      <h2 id="plant-for-title">What this view is for</h2>
      <p>{purpose}</p>
    </section>

    <section className={`plant-strip-part plant-going tone-${now.tone}`} aria-label="What is going on">
      <h2>What is going on · {clockAt(sim)}</h2>
      <h3 className="plant-headline">{now.headline}</h3>
      {now.lines.length > 0 && <ul className="plant-lines">{now.lines.map(line => <li key={line}>{line}</li>)}</ul>}
    </section>

    <section className="plant-strip-part plant-next" aria-label="Your next step">
      <h2>Next step · {roleNames[me.role]}{mine.length > 1 ? ` · ${mine.length} waiting` : ''}</h2>
      {/* While a run goes on nothing new waits for the person, which its own line below says, so the sentence saying
          so gives way to it: the box keeps its height, and the run's lines stay whole in it. */}
      {mine.length > 0
        ? <ol className="plant-steps">{mine.map(step => <li key={stepKey(step)}><StepButtons sim={sim} person={person} step={step} onAct={onAct} /></li>)}</ol>
        : !running && <p>{now.tone === 'over'
          ? 'Restart the shift to run it again.'
          : others.length
            ? `Nothing waits for you. ${others.length === 1 ? 'One step waits' : `${others.length} steps wait`} for someone else, beside the map.`
            : crew ? 'Nothing needs you now. The crew takes every step that is not yours.' : 'Nothing needs anyone now.'}</p>}
      {runFrom !== null
        ? <RunProgress ref={progress} sim={sim} from={runFrom} who={crew ? 'you' : 'someone'} onStop={onStopRun} />
        : now.tone !== 'over' && <button ref={runButton} type="button" className="plant-run-until" onClick={onRunUntilNeeded}>
          <FastForward size={16} aria-hidden="true" /><span>Run until something {mine.length || others.length ? 'new ' : ''}needs {crew ? 'you' : 'someone'}</span>
        </button>}
      {last && <p className={last.ok ? 'plant-outcome is-done' : 'plant-outcome is-refused'} role={last.ok ? 'status' : 'alert'}>
        {last.ok ? <CircleCheck size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
        <span>{last.ok ? last.text : `Not done: ${last.reason[0].toUpperCase()}${last.reason.slice(1)}`}</span>
      </p>}
    </section>
  </section>;
}

/** The steps that wait for someone other than the person at the screen, with who may take each. */
export function Waiting({ sim, person, onActAs }: { sim: Simulation; person: string; onActAs: (person: string) => void }) {
  const { others } = stepsFor(sim, person);
  if (!others.length) return null;
  return <section className="plant-panel plant-others" aria-label="Waiting for someone else">
    <h2>Waiting for someone else</h2>
    <ul>{others.map(({ step, people }) => <li key={stepKey(step)}>
      <span>{step.text}: a job for {step.person ? people[0].name : anyOf(step.roles)}.</span>
      {people.slice(0, 2).map(candidate => <button key={candidate.id} type="button" onClick={() => onActAs(candidate.id)}>
        <UserRound size={14} aria-hidden="true" /> Act as {candidate.name}, {roleNames[candidate.role].toLowerCase()}
      </button>)}
    </li>)}</ul>
  </section>;
}
