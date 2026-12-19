/* One library part at one version: what a project pins, copies and compares.
 *
 * There are two shared tiers. The standard library ships with the app and is read-only;
 * the user library holds the user's own reusable custom parts. A project's own custom
 * parts are ordinary documents and are not library records. See docs/part-libraries.md. */
import { unmeasured } from '../measure/share';
import { validateDocument } from '../precision/documentFile';
import {
  canonicalJson, USER_LIBRARY_ID, type AssemblyDocument, type CadDocument, type PartDocument,
} from '../precision/documents';
import { sha256 } from '../precision/projectDirectory';
import type { Port } from '../precision/documents';
import { categoryLabels, itemById, LIBRARY_ID, quantities, sourceById, type LibraryConnector, type LibraryItem, type Source } from './catalog';

export interface LibraryLicense {
  identifier: string;
  redistribution: 'cleared' | 'review-required';
  attribution: string;
}
interface RecordBase {
  format: 'mechaflow-cad.library-part';
  schema_version: '1.0';
  libraryId: string;
  itemId: string;
  version: string;
  name: string;
  license: LibraryLicense;
}
export type StandardRecord = RecordBase & { tier: 'standard'; item: LibraryItem; sources: Source[] };
export type UserRecord = RecordBase & { tier: 'user'; part: PartDocument };
export type LibraryRecord = StandardRecord | UserRecord;
export type Tier = LibraryRecord['tier'];

/** A library part as a document names it. */
export interface LibraryRef { libraryId: string; itemId: string; version: string }
export const refKey = ({ libraryId, itemId, version }: LibraryRef): string => `${libraryId}:${itemId}@${version}`;
export const itemKey = ({ libraryId, itemId }: Pick<LibraryRef, 'libraryId' | 'itemId'>): string => `${libraryId}:${itemId}`;
export const compareVersions = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

export function standardRecord(itemId: string): StandardRecord | undefined {
  const item = itemById(itemId);
  if (!item) return undefined;
  const sources = item.sourceIds.map(sourceById);
  return {
    format: 'mechaflow-cad.library-part', schema_version: '1.0', tier: 'standard',
    libraryId: LIBRARY_ID, itemId: item.itemId, version: item.version, name: item.name,
    license: {
      identifier: 'facts-with-attribution', redistribution: 'cleared',
      attribution: [...new Set(sources.map(source => source.issuingBody))].join(', '),
    },
    // Shared and read-only, as the library is; whoever builds from it takes a copy.
    item, sources,
  };
}

/** A way round the first axis that is not along `z`, to give a connector a frame. */
const sideways = ([x, y]: readonly number[]): [number, number, number] => Math.abs(x) + Math.abs(y) > 0.5 ? [0, 0, 1] : [1, 0, 0];

/** A wire end of a library part: free of any face, so it stays where the maker's body puts it. */
function portOf(key: string, connector: LibraryConnector): Port {
  return {
    id: `${key}:${connector.id}`, name: connector.name, kind: 'electrical', face: null,
    frame: { originMm: [...connector.atMm], zAxis: [...connector.directionAxis], xAxis: sideways(connector.directionAxis) },
    pins: [...connector.pins], connector: connector.connector,
    metadata: { pinout: connector.pinout, basis: connector.basis, ...connector.pinNotes ? { pinNotes: [...connector.pinNotes] } : {}, ...connector.pinRoles ? { pinRoles: { ...connector.pinRoles } } : {} },
  };
}

