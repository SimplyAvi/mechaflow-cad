import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addStarter } from '../layout/starter';
import { emptyStack, record, redoStep, undoStep } from './commandStack';
import { designName } from '../intent/brief';
import { documentSolids } from './documentAdapter';
import { editDocument, parseDocument, saveDocument } from './documentFile';
import { canonicalJson, nativeExtension, newAssembly, newPart, sameDocument, type AssemblyDocument, type CadDocument, type DesignBrief, type DocumentFile, type PartDocument } from './documents';
import { firstFitting, firstPin, firstScrew, newFastenerPart, newShaftPart } from './partAuthoring';
import { encode, MAX_FILE_BYTES, ProjectError, type ProjectDirectory } from './projectDirectory';
import { sampleAssemblyDocument } from './sampleAssembly';
import type { DesktopProjectBridge } from './desktopProjectDirectory';
import { proposalsOf, proposeDocument } from './proposals';
import { recipeById, type RecipeId } from './recipes';
import { proposeSystemTree } from './systemTree';
import { systemTemplateFor } from './systemTemplates';
import { atRisk, saveState, worthCopying, type DocumentTab } from './documentTab';
import { prepareDocumentSave, SavedDocuments, type SavedDocument } from './savedDocuments';
import { carryMarks, withoutMeasurements } from '../measure/share';
import { keepWorn } from '../measure/worn';
import { projectDocuments } from './decisions';
import { RecoveryDrafts, type Draft } from './recoveryDrafts';
import { clockTime, useAutosave } from './useAutosave';

export { atRisk, saveState, type DocumentTab };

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
export interface DocumentSession {
  tabs: DocumentTab[];
  activeId: string | null;
  /** Unsaved work that no recovery copy covers, so leaving the page would lose it. */
  unprotected?: boolean;
}
export interface DocumentOptions {
  /** How this project was left, if it has been open in this page before. */
  session?: DocumentSession;
  onSessionChange?: (session: DocumentSession) => void;
  /** The user opened, closed or changed a document. */
  onUserChange?: () => void;
}

/** The tab a recovery copy brings back, or null when it holds nothing the saved document does not. */
function recoveredTab(draft: Draft, saved: SavedDocument[]): DocumentTab | null {
  try {
    const head = draft.base === null ? undefined : saved.find(item => item.file.document.id === draft.documentId);
    if (head) {
      const tab = savedTab(head), file = fileWith(tab, draft.file.document);
      return file === tab.file ? null : { ...tab, file };
    }
    if (draft.baseline && sameFile(draft.baseline, draft.file)) return null;
    return { file: draft.file, saved: draft.baseline, token: null, history: emptyStack() };
  } catch {
    return null;
  }
}
/** What was found waiting after the page was left without saving: one tab for each copy. */
interface Recovery { at: number; tabs: DocumentTab[]; drafts: Draft[] }

