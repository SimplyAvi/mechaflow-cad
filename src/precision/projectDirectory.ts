export const PROJECT_MANIFEST = 'project.mfproject.json';
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** A granted project root. The adapter confines paths to it and writes only if the
 * current bytes still equal `expected` (null: the file must not exist yet). */
export interface ProjectDirectory {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void>;
}
export class ProjectError extends Error {
  constructor(public readonly status: 'missing' | 'tampered' | 'identity-mismatch' | 'wrong-project' | 'conflict' | 'invalid', message: string) { super(message); }
}
export const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value, null, 2));
export async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
