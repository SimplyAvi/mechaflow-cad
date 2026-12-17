import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { projectPath, digest, layoutPath } from '../src/precision/managedPathRules.mjs';

export const MAX_BYTES = 10 * 1024 * 1024;
const internalName = '.mechaflow';
const same = (a, b) => a === null ? b === null : b !== null && Buffer.from(a).equals(b);
const identity = stat => `${stat.dev}:${stat.ino}`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export class StoreError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const refuse = (code, message) => { throw new StoreError(code, message); };
export function boundedBytes(value) {
  if (!(value instanceof Uint8Array) || value.byteLength > MAX_BYTES) refuse('invalid', 'Expected at most 10 MB of bytes.');
  return Buffer.from(value);
}
function role(relative) {
  projectPath(relative);
  // One project's manifest, document heads and cockpit design, and in a workspace's
  // root the index of its projects.
  // The root also holds the index of the user's own library, their printer and machine profiles and their shops.
  // A project's root also holds what it needs of those shops, and the recovery copies of its unsaved work.
  if (['project.mfproject.json', 'workspace.mfworkspace.json', 'documents/index.json', 'cockpit/session.json', 'library/index.json', 'layout/index.json', 'profiles/machines.json', 'shops/directory.json', 'sourcing/plan.json', 'recovery/drafts.json'].includes(relative)) return 'mutable';
  const parts = relative.split('/');
  if (['library', 'dependencies'].includes(parts[0]) && parts.length >= 3) return 'asset';
  if (parts[0] === 'documents' && parts.length === 2 && /\.mf(part|assembly)\.json$/.test(parts[1])) return 'mutable';
  if (parts[0] === 'versions' && parts.length === 3 && /\.mf(part|assembly)\.json$/.test(parts[2])) return 'immutable';
  if (relative === 'references/index.json') return 'mutable';
  // Files the user attached to a reference, addressed by content like other assets.
  if (parts[0] === 'references' && parts[1] === 'files' && parts.length === 4) return 'asset';
  refuse('invalid', 'Path is not an allowed managed document role.');
}
async function directory(target) {
  const stat = await fs.lstat(target);
  if (!stat.isDirectory() || stat.isSymbolicLink()) refuse('unsafe', 'Project storage contains an unsafe directory.');
  return stat;
}
async function ancestors(target) {
  const parsed = path.parse(target);
  let current = parsed.root;
  for (const segment of target.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment); await directory(current);
  }
}
/** Main-process only. No fallback root and no renderer-supplied absolute path. */
export class DesktopProjectStore {
  #root; #internal; #rootId; #internalId; #active = true; #queue = Promise.resolve();
  constructor(root) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) refuse('unavailable', 'An explicit desktop project must be configured.');
    this.#root = path.resolve(root); this.#internal = path.join(this.#root, internalName);
  }
  revoke() { this.#active = false; }
  /** Once the writes already asked for have finished. */
  async settled() { await this.#queue; }
  async initialize() {
    await ancestors(this.#root);
    this.#rootId = identity(await directory(this.#root));
    await fs.mkdir(this.#internal, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    this.#internalId = identity(await directory(this.#internal));
    for (const name of ['library', 'dependencies', 'documents', 'previews', 'versions', 'cache', 'staging']) {
      await this.#check();
      const target = path.join(this.#internal, name);
      await fs.mkdir(target, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
      await directory(target);
    }
    return this;
  }
  async #check() {
    if (!this.#active) refuse('stale', 'Desktop project context expired.');
    await ancestors(this.#root);
    if (identity(await directory(this.#root)) !== this.#rootId || identity(await directory(this.#internal)) !== this.#internalId) refuse('stale', 'Desktop project storage changed. Reopen the project.');
  }
  async #target(relative, create = false) {
    role(relative); await this.#check();
    const parts = relative.split('/'), name = parts.pop();
    let parent = this.#internal;
    for (const part of parts) {
      parent = path.join(parent, part);
      if (create) await fs.mkdir(parent, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
      await directory(parent);
    }
    return path.join(parent, name);
  }
  async read(relative) {
    role(relative);
    let handle;
    try {
      const target = await this.#target(relative);
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink()) refuse('unsafe', 'Managed file is not a regular file.');
      handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const opened = await handle.stat();
      if (!opened.isFile() || identity(opened) !== identity(stat)) refuse('unsafe', 'Managed file changed during open.');
      if (opened.size > MAX_BYTES) refuse('invalid', 'Managed file exceeds 10 MB.');
      const bytes = Buffer.alloc(MAX_BYTES + 1);
      let size = 0;
      while (size < bytes.length) {
        const next = await handle.read(bytes, size, bytes.length - size, null);
        if (!next.bytesRead) break;
        size += next.bytesRead;
      }
      if (size > MAX_BYTES) refuse('invalid', 'Managed file exceeds 10 MB.');
      await this.#check();
      return bytes.subarray(0, size);
    } catch (error) {
      // A missing/stale root is never a missing asset success.
      await this.#check();
      if (error.code === 'ENOENT') return null;
      throw error;
    } finally { await handle?.close(); }
  }
  async write(relative, value, previous, authorize = () => {}) {
    const kind = role(relative), bytes = boundedBytes(value), expected = previous === null ? null : boundedBytes(previous);
    if (kind !== 'mutable' && expected !== null) refuse('immutable', 'Managed objects and revisions are immutable.');
    if (kind === 'asset') {
      // <root>/<sha256>/<filename>, where the root is library, dependencies or references/files.
      const parts = relative.split('/'), address = parts.at(-2);
      if (parts.length !== (parts[0] === 'references' ? 4 : 3)) refuse('invalid', 'New objects require a content-addressed path.');
      digest(address);
      if (hash(bytes) !== address) refuse('tampered', 'Object bytes disagree with their content address.');
    }
    const operation = this.#queue.then(async () => {
      authorize(); await this.#check();
      if (!same(expected, await this.read(relative))) refuse('conflict', 'Project changed on disk. Reopen before retrying.');
      const target = await this.#target(relative, true);
      await directory(path.join(this.#internal, 'staging'));
      const staging = path.join(this.#internal, 'staging', randomUUID());
      let handle;
      try {
        handle = await fs.open(staging, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        await handle.writeFile(bytes); await handle.sync(); await handle.close(); handle = null;
        await this.#target(relative);
        if (!same(expected, await this.read(relative))) refuse('conflict', 'Project changed on disk. Reopen before retrying.');
        await this.#check(); authorize();
        if (expected === null) {
          // Atomic no-clobber publication, unlike rename over a concurrent creator.
          await fs.link(staging, target).catch(error => {
            if (error.code === 'EEXIST') refuse('conflict', 'Destination was concurrently created; left untouched.');
            throw error;
          });
        } else await fs.rename(staging, target);
      } finally {
        await handle?.close();
        await fs.unlink(staging).catch(error => { if (error.code !== 'ENOENT') throw error; });
      }
    });
    this.#queue = operation.catch(() => {});
    return operation;
  }

  /* The visible folder layout, beside `.mechaflow/`. Only the files a layout can name
   * are reachable, never through a link, and nothing the user changed is replaced
   * unless the caller has just read it. */
  async #layoutTarget(relative, create = false) {
    layoutPath(relative); await this.#check();
    const parts = relative.split('/'), name = parts.pop();
    let parent = this.#root;
    for (const part of parts) {
      parent = path.join(parent, part);
      if (create) await fs.mkdir(parent).catch(error => { if (error.code !== 'EEXIST') throw error; });
      await directory(parent);
    }
    return path.join(parent, name);
  }
  async readLayout(relative) {
    let handle;
    try {
      const target = await this.#layoutTarget(relative);
      const stat = await fs.lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink()) refuse('unsafe', 'Layout file is not a regular file.');
      handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      if ((await handle.stat()).size > MAX_BYTES) refuse('invalid', 'Layout file exceeds 10 MB.');
      return await handle.readFile();
    } catch (error) {
      await this.#check();
      if (error.code === 'ENOENT') return null;
      throw error;
    } finally { await handle?.close(); }
  }
  async writeLayout(relative, value, previous, authorize = () => {}) {
    layoutPath(relative);
    const bytes = boundedBytes(value), expected = previous === null ? null : boundedBytes(previous);
    const operation = this.#queue.then(async () => {
      authorize(); await this.#check();
      if (!same(expected, await this.readLayout(relative))) refuse('conflict', 'Project changed on disk. Reopen before retrying.');
      const target = await this.#layoutTarget(relative, true);
      const staging = path.join(this.#internal, 'staging', randomUUID());
      let handle;
      try {
        handle = await fs.open(staging, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
        await handle.writeFile(bytes); await handle.sync(); await handle.close(); handle = null;
        await this.#check(); authorize();
        if (expected === null) {
          await fs.link(staging, target).catch(error => {
            if (error.code === 'EEXIST') refuse('conflict', 'Destination was concurrently created; left untouched.');
            throw error;
          });
        } else await fs.rename(staging, target);
      } finally {
        await handle?.close();
        await fs.unlink(staging).catch(error => { if (error.code !== 'ENOENT') throw error; });
      }
    });
    this.#queue = operation.catch(() => {});
    return operation;
  }
  /** Remove a file the app wrote, and any folder that leaves empty. */
  async removeLayout(relative, previous, authorize = () => {}) {
    layoutPath(relative);
    const expected = boundedBytes(previous);
    const operation = this.#queue.then(async () => {
      authorize(); await this.#check();
      if (!same(expected, await this.readLayout(relative))) refuse('conflict', 'Project changed on disk. Reopen before retrying.');
      await fs.unlink(await this.#layoutTarget(relative));
      const parts = relative.split('/').slice(0, -1);
      // `rmdir` refuses a folder with anything in it, so the user's own files keep theirs.
      while (parts.length) {
        try { await fs.rmdir(path.join(this.#root, ...parts)); }
        catch (error) { if (['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(error.code)) break; throw error; }
        parts.pop();
      }
    });
    this.#queue = operation.catch(() => {});
    return operation;
  }
}
