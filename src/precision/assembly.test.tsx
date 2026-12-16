import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from './documents';
import { buildBrief } from '../intent/brief';
import { acceptProposals } from './proposals';
import { acceptableIds, proposeSystemTree } from './systemTree';
import type { JointValues } from './mates';
import PrecisionWorkspace from './PrecisionWorkspace';
import type { SceneEvents } from './SceneController';
import { SavedDocuments } from './savedDocuments';

const spies = vi.hoisted(() => ({ events: null as unknown, setJoint: vi.fn(), setSelected: vi.fn(), setCenterOfMass: vi.fn(), setPoses: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setSelected = spies.setSelected;
  setJoint = spies.setJoint;
  setCenterOfMass = spies.setCenterOfMass;
  setPoses = spies.setPoses;
  setWiring() {}
  setParts() {}
  setPicking() {}
  setView() {}
  setDimensions() {}
  setSketch() {}
  setSketchLabels() {}
  setFilter() {}
  setExploded() {}
  fit() {}
  reveal() {}
  uncover() {}
  dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const summary = () => screen.getByRole('region', { name: 'Assembly properties' });
const choose = (label: string, option: string) => {
  const select = screen.getByRole('combobox', { name: label });
  fireEvent.change(select, { target: { value: within(select).getByRole<HTMLOptionElement>('option', { name: option }).value } });
};

const bar = (name: string, materialId: string | null): PartDocument => {
  const part = newPart(name), id = `${name}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${name}-body`, featureId: id, color: '#356caa' };
  part.material = materialId ? { materialId, name: 'Aluminum 6061-T6' } : null;
  return part;
};

/** A workspace whose project already holds two saved parts. */
async function workspace() {
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  for (const name of ['Base', 'Link']) await documents.save(saveDocument(bar(name, 'mat-aluminum-6061-t6')), null);
  const openWorkspace = async () => memory.workspace;
  const mount = async () => {
    const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await screen.findByRole('button', { name: /^Switch project/ });
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  return { view: await mount(), mount, documents };
}
function assemble() {
  command('New assembly');
  command('Insert component');
  const dialog = within(screen.getByRole('dialog', { name: 'Insert a component' }));
  fireEvent.click(dialog.getByRole('button', { name: /^Base/ }));
  fireEvent.click(dialog.getByRole('button', { name: /^Link/ }));
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }));
}
function mate() {
  command('Mate');
  choose('Base component', 'Base');
  choose('Base point', '+X face');
  choose('Moving component', 'Link');
  choose('Moving point', '−X face');
  fireEvent.change(screen.getByRole('textbox', { name: 'Rotation limit minimum' }), { target: { value: '-90' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Rotation limit maximum' }), { target: { value: '90' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create mate' }));
}
const linkCenter = () => {
  fireEvent.click(tree().getByRole('button', { name: 'Link' }));
  return within(screen.getByRole('region', { name: 'Selected solid' })).getByText('Center X, Y, Z').nextSibling!.textContent;
};

