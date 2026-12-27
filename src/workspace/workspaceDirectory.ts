import { BrowserProjectDirectory, readTaken } from '../precision/browserProjectDirectory';
import { DesktopProjectDirectory, type DesktopProjectBridge, type MovedWorkspace } from '../precision/desktopProjectDirectory';
import { projectFolder } from '../precision/managedPaths';
import { PROJECT_MANIFEST, type LayoutDirectory, type ProjectDirectory } from '../precision/projectDirectory';

/** A granted workspace: one directory per project. The folder '' is the workspace's
 * own root, which holds the index and any project from before there were several. */
export interface WorkspaceDirectory {
  project(folder: string): ProjectDirectory;
  /** Move a project's files from one folder under `projects/` to another, calling
   * `commit` once they are there. False, with nothing done, when `to` is taken. A
   * failure, including of `commit`, leaves them where they were. */
  relocate(from: string, to: string, commit: () => Promise<void>): Promise<boolean>;
  /** Present where there is a system Trash: move a project's folder under `projects/` into it. */
  trash?(folder: string): Promise<void>;
  /** Present where the user can point the app at another folder. */
  folder?: {
    name: string;
    /** Why this is not the folder the user asked for. */
    notice?: string;
    /** Told when the work moves to another folder. Answers how to stop. */
    watch?(listener: (moved: MovedWorkspace) => void): () => void;
    choose(): Promise<boolean>;
  };
}

/** A project directory whose handle is looked up on first use and, when a write
 * needs it, created. Reading a folder that does not exist creates nothing. */
class BrowserFolder implements ProjectDirectory {
  constructor(private readonly root: FileSystemDirectoryHandle, private readonly folder: string) {}
  private async open(create: boolean): Promise<BrowserProjectDirectory | null> {
    let directory = this.root;
    try {
      for (const name of this.folder.split('/').filter(Boolean)) directory = await directory.getDirectoryHandle(name, { create });
    } catch (error) {
      if (!create && error instanceof DOMException && error.name === 'NotFoundError') return null;
      throw error;
    }
    return new BrowserProjectDirectory(directory, this.folder);
  }
  async read(path: string) { return (await this.open(false))?.read(path) ?? null; }
  async write(path: string, bytes: Uint8Array, expected: Uint8Array | null) { await (await this.open(true))!.write(path, bytes, expected); }
  readonly layout: LayoutDirectory = {
    read: async path => (await this.open(false))?.layout.read(path) ?? null,
    write: async (path, bytes, expected) => { await (await this.open(true))!.layout.write(path, bytes, expected); },
    remove: async (path, expected) => { await (await this.open(false))?.layout.remove(path, expected); },
  };
}

const isMissing = (error: unknown) => error instanceof DOMException && error.name === 'NotFoundError';

async function copyFile(source: FileSystemFileHandle, to: FileSystemDirectoryHandle, name: string): Promise<void> {
  const bytes = await readTaken(source, file => file.arrayBuffer());
  const writer = await (await to.getFileHandle(name, { create: true })).createWritable();
  try { await writer.write(bytes); await writer.close(); }
  catch (error) { await writer.abort().catch(() => {}); throw error; }
}
async function copyTree(from: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle): Promise<void> {
  // The manifest first: a copy left half done is then seen as a folder that is taken.
  const entries: [string, FileSystemHandle][] = [];
  for await (const entry of from.entries()) entries.push(entry);
  entries.sort(([a], [b]) => Number(b === PROJECT_MANIFEST) - Number(a === PROJECT_MANIFEST));
  for (const [name, handle] of entries) {
    if (handle.kind === 'directory') await copyTree(handle as FileSystemDirectoryHandle, await to.getDirectoryHandle(name, { create: true }));
    else await copyFile(handle as FileSystemFileHandle, to, name);
  }
}

export const browserWorkspace = (root: FileSystemDirectoryHandle): WorkspaceDirectory => ({
  project(folder) {
    projectFolder(folder);
    return new BrowserFolder(root, folder);
  },
  // The browser's storage cannot rename a directory: copy it, record it, then remove the old one.
  async relocate(from, to, commit) {
    projectFolder(from);
    projectFolder(to);
    const projects = await root.getDirectoryHandle('projects', { create: true });
    const [old, next] = [from, to].map(folder => folder.slice('projects/'.length));
    try { await projects.getDirectoryHandle(next); return false; }
    catch (error) { if (!isMissing(error)) throw error; }
    let source: FileSystemDirectoryHandle | null = null;
    try { source = await projects.getDirectoryHandle(old); }
    catch (error) { if (!isMissing(error)) throw error; }
    try {
      if (source) await copyTree(source, await projects.getDirectoryHandle(next, { create: true }));
      await commit();
    } catch (error) {
      await projects.removeEntry(next, { recursive: true }).catch(() => {});
      throw error;
    }
    // Recorded: a copy that cannot be removed is only left over.
    if (source) await projects.removeEntry(old, { recursive: true }).catch(() => {});
    return true;
  },
});

/** The browser's private storage for this origin (OPFS): survives reload, needs no
 * picker or server, and is removed if the user clears site data. Its directory keeps
 * the name it had when it held a single project, so that project is still there. */
export async function openBrowserWorkspace(): Promise<WorkspaceDirectory> {
  if (!navigator.storage?.getDirectory || !navigator.locks) throw Error('This browser has no private project storage. Use Download to keep your work.');
  const origin = await navigator.storage.getDirectory();
  return browserWorkspace(await origin.getDirectoryHandle('mechaflow-project', { create: true }));
}

export async function openDesktopWorkspace(bridge: DesktopProjectBridge | undefined = window.mechaflowProject): Promise<WorkspaceDirectory> {
  if (!bridge) throw Error('Desktop project bridge is unavailable.');
  // Heard from the start: opening can itself be the first save that has to move.
  let moved: MovedWorkspace | undefined;
  const listeners = new Set<(moved: MovedWorkspace) => void>();
  bridge.onWorkspaceMoved?.(next => {
    moved = next;
    listeners.forEach(listener => listener(next));
  });
  const watch = (listener: (moved: MovedWorkspace) => void) => {
    if (moved) listener(moved);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const info = await bridge.currentProject();
  if (info.available) return {
    project: folder => new DesktopProjectDirectory(bridge, info.context, folder),
    async relocate(from, to, commit) {
      if (!await bridge.moveProject(info.context, from, to)) return false;
      try { await commit(); }
      catch (error) {
        await bridge.moveProject(info.context, to, from);
        throw error;
      }
      return true;
    },
    trash: folder => bridge.trashProject(info.context, folder),
    folder: { name: info.name, notice: info.notice, watch, choose: () => bridge.chooseWorkspace(info.context) },
  };
  const { context, name } = info;
  if (!context || !name) throw Error(info.reason);
  // The folder cannot be read, but the user can still choose another.
  const unreadable = () => Promise.reject(Error(info.reason));
  return { project: () => ({ read: unreadable, write: unreadable }), relocate: unreadable, folder: { name, choose: () => bridge.chooseWorkspace(context) } };
}

export const openDefaultWorkspace = (): Promise<WorkspaceDirectory> => window.mechaflowProject ? openDesktopWorkspace() : openBrowserWorkspace();
