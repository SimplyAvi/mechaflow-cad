/** Shared browser/Node grammar. Never decode or normalize untrusted paths. */
export function projectPath(value) {
  if (typeof value !== 'string' || value.length > 512 || !value.length) throw Error('Invalid project-relative path.');
  for (const component of value.split('/')) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,159}$/.test(component) || /[. ]$/.test(component)
      || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(component)) throw Error('Unsafe project-relative path.');
  }
}
export function assetFilename(value) {
  projectPath(value);
  if (value.includes('/')) throw Error('Choose a filename, not a path.');
}
export function digest(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw Error('Invalid SHA-256 digest.');
}

/** A project's folder in a workspace: its root, or one folder under `projects/`. */
export function projectFolder(value) {
  if (value !== '' && !(typeof value === 'string' && /^projects\/[a-z0-9][a-z0-9-]{0,63}$/.test(value))) throw Error('Invalid project folder.');
}

/** The visible files a project's folder is laid out in. Every name is a slug the app
 * made, so nothing else in the folder can be read, written or removed this way. */
export function layoutPath(value) {
  const name = '[a-z0-9][a-z0-9-]{0,63}';
  const part = `parts/${name}/part\\.mfpart\\.json`;
  const allowed = new RegExp(`^(?:assemblies/${name}/(?:assembly\\.mfassembly\\.json|${part})|shared-${part}|${part}|library-references\\.json)$`);
  if (typeof value !== 'string' || !allowed.test(value)) throw Error('Not a project layout file.');
  // Refuses the names Windows reserves.
  projectPath(value);
}
