import type { MouseEvent } from 'react';

/** Under a row of the tree or component list: the part has been saved since it was
 * placed. Nothing moves to the new version until the button is used. */
export function NewerRevision({ id, name, revision, disabled, tabIndex, onUpdate }: {
  /** Names the mark, for the row it describes. */
  id: string;
  name: string;
  revision: number;
  disabled?: boolean;
  tabIndex?: number;
  onUpdate: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return <div className="newer-revision">
    <span id={id} className="newer-badge">Newer revision available</span>
    <button type="button" className="tree-update" disabled={disabled} tabIndex={tabIndex}
      aria-label={`Update to revision ${revision} for ${name}`} onClick={onUpdate}
      // The row underneath opens its part on a double click.
      onDoubleClick={event => event.stopPropagation()}>Update to revision {revision}</button>
  </div>;
}
