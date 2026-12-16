import fs from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { boundedBytes, MAX_BYTES, StoreError } from './project-store.mjs';
import { DesktopWorkspaceStore } from './workspace-store.mjs';
import { assetFilename, digest } from '../src/precision/managedPathRules.mjs';

export const PROJECT_CHANNEL = 'mechaflow:project';
/** A copy saved outside the workspace can be a mesh or a sliced file, which run larger than a document. */
const MAX_EXPORT_BYTES = 256 * 1024 * 1024;
const exportKinds = { json: 'Native CAD document', stl: 'STL mesh', '3mf': '3MF model', gcode: 'G-code', zip: 'Quote packet' };
const messages = {
  unavailable: 'Local library unavailable: configure a desktop workspace folder.',
  unauthorized: 'Desktop project request was not authorized.',
  stale: 'Desktop project context expired. Reopen the project.',
  invalid: 'Invalid or oversized managed storage request.',
  unsafe: 'Unsafe project storage entry. Symlinks are not supported.',
  conflict: 'Project changed on disk. Reopen before retrying; original left untouched.',
  immutable: 'Managed objects and revisions are immutable.',
  tampered: 'Selected bytes do not match the expected content hash.',
  permission: 'Project storage permission denied.',
  trash: 'The project folder could not be moved to the Trash.',
  io: 'Project storage is unavailable. Check the configured project and filesystem.',
};
function deny(code) { throw new StoreError(code, messages[code]); }
const codeOf = error => error instanceof StoreError ? error.code : ['EACCES', 'EPERM', 'EROFS'].includes(error.code) ? 'permission' : error.code === 'EEXIST' ? 'conflict' : error.code === 'ELOOP' ? 'unsafe' : error instanceof TypeError ? 'invalid' : 'io';
/** A folder is told to the user by its own name, never by its path. */
const folderName = folder => path.basename(folder) || folder;
function fields(request, names) {
  if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !names.includes(key))) deny('invalid');
}
/** All failures cross IPC as fixed messages, never native paths or Error stacks.
 * `onWorkspaceChosen` is told the folder the user picked, to reopen it next launch. */
