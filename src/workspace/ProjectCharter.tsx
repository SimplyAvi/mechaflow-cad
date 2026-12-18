import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { CharterDialog } from './CharterDialog';
import { pendingSuggestions } from './charter';
import type { Projects } from './useWorkspace';
import './projects.css';

/** Ctrl/Cmd+Z for a page without an undo command of its own. */
export function useProjectUndoKeys(projects: Projects, enabled: boolean) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!enabled || event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return;
    const target = event.target as HTMLElement;
    if (window.document.querySelector('dialog[open]') || target.matches?.('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    void (event.shiftKey ? projects.redo() : projects.undo());
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
}

/** The active project's purpose, beside the switcher. Without one it offers, quietly. */
export function ProjectCharter({ projects, onReview, reviewHref, ownUndo = false }: {
  projects: Projects;
  onReview?: () => void;
  reviewHref?: string;
  /** Offer undo here, on a page that has no undo command. */
  ownUndo?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const project = projects.active;
  const charter = project ? projects.charters[project.id] : undefined;
  // Undefined means it could not be read, which opening the project explains.
  if (!project || charter === undefined) return null;
  const waiting = pendingSuggestions(charter).length;
  const purpose = charter?.purpose || null;

  return <div className="project-charter">
    <button type="button" ref={trigger} className={`charter-chip${purpose ? '' : ' is-missing'}`} aria-haspopup="dialog"
      aria-label={purpose ? `Project purpose: ${purpose}${waiting ? `, ${waiting} to review` : ''}` : 'Add a purpose for this project'}
      title={purpose ?? 'Say what this project is for, if you like'} onClick={() => setEditing(true)}>
      <span className="charter-text">{purpose ?? 'Add a purpose'}</span>
      <span className="charter-short">{purpose ? 'Purpose' : 'Add purpose'}</span>
      {waiting > 0 && <span className="charter-count" aria-hidden="true">{waiting}</span>}
    </button>
    {ownUndo && projects.charterUndoLabel && <button type="button" className="charter-undo" title={`Undo ${projects.charterUndoLabel}`}
      onClick={() => void projects.undo()}>Undo purpose change</button>}
    {editing && <CharterDialog key={project.id} projects={projects} project={project} onReview={onReview} reviewHref={reviewHref}
      onClose={() => { setEditing(false); trigger.current?.focus(); }} />}
  </div>;
}
