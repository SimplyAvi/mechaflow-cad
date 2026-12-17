/* The workspace index: which projects there are, which are open and which is active.
 * Every project keeps its own files in its own folder; see docs/workspace.md. */
import { projectFolder } from '../precision/managedPaths';
import { encode, MAX_FILE_BYTES, PROJECT_MANIFEST, type LayoutDirectory, type ProjectDirectory } from '../precision/projectDirectory';
import { DOCUMENT_INDEX, manifestFields, manifestId, newManifest, REFERENCE_INDEX } from '../precision/projectManifest';
import { isUnitSystem, type UnitSystem } from '../units/units';
import { readCharter, type Charter } from './charter';
import type { WorkspaceDirectory } from './workspaceDirectory';

export const WORKSPACE_INDEX = 'workspace.mfworkspace.json';
export const DEFAULT_PROJECT_NAME = 'My project';
export const MAX_NAME_LENGTH = 80;
const MAX_PROJECTS = 1000;

export interface ProjectEntry {
  id: string;
  name: string;
  folder: string;
  /** Open projects are offered first; closed ones are the recent list. */
  open: boolean;
  lastOpenedAt: number;
  /** A rename that may not have finished: the folder the files were moving to. */
  movingTo?: string;
}
/** A deleted project that can be restored. Its folder stays reserved for it. */
export interface DeletedProject extends ProjectEntry {
  deletedAt: number;
  /** Its folder was moved to the system Trash, and has to be put back before restoring. */
  trashed: boolean;
}
export interface WorkspaceState { activeProjectId: string | null; projects: ProjectEntry[]; deleted: DeletedProject[] }
/** Which projects are open: what undo and redo put back. */
export interface OpenProjects { activeProjectId: string | null; openIds: string[] }

export const openProjects = (state: WorkspaceState): OpenProjects =>
  ({ activeProjectId: state.activeProjectId, openIds: state.projects.filter(project => project.open).map(project => project.id) });
export const recentProjects = (state: WorkspaceState): ProjectEntry[] =>
  state.projects.filter(project => !project.open).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
export const deletedProjects = (state: WorkspaceState): DeletedProject[] => [...state.deleted].sort((a, b) => b.deletedAt - a.deletedAt);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Why a new project, or the project `renaming`, cannot take this name, or null. */
export function projectNameProblem(name: string, state: WorkspaceState, renaming?: string): string | null {
  const next = name.trim();
  if (!next) return 'Give the project a name.';
  if (next.length > MAX_NAME_LENGTH) return `Use at most ${MAX_NAME_LENGTH} characters.`;
  if (state.projects.some(project => project.id !== renaming && sameName(project.name, next))) return `A project named ${next} already exists.`;
  return null;
}
/** A name no project has yet, starting from `base`. */
export function freeName(base: string, state: WorkspaceState): string {
  const start = base.trim().slice(0, MAX_NAME_LENGTH - 5) || DEFAULT_PROJECT_NAME;
  let name = start, index = 2;
  while (state.projects.some(project => sameName(project.name, name))) name = `${start} ${index++}`;
  return name;
}

export function slug(name: string): string {
  const plain = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '');
  if (!plain) return 'project';
  // Names some filesystems reserve.
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(plain) ? `${plain}-project` : plain;
}
/** The folders to try for a project of this name, in order. */
function* folderNames(name: string): Generator<string, never> {
  const base = `projects/${slug(name)}`;
  yield base;
  for (let index = 2; ; index++) yield `${base}-${index}`;
}
/** Whether a listed or deleted project other than `id` owns this folder. */
const reserved = (folder: string, state: WorkspaceState, id?: string) =>
  [...state.projects, ...state.deleted].some(project => project.id !== id && (project.folder === folder || project.movingTo === folder));

