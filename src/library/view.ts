/* What one project sees of the libraries: its own pinned copies first, then the shared
 * standard and user libraries. A pinned version always reads from the project's copy, so
 * an app update or an edit to the user library changes nothing until the user upgrades. */
import { USER_LIBRARY_ID, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { itemById, LIBRARY_ID, sources, type LibraryItem, type Source } from './catalog';
import { referenceItemId } from './standards';
import { withRoleKeys } from './roles';
import { compareVersions, itemKey, refKey, standardRecord, type LibraryRecord, type LibraryRef, type UserRecord } from './records';

export interface LibraryView {
  /** The content of exactly this version, if it is anywhere on this computer. */
  record(ref: LibraryRef): LibraryRecord | undefined;
  /** The newest version the shared libraries offer. */
  latest(ref: Pick<LibraryRef, 'libraryId' | 'itemId'>): LibraryRecord | undefined;
  /** Where a figure came from. A pinned copy carries its own, so an old one still resolves. */
  source(id: string): Source | undefined;
}

export function libraryView({ pins = [], user = [] }: { pins?: LibraryRecord[]; user?: UserRecord[] } = {}): LibraryView {
  const pinned = new Map(pins.map(record => [refKey(record), record]));
  const own = new Map(user.map(record => [refKey(record), record]));
  const newest = new Map<string, UserRecord>();
  for (const record of user) {
    const found = newest.get(itemKey(record));
    if (!found || compareVersions(record.version, found.version) > 0) newest.set(itemKey(record), record);
  }
  const shared = (ref: LibraryRef): LibraryRecord | undefined => {
    if (ref.libraryId === USER_LIBRARY_ID) return own.get(refKey(ref));
    if (ref.libraryId !== LIBRARY_ID) return undefined;
    const record = standardRecord(ref.itemId);
    return record?.version === ref.version ? record : undefined;
  };
  const carried = new Map(pins.flatMap(record => record.tier === 'standard' ? record.sources.map(source => [source.id, source] as const) : []));
  return {
    source: id => sources.find(source => source.id === id) ?? carried.get(id),
    record: ref => pinned.get(refKey(ref)) ?? shared(ref),
    latest: ref => ref.libraryId === LIBRARY_ID ? standardRecord(ref.itemId) : newest.get(itemKey(ref)),
  };
}

/** The standard library as shipped, for code with no project at hand. */
export const sharedView: LibraryView = libraryView();

/** The standard library item a part was taken from, at the version the part pins, with the role keys of the current entry where that version has none (`roles.ts`). */
export function itemFor(part: PartDocument, view: LibraryView = sharedView): LibraryItem | undefined {
  // A standard screw or pin modeled as its own part is that screw or pin, wherever the part is kept.
  const modeled = part.features.find(feature => feature.kind === 'fastener');
  if (modeled) return itemById(referenceItemId(modeled.standard));
  if (part.source.kind !== 'library' || part.source.libraryId !== LIBRARY_ID) return undefined;
  const record = view.record(part.source);
  return record?.tier === 'standard' ? withRoleKeys(record.item) : undefined;
}

/** A newer version than the one this part pins, if the shared libraries have one. */
export function updateFor(part: PartDocument, view: LibraryView): LibraryRecord | undefined {
  if (part.source.kind !== 'library') return undefined;
  const latest = view.latest(part.source);
  return latest && compareVersions(latest.version, part.source.version) > 0 ? latest : undefined;
}

export interface Update {
  from: LibraryRef;
  to: LibraryRecord;
  /** The name the assembly knows the old version by. */
  name: string;
}
/** The newer versions available for what an assembly pins. */
export function updatesFor(assembly: AssemblyDocument, view: LibraryView): Update[] {
  const found = new Map<string, Update>();
  for (const part of assembly.parts) {
    const to = updateFor(part, view);
    if (to && part.source.kind === 'library') {
      const { libraryId, itemId, version } = part.source;
      found.set(refKey(part.source), { from: { libraryId, itemId, version }, to, name: part.name });
    }
  }
  return [...found.values()];
}
