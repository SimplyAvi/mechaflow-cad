import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from './commandStack';
import { designName } from '../intent/brief';
import { documentSolids } from './documentAdapter';
import { editDocument, parseDocument, saveDocument } from './documentFile';
import { canonicalJson, nativeExtension, newAssembly, newPart, type AssemblyDocument, type CadDocument, type DesignBrief, type DocumentFile, type PartDocument } from './documents';
import { encode, MAX_FILE_BYTES, ProjectError, type ProjectDirectory } from './projectDirectory';
import { sampleAssemblyDocument } from './sampleAssembly';
import type { DesktopProjectBridge } from './desktopProjectDirectory';
import { proposalsOf, proposeDocument } from './proposals';
import { recipeById, type RecipeId } from './recipes';
import { proposeSystemTree } from './systemTree';
import { systemTemplateFor } from './systemTemplates';
import { prepareDocumentSave, SavedDocuments, type DocumentSaveToken, type SavedDocument } from './savedDocuments';

export interface DocumentTab {
  file: DocumentFile;
  /** The bytes this tab came from or last saved (project storage or an opened file). */
  saved: DocumentFile | null;
  /** Present once the document has a head in project storage. */
  token: DocumentSaveToken | null;
  /** Edits made in this session. Saving keeps it; closing the document drops it. */
  history: CommandStack<CadDocument>;
}
/** Work that exists only in this page and would be lost by closing it. */
export const atRisk = (tab: DocumentTab): boolean => tab.file !== tab.saved;
export const saveState = (tab: DocumentTab): 'Saved' | 'Unsaved changes' | 'Not saved yet' =>
  !tab.token ? 'Not saved yet' : atRisk(tab) ? 'Unsaved changes' : 'Saved';

const idOf = (tab: DocumentTab) => tab.file.document.id;
const reason = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const savedTab = ({ file, token }: SavedDocument): DocumentTab => ({ file, saved: file, token, history: emptyStack() });
const sameFile = (a: DocumentFile, b: DocumentFile) => canonicalJson(a) === canonicalJson(b);

/** The tab's file holding `content`. It keeps the tab's revision, which only saving
 * advances, and is the saved file itself again when nothing differs from it. */
function fileWith(tab: DocumentTab, content: CadDocument): DocumentFile {
  const { revision, versionId } = tab.file.document;
  const file = saveDocument({ ...content, revision, versionId }, tab.file);
  if (sameFile(file, tab.file)) return tab.file;
  return tab.saved && sameFile(file, tab.saved) ? tab.saved : file;
}

/** One project's open documents, kept while another project is on screen. */
export interface DocumentSession { tabs: DocumentTab[]; activeId: string | null }
export interface DocumentOptions {
  /** How this project was left, if it has been open in this page before. */
  session?: DocumentSession;
  onSessionChange?: (session: DocumentSession) => void;
  /** The user opened, closed or changed a document. */
  onUserChange?: () => void;
}

