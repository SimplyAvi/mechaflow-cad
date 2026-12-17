import { clockTime } from './useAutosave';

/** Unsaved work found after the page was left. Asked before anything is brought back. */
export function RecoveryNotice({ at, names, stacked, onRestore, onDiscard }: {
  at: number; names: string[]; stacked: boolean; onRestore(): void; onDiscard(): void;
}) {
  const what = names.length === 1 ? names[0] : `${names.length} documents`;
  return <section className={`precision-recovery${stacked ? ' is-stacked' : ''}`} data-workspace-overlay="true" aria-label="Recovered unsaved changes">
    <p>
      <strong>Recovered unsaved changes from {clockTime(at)}</strong> in {what}. Undo history is not restored.
    </p>
    <div className="recovery-actions">
      <button type="button" onClick={onRestore}>Restore</button>
      <button type="button" onClick={onDiscard}>Discard</button>
    </div>
  </section>;
}