/** The part a design holds for a record. Every copy of one version is identical. */
export function partFromRecord(record: LibraryRecord): PartDocument {
  if (record.tier === 'user') return structuredClone(record.part);
  const { item, libraryId } = record;
  const key = refKey(record);
  const featureId = `${key}:envelope`;
  return {
    kind: 'part', id: `${key}:part`, definitionId: itemKey(record), revision: 1, versionId: `${key}:version`,
    name: item.name, units: 'mm', metadata: {}, origin: [0, 0, 0],
    datumPlanes: (['XY', 'XZ', 'YZ'] as const).map(plane => ({ id: `${key}:${plane}`, name: plane, plane })),
    features: [{ id: featureId, kind: 'imported-primitive', name: 'Library envelope', primitive: structuredClone(item.geometry), metadata: {} }],
    body: { id: `${key}:body`, featureId, color: item.color },
    ports: (item.connectors ?? []).map(connector => portOf(key, connector)), material: null,
    source: { kind: 'library', libraryId, itemId: item.itemId, version: item.version },
    proposals: [],
  };
}

/** A custom part as a user library version of itself. */
export function userRecord(source: PartDocument, itemId: string, version: string, license: LibraryLicense): UserRecord {
  const ref: LibraryRef = { libraryId: USER_LIBRARY_ID, itemId, version };
  const key = refKey(ref);
  // Body measurements are health information and no part of the part.
  const definition = structuredClone(unmeasured(source));
  delete definition.studies;
  const part: PartDocument = {
    ...definition,
    id: `${key}:part`, definitionId: itemKey(ref), revision: 1, versionId: `${key}:version`,
    source: { kind: 'library', ...ref }, proposals: [],
  };
  return {
    format: 'mechaflow-cad.library-part', schema_version: '1.0', tier: 'user', ...ref,
    name: source.name, license: { ...license }, part,
  };
}

/** What makes two versions different: the part itself, not where it was read or its licence. */
export function recordContent(record: LibraryRecord): unknown {
  return record.tier === 'standard' ? record.item : record.part;
}
const text = (value: string) => new TextEncoder().encode(value);
export const contentHash = (record: LibraryRecord): Promise<string> => sha256(text(canonicalJson(recordContent(record))));
/** The stored form: key order is fixed, so one record always has one hash. */
export const recordBytes = (record: LibraryRecord): Uint8Array => text(canonicalJson(record));

const fail = (message = 'This is not a library part this version can read.'): never => { throw Error(message); };
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const label = (value: unknown, max = 4096): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
/** A library part's links are shown to the user, so only web pages are accepted. */
const webUrl = (value: unknown): boolean => typeof value === 'string' && /^https:\/\/[^\s]+$/i.test(value);
/** A role key: lower-case words joined by hyphens. */
const roleKey = (value: unknown): boolean => typeof value === 'string' && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(value);
const finite = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);

function checkItem(item: LibraryItem): void {
  const ok = isRecord(item) && label(item.itemId) && label(item.version, 40) && label(item.name) && label(item.designation)
    && item.category in categoryLabels && label(item.color, 40) && Array.isArray(item.sourceIds)
    && Array.isArray(item.facts) && item.facts.every(fact => Array.isArray(fact) && fact.length === 2 && fact.every(entry => typeof entry === 'string'))
    && Array.isArray(item.ratings) && item.ratings.every(rating => isRecord(rating) && rating.quantity in quantities && finite(rating.limit)
      && (rating.min === undefined || finite(rating.min)) && (rating.role === undefined || roleKey(rating.role)) && label(rating.label) && typeof rating.basis === 'string' && label(rating.sourceId))
    && (item.price === null || (isRecord(item.price) && finite(item.price.amountUsd) && webUrl(item.price.url)
      && typeof item.price.note === 'string' && typeof item.price.retrievedOn === 'string'))
    && (item.connectors === undefined || (Array.isArray(item.connectors) && item.connectors.every(connector => isRecord(connector)
      && label(connector.id, 80) && label(connector.name) && label(connector.connector) && label(connector.basis, 4096) && label(connector.sourceId)
      && Array.isArray(connector.pins) && connector.pins.length > 0 && connector.pins.every(pin => label(pin, 80))
      && new Set(connector.pins).size === connector.pins.length
      && (connector.pinNotes === undefined || (Array.isArray(connector.pinNotes) && connector.pinNotes.length === connector.pins.length
        && connector.pinNotes.every(note => typeof note === 'string')))
      && (connector.pinRoles === undefined || (isRecord(connector.pinRoles) && Object.entries(connector.pinRoles).every(([pin, role]) => connector.pins.includes(pin) && roleKey(role))))
      && (connector.pinout === 'published' || connector.pinout === 'generic')
      && [connector.atMm, connector.directionAxis].every(vector => Array.isArray(vector) && vector.length === 3 && vector.every(finite))
      && Math.abs(Math.hypot(...connector.directionAxis) - 1) < 1e-6)
      && new Set(item.connectors.map(connector => connector.id)).size === item.connectors.length))
    && (item.mass === null || (isRecord(item.mass) && finite(item.mass.g) && item.mass.g > 0 && label(item.mass.sourceId)
      && (item.mass.note === undefined || typeof item.mass.note === 'string')));
  if (!ok) fail();
}

