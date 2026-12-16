// Main-process only. MechaFlow never stays in a folder it cannot write to: what it
// keeps there is copied into its own folder, and the work goes on in the copy.
import fs from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DesktopWorkspaceStore } from './workspace-store.mjs';
import { layoutPath, projectFolder } from '../src/precision/managedPathRules.mjs';

const INTERNAL = '.mechaflow';
/** Says which folder a copy was made from, and what that folder held then. */
const ORIGIN = 'copied-from.json';
const layoutFolders = ['assemblies', 'shared-parts', 'parts'];
const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A folder is told to the user by its own name, never by its path. */
export const folderName = folder => path.basename(folder) || folder;
export const isDenied = error => ['EACCES', 'EPERM', 'EROFS', 'permission'].includes(error?.code);

const join = (folder, name) => folder ? `${folder}/${name}` : name;
const isLayout = relative => { try { layoutPath(relative); return true; } catch { return false; } };
async function entries(target) {
  try { return await fs.readdir(target, { withFileTypes: true }); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
    throw error;
  }
}
/** The project folders the workspace index names. None when it cannot be read. */
async function indexedFolders(root) {
  const found = new Set();
  try {
    const { projects = [], deleted = [] } = JSON.parse(await fs.readFile(path.join(root, INTERNAL, 'workspace.mfworkspace.json'), 'utf8'));
    for (const folder of [...projects, ...deleted].flatMap(project => [project?.folder, project?.movingTo])) {
      try { projectFolder(folder); if (folder) found.add(folder); } catch { /* not a project folder */ }
    }
  } catch { /* no index, or one this cannot read */ }
  return found;
}

/** What MechaFlow itself keeps in a workspace folder: the folders it writes into and
 * the files it wrote, as relative paths. Links are never followed, and whatever else
 * the user keeps there is not listed. */
export async function managedContents(root) {
  const folders = [''], files = [];
  const internal = async folder => {
    folders.push(folder);
    for (const entry of await entries(path.join(root, folder))) {
      if (entry.name.startsWith('.') || entry.name === ORIGIN) continue;
      const relative = join(folder, entry.name);
      if (entry.isFile()) files.push(relative);
      // What is being written, and what can be made again, is not the user's work.
      else if (entry.isDirectory() && [`${INTERNAL}/staging`, `${INTERNAL}/cache`].some(end => relative.endsWith(end))) folders.push(relative);
      else if (entry.isDirectory()) await internal(relative);
    }
  };
  const layout = async (project, relative) => {
    let found = false;
    for (const entry of await entries(path.join(root, project, relative))) {
      const next = `${relative}/${entry.name}`;
      if (entry.isDirectory() && slug.test(entry.name)) found = await layout(project, next) || found;
      else if (entry.isFile() && isLayout(next)) { files.push(join(project, next)); found = true; }
    }
    // A folder of the same name that holds none of these is the user's own.
    if (found) folders.push(join(project, relative));
    return found;
  };
  const project = async (folder, found) => {
    for (const entry of found) {
      if (entry.name === INTERNAL && entry.isDirectory()) await internal(join(folder, INTERNAL));
      else if (layoutFolders.includes(entry.name) && entry.isDirectory()) await layout(folder, entry.name);
      else if (entry.name === 'library-references.json' && entry.isFile()) files.push(join(folder, entry.name));
    }
  };
  const top = await entries(root);
  await project('', top);
  if (top.some(entry => entry.name === 'projects' && entry.isDirectory())) {
    const listed = await indexedFolders(root);
    let holds = listed.size > 0;
    for (const entry of await entries(path.join(root, 'projects'))) {
      const folder = `projects/${entry.name}`;
      if (!entry.isDirectory() || !slug.test(entry.name)) continue;
      const found = await entries(path.join(root, folder)).catch(error => { if (listed.has(folder)) throw error; return []; });
      // One being made is not in the index yet; anything else there is left alone.
      if (!listed.has(folder) && !found.some(item => item.name === INTERNAL && item.isDirectory())) continue;
      holds = true;
      folders.push(folder);
      await project(folder, found);
    }
    if (holds) folders.push('projects');
  }
  return { folders, files };
}

/** The folder to start in, or undefined for the app's own: an explicit environment
 * folder, then the user's last choice, then one an earlier version kept beside its
 * launcher. MECHAFLOW_PROJECT_ROOT, which once named a single project, still works:
 * that project is listed where it is. */
export function startingFolder(env, remembered) {
  const chosen = env.MECHAFLOW_WORKSPACE_ROOT || env.MECHAFLOW_PROJECT_ROOT || remembered;
  if (chosen) return chosen;
  const earlier = env.MECHAFLOW_EARLIER_WORKSPACE_ROOT;
  return earlier && path.isAbsolute(earlier) && existsSync(path.join(earlier, INTERNAL)) ? earlier : undefined;
}

