import { useEffect, useId, useRef, useState } from 'react';
import { MAX_NAME_LENGTH } from './workspace';

interface Props {
  title: string;
  submit: string;
  help: string;
  initial?: string;
  problem: (name: string) => string | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Names a new project, or renames one. Mounted only while open. */
export function ProjectNameDialog({ title, submit, help, initial = '', problem, onSubmit, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initial);
  const [found, setFound] = useState('');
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
      const next = problem(name);
      if (next) { setFound(next); return; }
      dialog.current?.close();
      onSubmit(name);
    }}>
      <label htmlFor={field}>Project name</label>
      <input ref={input} id={field} name="project-name" value={name} required maxLength={MAX_NAME_LENGTH} autoComplete="off" autoFocus
        aria-invalid={found ? true : undefined} aria-describedby={found ? error : undefined}
        onChange={event => { setName(event.target.value); setFound(''); }} />
      {found && <p id={error} className="project-problem" role="alert">{found}</p>}
      <p className="project-help">{help}</p>
      <div className="project-dialog-actions">
        <button type="submit" className="project-primary">{submit}</button>
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </form>
  </dialog>;
}
