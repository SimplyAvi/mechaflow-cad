import type { LayoutDirectory, ProjectDirectory } from './projectDirectory';

/** `name` is the workspace folder's own name. `notice` says why it is not the folder
 * the user asked for. A folder that could not be opened still grants a context, so the
 * user can choose another one. */
export type DesktopProjectInfo = { available: true; context: string; name: string; notice?: string } | { available: false; reason: string; context?: string; name?: string };
/** The work moved to another folder while the page was open. */
export interface MovedWorkspace { name: string; notice: string }
export interface DesktopSelection { filename: string; bytes: Uint8Array }
export interface DesktopProjectBridge {
  currentProject(): Promise<DesktopProjectInfo>;
  /** `project` is a folder inside the open workspace, never a native path. */
  read(context: string, project: string, path: string): Promise<Uint8Array | null>;
  write(context: string, project: string, path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void>;
  readLayout(context: string, project: string, path: string): Promise<Uint8Array | null>;
  writeLayout(context: string, project: string, path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void>;
  removeLayout(context: string, project: string, path: string, expected: Uint8Array): Promise<void>;
  /** Let the user pick another workspace folder. False when they cancel. */
  chooseWorkspace(context: string): Promise<boolean>;
  /** Told when a save could only be made in another folder. Answers how to stop. */
  onWorkspaceMoved?(listener: (moved: MovedWorkspace) => void): () => void;
  /** Rename a folder under `projects/`. False, with nothing done, when `to` exists. */
  moveProject(context: string, from: string, to: string): Promise<boolean>;
  /** Move a folder under `projects/` to the system Trash. */
  trashProject(context: string, project: string): Promise<void>;
  importFromDevice(context: string): Promise<DesktopSelection | null>;
  exportToDevice(context: string, filename: string, bytes: Uint8Array): Promise<boolean>;
}
declare global { interface Window { mechaflowProject?: DesktopProjectBridge } }
export class DesktopProjectDirectory implements ProjectDirectory {
  constructor(readonly bridge: DesktopProjectBridge, readonly context: string, readonly folder = '') {}
  read(path: string) { return this.bridge.read(this.context, this.folder, path); }
  write(path: string, bytes: Uint8Array, expected: Uint8Array | null) { return this.bridge.write(this.context, this.folder, path, bytes, expected); }
  readonly layout: LayoutDirectory = {
    read: path => this.bridge.readLayout(this.context, this.folder, path),
    write: (path, bytes, expected) => this.bridge.writeLayout(this.context, this.folder, path, bytes, expected),
    remove: (path, expected) => this.bridge.removeLayout(this.context, this.folder, path, expected),
  };
}