function parseIndex(bytes: Uint8Array): WorkspaceState {
  if (bytes.length > MAX_FILE_BYTES) throw Error('The workspace index is too large.');
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as WorkspaceState & { format?: unknown; schema_version?: unknown };
  if (value?.format !== 'mechaflow-cad.workspace' || value.schema_version !== '1.0') throw Error('Unsupported workspace index.');
  // Indexes written before projects could be deleted have no list of them.
  const deleted = value.deleted ?? [];
  if (!Array.isArray(value.projects) || value.projects.length > MAX_PROJECTS || !Array.isArray(deleted) || deleted.length > MAX_PROJECTS) throw Error('Invalid workspace index.');
  const ids = new Set<string>(), folders = new Set<string>();
  for (const project of [...value.projects, ...deleted]) {
    if (!project || typeof project.id !== 'string' || !project.id || typeof project.name !== 'string' || !project.name.trim()
      || typeof project.open !== 'boolean' || typeof project.lastOpenedAt !== 'number' || ids.has(project.id) || folders.has(project.folder)) {
      throw Error('Invalid or duplicate project in the workspace index.');
    }
    projectFolder(project.folder);
    if (project.movingTo !== undefined) projectFolder(project.movingTo);
    ids.add(project.id);
    folders.add(project.folder);
  }
  if (deleted.some(project => typeof project.deletedAt !== 'number' || typeof project.trashed !== 'boolean')) throw Error('Invalid deleted project in the workspace index.');
  if (value.activeProjectId !== null && !value.projects.some(project => project.id === value.activeProjectId && project.open)) {
    throw Error('The active project is not one of the open projects.');
  }
  return { activeProjectId: value.activeProjectId, projects: value.projects, deleted };
}
const encodeIndex = (state: WorkspaceState) => encode({ format: 'mechaflow-cad.workspace', schema_version: '1.0', ...state });

/** The name a manifest carries, if it can be read. A damaged one still lets the
 * project be listed, so that opening it can say what is wrong. */
function manifestFacts(bytes: Uint8Array | null): { id: string; name: string } | null {
  try {
    const id = manifestId(bytes);
    if (id === null) return null;
    const { name } = JSON.parse(new TextDecoder().decode(bytes!)) as { name?: unknown };
    return { id, name: typeof name === 'string' && name.trim() ? name.trim().slice(0, MAX_NAME_LENGTH) : DEFAULT_PROJECT_NAME };
  } catch {
    return null;
  }
}

/** Write a manifest unless the folder already has one, and say who the project is. */
async function ensureManifest(directory: ProjectDirectory, name: string, charter?: Charter, unitSystem?: UnitSystem): Promise<{ id: string; name: string }> {
  const found = manifestFacts(await directory.read(PROJECT_MANIFEST));
  if (found) return found;
  const manifest = { ...newManifest(name), ...charter && { charter }, ...unitSystem && { unitSystem } };
  try { await directory.write(PROJECT_MANIFEST, encode(manifest), null); }
  catch (cause) {
    // Another writer created it first; its identity wins.
    const other = manifestFacts(await directory.read(PROJECT_MANIFEST));
    if (other) return other;
    throw cause;
  }
  return manifest;
}

/** Keep the name in a project's own file in step with the index, which is what the app reads. */
async function renameManifest(directory: ProjectDirectory, name: string): Promise<void> {
  try {
    const bytes = await directory.read(PROJECT_MANIFEST);
    if (manifestId(bytes) === null) return;
    const manifest = JSON.parse(new TextDecoder().decode(bytes!)) as Record<string, unknown>;
    await directory.write(PROJECT_MANIFEST, encode({ ...manifest, name }), bytes);
  } catch {
    // A damaged manifest is left as it is; opening the project says what is wrong.
  }
}

/** Held shared by every read and write of a project's files, and alone while a project
 * is renamed, deleted or restored, so nothing lands in a folder that is moving. */
const folderLock = <T>(mode: LockMode, task: () => Promise<T>): Promise<T> =>
  navigator.locks.request('mechaflow-workspace-folders', { mode }, task) as Promise<T>;

/** The index of a workspace that has none yet. A folder that held a single project
 * keeps it where it is; otherwise the workspace starts with one empty project. */
async function firstIndex(directory: WorkspaceDirectory): Promise<WorkspaceState> {
  const root = directory.project('');
  const manifest = await root.read(PROJECT_MANIFEST);
  // Imported references are saved without a manifest, so they count on their own.
  const existing = manifest !== null || await root.read(DOCUMENT_INDEX) !== null || await root.read(REFERENCE_INDEX) !== null;
  const folder = existing ? '' : `projects/${slug(DEFAULT_PROJECT_NAME)}`;
  const facts = existing
    ? manifestFacts(manifest) ?? { id: crypto.randomUUID(), name: DEFAULT_PROJECT_NAME }
    : await ensureManifest(directory.project(folder), DEFAULT_PROJECT_NAME);
  return { activeProjectId: facts.id, projects: [{ id: facts.id, name: facts.name, folder, open: true, lastOpenedAt: Date.now() }], deleted: [] };
}

/** The entry with no move in progress, its files in `folder`. */
function inPlace(project: ProjectEntry, folder = project.folder): ProjectEntry {
  const settled = { ...project, folder };
  delete settled.movingTo;
  return settled;
}

