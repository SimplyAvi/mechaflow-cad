/* A waiting step as the button that takes it. Sending a technician names who goes: a team leader picks one of the
 * free technicians, and a technician takes the job themselves. */
import type { ActionId, PendingStep, Simulation, Target } from '../sim';
import { personOf } from '../sim';

const OPEN = new Set(['assigned', 'on-site', 'locked-out', 'in-repair', 'repaired', 'verified']);

interface Props {
  sim: Simulation;
  person: string;
  step: PendingStep;
  onAct: (action: ActionId, target: Target) => void;
}

export function StepButtons({ sim, person, step, onAct }: Props) {
  if (step.action !== 'dispatch') {
    return <button type="button" className="plant-step-button" onClick={() => onAct(step.action, step.target)}>{step.text}</button>;
  }
  const me = personOf(sim, person);
  if (me.role === 'maintenance') {
    return <button type="button" className="plant-step-button" onClick={() => onAct('dispatch', step.target)}>Take {step.target.workOrder} yourself</button>;
  }
  const technicians = sim.def.people.filter(candidate => candidate.role === 'maintenance');
  const busy = (id: string) => sim.workOrders.some(order => order.assignee === id && OPEN.has(order.state));
  return <div className="plant-step-choices" role="group" aria-label={step.text}>
    {technicians.map(technician => <button key={technician.id} type="button" className="plant-step-button" disabled={busy(technician.id)}
      title={busy(technician.id) ? `${technician.name} is on another job` : undefined}
      onClick={() => onAct('dispatch', { ...step.target, technician: technician.id })}>
      Send {technician.name}{busy(technician.id) ? ' (busy)' : ''}
    </button>)}
  </div>;
}
