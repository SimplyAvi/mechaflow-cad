export const PROJECT_MANIFEST = 'project.mfproject.json';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** A granted project root. The adapter confines paths to it and writes only if the
 * current bytes still equal `expected` (null: the file must not exist yet). */
export interface ProjectDirectory {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void>;
  /** The project folder's visible files, where the storage has a folder to lay out. */
  layout?: LayoutDirectory;
}
/** The visible files only, named as `layoutPath` allows. The same compare rules apply;
 * removing a file removes any folder it leaves empty. */
export interface LayoutDirectory {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void>;
  remove(path: string, expected: Uint8Array): Promise<void>;
}
export class ProjectError extends Error {
  constructor(public readonly status: 'missing' | 'tampered' | 'identity-mismatch' | 'wrong-project' | 'conflict' | 'invalid', message: string) { super(message); }
}
/** Project files are written indented so a person can read them. One that would not fit under the
 * size limit that way, such as an assembly carrying a retained solver result, is written compact. */
export const encode = (value: unknown): Uint8Array => {
  const indented = new TextEncoder().encode(JSON.stringify(value, null, 2));
  return indented.length <= MAX_FILE_BYTES ? indented : new TextEncoder().encode(JSON.stringify(value));
};
export async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