/** Make the app's own folder, if it is not there, and check that it can be written
 * to. Answers its real path. The error says what to tell the user. */
export async function prepareDedicatedFolder(folder) {
  let target = path.resolve(folder);
  try {
    await fs.mkdir(target, { recursive: true });
    target = await fs.realpath(target);
    const internal = path.join(target, INTERNAL);
    await fs.mkdir(internal, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    for (const each of [target, internal]) await fs.access(each, constants.W_OK);
    await new DesktopWorkspaceStore(target).initialize();
    return target;
  } catch (cause) {
    throw Object.assign(Error(`MechaFlow keeps your work in its folder “${folderName(target)}” in “${folderName(path.dirname(target))}”, and it cannot write there.\n\nAllow MechaFlow to write to that folder (on macOS: System Settings > Privacy & Security > Files and Folders), or move aside anything else of that name, then open MechaFlow again.`), { cause });
  }
}

/** The first of MechaFlow's folders in `root` that cannot be written to, or null. */
export async function unwritableFolder(root) {
  for (const folder of (await managedContents(root)).folders) {
    try { await fs.access(path.join(root, folder), constants.W_OK); }
    catch (error) {
      if (isDenied(error)) return folder;
      throw error;
    }
  }
  return null;
}

const readFile = file => fs.readFile(file, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
/** Which directory is at `target`, or null when none can be reached there. */
const directoryAt = target => fs.lstat(target).then(stat => stat.isDirectory() ? `${stat.dev}:${stat.ino}` : null, () => null);
function fingerprint(files) {
  const hash = createHash('sha256');
  for (const file of [...files.keys()].sort()) {
    hash.update(`${file}\0${createHash('sha256').update(files.get(file)).digest('hex')}\0`);
  }
  return hash.digest('hex');
}

/** MechaFlow's files in a workspace as they were last seen, so that the work can be
 * carried on when its folder is moved, deleted or unplugged while it is open. */
export class HeldWorkspace {
  /** Relative path to bytes. */
  files = new Map();
  #root; #id;
  constructor(root) { this.#root = root; }
  /** Read what the folder holds now. A file that cannot be read is left out. */
  static async of(root) {
    const held = new HeldWorkspace(root);
    held.#id = await directoryAt(path.join(root, INTERNAL));
    await held.#take(() => true);
    return held;
  }
  async #take(wanted) {
    const found = await managedContents(this.#root).catch(() => ({ files: [] }));
    for (const file of found.files.filter(wanted)) {
      try { this.files.set(file, await readFile(path.join(this.#root, file))); }
      catch { /* nothing to hold */ }
    }
  }
  #holds(prefix) { return [...this.files.keys()].some(file => file.startsWith(prefix)); }
  /** Take in a project's folder that nothing is held of, such as one put back. */
  async load(project) {
    if (!project || this.#holds(`${project}/`) || !await directoryAt(path.join(this.#root, project))) return;
    await this.#take(file => file.startsWith(`${project}/`));
  }
  /** What has gone: '' for the workspace itself, the project's folder, or null. */
  async lost(project = '') {
    const found = await directoryAt(path.join(this.#root, INTERNAL));
    if (found !== this.#id) return '';
    if (project && this.#holds(`${project}/${INTERNAL}/`) && !await directoryAt(path.join(this.#root, project, INTERNAL))) return project;
    return null;
  }
  wrote(project, file, bytes) { this.files.set(join(join(project, INTERNAL), file), Buffer.from(bytes)); }
  wroteLayout(project, file, bytes) { this.files.set(join(project, file), Buffer.from(bytes)); }
  removedLayout(project, file) { this.files.delete(join(project, file)); }
  moved(from, to) {
    for (const [file, bytes] of [...this.files]) {
      if (!file.startsWith(`${from}/`)) continue;
      this.files.delete(file);
      this.files.set(`${to}${file.slice(from.length)}`, bytes);
    }
  }
  dropped(project) {
    for (const file of [...this.files.keys()]) if (file.startsWith(`${project}/`)) this.files.delete(file);
  }
}
/** `arm`, `arm copy` and `arm copy 2` are all copies of `arm`. */
const copyBase = source => (path.basename(source).replace(/ copy( \d+)?$/, '') || 'workspace');

/** A copy made earlier of `source` as it is now, which may hold later work. */
async function earlierCopy(source, dedicated, state) {
  const base = copyBase(source), found = [];
  for (const entry of await entries(dedicated)) {
    if (!entry.isDirectory() || !entry.name.startsWith(`${base} copy`)) continue;
    const copy = path.join(dedicated, entry.name);
    try {
      const origin = JSON.parse(await fs.readFile(path.join(copy, INTERNAL, ORIGIN), 'utf8'));
      if (origin.source === source && origin.fingerprint === state) found.push({ copy, at: origin.copiedAt });
    } catch { /* not a copy */ }
  }
  for (const { copy } of found.sort((a, b) => b.at - a.at)) {
    if (await unwritableFolder(copy).catch(() => '') === null) return copy;
  }
  return null;
}

/** Make a new folder inside `dedicated` holding `files`, a copy of MechaFlow's part of
 * `source`. It appears whole or not at all. */
async function copyInto(dedicated, source, files, state) {
  await fs.mkdir(dedicated, { recursive: true });
  const staging = await fs.mkdtemp(path.join(dedicated, '.copying-'));
  const hidden = relative => relative.split('/').includes(INTERNAL);
  const made = new Set();
  const folder = async relative => {
    let each = '';
    for (const segment of relative.split('/').filter(name => name && name !== '.')) {
      each = join(each, segment);
      if (made.has(each)) continue;
      await fs.mkdir(path.join(staging, each), { mode: hidden(each) ? 0o700 : 0o755 });
      made.add(each);
    }
  };
  try {
    await fs.chmod(staging, 0o755);
    await folder(INTERNAL);
    for (const [file, bytes] of files) {
      await folder(path.posix.dirname(file));
      await fs.writeFile(path.join(staging, file), bytes, { mode: hidden(file) ? 0o600 : 0o644, flag: 'wx' });
    }
    await fs.writeFile(path.join(staging, INTERNAL, ORIGIN), JSON.stringify({ source, fingerprint: state, copiedAt: Date.now() }), { mode: 0o600 });
    const base = copyBase(source);
    for (let index = 1; ; index++) {
      const target = path.join(dedicated, index === 1 ? `${base} copy` : `${base} copy ${index}`);
      // Renaming onto an empty folder would replace it. The name of the folder that was
      // left is not used again, even when it has gone.
      if (target === source || await fs.lstat(target).then(() => true, error => { if (error.code !== 'ENOENT') throw error; return false; })) continue;
      await fs.rename(staging, target);
      return target;
    }
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

/** How to name, to the user, what cannot be written to. */
function described(root, folder) {
  const project = /^projects\/([^/]+)/.exec(folder)?.[1];
  return project ? `the project folder “${project}” in “${folderName(root)}”` : `“${folderName(root)}”`;
}

/** What MechaFlow keeps in `source`. What was last seen of it, `held`, makes up for
 * whatever has gone (`lost`) or can no longer be read. */
async function workOf(source, lost, held) {
  const now = new Map();
  // A workspace that is no longer itself has nothing of this work to read.
  if (lost !== '') {
    try {
      for (const file of (await managedContents(source)).files) now.set(file, await readFile(path.join(source, file)));
    } catch (error) {
      if (!held || !isDenied(error)) throw error;
      return new Map(held);
    }
  }
  return lost === null ? now : new Map([...held, ...now]);
}

/** Leave `source` for the dedicated folder, because `locked` cannot be written to there
 * or `lost` is no longer there: a copy of its work inside it, or the folder itself when
 * there is none. `reuse` opens a copy made earlier if `source` has not changed since, so
 * that work done there is found again; a page already showing `source` needs a fresh
 * one, which matches it. `held` is what a `HeldWorkspace` saw of `source`. */
export async function moveToDedicated(source, { dedicated, locked = '', lost = null, held, reuse = false, trashItem }) {
  const files = await workOf(source, lost, held);
  const problem = lost === null
    ? `MechaFlow cannot write to ${described(source, locked)}`
    : `MechaFlow can no longer find ${described(source, lost)}`;
  const home = `your “${folderName(dedicated)}” folder`;
  if (!files.size) {
    if (source === dedicated) throw Object.assign(Error('The dedicated folder cannot be written to.'), { code: 'EACCES' });
    const opened = await openForSaving(dedicated, { dedicated, trashItem, reuse });
    return { ...opened, notice: `${problem}, so it opened your “${folderName(opened.root)}” folder instead. Changes are saved there.` };
  }
  const state = fingerprint(files);
  const earlier = reuse ? await earlierCopy(source, dedicated, state) : null;
  const root = earlier ?? await copyInto(dedicated, source, files, state);
  const store = await new DesktopWorkspaceStore(root, { trashItem }).initialize();
  const notice = earlier
    ? `${problem}, so it opened your copy “${folderName(root)}” inside ${home}. Changes are saved there.`
    : `${problem}, so your work was copied to “${folderName(root)}” inside ${home}. Keep editing: changes are saved there.${lost === null ? ' The original was left as it is.' : ''}`;
  return { root, store, notice };
}

/** The store to work in for `root`: the folder itself when all of MechaFlow's part of
 * it can be written to, with no `notice`; otherwise see `moveToDedicated`. */
export async function openForSaving(root, options) {
  let locked = '';
  try {
    const store = await new DesktopWorkspaceStore(root, options).initialize();
    locked = await unwritableFolder(root);
    if (locked === null) return { root, store };
  } catch (error) {
    if (!isDenied(error)) throw error;
  }
  return moveToDedicated(root, { ...options, locked });
}
