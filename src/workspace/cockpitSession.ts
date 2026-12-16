/* The classic cockpit's working design, kept in the folder of the project it belongs to. */
import { encode, MAX_FILE_BYTES, type ProjectDirectory } from '../precision/projectDirectory';
import type { ReferenceDesign } from '../types';
import { freeName, type Workspace } from './workspace';

export const COCKPIT_SESSION = 'cockpit/session.json';
/** Where the cockpit kept its one snapshot before there were projects. */
export const RECENT_PROJECTS_STORAGE_KEY = 'mechaflow.recent-projects.v1';
/** A save the page could not finish before it was left, per project. */
const unsavedKey = (projectId: string) => `mechaflow.cockpit-unsaved.v1:${projectId}`;

export interface ReferenceImageRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  sizeLabel: string;
  lastModified: number;
  source: 'upload' | 'drop';
}
export interface CockpitSnapshot {
  design: ReferenceDesign;
  intentText: string;
  referenceImages: ReferenceImageRecord[];
  savedAt: number;
}

/** A stored design, or null when it is not one this cockpit can show. */
export function snapshotFrom(value: unknown): CockpitSnapshot | null {
  const snapshot = value as Partial<CockpitSnapshot> | null | undefined;
  const design = snapshot?.design as Partial<ReferenceDesign> | undefined;
  if (!design || typeof design !== 'object' || typeof design.id !== 'string'
    || typeof design.name !== 'string' || !Array.isArray(design.assemblies)
    || !design.backend || typeof design.backend !== 'object') return null;
  return {
    design: design as ReferenceDesign,
    intentText: typeof snapshot!.intentText === 'string' ? snapshot!.intentText : '',
    referenceImages: Array.isArray(snapshot!.referenceImages) ? snapshot!.referenceImages : [],
    savedAt: typeof snapshot!.savedAt === 'number' ? snapshot!.savedAt : 0,
  };
}
const parse = (text: string | null): CockpitSnapshot | null => {
  try { return text ? snapshotFrom(JSON.parse(text)) : null; } catch { return null; }
};
const encodeSnapshot = (snapshot: CockpitSnapshot) =>
  encode({ format: 'mechaflow-cad.cockpit-session', schema_version: '1.0', ...snapshot });

export async function writeSnapshot(directory: ProjectDirectory, snapshot: CockpitSnapshot): Promise<void> {
  const bytes = encodeSnapshot(snapshot);
  if (bytes.length > MAX_FILE_BYTES) throw Error('This design is larger than 10 MB.');
  await directory.write(COCKPIT_SESSION, bytes, await directory.read(COCKPIT_SESSION));
}
export async function readSnapshot(directory: ProjectDirectory): Promise<CockpitSnapshot | null> {
  const bytes = await directory.read(COCKPIT_SESSION);
  return bytes ? parse(new TextDecoder().decode(bytes)) : null;
}

interface Writer {
  directory: ProjectDirectory;
  /** The newest design not yet in the project folder. */
  queued: CockpitSnapshot | null;
  writing: boolean;
  /** Settles when the save now running has finished. */
  done: Promise<void>;
  onError: (message: string) => void;
}
/* One writer per project for the life of the page, so a save that is still running
 * when the user switches away and back is neither lost nor read around. */
const writers = new Map<string, Writer>();

function keepForNextVisit(projectId: string, snapshot: CockpitSnapshot): boolean {
  try {
    window.localStorage.setItem(unsavedKey(projectId), JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

async function flush(projectId: string, writer: Writer): Promise<void> {
  if (writer.writing) return;
  writer.writing = true;
  while (writer.queued) {
    const next = writer.queued;
    try {
      await writeSnapshot(writer.directory, next);
      try { window.localStorage.removeItem(unsavedKey(projectId)); } catch { /* nothing kept */ }
    } catch (cause) {
      const kept = keepForNextVisit(projectId, next);
      writer.onError(`The design could not be saved in its project. ${cause instanceof Error ? cause.message : String(cause)}${kept ? '' : ' Export it to keep your work.'}`);
    }
    if (writer.queued === next) writer.queued = null;
  }
  writer.writing = false;
}

let listening = false;
function keepUnfinishedSaves() {
  if (listening) return;
  listening = true;
  window.addEventListener('pagehide', () => {
    for (const [projectId, writer] of writers) if (writer.queued) keepForNextVisit(projectId, writer.queued);
  });
}

/** Wait for a project's designs still being saved, before its folder leaves. */
export const settleCockpitSaves = (projectId: string): Promise<void> => writers.get(projectId)?.done ?? Promise.resolve();

export interface CockpitSession {
  load(): Promise<CockpitSnapshot | null>;
  save(snapshot: CockpitSnapshot): void;
}

export function cockpitSession(projectId: string, directory: ProjectDirectory, onError: (message: string) => void = () => {}): CockpitSession {
  keepUnfinishedSaves();
  const writer = writers.get(projectId) ?? { directory, queued: null, writing: false, done: Promise.resolve(), onError };
  writer.directory = directory;
  writer.onError = onError;
  writers.set(projectId, writer);
  const save = (snapshot: CockpitSnapshot) => {
    // Detached from the caller's state before the first await.
    writer.queued = structuredClone(snapshot);
    if (!writer.writing) writer.done = flush(projectId, writer);
  };
  return {
    save,
    async load() {
      if (writer.queued) return structuredClone(writer.queued);
      const stored = await readSnapshot(directory);
      let unsaved: CockpitSnapshot | null = null;
      try { unsaved = parse(window.localStorage.getItem(unsavedKey(projectId))); } catch { /* no local storage */ }
      if (!unsaved || (stored && stored.savedAt > unsaved.savedAt)) return stored;
      save(unsaved);
      return unsaved;
    },
  };
}

/** Move the snapshots the cockpit kept in local storage into projects, so none is lost.
 * The newest goes into the active project; older ones become recent projects. Each is
 * removed from local storage only after its file is written. */
export async function migrateRecentProjects(workspace: Workspace): Promise<void> {
  let stored: unknown;
  try {
    const raw = window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY);
    if (!raw) return;
    stored = JSON.parse(raw);
  } catch {
    return; // Unreadable: left where it is.
  }
  if (!Array.isArray(stored)) return;
  const remaining = [...stored];
  let target = workspace.state.activeProjectId;
  for (const item of stored) {
    const snapshot = snapshotFrom(item);
    if (snapshot) {
      if (!target || await workspace.project(target).read(COCKPIT_SESSION)) {
        target = (await workspace.create(freeName(snapshot.design.name, workspace.state), { open: false })).id;
      }
      await writeSnapshot(workspace.project(target), snapshot);
      target = null;
    }
    remaining.shift();
    if (remaining.length) window.localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(remaining));
    else window.localStorage.removeItem(RECENT_PROJECTS_STORAGE_KEY);
  }
}
