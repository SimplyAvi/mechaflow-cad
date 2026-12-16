// @vitest-environment node
// A folder that cannot be written to is never where the work stays. Real folders and
// real permissions, with Electron stood in for.
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MOVED_CHANNEL, registerProjectIPC } from '../desktop/project-ipc.mjs';
import { prepareDedicatedFolder, startingFolder } from '../desktop/workspace-folder.mjs';
import { DesktopWorkspaceStore } from '../desktop/workspace-store.mjs';

const url = 'http://127.0.0.1:64714/';
const bytes = text => new TextEncoder().encode(text);
let temporary, dedicated, arm;

beforeEach(async () => {
  temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mechaflow-fallback-')));
  dedicated = path.join(temporary, 'MechaFlow');
  arm = path.join(temporary, 'arm');
  await fs.mkdir(dedicated);
  await fs.mkdir(arm);
});
afterEach(async () => {
  execFileSync('chmod', ['-R', 'u+w', temporary]);
  await fs.rm(temporary, { recursive: true, force: true });
});

const lock = (...segments) => execFileSync('chmod', ['-R', 'a-w', path.join(...segments)]);
const unlock = (...segments) => execFileSync('chmod', ['-R', 'u+w', path.join(...segments)]);
const text = (...segments) => fs.readFile(path.join(...segments), 'utf8');
const exists = (...segments) => fs.lstat(path.join(...segments)).then(() => true, () => false);

const index = JSON.stringify({ projects: [{ folder: 'projects/gripper' }], deleted: [] });
/** A workspace with one project, holding one saved file of each kind. */
async function workspaceIn(folder) {
  const store = await new DesktopWorkspaceStore(folder).initialize();
  await store.write('', 'workspace.mfworkspace.json', bytes(index), null);
  await store.write('projects/gripper', 'documents/index.json', bytes('heads'), null);
  await store.writeLayout('projects/gripper', 'parts/palm/part.mfpart.json', bytes('palm'), null);
}

/** The app launched on `workspaceRoot`, and what it was told to remember. */
function launch(workspaceRoot, { picked, trashItem, own = dedicated } = {}) {
  let handler;
  const sent = [], remembered = [];
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: Object.assign(new EventEmitter(), { mainFrame: { url }, isDestroyed: () => false, send: (...message) => sent.push(message) }),
  });
  registerProjectIPC({
    ipcMain: { handle: (_channel, next) => { handler = next; }, removeHandler: () => {} },
    window, desktopUrl: url, workspaceRoot, dedicatedRoot: own, trashItem,
    onWorkspaceChosen: folder => remembered.push(folder),
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [picked] }) },
  });
  const call = request => handler({ sender: window.webContents, senderFrame: window.webContents.mainFrame }, request);
  let context;
  return {
    sent, remembered,
    async info() {
      const { value } = await call({ operation: 'currentProject' });
      context = value.context;
      return value;
    },
    choose: () => call({ operation: 'chooseWorkspace', context }),
    write: (project, file, value, expected = null) => call({ operation: 'write', context, project, path: file, bytes: bytes(value), expected: expected === null ? null : bytes(expected) }),
    writeLayout: (project, file, value) => call({ operation: 'writeLayout', context, project, path: file, bytes: bytes(value), expected: null }),
    async read(project, file) {
      const response = await call({ operation: 'read', context, project, path: file });
      if (!response.ok) return response;
      return response.value === null ? null : String(response.value);
    },
    trash: project => call({ operation: 'trashProject', context, project }),
  };
}

