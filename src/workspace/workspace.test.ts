import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDocument } from '../precision/documentFile';
import { newPart } from '../precision/documents';
import { PROJECT_MANIFEST } from '../precision/projectDirectory';
import { SavedDocuments } from '../precision/savedDocuments';
import { parseImport } from '../references/importer';
import { ReferenceLibrary } from '../references/library';
import { memoryProject } from '../test/memoryDirectory';
import type { ReferenceDesign } from '../types';
import { COCKPIT_SESSION, cockpitSession, migrateRecentProjects, RECENT_PROJECTS_STORAGE_KEY, type CockpitSnapshot } from './cockpitSession';
import { openProjects, recentProjects, Workspace, WORKSPACE_INDEX } from './workspace';

const names = (workspace: Workspace) => workspace.state.projects.map(project => project.name);
const idOf = (workspace: Workspace, name: string) => workspace.state.projects.find(project => project.name === name)!.id;
const documentsOf = async (workspace: Workspace, name: string) =>
  (await new SavedDocuments(workspace.project(idOf(workspace, name))).list()).documents.map(item => item.file.document.name);
const savePart = (workspace: Workspace, project: string, name: string) =>
  new SavedDocuments(workspace.project(idOf(workspace, project))).save(saveDocument(newPart(name)), null);
const snapshot = (name: string, savedAt = 1): CockpitSnapshot => ({
  design: { id: `design-${name}`, name, assemblies: [], backend: {} } as unknown as ReferenceDesign,
  intentText: `${name} intent`, referenceImages: [], savedAt,
});
const read = async (workspace: Workspace, name: string) => {
  const bytes = await workspace.project(idOf(workspace, name)).read(COCKPIT_SESSION);
  return bytes && JSON.parse(new TextDecoder().decode(bytes)) as CockpitSnapshot;
};

beforeEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('workspace index', () => {
  it('starts a new workspace with one empty project in its own folder', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    expect(workspace.state.projects).toMatchObject([{ name: 'My project', folder: 'projects/my-project', open: true }]);
    expect(workspace.state.activeProjectId).toBe(workspace.state.projects[0].id);
    expect([...memory.files.keys()].sort()).toEqual(['projects/my-project/project.mfproject.json', WORKSPACE_INDEX]);
    expect((await Workspace.open(memory.workspace)).state).toEqual(workspace.state);
  });

  it('keeps a folder that held a single project as the first project, without moving its files', async () => {
    const memory = memoryProject();
    await new SavedDocuments(memory.directory).save(saveDocument(newPart('Bracket')), null);
    const before = new Map(memory.files);

    const workspace = await Workspace.open(memory.workspace);
    const manifest = JSON.parse(new TextDecoder().decode(memory.files.get(PROJECT_MANIFEST))) as { id: string };
    expect(workspace.state.projects).toMatchObject([{ id: manifest.id, name: 'My project', folder: '' }]);
    expect(await documentsOf(workspace, 'My project')).toEqual(['Bracket']);
    for (const [path, bytes] of before) expect(memory.files.get(path)).toEqual(bytes);
  });

  it('keeps references imported before any document was saved, in that project only', async () => {
    const memory = memoryProject();
    await new ReferenceLibrary(memory.directory).import(parseImport('refs.csv', 'kind,issuing_body,identifier,title,summary\ndatasheet,A,M-7,Gear motor,Torque curves.\n'));

    const workspace = await Workspace.open(memory.workspace);
    expect(workspace.state.projects).toMatchObject([{ name: 'My project', folder: '' }]);
    await workspace.create('Hand');
    const titles = async (name: string) => (await new ReferenceLibrary(workspace.project(idOf(workspace, name))).list()).map(item => item.title);
    expect(await titles('My project')).toEqual(['Gear motor']);
    expect(await titles('Hand')).toEqual([]);
  });

  it('gives every project its own folder and refuses names that would be ambiguous', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    await workspace.create('Arm: v2');
    await workspace.create('Arm v2');
    await workspace.create('CON');
    await workspace.create('机械手');
    expect(workspace.state.projects.map(project => project.folder)).toEqual(
      ['projects/my-project', 'projects/arm-v2', 'projects/arm-v2-2', 'projects/con-project', 'projects/project']);
    await expect(workspace.create('  arm v2 ')).rejects.toThrow('A project named arm v2 already exists.');
    await expect(workspace.create('   ')).rejects.toThrow('Give the project a name.');
    await expect(workspace.create('a'.repeat(81))).rejects.toThrow('at most 80');
  });

  it('keeps the documents of each project apart', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    await workspace.create('Hand');
    await savePart(workspace, 'My project', 'Elbow');
    await savePart(workspace, 'Hand', 'Palm');
    expect(await documentsOf(workspace, 'My project')).toEqual(['Elbow']);
    expect(await documentsOf(workspace, 'Hand')).toEqual(['Palm']);
  });

  it('closes, reopens and restores projects without touching their files', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    await workspace.create('Hand');
    await savePart(workspace, 'Hand', 'Palm');
    const both = openProjects(workspace.state), files = memory.files.size;

    await workspace.close(idOf(workspace, 'Hand'));
    expect(workspace.state.activeProjectId).toBe(idOf(workspace, 'My project'));
    expect(recentProjects(workspace.state).map(project => project.name)).toEqual(['Hand']);
    await workspace.close(idOf(workspace, 'My project'));
    expect(workspace.state.activeProjectId).toBeNull();

    await workspace.restore(both);
    expect(openProjects(workspace.state)).toEqual(both);
    expect(memory.files.size).toBe(files);
    expect(await documentsOf(workspace, 'Hand')).toEqual(['Palm']);
  });

  it('keeps what another window added', async () => {
    const memory = memoryProject();
    const first = await Workspace.open(memory.workspace), second = await Workspace.open(memory.workspace);
    await first.create('Arm');
    await second.create('Hand');
    expect(names(second)).toEqual(['My project', 'Arm', 'Hand']);
    await expect(first.create('Hand')).rejects.toThrow('already exists');
  });

  it.each([
    ['another format', '{"format":"other"}'],
    ['a folder outside the workspace', '{"format":"mechaflow-cad.workspace","schema_version":"1.0","activeProjectId":null,"projects":[{"id":"a","name":"A","folder":"../x","open":false,"lastOpenedAt":1}]}'],
  ])('refuses an index with %s and leaves it as it was', async (_case, text) => {
    const memory = memoryProject();
    const bytes = new TextEncoder().encode(text);
    memory.files.set(WORKSPACE_INDEX, bytes);
    await expect(Workspace.open(memory.workspace)).rejects.toThrow();
    expect(memory.files.get(WORKSPACE_INDEX)).toBe(bytes);
  });
});

