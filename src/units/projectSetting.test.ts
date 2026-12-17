import { describe, expect, it } from 'vitest';
import { exportBundle, importBundle, readBundle } from '../library/bundle';
import { libraryView } from '../library/view';
import { encode, PROJECT_MANIFEST } from '../precision/projectDirectory';
import { memoryProject } from '../test/memoryDirectory';
import { Workspace } from '../workspace/workspace';
import { newCharter } from '../workspace/charter';

const text = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;

describe('a project’s unit system', () => {
  it('is not chosen until the user chooses it, and then reads back after a reopen', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const { id, folder } = await workspace.create('Arm', { charter: newCharter('An arm for a classroom', 'typed') });
    expect(await workspace.unitSystem(id)).toBeUndefined();

    expect(await workspace.updateUnitSystem(id, 'us')).toBeUndefined();
    expect(await workspace.unitSystem(id)).toBe('us');
    expect(await workspace.updateUnitSystem(id, 'metric')).toBe('us');
    await workspace.updateUnitSystem(id, 'us');

    const reopened = await Workspace.open(memory.workspace);
    expect(await reopened.unitSystem(id)).toBe('us');
    // Everything else in the manifest is as it was.
    expect(text(memory.files.get(`${folder}/${PROJECT_MANIFEST}`)!)).toMatchObject({ id, name: 'Arm', schema_version: '1.0', unitSystem: 'us', charter: { purpose: 'An arm for a classroom' } });
  });

  it('keeps the charter and the rest of the manifest when the charter changes after it', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const { id, folder } = await workspace.create('Arm', { charter: newCharter('An arm for a classroom', 'typed'), unitSystem: 'us' });
    const path = `${folder}/${PROJECT_MANIFEST}`;
    memory.files.set(path, encode({ ...text(memory.files.get(path)!), extra: 'kept' }));
    await workspace.updateCharter(id, current => current);
    expect(text(memory.files.get(path)!)).toMatchObject({ extra: 'kept', unitSystem: 'us' });
  });

  it('is left unset in a manifest that holds something else, and a project made before it opens', async () => {
    const memory = memoryProject();
    memory.files.set(PROJECT_MANIFEST, encode({ format: 'mechaflow-cad.managed-project', schema_version: '1.0', id: 'old-1', name: 'Old', assets: [], unitSystem: 'cubits' }));
    const workspace = await Workspace.open(memory.workspace);
    expect(await workspace.unitSystem('old-1')).toBeUndefined();
  });

  it('goes with the project in a bundle', async () => {
    const memory = memoryProject();
    const workspace = await Workspace.open(memory.workspace);
    const { id, name } = await workspace.create('Arm', { unitSystem: 'us' });
    const { bytes } = await exportBundle({ projectId: id, name, charter: null, unitSystem: await workspace.unitSystem(id), directory: workspace.project(id), shared: libraryView() });

    const other = await Workspace.open(memoryProject().workspace);
    const entry = await importBundle(other, await readBundle(bytes), libraryView());
    expect(await other.unitSystem(entry.id)).toBe('us');
  });
});
