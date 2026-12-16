// @vitest-environment node
// The workspace over the real main-process storage, with Electron stood in for.
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerProjectIPC } from '../desktop/project-ipc.mjs';
import { insertItem } from '../src/library/part';
import { syncProject } from '../src/library/projectFiles';
import { saveDocument } from '../src/precision/documentFile';
import { fileStem } from '../src/print/printFile';
import { insertPart, newAssembly, newPart } from '../src/precision/documents';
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
function bridge(dialog = {}, dedicatedRoot) {
  let handler;
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: Object.assign(new EventEmitter(), { mainFrame: { url }, isDestroyed: () => false }),
  });
  registerProjectIPC({
    ipcMain: { handle: (_channel, next) => { handler = next; }, removeHandler: () => {} },
    window, desktopUrl: url, workspaceRoot: root, dedicatedRoot, dialog,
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
    readLayout: (context, project, file) => invoke({ operation: 'readLayout', context, project, path: file }),
    writeLayout: (context, project, file, bytes, expected) => invoke({ operation: 'writeLayout', context, project, path: file, bytes, expected }),
    removeLayout: (context, project, file, expected) => invoke({ operation: 'removeLayout', context, project, path: file, expected }),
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

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('saves a document after the folder stops being writable, in a copy the same page reads back', async () => {
  const dedicatedRoot = path.join(temporary, 'MechaFlow');
  await fs.mkdir(dedicatedRoot);
  const workspace = await Workspace.open(await openDesktopWorkspace(bridge({}, dedicatedRoot)));
  const { id } = await workspace.create('Hand');
  const documents = () => new SavedDocuments(workspace.project(id));
  await documents().save(saveDocument(newPart('Palm')), null);

  execFileSync('chmod', ['-R', 'a-w', root]);
  try {
    await documents().save(saveDocument(newPart('Thumb')), null);
    expect((await documents().list()).documents.map(item => item.file.document.name).sort()).toEqual(['Palm', 'Thumb']);
    expect(await exists(dedicatedRoot, 'workspace copy/projects/hand/.mechaflow/documents/index.json')).toBe(true);
    expect(await fs.readFile(path.join(root, 'projects/hand/.mechaflow/documents/index.json'), 'utf8')).not.toContain('Thumb');
  } finally { execFileSync('chmod', ['-R', 'u+w', root]); }
});

it.each([['the workspace folder', ''], ['the project folder', 'projects/hand']])(
  'saves a document after %s disappears, with the earlier ones', async (_what, gone) => {
    const dedicatedRoot = path.join(temporary, 'MechaFlow');
    await fs.mkdir(dedicatedRoot);
    const workspace = await Workspace.open(await openDesktopWorkspace(bridge({}, dedicatedRoot)));
    const { id } = await workspace.create('Hand');
    const documents = () => new SavedDocuments(workspace.project(id));
    await documents().save(saveDocument(newPart('Palm')), null);

    await fs.rm(path.join(root, gone), { recursive: true });
    await documents().save(saveDocument(newPart('Thumb')), null);
    expect((await documents().list()).documents.map(item => item.file.document.name).sort()).toEqual(['Palm', 'Thumb']);
    expect(await exists(dedicatedRoot, 'workspace copy/projects/hand/.mechaflow/documents/index.json')).toBe(true);
  });

it('files the project on disk by assembly, and writes nowhere else', async () => {
  const workspace = await Workspace.open(await openDesktopWorkspace(bridge()));
  const { id } = await workspace.create('Hand');
  const directory = workspace.project(id);
  const palm = insertItem(insertPart(newAssembly('Grip'), box('Palm')), 'iso4762-m5x16-8.8');
  await new SavedDocuments(directory).save(saveDocument(palm), null);
  await syncProject(id, directory);

  const folder = path.join(root, 'projects/hand');
  expect(await exists(folder, 'assemblies/grip/assembly.mfassembly.json')).toBe(true);
  expect(await exists(folder, 'assemblies/grip/parts/palm/part.mfpart.json')).toBe(true);
  expect(await exists(folder, 'library-references.json')).toBe(true);

  const layout = directory.layout;
  const bytes = new TextEncoder().encode('{}');
  for (const file of ['../escape.json', 'project.mfproject.json', '.mechaflow/documents/index.json', 'assemblies/grip/notes.txt']) {
    await expect(layout.write(file, bytes, null)).rejects.toThrow();
  }
  // A file that changed since it was read is left alone.
  const file = 'assemblies/grip/parts/palm/part.mfpart.json';
  const read = await layout.read(file);
  await fs.writeFile(path.join(folder, file), 'my notes');
  await expect(layout.write(file, bytes, read)).rejects.toThrow(/changed on disk/);
  await expect(layout.remove(file, read)).rejects.toThrow(/changed on disk/);
  expect(await fs.readFile(path.join(folder, file), 'utf8')).toBe('my notes');

  // A link is never followed out of the project.
  await fs.symlink(trash, path.join(folder, 'parts'));
  await expect(layout.write('parts/palm/part.mfpart.json', bytes, null)).rejects.toThrow();
  expect(await fs.readdir(trash)).toEqual([]);

  // Removing keeps any folder that still holds the user's own file.
  await fs.writeFile(path.join(folder, 'assemblies/grip/todo.md'), 'mine');
  const assembly = 'assemblies/grip/assembly.mfassembly.json';
  await layout.remove(assembly, await layout.read(assembly));
  expect(await exists(folder, assembly)).toBe(false);
  expect(await exists(folder, 'assemblies/grip/todo.md')).toBe(true);
});

function box(name) {
  const part = newPart(name);
  part.features = [{ id: `${part.id}:box`, kind: 'imported-primitive', name: 'Block', primitive: { kind: 'box', size: [20, 20, 10] }, metadata: {} }];
  part.body = { id: `${part.id}:body`, featureId: `${part.id}:box`, color: '#8899aa' };
  return part;
}

it('saves a printable mesh where the user says, under a name any part can have, and never over a file', async () => {
  const asked = [];
  const desktop = bridge({ showSaveDialog: async (_window, options) => {
    asked.push(options);
    return { canceled: false, filePath: path.join(temporary, options.defaultPath) };
  } });
  const { context } = await desktop.currentProject();
  const bytes = new Uint8Array([80, 75, 3, 4]);
  const names = ['Palm / left (v2) .', 'con', 'Ünï·cödé ✓', 'x'.repeat(300)];
  for (const [index, name] of names.entries()) {
    const file = `${fileStem(name)}.${index % 2 ? 'stl' : '3mf'}`;
    expect(await desktop.exportToDevice(context, file, bytes)).toBe(true);
    expect(new Uint8Array(await fs.readFile(path.join(temporary, file)))).toEqual(bytes);
  }
  expect(asked.map(options => options.filters[0])).toEqual([
    { name: '3MF model', extensions: ['3mf'] }, { name: 'STL mesh', extensions: ['stl'] },
    { name: '3MF model', extensions: ['3mf'] }, { name: 'STL mesh', extensions: ['stl'] },
  ]);
  await expect(desktop.exportToDevice(context, asked[0].defaultPath, bytes)).rejects.toThrow();
  await expect(desktop.exportToDevice(context, '../outside.stl', bytes)).rejects.toThrow();

  // A quote packet is a ZIP, however long the name of what it is for.
  const packet = `quote-${fileStem('y'.repeat(300))}.zip`;
  expect(await desktop.exportToDevice(context, packet, bytes)).toBe(true);
  expect(asked.at(-1).filters[0]).toEqual({ name: 'Quote packet', extensions: ['zip'] });
});