describe('cockpit design per project', () => {
  it('saves and loads each project its own design', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    await workspace.create('Hand');
    const sessions = ['My project', 'Hand'].map(name => cockpitSession(idOf(workspace, name), workspace.project(idOf(workspace, name))));
    sessions[0].save(snapshot('arm'));
    sessions[1].save(snapshot('hand'));
    await vi.waitFor(async () => expect((await read(workspace, 'Hand'))?.design.name).toBe('hand'));
    expect((await sessions[0].load())?.design.name).toBe('arm');
    expect((await sessions[1].load())?.design.name).toBe('hand');
  });

  it('recovers a save the page was left during', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    const id = idOf(workspace, 'My project'), directory = workspace.project(id);
    // The write never finishes, as when the page unloads under it.
    cockpitSession(id, { read: directory.read.bind(directory), write: () => new Promise(() => {}) }).save(snapshot('unfinished', 5));
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.getItem(`mechaflow.cockpit-unsaved.v1:${id}`)).toContain('unfinished');
  });

  it('keeps a design it could not write and says so', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    const errors: string[] = [];
    const session = cockpitSession('project-full', { read: async () => null, write: async () => { throw Error('Disk full.'); } }, message => errors.push(message));
    session.save(snapshot('kept'));
    await vi.waitFor(() => expect(errors).toEqual(['The design could not be saved in its project. Disk full.']));
    expect(window.localStorage.getItem('mechaflow.cockpit-unsaved.v1:project-full')).toContain('kept');
    expect(workspace.state.projects).toHaveLength(1);
  });

  it('moves every snapshot kept in local storage into a project', async () => {
    window.localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify([snapshot('Gantry', 3), snapshot('Arm', 2), snapshot('My project', 1)]));
    const workspace = await Workspace.open(memoryProject().workspace);
    await migrateRecentProjects(workspace);

    expect(names(workspace)).toEqual(['My project', 'Arm', 'My project 2']);
    expect(await read(workspace, 'My project')).toMatchObject({ design: { name: 'Gantry' }, intentText: 'Gantry intent' });
    expect((await read(workspace, 'Arm'))?.design.name).toBe('Arm');
    expect((await read(workspace, 'My project 2'))?.design.name).toBe('My project');
    expect(workspace.state.projects.map(project => project.open)).toEqual([true, false, false]);
    expect(window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY)).toBeNull();
  });

  it('never overwrites a project design with an older snapshot', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    cockpitSession(idOf(workspace, 'My project'), workspace.project(idOf(workspace, 'My project'))).save(snapshot('Current'));
    await vi.waitFor(async () => expect(await read(workspace, 'My project')).not.toBeNull());
    window.localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify([snapshot('Older')]));
    await migrateRecentProjects(workspace);
    expect((await read(workspace, 'My project'))?.design.name).toBe('Current');
    expect((await read(workspace, 'Older'))?.design.name).toBe('Older');
  });

  it('keeps the snapshot in local storage when it cannot be written', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const raw = JSON.stringify([snapshot('Gantry')]);
    window.localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, raw);
    vi.spyOn(workspace, 'project').mockReturnValue({ read: async () => null, write: async () => { throw Error('Disk full.'); } });
    await expect(migrateRecentProjects(workspace)).rejects.toThrow('Disk full.');
    expect(window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY)).toBe(raw);
  });
});
