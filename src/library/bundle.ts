/* A project as one file that opens anywhere: its saved documents, the pinned copies of the
 * library parts they use, its references and attached files, its purpose, its sourcing
 * choices and its classic cockpit design. Nothing in it points back at the computer that wrote it.
 *
 * A bundle is untrusted input. Everything is checked before a project is made from it, and
 * no path in it decides where anything is written. */
import { openDocument } from '../precision/documentFile';
import { canonicalJson, type DocumentFile } from '../precision/documents';
import { encode, sha256, type ProjectDirectory } from '../precision/projectDirectory';
import { SavedDocuments } from '../precision/savedDocuments';
import { readAttachedFile, readEntry, type ReferenceEntry } from '../references/entry';
import { ReferenceLibrary } from '../references/library';
import { readLeadLimit, readPartSourcing, type SourcingPlan } from '../shops/schema';
import { sourcingStore } from '../shops/store';
import { isUnitSystem, type UnitSystem } from '../units/units';
import { readCharter, type Charter } from '../workspace/charter';
import { readSnapshot, snapshotFrom, writeSnapshot, type CockpitSnapshot } from '../workspace/cockpitSession';
import { freeName, type ProjectEntry, type Workspace } from '../workspace/workspace';
import { projectLayout } from './layout';
import { withoutMeasurements } from '../measure/share';
import { keepWorn } from '../measure/worn';
import { addPins, readPins } from './pins';
import { syncProject } from './projectFiles';
import { libraryRefs, readRecord, recordBytes, refKey, type LibraryRecord, type LibraryRef } from './records';
import { screenLibraryData } from './screen';
import type { LibraryView } from './view';

export const MAX_BUNDLE_BYTES = 200 * 1024 * 1024;

export interface Bundle {
  name: string;
  charter: Charter | null;
  unitSystem?: UnitSystem;
  activeDocumentId: string | null;
  documents: DocumentFile[];
  library: LibraryRecord[];
  references: ReferenceEntry[];
  attachments: Map<string, Uint8Array>;
  cockpit: CockpitSnapshot | null;
  /** What the project needs of the user's shops. The shops themselves stay behind. */
  sourcing: SourcingPlan;
}

const hashOf = (value: unknown) => sha256(new TextEncoder().encode(canonicalJson(value)));
function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
const fromBase64 = (value: string): Uint8Array => Uint8Array.from(atob(value), character => character.charCodeAt(0));

export interface Exported {
  bytes: Uint8Array;
  /** Library versions no copy could be found for; the bundle is without them. */
  missing: LibraryRef[];
  documents: number;
  parts: number;
}

export async function exportBundle({ projectId, name, charter, unitSystem, directory, shared, includeMeasurements = false, now = new Date() }: {
  projectId: string; name: string; charter: Charter | null; unitSystem?: UnitSystem; directory: ProjectDirectory; shared: LibraryView;
  /** Body measurements are health information, left out unless the user chose to include them. */
  includeMeasurements?: boolean; now?: Date;
}): Promise<Exported> {
  await syncProject(projectId, directory, shared);
  const saved = await new SavedDocuments(directory).list();
  if (saved.unreadable.length) throw Error(`A saved document could not be read, so the bundle would be incomplete. ${saved.unreadable[0].message}`);
  const documents = saved.documents.map(item => item.file.document);
  const files = saved.documents.map(({ file }) => {
    const copy = includeMeasurements ? file : withoutMeasurements(file);
    return { ...copy, document: keepWorn(copy.document, documents) };
  });
  const paths = new Map(projectLayout(files).assemblies.flatMap(assembly => [[assembly.documentId, assembly.path] as const, ...assembly.parts.map(part => [part.documentId, part.path] as const)]));

  const wanted = new Map(files.flatMap(file => libraryRefs(file.document)).map(ref => [refKey(ref), ref]));
  const pins = new Map((await readPins(directory)).map(pin => [refKey(pin.asset), pin]));
  const library: { sha256: string; record: LibraryRecord }[] = [], missing: LibraryRef[] = [];
  for (const [key, ref] of wanted) {
    const record = pins.get(key)?.record;
    if (record) library.push({ sha256: pins.get(key)!.asset.sha256, record });
    else missing.push(ref);
  }

  const sourcing = await sourcingStore(directory).load();
  const store = new ReferenceLibrary(directory);
  const entries = await store.list();
  const attachments: { sha256: string; base64: string }[] = [];
  for (const file of new Map(entries.flatMap(entry => entry.file ? [[entry.file.sha256, entry.file] as const] : [])).values()) {
    attachments.push({ sha256: file.sha256, base64: toBase64(await store.readFile(file)) });
  }

  const bytes = encode({
    format: 'mechaflow-cad.bundle', schema_version: '1.0', exportedAt: now.toISOString(),
    project: { name, ...charter && { charter }, ...unitSystem && { unitSystem } },
    activeDocumentId: saved.activeDocumentId,
    documents: await Promise.all(files.map(async file => ({ path: paths.get(file.document.id) ?? null, sha256: await hashOf(file), file }))),
    library,
    references: { entries, attachments },
    cockpit: await readSnapshot(directory),
    sourcing: sourcing.parts,
    ...sourcing.neededWithinDays !== undefined && { neededWithinDays: sourcing.neededWithinDays },
  });
  if (bytes.length > MAX_BUNDLE_BYTES) throw Error('This project is too large for one bundle.');
  return { bytes, missing, documents: files.length, parts: library.length };
}

