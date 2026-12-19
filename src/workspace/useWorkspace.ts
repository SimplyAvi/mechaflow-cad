import { useEffect, useRef, useState } from 'react';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from '../precision/commandStack';
import type { UnitSystem } from '../units/units';
import { migrateRecentProjects, settleCockpitSaves } from './cockpitSession';
import { newCharter, normalizePurpose, purposeProblem, withPrintEverything, type Charter, type PurposeSource } from './charter';
import { openProjects, projectNameProblem, Workspace, type OpenProjects, type ProjectEntry, type WorkspaceState } from './workspace';
import type { WorkspaceDirectory } from './workspaceDirectory';
import { holdsMeasurements } from '../measure/share';
import type { ShareQuestion } from '../measure/ShareDialog';
import { SavedDocuments } from '../precision/savedDocuments';

const reason = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const empty: WorkspaceState = { activeProjectId: null, projects: [], deleted: [] };

/* Opening may write (the first index, a migration), so opens in one page take turns. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
};

/** Each project's charter. Missing for one that could not be read, which is left alone. */
type Charters = Readonly<Record<string, Charter | null | undefined>>;

/** Each project's unit system, where one has been chosen. */
type UnitSystems = Readonly<Record<string, UnitSystem | undefined>>;

interface Loaded {
  status: 'opening' | 'ready' | 'unavailable';
  workspace: Workspace | null;
  state: WorkspaceState;
  charters: Charters;
  unitSystems: UnitSystems;
  unavailable?: string;
  /** The announcement of a folder the user just chose, which this page shows. */
  arrival?: { text: string };
  /** The project this page created last, so its suggestions can be shown once. */
  createdId?: string;
  folder?: WorkspaceDirectory['folder'];
  /** A deleted project's folder goes to the system Trash. */
  trashes?: boolean;
}

async function readCharters(workspace: Workspace): Promise<Charters> {
  return Object.fromEntries(await Promise.all(workspace.state.projects.map(async ({ id }) =>
    [id, await workspace.charter(id).catch(() => undefined)] as const)));
}
async function readUnitSystems(workspace: Workspace): Promise<UnitSystems> {
  return Object.fromEntries(await Promise.all(workspace.state.projects.map(async ({ id }) =>
    [id, await workspace.unitSystem(id).catch(() => undefined)] as const)));
}

/** The libraries every project shares, with the user's own as it is now. */
async function sharedView(workspace: Workspace) {
  const [{ UserLibrary }, { libraryView }] = await Promise.all([import('../library/userLibrary'), import('../library/view')]);
  const { records } = await new UserLibrary(workspace.shared()).list().catch(() => ({ records: [] }));
  return libraryView({ user: records });
}

/** What undo puts back: which projects were open, or one project's charter. */
type Past = { kind: 'open'; state: OpenProjects } | { kind: 'charter'; projectId: string; charter: Charter | null };

const without = (stack: CommandStack<Past>, projectId: string): CommandStack<Past> => {
  const kept = ({ state }: { state: Past }) => state.kind !== 'charter' || state.projectId !== projectId;
  return { past: stack.past.filter(kept), future: stack.future.filter(kept) };
};

/** Set just before the reload that shows a newly chosen folder, so the next page can say so. */
export const FOLDER_ARRIVAL = 'mechaflow.opened-workspace-folder';

