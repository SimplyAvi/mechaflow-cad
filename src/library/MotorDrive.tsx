/* What a placed motor drives, through what, and whether it can: the joint, the gear ratio and
 * efficiency are the user's, the torque the joint needs is worked out from the design. The
 * result is the same one the Checks panel shows. A rough static estimate; see docs/motor-torque.md. */
import { useId, useState, type FormEvent, type ReactElement } from 'react';
import type { AssemblyDocument } from '../precision/documents';
import { useUnits } from '../units/UnitsContext';
import { motorDriveOf, type MotorDrive } from './driveRecord';
import { judgeMotor, motorNeed, type MotorContext as TorqueContext, type MotorState } from './motorCheck';
import { candidateMassText, DEFAULT_GEAR_EFFICIENCY, fingerprintOf, GEAR_RATIOS, turningMates } from './motorTorque';
import type { Placed } from './part';

const stateNames: Record<MotorState, string> = { pass: 'Pass', fail: 'Fail', 'not-checked': 'Not checked', 'out-of-date': 'Out of date' };
/** The parts panel's own marks: filled for holds, square for fails, diamond for what is not settled. */
const stateClass: Record<MotorState, string> = { pass: 'within', fail: 'over', 'not-checked': 'not-checked', 'out-of-date': 'incomplete' };

/** What the torque is worked out from; the units are the project's, read where it is shown. */
export type MotorContext = Omit<TorqueContext, 'units'>;

/** "30", "30:1" or "30 to 1" is a ratio of thirty. */
const readRatio = (text: string): number => Number(text.trim().replace(/\s*(:|to)\s*1$/i, ''));
/** "90" or "90%" is ninety percent. */
const readEfficiency = (text: string): number => Number(text.trim().replace(/%$/, '')) / 100;