export function registerProjectIPC({ ipcMain, dialog, window, workspaceRoot, desktopUrl, trashItem, onWorkspaceChosen = () => {} }) {
  const origin = new URL(desktopUrl).origin;
  const webContents = window.webContents;
  let context = randomUUID(), closed = false;
  let store, ready;
  // The folder asked for, which is what an unavailable one is reported as.
  let chosenRoot = workspaceRoot;
  if (chosenRoot) {
    ready = (async () => { store = new DesktopWorkspaceStore(chosenRoot, { trashItem }); await store.initialize(); })();
    // Initialization is eager and prompt-free; failure is surfaced through currentProject.
    ready.catch(() => {});
  } else ready = Promise.resolve();
  const revoke = () => { context = randomUUID(); };
  const navigating = (_event, _url, _inPlace, isMainFrame) => { if (isMainFrame) revoke(); };
  webContents.on('did-start-navigation', navigating);
  function authenticate(event) {
    if (closed || window.isDestroyed() || webContents.isDestroyed() || event.sender !== webContents || event.senderFrame !== webContents.mainFrame) deny('unauthorized');
    try { if (new URL(event.senderFrame.url).origin !== origin) deny('unauthorized'); }
    catch { deny('unauthorized'); }
  }
  const handler = async (event, request) => {
    try {
      authenticate(event);
      fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected', 'filename', 'sha256', 'from', 'to']);
      const grant = context;
      const check = () => { authenticate(event); if (grant !== context || (request.operation !== 'currentProject' && request.context !== context)) deny('stale'); };
      check();
      if (!chosenRoot) {
        if (request.operation === 'currentProject') return { ok: true, value: { available: false, reason: messages.unavailable } };
        deny('unavailable');
      }
      let value;
      if (request.operation === 'chooseWorkspace') {
        // Works even when the current folder cannot be opened, which is when it is needed most.
        fields(request, ['operation', 'context']);
        // It starts in the current folder, so pressing Open by reflex changes nothing.
        const selected = await dialog.showOpenDialog(window, { title: 'Open workspace folder', defaultPath: chosenRoot, properties: ['openDirectory', 'createDirectory'] });
        check();
        if (selected.canceled || selected.filePaths.length !== 1) return { ok: true, value: false };
        // The user may reach their folder through a link; the store refuses links, so it is
        // resolved here, once. Links inside the workspace are still refused.
        const folder = await fs.realpath(selected.filePaths[0]);
        // Opened before anything is given up: a folder that cannot be used changes nothing.
        const next = new DesktopWorkspaceStore(folder, { trashItem });
        try {
          await next.initialize();
          await next.assertWritable();
        } catch (error) {
          const code = codeOf(error);
          const why = code === 'permission' ? 'MechaFlow cannot write to it.' : messages[code] ?? messages.io;
          return { ok: false, code, message: `“${folderName(folder)}” was not opened. ${why}` };
        }
        check();
        store?.revoke();
        store = next;
        chosenRoot = folder;
        ready = Promise.resolve();
        revoke();
        await onWorkspaceChosen(folder);
        return { ok: true, value: true };
      }
      if (request.operation === 'currentProject') {
        fields(request, ['operation']);
        try { await ready; }
        catch {
          check();
          const name = folderName(chosenRoot);
          const reason = `The workspace folder “${name}” cannot be opened. Choose “Open workspace folder…” in the project switcher.`;
          return { ok: true, value: { available: false, reason, context: grant, name } };
        }
        // Asked at every load: a folder can turn read-only after it was chosen. It stays
        // open to read, and the user decides what to do.
        const writable = await store.assertWritable().then(() => true, () => false);
        check();
        const readOnly = `MechaFlow cannot write to the workspace folder “${store.name}”, so changes may not be saved. Choose another with “Open workspace folder…” in the project switcher, or allow writing to this one and reopen the app.`;
        return { ok: true, value: { available: true, context: grant, name: store.name, ...!writable && { readOnly } } };
      }
      await ready; check();
      switch (request.operation) {
        case 'read':
          fields(request, ['operation', 'context', 'project', 'path']);
          value = await store.read(request.project, request.path); break;
        case 'write':
          fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected']);
          await store.write(request.project, request.path, request.bytes, request.expected, check); value = null; break;
        case 'readLayout':
          fields(request, ['operation', 'context', 'project', 'path']);
          value = await store.readLayout(request.project, request.path); break;
        case 'writeLayout':
          fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected']);
          await store.writeLayout(request.project, request.path, request.bytes, request.expected, check); value = null; break;
        case 'removeLayout':
          fields(request, ['operation', 'context', 'project', 'path', 'expected']);
          await store.removeLayout(request.project, request.path, request.expected, check); value = null; break;
        case 'moveProject':
          fields(request, ['operation', 'context', 'from', 'to']);
          value = await store.move(request.from, request.to); break;
        case 'trashProject':
          fields(request, ['operation', 'context', 'project']);
          await store.trash(request.project); value = null; break;
        case 'import':
        case 'relink': {
          fields(request, request.operation === 'relink' ? ['operation', 'context', 'sha256'] : ['operation', 'context']);
          if (request.operation === 'relink') digest(request.sha256);
          const selected = await dialog.showOpenDialog(window, {
            title: request.operation === 'relink' ? 'Relink exact original from device' : 'Import from device',
            properties: ['openFile'], filters: [{ name: 'Native CAD document', extensions: ['json'] }],
          });
          check();
          if (selected.canceled || selected.filePaths.length !== 1) { value = null; break; }
          const filename = path.basename(selected.filePaths[0]); assetFilename(filename);
          const handle = await fs.open(selected.filePaths[0], constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          let bytes;
          try {
            const stat = await handle.stat();
            if (!stat.isFile() || stat.size > MAX_BYTES) deny('invalid');
            const buffer = Buffer.alloc(MAX_BYTES + 1);
            let size = 0;
            while (size < buffer.length) {
              const result = await handle.read(buffer, size, buffer.length - size, null);
              if (!result.bytesRead) break;
              size += result.bytesRead;
            }
            if (size > MAX_BYTES) deny('invalid');
            bytes = buffer.subarray(0, size);
          } finally { await handle.close(); }
          check();
          if (request.operation === 'relink' && createHash('sha256').update(bytes).digest('hex') !== request.sha256) deny('tampered');
          value = { filename, bytes }; break;
        }
        case 'export': {
          fields(request, ['operation', 'context', 'filename', 'bytes']);
          assetFilename(request.filename);
          if (!(request.bytes instanceof Uint8Array) || request.bytes.byteLength > MAX_EXPORT_BYTES) deny('invalid');
          const bytes = Buffer.from(request.bytes);
          const extension = path.extname(request.filename).slice(1).toLowerCase();
          const kind = Object.hasOwn(exportKinds, extension) ? extension : 'json';
          const selected = await dialog.showSaveDialog(window, { title: 'Export copy to device', defaultPath: request.filename, filters: [{ name: exportKinds[kind], extensions: [kind] }] });
          check();
          if (selected.canceled || !selected.filePath) { value = false; break; }
          // External export is deliberately create-only, never a silent overwrite.
          const handle = await fs.open(selected.filePath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
          try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
          value = true; break;
        }
        default: deny('invalid');
      }
      check(); return { ok: true, value };
    } catch (error) {
      const code = codeOf(error);
      return { ok: false, code, message: messages[code] ?? messages.io };
    }
  };
  ipcMain.handle(PROJECT_CHANNEL, handler);
  const dispose = () => {
    if (closed) return;
    closed = true; revoke(); store?.revoke();
    ipcMain.removeHandler(PROJECT_CHANNEL);
    if (!webContents.isDestroyed()) webContents.removeListener('did-start-navigation', navigating);
  };
  window.once('closed', dispose);
  return { dispose };
}

