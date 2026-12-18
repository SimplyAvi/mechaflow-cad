import { vi } from 'vitest';
import { BrowserProjectDirectory } from '../precision/browserProjectDirectory';
import { browserWorkspace } from '../workspace/workspaceDirectory';

const notFound = () => new DOMException('Not found', 'NotFoundError');

/** An in-memory stand-in for the browser's directory handles, so tests drive the real adapters. */
export function memoryProject() {
  const files = new Map<string, Uint8Array>(), folders = new Set<string>();
  const fileHandle = (path: string) => ({
    path,
    getFile: async () => {
      const bytes = files.get(path)!;
      return { size: bytes.length, arrayBuffer: async () => new Uint8Array(bytes).buffer };
    },
    createWritable: async () => {
      let pending = new Uint8Array();
      return {
        write: async (data: ArrayBuffer) => { pending = new Uint8Array(data.slice(0)); },
        close: async () => { files.set(path, pending); },
        abort: async () => {},
      };
    },
  });
  const exists = (prefix: string) => folders.has(prefix) || [...files.keys()].some(path => path.startsWith(prefix));
  const directory = (prefix: string): unknown => ({
    path: prefix.replace(/\/$/, ''),
    name: 'memory',
    getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
      const next = `${prefix}${name}/`;
      if (options?.create) folders.add(next);
      else if (!exists(next)) throw notFound();
      return directory(next);
    },
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      if (!files.has(prefix + name) && !options?.create) throw notFound();
      // As a browser does: the file is there, empty, before anything is written to it.
      if (!files.has(prefix + name)) files.set(prefix + name, new Uint8Array());
      return fileHandle(prefix + name);
    },
    // As the real handles do: the path from this directory, or null outside it.
    resolve: async (handle: { path: string }) => handle.path === prefix.replace(/\/$/, '') ? []
      : handle.path.startsWith(prefix) ? handle.path.slice(prefix.length).split('/') : null,
    entries: async function* () {
      const names = new Map<string, boolean>();
      for (const path of [...files.keys(), ...folders]) {
        if (!path.startsWith(prefix) || path === prefix) continue;
        const [name, ...rest] = path.slice(prefix.length).split('/');
        names.set(name, names.get(name) || rest.length > 0);
      }
      for (const [name, isFolder] of names) {
        yield [name, isFolder ? Object.assign(directory(`${prefix}${name}/`) as object, { kind: 'directory' }) : Object.assign(fileHandle(prefix + name), { kind: 'file' })];
      }
    },
    removeEntry: async (name: string, options?: { recursive?: boolean }) => {
      if (files.delete(prefix + name)) return;
      const inside = `${prefix}${name}/`;
      if (!exists(inside)) throw notFound();
      const occupied = [...files.keys(), ...folders].some(path => path.startsWith(inside) && path !== inside);
      if (!options?.recursive && occupied) throw new DOMException('Not empty', 'InvalidModificationError');
      folders.delete(inside);
      for (const path of [...files.keys()]) if (path.startsWith(inside)) files.delete(path);
      for (const path of [...folders]) if (path.startsWith(inside)) folders.delete(path);
    },
  });
  // jsdom has no Web Locks; tests run one writer at a time.
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request: async (_name: string, ...rest: unknown[]) => (rest.at(-1) as () => Promise<unknown>)() } }));
  const root = directory('') as FileSystemDirectoryHandle;
  return { files, root, directory: new BrowserProjectDirectory(root), workspace: browserWorkspace(root) };
}

/** Stands the in-memory directory in for the browser's private storage. */
export function stubBrowserStorage() {
  const memory = memoryProject();
  const origin = { getDirectoryHandle: async () => memory.root };
  Object.defineProperty(navigator, 'storage', { configurable: true, value: { getDirectory: async () => origin } });
  return memory;
}