/** The open workspace, its projects and the undo history of changes to them. */
export function useWorkspace(openWorkspace: () => Promise<WorkspaceDirectory>) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'opening', workspace: null, state: empty, charters: {}, unitSystems: {} });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Held here so that switching projects does not bring a dismissed notice back.
  const [readNotice, setReadNotice] = useState('');
  /** Set when the work moved to another folder while this page was open. */
  const [moved, setMoved] = useState<{ name: string; notice: string } | null>(null);
  const [history, setHistory] = useState<CommandStack<Past>>(emptyStack);
  // Undo means the last thing done: projects until the user works in a document.
  const [leading, setLeading] = useState(false);
  /** What the last change did, for the status line. A new object each time. */
  const [announcement, setAnnouncement] = useState<{ text: string } | null>(null);
  const [sharing, setSharing] = useState<ShareQuestion | null>(null);
  const acting = useRef(false);
  /** The charter change in flight, which the next one waits for. */
  const charterTurn = useRef(Promise.resolve(true));
  const unitTurn = useRef(Promise.resolve(true));

  useEffect(() => {
    let live = true;
    void inTurn(async () => {
      let folder: WorkspaceDirectory['folder'];
      let trashes = false;
      const arrived = Boolean(sessionStorage.getItem(FOLDER_ARRIVAL));
      try {
        const directory = await openWorkspace();
        folder = directory.folder;
        trashes = Boolean(directory.trash);
        const workspace = await Workspace.open(directory);
        try { await migrateRecentProjects(workspace); }
        catch (cause) { if (live) setError(`An earlier cockpit design could not be moved into a project and was kept. ${reason(cause)}`); }
        const [charters, unitSystems] = [await readCharters(workspace), await readUnitSystems(workspace)];
        if (!live) return;
        const arrival = arrived && folder ? { text: `Opened workspace folder ${folder.name}.` } : undefined;
        setLoaded({ status: 'ready', workspace, state: workspace.state, charters, unitSystems, folder, trashes, arrival });
        sessionStorage.removeItem(FOLDER_ARRIVAL);
        if (arrival) setAnnouncement(arrival);
      } catch (cause) {
        if (!live) return;
        sessionStorage.removeItem(FOLDER_ARRIVAL);
        setLoaded({ status: 'unavailable', workspace: null, state: empty, charters: {}, unitSystems: {}, folder, unavailable: reason(cause) });
      }
    });
    return () => { live = false; };
  }, [openWorkspace]);

  useEffect(() => loaded.folder?.watch?.(setMoved), [loaded.folder]);

  const { workspace, state } = loaded;
  const folder = loaded.folder && moved ? { ...loaded.folder, name: moved.name } : loaded.folder;
  const notice = moved?.notice ?? loaded.folder?.notice ?? '';

  /** One change at a time. Answers false when it was refused. */
  const act = async (change: (workspace: Workspace) => Promise<unknown>): Promise<boolean> => {
    if (!workspace || acting.current) return false;
    acting.current = true;
    setBusy(true);
    setError('');
    try {
      await change(workspace);
      const [charters, unitSystems] = [await readCharters(workspace), await readUnitSystems(workspace)];
      setLoaded(current => ({ ...current, state: workspace.state, charters, unitSystems }));
      return true;
    } catch (cause) {
      setError(reason(cause));
      return false;
    } finally {
      acting.current = false;
      setBusy(false);
    }
  };
  const remember = (label: string, message: string, past: Past) => {
    setHistory(stack => record(stack, label, past));
    setLeading(true);
    setAnnouncement({ text: message });
  };
  /** A change to which projects are open, which undo takes back. */
  const recorded = (label: string, message: string, change: (workspace: Workspace) => Promise<unknown>) => {
    const before = openProjects(state);
    return act(change).then(done => {
      if (done) remember(label, message, { kind: 'open', state: before });
      return done;
    });
  };
  /** A change that undo does not take back; a deleted project is restored from its own list. */
  const lasting = async (message: () => string, change: (workspace: Workspace) => Promise<unknown>) => {
    const done = await act(change);
    if (done) {
      setLeading(false);
      setAnnouncement({ text: message() });
    }
    return done;
  };
  /** A change to one project's charter, which undo takes back. Suggestions are
   * decided one click after another, so these queue instead of being refused. */
  const changeCharter = (projectId: string, label: string, message: string, change: (charter: Charter | null) => Charter | null) => {
    charterTurn.current = charterTurn.current.then(async () => {
      let before: Charter | null = null;
      const done = await act(async current => { ({ before } = await current.updateCharter(projectId, change)); });
      if (done) remember(label, message, { kind: 'charter', projectId, charter: before });
      return done;
    });
    return charterTurn.current;
  };
  const travel = async (step: typeof undoStep<Past>, verb: string): Promise<void> => {
    const next = (step === undoStep ? history.past : history.future).at(-1)?.state;
    if (!next || !workspace) return;
    let replaced: Past = { kind: 'open', state: openProjects(state) };
    const done = await act(async current => {
      if (next.kind === 'open') await current.restore(next.state);
      else {
        const { before } = await current.updateCharter(next.projectId, () => next.charter);
        replaced = { kind: 'charter', projectId: next.projectId, charter: before };
      }
    });
    const move = done && step(history, replaced);
    if (!move) return;
    setHistory(move.stack);
    setAnnouncement({ text: `${verb} ${move.label}.` });
  };
  const top = leading ? history.past.at(-1) : undefined;

  return {
    status: loaded.status,
    state,
    folder,
    /** Set until dismissed when the work is in another folder than the one asked for. */
    folderNotice: notice === readNotice ? '' : notice,
    dismissFolderNotice: () => setReadNotice(notice),
    /** Why there is no project storage. */
    unavailable: loaded.unavailable ?? '',
    /** Set when this page shows a folder the user just chose. */
    arrival: loaded.arrival,
    /** Let the user pick another workspace folder, and show it. */
    chooseFolder: () => {
      setError('');
      void loaded.folder!.choose().then(chosen => {
        if (!chosen) return;
        sessionStorage.setItem(FOLDER_ARRIVAL, '1');
        window.location.reload();
      }, cause => setError(reason(cause)));
    },
    busy,
    error,
    announcement,
    dismissError: () => setError(''),
    active: state.projects.find(project => project.id === state.activeProjectId) ?? null,
    directory: (id: string) => workspace!.project(id),
    /** Where the libraries every project shares are kept. */
    shared: () => workspace!.shared(),
    charters: loaded.charters,
    /** Each project's unit system, where one was chosen; the others are shown in metric. */
    unitSystems: loaded.unitSystems,
    /** Choose how numbers are shown and typed in a project. Nothing stored changes. */
    // Switched one after another these queue, so that the last choice is the one kept, not refused while the one before is written.
    changeUnitSystem: (projectId: string, unitSystem: UnitSystem) => {
      unitTurn.current = unitTurn.current.then(() => lasting(
        () => `Showing ${unitSystem === 'us' ? 'US customary' : 'metric'} units.`,
        async current => { await current.updateUnitSystem(projectId, unitSystem); }));
      return unitTurn.current;
    },
    createdId: loaded.createdId,
    changeCharter,
    nameProblem: (name: string, renaming?: string) => projectNameProblem(name, state, renaming),
    /** Say that something outside these changes failed, where their failures are shown. */
    report: (cause: unknown) => setError(reason(cause)),
    /** Whether deleting this project moves a folder to the system Trash. */
    goesToTrash: (project: ProjectEntry) => Boolean(loaded.trashes && project.folder),
    rename: (project: ProjectEntry, name: string) => name.trim() === project.name ? Promise.resolve(true)
      : lasting(() => `Renamed ${project.name} to ${name.trim()}.`, current => current.rename(project.id, name)),
    remove: (project: ProjectEntry) => lasting(
      () => loaded.trashes && project.folder ? `Deleted ${project.name}. Its folder is in the Trash.` : `Deleted ${project.name}. It is under Recently deleted.`,
      async current => {
        await settleCockpitSaves(project.id);
        await current.remove(project.id);
        // Its charter is out of reach until it is restored, so undo does not try.
        setHistory(stack => without(stack, project.id));
      }),
    recover: (project: ProjectEntry) => lasting(() => `Restored ${project.name}.`, current => current.recover(project.id)),
    /** Asked by ProjectSwitcher when the project holds body measurements. */
    sharing,
    endSharing: () => setSharing(null),
    /** Hand the project to `save` as one file. Loaded only when asked for. A project that holds body
     * measurements is asked about first, and nothing is written until that is answered. */
    exportBundle: async (project: ProjectEntry, save: (name: string, bytes: Uint8Array) => string) => {
      const write = async (includeMeasurements: boolean | null) => {
        let summary = '', ask = false;
        const done = await act(async current => {
          const directory = current.project(project.id);
          if (includeMeasurements === null && (await new SavedDocuments(directory).list()).documents.some(item => holdsMeasurements(item.file.document))) {
            ask = true;
            return;
          }
          const [{ exportBundle }, shared] = await Promise.all([import('../library/bundle'), sharedView(current)]);
          await settleCockpitSaves(project.id);
          const result = await exportBundle({ projectId: project.id, name: project.name, charter: await current.charter(project.id), unitSystem: await current.unitSystem(project.id), directory, shared, includeMeasurements: includeMeasurements ?? false });
          const file = save(project.name, result.bytes);
          summary = `Exported ${file}: ${result.documents} ${result.documents === 1 ? 'document' : 'documents'}, ${result.parts} library ${result.parts === 1 ? 'part' : 'parts'}.`
            + (result.missing.length ? ` ${result.missing.length} library ${result.missing.length === 1 ? 'version has' : 'versions have'} no copy and ${result.missing.length === 1 ? 'is' : 'are'} not in it.` : '');
        });
        if (!done) return;
        // Asked once the change above has ended, so the answer is never refused as a second one.
        if (ask) setSharing({ title: `Export ${project.name} bundle`, confirm: 'Export bundle', run: include => void write(include) });
        else {
          setLeading(false);
          setAnnouncement({ text: summary });
        }
      };
      await write(null);
    },
    /** Make a new project from a bundle file and switch to it. */
    importBundle: (file: File) => {
      let summary = '';
      return lasting(() => summary, async current => {
        const [{ importBundle, readBundle, MAX_BUNDLE_BYTES }, shared] = await Promise.all([import('../library/bundle'), sharedView(current)]);
        if (file.size > MAX_BUNDLE_BYTES) throw Error('This bundle is too large to open.');
        const bundle = await readBundle(new Uint8Array(await file.arrayBuffer()));
        const entry = await importBundle(current, bundle, shared);
        summary = `Imported ${entry.name} from ${file.name}.`;
      });
    },
    create: (name: string, purpose: string, source: PurposeSource, printEverything = false) =>
      recorded(`New project ${name.trim()}`, `Created project ${name.trim()}.`, async current => {
        const problem = purposeProblem(purpose);
        if (problem) throw Error(problem);
        // With nothing said there is nothing to keep, so no charter is written.
        const charter = normalizePurpose(purpose) || printEverything ? withPrintEverything(newCharter(purpose, source), printEverything) : undefined;
        const { id } = await current.create(name, { charter });
        setLoaded(previous => ({ ...previous, createdId: id }));
      }),
    close: (project: ProjectEntry) => recorded(`Close ${project.name}`, `Closed ${project.name}. It is under Recent projects.`, current => current.close(project.id)),
    async activate(id: string) {
      const done = await act(current => current.activate(id));
      if (done) {
        setLeading(false);
        setAnnouncement({ text: `Switched to ${state.projects.find(project => project.id === id)!.name}.` });
      }
      return done;
    },
    undoLabel: top?.label,
    /** Set when the next undo is of a charter, for pages with no undo button of their own. */
    charterUndoLabel: top?.state.kind === 'charter' ? top.label : undefined,
    redoLabel: leading ? history.future.at(-1)?.label : undefined,
    undo: () => travel(undoStep, 'Undid'),
    redo: () => travel(redoStep, 'Redid'),
    /** The user changed something else, which is now what undo means. */
    yieldHistory: () => setLeading(false),
  };
}
export type Projects = ReturnType<typeof useWorkspace>;
