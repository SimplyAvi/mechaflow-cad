import { useEffect, useId, useRef, useState } from 'react';
import {
  acceptedSuggestions, normalizePurpose, pendingSuggestions, purposeProblem, revisePurpose, withPrintEverything, suggestionLabel, suggestionValue,
} from './charter';
import { PurposeField, type Purpose } from './PurposeField';
import type { ProjectEntry } from './workspace';
import type { Projects } from './useWorkspace';

/** What a project is for: edit the sentence and see what has been accepted from it. */
export function CharterDialog({ projects, project, onReview, reviewHref, onClose }: {
  projects: Projects;
  project: ProjectEntry;
  /** Shows the suggestions, where this page has the review queue. */
  onReview?: () => void;
  /** Where the review queue is, where this page has none. */
  reviewHref?: string;
  onClose: () => void;
}) {
  const charter = projects.charters[project.id] ?? null;
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [purpose, setPurpose] = useState<Purpose>({ text: charter?.purpose ?? '', source: charter?.source ?? 'typed', printEverything: charter?.printEverything ?? false });
  const [problem, setProblem] = useState('');
  const title = useId();
  const accepted = acceptedSuggestions(charter), waiting = pendingSuggestions(charter).length;
  const count = `${waiting} ${waiting === 1 ? 'suggestion' : 'suggestions'}`;

  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="project-dialog" aria-labelledby={title} onClose={onClose}>
    <h2 id={title}>What is {project.name} for?</h2>
    <form noValidate onSubmit={event => {
      event.preventDefault();
      const found = purposeProblem(purpose.text);
      if (found) { setProblem(found); field.current?.focus(); return; }
      dialog.current?.close();
      const printEverything = purpose.printEverything ?? false;
      if ((charter?.purpose ?? '') === normalizePurpose(purpose.text) && (charter?.printEverything ?? false) === printEverything) return;
      void projects.changeCharter(project.id, `${charter ? 'Edit' : 'Add'} purpose of ${project.name}`, `Saved what ${project.name} is for.`,
        current => withPrintEverything(revisePurpose(current, purpose.text, purpose.source), printEverything));
    }}>
      <PurposeField field={field} value={purpose} problem={problem} autoFocus onChange={next => { setPurpose(next); setProblem(''); }} />
      {accepted.length > 0 && <>
        <h3>Accepted for this project</h3>
        <dl className="charter-facts">
          {accepted.map(item => <div key={item.id}><dt>{suggestionLabel(item)}</dt><dd>{suggestionValue(item)}</dd></div>)}
        </dl>
      </>}
      {waiting > 0 && <p className="charter-waiting">
        {onReview
          ? <button type="button" onClick={() => { dialog.current?.close(); onReview(); }}>Review {count}</button>
          : <a href={reviewHref}>Review {count} in the 3D workspace</a>}
      </p>}
      <div className="project-dialog-actions">
        <button type="submit" className="project-primary">Save purpose</button>
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </form>
  </dialog>;
}
