/* A project's pinned copies of the library parts it uses, listed in its manifest's
 * `assets` with their hash and licence:
 *   dependencies/<sha256>/<name>.json
 * A project folder therefore holds everything it was designed with. */
import { encode, MAX_FILE_BYTES, PROJECT_MANIFEST, sha256, type ProjectDirectory } from '../precision/projectDirectory';
import { DOCUMENT_INDEX, manifestFields, newManifest } from '../precision/projectManifest';
import {
  contentHash, readRecord, recordBytes, refKey, type LibraryLicense, type LibraryRecord, type LibraryRef, type Tier,
} from './records';

export interface PinAsset extends LibraryRef {
  kind: 'library-pin';
  role: 'dependencies';
  id: string;
  sha256: string;
  /** Hash of the part itself, to tell whether a shared library's same version differs. */
  contentSha256: string;
  path: string;
  name: string;
  tier: Tier;
  bytes: number;
  importedAt: string;
  license: LibraryLicense;
}
export interface Pin {
  asset: PinAsset;
  /** Null when the stored copy cannot be used. */
  record: LibraryRecord | null;
  problem: 'missing' | 'tampered' | null;
}

const isPin = (value: unknown): value is PinAsset => {
  const asset = value as Partial<PinAsset> | null;
  return !!asset && asset.kind === 'library-pin' && typeof asset.libraryId === 'string' && typeof asset.itemId === 'string'
    && typeof asset.version === 'string' && typeof asset.sha256 === 'string' && /^[a-f0-9]{64}$/.test(asset.sha256)
    && typeof asset.path === 'string' && /^dependencies\/[a-f0-9]{64}\/[a-z0-9-]+\.json$/.test(asset.path) && typeof asset.name === 'string';
};
const assetsOf = (manifest: Record<string, unknown> | null): unknown[] => Array.isArray(manifest?.assets) ? manifest.assets : [];

async function verified(directory: ProjectDirectory, asset: PinAsset): Promise<Pin> {
  const bytes = await directory.read(asset.path);
  if (!bytes) return { asset, record: null, problem: 'missing' };
  try {
    if (await sha256(bytes) !== asset.sha256) throw Error('changed');
    const record = readRecord(bytes);
    if (refKey(record) !== refKey(asset)) throw Error('wrong part');
    return { asset, record, problem: null };
  } catch {
    return { asset, record: null, problem: 'tampered' };
  }
}

export async function readPins(directory: ProjectDirectory): Promise<Pin[]> {
  const assets = assetsOf(manifestFields(await directory.read(PROJECT_MANIFEST))).filter(isPin);
  return Promise.all(assets.map(asset => verified(directory, asset)));
}

async function storeCopy(directory: ProjectDirectory, record: LibraryRecord, filename: string): Promise<{ path: string; sha256: string; bytes: number }> {
  const bytes = recordBytes(record), hash = await sha256(bytes);
  if (bytes.length > MAX_FILE_BYTES) throw Error(`${record.name} is larger than 10 MB.`);
  const path = `dependencies/${hash}/${filename}.json`;
  const existing = await directory.read(path);
  if (!existing) await directory.write(path, bytes, null);
  else if (await sha256(existing) !== hash) throw Error(`A damaged copy of ${record.name} is stored. It was left untouched.`);
  return { path, sha256: hash, bytes: bytes.length };
}

/** Change the pinned entries as the manifest is now; other entries and fields stay. */
async function updateManifest(directory: ProjectDirectory, change: (pins: PinAsset[]) => PinAsset[] | null): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const before = await directory.read(PROJECT_MANIFEST);
    let manifest = manifestFields(before);
    if (!manifest) {
      // Saved documents name the project that owns them, so a lost manifest is not replaced.
      if (await directory.read(DOCUMENT_INDEX)) throw Error('This project’s identity file is missing. Nothing was written.');
      manifest = newManifest('My project');
    }
    const assets = assetsOf(manifest);
    const pins = change(assets.filter(isPin));
    if (!pins) return;
    const bytes = encode({ ...manifest, assets: [...assets.filter(asset => !isPin(asset)), ...pins] });
    if (bytes.length > MAX_FILE_BYTES) throw Error('The project manifest is full.');
    try {
      await directory.write(PROJECT_MANIFEST, bytes, before);
      return;
    } catch (cause) {
      if (attempt === 3) throw cause;
    }
  }
}

/** Copy the records into the project. A version already pinned keeps the copy it has. */
export async function addPins(directory: ProjectDirectory, records: LibraryRecord[], now = new Date()): Promise<number> {
  if (!records.length) return 0;
  const known = new Set(assetsOf(manifestFields(await directory.read(PROJECT_MANIFEST))).filter(isPin).map(refKey));
  const added: PinAsset[] = [];
  for (const record of records.filter(item => !known.has(refKey(item)))) {
    const stored = await storeCopy(directory, record, 'part');
    added.push({
      kind: 'library-pin', role: 'dependencies', id: stored.sha256, sha256: stored.sha256, contentSha256: await contentHash(record),
      path: stored.path, name: record.name, libraryId: record.libraryId, itemId: record.itemId, version: record.version,
      tier: record.tier, bytes: stored.bytes, importedAt: now.toISOString(), license: record.license,
    });
  }
  if (added.length) {
    await updateManifest(directory, pins => {
      const missing = added.filter(asset => !pins.some(other => refKey(other) === refKey(asset)));
      return missing.length ? [...pins, ...missing] : null;
    });
  }
  return added.length;
}

/** Put back a missing or altered copy from the exact original. Anything else is refused,
 * and the altered file is left where it is. */
export async function restorePin(directory: ProjectDirectory, asset: PinAsset, record: LibraryRecord): Promise<void> {
  if (await sha256(recordBytes(record)) !== asset.sha256) throw Error(`That is not the exact ${asset.name} version ${asset.version} this project pinned.`);
  const existing = await directory.read(asset.path);
  const filename = existing && await sha256(existing) !== asset.sha256 ? `restored-${crypto.randomUUID()}` : 'part';
  const stored = await storeCopy(directory, record, filename);
  if (stored.path !== asset.path) {
    await updateManifest(directory, pins => pins.map(other => refKey(other) === refKey(asset) ? { ...other, path: stored.path } : other));
  }
}
