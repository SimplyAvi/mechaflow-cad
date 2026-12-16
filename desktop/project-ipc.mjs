import fs from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { boundedBytes, MAX_BYTES, StoreError } from './project-store.mjs';
import { folderName, HeldWorkspace, isDenied, moveToDedicated, openForSaving, unwritableFolder } from './workspace-folder.mjs';
import { assetFilename, digest, projectFolder } from '../src/precision/managedPathRules.mjs';

export const PROJECT_CHANNEL = 'mechaflow:project';
/** Tells the page that its work moved to another folder while it was open. */
export const MOVED_CHANNEL = 'mechaflow:workspace-moved';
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
const codeOf = error => error instanceof StoreError ? error.code : isDenied(error) ? 'permission' : error.code === 'EEXIST' ? 'conflict' : error.code === 'ELOOP' ? 'unsafe' : error instanceof TypeError ? 'invalid' : 'io';
function fields(request, names) {
  if (!request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).some(key => !names.includes(key))) deny('invalid');
}
/** All failures cross IPC as fixed messages, never native paths or Error stacks.
 * `workspaceRoot` is the folder asked for and `dedicatedRoot` the app's own, where the
 * work goes on when the other cannot be written to. `onWorkspaceChosen` is told the
 * folder to reopen next launch. */
