import { useEffect, useRef, useState } from 'react';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from '../precision/commandStack';
import { migrateRecentProjects, settleCockpitSaves } from './cockpitSession';
import { openProjects, projectNameProblem, Workspace, type OpenProjects, type ProjectEntry, type WorkspaceState } from './workspace';
import type { WorkspaceDirectory } from './workspaceDirectory';

const reason = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const empty: WorkspaceState = { activeProjectId: null, projects: [], deleted: [] };

/* Opening may write (the first index, a migration), so opens in one page take turns. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
};

interface Loaded {
  status: 'opening' | 'ready' | 'unavailable';
  workspace: Workspace | null;
  state: WorkspaceState;
  folder?: WorkspaceDirectory['folder'];
  /** A deleted project's folder goes to the system Trash. */
  trashes?: boolean;
}

/** The open workspace, its projects and the undo history of opening and closing them. */
export function useWorkspace(openWorkspace: () => Promise<WorkspaceDirectory>) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'opening', workspace: null, state: empty });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<CommandStack<OpenProjects>>(emptyStack);
  // Undo means the last thing done: projects until the user works in a document.
  const [leading, setLeading] = useState(false);
  /** What the last change did, for the status line. A new object each time. */
  const [announcement, setAnnouncement] = useState<{ text: string } | null>(null);
  const acting = useRef(false);

  useEffect(() => {
    let live = true;
    void inTurn(async () => {
      let folder: WorkspaceDirectory['folder'];
      let trashes = false;
      try {
        const directory = await openWorkspace();
        folder = directory.folder;
        trashes = Boolean(directory.trash);
        const workspace = await Workspace.open(directory);
        try { await migrateRecentProjects(workspace); }
        catch (cause) { if (live) setError(`An earlier cockpit design could not be moved into a project and was kept. ${reason(cause)}`); }
        if (live) setLoaded({ status: 'ready', workspace, state: workspace.state, folder, trashes });
      } catch (cause) {
        if (!live) return;
        setLoaded({ status: 'unavailable', workspace: null, state: empty, folder });
        setError(reason(cause));
      }
    });
    return () => { live = false; };
  }, [openWorkspace]);

  const { workspace, state } = loaded;

  /** One change at a time. Answers false when it was refused. */
  const act = async (change: (workspace: Workspace) => Promise<unknown>): Promise<boolean> => {
    if (!workspace || acting.current) return false;
    acting.current = true;
    setBusy(true);
    setError('');
    try {
      await change(workspace);
      setLoaded(current => ({ ...current, state: workspace.state }));
      return true;
    } catch (cause) {
      setError(reason(cause));
      return false;
    } finally {
      acting.current = false;
      setBusy(false);
    }
  };
  /** A change that undo takes back. */
  const recorded = (label: string, message: string, change: (workspace: Workspace) => Promise<unknown>) => {
    const before = openProjects(state);
    return act(change).then(done => {
      if (done) {
        setHistory(stack => record(stack, label, before));
        setLeading(true);
        setAnnouncement({ text: message });
      }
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
  const travel = async (step: typeof undoStep<OpenProjects>, verb: string): Promise<void> => {
    const move = step(history, openProjects(state));
    if (!move || !await act(current => current.restore(move.state))) return;
    setHistory(move.stack);
    setAnnouncement({ text: `${verb} ${move.label}.` });
  };

  return {
    status: loaded.status,
    state,
    folder: loaded.folder,
    busy,
    error,
    announcement,
    dismissError: () => setError(''),
    active: state.projects.find(project => project.id === state.activeProjectId) ?? null,
    directory: (id: string) => workspace!.project(id),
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
      }),
    recover: (project: ProjectEntry) => lasting(() => `Restored ${project.name}.`, current => current.recover(project.id)),
    create: (name: string) => recorded(`New project ${name.trim()}`, `Created project ${name.trim()}.`, current => current.create(name)),
    close: (project: ProjectEntry) => recorded(`Close ${project.name}`, `Closed ${project.name}. It is under Recent projects.`, current => current.close(project.id)),
    async activate(id: string) {
      const done = await act(current => current.activate(id));
      if (done) {
        setLeading(false);
        setAnnouncement({ text: `Switched to ${state.projects.find(project => project.id === id)!.name}.` });
      }
      return done;
    },
    undoLabel: leading ? history.past.at(-1)?.label : undefined,
    redoLabel: leading ? history.future.at(-1)?.label : undefined,
    undo: () => travel(undoStep, 'Undid'),
    redo: () => travel(redoStep, 'Redid'),
    /** The user changed something else, which is now what undo means. */
    yieldHistory: () => setLeading(false),
  };
}
export type Projects = ReturnType<typeof useWorkspace>;
