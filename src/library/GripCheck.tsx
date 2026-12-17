/* What a gripper's servo has to hold, and whether it can: the pad friction, the pinion efficiency and the share of a
 * stall torque to count are the user's, the force the jaws need is worked out from the design. The result is the same
 * one the Checks panel shows. A rough static estimate; see docs/grip-check.md. */
import { useId, useState, type FormEvent } from 'react';
import { FigureWorking } from '../precision/FigureWorking';
import type { AssemblyDocument } from '../precision/documents';
import { useUnits } from '../units/UnitsContext';
import {
  DEFAULT_PINION_EFFICIENCY, DEFAULT_STALL_SHARE, FRICTION_RANGE, GRIP_CHECK, gripCheckOf, judgeGrip, PLASTIC_FRICTION, RUBBER_FRICTION,
  type GripCheck, type GripContext as GripJudgeContext, type GripJudgement,
} from './gripForce';
import { ratingOf } from './catalog';
import type { MotorState } from './motorTorque';
import type { Placed } from './part';

const stateNames: Record<MotorState, string> = { pass: 'Pass', fail: 'Fail', 'not-checked': 'Not checked', 'out-of-date': 'Out of date' };
/** The parts panel's own marks: filled for holds, square for fails, diamond for what is not settled. */
const stateClass: Record<MotorState, string> = { pass: 'within', fail: 'over', 'not-checked': 'not-checked', 'out-of-date': 'incomplete' };

/** What the grip is worked out from; the units are the project's, read where it is shown. */
export type GripContext = Omit<GripJudgeContext, 'units'>;

const percentOf = (value: number | null | undefined, fallback: number) => String(Math.round((value ?? fallback) * 100));
const readPercent = (text: string): number => Number(text.trim().replace(/%$/, '')) / 100;