export function registerProjectIPC({ ipcMain, dialog, window, workspaceRoot, dedicatedRoot, desktopUrl, trashItem, onWorkspaceChosen = () => {} }) {
  const origin = new URL(desktopUrl).origin;
  const webContents = window.webContents;
  let context = randomUUID(), closed = false;
  /** The folder worked in, which is what an unavailable one is reported as. */
  let chosenRoot = workspaceRoot ?? dedicatedRoot;
  const dedicated = dedicatedRoot ?? chosenRoot;
  /** `held` is what was last seen of the folder's files; `notice` why it is not the
   * folder asked for. */
  let store, held, notice;
  const options = reuse => ({ dedicated, trashItem, reuse });

  /* One thing at a time, so a copy taken of the folder misses no save. */
  let turn = Promise.resolve();
  const inTurn = task => {
    const next = turn.then(task);
    turn = next.catch(() => {});
    return next;
  };
  /** Work in the folder just opened. `remember` is false when the one asked for may
   * be back next time. */
  async function adopt(opened, remember = opened.root !== chosenRoot) {
    if (store !== opened.store) store?.revoke();
    held = await HeldWorkspace.of(opened.root);
    store = opened.store;
    chosenRoot = opened.root;
    notice = opened.notice;
    if (remember) await onWorkspaceChosen(chosenRoot);
  }
  const announce = () => { if (!webContents.isDestroyed()) webContents.send?.(MOVED_CHANNEL, { name: store.name, notice }); };
  /** Carry the work on in the dedicated folder: `locked` cannot be written to, or
   * `lost` is no longer there. */
  async function move({ locked = '', lost = null }) {
    try { await adopt(await moveToDedicated(chosenRoot, { ...options(false), locked, lost, held: held.files })); }
    catch {
      const name = folderName(chosenRoot), own = folderName(dedicated);
      const what = lost === null ? `cannot write to “${name}” or to its own folder “${own}”` : `can no longer find “${name}”, and cannot write to its own folder “${own}”`;
      throw new StoreError('stranded', `MechaFlow ${what}. Your changes are still open: use Download to keep a copy, then allow writing to “${own}” and reopen MechaFlow.`);
    }
    announce();
  }
  /** Make sure the work is in a folder it can be saved in: the one asked for, a copy of
   * it in the dedicated folder, or that folder itself when the other cannot be read. */
  async function settle() {
    if (store) {
      const lost = await held.lost();
      if (lost !== null) return move({ lost });
      const locked = await unwritableFolder(chosenRoot).catch(() => '');
      return locked === null ? undefined : move({ locked });
    }
    const wanted = chosenRoot;
    try { await adopt(await openForSaving(wanted, options(true))); }
    catch (error) {
      if (wanted === dedicated) throw error;
      const opened = await openForSaving(dedicated, options(true));
      opened.notice = `MechaFlow cannot open “${folderName(wanted)}”, so it opened your “${folderName(opened.root)}” folder instead. Changes are saved there.`;
      await adopt(opened, false);
    }
  }
  const isProject = folder => { try { projectFolder(folder); return true; } catch { return false; } };
  /** Run a storage request for `project`. If its folder has gone, or can no longer be
   * written to, carry on in the dedicated folder and run it there, so that nothing is
   * lost. `remember` takes what the request did into what is held. */
  const keeping = (project, run, { writes = true, remember = () => {}, emptying = false } = {}) => inTurn(async () => {
    // A request the store will refuse names no folder to look for.
    const folder = isProject(project) ? project : '';
    // Asked first: a missing folder reads as empty, and a write would make it anew. A
    // project being deleted has nothing to lose by having gone already.
    const gone = await held.lost(emptying ? '' : folder);
    if (gone !== null) await move({ lost: gone });
    else await held.load(folder);
    let value;
    try { value = await run(); }
    catch (error) {
      const code = codeOf(error);
      // It may have gone while the request ran.
      const lost = await held.lost(emptying ? '' : folder);
      if (lost !== null) await move({ lost });
      else {
        if (code !== 'permission' && code !== 'trash') throw error;
        const locked = await unwritableFolder(chosenRoot).catch(() => '');
        // A refused write is proof enough. A refused read, or the Trash, can fail for
        // reasons of its own while everything can still be written.
        if (locked === null && (code === 'trash' || !writes)) throw error;
        await move({ locked: locked ?? '' });
      }
      value = await run();
    }
    remember(value);
    return value;
  });

  let ready = Promise.resolve();
  if (chosenRoot) {
    ready = inTurn(settle);
    // Initialization is eager and prompt-free; failure is surfaced through currentProject.
    ready.catch(() => {});
  }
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
        // One that cannot be written to is copied, and the copy is what opens.
        let opened;
        try { opened = await openForSaving(folder, options(true)); }
        catch (error) {
          const code = codeOf(error);
          const why = code === 'permission' ? `MechaFlow cannot copy it into its own folder “${folderName(dedicated)}”.` : messages[code] ?? messages.io;
          return { ok: false, code, message: `“${folderName(folder)}” was not opened. ${why}` };
        }
        check();
        await inTurn(() => adopt(opened, true));
        ready = Promise.resolve();
        revoke();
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
        // Asked at every load: a folder can turn read-only, or go, after it was chosen.
        // A failure leaves what is open, and the next request says what is wrong.
        await inTurn(settle).catch(() => {});
        check();
        return { ok: true, value: { available: true, context: grant, name: store.name, ...notice && { notice } } };
      }
      await ready; check();
      switch (request.operation) {
        case 'read':
          fields(request, ['operation', 'context', 'project', 'path']);
          value = await keeping(request.project, () => store.read(request.project, request.path),
            { writes: false, remember: bytes => { if (bytes) held.wrote(request.project, request.path, bytes); } }); break;
        case 'write':
          fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected']);
          await keeping(request.project, () => store.write(request.project, request.path, request.bytes, request.expected, check),
            { remember: () => held.wrote(request.project, request.path, request.bytes) }); value = null; break;
        case 'readLayout':
          fields(request, ['operation', 'context', 'project', 'path']);
          value = await keeping(request.project, () => store.readLayout(request.project, request.path),
            { writes: false, remember: bytes => { if (bytes) held.wroteLayout(request.project, request.path, bytes); } }); break;
        case 'writeLayout':
          fields(request, ['operation', 'context', 'project', 'path', 'bytes', 'expected']);
          await keeping(request.project, () => store.writeLayout(request.project, request.path, request.bytes, request.expected, check),
            { remember: () => held.wroteLayout(request.project, request.path, request.bytes) }); value = null; break;
        case 'removeLayout':
          fields(request, ['operation', 'context', 'project', 'path', 'expected']);
          await keeping(request.project, () => store.removeLayout(request.project, request.path, request.expected, check),
            { remember: () => held.removedLayout(request.project, request.path) }); value = null; break;
        case 'moveProject':
          fields(request, ['operation', 'context', 'from', 'to']);
          value = await keeping(request.from, () => store.move(request.from, request.to),
            { remember: moved => { if (moved) held.moved(request.from, request.to); } }); break;
        case 'trashProject':
          fields(request, ['operation', 'context', 'project']);
          await keeping(request.project, () => store.trash(request.project),
            { emptying: true, remember: () => held.dropped(request.project) }); value = null; break;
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
      return { ok: false, code, message: code === 'stranded' ? error.message : messages[code] ?? messages.io };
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

