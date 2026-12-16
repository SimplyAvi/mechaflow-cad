/** Project-relative path grammar and content references. Never decode or normalize untrusted paths. */
export function projectPath(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length > 512 || !value.length) throw Error('Invalid project-relative path.');
  for (const component of value.split('/')) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,159}$/.test(component) || /[. ]$/.test(component)
      || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(component)) throw Error('Unsafe project-relative path.');
  }
}
/** A project's folder in a workspace: its root, or one folder under `projects/`. */
export function projectFolder(value: unknown): asserts value is string {
  if (value !== '' && !(typeof value === 'string' && /^projects\/[a-z0-9][a-z0-9-]{0,63}$/.test(value))) throw Error('Invalid project folder.');
}
/** The visible files a project's folder is laid out in; `managedPathRules.mjs` holds the same rule. */
export function layoutPath(value: unknown): asserts value is string {
  const name = '[a-z0-9][a-z0-9-]{0,63}';
  const part = `parts/${name}/part\\.mfpart\\.json`;
  const allowed = new RegExp(`^(?:assemblies/${name}/(?:assembly\\.mfassembly\\.json|${part})|shared-${part}|${part}|library-references\\.json)$`);
  if (typeof value !== 'string' || !allowed.test(value)) throw Error('Not a project layout file.');
  projectPath(value);
}
export function digest(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw Error('Invalid SHA-256 digest.');
}
/** Pointer into a managed part library. Preserved in documents; no library resolves it here yet. */
export interface ManagedReference { projectId: string; assetId: string; sha256: string }
export function validateManagedReference(value: unknown): asserts value is ManagedReference {
  if (!value || typeof value !== 'object') throw Error('Invalid managed reference.');
  const ref = value as ManagedReference;
  if (typeof ref.projectId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(ref.projectId)) throw Error('Invalid project identity.');
  digest(ref.assetId); digest(ref.sha256);
  if (ref.assetId !== ref.sha256) throw Error('Managed asset identity must equal its content hash.');
}
