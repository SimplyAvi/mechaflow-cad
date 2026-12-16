/* Reader for earlier document versions. Mirrors `upgrade_document` in the backend; both
 * are held to the same fixtures. Changes are deterministic, so a part and the copy
 * pinned inside an assembly stay identical after upgrading. */
import { DOCUMENT_SCHEMA_VERSION } from './documents';

export const EARLIER_VERSIONS = ['1.0', '2.0', '2.1', '2.2', '2.4', '2.5', '2.6', '2.7'];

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

function document(value: unknown, version: unknown): unknown {
  if (!isRecord(value)) return value;
  // From 2.4 a part lacks at most the face names; an assembly lacks only the system tree
  // (and before 2.5, the reference links, which are optional).
  if (version === '2.4' || version === '2.5' || version === '2.6') return value.kind === 'assembly' ? { nodes: [], ...value } : value;
  if (value.kind === 'part') return part(value, version);
  if (value.kind !== 'assembly') return value;
  const parts = each(value.parts, item => part(item, version));
  if (version !== '1.0') return { proposals: [], nodes: [], ...value, parts };
  return { mates: [], proposals: [], nodes: [], ...value, parts, instances: each(value.instances, instance => fill(instance, () => ({ grounded: false }))) };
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
  // 2.7 lacks only the stack primitive and instance demands, both optional.
  if (file.schema_version === '2.7') return { ...file, schema_version: DOCUMENT_SCHEMA_VERSION };
  // 2.6 already uses the kernel's face names. 2.3 was never released.
  const filled = document(file.document, file.schema_version);
  return { ...file, schema_version: DOCUMENT_SCHEMA_VERSION, document: file.schema_version === '2.6' ? filled : capNames(filled) };
}