/** Read a stored or received record. Anything that does not hold together is refused. */
export function readRecord(value: unknown): LibraryRecord {
  // `instanceof` misses bytes made in another realm, such as a worker or a test's.
  const input = ArrayBuffer.isView(value) ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(value)) as unknown : value;
  if (!isRecord(input) || input.format !== 'mechaflow-cad.library-part' || input.schema_version !== '1.0') return fail();
  const record = structuredClone(input) as unknown as LibraryRecord;
  const { license } = record;
  if (!label(record.itemId, 200) || !label(record.version, 40) || !label(record.name) || !isRecord(license)
    || !label(license.identifier) || !label(license.attribution) || !['cleared', 'review-required'].includes(license.redistribution)) fail();
  if (record.tier === 'standard') {
    if (record.libraryId !== LIBRARY_ID) fail();
    checkItem(record.item);
    if (record.item.itemId !== record.itemId || record.item.version !== record.version) fail();
    if (!Array.isArray(record.sources) || record.sources.some(source => !isRecord(source) || !label(source.id) || !label(source.issuingBody)
      || !label(source.identifier) || !label(source.title) || !webUrl(source.url))) fail();
    // The solid goes through the same checks as any document's.
    validateDocument(partFromRecord(record));
  } else if (record.tier === 'user') {
    if (record.libraryId !== USER_LIBRARY_ID) fail();
    validateDocument(record.part as CadDocument);
    const { source, kind, id } = record.part;
    if (kind !== 'part' || id !== `${refKey(record)}:part` || source.kind !== 'library' || source.libraryId !== record.libraryId
      || source.itemId !== record.itemId || source.version !== record.version) fail('This library part does not match its own name and version.');
  } else fail();
  return record;
}

/** Parts a template marks as "bought, not yet chosen" name no real library part. */
const pinnable = new Set([LIBRARY_ID, USER_LIBRARY_ID]);

/** Every library part version a document depends on, proposed ones included. */
export function libraryRefs(document: CadDocument): LibraryRef[] {
  const found = new Map<string, LibraryRef>();
  const add = (part: PartDocument) => {
    if (part.source.kind !== 'library' || !pinnable.has(part.source.libraryId)) return;
    const { libraryId, itemId, version } = part.source;
    found.set(refKey(part.source), { libraryId, itemId, version });
  };
  if (document.kind === 'part') add(document);
  else {
    document.parts.forEach(add);
    for (const change of document.proposals.flatMap(proposal => proposal.changes)) {
      if (change.collection === 'parts') for (const part of [change.before, change.after]) if (part) add(part);
    }
  }
  return [...found.values()];
}

/** How many times each library part version is placed in an assembly. */
export function placements(assembly: AssemblyDocument): Map<string, number> {
  const count = new Map<string, number>();
  for (const instance of assembly.instances) {
    const part = assembly.parts.find(candidate => candidate.id === instance.reference.documentId && candidate.versionId === instance.reference.versionId);
    if (part?.source.kind === 'library') count.set(refKey(part.source), (count.get(refKey(part.source)) ?? 0) + 1);
  }
  return count;
}