/** Open documents, their dirty state and their persistence. No renderer or selection state. */
export function useDocuments(openProject: () => Promise<ProjectDirectory>, { session, onSessionChange, onUserChange }: DocumentOptions = {}) {
  const store = useRef<SavedDocuments | null>(null);
  const drafts = useRef<RecoveryDrafts | null>(null);
  const saving = useRef(false);
  const [storage, setStorage] = useState<'opening' | 'ready' | 'unavailable'>('opening');
  const [busy, setBusy] = useState(false);
  const [restored] = useState(session);
  const [tabs, setTabs] = useState<DocumentTab[]>(restored?.tabs ?? []);
  const [activeId, setActiveId] = useState<string | null>(restored?.activeId ?? null);
  const [savedDocuments, setSavedDocuments] = useState<SavedDocument[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState<Recovery | null>(null);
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
        const directory = await openProject();
        const documents = new SavedDocuments(directory), copies = new RecoveryDrafts(directory);
        const list = await documents.list();
        // Read apart: a recovery file that cannot be read must not stop the documents opening.
        const found = restored ? null : await copies.list().catch(() => ({ drafts: [], damaged: true }));
        if (!live) return;
        store.current = documents;
        drafts.current = copies;
        setSavedDocuments(list.documents);
        const last = list.documents.find(item => item.file.document.id === list.activeDocumentId);
        if (last && !restored) { show(savedTab(last)); setNotice(`Reopened ${last.file.document.name} from this project.`); }
        if (list.unreadable.length) {
          setError(`${list.unreadable.length === 1 ? 'A saved document' : `${list.unreadable.length} saved documents`} could not be opened and was left untouched. ${list.unreadable[0].message}`);
        }
        if (found) {
          const back = found.drafts.map(draft => ({ draft, tab: recoveredTab(draft, list.documents) }));
          // The one worked on last first: it is the one shown after Restore.
          const offered = back.flatMap(({ draft, tab }) => tab ? [{ draft, tab }] : []).sort((a, b) => b.draft.savedAt - a.draft.savedAt);
          // A copy that holds nothing new is only clutter.
          const empty = new Set(back.filter(({ tab }) => !tab).map(({ draft }) => draft.documentId));
          if (empty.size) void copies.update(all => all.filter(draft => !empty.has(draft.documentId))).catch(() => {});
          if (offered.length) {
            const at = Math.max(...offered.map(({ draft }) => draft.savedAt));
            setRecovery({ at, tabs: offered.map(({ tab }) => tab), drafts: offered.map(({ draft }) => draft) });
            setNotice(`Recovered unsaved changes from ${clockTime(at)}. Restore or Discard them.`);
          }
          if (found.damaged) setError('A recovery copy of unsaved work could not be read and was left out.');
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

  // A plain reference rather than an effect event: a copy that finishes after this project
  // has left the screen still tells its session whether the work is covered.
  const session$ = useRef(onSessionChange);
  const current = useRef({ tabs, activeId });
  useLayoutEffect(() => { session$.current = onSessionChange; current.current = { tabs, activeId }; });
  const autosave = useAutosave(drafts, storage === 'ready', tabs, covered =>
    session$.current?.({ ...current.current, unprotected: !covered && current.current.tabs.some(atRisk) }));
  // The page may be left only once every change is copied or saved: while autosave is off,
  // has failed or has no storage, and for the moment before the next copy is made.
  const covered = storage === 'ready' && autosave.covered;
  const unprotected = unsavedWork && !covered;
  // Work not worth a copy, a part still blank, is lost without harm while the rest is looked after.
  const exposed = unsavedWork && (!covered || (autosave.state === 'pending' && tabs.some(worthCopying)));

  // A layout effect, so whoever asks about unsaved work never lags what is on screen.
  useLayoutEffect(() => {
    // Until storage has been read there may still be a document to reopen.
    if (storage !== 'opening' || restored) session$.current?.({ tabs, activeId, unprotected });
  }, [tabs, activeId, storage, restored, unprotected]);

  // In step with the screen: the warning is armed exactly while it says there is unsaved work.
  useLayoutEffect(() => {
    if (!exposed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [exposed]);

  const nextName = (label: string) => {
    const used = new Set([...tabs.map(tab => tab.file.document.name), ...savedDocuments.map(item => item.file.document.name)]);
    let index = 1;
    while (used.has(`${label} ${index}`)) index++;
    return `${label} ${index}`;
  };
  /** The open document as a file to leave the project with. */
  const copyOf = (tab: DocumentTab, includeMeasurements: boolean): DocumentFile => {
    const kept = prepareDocumentSave(tab.file, tab.saved);
    const file = includeMeasurements ? kept : withoutMeasurements(kept);
    return { ...file, document: keepWorn(file.document, projectDocuments(savedDocuments.map(item => item.file.document), tabs.map(item => item.file.document))) };
  };
  const changed = () => onUserChange?.();
  const start = (file: DocumentFile, scratch?: true) => { changed(); show({ file, saved: null, token: null, history: emptyStack(), ...scratch && { scratch } }); setNotice(''); };
  const replace = (next: DocumentTab) => setTabs(current => current.map(tab => idOf(tab) === idOf(next) ? next : tab));
  /** Show an opened file: the copy already here when it holds the same, else the file as a tab of its own.
   * Returns what to say about it. */
  const showFile = (file: DocumentFile, name: string): string => {
    const { document } = file;
    const same = (other: DocumentFile) => sameFile({ ...other, document }, file) && sameDocument(other.document, document);
    const open = tabs.find(tab => idOf(tab) === document.id);
    if (open && !same(open.file)) throw Error(`A different copy of ${open.file.document.name} is already open. Close it first.`);
    const stored = savedDocuments.find(item => item.file.document.id === document.id);
    const here = open ?? (stored && same(stored.file) ? savedTab(stored) : null);
    if (!here) {
      show({ file, saved: file, token: null, history: emptyStack() });
      return `Opened ${name}.`;
    }
    const marked = (entry: { label: string; state: CadDocument }) => ({ ...entry, state: carryMarks(entry.state, document) });
    const next: DocumentTab = { ...here, file: fileWith(here, carryMarks(here.file.document, document)), history: { past: here.history.past.map(marked), future: here.history.future.map(marked) } };
    show(next);
    replace(next);
    return next.file === here.file ? `Opened ${name}.` : `Opened ${name}. It is marked as worn. Save to keep the mark.`;
  };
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
    storage, busy, tabs, active, savedDocuments, notice, error, autosave,
    /** Unsaved work found waiting from before the page was left, until it is restored or discarded. */
    recovery: recovery && { at: recovery.at, names: recovery.tabs.map(tab => tab.file.document.name) },
    /** Bring the recovered changes back as unsaved edits. Undo history is not part of them. */
    restoreRecovery() {
      if (!recovery) return;
      const back = recovery.tabs.filter(tab => !tabs.some(open => idOf(open) === idOf(tab) && atRisk(open)));
      changed();
      autosave.adopt(back.map(idOf));
      setTabs(current => [...current.filter(tab => !back.some(other => idOf(other) === idOf(tab))), ...back]);
      if (back.length) setActiveId(idOf(back[0]));
      setRecovery(null);
      setError('');
      setNotice(`Restored unsaved changes from ${clockTime(recovery.at)}. Undo history is not restored.`);
    },
    /** Throw the recovered changes away. What was saved stays as it was. */
    discardRecovery() {
      if (!recovery) return;
      const gone = recovery.drafts;
      setRecovery(null);
      setNotice(`Discarded the unsaved changes from ${clockTime(recovery.at)}.`);
      // Only the copies that were offered: one made since, by this page, is newer work.
      void drafts.current?.update(all => all.filter(draft => !gone.some(old => old.documentId === draft.documentId && old.savedAt === draft.savedAt)))
        .catch(cause => setError(`Could not discard the recovered changes. ${reason(cause)}`));
    },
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
      return file.document;
    },
    /** Rewrite what the last step made, `from`, without recording another one: Undo still goes
     * back to before that step. Does nothing once the document has changed again. */
    amend(from: CadDocument, next: CadDocument, message: string) {
      if (!active || active.file.document !== from) return;
      const file = fileWith(active, next);
      if (file !== active.file) {
        changed();
        replace({ ...active, file });
      }
      setNotice(message);
      return file.document;
    },
    /** Record what rebuilding the active document worked out. It completes the last edit
     * rather than being one, so it is no undo step and says nothing. */
    settle(next: CadDocument) {
      if (active) replace({ ...active, file: fileWith(active, next) });
    },
    /** Bring open documents up to what another change says they are, such as a part fitted to the
     * layout it was started from. No Undo step is made: undoing that change brings them back. */
    sync(edits: CadDocument[]) {
      setTabs(current => {
        const next = [...current];
        let changedAny = false;
        for (const edit of edits) {
          let at = next.findIndex(tab => idOf(tab) === edit.id);
          if (at < 0) {
            const stored = savedDocuments.find(item => item.file.document.id === edit.id);
            if (!stored) continue;
            at = next.push(savedTab(stored)) - 1;
          }
          const file = fileWith(next[at]!, edit);
          if (file !== next[at]!.file) { next[at] = { ...next[at]!, file }; changedAny = true; }
        }
        return changedAny ? next : current;
      });
    },
    /** A step on the active document that starts a new one, such as a part from a stand-in, which
     * is then shown. The new document is unsaved. */
    spawn(next: CadDocument, label: string, message: string, made: CadDocument) {
      if (!active) return;
      changed();
      const file = fileWith(active, next), tab = { file: saveDocument(made), saved: null, token: null, history: emptyStack<CadDocument>() };
      setTabs(current => [...current.map(other => idOf(other) === idOf(active) && file !== active.file
        ? { ...active, file, history: record(active.history, label, active.file.document) } : other), tab]);
      setActiveId(made.id);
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
    /** A blank document. Returns its id. */
    create(kind: 'part' | 'assembly') {
      const file = saveDocument(kind === 'part' ? newPart(nextName('Part')) : newAssembly(nextName('Assembly')));
      start(file, true);
      return file.document.id;
    },
    /** A standard part modeled as its own part, from its table. Its size is changed in its feature. */
    createFastener(component: 'screw' | 'pin' | 'fitting') {
      const part = newFastenerPart({ screw: firstScrew, pin: firstPin, fitting: firstFitting }[component]);
      start(saveDocument(part), true);
      return part;
    },
    /** A shaft as an ordinary part, ready for its keyway and ring grooves. */
    createShaft() {
      start(saveDocument(newShaftPart(nextName('Shaft'))), true);
    },
    /** A new assembly with a first change already made, so Undo takes it back. */
    startAssembly(build: (blank: AssemblyDocument) => AssemblyDocument, label: string, message: string) {
      const blank = saveDocument(newAssembly(nextName('Assembly')));
      const file = fileWith({ file: blank, saved: null, token: null, history: emptyStack() }, build(blank.document as AssemblyDocument));
      changed();
      show({ file, saved: null, token: null, history: record(emptyStack(), label, blank.document) });
      setNotice(message);
      return file.document.id;
    },
    /** `base`, or `base` with a number if a document already has that name. */
    freeName(base: string) {
      const used = new Set([...tabs.map(tab => tab.file.document.name), ...savedDocuments.map(item => item.file.document.name)]);
      return used.has(base) ? nextName(base) : base;
    },
    /** A blank assembly that carries what the user said they are building. `drawn` also draws the template's
     * starter layout in it, where it has one, as a step Undo takes back. Returns the new document's id. */
    startDesign(brief: DesignBrief, { drawn = false }: { drawn?: boolean } = {}) {
      const base = designName(brief);
      const used = new Set([...tabs.map(tab => tab.file.document.name), ...savedDocuments.map(item => item.file.document.name)]);
      const name = used.has(base) ? nextName(base) : base;
      const said = brief.requirements.find(requirement => requirement.id === 'reach')?.unit;
      const units = said === 'cm' || said === 'm' || said === 'in' ? said : 'mm';
      const blank: AssemblyDocument = { ...newAssembly(name), units, brief };
      const tree = systemTemplateFor(brief.templateId);
      const planned = saveDocument(tree ? proposeSystemTree(blank) : blank);
      const starter = drawn && tree?.starter ? tree : null;
      if (starter) {
        const file = fileWith({ file: planned, saved: null, token: null, history: emptyStack() }, addStarter(planned.document as AssemblyDocument, starter.id).assembly);
        changed();
        show({ file, saved: null, token: null, history: record(emptyStack(), 'Add starter layout', planned.document) });
      } else {
        start(planned);
      }
      setError('');
      setNotice(starter
        ? `Started ${name} with its requirements and a starter drawing. Open Layout to reshape it. Its part tree is proposed for review.`
        : tree
          ? `Started ${name} with its requirements. Its part tree is proposed for review. Save to keep it.`
          : `Started ${name} with its requirements. Save to keep it.`);
      return planned.document.id;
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
      if (open) { changed(); show(open); } else start(saveDocument(sampleAssemblyDocument()), true);
    },
    activate(id: string) { changed(); setActiveId(id); setNotice(''); },
    close(id: string, back?: string | null) {
      changed();
      const index = tabs.findIndex(tab => idOf(tab) === id), rest = tabs.filter(tab => idOf(tab) !== id);
      setTabs(rest);
      if (back !== undefined && (back === null || rest.some(tab => idOf(tab) === back))) setActiveId(back);
      else if (id === activeId) setActiveId(rest.length ? idOf(rest[Math.min(index, rest.length - 1)]) : null);
      setNotice('');
      setError('');
    },
    /** Take away an assembly started for a part that was then not inserted, and show `back`, what was on screen before. Kept once anything else was done in it. */
    discardStarted(id: string, back: string | null) {
      const tab = tabs.find(item => idOf(item) === id);
      if (tab && !tab.token && tab.history.past.length === 1 && !tab.history.future.length) this.close(id, back);
    },
    rename(name: string) {
      const next = name.trim();
      if (!active || !next || next === active.file.document.name) return;
      // Renamed as the document is now, not as this page last drew it: a change made since, such as the
      // user's 3D printing choice put on a part just made, is kept.
      changed();
      setTabs(current => current.map(tab => {
        if (idOf(tab) !== idOf(active)) return tab;
        const file = fileWith(tab, editDocument(tab.file.document, draft => { draft.name = next; }));
        return file === tab.file ? tab : { ...tab, file, history: record(tab.history, 'Rename', tab.file.document) };
      }));
      setNotice('');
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
        setNotice(showFile(file, source.name));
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
        setNotice(showFile(file, selection.filename));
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
    /** A copy for the downloads folder. Body measurements stay out unless the user chose to include them. */
    download(includeMeasurements = false) {
      if (!active) return;
      const file = copyOf(active, includeMeasurements);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([new Uint8Array(encode(file))], { type: 'application/json' }));
      link.download = `${file.document.name.replace(/[^\p{L}\p{N} ._-]+/gu, '-')}${nativeExtension(file.document)}`;
      link.click();
      // Revoke after the browser has taken the URL for the download.
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
      setNotice(`Downloaded ${link.download}`);
    },
    async exportDevice(includeMeasurements = false) {
      const bridge: DesktopProjectBridge | undefined = window.mechaflowProject;
      if (!bridge || !active) return;
      try {
        const file = copyOf(active, includeMeasurements);
        const bytes = new Uint8Array(encode(file));
        const info = await bridge.currentProject();
        if (!info.available) throw Error(info.reason);
        if (await bridge.exportToDevice(info.context, `${file.document.name}${nativeExtension(file.document)}`, bytes)) setNotice('Exported document copy.');
      } catch (cause) { setError(`Could not export the document. ${reason(cause)}`); }
    },
  };
}
export type Documents = ReturnType<typeof useDocuments>;