export function GripSection({ assembly, placed, locked, context, onSave }: {
  assembly: AssemblyDocument;
  placed: Placed & { item: NonNullable<Placed['item']> };
  locked: boolean;
  context: GripContext;
  onSave: (grip: GripCheck, announcement: string) => void;
}) {
  const { instance, item } = placed;
  const id = useId();
  const units = useUnits();
  const record = gripCheckOf(instance);
  const [values, setValues] = useState({
    friction: record?.friction ? String(record.friction) : '',
    efficiency: percentOf(record?.efficiency, DEFAULT_PINION_EFFICIENCY),
    share: percentOf(record?.stallShare, DEFAULT_STALL_SHARE),
    width: record?.partWidthMm ? units.value('length', record.partWidthMm) : '',
  });
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const judged = judgeGrip(assembly, { ...context, units });
  const rating = ratingOf(item, 'torqueNm');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const refuse = (field: string, text: string) => {
      setProblem({ field, text });
      (event.target as HTMLFormElement).querySelector<HTMLElement>(`[name="${field}"]`)?.focus();
    };
    const friction = Number(values.friction.trim());
    if (!values.friction.trim() || !(friction > 0 && friction <= 2)) {
      return refuse('grip-friction', `The pad friction is a number above 0, such as ${PLASTIC_FRICTION} for plain plastic or ${RUBBER_FRICTION} for a rubber pad.`);
    }
    const efficiency = readPercent(values.efficiency), stallShare = readPercent(values.share);
    if (!values.efficiency.trim() || !(efficiency > 0 && efficiency <= 1)) return refuse('grip-efficiency', 'The efficiency is a percentage above 0 and up to 100, such as 70.');
    if (!values.share.trim() || !(stallShare > 0 && stallShare <= 1)) return refuse('grip-share', 'The share of the stall torque is a percentage above 0 and up to 100, such as 50.');
    let partWidthMm: number | null = null;
    if (values.width.trim()) {
      const read = units.read('length', values.width, record?.partWidthMm ?? undefined);
      if (!read.ok || !(read.value > 0)) return refuse('grip-width', `The width of the part is a length above zero${read.ok ? '' : `: ${read.reason}`}.`.replace(/\.\.$/, '.'));
      partWidthMm = read.value;
    }
    setProblem(null);
    // What the grip rests on as it is now, to be recorded with it.
    const draft: GripCheck = { friction, efficiency, stallShare, partWidthMm, checked: null };
    const withDraft = (grip: GripCheck): AssemblyDocument => ({
      ...assembly, instances: assembly.instances.map(entry => entry.id === instance.id ? { ...entry, metadata: { ...entry.metadata, [GRIP_CHECK]: grip } } : entry),
    });
    const found = judgeGrip(withDraft(draft), { ...context, units });
    const next: GripCheck = { ...draft, checked: found?.fingerprint ? { fingerprint: found.fingerprint, requiredN: found.requiredN!, travel: found.travelFingerprint } : null };
    const result = judgeGrip(withDraft(next), { ...context, units });
    onSave(next, `${instance.name}: grip ${stateNames[result?.force.state ?? 'not-checked'].toLowerCase()}. ${result?.force.state === 'not-checked' ? result.force.why : ''}`.trim());
  };
  const field = (key: keyof typeof values, label: string, name: string, extra: Record<string, unknown> = {}) => <label key={key}>
    <span>{label}</span>
    <input name={name} inputMode="decimal" autoComplete="off" value={values[key]} disabled={locked} aria-invalid={problem?.field === name || undefined}
      aria-describedby={problem?.field === name ? `${id}-problem` : undefined} {...extra}
      onChange={event => { setValues(current => ({ ...current, [key]: event.target.value })); setProblem(null); }} />
  </label>;
  const verdict = (title: string, judgement: GripJudgement) => <div className="parts-result" role="status" aria-label={`${title} for ${instance.name}`}>
    <h4>{title}</h4>
    <span className={`parts-verdict is-${stateClass[judgement.state]}`}><span aria-hidden="true" />{stateNames[judgement.state]}</span>
    {judgement.lines.map(line => <p key={line} className="parts-drive-line">{line}</p>)}
    {judgement.fix && <p className="parts-drive-fix"><strong>Suggested fix</strong> {judgement.fix}</p>}
    {judgement.working && <FigureWorking source={judgement.working.source} steps={judgement.working.steps} units={units} />}
  </div>;

  return <section className="parts-drive" aria-label={`The grip of ${instance.name}`}>
    <h4>What it has to hold</h4>
    <p className="parts-basis">
      The jaws hold the payload by friction. Say what the pads grip with; the force each jaw needs is worked out from the payload, the acceleration the arm gives it and the project&rsquo;s safety factor,
      and set against what this servo can give through the pinion. Friction of {FRICTION_RANGE[0]} to {FRICTION_RANGE[1]} is typical for a friction grip; {PLASTIC_FRICTION} is taken for plain plastic and {RUBBER_FRICTION} for a rubber pad, both assumed.
    </p>
    <form className="parts-demand" onSubmit={submit} noValidate aria-label={`What ${instance.name} has to hold`}>
      {field('friction', 'Pad friction (μ)', 'grip-friction', { placeholder: String(PLASTIC_FRICTION), list: `${id}-friction` })}
      <datalist id={`${id}-friction`}>
        <option value={PLASTIC_FRICTION}>Plain plastic, assumed</option>
        <option value={RUBBER_FRICTION}>Rubber pad, assumed</option>
      </datalist>
      {field('efficiency', 'Pinion efficiency (%)', 'grip-efficiency')}
      {field('share', 'Share of a stall torque to count (%)', 'grip-share')}
      {field('width', units.label('Width of the part', 'length'), 'grip-width', { placeholder: 'not stated' })}
      {problem && <p id={`${id}-problem`} className="parts-problem" role="alert">{problem.text}</p>}
      <p className="parts-basis">
        {rating?.stall
          ? `${item.name}'s torque is a stall rating, which a servo cannot hold, so only this share of it counts for holding: at most half unless you know better. `
          : ''}The efficiency of the pinion is an estimate, {Math.round(DEFAULT_PINION_EFFICIENCY * 100)}% unless you change it. The width of the part is optional: it is what the jaw travel is checked against.
      </p>
      <button type="submit" className="is-primary" disabled={locked}>Check the grip</button>
    </form>
    {judged && <>
      {verdict('Grip force', judged.force)}
      {record?.partWidthMm ? verdict('Jaw travel', judged.travel) : null}
      {judged.candidates.length > 0 && <>
        <h4>Library servos that carry it</h4>
        <ul className="parts-candidates" aria-label="Library servos that carry the grip">
          {judged.candidates.map(entry => <li key={entry.item.itemId}>
            <span className="parts-name">{entry.item.name}</span>
            <span className="parts-meta">{units.fixed('force', entry.availableN, { digits: 3 })} per jaw · {units.fixed('torque', entry.countedNm, { digits: 3 })} counted{entry.stall ? ' of a stall rating' : ''}</span>
          </li>)}
        </ul>
      </>}
    </>}
  </section>;
}
