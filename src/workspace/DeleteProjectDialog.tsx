import { useEffect, useId, useRef } from 'react';
import type { ProjectEntry } from './workspace';

interface Props {
  project: ProjectEntry;
  /** Its folder goes to the system Trash rather than staying where it is. */
  toTrash: boolean;
  /** It holds work that exists only in this page, which no restore would bring back. */
  unsaved: boolean;
  onDelete: () => void;
  onClose: () => void;
}

/** Asks before deleting a project, naming it. Mounted only while open. */
export function DeleteProjectDialog({ project, toTrash, unsaved, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId(), consequence = useId(), reason = useId();

  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="project-dialog" aria-labelledby={heading} aria-describedby={consequence} onClose={onClose}>
    <h2 id={heading}>Delete {project.name}?</h2>
    <div id={consequence}>
      {toTrash ? <>
        <p>Its folder, <code>{project.folder}</code>, moves to the Trash with its documents, references and designs.</p>
        <p className="project-help">To get it back, move that folder back into the workspace folder, then restore it under Recently deleted.</p>
      </> : <>
        <p>It leaves your projects. Its documents, references and designs are kept.</p>
        <p className="project-help">You can restore it under Recently deleted.</p>
      </>}
    </div>
    {unsaved && <p id={reason} className="project-problem" role="alert">It has unsaved changes. Save or close those documents first.</p>}
    <div className="project-dialog-actions">
      <button type="button" autoFocus onClick={() => dialog.current?.close()}>Cancel</button>
      <button type="button" className="project-danger" aria-disabled={unsaved ? true : undefined} aria-describedby={unsaved ? reason : undefined}
        onClick={() => {
          if (unsaved) return;
          dialog.current?.close();
          onDelete();
        }}>Delete {project.name}</button>
    </div>
  </dialog>;
}
