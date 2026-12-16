import { useEffect, useId, useRef, useState } from 'react';
import { MAX_NAME_LENGTH } from './workspace';
import type { Projects } from './useWorkspace';

/** Names a new project. Mounted only while open. */
export function NewProjectDialog({ projects, onClose }: { projects: Projects; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const title = useId(), field = useId(), error = useId();

  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="project-dialog" aria-labelledby={title} onClose={onClose}>
    <h2 id={title}>New project</h2>
    <form noValidate onSubmit={event => {
      event.preventDefault();
      const found = projects.nameProblem(name);
      if (found) { setProblem(found); return; }
      dialog.current?.close();
      void projects.create(name);
    }}>
      <label htmlFor={field}>Project name</label>
      <input id={field} name="project-name" value={name} required maxLength={MAX_NAME_LENGTH} autoComplete="off" autoFocus
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? error : undefined}
        onChange={event => { setName(event.target.value); setProblem(''); }} />
      {problem && <p id={error} className="project-problem" role="alert">{problem}</p>}
      <p className="project-help">It starts empty, with its own documents and designs.</p>
      <div className="project-dialog-actions">
        <button type="submit" className="project-primary">Create project</button>
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </form>
  </dialog>;
}
