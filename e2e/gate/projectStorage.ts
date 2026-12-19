import type { Page } from '@playwright/test';
import { webUrl } from './environment';

/* Projects live in the browser's private file storage, which Playwright's saved
 * storage state leaves out. A probe needs it too, to start where the session is. */

interface Stored { path: string[]; base64: string }

/** A static file of the app's origin: nothing on it reads or writes storage. */
export const idlePath = '/licenses/planegcs.txt';

export async function readProjectStorage(page: Page): Promise<Stored[]> {
  if (!page.url().startsWith(webUrl)) return [];
  return page.evaluate(async () => {
    const files: { path: string[]; base64: string }[] = [];
    // The app can rewrite a file between taking it and reading it, which spoils the copy
    // taken (NotReadableError). Taking it again reads what is there now. A file the app
    // removed in between is no longer stored: null, but only for the recovery copy (once saved). Any other file
    // that goes missing is a lost project file, and says so.
    const read = async (handle: FileSystemFileHandle, path: string[]): Promise<Uint8Array | null> => {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return new Uint8Array(await (await handle.getFile()).arrayBuffer());
        } catch (error) {
          const name = (error as DOMException).name;
          if (name === 'NotFoundError' && path.slice(-2).join('/') === 'recovery/drafts.json') return null;
          if (attempt === 5 || name !== 'NotReadableError') throw error;
          await new Promise((done) => setTimeout(done, 50));
        }
      }
    };
    const walk = async (directory: FileSystemDirectoryHandle, path: string[]): Promise<void> => {
      try {
        for await (const [name, handle] of directory as unknown as AsyncIterable<[string, FileSystemHandle]>) {
          if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, [...path, name]);
          // Chromium lists the swap file of a write still open, and it is gone when the write closes: nothing is stored in it.
          else if (!name.endsWith('.crswap')) {
            const bytes = await read(handle as FileSystemFileHandle, [...path, name]);
            if (!bytes) continue;
            let binary = '';
            for (const byte of bytes) binary += String.fromCharCode(byte);
            files.push({ path: [...path, name], base64: btoa(binary) });
          }
        }
      } catch (error) {
        // The recovery directory the app removed while it was being read is no longer stored either; no other directory is.
        if ((error as DOMException).name !== 'NotFoundError' || path.at(-1) !== 'recovery') throw error;
      }
    };
    await walk(await navigator.storage.getDirectory(), []);
    return files;
  });
}

/** Writes the files before any app page runs, and leaves the page blank again. */
export async function writeProjectStorage(page: Page, files: Stored[]): Promise<void> {
  if (!files.length) return;
  await page.goto(`${webUrl}${idlePath}`);
  await page.evaluate(async (stored) => {
    for (const { path, base64 } of stored) {
      let directory = await navigator.storage.getDirectory();
      for (const name of path.slice(0, -1)) directory = await directory.getDirectoryHandle(name, { create: true });
      const writer = await (await directory.getFileHandle(path.at(-1)!, { create: true })).createWritable();
      await writer.write(Uint8Array.from(atob(base64), character => character.charCodeAt(0)));
      await writer.close();
    }
  }, files);
  await page.goto('about:blank');
}