describe('assembly in the workspace', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('inserts saved parts, grounds the first, mates them and drives the joint inside its limits', async () => {
    const { documents, view, mount } = await workspace();
    assemble();
    expect(tree().getByRole('button', { name: /^Base,\s*Grounded$/ })).toBeVisible();
    expect(tree().getByRole('button', { name: 'Link' })).toBeVisible();
    expect(summary()).toHaveTextContent('Degrees of freedom6');
    expect(summary()).toHaveTextContent('Mass108 g');

    mate();
    expect(tree().getByRole('button', { name: /^Revolute 1,\s*Revolute · 0°$/ })).toHaveAttribute('aria-current', 'true');
    expect(summary()).toHaveTextContent('Degrees of freedom1');
    expect(spies.setJoint).toHaveBeenLastCalledWith(expect.objectContaining({ dofs: ['rz'], origin: [50, 0, 0], axis: [0, 0, 1] }));

    const rotation = screen.getByRole('textbox', { name: 'Rotation (°)' });
    fireEvent.change(rotation, { target: { value: '400' } });
    fireEvent.keyDown(rotation, { key: 'Enter' });
    expect(screen.getByRole('textbox', { name: 'Rotation (°)' })).toHaveValue('90');
    expect(linkCenter()).toBe('50, 50, 0 mm');
    fireEvent.click(tree().getByRole('button', { name: /^Revolute 1/ }));
    const slider = screen.getByRole('slider', { name: 'Rotation slider' });
    fireEvent.keyDown(slider, { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyUp(slider, { key: 'ArrowLeft' });
    expect(screen.getByRole('textbox', { name: 'Rotation (°)' })).toHaveValue('80');

    command('Save');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Active document' })).toHaveTextContent('Saved'));
    const saved = (await documents.open())!.file.document as AssemblyDocument;
    expect(saved).toMatchObject({ revision: 1, mates: [{ kind: 'revolute', limits: { rotationRad: [-Math.PI / 2, Math.PI / 2] } }] });
    view.unmount();
    await mount();
    expect(tree().getByRole('button', { name: /^Revolute 1,\s*Revolute · 80°$/ })).toBeVisible();
  });

  it('previews a drag from the viewport, keeps it on release and drops it on Escape', async () => {
    await workspace();
    assemble();
    mate();
    const id = () => spies.setPoses.mock.lastCall![0] as { id: string; position: number[] }[];
    fireEvent.click(tree().getByRole('button', { name: 'Link' }));
    const linkId = spies.setSelected.mock.lastCall![0] as string, baseId = id().find(part => part.id !== linkId)!.id;
    const still: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    expect(events().onDragStart(baseId)).toBeNull();
    expect(events().onDragStart(linkId)).toMatchObject({ dofs: ['rz'] });
    act(() => events().onDrag(linkId, { ...still, rz: Math.PI / 4 }));
    expect(screen.getByRole('textbox', { name: 'Rotation (°)' })).toHaveValue('45');
    act(() => events().onDragEnd(false));
    expect(screen.getByRole('textbox', { name: 'Rotation (°)' })).toHaveValue('0');
    act(() => events().onDrag(linkId, { ...still, rz: 3 }));
    act(() => events().onDragEnd(true));
    expect(screen.getByRole('textbox', { name: 'Rotation (°)' })).toHaveValue('90');
  });

  it('undoes and redoes inserting, mating, driving and dragging, one step each', async () => {
    await workspace();
    assemble();
    mate();
    const rotation = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Rotation (°)' }).value;
    const undo = (key: Element | Window = window) => fireEvent.keyDown(key, { key: 'z', ctrlKey: true });
    const redo = () => fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });

    // A held arrow key and a drag of the slider each record once, at the end.
    const slider = screen.getByRole('slider', { name: 'Rotation slider' });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(slider, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyUp(slider, { key: 'ArrowRight' });
    expect(rotation()).toBe('30');
    fireEvent.change(slider, { target: { value: '55' } });
    expect(rotation()).toBe('55');
    undo(screen.getByRole('slider', { name: 'Rotation slider' }));
    expect(rotation()).toBe('30');
    expect(screen.getByText('Undid Move Revolute 1.')).toBeInTheDocument();
    undo();
    expect(rotation()).toBe('0');
    redo();
    redo();
    expect(rotation()).toBe('55');

    // While a joint is held, Undo waits; the drag is then one step.
    fireEvent.click(tree().getByRole('button', { name: 'Link' }));
    const linkId = spies.setSelected.mock.lastCall![0] as string;
    act(() => { events().onDragStart(linkId); });
    for (const rz of [0.1, 0.2]) act(() => events().onDrag(linkId, { tx: 0, ty: 0, tz: 0, rz }));
    undo();
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Release the joint first.');
    expect(Number(rotation())).toBeCloseTo(55 + 0.2 * 180 / Math.PI, 2);
    act(() => events().onDragEnd(true));
    expect(Number(rotation())).toBeCloseTo(55 + 0.2 * 180 / Math.PI, 2);
    undo();
    expect(rotation()).toBe('55');

    // Back through the drive, the mate and both insertions.
    for (let i = 0; i < 2; i++) undo();
    expect(rotation()).toBe('0');
    undo();
    expect(tree().getByText('No mates yet. Components move only when mated.')).toBeVisible();
    undo();
    expect(tree().queryByRole('button', { name: 'Link' })).not.toBeInTheDocument();
    redo();
    redo();
    expect(tree().getByRole('button', { name: /^Revolute 1/ })).toBeVisible();
  });

  it('deletes the selected mate or component from the keyboard, and closes a mate form that Undo outdates', async () => {
    await workspace();
    assemble();
    mate();
    const press = (key: string, more = {}) => fireEvent.keyDown(window, { key, ...more });
    press('Delete');
    expect(tree().getByText('No mates yet. Components move only when mated.')).toBeVisible();
    press('z', { ctrlKey: true });
    fireEvent.click(tree().getByRole('button', { name: 'Link' }));
    command('Mate');
    expect(screen.getByRole('region', { name: 'New mate' })).toBeVisible();
    press('z', { ctrlKey: true });
    expect(screen.queryByRole('region', { name: 'New mate' })).not.toBeInTheDocument();
    press('z', { ctrlKey: true, shiftKey: true });
    fireEvent.click(tree().getByRole('button', { name: 'Link' }));
    press('Delete');
    expect(tree().queryByRole('button', { name: 'Link' })).not.toBeInTheDocument();
    press('z', { ctrlKey: true });
    expect(tree().getByRole('button', { name: /^Revolute 1/ })).toBeVisible();
  });

  it('keeps another project from offering these parts or undoing this assembly', async () => {
    await workspace();
    assemble();
    mate();
    const trigger = () => screen.getByRole('button', { name: /^Switch project/ });
    const pick = (name: string | RegExp) => {
      fireEvent.click(trigger());
      fireEvent.click(within(screen.getByRole('menu', { name: 'Projects' })).getByRole('menuitem', { name }));
    };
    const arrive = (name: string) => waitFor(() => {
      expect(trigger()).toHaveAccessibleName(`Switch project, ${name}`);
      expect(trigger()).not.toHaveAttribute('aria-disabled');
    });

    pick('New project…');
    const created = within(screen.getByRole('dialog', { name: 'New project' }));
    fireEvent.change(created.getByRole('textbox', { name: 'Project name' }), { target: { value: 'Hand' } });
    fireEvent.change(created.getByRole('textbox', { name: 'Project purpose' }), { target: { value: 'A project made by a test' } });
    fireEvent.click(created.getByRole('button', { name: 'Create project' }));
    await arrive('Hand');
    command('New assembly');
    command('Insert component');
    const insert = within(screen.getByRole('dialog', { name: 'Insert a component' }));
    expect(insert.getByText('No saved part has a solid yet. Create a part, extrude a sketch and save it.')).toBeVisible();
    fireEvent.click(insert.getByRole('button', { name: 'Done' }));

    pick(/^My project/);
    await arrive('My project');
    expect(tree().getByRole('button', { name: /^Revolute 1/ })).toBeVisible();
    command('Undo');
    expect(tree().queryByRole('button', { name: /^Revolute 1/ })).not.toBeInTheDocument();
    expect(tree().getByRole('button', { name: 'Link' })).toBeVisible();
  });

  it('forgets a selected system tree node once something else is selected', async () => {
    const { view, mount, documents } = await workspace();
    view.unmount();
    const brief = buildBrief({ statement: 'A pick and place arm', domain: { id: 'arm', chosen: true }, kind: { id: 'industrial', chosen: true }, entries: {} });
    const proposed = proposeSystemTree({ ...newAssembly('Design'), brief });
    await documents.save(saveDocument(acceptProposals(proposed, acceptableIds(proposed))), null);
    await mount();
    command('Open…');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: /^Design/ }));
    await screen.findByRole('tree', { name: 'System tree' });

    command('Insert component');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Insert a component' })).getByRole('button', { name: /^Base/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(screen.getByRole('tree', { name: 'System tree' })).getByText('Base plate'));
    expect(screen.getByRole('region', { name: 'Selected node' })).toBeVisible();

    fireEvent.click(tree().getByRole('button', { name: /^Base,\s*Grounded$/ }));
    expect(screen.queryByRole('region', { name: 'Selected node' })).not.toBeInTheDocument();
    command('Remove');
    expect(screen.queryByRole('region', { name: 'Selected node' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Selected solid' })).not.toBeInTheDocument();
  });

  it('explains a refused mate, ungrounds, shows the center of mass and removes', async () => {
    await workspace();
    command('New assembly');
    expect(screen.getByRole('heading', { name: 'This assembly is empty' })).toBeVisible();
    assemble();
    mate();
    command('Mate');
    expect(screen.getByRole('alert')).toHaveTextContent('Closed loops are not solved yet');
    expect(screen.getByRole('button', { name: 'Create mate' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'New mate' })).not.toBeInTheDocument();

    fireEvent.click(within(summary()).getByRole('checkbox', { name: 'Show center of mass' }));
    expect(spies.setCenterOfMass).toHaveBeenLastCalledWith([expect.closeTo(50), 0, 0]);
    fireEvent.click(tree().getByRole('button', { name: /^Base,\s*Grounded$/ }));
    command('Ground');
    expect(summary()).toHaveTextContent('Degrees of freedom7');
    expect(summary()).toHaveTextContent('Nothing is grounded');
    command('Remove');
    expect(tree().queryByRole('button', { name: /^Base/ })).not.toBeInTheDocument();
    expect(tree().getByText('No mates yet. Components move only when mated.')).toBeVisible();
  });

  it('sets a material on a part, with no mass to claim until it has a solid', async () => {
    await workspace();
    command('New part');
    const material = screen.getByRole('combobox', { name: /Material/ });
    fireEvent.change(material, { target: { value: 'mat-pla-generic' } });
    expect(material).toHaveValue('mat-pla-generic');
    expect(screen.getByRole('region', { name: 'Active document' })).toHaveTextContent('Not saved yet');
    expect(screen.getByRole('region', { name: 'Active document' })).not.toHaveTextContent('Mass');
  });
});
