import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import { memoryProject } from '../test/memoryDirectory';

vi.mock('../precision/SceneController', () => ({ SceneController: class {
  setParts() {}
  setView() {}
  setSelected() {}
  setDimensions() {}
  setSketch() {}
  setFilter() {}
  setSketchLabels() {}
  setPicking() {}
  setPoses() {}
  setJoint() {}
  setCenterOfMass() {}
  reveal() {}
  setExploded() {}
  fit() {}
  dispose() {}
} }));

const trigger = () => screen.getByRole('button', { name: /^Switch project/ });
const current = (name: string) => waitFor(() => {
  expect(trigger()).toHaveAccessibleName(`Switch project, ${name}`);
  expect(trigger()).not.toHaveAttribute('aria-disabled');
});
const openMenu = () => { fireEvent.click(trigger()); return within(screen.getByRole('menu', { name: 'Projects' })); };
const pick = (name: string | RegExp) => fireEvent.click(openMenu().getByRole('menuitem', { name }));
const newProject = async (name: string) => {
  pick('New project…');
  const dialog = within(screen.getByRole('dialog', { name: 'New project' }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Project name' }), { target: { value: name } });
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

  it('keeps unsaved work of a closed project and warns before leaving it behind', async () => {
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