const fail = (message = 'This is not a MechaFlow project bundle.'): never => { throw Error(message); };
const list = (value: unknown): unknown[] => Array.isArray(value) && value.length <= 5000 ? value : fail('This bundle is damaged.');
type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : fail('This bundle is damaged.');

function parse(bytes: Uint8Array): Json {
  if (bytes.length > MAX_BUNDLE_BYTES) fail('This bundle is too large to open.');
  let value: unknown;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { return fail(); }
  return object(value);
}

async function libraryRecords(value: unknown): Promise<LibraryRecord[]> {
  const records: LibraryRecord[] = [];
  for (const item of list(value)) {
    const { sha256: hash, record: stored } = object(item);
    const record = readRecord(stored);
    screenLibraryData(record);
    if (await sha256(recordBytes(record)) !== hash) fail(`The bundled copy of ${record.name} was altered.`);
    records.push(record);
  }
  return records;
}

/** Check a whole bundle before anything is made from it. */
export async function readBundle(bytes: Uint8Array): Promise<Bundle> {
  const value = parse(bytes);
  if (value.format !== 'mechaflow-cad.bundle') fail();
  if (value.schema_version !== '1.0') fail('This bundle was written by a newer version of MechaFlow CAD.');
  const project = object(value.project);
  const name = typeof project.name === 'string' && project.name.trim() ? project.name.trim() : fail('This bundle is damaged.');

  const documents: DocumentFile[] = [];
  const ids = new Set<string>();
  for (const item of list(value.documents)) {
    const { sha256: hash, file } = object(item);
    if (await hashOf(file) !== hash) fail('A document in this bundle was altered.');
    const document = openDocument(file);
    if (ids.has(document.document.id)) fail('This bundle holds one document twice.');
    ids.add(document.document.id);
    documents.push(document);
  }

  const references = object(value.references);
  const attachments = new Map<string, Uint8Array>();
  for (const item of list(references.attachments)) {
    const { sha256: hash, base64 } = object(item);
    const content = typeof base64 === 'string' ? fromBase64(base64) : fail('This bundle is damaged.');
    if (await sha256(content) !== hash) fail('An attached file in this bundle was altered.');
    attachments.set(hash as string, content);
  }
  const entries = list(references.entries).map(item => ({ ...readEntry(item as Json), file: readAttachedFile((item as Json).file) }));
  if (entries.some(entry => entry.file && !attachments.has(entry.file.sha256))) fail('An attached file is missing from this bundle.');

  const cockpit = value.cockpit === null || value.cockpit === undefined ? null : snapshotFrom(value.cockpit) ?? fail('The cockpit design in this bundle cannot be read.');
  const active = typeof value.activeDocumentId === 'string' && ids.has(value.activeDocumentId) ? value.activeDocumentId : null;
  const neededWithinDays = readLeadLimit(value.neededWithinDays);
  const sourcing: SourcingPlan = {
    parts: value.sourcing === undefined ? [] : list(value.sourcing).map(readPartSourcing),
    ...neededWithinDays !== null && { neededWithinDays },
  };
  return { name, charter: readCharter(project.charter), ...isUnitSystem(project.unitSystem) && { unitSystem: project.unitSystem }, activeDocumentId: active, documents, library: await libraryRecords(value.library), references: entries, attachments, cockpit, sourcing };
}

/** A new project holding what the bundle holds. A failure leaves no project behind. */
export async function importBundle(workspace: Workspace, bundle: Bundle, shared: LibraryView): Promise<ProjectEntry> {
  const name = freeName(bundle.name, workspace.state);
  const entry = await workspace.create(name, { ...bundle.charter && { charter: bundle.charter }, ...bundle.unitSystem && { unitSystem: bundle.unitSystem } });
  try {
    const directory = workspace.project(entry.id);
    // Copies first, so no document is ever saved without what it depends on.
    await addPins(directory, bundle.library);
    const documents = new SavedDocuments(directory);
    // The document that was open is saved last, which makes it the one that reopens.
    const order = (file: DocumentFile) => file.document.id === bundle.activeDocumentId ? 2 : file.document.kind === 'assembly' ? 1 : 0;
    for (const file of [...bundle.documents].sort((a, b) => order(a) - order(b))) await documents.save(file, null, file);
    if (bundle.references.length) {
      const store = new ReferenceLibrary(directory);
      await store.import(bundle.references.map(entry => ({ ...entry, file: null })));
      for (const { id, file } of bundle.references) if (file) await store.attach(id, file.name, bundle.attachments.get(file.sha256)!);
    }
    if (bundle.cockpit) await writeSnapshot(directory, bundle.cockpit);
    if (bundle.sourcing.parts.length || bundle.sourcing.neededWithinDays !== undefined) await sourcingStore(directory).change(() => bundle.sourcing);
    await syncProject(entry.id, directory, shared);
    return entry;
  } catch (cause) {
    await workspace.remove(entry.id).catch(() => {});
    throw cause;
  }
}

/** The library records a chosen file offers, to repair a missing or altered copy:
 * either one stored copy or a project bundle that holds it. */
export async function recordsIn(bytes: Uint8Array): Promise<LibraryRecord[]> {
  const value = parse(bytes);
  return value.format === 'mechaflow-cad.bundle' ? libraryRecords(value.library) : [readRecord(value)];
}

