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

  it('lets the user choose another folder when the current one cannot be opened', async () => {
    const call = bridge({ workspaceRoot: path.join(temporary, 'gone'), dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) } });
    const info = (await call({ operation: 'currentProject' })).value;
    expect(info).toMatchObject({ available: false, name: 'gone', context: expect.any(String) });
    expect(info.reason).not.toContain(temporary);
    expect(await call({ operation: 'chooseWorkspace', context: info.context })).toEqual({ ok: true, value: false });
  });
});