export function MotorDriveSection({ assembly, placed, locked, context, onSave }: {
  assembly: AssemblyDocument;
  placed: Placed & { item: NonNullable<Placed['item']> };
  locked: boolean;
  context: MotorContext;
  onSave: (drive: MotorDrive, announcement: string) => void;
}) {
  const { instance, item } = placed;
  const id = useId();
  const units = useUnits();
  const drive = motorDriveOf(instance);
  const joints = turningMates(assembly);
  const name = (instanceId: string) => assembly.instances.find(entry => entry.id === instanceId)?.name ?? 'a missing component';
  const [values, setValues] = useState({
    joint: drive && joints.some(mate => mate.id === drive.mateId) ? drive.mateId : '',
    ratio: String(drive?.gearRatio ?? 1),
    efficiency: String(Math.round((drive?.efficiency ?? DEFAULT_GEAR_EFFICIENCY) * 100)),
  });
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const judged = judgeMotor(assembly, instance, { ...context, units });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const refuse = (field: string, text: string) => {
      setProblem({ field, text });
      (event.target as HTMLFormElement).querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
    };
    if (!values.joint) return refuse('motor-joint', 'Choose the joint the motor drives.');
    const gearRatio = readRatio(values.ratio);
    if (!values.ratio.trim() || !(gearRatio >= 1 && gearRatio <= 10000)) return refuse('motor-ratio', 'The gear ratio is a number from 1 (direct drive) to 10,000, such as 30 or 30:1.');
    const efficiency = readEfficiency(values.efficiency);
    if (!values.efficiency.trim() || !(efficiency > 0 && efficiency <= 1)) return refuse('motor-efficiency', 'The efficiency is a percentage above 0 and up to 100, such as 90.');
    setProblem(null);
    const found = motorNeed(assembly, instance, values.joint, context);
    const next: MotorDrive = {
      mateId: values.joint, gearRatio, efficiency,
      checked: found.ok ? { fingerprint: fingerprintOf(found.need, { mateId: values.joint, gearRatio, efficiency }, item), requiredNm: found.need.totalNm } : null,
    };
    // The same words the Checks panel will show, from the drive as it is now saved.
    const saved = assembly.instances.map(entry => entry.id === instance.id ? { ...entry, metadata: { ...entry.metadata, motorDrive: next } } : entry);
    const result = judgeMotor({ ...assembly, instances: saved }, saved.find(entry => entry.id === instance.id)!, { ...context, units });
    onSave(next, `${instance.name}: ${stateNames[result.state].toLowerCase()}. ${found.ok ? '' : found.why}`.trim());
  };
  const field = (key: 'joint' | 'ratio' | 'efficiency', label: string, control: (props: Record<string, unknown>) => ReactElement) => {
    const name = `motor-${key}`;
    return <label key={key} className={key === 'joint' ? 'is-wide' : undefined}>
      <span>{label}</span>
      {control({
        name, value: values[key], disabled: locked, 'aria-invalid': problem?.field === name || undefined,
        'aria-describedby': problem?.field === name ? `${id}-problem` : undefined,
        onChange: (event: { target: { value: string } }) => { setValues(current => ({ ...current, [key]: event.target.value })); setProblem(null); },
      })}
    </label>;
  };

  return <section className="parts-drive" aria-label={`The joint ${instance.name} drives`}>
    <h4>What it drives</h4>
    <p className="parts-basis">
      Say which joint this motor turns. What it has to give is worked out from what hangs beyond that joint, the payload at its reach and the cycle time.
      Leave Torque above empty: this works it out.
    </p>
    {joints.length ? <form className="parts-demand" onSubmit={submit} noValidate aria-label={`What ${instance.name} drives`}>
      {field('joint', 'Joint it drives', props => <select {...props} title={values.joint ? undefined : 'Choose a joint'}>
        <option value="">Not chosen</option>
        {joints.map(mate => <option key={mate.id} value={mate.id}>{mate.name}: {name(mate.ends[0].instanceId)} to {name(mate.ends[1].instanceId)}</option>)}
      </select>)}
      {field('ratio', 'Gear ratio (:1)', props => <input {...props} inputMode="decimal" autoComplete="off" list={`${id}-ratios`} />)}
      <datalist id={`${id}-ratios`}>{GEAR_RATIOS.map(ratio => <option key={ratio} value={ratio} />)}</datalist>
      {field('efficiency', 'Gearbox efficiency (%)', props => <input {...props} inputMode="decimal" autoComplete="off" />)}
      {problem && <p id={`${id}-problem`} className="parts-problem" role="alert">{problem.text}</p>}
      <p className="parts-basis">A ratio of 1 is direct drive and loses nothing; the efficiency applies above it.</p>
      <button type="submit" className="is-primary" disabled={locked}>Check motor torque</button>
    </form> : <p className="parts-basis">This assembly has no turning joint yet. Mate two components with a revolute joint, then say which one this motor drives.</p>}

    {drive && <div className="parts-result" role="status" aria-label={`Motor torque check for ${instance.name}`}>
      <span className={`parts-verdict is-${stateClass[judged.state]}`}><span aria-hidden="true" />{stateNames[judged.state]}</span>
      {judged.lines.map(line => <p key={line} className="parts-drive-line">{line}</p>)}
      {judged.fix && <p className="parts-drive-fix"><strong>Suggested fix</strong> {judged.fix}</p>}
      {judged.need && <>
        <h4>Library motors that carry it</h4>
        {judged.candidates?.length
          ? <ul className="parts-candidates" aria-label={`Library motors with the smallest gear ratio that carries ${judged.need.jointName}`}>
            {judged.candidates.map(entry => <li key={entry.item.itemId}>
              <span className="parts-name">{entry.item.name}</span>
              <span className="parts-meta">
                {entry.ratio}:1 · {units.fixed('torque', entry.outputNm, { digits: 3 })} · {entry.speedRpm === null ? 'speed not published' : `${Number(entry.speedRpm.toPrecision(3)).toLocaleString('en-US')} rpm${entry.lowSpeedRpm === null ? '' : ` (${Number(entry.lowSpeedRpm.toPrecision(3)).toLocaleString('en-US')} on its lower supply)`}`} · {candidateMassText(entry, units)}
              </span>
            </li>)}
          </ul>
          : <p className="parts-basis">No library motor carries it even through {GEAR_RATIOS[GEAR_RATIOS.length - 1]}:1.</p>}
        <p className="parts-basis">Each motor at the smallest ratio that carries the torque and the speed, at {Math.round((drive.efficiency) * 100)}% efficiency above 1:1. Motors with no published speed are listed after the others. A joint module (an actuator) is weighed with its gearbox and driver inside; a bare motor geared down is weighed without the reduction, which the library has no mass for. A rough static estimate, not a dynamic analysis: motor torque falls as speed rises, and a motor's own weight is not added to the joint it drives.</p>
      </>}
    </div>}
  </section>;
}
