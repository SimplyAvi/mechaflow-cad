// @vitest-environment node
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_CHANNEL, registerProjectIPC } from '../desktop/project-ipc.mjs';
import { DesktopWorkspaceStore } from '../desktop/workspace-store.mjs';

const url = 'http://127.0.0.1:64712/';
const bytes = text => new TextEncoder().encode(text);
let temporary, root;

beforeEach(async () => {
  temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mechaflow-workspace-')));
  root = path.join(temporary, 'workspace');
  await fs.mkdir(root);
});
afterEach(() => fs.rm(temporary, { recursive: true, force: true }));

describe('desktop workspace folder', () => {
  it('stores each project in its own folder, with the root for the index', async () => {
    const store = await new DesktopWorkspaceStore(root).initialize();
    await store.write('', 'workspace.mfworkspace.json', bytes('index'), null);
    await store.write('projects/arm', 'documents/index.json', bytes('arm heads'), null);
    await store.write('projects/hand', 'documents/index.json', bytes('hand heads'), null);
    await store.write('projects/hand', 'cockpit/session.json', bytes('hand design'), null);

    expect(await fs.readFile(path.join(root, '.mechaflow', 'workspace.mfworkspace.json'), 'utf8')).toBe('index');
    expect(await fs.readFile(path.join(root, 'projects/arm/.mechaflow/documents/index.json'), 'utf8')).toBe('arm heads');
    expect(String(await store.read('projects/hand', 'documents/index.json'))).toBe('hand heads');
    expect(await store.read('projects/arm', 'cockpit/session.json')).toBeNull();
  });

  it('keeps the shop directory and each project’s sourcing choices, and no other file beside them', async () => {
    const store = await new DesktopWorkspaceStore(root).initialize();
    await store.write('', 'shops/directory.json', bytes('shops'), null);
    await store.write('', 'shops/directory.json', bytes('more shops'), bytes('shops'));
    await store.write('projects/arm', 'sourcing/plan.json', bytes('plan'), null);
    expect(String(await store.read('', 'shops/directory.json'))).toBe('more shops');
    expect(await fs.readFile(path.join(root, 'projects/arm/.mechaflow/sourcing/plan.json'), 'utf8')).toBe('plan');
    await expect(store.write('', 'shops/other.json', bytes('x'), null)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('creates nothing when a missing project is read', async () => {
    const store = await new DesktopWorkspaceStore(root).initialize();
    expect(await store.read('projects/ghost', 'project.mfproject.json')).toBeNull();
    await expect(fs.stat(path.join(root, 'projects'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['..', '../x', 'projects/..', 'projects/a/b', '/etc', 'projects/A', 'other/arm', 7])('refuses the project folder %s', async folder => {
    const store = await new DesktopWorkspaceStore(root).initialize();
    await expect(store.write(folder, 'project.mfproject.json', bytes('x'), null)).rejects.toMatchObject({ code: 'invalid' });
  });

  it.each(['projects', 'projects/arm'])('refuses a link at %s that leads outside the workspace', async linked => {
    const outside = path.join(temporary, 'outside');
    await fs.mkdir(outside);
    await fs.mkdir(path.dirname(path.join(root, linked)), { recursive: true });
    await fs.symlink(outside, path.join(root, linked));
    const store = await new DesktopWorkspaceStore(root).initialize();
    await expect(store.write('projects/arm', 'project.mfproject.json', bytes('x'), null)).rejects.toMatchObject({ code: 'unsafe' });
    await expect(store.read('projects/arm', 'project.mfproject.json')).rejects.toMatchObject({ code: 'unsafe' });
    expect(await fs.readdir(outside)).toEqual([]);
  });
});

describe('renaming and deleting on disk', () => {
  const exists = target => fs.lstat(target).then(() => true, () => false);
  const withArm = async options => {
    const store = await new DesktopWorkspaceStore(root, options).initialize();
    await store.write('projects/arm', 'documents/index.json', bytes('arm heads'), null);
    return store;
  };

  it('renames the folder and serves the files under the new name only', async () => {
    const store = await withArm();
    expect(await store.move('projects/arm', 'projects/crane')).toBe(true);
    expect(await exists(path.join(root, 'projects/arm'))).toBe(false);
    expect(String(await store.read('projects/crane', 'documents/index.json'))).toBe('arm heads');
    expect(await store.read('projects/arm', 'documents/index.json')).toBeNull();
  });

  it('never renames onto a folder that exists, even an empty one', async () => {
    const store = await withArm();
    await fs.mkdir(path.join(root, 'projects/crane'));
    expect(await store.move('projects/arm', 'projects/crane')).toBe(false);
    expect(String(await store.read('projects/arm', 'documents/index.json'))).toBe('arm heads');
    expect(await fs.readdir(path.join(root, 'projects/crane'))).toEqual([]);
  });

  it.each([['', 'projects/x'], ['projects/arm', ''], ['projects/arm', 'projects/../../x'], ['projects/arm', '/tmp/x']])(
    'refuses to move %s to %s', async (from, to) => {
      const store = await withArm();
      await expect(store.move(from, to)).rejects.toMatchObject({ code: 'invalid' });
    });

  it('moves nothing through a link that leads outside the workspace', async () => {
    const outside = path.join(temporary, 'outside');
    await fs.mkdir(outside);
    await fs.mkdir(path.join(root, 'projects'));
    await fs.symlink(outside, path.join(root, 'projects/linked'));
    const trashed = [];
    const store = await new DesktopWorkspaceStore(root, { trashItem: async target => trashed.push(target) }).initialize();
    await expect(store.move('projects/linked', 'projects/taken')).rejects.toMatchObject({ code: 'unsafe' });
    await expect(store.trash('projects/linked')).rejects.toMatchObject({ code: 'unsafe' });
    expect(trashed).toEqual([]);
  });

  it('hands the whole folder to the Trash and never the workspace itself', async () => {
    const trash = path.join(temporary, 'Trash');
    await fs.mkdir(trash);
    const store = await withArm({ trashItem: target => fs.rename(target, path.join(trash, path.basename(target))) });
    await expect(store.trash('')).rejects.toMatchObject({ code: 'invalid' });
    await store.trash('projects/arm');
    expect(await exists(path.join(root, 'projects/arm'))).toBe(false);
    expect(await fs.readFile(path.join(trash, 'arm/.mechaflow/documents/index.json'), 'utf8')).toBe('arm heads');
    // Already removed by hand.
    await expect(store.trash('projects/arm')).resolves.toBeUndefined();
  });

  it.each([['there is no Trash', undefined], ['the system refuses', async () => { throw Error(`no ${os.tmpdir()}`); }]])(
    'keeps the folder when %s', async (_case, trashItem) => {
      const store = await withArm({ trashItem });
      await expect(store.trash('projects/arm')).rejects.toMatchObject({ code: 'trash', message: expect.not.stringContaining(os.tmpdir()) });
      expect(await exists(path.join(root, 'projects/arm/.mechaflow/documents/index.json'))).toBe(true);
    });
});

function bridge(options) {
  let handler;
  const window = new EventEmitter();
  window.isDestroyed = () => false;
  window.webContents = Object.assign(new EventEmitter(), { mainFrame: { url }, isDestroyed: () => false });
  registerProjectIPC({
    ipcMain: { handle: (_channel, next) => { handler = next; }, removeHandler: () => {} },
    window, desktopUrl: url, ...options,
  });
  const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame };
  return request => handler(event, request);
}

describe('desktop workspace bridge', () => {
  it('names the folder without giving away its path, and switches to one the user picks', async () => {
    const other = path.join(temporary, 'other');
    await fs.mkdir(other);
    const chosen = [];
    const call = bridge({
      workspaceRoot: root, onWorkspaceChosen: folder => chosen.push(folder),
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [other] }) },
    });
    const first = (await call({ operation: 'currentProject' })).value;
    expect(first).toEqual({ available: true, context: expect.any(String), name: 'workspace' });
    expect(PROJECT_CHANNEL).toBe('mechaflow:project');

    expect(await call({ operation: 'chooseWorkspace', context: first.context })).toEqual({ ok: true, value: true });
    expect(chosen).toEqual([other]);
    const second = (await call({ operation: 'currentProject' })).value;
    expect(second.name).toBe('other');
    // Nothing read under the old folder's grant reaches the new one.
    expect(await call({ operation: 'read', context: first.context, project: '', path: 'project.mfproject.json' })).toMatchObject({ ok: false, code: 'stale' });
    expect(await call({ operation: 'read', context: second.context, project: '', path: 'project.mfproject.json' })).toEqual({ ok: true, value: null });
  });

  it('opens a folder the user reaches through a link, and remembers the real one', async () => {
    const real = path.join(temporary, 'real');
    await fs.mkdir(real);
    await fs.symlink(real, path.join(temporary, 'shortcut'));
    const chosen = [];
    const call = bridge({
      workspaceRoot: root, onWorkspaceChosen: folder => chosen.push(folder),
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [path.join(temporary, 'shortcut')] }) },
    });
    const { context } = (await call({ operation: 'currentProject' })).value;
    expect(await call({ operation: 'chooseWorkspace', context })).toEqual({ ok: true, value: true });
    expect(chosen).toEqual([real]);
    expect((await call({ operation: 'currentProject' })).value).toMatchObject({ available: true, name: 'real' });
  });

  it('stays in the current folder when the chosen one cannot be used', async () => {
    const unusable = path.join(temporary, 'unusable');
    await fs.mkdir(unusable);
    await fs.symlink(root, path.join(unusable, '.mechaflow'));
    const chosen = [];
    const call = bridge({
      workspaceRoot: root, onWorkspaceChosen: folder => chosen.push(folder),
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [unusable] }) },
    });
    const { context } = (await call({ operation: 'currentProject' })).value;
    expect(await call({ operation: 'chooseWorkspace', context })).toMatchObject({ ok: false, code: 'unsafe' });
    expect(chosen).toEqual([]);
    expect(await call({ operation: 'read', context, project: '', path: 'project.mfproject.json' })).toEqual({ ok: true, value: null });
  });

  it('starts the folder dialog in the current folder', async () => {
    const asked = [];
    const call = bridge({ workspaceRoot: root, dialog: { showOpenDialog: async (_window, options) => { asked.push(options); return { canceled: true, filePaths: [] }; } } });
    const { context } = (await call({ operation: 'currentProject' })).value;
    expect(await call({ operation: 'chooseWorkspace', context })).toEqual({ ok: true, value: false });
    expect(asked).toEqual([expect.objectContaining({ defaultPath: root, properties: ['openDirectory', 'createDirectory'] })]);
  });

  // Permission bits do not stop the superuser, and Windows has none.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0).each([
    ['an empty folder', false], ['a folder that already holds a workspace', true],
  ])('refuses %s that cannot be written to, naming it', async (_what, holdsWorkspace) => {
    const locked = path.join(temporary, 'locked');
    await fs.mkdir(locked);
    if (holdsWorkspace) await new DesktopWorkspaceStore(locked).initialize();
    await fs.chmod(locked, 0o500);
    const chosen = [];
    const call = bridge({
      workspaceRoot: root, onWorkspaceChosen: folder => chosen.push(folder),
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [locked] }) },
    });
    const { context } = (await call({ operation: 'currentProject' })).value;
    try {
      expect(await call({ operation: 'chooseWorkspace', context })).toEqual({ ok: false, code: 'permission', message: '“locked” was not opened. MechaFlow cannot write to it.' });
    } finally { await fs.chmod(locked, 0o700); }
    expect(chosen).toEqual([]);
    expect((await call({ operation: 'currentProject' })).value).toMatchObject({ available: true, name: 'workspace', context });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('opens a folder that has turned read-only, and says so', async () => {
    await new DesktopWorkspaceStore(root).initialize();
    const call = bridge({ workspaceRoot: root });
    expect((await call({ operation: 'currentProject' })).value).not.toHaveProperty('readOnly');
    await fs.chmod(root, 0o500);
    try {
      // Asked again, as the next launch does.
      const info = (await call({ operation: 'currentProject' })).value;
      expect(info).toMatchObject({ available: true, name: 'workspace' });
      expect(info.readOnly).toContain('cannot write to the workspace folder “workspace”');
      expect(info.readOnly).toContain('Open workspace folder…');
      expect(info.readOnly).not.toContain(temporary);
    } finally { await fs.chmod(root, 0o700); }
  });

  it('lets the user choose another folder when the current one cannot be opened', async () => {
    const call = bridge({ workspaceRoot: path.join(temporary, 'gone'), dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) } });
    const info = (await call({ operation: 'currentProject' })).value;
    expect(info).toMatchObject({ available: false, name: 'gone', context: expect.any(String) });
    expect(info.reason).toContain('“gone”');
    expect(info.reason).toContain('Open workspace folder…');
    expect(info.reason).not.toContain(temporary);
    expect(await call({ operation: 'chooseWorkspace', context: info.context })).toEqual({ ok: true, value: false });
  });
});