describe('the app’s own folder', () => {
  it('is made when missing and used when no other folder is chosen', async () => {
    const own = await prepareDedicatedFolder(path.join(temporary, 'Documents', 'MechaFlow'));
    expect(startingFolder({}, undefined)).toBeUndefined();
    const app = launch(undefined, { own });
    expect(await app.info()).toEqual({ available: true, context: expect.any(String), name: 'MechaFlow' });
    expect(await app.write('projects/gripper', 'documents/index.json', 'heads')).toMatchObject({ ok: true });
    expect(await text(own, 'projects/gripper/.mechaflow/documents/index.json')).toBe('heads');
  });

  it('gives way to a folder the environment names, the remembered one, then an earlier launcher’s', async () => {
    const earlier = path.join(temporary, '.mechaflow-project');
    await fs.mkdir(earlier);
    const env = { MECHAFLOW_EARLIER_WORKSPACE_ROOT: earlier };
    // Never made for its own sake.
    expect(startingFolder(env, undefined)).toBeUndefined();
    await workspaceIn(earlier);
    expect(startingFolder(env, undefined)).toBe(earlier);
    expect(startingFolder(env, arm)).toBe(arm);
    expect(startingFolder({ ...env, MECHAFLOW_PROJECT_ROOT: '/named' }, arm)).toBe('/named');
    expect(startingFolder({ ...env, MECHAFLOW_WORKSPACE_ROOT: '/first', MECHAFLOW_PROJECT_ROOT: '/named' }, arm)).toBe('/first');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0).each([
    ['cannot be made', async parent => { lock(parent); }],
    ['cannot be written to', async parent => { await fs.mkdir(path.join(parent, 'MechaFlow')); lock(parent, 'MechaFlow'); }],
    ['is a file', async parent => { await fs.writeFile(path.join(parent, 'MechaFlow'), ''); }],
  ])('stops the launch, naming it, when it %s', async (_how, prevent) => {
    const parent = path.join(temporary, 'Documents');
    await fs.mkdir(parent);
    await prevent(parent);
    const failure = await prepareDedicatedFolder(path.join(parent, 'MechaFlow')).then(() => null, error => error);
    expect(failure.message).toContain('“MechaFlow” in “Documents”');
    expect(failure.message).toContain('then open MechaFlow again');
    expect(failure.message).not.toContain(temporary);
  });
});

// Permission bits do not stop the superuser, and Windows has none.
describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a folder that cannot be written to', () => {
  it('is copied into the app’s own folder at launch, and the copy is remembered', async () => {
    await workspaceIn(arm);
    lock(arm);
    const app = launch(arm);
    const info = await app.info();
    expect(info).toMatchObject({ available: true, name: 'arm copy' });
    expect(info.notice).toBe('MechaFlow cannot write to “arm”, so your work was copied to “arm copy” inside your “MechaFlow” folder. Keep editing: changes are saved there. The original was left as it is.');
    expect(app.remembered).toEqual([path.join(dedicated, 'arm copy')]);
    expect(await app.read('projects/gripper', 'documents/index.json')).toBe('heads');
    expect(await text(dedicated, 'arm copy/projects/gripper/parts/palm/part.mfpart.json')).toBe('palm');
    expect(await app.write('projects/gripper', 'documents/index.json', 'edited', 'heads')).toMatchObject({ ok: true });
    expect(await text(dedicated, 'arm copy/projects/gripper/.mechaflow/documents/index.json')).toBe('edited');
    expect(await text(arm, 'projects/gripper/.mechaflow/documents/index.json')).toBe('heads');
    // Said again on the next page of the same run.
    expect((await app.info()).notice).toBe(info.notice);
  });

  it('that holds no work is left for the app’s own folder itself', async () => {
    await fs.writeFile(path.join(arm, 'notes.txt'), 'mine');
    lock(arm);
    const app = launch(arm);
    expect(await app.info()).toMatchObject({ name: 'MechaFlow', notice: 'MechaFlow cannot write to “arm”, so it opened your “MechaFlow” folder instead. Changes are saved there.' });
    expect(app.remembered).toEqual([dedicated]);
    expect(await exists(dedicated, 'notes.txt')).toBe(false);
  });

  it('is copied when the user chooses it, rather than refused', async () => {
    const locked = path.join(temporary, 'locked');
    await fs.mkdir(locked);
    await workspaceIn(locked);
    lock(locked);
    const app = launch(arm, { picked: locked });
    await app.info();
    expect(await app.choose()).toEqual({ ok: true, value: true });
    expect(app.remembered).toEqual([path.join(dedicated, 'locked copy')]);
    const info = await app.info();
    expect(info).toMatchObject({ name: 'locked copy' });
    expect(info.notice).toContain('cannot write to “locked”');
    expect(info.notice).not.toContain(temporary);
    expect(await app.read('projects/gripper', 'documents/index.json')).toBe('heads');
  });

  it('opens the earlier copy, with the work done in it, unless the original has changed since', async () => {
    await workspaceIn(arm);
    lock(arm);
    const first = launch(arm);
    await first.info();
    await first.write('projects/gripper', 'documents/index.json', 'edited', 'heads');

    // As MECHAFLOW_WORKSPACE_ROOT would, the next launch names the original again.
    const second = launch(arm);
    expect((await second.info()).notice).toBe('MechaFlow cannot write to “arm”, so it opened your copy “arm copy” inside your “MechaFlow” folder. Changes are saved there.');
    expect(await second.read('projects/gripper', 'documents/index.json')).toBe('edited');

    unlock(arm);
    await fs.writeFile(path.join(arm, 'projects/gripper/.mechaflow/documents/index.json'), 'changed elsewhere');
    lock(arm);
    const third = launch(arm);
    expect(await third.info()).toMatchObject({ name: 'arm copy 2' });
    expect(await third.read('projects/gripper', 'documents/index.json')).toBe('changed elsewhere');
    expect(await text(dedicated, 'arm copy/projects/gripper/.mechaflow/documents/index.json')).toBe('edited');
  });

  it('takes the save that found it out, when permission is lost while the app is open', async () => {
    await workspaceIn(arm);
    const app = launch(arm);
    await app.info();
    lock(arm);
    expect(await app.write('projects/gripper', 'documents/index.json', 'edited', 'heads')).toMatchObject({ ok: true });
    expect(await text(dedicated, 'arm copy/projects/gripper/.mechaflow/documents/index.json')).toBe('edited');
    expect(await text(arm, 'projects/gripper/.mechaflow/documents/index.json')).toBe('heads');
    expect(app.sent).toEqual([[MOVED_CHANNEL, { name: 'arm copy', notice: expect.stringContaining('your work was copied to “arm copy”') }]]);
    expect(app.remembered).toEqual([path.join(dedicated, 'arm copy')]);
    // The page keeps its grant: what follows goes to the copy.
    expect(await app.writeLayout('projects/gripper', 'parts/thumb/part.mfpart.json', 'thumb')).toMatchObject({ ok: true });
    expect(await app.read('projects/gripper', 'documents/index.json')).toBe('edited');
  });

  it('misses none of several saves made at once', async () => {
    await workspaceIn(arm);
    const app = launch(arm);
    await app.info();
    lock(arm, 'projects');
    const results = await Promise.all([
      app.write('', 'library/index.json', 'library'),
      app.write('projects/gripper', 'documents/index.json', 'edited', 'heads'),
      app.write('projects/gripper', 'cockpit/session.json', 'design'),
    ]);
    expect(results.map(result => result.ok)).toEqual([true, true, true]);
    for (const [file, value] of [['.mechaflow/library/index.json', 'library'], ['projects/gripper/.mechaflow/documents/index.json', 'edited'], ['projects/gripper/.mechaflow/cockpit/session.json', 'design']]) {
      expect(await text(dedicated, 'arm copy', file)).toBe(value);
    }
    expect(app.sent).toHaveLength(1);
  });

  it.each([['the project folder', ['projects/gripper']], ['its saved documents', ['projects/gripper/.mechaflow/documents']]])(
    'is left when %s alone is read-only at launch', async (_what, [locked]) => {
      await workspaceIn(arm);
      lock(arm, locked);
      const app = launch(arm);
      const info = await app.info();
      expect(info).toMatchObject({ name: 'arm copy' });
      expect(info.notice).toContain('cannot write to the project folder “gripper” in “arm”');
      expect(await app.write('projects/gripper', 'documents/index.json', 'edited', 'heads')).toMatchObject({ ok: true });
    });

  it('is left when one project folder turns read-only while the app is open', async () => {
    await workspaceIn(arm);
    const app = launch(arm);
    await app.info();
    lock(arm, 'projects/gripper');
    expect(await app.writeLayout('projects/gripper', 'parts/thumb/part.mfpart.json', 'thumb')).toMatchObject({ ok: true });
    expect(await text(dedicated, 'arm copy/projects/gripper/parts/thumb/part.mfpart.json')).toBe('thumb');
    expect(app.sent[0][1].notice).toContain('the project folder “gripper” in “arm”');
  });

  it('includes the app’s own, where one project is read-only', async () => {
    await workspaceIn(dedicated);
    lock(dedicated, 'projects/gripper');
    const app = launch(undefined);
    expect(await app.info()).toMatchObject({ name: 'MechaFlow copy' });
    expect(await app.write('projects/gripper', 'documents/index.json', 'edited', 'heads')).toMatchObject({ ok: true });
    expect(await text(dedicated, 'MechaFlow copy/projects/gripper/.mechaflow/documents/index.json')).toBe('edited');
  });

  it('gives only what MechaFlow keeps there to the copy, following no link', async () => {
    await workspaceIn(arm);
    await fs.mkdir(path.join(arm, 'projects/website'));
    await fs.writeFile(path.join(arm, 'projects/website/index.html'), 'not ours');
    await fs.mkdir(path.join(arm, 'parts'));
    await fs.writeFile(path.join(arm, 'parts/invoice.pdf'), 'not ours');
    await fs.writeFile(path.join(temporary, 'secret'), 'outside');
    await fs.symlink(path.join(temporary, 'secret'), path.join(arm, '.mechaflow/linked'));
    lock(arm);
    await launch(arm).info();
    const copy = path.join(dedicated, 'arm copy');
    expect(await exists(copy, 'projects/gripper/parts/palm/part.mfpart.json')).toBe(true);
    for (const absent of ['projects/website', 'parts', '.mechaflow/linked']) expect(await exists(copy, absent)).toBe(false);
    // Nothing half made is left beside the copy.
    expect(await fs.readdir(dedicated)).toEqual(['arm copy']);
  });

  it('takes a delete with it, so the Trash gets the copy’s folder', async () => {
    await workspaceIn(arm);
    const trashed = [];
    const app = launch(arm, { trashItem: async target => {
      await fs.access(path.dirname(target), fs.constants.W_OK);
      trashed.push(target);
    } });
    await app.info();
    lock(arm, 'projects');
    expect(await app.trash('projects/gripper')).toMatchObject({ ok: true });
    expect(trashed).toEqual([path.join(dedicated, 'arm copy/projects/gripper')]);
  });

  it('stays put when only a file cannot be read, and everything can still be written', async () => {
    await workspaceIn(arm);
    const app = launch(arm);
    await app.info();
    execFileSync('chmod', ['a-r', path.join(arm, 'projects/gripper/.mechaflow/documents/index.json')]);
    expect(await app.read('projects/gripper', 'documents/index.json')).toMatchObject({ ok: false, code: 'permission' });
    expect(app.sent).toEqual([]);
    expect(await fs.readdir(dedicated)).toEqual([]);
    execFileSync('chmod', ['u+r', path.join(arm, 'projects/gripper/.mechaflow/documents/index.json')]);
  });

  it('says why a chosen folder was not opened when the app’s own cannot take a copy', async () => {
    const locked = path.join(temporary, 'locked');
    await fs.mkdir(locked);
    await workspaceIn(locked);
    lock(locked);
    const app = launch(arm, { picked: locked });
    await app.info();
    lock(dedicated);
    expect(await app.choose()).toEqual({ ok: false, code: 'permission', message: '“locked” was not opened. MechaFlow cannot copy it into its own folder “MechaFlow”.' });
    expect(app.remembered).toEqual([]);
  });

  it('says what to do when the app’s own folder cannot take the work either', async () => {
    await workspaceIn(arm);
    const app = launch(arm);
    await app.info();
    lock(arm);
    lock(dedicated);
    const result = await app.write('projects/gripper', 'documents/index.json', 'edited', 'heads');
    expect(result).toMatchObject({ ok: false, code: 'stranded' });
    expect(result.message).toContain('“arm” or to its own folder “MechaFlow”');
    expect(result.message).toContain('use Download to keep a copy');
    expect(result.message).not.toContain(temporary);
    expect(await app.read('projects/gripper', 'documents/index.json')).toBe('heads');
  });
});

describe('a remembered folder that is not there', () => {
  it('is left for the app’s own folder without being forgotten', async () => {
    const app = launch(path.join(temporary, 'unplugged'));
    const info = await app.info();
    expect(info).toMatchObject({ available: true, name: 'MechaFlow' });
    expect(info.notice).toBe('MechaFlow cannot open “unplugged”, so it opened your “MechaFlow” folder instead. Changes are saved there.');
    expect(app.remembered).toEqual([]);
  });
});
