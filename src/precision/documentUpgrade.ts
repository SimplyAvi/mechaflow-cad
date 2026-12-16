/* Reader for earlier document versions. Mirrors `upgrade_document` in the backend; both
 * are held to the same fixtures. Changes are deterministic, so a part and the copy
 * pinned inside an assembly stay identical after upgrading. */
import { DOCUMENT_SCHEMA_VERSION } from './documents';

export const EARLIER_VERSIONS = ['1.0', '2.0', '2.1', '2.2', '2.4', '2.5', '2.6', '2.7', '2.8', '2.9', '2.10', '2.11'];

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const fill = (value: unknown, defaults: () => Json): unknown => isRecord(value) ? { ...defaults(), ...value } : value;
const each = (value: unknown, change: (item: unknown) => unknown): unknown => Array.isArray(value) ? value.map(change) : value;

/** Before 2.1 a constraint only noted a shared endpoint; the shared identity already says so. */
const isNote = (item: unknown): boolean => isRecord(item) && item.kind === 'coincident' && 'pointId' in item;

function feature(value: unknown): unknown {
  if (!isRecord(value) || value.kind !== 'sketch' || !Array.isArray(value.constraints)) return value;
  return { ...value, constraints: value.constraints.filter(item => !isNote(item)) };
}

function part(value: unknown, version: unknown): unknown {
  const defaults = () => ({ proposals: [], ...(version === '1.0' ? { ports: [], material: null, source: { kind: 'custom' } } : {}) });
  const filled = fill(value, defaults);
  // Since 2.1 constraints are real; only earlier versions carry the old notes.
  const notes = version === '1.0' || version === '2.0';
  return notes && isRecord(filled) && Array.isArray(filled.features) ? { ...filled, features: filled.features.map(feature) } : filled;
}

/** Mate ends before 2.8 have no connector frame. */
const mate = (value: unknown): unknown => isRecord(value)
  ? { ...value, ends: each(value.ends, end => fill(end, () => ({ frame: null }))) }
  : value;
const mateChange = (value: unknown): unknown => isRecord(value) && value.collection === 'mates'
  ? { ...value, before: mate(value.before), after: mate(value.after) }
  : value;
const proposal = (value: unknown): unknown => isRecord(value) ? { ...value, changes: each(value.changes, mateChange) } : value;

/** What versions before 2.4 lack. */
function beforeProposals(value: Json, version: unknown): unknown {
  if (value.kind === 'part') return part(value, version);
  if (value.kind !== 'assembly') return value;
  const parts = each(value.parts, item => part(item, version));
  return version !== '1.0' ? { proposals: [], ...value, parts }
    : { mates: [], proposals: [], ...value, parts, instances: each(value.instances, instance => fill(instance, () => ({ grounded: false }))) };
}

function document(value: unknown, version: unknown): unknown {
  if (!isRecord(value)) return value;
  // Since 2.4 nothing has been added but optional fields, feature kinds, the system tree and mate frames.
  const filled = ['2.4', '2.5', '2.6', '2.7'].includes(version as string) ? value : beforeProposals(value, version);
  if (!isRecord(filled) || filled.kind !== 'assembly') return filled;
  // The system tree arrived in 2.7. A proposed mate is compared with the applied one, so both gain the same field.
  return { ...(version === '2.7' ? {} : { nodes: [] }), ...filled, mates: each(filled.mates, mate), proposals: each(filled.proposals, proposal) };
}

/** Faces had no defined names before 2.6, and extrusion caps were written as `start-cap`
 * and `end-cap`. The geometry kernel calls them `start` and `end`. */
function capNames(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(capNames);
  if (!isRecord(value)) return value;
  if (typeof value.featureId === 'string' && (value.face === 'start-cap' || value.face === 'end-cap')) return { ...value, face: value.face.slice(0, -'-cap'.length) };
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'metadata' || key === 'extensions' ? item : capNames(item)]));
}

/** Bring a saved file to the current version. Anything else is returned unchanged. */
export function upgradeDocumentFile(file: Json): Json {
  if (!EARLIER_VERSIONS.includes(file.schema_version as string)) return file;
  // 2.8 and later lack only what is optional: stacks and instance demands (2.9), mate drives
  // (2.10), studies (2.11) and decisions (2.12).
  if (['2.8', '2.9', '2.10', '2.11'].includes(file.schema_version as string)) return { ...file, schema_version: DOCUMENT_SCHEMA_VERSION };
  const content = document(file.document, file.schema_version);
  // Since 2.6 faces carry the kernel's names. 2.3 was never released.
  const named = ['2.6', '2.7'].includes(file.schema_version as string);
  return { ...file, schema_version: DOCUMENT_SCHEMA_VERSION, document: named ? content : capNames(content) };
}