/** Which project is active once `id` leaves the open ones: its neighbor, if it was. */
function activeWithout(state: WorkspaceState, id: string): string | null {
  if (state.activeProjectId !== id) return state.activeProjectId;
  const open = state.projects.filter(project => project.open), index = open.findIndex(project => project.id === id);
  const rest = open.filter(project => project.id !== id);
  return rest[Math.min(index, rest.length - 1)]?.id ?? null;
}

export class Workspace {
  private constructor(private readonly directory: WorkspaceDirectory, private current: WorkspaceState) {}

  static async open(directory: WorkspaceDirectory): Promise<Workspace> {
    const root = directory.project('');
    const bytes = await root.read(WORKSPACE_INDEX);
    if (bytes) {
      const workspace = new Workspace(directory, parseIndex(bytes));
      await workspace.settleMoves();
      return workspace;
    }
    const state = await firstIndex(directory);
    try { await root.write(WORKSPACE_INDEX, encodeIndex(state), null); }
    catch (cause) {
      // Another window indexed it first.
      const written = await root.read(WORKSPACE_INDEX);
      if (!written) throw cause;
      return new Workspace(directory, parseIndex(written));
    }
    return new Workspace(directory, state);
  }

  get state(): WorkspaceState { return this.current; }

  /** The files of one project, and nothing outside its folder. The folder is looked up on
   * each use, so a holder follows a rename and can write nothing once it is deleted. */
  project(id: string): ProjectDirectory {
    this.entry(this.current, id);
    const inFolder = <T>(use: (directory: ProjectDirectory) => Promise<T>) => folderLock('shared', async () => {
      const found = (await this.read()).projects.find(project => project.id === id);
      if (!found) throw Error('That project was deleted. Nothing was written to it.');
      return use(this.directory.project(found.folder));
    });
    const layout = <T>(use: (layout: LayoutDirectory) => Promise<T>) => inFolder(directory => {
      if (!directory.layout) throw Error('This storage has no folder to lay out.');
      return use(directory.layout);
    });
    return {
      read: path => inFolder(directory => directory.read(path)),
      write: (path, bytes, expected) => inFolder(directory => directory.write(path, bytes, expected)),
      layout: {
        read: path => layout(files => files.read(path)),
        write: (path, bytes, expected) => layout(files => files.write(path, bytes, expected)),
        remove: (path, expected) => layout(files => files.remove(path, expected)),
      },
    };
  }

  /** The workspace's own folder, where what every project shares is kept. It never moves. */
  shared(): ProjectDirectory {
    return this.directory.project('');
  }

  private entry(state: WorkspaceState, id: string): ProjectEntry {
    const found = state.projects.find(project => project.id === id);
    if (!found) throw Error('That project is not in this workspace.');
    return found;
  }

  /** The index as it is on disk now, with other windows' changes. */
  private async read(): Promise<WorkspaceState> {
    const bytes = await this.directory.project('').read(WORKSPACE_INDEX);
    return bytes ? parseIndex(bytes) : this.current;
  }

  /** Apply a change to the index as it is on disk now, so another window's edits stay. */
  private async update(change: (state: WorkspaceState) => WorkspaceState): Promise<WorkspaceState> {
    const root = this.directory.project('');
    for (let attempt = 1; ; attempt++) {
      const bytes = await root.read(WORKSPACE_INDEX);
      const next = change(bytes ? parseIndex(bytes) : this.current);
      const encoded = encodeIndex(next);
      parseIndex(encoded);
      try {
        await root.write(WORKSPACE_INDEX, encoded, bytes);
        return this.current = next;
      } catch (cause) {
        if (attempt === 3) throw cause;
      }
    }
  }

  private edit(id: string, change: (project: ProjectEntry) => ProjectEntry): Promise<WorkspaceState> {
    return this.update(state => {
      this.entry(state, id);
      return { ...state, projects: state.projects.map(project => project.id === id ? change(project) : project) };
    });
  }

  /** A rename interrupted between moving the files and recording it: follow the files. */
  private async settleMoves(): Promise<void> {
    if (!this.current.projects.some(project => project.movingTo !== undefined)) return;
    await folderLock('exclusive', async () => {
      // Another window's rename may have finished while this one waited for it.
      this.current = await this.read();
      for (const { id } of this.current.projects.filter(project => project.movingTo !== undefined)) {
        const holds = async (folder: string) => manifestFacts(await this.directory.project(folder).read(PROJECT_MANIFEST))?.id === id;
        const { folder, movingTo } = this.entry(await this.read(), id);
        if (movingTo === undefined) continue;
        const next = !await holds(folder) && await holds(movingTo) ? movingTo : folder;
        await this.edit(id, project => inPlace(project, next));
      }
    });
  }

