/*
 * The user's own entries and attached files, in the granted project storage:
 *   references/index.json                       the entries
 *   references/files/<sha256>/<filename>        attached copies, never bundled with the app or a document
 * The shipped advisory rules are not stored here.
 */
import { encode, MAX_FILE_BYTES, sha256, type ProjectDirectory } from '../precision/projectDirectory';
import { REFERENCE_INDEX } from '../precision/projectManifest';
import { readAttachedFile, readEntry, seedEntries, type AttachedFile, type ReferenceEntry } from './entry';

export { REFERENCE_INDEX };
const filePath = (file: AttachedFile) => `references/files/${file.sha256}/${file.storedName}`;
const seeded = new Set(seedEntries.map(entry => entry.id));

/** A name the storage accepts, keeping the extension. The original is kept for download. */
export function storedName(name: string): string {
  const safe = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z0-9 ._-]/g, '-').replace(/^[^a-zA-Z0-9]+|[. ]+$/g, '');
  const dot = safe.lastIndexOf('.'), extension = dot > 0 ? safe.slice(dot).slice(0, 16) : '';
  const stem = (dot > 0 ? safe.slice(0, dot) : safe).slice(0, 100) || 'file';
  // The `file-` prefix also keeps names Windows reserves, such as `con.pdf`, out.
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem.split('.')[0]) ? `file-${stem}${extension}` : `${stem}${extension}`;
}

function parseIndex(bytes: Uint8Array): ReferenceEntry[] {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as { format?: unknown; schema_version?: unknown; references?: unknown };
  if (value?.format !== 'mechaflow-cad.references' || value.schema_version !== '1.0' || !Array.isArray(value.references)) {
    throw Error('Unsupported reference index.');
  }
  return value.references.map((item: Record<string, unknown>) => ({ ...readEntry(item), file: readAttachedFile(item.file) }));
}

export class ReferenceLibrary {
  constructor(private readonly directory: ProjectDirectory) {}

  async list(): Promise<ReferenceEntry[]> {
    const bytes = await this.directory.read(REFERENCE_INDEX);
    return bytes ? parseIndex(bytes) : [];
  }

  /** Read, change and write only if nothing else wrote in between. A damaged index is never replaced. */
  private async update(change: (entries: ReferenceEntry[]) => ReferenceEntry[]): Promise<ReferenceEntry[]> {
    const before = await this.directory.read(REFERENCE_INDEX);
    const entries = change(before ? parseIndex(before) : []);
    const bytes = encode({ format: 'mechaflow-cad.references', schema_version: '1.0', references: entries });
    if (bytes.length > MAX_FILE_BYTES) throw Error('The reference index is full (10 MB).');
    await this.directory.write(REFERENCE_INDEX, bytes, before);
    return entries;
  }

  /** New identities are added; known ones are replaced and keep their attached file. */
  async import(incoming: ReferenceEntry[]): Promise<{ entries: ReferenceEntry[]; added: number; updated: number }> {
    const shipped = incoming.find(entry => seeded.has(entry.id));
    if (shipped) throw Error(`Nothing was imported. ${shipped.identifier} is a built-in advisory rule and cannot be replaced.`);
    let added = 0, updated = 0;
    const entries = await this.update(current => {
      const next = new Map(current.map(entry => [entry.id, entry]));
      added = 0; updated = 0;
      for (const entry of incoming) {
        const known = next.get(entry.id);
        if (known) updated++; else added++;
        next.set(entry.id, { ...entry, file: known?.file ?? null });
      }
      return [...next.values()];
    });
    return { entries, added, updated };
  }

  async attach(id: string, name: string, bytes: Uint8Array): Promise<ReferenceEntry[]> {
    if (!bytes.length) throw Error('That file is empty.');
    if (bytes.length > MAX_FILE_BYTES) throw Error('Attached files are limited to 10 MB.');
    const file: AttachedFile = { name, storedName: storedName(name), sha256: await sha256(bytes), size: bytes.length };
    const stored = await this.directory.read(filePath(file));
    if (!stored) await this.directory.write(filePath(file), bytes, null);
    else if (await sha256(stored) !== file.sha256) throw Error('A damaged copy of this file is already stored. It was left untouched.');
    return this.update(current => {
      if (!current.some(entry => entry.id === id)) throw Error('That reference is no longer in the index.');
      return current.map(entry => entry.id === id ? { ...entry, file } : entry);
    });
  }

  /** The attached bytes, refused if they are no longer what was attached. */
  async readFile(file: AttachedFile): Promise<Uint8Array> {
    const bytes = await this.directory.read(filePath(file));
    if (!bytes) throw Error(`${file.name} is not in this computer's storage.`);
    if (await sha256(bytes) !== file.sha256) throw Error(`${file.name} changed since it was attached. It was not opened.`);
    return bytes;
  }

  remove(id: string): Promise<ReferenceEntry[]> {
    return this.update(current => current.filter(entry => entry.id !== id));
  }
}
