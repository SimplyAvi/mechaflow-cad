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
async function fingerprint(root, files) {
  const hash = createHash('sha256');
  for (const file of [...files].sort()) {
    hash.update(`${file}\0${createHash('sha256').update(await readFile(path.join(root, file))).digest('hex')}\0`);
  }
  return hash.digest('hex');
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

/** Copy MechaFlow's part of `source` into a new folder inside `dedicated`. The copy
 * appears whole or not at all. */
async function copyInto(dedicated, source, { folders, files }, state) {
  const staging = await fs.mkdtemp(path.join(dedicated, '.copying-'));
  const hidden = relative => relative.split('/').includes(INTERNAL);
  try {
    await fs.chmod(staging, 0o755);
    for (const folder of [...folders].sort()) {
      if (folder) await fs.mkdir(path.join(staging, folder), { recursive: true, mode: hidden(folder) ? 0o700 : 0o755 });
    }
    for (const file of files) {
      await fs.writeFile(path.join(staging, file), await readFile(path.join(source, file)), { mode: hidden(file) ? 0o600 : 0o644, flag: 'wx' });
    }
    await fs.mkdir(path.join(staging, INTERNAL), { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(staging, INTERNAL, ORIGIN), JSON.stringify({ source, fingerprint: state, copiedAt: Date.now() }), { mode: 0o600 });
    const base = copyBase(source);
    for (let index = 1; ; index++) {
      const target = path.join(dedicated, index === 1 ? `${base} copy` : `${base} copy ${index}`);
      // Renaming onto an empty folder would replace it.
      if (await fs.lstat(target).then(() => true, error => { if (error.code !== 'ENOENT') throw error; return false; })) continue;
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

/** Leave `source`, where `locked` cannot be written to, for the dedicated folder: a copy
 * of its work inside it, or the folder itself when `source` holds none. `reuse` opens a
 * copy made earlier if `source` has not changed since, so that work done there is found
 * again; a page already showing `source` needs a fresh one, which matches it. */
export async function moveToDedicated(source, { dedicated, locked = '', reuse = false, trashItem }) {
  const contents = await managedContents(source);
  const cannot = `MechaFlow cannot write to ${described(source, locked)}`;
  const home = `your “${folderName(dedicated)}” folder`;
  if (!contents.files.length) {
    if (source === dedicated) throw Object.assign(Error('The dedicated folder cannot be written to.'), { code: 'EACCES' });
    const opened = await openForSaving(dedicated, { dedicated, trashItem, reuse });
    return { ...opened, notice: `${cannot}, so it opened your “${folderName(opened.root)}” folder instead. Changes are saved there.` };
  }
  const state = await fingerprint(source, contents.files);
  const earlier = reuse ? await earlierCopy(source, dedicated, state) : null;
  const root = earlier ?? await copyInto(dedicated, source, contents, state);
  const store = await new DesktopWorkspaceStore(root, { trashItem }).initialize();
  const notice = earlier
    ? `${cannot}, so it opened your copy “${folderName(root)}” inside ${home}. Changes are saved there.`
    : `${cannot}, so your work was copied to “${folderName(root)}” inside ${home}. Keep editing: changes are saved there. The original was left as it is.`;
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
