/* The shared libraries as the classic cockpit shows them: what every project of this
 * workspace draws from. Read here; parts are placed in the 3D workspace. */
import { useEffect, useRef, useState } from 'react';
import type { Projects } from '../workspace/useWorkspace';
import { categoryLabels, items, LIBRARY_NOTE, type Category } from './catalog';
import { searchItems } from './find';
import { PartThumbnail } from './PartPicture';
import type { UserRecord } from './records';
import './shared-library.css';

export function SharedLibraryButton({ projects }: { projects: Projects }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return <>
    <button type="button" className="shared-library-open" onClick={() => setOpen(true)}>Standard parts library</button>
    {open && <dialog ref={dialog} className="shared-library-dialog" aria-labelledby="shared-library-title" onClose={() => setOpen(false)}>
      <Contents projects={projects} />
      <button type="button" className="shared-library-close" onClick={() => dialog.current?.close()}>Close</button>
    </dialog>}
  </>;
}

function Contents({ projects }: { projects: Projects }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  // Null until read, so an unread library never looks empty.
  const [own, setOwn] = useState<UserRecord[] | null>(null);
  const ready = projects.status === 'ready';
  const [shared] = useState(() => ready ? projects.shared() : null);

  useEffect(() => {
    if (!shared) return;
    let live = true;
    void import('./userLibrary').then(({ UserLibrary }) => new UserLibrary(shared).list())
      .then(({ records }) => { if (live) setOwn(records); }, error => { if (live) { setOwn([]); projects.report(error); } });
    return () => { live = false; };
  }, [shared]); // eslint-disable-line react-hooks/exhaustive-deps -- reported once, when read.

  const results = searchItems(query, category);
  const ownParts = own && [...new Map(own.map(record => [record.itemId, record])).values()];
  return <>
    <h2 id="shared-library-title">Parts library</h2>
    <section aria-labelledby="shared-standard-title">
      <h3 id="shared-standard-title">Shared standard library</h3>
      <p>One read-only copy of {items.length} parts, used by every project. A project pins the version it was designed with, so a newer library changes nothing until you update it.</p>
      <div className="shared-library-find">
        <input type="search" aria-label="Search the shared library" placeholder="bolt, M5, wheel bearing" value={query} onChange={event => setQuery(event.target.value)} />
        <select aria-label="Shared library part type" value={category} onChange={event => setCategory(event.target.value as Category | 'all')}>
          <option value="all">All types</option>
          {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <p role="status">{results.length} {results.length === 1 ? 'part' : 'parts'}</p>
      {results.length ? <ul className="shared-library-list" tabIndex={0} aria-label="Standard parts">
        {results.map(item => <li key={item.itemId}><PartThumbnail item={item} /><span><span>{item.name}</span><small>{item.designation} · version {item.version}</small></span></li>)}
      </ul> : <p>No standard part matches.</p>}
      <p><small>{LIBRARY_NOTE}</small></p>
    </section>
    <section aria-labelledby="shared-user-title">
      <h3 id="shared-user-title">My library</h3>
      {!ownParts ? <p role="status">{ready ? 'Reading your library…' : 'Your library needs storage, which is unavailable.'}</p>
        : ownParts.length ? <ul className="shared-library-list">{ownParts.map(record => <li key={record.itemId}><span>{record.name}</span><small>Version {record.version}</small></li>)}</ul>
          : <p>No parts of your own yet. Save one from the 3D workspace.</p>}
    </section>
  </>;
}
