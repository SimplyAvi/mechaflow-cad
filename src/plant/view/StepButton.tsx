/* A waiting step as the button that takes it. Sending a technician names who goes: a team leader picks one of the
 * free technicians, and a technician who is free takes the job themselves. Each choice says which job it is for, since two jobs
 * can wait at once with the same technicians to send. */
import { useId } from 'react';
import type { ActionId, PendingStep, Simulation, Target } from '../sim';
import { jobOf, personOf } from '../sim';

interface Props {
  sim: Simulation;
  person: string;
  step: PendingStep;
  onAct: (action: ActionId, target: Target) => void;
}

export function StepButtons({ sim, person, step, onAct }: Props) {
  const captionId = useId();
  if (step.action !== 'dispatch') {
    return <button type="button" className="plant-step-button" onClick={() => onAct(step.action, step.target)}>{step.text}</button>;
  }
  const me = personOf(sim, person);
  if (me.role === 'maintenance') {
    const station = sim.def.stations.find(candidate => candidate.id === step.target.station)!.name;
    // A technician does one job at a time: the layer refuses a second, so the button says which job holds them.
    const mine = jobOf(sim, me.id);
    return <button type="button" className="plant-step-button" disabled={mine !== undefined} onClick={() => onAct('dispatch', step.target)}>
      Take {step.target.workOrder} at {station} yourself{mine ? ` (you are on ${mine.id})` : ''}
    </button>;
  }
  const technicians = sim.def.people.filter(candidate => candidate.role === 'maintenance');
  const busy = (id: string) => jobOf(sim, id) !== undefined;
  return <div className="plant-step-choice" role="group" aria-labelledby={captionId}>
    <p id={captionId} className="plant-step-caption">{step.text}</p>
    <div className="plant-step-choices">
      {technicians.map(technician => <button key={technician.id} type="button" className="plant-step-button" disabled={busy(technician.id)}
        title={busy(technician.id) ? `${technician.name} is on another job` : undefined}
        onClick={() => onAct('dispatch', { ...step.target, technician: technician.id })}>
        Send {technician.name}{busy(technician.id) ? ' (busy)' : ''}
      </button>)}
    </div>
  </div>;
}
