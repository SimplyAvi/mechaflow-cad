import fs from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { boundedBytes, MAX_BYTES, StoreError } from './project-store.mjs';
import { DesktopWorkspaceStore } from './workspace-store.mjs';
import { assetFilename, digest } from '../src/precision/managedPathRules.mjs';

export const PROJECT_CHANNEL = 'mechaflow:project';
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
  io: 'Project storage is unavailable. Check the configured project and filesystem.',
};
function deny(code) { throw new StoreError(code, messages[code]); }
function fields(request, names) {
  if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !names.includes(key))) deny('invalid');
}
/** All failures cross IPC as fixed messages, never native paths or Error stacks.
 * `onWorkspaceChosen` is told the folder the user picked, to reopen it next launch. */
export function registerProjectIPC({ ipcMain, dialog, window, workspaceRoot, desktopUrl, onWorkspaceChosen = () => {} }) {
  const origin = new URL(desktopUrl).origin;
  const webContents = window.webContents;
  let context = randomUUID(), closed = false;
  let store, ready;
  const open = root => {
    ready = (async () => { store = new DesktopWorkspaceStore(root); await store.initialize(); })();
    // Initialization is eager and prompt-free; failure is surfaced through currentProject.
    ready.catch(() => {});
  };
  if (workspaceRoot) open(workspaceRoot);
  else ready = Promise.resolve();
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
      fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected', 'filename', 'sha256']);
      const grant = context;
      const check = () => { authenticate(event); if (grant !== context || (request.operation !== 'currentProject' && request.context !== context)) deny('stale'); };
      check();
      if (!workspaceRoot) {
        if (request.operation === 'currentProject') return { ok: true, value: { available: false, reason: messages.unavailable } };
        deny('unavailable');
      }
      let value;
      if (request.operation === 'chooseWorkspace') {
        // Works even when the current folder cannot be opened, which is when it is needed most.
        fields(request, ['operation', 'context']);
        const selected = await dialog.showOpenDialog(window, { title: 'Open workspace folder', properties: ['openDirectory', 'createDirectory'] });
        check();
        if (selected.canceled || selected.filePaths.length !== 1) return { ok: true, value: false };
        store?.revoke();
        store = undefined;
        open(selected.filePaths[0]);
        revoke();
        await ready;
        await onWorkspaceChosen(selected.filePaths[0]);
        return { ok: true, value: true };
      }
      if (request.operation === 'currentProject') {
        fields(request, ['operation']);
        try { await ready; }
        catch { check(); return { ok: true, value: { available: false, reason: messages.io, context: grant, name: path.basename(workspaceRoot) } }; }
        check();
        return { ok: true, value: { available: true, context: grant, name: store.name } };
      }
      await ready; check();
      switch (request.operation) {
        case 'read':
          fields(request, ['operation', 'context', 'project', 'path']);
          value = await store.read(request.project, request.path); break;
        case 'write':
          fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected']);
          await store.write(request.project, request.path, request.bytes, request.expected, check); value = null; break;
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
          assetFilename(request.filename); const bytes = boundedBytes(request.bytes);
          const selected = await dialog.showSaveDialog(window, { title: 'Export copy to device', defaultPath: request.filename, filters: [{ name: 'Native CAD document', extensions: ['json'] }] });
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
      const code = error instanceof StoreError ? error.code : ['EACCES', 'EPERM'].includes(error.code) ? 'permission' : error.code === 'EEXIST' ? 'conflict' : error.code === 'ELOOP' ? 'unsafe' : error instanceof TypeError ? 'invalid' : 'io';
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

