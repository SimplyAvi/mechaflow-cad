/* What is going on and what comes next, always in view: the plant's state in a sentence, the steps waiting for the
 * person at the screen as buttons, the steps waiting for someone else with a way to act as them, and the answer to
 * the last thing the person tried. */
import { CircleAlert, CircleCheck, FastForward, UserRound } from 'lucide-react';
import { anyOf, roleNames, type ActionId, type Outcome, type Simulation, type Target } from '../sim';
import { StepButtons } from './StepButton';
import { situation, stepsFor } from './words';

interface Props {
  sim: Simulation;
  person: string;
  crew: boolean;
  last: Outcome | null;
  onAct: (action: ActionId, target: Target) => void;
  onActAs: (person: string) => void;
  onRunUntilNeeded: () => void;
}

export function Guidance({ sim, person, crew, last, onAct, onActAs, onRunUntilNeeded }: Props) {
  const now = situation(sim);
  const { mine, others } = stepsFor(sim, person);
  return <section className={`plant-guidance tone-${now.tone}`} aria-label="What is going on">
    <h2 className="plant-headline">{now.headline}</h2>
    {now.lines.length > 0 && <ul className="plant-lines">{now.lines.map(line => <li key={line}>{line}</li>)}</ul>}

    <div className="plant-next" aria-label="Your next step" role="region">
      <h3>Your next step</h3>
      {mine.length > 0
        ? <ol className="plant-steps">{mine.map(step => <li key={`${step.action}-${step.target.workOrder ?? step.target.alarm ?? step.target.station}`}>
          <StepButtons sim={sim} person={person} step={step} onAct={onAct} />
        </li>)}</ol>
        : <p className="plant-muted">{now.tone === 'over'
          ? 'Restart the shift to run it again.'
          : others.length
            ? 'Nothing waits for you; the steps below wait for someone else.'
            : crew ? 'Nothing needs you now. The crew takes every step that is not yours.' : 'Nothing needs anyone now.'}</p>}
      {now.tone !== 'over' && <button type="button" className="plant-run-until" onClick={onRunUntilNeeded}>
        <FastForward size={16} aria-hidden="true" /><span>Run until something needs {crew ? 'you' : 'someone'}</span>
      </button>}
    </div>

    {others.length > 0 && <div className="plant-others" role="region" aria-label="Waiting for someone else">
      <h3>Waiting for someone else</h3>
      <ul>{others.map(({ step, people }) => <li key={`${step.action}-${step.target.workOrder ?? step.target.alarm ?? step.target.station}`}>
        <span>{step.text}: a job for {step.person ? people[0].name : anyOf(step.roles)}.</span>
        {people.slice(0, 2).map(candidate => <button key={candidate.id} type="button" onClick={() => onActAs(candidate.id)}>
          <UserRound size={14} aria-hidden="true" /> Act as {candidate.name}, {roleNames[candidate.role].toLowerCase()}
        </button>)}
      </li>)}</ul>
    </div>}

    {last && <p className={last.ok ? 'plant-outcome is-done' : 'plant-outcome is-refused'} role={last.ok ? 'status' : 'alert'}>
      {last.ok ? <CircleCheck size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
      <span>{last.ok ? last.text : `Not done: ${last.reason[0].toUpperCase()}${last.reason.slice(1)}`}</span>
    </p>}
  </section>;
}
