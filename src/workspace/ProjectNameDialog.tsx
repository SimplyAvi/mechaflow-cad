import { useEffect, useId, useRef, useState } from 'react';
import { purposeProblem } from './charter';
import { PurposeField, type Purpose } from './PurposeField';
import { MAX_NAME_LENGTH } from './workspace';

interface Props {
  title: string;
  submit: string;
  help: string;
  initial?: string;
  problem: (name: string) => string | null;
  /** A new project also says what it is for. */
  askPurpose?: boolean;
  onSubmit: (name: string, purpose: Purpose) => void;
  onClose: () => void;
}

/** Names a new project and says what it is for, or renames one. Mounted only while open. */
export function ProjectNameDialog({ title, submit, help, initial = '', problem, askPurpose = false, onSubmit, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const purposeField = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState(initial);
  const [purpose, setPurpose] = useState<Purpose>({ text: '', source: 'typed' });
  const [problems, setProblems] = useState({ name: '', purpose: '' });
  const heading = useId(), field = useId(), error = useId();

  useEffect(() => {
    dialog.current?.showModal();
    // A name being replaced arrives selected, so typing takes its place.
    input.current?.select();
  }, []);

  return <dialog ref={dialog} className="project-dialog" aria-labelledby={heading} onClose={onClose}>
    <h2 id={heading}>{title}</h2>
    <form noValidate onSubmit={event => {
      event.preventDefault();
      const found = { name: problem(name) ?? '', purpose: (askPurpose ? purposeProblem(purpose.text) : null) ?? '' };
      setProblems(found);
      if (found.name || found.purpose) {
        (found.name ? input : purposeField).current?.focus();
        return;
      }
      dialog.current?.close();
      onSubmit(name, purpose);
    }}>
      <label htmlFor={field}>Project name</label>
      <input ref={input} id={field} name="project-name" value={name} required maxLength={MAX_NAME_LENGTH} autoComplete="off" autoFocus
        aria-invalid={problems.name ? true : undefined} aria-describedby={problems.name ? error : undefined}
        onChange={event => { setName(event.target.value); setProblems(current => ({ ...current, name: '' })); }} />
      {problems.name && <p id={error} className="project-problem" role="alert">{problems.name}</p>}
      {askPurpose && <PurposeField field={purposeField} value={purpose} problem={problems.purpose}
        onChange={next => { setPurpose(next); setProblems(current => ({ ...current, purpose: '' })); }} />}
      <p className="project-help">{help}</p>
      <div className="project-dialog-actions">
        <button type="submit" className="project-primary">{submit}</button>
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </form>
  </dialog>;
}
