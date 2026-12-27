import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { RECOVERY_DRAFTS } from './recoveryDrafts';
import { SavedDocuments } from './savedDocuments';

vi.mock('./SceneController', () => ({ SceneController: class {
  setGhosts() {}
  setWiring() {} setParts() {} setView() {} fit() {} reveal() {} setSelected() {} setDimensions() {} setSketch() {} setFilter() {}
  setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {} setPicking() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {} setExploded() {} setPoses() {} setJoint() {}
  setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} pin() { return () => {}; } dispose() {}
} }));

const ribbon = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Document' })).getByRole('button', { name }));
const card = () => screen.getByRole('region', { name: 'Active document' });
const rename = (value: string) => {
  const input = screen.getByLabelText('Document name');
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const recovery = () => screen.queryByRole('region', { name: 'Recovered unsaved changes' });
const autosaved = () => screen.findByText(/^Autosaved \d\d:\d\d$/, {}, { timeout: 4000 });
const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
const FOLDER = 'projects/my-project';

const project = () => {
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  const mount = async () => {
    const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  const paths = () => [...memory.files.keys()].filter(path => path.startsWith(`${FOLDER}/`)).map(path => path.slice(FOLDER.length + 1));
  /** The names in the recovery file, which is not there until something is copied. */
  const copied = () => {
    const bytes = memory.files.get(`${FOLDER}/${RECOVERY_DRAFTS}`);
    return bytes ? (JSON.parse(new TextDecoder().decode(bytes)).drafts as { file: { document: { name: string } } }[]).map(draft => draft.file.document.name) : [];
  };
  return { ...memory, mount, paths, copied, documents: new SavedDocuments(memory.workspace.project(FOLDER)) };
};

describe('autosave of unsaved changes (plan A1)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps a renamed document across a reload without making a revision, and Save clears the copy', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    expect(store.paths()).not.toContain(RECOVERY_DRAFTS);

    rename('Plate');
    expect(card()).toHaveTextContent('Unsaved changes');
    // The page may not be left in the moment before the copy is made.
    expect(leaving()).toBe(true);
    await autosaved();
    expect(leaving()).toBe(false);
    expect(store.copied()).toEqual(['Plate']);
    // The copy is not a revision: the saved head is still revision 1 under its old name.
    expect((await store.documents.open())!.file.document).toMatchObject({ name: 'Part 1', revision: 1 });
    first.unmount();

    await store.mount();
    const banner = within(recovery()!);
    expect(banner.getByText(/^Recovered unsaved changes from \d\d:\d\d$/)).toBeVisible();
    expect(recovery()).toHaveTextContent('Plate');
    expect(recovery()).toHaveTextContent('Undo history is not restored.');
    // Nothing is brought back until asked.
    expect(screen.getByLabelText('Document name')).toHaveValue('Part 1');
    fireEvent.click(banner.getByRole('button', { name: 'Restore' }));
    expect(screen.getByLabelText('Document name')).toHaveValue('Plate');
    expect(card()).toHaveTextContent('Unsaved changes');
    expect(card()).toHaveTextContent('revision 1');
    expect(recovery()).toBeNull();
    expect(screen.getByText(/^Restored unsaved changes from \d\d:\d\d\. Undo history is not restored\.$/)).toBeVisible();
    expect(screen.getByRole('button', { name: /^Undo/ })).toHaveAttribute('aria-disabled', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(card()).toHaveTextContent('revision 2'));
    expect(card()).toHaveTextContent('Saved');
    expect((await store.documents.open())!.file.document).toMatchObject({ name: 'Plate', revision: 2 });
    await waitFor(() => expect(store.copied()).toEqual([]));
    expect(screen.getByText('Autosave on')).toBeVisible();
  });

  it('recovers a document that was never saved', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    rename('Bracket');
    await autosaved();
    expect(await store.documents.open()).toBeNull();
    first.unmount();

    await store.mount();
    expect(recovery()).toHaveTextContent('Bracket');
    fireEvent.click(within(recovery()!).getByRole('button', { name: 'Restore' }));
    expect(screen.getByLabelText('Document name')).toHaveValue('Bracket');
    expect(card()).toHaveTextContent('Not saved yet');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    expect((await store.documents.open())!.file.document).toMatchObject({ name: 'Bracket', revision: 1 });
    await waitFor(() => expect(store.copied()).toEqual([]));
  });

  it('leaves the saved document as it was when the recovered changes are discarded', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    rename('Plate');
    await autosaved();
    first.unmount();

    const second = await store.mount();
    fireEvent.click(within(recovery()!).getByRole('button', { name: 'Discard' }));
    expect(recovery()).toBeNull();
    expect(screen.getByLabelText('Document name')).toHaveValue('Part 1');
    expect(card()).toHaveTextContent('Saved');
    await waitFor(() => expect(store.copied()).toEqual([]));
    second.unmount();
    await store.mount();
    expect(recovery()).toBeNull();
  });

  it('offers nothing when the copy holds what was saved', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    rename('Plate');
    await autosaved();
    // Saved at once, and the page lost before the copy was removed.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(card()).toHaveTextContent('revision 2'));
    first.unmount();
    await store.mount();
    expect(recovery()).toBeNull();
  });

  it('names the documents, the one worked on last first, and shows it after Restore', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    rename('Older');
    await autosaved();
    await new Promise(resolve => setTimeout(resolve, 20));
    ribbon('New part');
    rename('Newer');
    await waitFor(() => expect(store.copied()).toContain('Newer'), { timeout: 4000 });
    first.unmount();

    await store.mount();
    expect(recovery()).toHaveTextContent(/in Newer and Older\./);
    fireEvent.click(within(recovery()!).getByRole('button', { name: 'Restore' }));
    expect(screen.getByLabelText('Document name')).toHaveValue('Newer');
  });

  it('makes no copy of a part nothing has been done to, and does not hold the page back for it', async () => {
    const store = project();
    await store.mount();
    ribbon('New part');
    expect(card()).toHaveTextContent('Not saved yet');
    expect(leaving()).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 1800));
    expect(store.paths()).not.toContain(RECOVERY_DRAFTS);
  });

  it('closing a document with unsaved changes takes its copy away', async () => {
    const store = project();
    await store.mount();
    ribbon('New part');
    rename('Bracket');
    await autosaved();
    fireEvent.click(screen.getByRole('button', { name: /^Close Bracket/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Close without saving?' })).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(store.copied()).toEqual([]));
  });

  it('can be turned off, warns about leaving while off, and remembers the choice', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    rename('Bracket');
    await autosaved();
    expect(leaving()).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: 'Autosave' }));
    expect(screen.getByText('Autosave off')).toBeVisible();
    expect(leaving()).toBe(true);
    // Turning it off takes back the copies it made: they would otherwise come back stale.
    await waitFor(() => expect(store.copied()).toEqual([]));
    rename('Bracket two');
    await new Promise(resolve => setTimeout(resolve, 1800));
    expect(store.copied()).toEqual([]);
    first.unmount();

    await store.mount();
    expect(recovery()).toBeNull();
    expect(screen.getByRole('switch', { name: 'Autosave' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Autosave' }));
    expect(screen.getByRole('switch', { name: 'Autosave' })).toBeChecked();
  });

  it('says so, and keeps warning about leaving, when a copy cannot be made', async () => {
    const store = project();
    await store.mount();
    ribbon('New part');
    const set = store.files.set.bind(store.files);
    vi.spyOn(store.files, 'set').mockImplementation((key, value) => {
      if (key.endsWith(RECOVERY_DRAFTS)) throw Error('Disk is full.');
      return set(key, value);
    });
    rename('Bracket');
    await screen.findByText('Autosave failed. Save to keep your work', {}, { timeout: 4000 });
    expect(leaving()).toBe(true);
  });
});

describe('autosave without project storage', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('says it is not autosaving', async () => {
    const openWorkspace = async () => { throw Error('No storage.'); };
    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    expect(await screen.findByText('Not autosaving')).toBeVisible();
    expect(screen.queryByRole('switch', { name: 'Autosave' })).not.toBeInTheDocument();
  });
});
