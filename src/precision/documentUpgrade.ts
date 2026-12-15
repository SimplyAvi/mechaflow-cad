/* Version 1.0 reader. Mirrors `upgrade_document` in the backend; both are held to the
 * same fixtures. Defaults are deterministic, so a part and the copy pinned inside an
 * assembly stay identical after upgrading. */
import { DOCUMENT_SCHEMA_VERSION } from './documents';

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const fill = (value: unknown, defaults: () => Json): unknown => isRecord(value) ? { ...defaults(), ...value } : value;
const each = (value: unknown, change: (item: unknown) => unknown): unknown => Array.isArray(value) ? value.map(change) : value;
const part = (value: unknown) => fill(value, () => ({ ports: [], material: null, source: { kind: 'custom' } }));

function document(value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (value.kind === 'part') return part(value);
  if (value.kind !== 'assembly') return value;
  return {
    mates: [], ...value,
    parts: each(value.parts, part),
    instances: each(value.instances, instance => fill(instance, () => ({ grounded: false }))),
  };
}

/** Bring a saved file to the current version. Anything else is returned unchanged. */
export function upgradeDocumentFile(file: Json): Json {
  if (file.schema_version !== '1.0') return file;
  return { ...file, schema_version: DOCUMENT_SCHEMA_VERSION, document: document(file.document) };
}
