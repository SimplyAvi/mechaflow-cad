/* Keep a project's folder complete and in step with its saved documents: a pinned copy of
 * every library part they use, and the visible layout. This is also how a project saved
 * before library tiers gets both, without any of its documents changing.
 *
 * The visible files are written by the app and never read back. One the user has changed
 * is left alone and reported; only files the app wrote, still unchanged, are replaced or
 * removed. What it wrote is recorded in `layout/index.json`. */
import { encode, sha256, type ProjectDirectory } from '../precision/projectDirectory';
import { SavedDocuments } from '../precision/savedDocuments';
import { layoutFiles, projectLayout } from './layout';
import { addPins, readPins, restorePin } from './pins';
import { libraryRefs, recordBytes, refKey, type LibraryRecord, type LibraryRef } from './records';
import { libraryView, type LibraryView } from './view';

export const LAYOUT_INDEX = 'layout/index.json';

export interface SyncResult {
  /** Visible files the app did not overwrite or remove, because they were changed. */
  kept: string[];
  /** Library versions in use that no copy on this computer can supply. */
  missing: LibraryRef[];
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, index) => value === b[index]);
function written(bytes: Uint8Array | null): Record<string, string> {
  if (!bytes) return {};
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes)) as { format?: unknown; files?: Record<string, string> };
    return value.format === 'mechaflow-cad.layout' && value.files ? value.files : {};
  } catch {
    // Without the record nothing is taken to be ours, so nothing is overwritten.
    return {};
  }
}

async function mirror(directory: ProjectDirectory, files: { path: string; bytes: Uint8Array }[]): Promise<string[]> {
  const layout = directory.layout;
  if (!layout) return [];
  const indexBytes = await directory.read(LAYOUT_INDEX);
  const ours = written(indexBytes);
  if (!files.length && !indexBytes) return [];
  const next: Record<string, string> = {}, kept: string[] = [];
  // Old files go first, so a renamed assembly leaves its folder name free.
  for (const [path, hash] of Object.entries(ours)) {
    if (files.some(file => file.path === path)) continue;
    try {
      const current = await layout.read(path);
      if (current && await sha256(current) === hash) await layout.remove(path, current);
      else if (current) kept.push(path);
    } catch {
      kept.push(path);
    }
  }
  for (const { path, bytes } of files) {
    const current = await layout.read(path), hash = await sha256(bytes);
    if (current && same(current, bytes)) { next[path] = hash; continue; }
    if (current && await sha256(current) !== ours[path]) {
      kept.push(path);
      // Still remembered, so that putting the file back lets it follow again.
      if (ours[path]) next[path] = ours[path];
      continue;
    }
    await layout.write(path, bytes, current);
    next[path] = hash;
  }
  const record = encode({ format: 'mechaflow-cad.layout', schema_version: '1.0', files: next });
  if (!indexBytes || !same(indexBytes, record)) await directory.write(LAYOUT_INDEX, record, indexBytes);
  return kept;
}

async function sync(directory: ProjectDirectory, shared: LibraryView): Promise<SyncResult> {
  const { documents, unreadable } = await new SavedDocuments(directory).list();
  const files = documents.map(document => document.file);
  const refs = new Map(files.flatMap(file => libraryRefs(file.document)).map(ref => [refKey(ref), ref]));

  const missing: LibraryRef[] = [];
  const pins = await readPins(directory);
  const pinned = new Map(pins.map(pin => [refKey(pin.asset), pin]));
  const wanted: LibraryRecord[] = [];
  for (const [key, ref] of refs) {
    const pin = pinned.get(key), record = shared.record(ref);
    if (!pin) {
      if (record) wanted.push(record);
      else missing.push(ref);
    } else if (pin.problem) {
      // Only the exact original repairs a copy.
      if (record && await sha256(recordBytes(record)) === pin.asset.sha256) await restorePin(directory, pin.asset, record);
      else missing.push(ref);
    }
  }
  await addPins(directory, wanted);
  // A document that cannot be read must not have its files taken out of the folder.
  const kept = unreadable.length ? [] : await mirror(directory, layoutFiles(projectLayout(files)));
  return { kept, missing };
}

const queues = new Map<string, Promise<unknown>>();
/** Bring a project's folder up to date. One sync of a project at a time, here and in
 * other tabs: it compare-writes, so two at once would refuse each other's files. */
export function syncProject(projectId: string, directory: ProjectDirectory, shared: LibraryView = libraryView()): Promise<SyncResult> {
  const run = (): Promise<SyncResult> => navigator.locks
    ? navigator.locks.request(`mechaflow-project-files:${projectId}`, { mode: 'exclusive' }, () => sync(directory, shared))
    : sync(directory, shared);
  const next = (queues.get(projectId) ?? Promise.resolve()).then(run, run);
  queues.set(projectId, next.catch(() => {}));
  return next;
}
