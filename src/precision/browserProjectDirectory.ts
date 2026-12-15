import { MAX_FILE_BYTES, type ProjectDirectory } from './projectDirectory';
import { projectPath } from './managedPaths';

/** Confined to one directory handle. No absolute path API or server endpoint. */
export class BrowserProjectDirectory implements ProjectDirectory {
  constructor(private readonly root: FileSystemDirectoryHandle) {}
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
      const file = await handle.getFile();
      if (file.size > MAX_FILE_BYTES) throw Error('Project file exceeds 10 MB.');
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return null;
      throw error; // Permission and security errors are not missing-file successes.
    }
  }
  async write(path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void> {
    projectPath(path);
    if (bytes.length > MAX_FILE_BYTES) throw Error('Project file exceeds 10 MB.');
    // Same-origin tabs serialize compare-and-write. Native external editors are not transactional.
    await navigator.locks.request(`mechaflow-project:${this.root.name}:${path}`, async () => {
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
}

/** The browser's private storage for this origin (OPFS): survives reload, needs no
 * picker or server, and is removed if the user clears site data. */
export async function openBrowserProject(): Promise<ProjectDirectory> {
  if (!navigator.storage?.getDirectory || !navigator.locks) throw Error('This browser has no private project storage. Use Download to keep your work.');
  const origin = await navigator.storage.getDirectory();
  return new BrowserProjectDirectory(await origin.getDirectoryHandle('mechaflow-project', { create: true }));
}
