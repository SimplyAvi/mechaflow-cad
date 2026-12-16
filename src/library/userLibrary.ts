/* The user's own library of reusable custom parts, shared by every project of a workspace:
 *   library/index.json                  which parts and versions it holds
 *   library/<sha256>/<name>.json        one immutable record per version
 * Removing a part only takes it off the list; projects hold their own pinned copies. */
import { canonicalJson, type PartDocument } from '../precision/documents';
import { encode, MAX_FILE_BYTES, sha256, type ProjectDirectory } from '../precision/projectDirectory';
import { screenLibraryData } from './screen';
import { compareVersions, readRecord, recordBytes, userRecord, type LibraryLicense, type UserRecord } from './records';

export const USER_LIBRARY_INDEX = 'library/index.json';
const MAX_ENTRIES = 1000;
interface Entry { itemId: string; version: string; name: string; sha256: string; addedAt: string; removed?: boolean }

export const OWN_LICENSE: LibraryLicense = { identifier: 'user-authored', redistribution: 'cleared', attribution: 'Made by the user' };

const path = (entry: Entry) => `library/${entry.sha256}/part.json`;
function parseIndex(bytes: Uint8Array): Entry[] {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as { format?: unknown; schema_version?: unknown; entries?: unknown };
  if (value?.format !== 'mechaflow-cad.user-library' || value.schema_version !== '1.0' || !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES
    || value.entries.some((entry: Entry) => !entry || typeof entry.itemId !== 'string' || typeof entry.version !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256))) {
    throw Error('Unsupported user library index.');
  }
  return value.entries as Entry[];
}
/** What a version holds, apart from the identity the library gave it. */
const content = (record: UserRecord) => canonicalJson({ ...record.part, id: '', definitionId: '', versionId: '', source: null });

export interface UserLibraryList {
  /** Every version of every part still listed. */
  records: UserRecord[];
  /** Entries whose stored copy is missing or altered. They stay as they are. */
  unreadable: string[];
}

export class UserLibrary {
  constructor(private readonly directory: ProjectDirectory) {}

  private async index(): Promise<{ bytes: Uint8Array | null; entries: Entry[] }> {
    const bytes = await this.directory.read(USER_LIBRARY_INDEX);
    return { bytes, entries: bytes ? parseIndex(bytes) : [] };
  }

  private async read(entry: Entry): Promise<UserRecord> {
    const bytes = await this.directory.read(path(entry));
    if (!bytes) throw Error(`${entry.name} version ${entry.version} is missing from your library.`);
    if (await sha256(bytes) !== entry.sha256) throw Error(`${entry.name} version ${entry.version} changed on disk. It was not used.`);
    const record = readRecord(bytes);
    if (record.tier !== 'user' || record.itemId !== entry.itemId || record.version !== entry.version) throw Error(`${entry.name} is not what the library lists.`);
    return record;
  }

  async list(): Promise<UserLibraryList> {
    const records: UserRecord[] = [], unreadable: string[] = [];
    for (const entry of (await this.index()).entries.filter(item => !item.removed)) {
      try { records.push(await this.read(entry)); }
      catch (cause) { unreadable.push(cause instanceof Error ? cause.message : String(cause)); }
    }
    return { records, unreadable };
  }

  private async write(entries: Entry[], before: Uint8Array | null): Promise<void> {
    const bytes = encode({ format: 'mechaflow-cad.user-library', schema_version: '1.0', entries });
    if (bytes.length > MAX_FILE_BYTES || entries.length > MAX_ENTRIES) throw Error('Your library is full.');
    await this.directory.write(USER_LIBRARY_INDEX, bytes, before);
  }

  /** Keep a custom part for reuse. Saving the same part again adds a version only if it changed. */
  async publish(part: PartDocument, now = new Date()): Promise<{ record: UserRecord; added: boolean }> {
    if (part.source.kind !== 'custom') throw Error('This part already comes from a library.');
    if (!part.body) throw Error('Give the part a solid before saving it to your library.');
    screenLibraryData(part);
    const { bytes, entries } = await this.index();
    const known = entries.filter(entry => entry.itemId === part.definitionId).sort((a, b) => compareVersions(b.version, a.version));
    const latest = known[0];
    if (latest && !latest.removed) {
      const stored = await this.read(latest);
      if (content(stored) === content(userRecord(part, part.definitionId, latest.version, OWN_LICENSE))) return { record: stored, added: false };
    }
    // Versions are never reused, not even a removed one.
    const record = userRecord(part, part.definitionId, String(Number(latest?.version ?? 0) + 1), OWN_LICENSE);
    const stored = recordBytes(record);
    if (stored.length > MAX_FILE_BYTES) throw Error('This part is larger than 10 MB.');
    readRecord(stored);
    const entry: Entry = { itemId: record.itemId, version: record.version, name: record.name, sha256: await sha256(stored), addedAt: now.toISOString() };
    if (!await this.directory.read(path(entry))) await this.directory.write(path(entry), stored, null);
    // Saving a removed part again brings its earlier versions back with it.
    await this.write([...entries.map(other => other.itemId === entry.itemId ? { ...other, removed: false } : other), entry], bytes);
    return { record, added: true };
  }

  /** Take a part, all its versions, off the list. Stored copies are not erased. */
  async remove(itemId: string): Promise<void> {
    const { bytes, entries } = await this.index();
    await this.write(entries.map(entry => entry.itemId === itemId ? { ...entry, removed: true } : entry), bytes);
  }
}
