/* The user's own library: keep a custom part for reuse, and place kept parts. */
import { useState } from 'react';
import type { AssemblyDocument, PartDocument } from '../precision/documents';
import type { dragsPart } from '../precision/placeSources';
import type { UserRecord } from './records';
import type { ProjectLibrary } from './useProjectLibrary';

export function UserLibraryView({ library, part, assembly, locked, onInsert, dragging }: {
  library: ProjectLibrary;
  /** The custom part on screen, if that is what is open. */
  part: PartDocument | null;
  assembly: AssemblyDocument | null;
  locked: boolean;
  onInsert: (record: UserRecord) => void;
  /** What makes a kept part draggable into the view. */
  dragging: (record: UserRecord) => ReturnType<typeof dragsPart> | undefined;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const unavailable = library.status === 'unavailable';
  return <div className="parts-scroll">
    <p className="parts-hint">Your own parts, shared by every project in this workspace. A project that uses one keeps its own copy of that version.</p>
    {library.userProblem && <p className="parts-problem parts-padded" role="alert">{library.userProblem}</p>}
    <div className="parts-padded">
      {part?.body ? <button type="button" className="is-primary" disabled={locked || library.status !== 'ready'} onClick={() => void library.publish(part)}>Save “{part.name}” to my library</button>
        : <p className="parts-basis">{unavailable ? 'Your library needs storage, which is unavailable.' : part ? 'Give this part a solid to save it here.' : 'Open a custom part with a solid to save it here.'}</p>}
    </div>
    {library.status === 'loading' ? <p className="parts-hint" role="status">Reading your library…</p>
      : !library.own.length ? !unavailable && <p className="parts-hint">Nothing here yet.</p>
        : <ul className="parts-own" aria-label="My library parts">
          {library.own.map(record => <li key={record.itemId} {...dragging(record)}>
            <span className="parts-name">{record.name}</span>
            <span className="parts-meta">Version {record.version}</span>
            {removing === record.itemId ? <div className="parts-own-actions" role="group" aria-label={`Remove ${record.name}`}>
              <span className="parts-basis">Take it off your library? Designs keep their copy.</span>
              <button type="button" autoFocus onClick={() => setRemoving(null)}>Keep</button>
              <button type="button" onClick={() => { setRemoving(null); void library.remove(record); }}>Remove</button>
            </div> : <div className="parts-own-actions">
              <button type="button" disabled={locked} aria-label={`Insert ${record.name}`} title={assembly ? `Adds to ${assembly.name}` : 'Starts a new assembly'} onClick={() => onInsert(record)}>Insert</button>
              <button type="button" aria-label={`Remove ${record.name} from my library`} onClick={() => setRemoving(record.itemId)}>Remove…</button>
            </div>}
          </li>)}
        </ul>}
  </div>;
}
