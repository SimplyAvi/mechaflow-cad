import { BrowserProjectDirectory } from '../precision/browserProjectDirectory';
import { DesktopProjectDirectory, type DesktopProjectBridge } from '../precision/desktopProjectDirectory';
import { projectFolder } from '../precision/managedPaths';
import type { ProjectDirectory } from '../precision/projectDirectory';

/** A granted workspace: one directory per project. The folder '' is the workspace's
 * own root, which holds the index and any project from before there were several. */
export interface WorkspaceDirectory {
  project(folder: string): ProjectDirectory;
  /** Present where the user can point the app at another folder. */
  folder?: { name: string; choose(): Promise<boolean> };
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
}

export const browserWorkspace = (root: FileSystemDirectoryHandle): WorkspaceDirectory => ({
  project(folder) {
    projectFolder(folder);
    return new BrowserFolder(root, folder);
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
  const info = await bridge.currentProject();
  if (info.available) return {
    project: folder => new DesktopProjectDirectory(bridge, info.context, folder),
    folder: { name: info.name, choose: () => bridge.chooseWorkspace(info.context) },
  };
  const { context, name } = info;
  if (!context || !name) throw Error(info.reason);
  // The folder cannot be read, but the user can still choose another.
  const unreadable = () => Promise.reject(Error(info.reason));
  return { project: () => ({ read: unreadable, write: unreadable }), folder: { name, choose: () => bridge.chooseWorkspace(context) } };
}

export const openDefaultWorkspace = (): Promise<WorkspaceDirectory> => window.mechaflowProject ? openDesktopWorkspace() : openBrowserWorkspace();
