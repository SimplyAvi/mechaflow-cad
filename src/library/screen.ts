/* A bounded screen over what goes into a shared library or a bundle, carried over from the
 * managed-asset contract: no credentials and no paths of this computer. It is not general
 * secret detection, and it never repeats what it refused. */
export function screenLibraryData(value: unknown, depth = 0): void {
  if (depth > 40) throw Error('Library data is nested too deeply.');
  if (typeof value === 'string') {
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._~+/-]{16,}|\b(?:sk|ghp|github_pat)[-_][a-zA-Z0-9_-]{16,}/.test(value)) throw Error('This holds what looks like a password or key. Remove it first.');
    if (/file:\/\/|(?:^|[\s"'])\/(?:Users|home|Volumes|private|tmp)\/|(?:^|[\s"'])[a-z]:\\|\\\\[a-z0-9]/i.test(value)) throw Error('This holds a file path from your computer. Remove it first.');
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (/^(?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?key|connection[_-]?string)$/i.test(key)) throw Error('This holds a password or key field. Remove it first.');
      screenLibraryData(child, depth + 1);
    }
  }
}
