import { useId, useState, type KeyboardEvent, type Ref } from 'react';
import { useSpeechInput } from '../intent/useSpeechInput';
import { PURPOSE_LIMIT, type PurposeSource } from './charter';

export interface Purpose {
  text: string;
  source: PurposeSource;
  /** The user's own choice that every part will be 3D printed. */
  printEverything?: boolean;
}

/** The optional sentence on what a project is for, typed or spoken. */
export function PurposeField({ value, onChange, problem, autoFocus = false, field }: {
  value: Purpose;
  onChange: (value: Purpose) => void;
  problem: string;
  autoFocus?: boolean;
  field?: Ref<HTMLTextAreaElement>;
}) {
  const id = useId();
  const [heard, setHeard] = useState('');
  const speech = useSpeechInput(
    transcript => onChange({ ...value, text: `${value.text} ${transcript}`.trim().slice(0, PURPOSE_LIMIT), source: 'voice' }),
    setHeard,
  );
  // One sentence has no line breaks: Enter submits, as in any one-line field.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  return <div className="purpose-field">
    <label htmlFor={id}>Project purpose</label>
    <textarea ref={field} id={id} name="project-purpose" rows={3} maxLength={PURPOSE_LIMIT} autoFocus={autoFocus}
      placeholder="A pick-and-place arm for a classroom, 3D printed, under $200" value={value.text}
      aria-invalid={problem ? true : undefined} aria-describedby={`${problem ? `${id}-problem ` : ''}${id}-help`}
      // Clearing the box starts over, so what is typed next is typed.
      onChange={event => onChange({ ...value, text: event.target.value, source: event.target.value.trim() ? value.source : 'typed' })}
      onKeyDown={onKeyDown} />
    {problem && <p id={`${id}-problem`} className="project-problem" role="alert">{problem}</p>}
    <div className="purpose-help">
      <p id={`${id}-help`} className="project-help">Optional, and can be added later. What you say is read into suggestions that you review.</p>
      <button type="button" className="purpose-speak" aria-pressed={speech.state === 'listening'} onClick={speech.start}>
        {speech.state === 'listening' ? 'Listening' : 'Speak'}
      </button>
    </div>
    <p className="project-help purpose-heard" role="status">{heard}</p>
    <label className="purpose-print">
      <input type="checkbox" name="print-everything" checked={value.printEverything ?? false} aria-describedby={`${id}-print`}
        onChange={event => onChange({ ...value, printEverything: event.target.checked })} />
      I will 3D print every part I make
    </label>
    <p id={`${id}-print`} className="project-help">Unticked, only what your sentence says is printed is set. The rest is decided after analysis.</p>
  </div>;
}
