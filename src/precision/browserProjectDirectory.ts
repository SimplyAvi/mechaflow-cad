import { MAX_FILE_BYTES, type LayoutDirectory, type ProjectDirectory } from './projectDirectory';
import { layoutPath, projectPath } from './managedPaths';

const READ_ATTEMPTS = 3;

/** What `use` makes of the file `handle` holds now. Chromium refuses to read a file taken before the file was written
 * again (NotReadableError), and reads take no lock, so any write of this origin can land in between; a write replaces
 * the file whole, so taking the file again reads all of that write. Refused on every try, it is reported like any
 * other read error. */
export async function readTaken<T>(handle: FileSystemFileHandle, use: (file: File) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await use(await handle.getFile());
    } catch (error) {
      if (attempt === READ_ATTEMPTS || !(error instanceof DOMException && error.name === 'NotReadableError')) throw error;
    }
  }
}

/** Confined to one directory handle. No absolute path API or server endpoint. */
export class BrowserProjectDirectory implements ProjectDirectory {
  /** `scope` tells apart directories that share a name, for the write lock. */
  constructor(private readonly root: FileSystemDirectoryHandle, private readonly scope = root.name) {}
  private async parent(path: string, create: boolean): Promise<{ directory: FileSystemDirectoryHandle; name: string }> {
    projectPath(path);
    const components = path.split('/'), name = components.pop()!;
    let directory = this.root;
    for (const component of components) directory = await directory.getDirectoryHandle(component, { create });
    const relative = await this.root.resolve(directory);
    if (!relative || relative.join('/') !== components.join('/')) throw Error('Directory is outside the granted project capability.');
    return { directory, name };
  }
  async read(path: string): Promise<Uint8Array | null> {
    try {
      const { directory, name } = await this.parent(path, false);
      const handle = await directory.getFileHandle(name);
      const relative = await this.root.resolve(handle);
      if (!relative || relative.join('/') !== path) throw Error('File is outside the granted project capability.');
      return await readTaken(handle, async file => {
        if (file.size > MAX_FILE_BYTES) throw Error('Project file exceeds 10 MB.');
        // A browser makes the file when the writer opens and fills it when the writer closes, so a page that went away
        // in between (a reload right after Save) leaves it empty. No project file is empty by design: this one was never
        // written, and reading it so lets the next write take its place instead of refusing it as changed on disk.
        if (file.size === 0) return null;
        return new Uint8Array(await file.arrayBuffer());
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return null;
      throw error; // Permission and security errors are not missing-file successes.
    }
  }
  async write(path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void> {
    projectPath(path);
    if (bytes.length > MAX_FILE_BYTES) throw Error('Project file exceeds 10 MB.');
    // Same-origin tabs serialize compare-and-write. Native external editors are not transactional.
    await navigator.locks.request(`mechaflow-project:${this.scope}:${path}`, async () => {
      const current = await this.read(path);
      if ((expected === null) !== (current === null) || (expected && current && (expected.length !== current.length || expected.some((v, i) => v !== current[i])))) throw Error('Project changed on disk. Reopen before retrying; no overwrite performed.');
      const { directory, name } = await this.parent(path, true);
      const handle = await directory.getFileHandle(name, { create: true });
      const relative = await this.root.resolve(handle);
      if (!relative || relative.join('/') !== path) throw Error('Write target is outside the granted project capability.');
      const writer = await handle.createWritable();
      try { await writer.write(new Uint8Array(bytes).buffer); await writer.close(); }
      catch (error) { await writer.abort().catch(() => {}); throw error; }
    });
  }
  private async remove(path: string, expected: Uint8Array): Promise<void> {
    await navigator.locks.request(`mechaflow-project:${this.scope}:${path}`, async () => {
      const current = await this.read(path);
      if (!current || expected.length !== current.length || expected.some((v, i) => v !== current[i])) throw Error('Project changed on disk. Reopen before retrying; nothing removed.');
      const components = path.split('/');
      const folders = [this.root];
      for (const component of components.slice(0, -1)) folders.push(await folders.at(-1)!.getDirectoryHandle(component));
      await folders.at(-1)!.removeEntry(components.at(-1)!);
      // Only empty folders go; one holding anything else refuses.
      for (let depth = folders.length - 1; depth > 0; depth--) {
        try { await folders[depth - 1].removeEntry(components[depth - 1]); }
        catch { break; }
      }
    });
  }
  /** The browser keeps the layout in the same directory, under its own names. */
  readonly layout: LayoutDirectory = {
    read: async path => { layoutPath(path); return this.read(path); },
    write: async (path, bytes, expected) => { layoutPath(path); await this.write(path, bytes, expected); },
    remove: async (path, expected) => { layoutPath(path); await this.remove(path, expected); },
  };
}
