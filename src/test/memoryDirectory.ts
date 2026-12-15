import { vi } from 'vitest';
import { BrowserProjectDirectory } from '../precision/browserProjectDirectory';

const notFound = () => new DOMException('Not found', 'NotFoundError');

/** An in-memory stand-in for the browser's directory handles, so tests drive the real adapter. */
export function memoryProject() {
  const files = new Map<string, Uint8Array>();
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
  const directory = (prefix: string): unknown => ({
    path: prefix.replace(/\/$/, ''),
    name: 'memory',
    getDirectoryHandle: async (name: string) => directory(`${prefix}${name}/`),
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      if (!files.has(prefix + name) && !options?.create) throw notFound();
      return fileHandle(prefix + name);
    },
    resolve: async (handle: { path: string }) => handle.path ? handle.path.split('/') : [],
  });
  // jsdom has no Web Locks; tests run one writer at a time.
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request: async (_name: string, run: () => Promise<void>) => run() } }));
  return { files, directory: new BrowserProjectDirectory(directory('') as FileSystemDirectoryHandle) };
}
