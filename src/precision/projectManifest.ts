/* A project's identity file and the names of the files beside it. Kept apart from the
 * document store so that listing projects loads no document schema. */
import { MAX_FILE_BYTES } from './projectDirectory';

export const DOCUMENT_INDEX = 'documents/index.json';
export const REFERENCE_INDEX = 'references/index.json';

/** What a new `project.mfproject.json` holds. */
export const newManifest = (name: string, id: string = crypto.randomUUID()) =>
  ({ format: 'mechaflow-cad.managed-project', schema_version: '1.0', id, name, assets: [] });

export const decodeProjectFile = (bytes: Uint8Array): string => {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw Error('Saved document data must be at most 10 MB.');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
};

/** The manifest's fields, or null if nothing has been saved here yet. */
export function manifestFields(bytes: Uint8Array | null): Record<string, unknown> | null {
  return manifestId(bytes) === null ? null : JSON.parse(decodeProjectFile(bytes!)) as Record<string, unknown>;
}

/** The project's identity, or null if nothing has been saved here yet. Other fields are left as found. */
export function manifestId(bytes: Uint8Array | null): string | null {
  if (bytes === null) return null;
  const value = JSON.parse(decodeProjectFile(bytes)) as { format?: unknown; schema_version?: unknown; id?: unknown };
  if (value?.format !== 'mechaflow-cad.managed-project' || value.schema_version !== '1.0') throw Error('Unsupported project manifest.');
  if (typeof value.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value.id)) throw Error('Invalid project identity.');
  return value.id;
}
