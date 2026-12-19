import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';

vi.mock('./SceneController', () => ({ SceneController: class {
  constructor() { return new Proxy(this, { get: (target, name) => name in target ? Reflect.get(target, name) : () => undefined }); }
} }));

const open = async () => {
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
};
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const button = (name: string) => commands().getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const group = (name: string) => within(commands().getByRole('group', { name }));
const classOf = (name: string) => button(name).className;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);

describe('icon ribbon', () => {
  it('keeps the commands of the whole document in a bar apart from the modeling tools', async () => {
    await open();
    press('New part');
    const tools = within(commands().getByRole('tabpanel'));
    for (const name of ['Document', 'Edit', 'Automate', 'Parts', 'View']) expect(tools.queryByRole('group', { name })).not.toBeInTheDocument();
    expect(group('Document').getAllByRole('button').map(item => item.textContent)).toEqual(['New design…', 'New part', 'New assembly', 'New screw', 'New pin', 'New fitting', 'New shaft', 'Open…', 'Save', 'Download']);
    const view = within(screen.getByRole('toolbar', { name: 'View' }));
    for (const name of ['Tree', 'References']) {
      expect(view.getByRole('button', { name })).toBeVisible();
      expect(commands().queryByRole('button', { name })).not.toBeInTheDocument();
    }
    // Nothing is in view to fit yet; it is still offered on the open part, saying why.
    expect(view.getByRole('button', { name: 'Fit' })).toHaveAccessibleDescription(/Nothing to fit yet/);
  });

  it.each(['screw', 'pin'])('says why nothing is drawn on a standard %s', async kind => {
    await open();
    press(`New ${kind}`);
    fireEvent.click(commands().getByRole('tab', { name: 'Sketch' }));
    expect(button('New sketch')).toHaveAccessibleDescription(new RegExp(`A standard ${kind} cannot be sketched on\\.`));
    fireEvent.click(commands().getByRole('tab', { name: 'Features' }));
    expect(button('Extrude')).toHaveAccessibleDescription(new RegExp(`A standard ${kind} cannot be added to\\.`));
    expect(button('Cut')).toHaveAccessibleDescription(new RegExp(`A standard ${kind} is changed by its size\\.`));
  });

  it('sizes each command by how it is used, every one with an icon and its name', async () => {
    await open();
    press('New part');
    expect(classOf('New sketch')).toContain('is-large');
    expect(classOf('Edit sketch')).toContain('is-medium');
    expect(classOf('Rectangle')).toContain('is-small');
    for (const item of commands().getAllByRole('button').filter(item => item.classList.contains('command-button'))) {
      expect(item.querySelector('svg'), item.textContent!).toHaveAttribute('aria-hidden', 'true');
      expect(item).toHaveAccessibleName(/\S/);
    }
    // An icon alone is named in its tooltip, with the group it is in.
    const tip = within(button('Rectangle').parentElement!).getByRole('tooltip');
    expect(tip).toHaveTextContent(/^RectangleSketch · DrawStart a sketch with the rectangle tool/);
    expect(button('Rectangle')).toHaveAccessibleDescription('Start a sketch with the rectangle tool');

    press('Rectangle');
    press('Cancel');
    press('Line');
    fireEvent.click(screen.getByRole('button', { name: 'XY' }));
    expect(classOf('Finish sketch')).toContain('is-large');
    expect(classOf('Dimension')).toContain('is-large');
    for (const name of ['Select', 'Line', 'Arc', 'Horizontal', 'Tangent']) expect(classOf(name), name).toContain('is-small');
    expect(button('Delete')).toBeVisible();
    expect(commands().queryByRole('group', { name: 'Document' })).not.toBeInTheDocument();
    expect(group('Edit').getAllByRole('button').map(item => item.textContent)).toEqual(['Undo', 'Redo']);
  });

  it('marks the commands that draw, constrain or shape the solid as geometry, and no others', async () => {
    await open();
    press('New part');
    fireEvent.click(commands().getByRole('tab', { name: 'Features' }));
    const geometry = ['Extrude', 'Edit depth', 'Cut', 'Hole', 'Standard holes', 'Fillet', 'Chamfer'];
    for (const name of geometry) expect(classOf(name), name).toContain('is-geometry');
    for (const name of ['Connector', 'Open…', 'Save', 'Undo']) expect(classOf(name), name).not.toContain('is-geometry');

    fireEvent.click(commands().getByRole('tab', { name: 'Sketch' }));
    for (const name of ['New sketch', 'Edit sketch', 'Line', 'Rectangle', 'Circle', 'Arc']) expect(classOf(name), name).toContain('is-geometry');
    press('Line');
    fireEvent.click(screen.getByRole('button', { name: 'XY' }));
    for (const name of ['Finish sketch', 'Close profile', 'Line', 'Arc', 'Dimension', 'Horizontal', 'Tangent']) expect(classOf(name), name).toContain('is-geometry');
    for (const name of ['Cancel', 'Delete', 'Select']) expect(classOf(name), name).not.toContain('is-geometry');
  });

  it('opens the Sketch tab for a sketch even after another tab was picked by hand', async () => {
    await open();
    press('New part');
    fireEvent.click(commands().getByRole('tab', { name: 'Features' }));
    // The viewport's card for an empty part offers the sketch, whatever tab is open.
    fireEvent.click(screen.getByRole('button', { name: 'New sketch' }));
    fireEvent.click(screen.getByRole('button', { name: 'XY' }));
    expect(commands().getByRole('tab', { name: 'Sketch' })).toHaveAttribute('aria-selected', 'true');
    expect(button('Finish sketch')).toBeVisible();
  });

  it('shows the labels of the icon-only tools when asked in Help, and remembers it', async () => {
    await open();
    const app = () => document.querySelector('.precision-app')!;
    expect(app()).not.toHaveClass('shows-tool-labels');
    fireEvent.click(screen.getByRole('button', { name: 'Help' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show labels on all tools' }));
    expect(app()).toHaveClass('shows-tool-labels');
    cleanup();
    await open();
    expect(app()).toHaveClass('shows-tool-labels');
    window.localStorage.clear();
  });
});
