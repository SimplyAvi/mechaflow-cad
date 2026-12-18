/* The project as its folder is laid out: assemblies and the parts each needs, shared
 * parts, and the library versions it is built with. */
import { dragsPart, savedPartSource, type PlaceSource } from '../precision/placeSources';
import { useRef } from 'react';
import type { Documents } from '../precision/useDocuments';
import type { ProjectEntry } from '../workspace/workspace';
import { BUNDLE_EXTENSION } from './bundleName';
import type { LayoutPart } from './layout';
import { USER_LIBRARY_ID } from '../precision/documents';
import type { ProjectLibrary, ReferenceState, ReferenceStatus } from './useProjectLibrary';

const statusText: Record<ReferenceStatus, (reference: ReferenceState) => string> = {
  current: () => 'Up to date',
  update: reference => `Version ${reference.latest!.version} available`,
  differs: () => 'Library differs; the project’s copy is used',
  'project-copy': () => 'Kept in this project only',
  missing: () => 'Copy missing',
  altered: () => 'Copy altered; not used',
};

interface Props {
  library: ProjectLibrary;
  documents: Documents;
  project: ProjectEntry | null;
  /** Why documents cannot be opened now. */
  locked: boolean;
  /** Why the project cannot be exported now. */
  exportBlocked: string | false;
  onExport: () => void;
  onImport: (file: File) => void;
  onReview: () => void;
  /** A saved part is being dragged toward the view, or no longer is. */
  onDragPart: (source: PlaceSource | null) => void;
}

export function ProjectBrowser({ library, documents, project, locked, exportBlocked, onExport, onImport, onReview, onDragPart }: Props) {
  const { layout, references } = library;
  const bundle = useRef<HTMLInputElement>(null);
  const relinkFile = useRef<HTMLInputElement>(null);
  const relinking = useRef<ReferenceState | null>(null);
  const activeId = documents.active?.file.document.id;

  /** A saved part with a solid can also be dragged into the view; a click still opens it. */
  const dragging = (id: string) => {
    const saved = documents.savedDocuments.find(item => item.file.document.id === id)?.file.document;
    return !locked && saved?.kind === 'part' && saved.body ? dragsPart(() => savedPartSource(saved), onDragPart) : undefined;
  };
  const file = (id: string, label: string, detail: string, kind: 'part' | 'assembly', note = '') => <button type="button" className="browser-file"
    aria-current={id === activeId ? 'page' : undefined} disabled={locked || documents.busy} onClick={() => void documents.openSaved(id)} {...dragging(id)}>
    <span className={`kind-glyph kind-${kind}`} aria-hidden="true" />
    <span className="browser-name">{label}</span>
    <span className="browser-detail">{detail}{note && <em>{note}</em>}</span>
  </button>;
  const partNote = (part: LayoutPart) => part.behind ? 'Used at an earlier revision' : '';
  const parts = (title: string, items: LayoutPart[]) => items.length > 0 && <li>
    <span className="browser-folder">{title}/</span>
    <ul>{items.map(part => <li key={part.documentId}>
      {part.saved ? file(part.documentId, part.name, part.path.split('/').at(-2)!, 'part', partNote(part))
        : <span className="browser-file is-static"><span className="kind-glyph kind-part" aria-hidden="true" />
          <span className="browser-name">{part.name}</span><span className="browser-detail">{part.path.split('/').at(-2)} · held by its assembly</span></span>}
    </li>)}</ul>
  </li>;

  const reference = (item: ReferenceState) => <li key={`${item.libraryId}:${item.itemId}@${item.version}`} className="browser-reference">
    <span className="browser-name">{item.name}</span>
    <span className="browser-detail">
      {item.libraryId === USER_LIBRARY_ID ? 'My library' : 'Standard'} v{item.version}{item.quantity > 0 && ` · ×${item.quantity}`}
    </span>
    <span className={`browser-status is-${item.status}`}>{statusText[item.status](item)}</span>
    {(item.status === 'missing' || item.status === 'altered') && <button type="button" className="browser-action" aria-label={`Relink ${item.name}`}
      onClick={() => { relinking.current = item; relinkFile.current?.click(); }}>Relink…</button>}
  </li>;

  const empty = !layout.assemblies.length && !layout.shared.length && !layout.loose.length;
  return <nav className="project-browser-tree" aria-label="Project browser">
    <h2>{project?.name ?? 'Project'}</h2>
    {library.error && <p className="browser-problem" role="alert">{library.error}</p>}
    {library.updates.length > 0 && <button type="button" className="browser-updates" onClick={onReview}>
      Review {library.updates.length === 1 ? 'library update' : `${library.updates.length} library updates`}
    </button>}
    {library.status === 'loading' ? <p className="browser-empty" role="status">Reading the project folder…</p>
      : empty ? <p className="browser-empty">Nothing saved yet. Saved assemblies and parts are filed here.</p>
        : <ul className="browser-tree">
          {layout.assemblies.length > 0 && <li>
            <span className="browser-folder">assemblies/</span>
            <ul>{layout.assemblies.map(assembly => <li key={assembly.documentId}>
              <span className="browser-folder">{assembly.folder.split('/')[1]}/</span>
              <ul>
                <li>{file(assembly.documentId, assembly.name, 'assembly', 'assembly')}</li>
                {parts('parts', assembly.parts)}
              </ul>
            </li>)}</ul>
          </li>}
          {parts('shared-parts', layout.shared)}
          {parts('parts', layout.loose)}
        </ul>}
    {library.status !== 'loading' && references.length > 0 && <>
      <h3 id="browser-library">Library parts</h3>
      <ul className="browser-references" aria-labelledby="browser-library">{references.map(reference)}</ul>
    </>}
    {documents.tabs.some(tab => tab.file !== tab.saved) && <p className="browser-note">Unsaved changes are not filed yet.</p>}
    {library.kept.length > 0 && <p className="browser-note">
      Left as you changed {library.kept.length === 1 ? 'it' : 'them'}: {library.kept.join(', ')}
    </p>}
    <div className="browser-bundle">
      <button type="button" aria-disabled={exportBlocked ? true : undefined} title={exportBlocked || 'Save this project as one file that opens anywhere'}
        onClick={() => { if (exportBlocked) documents.announce(exportBlocked); else onExport(); }}>Export bundle…</button>
      <button type="button" onClick={() => bundle.current?.click()}>Import bundle…</button>
    </div>
    <input ref={bundle} type="file" hidden accept={`${BUNDLE_EXTENSION},.json`} aria-label="Project bundle file"
      onChange={event => {
        const chosen = event.target.files?.[0];
        event.target.value = '';
        if (chosen) onImport(chosen);
      }} />
    <input ref={relinkFile} type="file" hidden accept=".json" aria-label="Original library part file"
      onChange={event => {
        const chosen = event.target.files?.[0];
        event.target.value = '';
        if (chosen && relinking.current) void library.relink(relinking.current, chosen);
      }} />
  </nav>;
}
