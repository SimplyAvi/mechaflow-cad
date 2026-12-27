import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import { memoryProject } from '../test/memoryDirectory';
import { FOLDER_ARRIVAL } from './useWorkspace';

vi.mock('../precision/SceneController', async () => ({ SceneController: (await import('../test/sceneStandIn')).sceneStandIn({}) }));

// Looked up in the page's header, not the whole page: a role query works out the name of every button it
// looks at, about 0.1 s across the workspace's 200-odd, and waitFor repeats it on each change while a project's page mounts.
// The page's header comes first; testing-library counts the <header> of a panel, such as Proposals, as a banner too.
const header = () => within(screen.getAllByRole('banner')[0]);
const trigger = () => header().getByRole('button', { name: /^Switch project/ });
const current = (name: string) => waitFor(() => {
  const button = trigger();
  expect(button).toHaveAccessibleName(`Switch project, ${name}`);
  expect(button).not.toHaveAttribute('aria-disabled');
});
const openMenu = () => { fireEvent.click(trigger()); return within(screen.getByRole('menu', { name: 'Projects' })); };
const pick = (name: string | RegExp) => fireEvent.click(openMenu().getByRole('menuitem', { name }));
const newProject = async (name: string, purpose = 'A project made by a test') => {
  pick('New project…');
  const dialog = within(screen.getByRole('dialog', { name: 'New project' }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Project name' }), { target: { value: name } });
  fireEvent.change(dialog.getByRole('textbox', { name: 'Project purpose' }), { target: { value: purpose } });
  fireEvent.click(dialog.getByRole('button', { name: 'Create project' }));
  await current(name);
};
const command = (name: string) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name }));
const tabNames = () => [...document.querySelectorAll('.document-tab-name')].map(tab => tab.textContent);
const rename = (value: string) => {
  const input = screen.getByRole('textbox', { name: 'Document name' });
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const undo = () => press('z', { ctrlKey: true });
const redo = () => press('Z', { ctrlKey: true, shiftKey: true });
const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

async function workspace() {
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
  await current('My project');
  return { memory, view, openWorkspace };
}

// What these hold: docs/workspace.md (projects, Rename and delete, Autosave) and docs/units.md (a project's unit system).
describe('several projects in the 3D workspace', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps each project its own documents, unsaved work and undo history', async () => {
    await workspace();
    command('New part');
    rename('Elbow');
    await newProject('Hand');
    expect(tabNames()).toEqual([]);
    expect(trigger()).toHaveFocus();
    command('New part');
    rename('Palm');

    pick(/^My project/);
    await current('My project');
    expect(tabNames()).toEqual(['Elbow']);
    expect(screen.getByRole('region', { name: 'Active document' })).toHaveTextContent('Not saved yet');
    undo();
    expect(tabNames()).toEqual(['Part 1']);

    expect(openMenu().getByRole('menuitem', { name: /^Hand/ })).toHaveTextContent('unsaved changes');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('reopens each project as it was saved after a reload', async () => {
    const { view, openWorkspace } = await workspace();
    command('New part');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Part 1'));
    await newProject('Hand');
    command('New assembly');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Assembly 1'));
    view.unmount();

    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await current('Hand');
    await waitFor(() => expect(tabNames()).toEqual(['Assembly 1']));
    pick('My project');
    await current('My project');
    await waitFor(() => expect(tabNames()).toEqual(['Part 1']));
  });

  it('keeps the last unit system chosen when it is switched twice in a row', async () => {
    const { view, openWorkspace } = await workspace();
    const system = screen.getByRole('combobox', { name: 'Unit system' });
    fireEvent.change(system, { target: { value: 'us' } });
    fireEvent.change(system, { target: { value: 'metric' } });
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Showing metric units.'));
    view.unmount();

    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await current('My project');
    expect(screen.getByRole('combobox', { name: 'Unit system' })).toHaveValue('metric');
  });

  it('undoes and redoes creating and closing a project until a document changes', async () => {
    await workspace();
    await newProject('Hand');
    undo();
    await current('My project');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Undid New project Hand.');
    redo();
    await current('Hand');

    pick('Close Hand');
    await current('My project');
    expect(openMenu().getByRole('group', { name: 'Recent projects' })).toHaveTextContent('Hand');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    undo();
    await current('Hand');

    // Once the user works in a document, undo means the document again.
    command('New part');
    rename('Palm');
    undo();
    await waitFor(() => expect(tabNames()).toEqual(['Part 1']));
    expect(trigger()).toHaveAccessibleName('Switch project, Hand');
  });

  it('keeps unsaved work of a closed project and warns before leaving it behind while autosave is off', async () => {
    window.localStorage.setItem('mechaflow.autosave', 'off');
    await workspace();
    await newProject('Hand');
    command('New part');
    expect(leaving()).toBe(true);
    pick('Close Hand');
    await current('My project');
    expect(leaving()).toBe(true);
    pick(/^Hand/);
    await current('Hand');
    expect(tabNames()).toEqual(['Part 1']);
  });

  it('keeps unsaved work of a closed project and, once it is copied, does not warn about leaving it', async () => {
    const { memory } = await workspace();
    await newProject('Hand');
    command('New part');
    // A part nothing has been done to has nothing to copy.
    rename('Finger');
    expect(leaving()).toBe(true);
    pick('Close Hand');
    await current('My project');
    // The copy of the project put away is made as it leaves, and tells the page it is covered.
    await waitFor(() => expect([...memory.files.keys()].some(path => path.endsWith('hand/recovery/drafts.json'))).toBe(true));
    await waitFor(() => expect(leaving()).toBe(false));
    pick(/^Hand/);
    await current('Hand');
    expect(tabNames()).toEqual(['Finger']);
  });

  it('says when no project is open and reopens a recent one', async () => {
    await workspace();
    pick('Close My project');
    const screenWithout = await screen.findByRole('main', { name: 'No project open' });
    expect(within(screenWithout).getByRole('button', { name: 'Undo Close My project' })).toBeVisible();
    fireEvent.click(within(screenWithout).getByRole('button', { name: 'Open My project' }));
    await current('My project');
  });

  it('refuses a duplicate name and holds switching during a sketch', async () => {
    await workspace();
    pick('New project…');
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project name' }), { target: { value: 'my PROJECT' } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project purpose' }), { target: { value: 'A second go at the arm' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }));
    expect(dialog.getByRole('alert')).toHaveTextContent('A project named my PROJECT already exists.');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    command('New part');
    command('New sketch');
    expect(trigger()).toHaveAttribute('aria-disabled', 'true');
    expect(trigger()).toHaveAccessibleDescription('Finish or cancel the sketch before switching projects.');
    fireEvent.click(trigger());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('renames a project in place, keeping its unsaved work', async () => {
    await workspace();
    command('New part');
    rename('Elbow');
    pick('Rename My project…');
    const dialog = within(screen.getByRole('dialog', { name: 'Rename My project' }));
    const input = dialog.getByRole('textbox', { name: 'Project name' });
    expect(input).toHaveValue('My project');
    fireEvent.change(input, { target: { value: 'Arm' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Rename project' }));
    await current('Arm');
    expect(trigger()).toHaveFocus();
    expect(tabNames()).toEqual(['Elbow']);
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Renamed My project to Arm.'));
  });

  it('deletes only after a confirmation naming the project, and restores it', async () => {
    await workspace();
    await newProject('Hand');
    command('New part');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Part 1'));

    pick('Delete Hand…');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete Hand?' })).getByRole('button', { name: 'Cancel' }));
    expect(trigger()).toHaveAccessibleName('Switch project, Hand');

    pick('Delete Hand…');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete Hand?' })).getByRole('button', { name: 'Delete Hand' }));
    await current('My project');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Deleted Hand. It is under Recently deleted.');

    pick('Restore Hand');
    await current('Hand');
    await waitFor(() => expect(tabNames()).toEqual(['Part 1']));
  });

  it('will not delete a project holding unsaved work', async () => {
    await workspace();
    command('New part');
    pick('Delete My project…');
    const dialog = within(screen.getByRole('dialog', { name: 'Delete My project?' }));
    expect(dialog.getByRole('alert')).toHaveTextContent('It has unsaved changes.');
    const remove = dialog.getByRole('button', { name: 'Delete My project' });
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(remove);
    expect(screen.getByRole('dialog', { name: 'Delete My project?' })).toBeInTheDocument();
    expect(tabNames()).toEqual(['Part 1']);
  });

  it('restores a deleted project from the page shown when none is open', async () => {
    await workspace();
    pick('Delete My project…');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete My project' }));
    const none = await screen.findByRole('main', { name: 'No project open' });
    fireEvent.click(within(none).getByRole('button', { name: 'Restore My project' }));
    await current('My project');
  });

  it('moves through the project menu with arrows', async () => {
    await workspace();
    await newProject('Hand');
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    const item = (name: string | RegExp) => screen.getByRole('menuitem', { name });
    expect(item('Hand')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(item('My project')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(item('Delete Hand…')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

// What these hold: docs/workspace.md#desktop-workspace-folder.
describe('the desktop workspace folder', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });

  const folder = (choose: () => Promise<boolean>) => ({ name: 'arm', choose });

  it('puts focus on the switcher and says which folder was opened, once', async () => {
    // A saved document, whose reopening has a message of its own.
    const { memory, view } = await workspace();
    command('New part');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Part 1'));
    view.unmount();

    window.sessionStorage.setItem(FOLDER_ARRIVAL, '1');
    const openWorkspace = async () => ({ ...memory.workspace, folder: folder(async () => false) });
    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await current('My project');
    expect(trigger()).toHaveFocus();
    expect(tabNames()).toEqual(['Part 1']);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Opened workspace folder arm.');
    expect(window.sessionStorage.getItem(FOLDER_ARRIVAL)).toBeNull();
  });

  it('says why the work is in another folder, and again when it moves while open', async () => {
    const { memory, view } = await workspace();
    command('New part');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Part 1'));
    view.unmount();

    const notice = 'MechaFlow cannot write to “arm”, so your work was copied to “arm copy” inside your “MechaFlow” folder.';
    let move: (moved: { name: string; notice: string }) => void = () => {};
    const watch = (listener: typeof move) => { move = listener; return () => {}; };
    render(<PrecisionWorkspace openWorkspace={async () => ({ ...memory.workspace, folder: { ...folder(async () => false), name: 'arm copy', notice, watch } })} />);
    await current('My project');
    await waitFor(() => expect(tabNames()).toEqual(['Part 1']));
    expect(screen.getByRole('alert')).toHaveTextContent(notice);
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent('read-only');

    act(() => move({ name: 'arm copy 2', notice: 'MechaFlow cannot write to “arm copy”, so your work was copied to “arm copy 2”.' }));
    expect(screen.getByRole('alert')).toHaveTextContent('copied to “arm copy 2”');
    fireEvent.click(trigger());
    expect(screen.getByText('Workspace folder: arm copy 2')).toBeInTheDocument();
  });

  it('says why a chosen folder was refused, even when the current one cannot be opened', async () => {
    const unreadable = () => Promise.reject(Error('The workspace folder “arm” cannot be opened.'));
    const refused = '“locked” was not opened. MechaFlow cannot write to it.';
    render(<PrecisionWorkspace openWorkspace={async () => ({
      project: () => ({ read: unreadable, write: unreadable }), relocate: unreadable,
      folder: folder(() => Promise.reject(Error(refused))),
    })} />);
    await waitFor(() => expect(trigger()).toHaveTextContent('Not saving'));
    // Saved documents are still opening until the refusal to read them arrives.
    await waitFor(() => expect(trigger()).not.toHaveAttribute('aria-disabled'));
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent('in this browser');
    pick('Open workspace folder…');
    await waitFor(() => expect(screen.getAllByRole('alert').map(alert => alert.textContent).join(' ')).toContain(refused));
  });
});

// What these hold: the project charter (F28), docs/workspace.md#project-charter.
describe('what a project is for', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const purpose = 'An industrial pick-and-place arm, 2 kg payload';
  const queue = () => within(screen.getByRole('region', { name: 'Project charter' }));
  const card = (name: string) => within(queue().getByRole('article', { name }));
  const chip = () => header().getByRole('button', { name: /^(Project purpose|Add a purpose)/ });

  it('stays with its project through a rename and a delete, without blocking undo', async () => {
    await workspace();
    await newProject('Arm', purpose);
    fireEvent.click(card('Payload: 2 kg').getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(card('Payload: 2 kg').getByRole('button', { name: 'Undo accept' })).toBeVisible());

    pick('Rename Arm…');
    const rename = within(screen.getByRole('dialog', { name: 'Rename Arm' }));
    expect(rename.queryByRole('textbox', { name: 'Project purpose' })).not.toBeInTheDocument();
    fireEvent.change(rename.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Gantry' } });
    fireEvent.click(rename.getByRole('button', { name: 'Rename project' }));
    await current('Gantry');
    expect(chip()).toHaveAccessibleName(new RegExp(`^Project purpose: ${purpose}`));

    pick('Delete Gantry…');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete Gantry?' })).getByRole('button', { name: 'Delete Gantry' }));
    await current('My project');
    // The deleted project's decision is not what undo reaches for next.
    await newProject('Hand', 'A prosthetic hand with 15 N grip force');
    undo();
    await current('My project');
    undo();
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Undid New project Arm.'));
    await current('My project');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    pick('Restore Gantry');
    await current('Gantry');
    expect(chip()).toHaveAccessibleName(new RegExp(`^Project purpose: ${purpose}`));
    fireEvent.click(chip());
    expect(screen.getByRole('dialog', { name: 'What is Gantry for?' })).toHaveTextContent(/Accepted for this projectPayload2 kg/);
  });

  it('is optional for a new project, which starts with a name alone', async () => {
    await workspace();
    pick('New project…');
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }));
    expect(dialog.getByRole('textbox', { name: 'Project purpose' })).not.toBeRequired();
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Tentacle' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }));
    await current('Tentacle');
    expect(chip()).toHaveAccessibleName('Add a purpose for this project');
    expect(screen.queryByRole('region', { name: 'Project charter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Standard robotics' }));
    for (const name of ['Sketch a part', 'Lay out a machine', 'Use a starter', 'Measure something']) expect(screen.getByRole('button', { name })).toBeEnabled();
  });

  it('is read into suggestions that wait for review', async () => {
    await workspace();
    pick('New project…');
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }));
    const box = dialog.getByRole('textbox', { name: 'Project purpose' });
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Arm' } });
    fireEvent.change(box, { target: { value: purpose } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }));
    await current('Arm');

    expect(chip()).toHaveAccessibleName(new RegExp(`^Project purpose: ${purpose}, \\d+ to review$`));
    expect(card('Payload: 2 kg').getByRole('button', { name: 'Accept' })).toBeVisible();
    fireEvent.click(chip());
    expect(screen.getByRole('dialog', { name: 'What is Arm for?' })).not.toHaveTextContent('Accepted for this project');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'What are you building?' })).toHaveAccessibleDescription(new RegExp(`For Arm: ${purpose}`));
  });

  it('marks the starter it points at without moving the keyboard there', async () => {
    await workspace();
    await newProject('Hand', 'A robot hand for sorting parts');
    fireEvent.click(screen.getByRole('button', { name: 'Standard robotics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use a starter' }));
    const starters = within(screen.getByRole('group', { name: 'Choose a starter' }));
    const marked = starters.getAllByRole('button', { description: /Suggested by your purpose/ });
    expect(marked).toEqual([starters.getByRole('button', { name: 'Robot hand or gripper' })]);
    expect(starters.getAllByRole('button')[0]).toHaveFocus();
    expect(marked[0]).not.toHaveFocus();
  });

  it('records decisions, takes them back with undo, and scopes the next design', async () => {
    const { view, openWorkspace } = await workspace();
    await newProject('Arm', purpose);
    fireEvent.click(card('Design template: Industrial pick-and-place').getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(card('Design template: Industrial pick-and-place').getByRole('button', { name: 'Undo accept' })).toBeVisible());
    fireEvent.click(card('Payload: 2 kg').getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(card('Payload: 2 kg').getByRole('button', { name: 'Undo accept' })).toBeVisible());
    undo();
    await waitFor(() => expect(card('Payload: 2 kg').getByRole('button', { name: 'Accept' })).toBeVisible());
    redo();
    await waitFor(() => expect(card('Payload: 2 kg').getByRole('button', { name: 'Undo accept' })).toBeVisible());

    view.unmount();
    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await current('Arm');
    fireEvent.change(screen.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'An arm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('radio', { name: 'Industrial pick-and-place' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Payload' })).toHaveValue('2');
    expect(screen.getByRole('textbox', { name: 'Payload' })).toHaveAccessibleDescription('From the project charter');
    fireEvent.click(screen.getByRole('button', { name: 'Create blank design' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Requirements' }));
    expect(screen.getByRole('region', { name: 'Requirements' })).toHaveTextContent('Payload');
    expect(screen.getByRole('region', { name: 'Requirements' })).toHaveTextContent('2 kg');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Pick-and-place arm'));
  });

  it('keeps every decision made while an earlier one is still being saved', async () => {
    await workspace();
    await newProject('Arm', purpose);
    const names = ['Design template: Industrial pick-and-place', 'Payload: 2 kg'];
    for (const name of names) fireEvent.click(card(name).getByRole('button', { name: 'Accept' }));
    for (const name of names) await waitFor(() => expect(card(name).getByRole('button', { name: 'Undo accept' })).toBeVisible());
  });

  it('opens the charter for review from the intent box, once', async () => {
    await workspace();
    await newProject('Arm', purpose);
    const panel = () => screen.queryByRole('complementary', { name: 'Proposals' });
    command('New part');
    expect(panel()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Project purpose/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Review \d+ suggestions$/ }));
    expect(panel()).toBeInTheDocument();
    expect(card('Design template: Industrial pick-and-place').getByRole('button', { name: 'Accept' }).closest('article')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Close proposals' }));
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name: /^Proposals/ }));
    expect(card('Design template: Industrial pick-and-place').getByRole('button', { name: 'Accept' }).closest('article')).not.toHaveFocus();
  });

  it('asks a project without one, and edits it with undo', async () => {
    await workspace();
    expect(chip()).toHaveAccessibleName('Add a purpose for this project');
    fireEvent.click(chip());
    let dialog = within(screen.getByRole('dialog', { name: 'What is My project for?' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project purpose' }), { target: { value: 'A robot hand for sorting' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save purpose' }));
    await waitFor(() => expect(chip()).toHaveAccessibleName(/^Project purpose: A robot hand for sorting/));
    expect(openMenu().getByRole('menuitem', { name: 'My project' })).toHaveAccessibleDescription('A robot hand for sorting');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    fireEvent.click(chip());
    dialog = within(screen.getByRole('dialog', { name: 'What is My project for?' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project purpose' }), { target: { value: 'A gripper for eggs' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save purpose' }));
    await waitFor(() => expect(chip()).toHaveAccessibleName(/^Project purpose: A gripper for eggs/));
    undo();
    await waitFor(() => expect(chip()).toHaveAccessibleName(/^Project purpose: A robot hand for sorting/));
    undo();
    await waitFor(() => expect(chip()).toHaveAccessibleName('Add a purpose for this project'));
  });

  it('takes the sentence spoken, and records that it was', async () => {
    class Recognition {
      continuous = false; interimResults = false; lang = '';
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onresult: ((event: unknown) => void) | null = null;
      start() { this.onresult?.({ results: [[{ transcript: 'a robot gripper for eggs' }]] }); this.onend?.(); }
      stop() {}
    }
    vi.stubGlobal('SpeechRecognition', Recognition);
    const { memory } = await workspace();
    pick('New project…');
    const dialog = within(screen.getByRole('dialog', { name: 'New project' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Eggs' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Speak' }));
    expect(dialog.getByRole('textbox', { name: 'Project purpose' })).toHaveValue('a robot gripper for eggs');
    fireEvent.click(dialog.getByRole('button', { name: 'Create project' }));
    await current('Eggs');
    const manifest = JSON.parse(new TextDecoder().decode(memory.files.get('projects/eggs/project.mfproject.json'))) as { charter: { source: string } };
    expect(manifest.charter.source).toBe('voice');
  });
});