/** Open documents, their dirty state and their persistence. No renderer or selection state. */
export function useDocuments(openProject: () => Promise<ProjectDirectory>, { session, onSessionChange, onUserChange }: DocumentOptions = {}) {
  const store = useRef<SavedDocuments | null>(null);
  const saving = useRef(false);
  const [storage, setStorage] = useState<'opening' | 'ready' | 'unavailable'>('opening');
  const [busy, setBusy] = useState(false);
  const [restored] = useState(session);
  const [tabs, setTabs] = useState<DocumentTab[]>(restored?.tabs ?? []);
  const [activeId, setActiveId] = useState<string | null>(restored?.activeId ?? null);
  const [savedDocuments, setSavedDocuments] = useState<SavedDocument[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const active = tabs.find(tab => idOf(tab) === activeId);
  const unsavedWork = tabs.some(atRisk);

  const show = useCallback((tab: DocumentTab) => {
    setTabs(current => current.some(other => idOf(other) === idOf(tab)) ? current : [...current, tab]);
    setActiveId(idOf(tab));
    setError('');
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const documents = new SavedDocuments(await openProject());
        const list = await documents.list();
        if (!live) return;
        store.current = documents;
        setSavedDocuments(list.documents);
        const last = list.documents.find(item => item.file.document.id === list.activeDocumentId);
        if (last && !restored) { show(savedTab(last)); setNotice(`Reopened ${last.file.document.name} from this project.`); }
        if (list.unreadable.length) {
          setError(`${list.unreadable.length === 1 ? 'A saved document' : `${list.unreadable.length} saved documents`} could not be opened and was left untouched. ${list.unreadable[0].message}`);
        }
        setStorage('ready');
      } catch (cause) {
        if (!live) return;
        setStorage('unavailable');
        setError(`Saved documents are unavailable. ${reason(cause)}`);
      }
    })();
    return () => { live = false; };
  }, [openProject, show, restored]);

  const keep = useEffectEvent((next: DocumentSession) => onSessionChange?.(next));
  // A layout effect, so whoever asks about unsaved work never lags what is on screen.
  useLayoutEffect(() => {
    // Until storage has been read there may still be a document to reopen.
    if (storage !== 'opening' || restored) keep({ tabs, activeId });
  }, [tabs, activeId, storage, restored]);

  // In step with the screen: the warning is armed exactly while it says there is unsaved work.
  useLayoutEffect(() => {
    if (!unsavedWork) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedWork]);

  const nextName = (label: string) => {
    const used = new Set([...tabs.map(tab => tab.file.document.name), ...savedDocuments.map(item => item.file.document.name)]);
    let index = 1;
    while (used.has(`${label} ${index}`)) index++;
    return `${label} ${index}`;
  };
  const changed = () => onUserChange?.();
  const start = (file: DocumentFile) => { changed(); show({ file, saved: null, token: null, history: emptyStack() }); setNotice(''); };
  const replace = (next: DocumentTab) => setTabs(current => current.map(tab => idOf(tab) === idOf(next) ? next : tab));
  const travel = (step: typeof undoStep<CadDocument>, verb: string) => {
    // A save in flight would overwrite the result with what it wrote.
    const move = active && !saving.current ? step(active.history, active.file.document) : null;
    if (!move) return false;
    changed();
    replace({ ...active!, file: fileWith(active!, move.state), history: move.stack });
    setNotice(`${verb} ${move.label}.`);
    return true;
  };

  return {
    storage, busy, tabs, active, savedDocuments, notice, error,
    dismissError: () => setError(''),
    announce: (message: string) => setNotice(message),
    /** Take an edited copy of the active document as one undoable step named `label`.
     * It is validated and left unsaved. */
    apply(next: CadDocument, label: string, message = '') {
      if (!active) return;
      const file = fileWith(active, next);
      if (file !== active.file) {
        changed();
        replace({ ...active, file, history: record(active.history, label, active.file.document) });
      }
      setNotice(message);
    },
    /** Take edited copies of documents that need not be on screen, each as one undoable
     * step named `label` in its own history. Saved ones are opened; nothing is saved. */
    revise(edits: CadDocument[], label: string, message: string) {
      const next = [...tabs];
      for (const edit of edits) {
        let at = next.findIndex(tab => idOf(tab) === edit.id);
        if (at < 0) {
          const stored = savedDocuments.find(item => item.file.document.id === edit.id);
          if (!stored) continue;
          at = next.push(savedTab(stored)) - 1;
        }
        const tab = next[at], file = fileWith(tab, edit);
        if (file !== tab.file) next[at] = { ...tab, file, history: record(tab.history, label, tab.file.document) };
      }
      changed();
      setTabs(next);
      setActiveId(current => current ?? (next[0] ? idOf(next[0]) : null));
      setNotice(message);
    },
    /** Show a document and change it as one undoable step named `label`. One with no tab
     * or saved copy, such as a part only a design pins, starts from `from`. */
    change(from: CadDocument, to: CadDocument, label: string, message: string) {
      const next = [...tabs];
      let at = next.findIndex(tab => idOf(tab) === from.id);
      if (at < 0) {
        const stored = savedDocuments.find(item => item.file.document.id === from.id);
        const file = stored ? null : saveDocument(from);
        at = next.push(stored ? savedTab(stored) : { file: file!, saved: file, token: null, history: emptyStack() }) - 1;
      }
      const tab = next[at], file = fileWith(tab, to);
      if (file !== tab.file) next[at] = { ...tab, file, history: record(tab.history, label, tab.file.document) };
      changed();
      setTabs(next);
      setActiveId(from.id);
      setNotice(message);
    },
    undoLabel: active?.history.past.at(-1)?.label,
    redoLabel: active?.history.future.at(-1)?.label,
    undo: () => travel(undoStep, 'Undid'),
    redo: () => travel(redoStep, 'Redid'),
    create(kind: 'part' | 'assembly') {
      start(saveDocument(kind === 'part' ? newPart(nextName('Part')) : newAssembly(nextName('Assembly'))));
    },
    /** A new assembly with a first change already made, so Undo takes it back. */
    startAssembly(build: (blank: AssemblyDocument) => AssemblyDocument, label: string, message: string) {
      changed();
      const blank = saveDocument(newAssembly(nextName('Assembly')));
      const file = fileWith({ file: blank, saved: null, token: null, history: emptyStack() }, build(blank.document as AssemblyDocument));
      show({ file, saved: null, token: null, history: record(emptyStack(), label, blank.document) });
      setNotice(message);
    },
    /** A blank assembly that carries what the user said they are building. */
    startDesign(brief: DesignBrief) {
      const base = designName(brief);
      const used = new Set([...tabs.map(tab => tab.file.document.name), ...savedDocuments.map(item => item.file.document.name)]);
      const name = used.has(base) ? nextName(base) : base;
      const said = brief.requirements.find(requirement => requirement.id === 'reach')?.unit;
      const units = said === 'cm' || said === 'm' || said === 'in' ? said : 'mm';
      const blank: AssemblyDocument = { ...newAssembly(name), units, brief };
      const tree = systemTemplateFor(brief.templateId);
      start(saveDocument(tree ? proposeSystemTree(blank) : blank));
      setError('');
      setNotice(tree
        ? `Started ${name} with its requirements. Its part tree is proposed for review. Save to keep it.`
        : `Started ${name} with its requirements. Save to keep it.`);
    },
    /** Propose the active design's part tree, as one undoable step. */
    proposeTree() {
      if (active?.file.document.kind !== 'assembly') return;
      this.apply(proposeSystemTree(active.file.document), 'Propose part tree', 'Proposed the part tree. Nothing is added until you accept.');
    },
    /** A blank document holding what a recipe proposes. Throws when the request cannot be built. */
    propose(recipe: RecipeId, request: string) {
      const name = nextName(recipeById(recipe)!.documentName);
      const document = proposeDocument(recipe, request, name);
      start(saveDocument(document));
      setError('');
      const count = proposalsOf(document).length;
      setNotice(`${count} ${count === 1 ? 'proposal' : 'proposals'} for ${name}. Nothing is applied until you accept.`);
    },
    openSample() {
      const open = tabs.find(tab => !tab.token && tab.file.document.name === 'Sample assembly');
      if (open) { changed(); show(open); } else start(saveDocument(sampleAssemblyDocument()));
    },
    activate(id: string) { changed(); setActiveId(id); setNotice(''); },
    close(id: string) {
      changed();
      const index = tabs.findIndex(tab => idOf(tab) === id), rest = tabs.filter(tab => idOf(tab) !== id);
      setTabs(rest);
      if (id === activeId) setActiveId(rest.length ? idOf(rest[Math.min(index, rest.length - 1)]) : null);
      setNotice('');
      setError('');
    },
    rename(name: string) {
      const next = name.trim();
      if (!active || !next || next === active.file.document.name) return;
      this.apply(editDocument(active.file.document, draft => { draft.name = next; }), 'Rename');
    },
    async openSaved(id: string) {
      changed();
      const open = tabs.find(tab => idOf(tab) === id);
      if (open) { show(open); setNotice(''); return; }
      setBusy(true);
      setNotice('Opening the saved document…');
      try {
        const found = await store.current!.open(id);
        show(savedTab(found!));
        setNotice(`Opened ${found!.file.document.name}.`);
      } catch (cause) { setNotice(''); setError(`Could not open that document. ${reason(cause)}`); }
      finally { setBusy(false); }
    },
    /** Open the part behind a component or a tree node. One never saved starts from the copy
     * the assembly pins, so its first save carries on from that version. */
    async openPart(pinned: PartDocument) {
      if (tabs.some(tab => idOf(tab) === pinned.id) || savedDocuments.some(item => item.file.document.id === pinned.id)) {
        await this.openSaved(pinned.id);
        return;
      }
      const file = saveDocument(pinned);
      changed();
      show({ file, saved: file, token: null, history: emptyStack() });
      setNotice(`Opened ${pinned.name}. Save it to keep it as its own document.`);
    },
    async openFile(source: File) {
      changed();
      setBusy(true);
      setNotice(`Opening ${source.name}…`);
      try {
        if (source.size > MAX_FILE_BYTES) throw Error('Native document exceeds 10 MB.');
        const file = parseDocument(await source.text());
        documentSolids(file.document); // Refuse a document that cannot be displayed before showing it.
        const same = (other: DocumentFile) => canonicalJson(other) === canonicalJson(file);
        const open = tabs.find(tab => idOf(tab) === file.document.id);
        if (open && !same(open.file)) throw Error(`A different copy of ${open.file.document.name} is already open. Close it first.`);
        const stored = savedDocuments.find(item => item.file.document.id === file.document.id);
        show(open ?? (stored && same(stored.file) ? savedTab(stored) : { file, saved: file, token: null, history: emptyStack() }));
        setNotice(`Opened ${source.name}.`);
      } catch (cause) { setNotice(''); setError(`Could not open ${source.name}. ${reason(cause)}`); }
      finally { setBusy(false); }
    },
    async openDevice() {
      const bridge: DesktopProjectBridge | undefined = window.mechaflowProject;
      if (!bridge || !store.current) return;
      changed();
      setBusy(true);
      try {
        const info = await bridge.currentProject();
        if (!info.available) throw Error(info.reason);
        const selection = await bridge.importFromDevice(info.context);
        if (!selection) return;
        const file = parseDocument(new TextDecoder().decode(selection.bytes));
        documentSolids(file.document);
        const open = tabs.find(tab => idOf(tab) === file.document.id);
        if (open && canonicalJson(open.file) !== canonicalJson(file)) throw Error(`A different copy of ${file.document.name} is already open. Close it first.`);
        show(open ?? { file, saved: file, token: null, history: emptyStack() });
        setNotice(`Opened ${selection.filename}.`);
      } catch (cause) { setError(`Could not open the selected document. ${reason(cause)}`); }
      finally { setBusy(false); }
    },
    async save() {
      const tab = active, documents = store.current;
      if (!tab || !documents || saving.current) return;
      saving.current = true;
      setBusy(true);
      setError('');
      const name = tab.file.document.name;
      setNotice(`Saving ${name}…`);
      try {
        const result = await documents.save(tab.file, tab.token, tab.saved);
        setTabs(current => current.map(other => idOf(other) === idOf(tab) ? { ...savedTab(result), history: other.history } : other));
        setSavedDocuments(current => [...current.filter(item => item.file.document.id !== idOf(tab)), result]);
        setNotice(`Saved ${name} · revision ${result.file.document.revision}`);
      } catch (cause) {
        const next = cause instanceof ProjectError && cause.status === 'conflict' ? ' Download keeps your copy. Close this tab and use Open… to get the saved one.' : '';
        setNotice('');
        setError(`Could not save ${name}. ${reason(cause)}${next}`);
      } finally {
        saving.current = false;
        setBusy(false);
      }
    },
    download() {
      if (!active) return;
      const file = prepareDocumentSave(active.file, active.saved);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([new Uint8Array(encode(file))], { type: 'application/json' }));
      link.download = `${file.document.name.replace(/[^\p{L}\p{N} ._-]+/gu, '-')}${nativeExtension(file.document)}`;
      link.click();
      // Revoke after the browser has taken the URL for the download.
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
      setNotice(`Downloaded ${link.download}`);
    },
    async exportDevice() {
      const bridge: DesktopProjectBridge | undefined = window.mechaflowProject;
      if (!bridge || !active) return;
      try {
        const file = prepareDocumentSave(active.file, active.saved);
        const bytes = new Uint8Array(encode(file));
        const info = await bridge.currentProject();
        if (!info.available) throw Error(info.reason);
        if (await bridge.exportToDevice(info.context, `${file.document.name}${nativeExtension(file.document)}`, bytes)) setNotice('Exported document copy.');
      } catch (cause) { setError(`Could not export the document. ${reason(cause)}`); }
    },
  };
}
export type Documents = ReturnType<typeof useDocuments>;
