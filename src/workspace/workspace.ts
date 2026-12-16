/* The workspace index: which projects there are, which are open and which is active.
 * Every project keeps its own files in its own folder; see docs/workspace.md. */
import { projectFolder } from '../precision/managedPaths';
import { encode, MAX_FILE_BYTES, PROJECT_MANIFEST, type ProjectDirectory } from '../precision/projectDirectory';
import { DOCUMENT_INDEX, manifestId, newManifest, REFERENCE_INDEX } from '../precision/projectManifest';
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
}
export interface WorkspaceState { activeProjectId: string | null; projects: ProjectEntry[] }
/** Which projects are open: what undo and redo put back. */
export interface OpenProjects { activeProjectId: string | null; openIds: string[] }

export const openProjects = (state: WorkspaceState): OpenProjects =>
  ({ activeProjectId: state.activeProjectId, openIds: state.projects.filter(project => project.open).map(project => project.id) });
export const recentProjects = (state: WorkspaceState): ProjectEntry[] =>
  state.projects.filter(project => !project.open).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Why a new project cannot take this name, or null. */
export function projectNameProblem(name: string, state: WorkspaceState): string | null {
  const next = name.trim();
  if (!next) return 'Give the project a name.';
  if (next.length > MAX_NAME_LENGTH) return `Use at most ${MAX_NAME_LENGTH} characters.`;
  if (state.projects.some(project => sameName(project.name, next))) return `A project named ${next} already exists.`;
  return null;
}
/** A name no project has yet, starting from `base`. */
export function freeName(base: string, state: WorkspaceState): string {
  const start = base.trim().slice(0, MAX_NAME_LENGTH - 5) || DEFAULT_PROJECT_NAME;
  let name = start, index = 2;
  while (state.projects.some(project => sameName(project.name, name))) name = `${start} ${index++}`;
  return name;
}

function slug(name: string): string {
  const plain = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '');
  if (!plain) return 'project';
  // Names some filesystems reserve.
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(plain) ? `${plain}-project` : plain;
}

function parseIndex(bytes: Uint8Array): WorkspaceState {
  if (bytes.length > MAX_FILE_BYTES) throw Error('The workspace index is too large.');
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as WorkspaceState & { format?: unknown; schema_version?: unknown };
  if (value?.format !== 'mechaflow-cad.workspace' || value.schema_version !== '1.0') throw Error('Unsupported workspace index.');
  if (!Array.isArray(value.projects) || value.projects.length > MAX_PROJECTS) throw Error('Invalid workspace index.');
  const ids = new Set<string>(), folders = new Set<string>();
  for (const project of value.projects) {
    if (!project || typeof project.id !== 'string' || !project.id || typeof project.name !== 'string' || !project.name.trim()
      || typeof project.open !== 'boolean' || typeof project.lastOpenedAt !== 'number' || ids.has(project.id) || folders.has(project.folder)) {
      throw Error('Invalid or duplicate project in the workspace index.');
    }
    projectFolder(project.folder);
    ids.add(project.id);
    folders.add(project.folder);
  }
  if (value.activeProjectId !== null && !value.projects.some(project => project.id === value.activeProjectId && project.open)) {
    throw Error('The active project is not one of the open projects.');
  }
  return { activeProjectId: value.activeProjectId, projects: value.projects };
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
async function ensureManifest(directory: ProjectDirectory, name: string): Promise<{ id: string; name: string }> {
  const found = manifestFacts(await directory.read(PROJECT_MANIFEST));
  if (found) return found;
  const manifest = newManifest(name);
  try { await directory.write(PROJECT_MANIFEST, encode(manifest), null); }
  catch (cause) {
    // Another writer created it first; its identity wins.
    const other = manifestFacts(await directory.read(PROJECT_MANIFEST));
    if (other) return other;
    throw cause;
  }
  return manifest;
}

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
  return { activeProjectId: facts.id, projects: [{ id: facts.id, name: facts.name, folder, open: true, lastOpenedAt: Date.now() }] };
}

export class Workspace {
  private constructor(private readonly directory: WorkspaceDirectory, private current: WorkspaceState) {}

  static async open(directory: WorkspaceDirectory): Promise<Workspace> {
    const root = directory.project('');
    const bytes = await root.read(WORKSPACE_INDEX);
    if (bytes) return new Workspace(directory, parseIndex(bytes));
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

  /** The files of one project, and nothing outside its folder. */
  project(id: string): ProjectDirectory {
    return this.directory.project(this.entry(this.current, id).folder);
  }

  private entry(state: WorkspaceState, id: string): ProjectEntry {
    const found = state.projects.find(project => project.id === id);
    if (!found) throw Error('That project is not in this workspace.');
    return found;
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

  /** A new project in its own folder. It becomes the active one unless `open` is false. */
  async create(name: string, { open = true }: { open?: boolean } = {}): Promise<ProjectEntry> {
    const problem = projectNameProblem(name, this.current);
    if (problem) throw Error(problem);
    const wanted = name.trim();
    let folder = '';
    for (let index = 1; !folder; index++) {
      const next = `projects/${slug(wanted)}${index > 1 ? `-${index}` : ''}`;
      // A folder that already holds a project is left to that project.
      if (!this.current.projects.some(project => project.folder === next) && await this.directory.project(next).read(PROJECT_MANIFEST) === null) folder = next;
    }
    const { id } = await ensureManifest(this.directory.project(folder), wanted);
    const entry: ProjectEntry = { id, name: wanted, folder, open, lastOpenedAt: Date.now() };
    await this.update(state => {
      const taken = projectNameProblem(wanted, state);
      if (taken) throw Error(taken);
      return { activeProjectId: open ? id : state.activeProjectId, projects: [...state.projects, entry] };
    });
    return entry;
  }

  /** Open the project if it is closed, and make it the active one. */
  activate(id: string): Promise<WorkspaceState> {
    return this.update(state => {
      this.entry(state, id);
      return { activeProjectId: id, projects: state.projects.map(project => project.id === id ? { ...project, open: true, lastOpenedAt: Date.now() } : project) };
    });
  }

  /** Put a project on the recent list. Its files are not touched. */
  close(id: string): Promise<WorkspaceState> {
    return this.update(state => {
      this.entry(state, id);
      const open = state.projects.filter(project => project.open), index = open.findIndex(project => project.id === id);
      const rest = open.filter(project => project.id !== id);
      const next = state.activeProjectId !== id ? state.activeProjectId : rest[Math.min(index, rest.length - 1)]?.id ?? null;
      return { activeProjectId: next, projects: state.projects.map(project => project.id === id ? { ...project, open: false } : project) };
    });
  }

  /** Open and close projects until the same ones are open as before. */
  restore({ activeProjectId, openIds }: OpenProjects): Promise<WorkspaceState> {
    return this.update(state => {
      const projects = state.projects.map(project => ({ ...project, open: openIds.includes(project.id) }));
      const active = projects.find(project => project.id === activeProjectId && project.open) ?? projects.find(project => project.open);
      return { activeProjectId: active?.id ?? null, projects };
    });
  }
}
