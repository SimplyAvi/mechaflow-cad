import fs from 'node:fs/promises';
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
  #root; #stores = new Map(); #active = true;
  constructor(root) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw new StoreError('unavailable', 'An explicit workspace folder must be configured.');
    this.#root = path.resolve(root);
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
}