  /** The project's charter, or null when nothing says what it is for. */
  async charter(id: string): Promise<Charter | null> {
    return readCharter(manifestFields(await this.project(id).read(PROJECT_MANIFEST))?.charter);
  }

  /** The unit system the project's numbers are shown and typed in; undefined until one is chosen. */
  async unitSystem(id: string): Promise<UnitSystem | undefined> {
    const { unitSystem } = manifestFields(await this.project(id).read(PROJECT_MANIFEST)) ?? {};
    return isUnitSystem(unitSystem) ? unitSystem : undefined;
  }

  /** Choose the unit system. Only what is shown and typed changes; nothing stored does, and the rest of the manifest is left as found. */
  async updateUnitSystem(id: string, unitSystem: UnitSystem): Promise<UnitSystem | undefined> {
    const entry = this.entry(this.current, id), directory = this.project(id);
    for (let attempt = 1; ; attempt++) {
      const bytes = await directory.read(PROJECT_MANIFEST);
      const found = manifestFields(bytes);
      if (found && found.id !== entry.id) throw Error('This folder now holds a different project. Reload to see it.');
      if (!found && await directory.read(DOCUMENT_INDEX)) throw Error('This project’s identity file is missing. Nothing was written.');
      const manifest = found ?? newManifest(entry.name, entry.id) as Record<string, unknown>;
      const before = isUnitSystem(manifest.unitSystem) ? manifest.unitSystem : undefined;
      try {
        await directory.write(PROJECT_MANIFEST, encode({ ...manifest, unitSystem }), bytes);
        return before;
      } catch (cause) {
        if (attempt === 3) throw cause;
      }
    }
  }

  /** Change the charter as it is on disk now; null removes it. The rest of the
   * manifest is left as found. Answers what it was and what it became. */
  async updateCharter(id: string, change: (charter: Charter | null) => Charter | null): Promise<{ before: Charter | null; after: Charter | null }> {
    const entry = this.entry(this.current, id), directory = this.project(id);
    for (let attempt = 1; ; attempt++) {
      const bytes = await directory.read(PROJECT_MANIFEST);
      const found = manifestFields(bytes);
      if (found && found.id !== entry.id) throw Error('This folder now holds a different project. Reload to see it.');
      // Saved documents name the project that owns them, so a lost manifest is not replaced.
      if (!found && await directory.read(DOCUMENT_INDEX)) throw Error('This project’s identity file is missing. Nothing was written.');
      const { charter: stored, ...manifest } = found ?? newManifest(entry.name, entry.id) as Record<string, unknown>;
      const before = readCharter(stored), after = change(before);
      try {
        await directory.write(PROJECT_MANIFEST, encode({ ...manifest, ...after && { charter: after } }), bytes);
        return { before, after };
      } catch (cause) {
        if (attempt === 3) throw cause;
      }
    }
  }

  /** A new project in its own folder. It becomes the active one unless `open` is false. */
  create(name: string, { open = true, charter, unitSystem }: { open?: boolean; charter?: Charter; unitSystem?: UnitSystem } = {}): Promise<ProjectEntry> {
    // Alone, so no rename in another window is moving into the folder chosen here.
    return folderLock('exclusive', async () => {
      const current = await this.read();
      const problem = projectNameProblem(name, current);
      if (problem) throw Error(problem);
      const wanted = name.trim();
      let folder = '';
      for (const next of folderNames(wanted)) {
        // A folder that already holds a project is left to that project.
        if (!reserved(next, current) && await this.directory.project(next).read(PROJECT_MANIFEST) === null) { folder = next; break; }
      }
      const { id } = await ensureManifest(this.directory.project(folder), wanted, charter, unitSystem);
      const entry: ProjectEntry = { id, name: wanted, folder, open, lastOpenedAt: Date.now() };
      await this.update(state => {
        const taken = projectNameProblem(wanted, state);
        if (taken) throw Error(taken);
        return { ...state, activeProjectId: open ? id : state.activeProjectId, projects: [...state.projects, entry] };
      });
      return entry;
    });
  }

  /** Open the project if it is closed, and make it the active one. */
  activate(id: string): Promise<WorkspaceState> {
    return this.update(state => {
      this.entry(state, id);
      return { ...state, activeProjectId: id, projects: state.projects.map(project => project.id === id ? { ...project, open: true, lastOpenedAt: Date.now() } : project) };
    });
  }

