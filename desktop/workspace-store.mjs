import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { DesktopProjectStore, StoreError } from './project-store.mjs';
import { projectFolder } from '../src/precision/managedPathRules.mjs';

const unsafe = () => { throw new StoreError('unsafe', 'Project storage contains an unsafe directory.'); };
async function realDirectory(target) {
  const stat = await fs.lstat(target);
  if (!stat.isDirectory() || stat.isSymbolicLink()) unsafe();
}

/** Main-process only. A workspace folder and one confined store per project inside it.
 * The renderer names a project by its folder, never by a native path. */
export class DesktopWorkspaceStore {
  #root; #stores = new Map(); #active = true; #trashItem;
  constructor(root, { trashItem } = {}) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw new StoreError('unavailable', 'An explicit workspace folder must be configured.');
    this.#root = path.resolve(root);
    this.#trashItem = trashItem;
  }
  get root() { return this.#root; }
  get name() { return path.basename(this.#root) || this.#root; }
  revoke() {
    this.#active = false;
    for (const store of this.#stores.values()) void store.then(value => value.revoke(), () => {});
  }
  async initialize() {
    await this.#store('', true);
    return this;
  }
  /** Throw when the initialized workspace can be read but not written to. */
  async assertWritable() {
    for (const target of [this.#root, path.join(this.#root, '.mechaflow')]) await fs.access(target, constants.W_OK);
  }
  /** The store of one project folder, or null when it does not exist and `create` is false. */
  async #store(folder, create) {
    try { projectFolder(folder); } catch { throw new StoreError('invalid', 'Invalid project folder.'); }
    if (!this.#active) throw new StoreError('stale', 'Desktop project context expired.');
    const found = this.#stores.get(folder);
    if (found) return found;
    let target = this.#root;
    // Each level is made and checked on its own, so a link cannot lead outside the workspace.
    for (const segment of folder.split('/').filter(Boolean)) {
      target = path.join(target, segment);
      if (create) await fs.mkdir(target, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
      try { await realDirectory(target); }
      catch (error) {
        if (!create && error.code === 'ENOENT') return null;
        throw error;
      }
    }
    // Another request may have opened it meanwhile; its write queue must be the only one.
    let store = this.#stores.get(folder);
    if (!store) {
      store = new DesktopProjectStore(target).initialize();
      this.#stores.set(folder, store);
      store.catch(() => this.#stores.delete(folder));
    }
    return store;
  }
  async read(folder, relative) {
    const store = await this.#store(folder, false);
    return store ? store.read(relative) : null;
  }
  async write(folder, relative, value, previous, authorize) {
    const store = await this.#store(folder, true);
    return store.write(relative, value, previous, authorize);
  }
  async readLayout(folder, relative) {
    const store = await this.#store(folder, false);
    return store ? store.readLayout(relative) : null;
  }
  async writeLayout(folder, relative, value, previous, authorize) {
    const store = await this.#store(folder, true);
    return store.writeLayout(relative, value, previous, authorize);
  }
  async removeLayout(folder, relative, previous, authorize) {
    const store = await this.#store(folder, false);
    if (store) await store.removeLayout(relative, previous, authorize);
  }
  /** The path of a folder under `projects/`, checked to be reached without links, and
   * whether it exists. Its store is closed, as the folder is about to leave. */
  async #leaving(folder) {
    try { projectFolder(folder); } catch { throw new StoreError('invalid', 'Invalid project folder.'); }
    if (!folder) throw new StoreError('invalid', 'The workspace folder itself cannot be moved.');
    if (!this.#active) throw new StoreError('stale', 'Desktop project context expired.');
    await realDirectory(this.#root);
    const [parent, name] = folder.split('/');
    const projects = path.join(this.#root, parent);
    let exists = true;
    try { await realDirectory(projects); await realDirectory(path.join(projects, name)); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      exists = false;
    }
    const opened = this.#stores.get(folder);
    this.#stores.delete(folder);
    if (opened) {
      const store = await opened.catch(() => null);
      await store?.settled();
      store?.revoke();
    }
    return { target: path.join(projects, name), exists };
  }
  /** Rename a project's folder. False, with nothing done, when the new one exists. */
  async move(from, to) {
    try { projectFolder(to); } catch { throw new StoreError('invalid', 'Invalid project folder.'); }
    if (!to) throw new StoreError('invalid', 'Invalid project folder.');
    const source = await this.#leaving(from);
    const target = path.join(this.#root, ...to.split('/'));
    // Renaming onto an empty directory would replace it.
    if (await fs.lstat(target).then(() => true, error => { if (error.code !== 'ENOENT') throw error; return false; })) return false;
    if (source.exists) await fs.rename(source.target, target);
    return true;
  }
  /** Move a project's folder to the system Trash, from where it can be put back. */
  async trash(folder) {
    const { target, exists } = await this.#leaving(folder);
    // Already removed by hand: there is nothing left to move.
    if (!exists) return;
    if (!this.#trashItem) throw new StoreError('trash', 'There is no Trash to move the folder to.');
    try { await this.#trashItem(target); }
    catch { throw new StoreError('trash', 'The folder could not be moved to the Trash.'); }
  }
}
