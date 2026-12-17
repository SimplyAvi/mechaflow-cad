import { clockTime } from './useAutosave';

/** Unsaved work found after the page was left. Asked before anything is brought back. */
export function RecoveryNotice({ at, names, onRestore, onDiscard }: {
  at: number; names: string[]; onRestore(): void; onDiscard(): void;
}) {
  const what = names.length <= 2 ? names.join(' and ') : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return <section className="precision-recovery" aria-label="Recovered unsaved changes">
    <p>
      <strong>Recovered unsaved changes from {clockTime(at)}</strong> in {what}. Undo history is not restored.
    </p>
    <div className="recovery-actions">
      <button type="button" onClick={onRestore}>Restore</button>
      <button type="button" onClick={onDiscard}>Discard</button>
    </div>
  </section>;
}