  /** Put a project on the recent list. Its files are not touched. */
  close(id: string): Promise<WorkspaceState> {
    return this.update(state => {
      this.entry(state, id);
      return { ...state, activeProjectId: activeWithout(state, id), projects: state.projects.map(project => project.id === id ? { ...project, open: false } : project) };
    });
  }

  /** Give a project another name, and its folder under `projects/` a matching one.
   * The project from before there were several lives in the workspace's root, which stays. */
  rename(id: string, name: string): Promise<ProjectEntry> {
    return folderLock('exclusive', async () => {
      const state = await this.read();
      const entry = this.entry(state, id);
      const problem = projectNameProblem(name, state, id);
      if (problem) throw Error(problem);
      const wanted = name.trim();
      let folder = entry.folder;
      const record = (next: string) => this.edit(id, project => ({ ...inPlace(project, next), name: wanted }));
      if (!folder) await record(folder);
      else for (const next of folderNames(wanted)) {
        if (next === folder) { await record(next); break; }
        if (reserved(next, state, id) || await this.directory.project(next).read(PROJECT_MANIFEST) !== null) continue;
        await this.edit(id, project => ({ ...project, movingTo: next }));
        let moved: boolean;
        try { moved = await this.directory.relocate(folder, next, async () => { await record(next); }); }
        catch (cause) {
          await this.edit(id, project => inPlace(project));
          throw cause;
        }
        if (moved) { folder = next; break; }
      }
      await renameManifest(this.directory.project(folder), wanted);
      return this.entry(this.current, id);
    });
  }

  /** Take a project off the lists, keeping it recoverable: its folder goes to the system
   * Trash where there is one, and otherwise stays where it is. */
  remove(id: string): Promise<DeletedProject> {
    return folderLock('exclusive', async () => {
      const before = this.entry(await this.read(), id);
      const trashed = Boolean(before.folder && this.directory.trash);
      const gone: DeletedProject = { ...before, open: false, deletedAt: Date.now(), trashed };
      // Recorded first, so an interrupted delete leaves a project that can be restored.
      await this.update(state => {
        this.entry(state, id);
        return { activeProjectId: activeWithout(state, id), projects: state.projects.filter(project => project.id !== id), deleted: [...state.deleted, gone] };
      });
      if (!trashed) return gone;
      try { await this.directory.trash!(before.folder); }
      catch (cause) {
        await this.update(state => ({
          activeProjectId: before.open ? id : state.activeProjectId,
          projects: [...state.projects, before],
          deleted: state.deleted.filter(project => project.id !== id),
        }));
        throw Error(`${before.name} was not deleted. ${cause instanceof Error ? cause.message : String(cause)}`);
      }
      return gone;
    });
  }

  /** Bring back a deleted project and make it the active one. */
  recover(id: string): Promise<ProjectEntry> {
    return folderLock('exclusive', async () => {
      const found = (await this.read()).deleted.find(project => project.id === id);
      if (!found) throw Error('That project is not among the deleted ones.');
      if (found.trashed) {
        const manifest = await this.directory.project(found.folder).read(PROJECT_MANIFEST);
        const holder = manifestFacts(manifest)?.id;
        if (manifest === null || (holder !== undefined && holder !== id)) {
          throw Error(`${found.name} is not back yet. Move its folder from the Trash to ${found.folder} in the workspace folder, then restore it.`);
        }
      }
      await this.update(state => {
        const gone = state.deleted.find(project => project.id === id);
        if (!gone) throw Error('That project is not among the deleted ones.');
        const back: ProjectEntry & Partial<DeletedProject> = { ...gone, open: true, lastOpenedAt: Date.now() };
        delete back.deletedAt;
        delete back.trashed;
        if (projectNameProblem(back.name, state)) back.name = freeName(back.name, state);
        return { activeProjectId: id, projects: [...state.projects, back], deleted: state.deleted.filter(other => other.id !== id) };
      });
      return this.entry(this.current, id);
    });
  }

  /** Open and close projects until the same ones are open as before. */
  restore({ activeProjectId, openIds }: OpenProjects): Promise<WorkspaceState> {
    return this.update(state => {
      const projects = state.projects.map(project => ({ ...project, open: openIds.includes(project.id) }));
      const active = projects.find(project => project.id === activeProjectId && project.open) ?? projects.find(project => project.open);
      return { ...state, activeProjectId: active?.id ?? null, projects };
    });
  }
}
