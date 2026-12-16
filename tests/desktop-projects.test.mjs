// @vitest-environment node
// The workspace over the real main-process storage, with Electron stood in for.
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerProjectIPC } from '../desktop/project-ipc.mjs';
import { saveDocument } from '../src/precision/documentFile';
import { newPart } from '../src/precision/documents';
import { SavedDocuments } from '../src/precision/savedDocuments';
import { Workspace } from '../src/workspace/workspace';
import { openDesktopWorkspace } from '../src/workspace/workspaceDirectory';

const url = 'http://127.0.0.1:64713/';
let temporary, root, trash;

beforeEach(async () => {
  temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mechaflow-desktop-projects-')));
  root = path.join(temporary, 'workspace');
  trash = path.join(temporary, 'Trash');
  await fs.mkdir(root);
  await fs.mkdir(trash);
  vi.stubGlobal('navigator', { locks: { request: (_name, _options, task) => task() } });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(temporary, { recursive: true, force: true });
});

/** What `desktop/preload.cjs` puts on the page, calling the real handler. */
function bridge() {
  let handler;
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: Object.assign(new EventEmitter(), { mainFrame: { url }, isDestroyed: () => false }),
  });
  registerProjectIPC({
    ipcMain: { handle: (_channel, next) => { handler = next; }, removeHandler: () => {} },
    window, desktopUrl: url, workspaceRoot: root, dialog: {},
    trashItem: target => fs.rename(target, path.join(trash, path.basename(target))),
  });
  const invoke = async request => {
    const response = await handler({ sender: window.webContents, senderFrame: window.webContents.mainFrame }, request);
    if (!response.ok) throw Error(response.message);
    return response.value;
  };
  return {
    currentProject: () => invoke({ operation: 'currentProject' }),
    read: (context, project, file) => invoke({ operation: 'read', context, project, path: file }),
    write: (context, project, file, bytes, expected) => invoke({ operation: 'write', context, project, path: file, bytes, expected }),
    moveProject: (context, from, to) => invoke({ operation: 'moveProject', context, from, to }),
    trashProject: (context, project) => invoke({ operation: 'trashProject', context, project }),
    chooseWorkspace: context => invoke({ operation: 'chooseWorkspace', context }),
    importFromDevice: context => invoke({ operation: 'import', context }),
    exportToDevice: (context, filename, bytes) => invoke({ operation: 'export', context, filename, bytes }),
  };
}

const exists = (...segments) => fs.lstat(path.join(...segments)).then(() => true, () => false);

it('renames the folder on disk, deletes to the Trash and restores once it is put back', async () => {
  const workspace = await Workspace.open(await openDesktopWorkspace(bridge()));
  const { id } = await workspace.create('Hand');
  await new SavedDocuments(workspace.project(id)).save(saveDocument(newPart('Palm')), null);
  const palm = async () => (await new SavedDocuments(workspace.project(id)).list()).documents.map(item => item.file.document.name);

  await workspace.rename(id, 'Gripper');
  expect(await exists(root, 'projects/hand')).toBe(false);
  expect(await exists(root, 'projects/gripper/.mechaflow/documents/index.json')).toBe(true);
  expect(await palm()).toEqual(['Palm']);

  await workspace.remove(id);
  expect(await exists(root, 'projects/gripper')).toBe(false);
  expect(await exists(trash, 'gripper/.mechaflow/documents/index.json')).toBe(true);
  expect(workspace.state.deleted).toMatchObject([{ name: 'Gripper', trashed: true }]);

  await expect(workspace.recover(id)).rejects.toThrow('Gripper is not back yet. Move its folder from the Trash to projects/gripper');
  await fs.rename(path.join(trash, 'gripper'), path.join(root, 'projects/gripper'));
  await workspace.recover(id);
  expect(await palm()).toEqual(['Palm']);
});
