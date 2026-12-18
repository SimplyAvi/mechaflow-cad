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

const spies = vi.hoisted(() => ({ events: null as unknown, setJoint: vi.fn(), setSelected: vi.fn(), setCenterOfMass: vi.fn(), setGraspPoint: vi.fn(), setPoses: vi.fn(), setGlyphs: vi.fn(), setRelations: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setSelected = spies.setSelected;
  setJoint = spies.setJoint;
  setCenterOfMass = spies.setCenterOfMass;
  setGraspPoint = spies.setGraspPoint;
  setResult() {}
  setStudyMarks() {}
  setPoses = spies.setPoses;
  setGhosts() {}
  setWiring() {}
  setParts() {}
  setPicking() {}
  setMatePicking() {}
  setPinning() {} setPin() {}
  setView() {}
  setDimensions() {}
  setSketch() {}
  setSketchLabels() {}
  setRevolve() {}
  setGlyphs = spies.setGlyphs;
  setRelations = spies.setRelations;
  setFilter() {}
  setExploded() {}
  fit() {}
  reveal() {}
  uncover() {}
  pin() { return () => {}; }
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
  fireEvent.click(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ }));
  return within(screen.getByRole('region', { name: 'Selected solid' })).getByText('Center X, Y, Z').nextSibling!.textContent;
};

describe('assembly in the workspace', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('sets a part the offset it was asked from the point it is mated to, and refuses an offset that is not a number', async () => {
    await workspace();
    assemble();
    command('Mate');
    choose('Base component', 'Base');
    choose('Base point', '+X face');
    choose('Moving component', 'Link');
    choose('Moving point', '−X face');
    choose('Mate type', 'Fastened');
    expect(screen.getByText('Offset from the base point (mm)')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Offset X' }), { target: { value: 'far' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create mate' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Offset X needs a number, or nothing for none.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Offset X' }), { target: { value: '20' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Offset Y' }), { target: { value: '-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create mate' }));
    // Base's +X face is at 50 mm and Link's half length is 50, so the link's middle is at 100 plus the offset.
    expect(linkCenter()).toBe('120, -10, 0 mm');
  });

  it('inserts saved parts, grounds the first, mates them and drives the joint inside its limits', async () => {
    const { documents, view, mount } = await workspace();
    assemble();
    expect(tree().getByRole('button', { name: /^Base,\s*Anchored$/ })).toBeVisible();
    expect(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ })).toBeVisible();
    expect(summary()).toHaveTextContent('Degrees of freedom6');
    expect(summary()).toHaveTextContent('Weight108 g');

    mate();
    expect(tree().getByRole('button', { name: /^Revolute 1,\s*Free · Revolute · 0°\.\s*Link turns on Base, ±90°$/ })).toHaveAttribute('aria-current', 'true');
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
    expect(tree().getByRole('button', { name: /^Revolute 1,\s*Free · Revolute · 80°\.\s*Link turns on Base, ±90°$/ })).toBeVisible();
  });

  it('shows what a part is joined to on hover or from the tree, and a drag of it is taken back by Undo', async () => {
    await workspace();
    assemble();
    mate();
    const ids = (spies.setPoses.mock.lastCall![0] as { id: string }[]).map(pose => pose.id);
    const [baseId, linkId] = ids;
    const shownRelation = () => spies.setRelations.mock.lastCall![0] as { moves: string[]; freedom: { dofs: string[]; turn: { at: number } } | null; links: unknown[] } | null;
    const chip = () => screen.queryByRole('status', { name: 'Relationship' });
    expect(chip()).not.toBeInTheDocument();

    act(() => events().onHover(linkId));
    expect(shownRelation()).toMatchObject({ moves: [linkId], freedom: { dofs: ['rz'] } });
    expect(shownRelation()!.links).toHaveLength(1);
    expect(chip()).toHaveTextContent('Link turns on Base, ±90°Drag to try it. Undo takes it back.');

    // A drag of the joint turns it, the overlay follows, and Undo takes it back.
    act(() => { events().onDragStart(linkId); events().onDrag(linkId, { rz: 0.5, tx: 0, ty: 0, tz: 0 }); });
    expect(shownRelation()!.freedom!.turn.at).toBeCloseTo(0.5);
    act(() => events().onDragEnd(true));
    expect(linkCenter()).not.toBe('100, 0, 0 mm');
    command('Undo');
    expect(linkCenter()).toBe('100, 0, 0 mm');
    expect(shownRelation()!.freedom!.turn.at).toBeCloseTo(0);

    act(() => events().onHover(baseId));
    expect(chip()).toHaveTextContent('Base is anchored and stays put');
    expect(shownRelation()).toMatchObject({ moves: [baseId], freedom: null });
    act(() => events().onHover(null));
    expect(chip()).not.toBeInTheDocument();
    expect(shownRelation()).toBeNull();

    // The tree is the keyboard's way to the same overlay.
    const joint = tree().getByRole('button', { name: /^Revolute 1,/ });
    fireEvent.focus(joint);
    expect(shownRelation()).toMatchObject({ moves: [linkId], freedom: { dofs: ['rz'] } });
    expect(chip()).toHaveTextContent('Drag Link to try it. Undo takes it back.');
    fireEvent.blur(joint);
    expect(chip()).not.toBeInTheDocument();
    fireEvent.pointerEnter(tree().getByRole('button', { name: /^Link,/ }).closest('.tree-row')!);
    expect(chip()).toHaveTextContent('Link turns on Base, ±90°');
    // Not while a mate is being picked, where a part under the pointer means a click.
    command('Mate');
    expect(chip()).not.toBeInTheDocument();
  });

  it('previews a drag from the viewport, keeps it on release and drops it on Escape', async () => {
    await workspace();
    assemble();
    mate();
    const id = () => spies.setPoses.mock.lastCall![0] as { id: string; position: number[] }[];
    fireEvent.click(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ }));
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
    fireEvent.click(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ }));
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
    expect(tree().queryByRole('button', { name: /^Link(,\s*\w+)?$/ })).not.toBeInTheDocument();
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
    fireEvent.click(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ }));
    command('Mate');
    expect(screen.getByRole('region', { name: 'New mate' })).toBeVisible();
    press('z', { ctrlKey: true });
    expect(screen.queryByRole('region', { name: 'New mate' })).not.toBeInTheDocument();
    press('z', { ctrlKey: true, shiftKey: true });
    fireEvent.click(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ }));
    press('Delete');
    expect(tree().queryByRole('button', { name: /^Link(,\s*\w+)?$/ })).not.toBeInTheDocument();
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
    expect(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ })).toBeVisible();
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
    fireEvent.click(await screen.findByRole('tab', { name: 'Plan' }));
    await screen.findByRole('tree', { name: 'System tree' });

    command('Insert component');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Insert a component' })).getByRole('button', { name: /^Base/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(screen.getByRole('tree', { name: 'System tree' })).getByText('Base plate'));
    expect(screen.getByRole('region', { name: 'Selected node' })).toBeVisible();

    fireEvent.click(screen.getByRole('tab', { name: 'Tree' }));
    fireEvent.click(tree().getByRole('button', { name: /^Base,\s*Anchored$/ }));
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
    // Nothing is chosen for the user.
    expect(screen.getByRole('combobox', { name: 'Base component' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Create mate' })).toBeDisabled();
    choose('Base component', 'Base');
    choose('Moving component', 'Link');
    expect(screen.getByRole('alert')).toHaveTextContent('Closed loops are not solved yet');
    expect(screen.getByRole('button', { name: 'Create mate' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'New mate' })).not.toBeInTheDocument();

    fireEvent.click(within(summary()).getByRole('checkbox', { name: 'Show center of mass' }));
    expect(spies.setCenterOfMass).toHaveBeenLastCalledWith([expect.closeTo(50), 0, 0]);
    fireEvent.click(tree().getByRole('button', { name: /^Base,\s*Anchored$/ }));
    command('Anchor');
    expect(summary()).toHaveTextContent('Degrees of freedom7');
    expect(summary()).toHaveTextContent('Nothing is anchored');
    command('Remove');
    expect(tree().queryByRole('button', { name: /^Base/ })).not.toBeInTheDocument();
    expect(tree().getByText('No mates yet. Components move only when mated.')).toBeVisible();
  });

  it('declares what is anchored and what moves, in the tree, the glyphs and the saved document', async () => {
    const { documents, view, mount } = await workspace();
    assemble();
    mate();
    const row = (name: RegExp) => tree().getByRole('button', { name });
    const glyphs = () => (spies.setGlyphs.mock.lastCall![0] as { name: string; role: string }[]).map(({ name, role }) => `${name} ${role}`);
    expect(glyphs()).toEqual(['Base ground', 'Link free']);
    const labels = within(summary()).getByRole('checkbox', { name: 'Show motion labels' });
    fireEvent.click(labels);
    expect(glyphs()).toEqual([]);
    fireEvent.click(labels);

    fireEvent.click(row(/^Link,\s*Free$/));
    const role = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Motion role' });
    expect(role()).toHaveValue('free');
    expect(role()).toHaveAccessibleDescription('Moves passively against Base at Revolute 1.');
    choose('Motion role', 'Driven');
    expect(row(/^Link,\s*Driven$/)).toBeVisible();
    expect(glyphs()).toEqual(['Base ground', 'Link driven']);

    fireEvent.click(row(/^Revolute 1,\s*Driven · Revolute · 0°\.\s*Link turns on Base, ±90°$/));
    expect(screen.getByRole('region', { name: 'Selected mate' })).toHaveTextContent('Base (Anchored) to Link (Driven)');
    fireEvent.change(screen.getByRole('textbox', { name: 'Turning speed' }), { target: { value: '90' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Angle range minimum' }), { target: { value: '-45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply drive' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Angle range needs a number for both ends, or neither.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Angle range maximum' }), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply drive' }));

    command('Save');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Active document' })).toHaveTextContent('Saved'));
    const saved = (await documents.open())!.file.document as AssemblyDocument;
    expect(saved.mates[0]).toMatchObject({ motion: 'driven', drive: { rotationRadPerS: Math.PI / 2, rotationRad: [-Math.PI / 4, Math.PI / 4] } });
    view.unmount();
    await mount();
    expect(row(/^Link,\s*Driven$/)).toBeVisible();

    // Held: the joint keeps its place, loses its freedom and cannot be dragged.
    fireEvent.click(row(/^Revolute 1/));
    fireEvent.click(screen.getByRole('radio', { name: 'Static' }));
    expect(summary()).toHaveTextContent('Degrees of freedom0');
    expect(screen.getByRole('slider', { name: 'Rotation slider' })).toBeDisabled();
    expect(screen.queryByRole('form', { name: 'Drive' })).not.toBeInTheDocument();
    fireEvent.click(row(/^Link,\s*Static$/));
    expect(events().onDragStart(spies.setSelected.mock.lastCall![0] as string)).toBeNull();
    expect(commands().getByRole('button', { name: 'Preview motion' })).toHaveAttribute('aria-disabled', 'true');

    // Grounding a second component in the same chain is refused; releasing the base floats it.
    choose('Motion role', 'Anchor');
    expect(screen.getByRole('alert')).toHaveTextContent('already held by anchored Base');
    fireEvent.click(row(/^Base,\s*Anchored$/));
    choose('Motion role', 'Free');
    expect(row(/^Base,\s*Free$/)).toBeVisible();
    expect(role()).toHaveAccessibleDescription('Nothing grounds it, so it floats and its mates move with it.');
  });

  it('previews the motion without changing the assembly, and ends on Stop, Escape or an edit', async () => {
    // Reduced motion: the slider is the only way the preview moves, which also makes it exact.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    await workspace();
    assemble();
    mate();
    const before = linkCenter();
    const bar = () => screen.queryByRole('region', { name: 'Motion preview' });
    const scrub = () => fireEvent.change(screen.getByRole('slider', { name: 'Preview time' }), { target: { value: '1' } });
    command('Preview motion');
    expect(within(bar()!).queryByRole('button', { name: /^(Play|Pause)$/ })).not.toBeInTheDocument();
    expect(bar()).toHaveTextContent('nothing is saved');
    scrub();
    expect(linkCenter()).not.toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Stop preview' }));
    expect(bar()).not.toBeInTheDocument();
    expect(linkCenter()).toBe(before);

    command('Preview motion');
    scrub();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(bar()).not.toBeInTheDocument();
    // The preview never became a step: Undo takes back the mate itself.
    command('Undo');
    expect(tree().getByText('No mates yet. Components move only when mated.')).toBeVisible();
    command('Redo');

    command('Preview motion');
    scrub();
    command('Undo');
    expect(bar()).not.toBeInTheDocument();
  });

  it('rides two jaws on one pinion: one turn opens and closes the gripper, the preview shows it, and the grasp point is kept between the jaws', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
    const parts: [string, [number, number, number]][] = [['Gripper body', [60, 40, 30]], ['Drive pinion', [16, 16, 6]], ['Left jaw', [50, 8, 10]], ['Right jaw', [50, 8, 10]]];
    for (const [name, size] of parts) {
      const part = bar(name, 'mat-aluminum-6061-t6');
      part.features = [{ id: `${name}-box`, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size }, metadata: {} }];
      await documents.save(saveDocument(part), null);
    }
    render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
    await screen.findByRole('button', { name: /^Switch project/ });
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    command('New assembly');
    command('Insert component');
    const insert = within(screen.getByRole('dialog', { name: 'Insert a component' }));
    for (const [name] of parts) fireEvent.click(insert.getByRole('button', { name: new RegExp(`^${name}`) }));
    fireEvent.click(insert.getByRole('button', { name: 'Done' }));

    const mateTo = (base: string, basePoint: string, moving: string, movingPoint: string, kind: string, axis: string, limit: [string, string], label: string) => {
      command('Mate');
      choose('Base component', base);
      choose('Base point', basePoint);
      choose('Moving component', moving);
      choose('Moving point', movingPoint);
      choose('Mate type', kind);
      choose('Axis', axis);
      choose('Motion', 'Driven: an actuator moves it');
      fireEvent.change(screen.getByRole('textbox', { name: label + ' minimum' }), { target: { value: limit[0] } });
      fireEvent.change(screen.getByRole('textbox', { name: label + ' maximum' }), { target: { value: limit[1] } });
      fireEvent.click(screen.getByRole('button', { name: 'Create mate' }));
    };
    mateTo('Gripper body', '+Z face', 'Drive pinion', '−Z face', 'Revolute', 'Z', ['0', '90'], 'Rotation limit');
    mateTo('Gripper body', '+Y face', 'Left jaw', '−Y face', 'Slider', 'Y', ['0', '20'], 'Travel limit');
    // Before it follows a pinion, a jaw is moved on its own, and its panel says how to change that.
    const rack = () => screen.getByRole('form', { name: 'Rack and pinion' });
    expect(within(rack()).getByRole('button', { name: 'Follow the pinion' })).toBeVisible();
    fireEvent.change(within(rack()).getByRole('textbox', { name: 'Pinion radius' }), { target: { value: '0' } });
    fireEvent.click(within(rack()).getByRole('button', { name: 'Follow the pinion' }));
    expect(rack()).toHaveTextContent('The pinion radius must be a number above zero.');
    fireEvent.change(within(rack()).getByRole('textbox', { name: 'Pinion radius' }), { target: { value: '8' } });
    fireEvent.click(within(rack()).getByRole('button', { name: 'Follow the pinion' }));
    expect(rack()).toHaveTextContent('Moved by the turn of Revolute 1');
    expect(rack()).toHaveTextContent('Its stroke over the pinion\'s limits: 0 to 12.57 mm.');
    // It has no freedom of its own now: its travel is read only.
    expect(screen.getByRole('textbox', { name: 'Travel (mm)' })).toHaveAttribute('readonly');
    expect(screen.getByRole('slider', { name: 'Travel slider' })).toBeDisabled();
    expect(screen.queryByRole('form', { name: 'Drive' })).not.toBeInTheDocument();

    mateTo('Gripper body', '−Y face', 'Right jaw', '+Y face', 'Slider', 'Y', ['-20', '0'], 'Travel limit');
    fireEvent.click(within(rack()).getByRole('checkbox', { name: 'Slides the other way' }));
    fireEvent.change(within(rack()).getByRole('textbox', { name: 'Pinion radius' }), { target: { value: '8' } });
    fireEvent.click(within(rack()).getByRole('button', { name: 'Follow the pinion' }));
    // The body is anchored: one freedom is left, the pinion's turn.
    expect(summary()).toHaveTextContent('Degrees of freedom1');

    const centerOf = (name: RegExp) => {
      fireEvent.click(tree().getByRole('button', { name }));
      return within(screen.getByRole('region', { name: 'Selected solid' })).getByText('Center X, Y, Z').nextSibling!.textContent!.split(',').map(Number);
    };
    const closed = [centerOf(/^Left jaw(,\s*\w+)?$/)[1]!, centerOf(/^Right jaw(,\s*\w+)?$/)[1]!];
    fireEvent.click(tree().getByRole('button', { name: /^Revolute 1/ }));
    const turn = screen.getByRole('textbox', { name: 'Rotation (°)' });
    fireEvent.change(turn, { target: { value: '45' } });
    fireEvent.keyDown(turn, { key: 'Enter' });
    const open = [centerOf(/^Left jaw(,\s*\w+)?$/)[1]!, centerOf(/^Right jaw(,\s*\w+)?$/)[1]!];
    expect(open[0]! - closed[0]!).toBeCloseTo(Math.PI * 2, 1);
    expect(open[1]! - closed[1]!).toBeCloseTo(-Math.PI * 2, 1);

    // The grasp point is on the body that holds the jaws, set between them and shown in the view.
    fireEvent.click(tree().getByRole('button', { name: /^Gripper body(,\s*\w+)?$/ }));
    const grasp = () => screen.getByRole('region', { name: 'Grasp point' });
    expect(grasp()).toHaveTextContent('Not set yet.');
    expect(spies.setGraspPoint).toHaveBeenLastCalledWith(null);
    fireEvent.click(within(grasp()).getByRole('button', { name: 'Set between the jaws' }));
    expect(grasp()).toHaveTextContent(/Set between the jaws, at -?[\d.]+, -?[\d.]+, -?[\d.]+ mm\./);
    expect(spies.setGraspPoint).toHaveBeenLastCalledWith([expect.any(Number), expect.any(Number), expect.any(Number)]);
    fireEvent.change(within(grasp()).getByRole('textbox', { name: 'Grasp point Z' }), { target: { value: 'tall' } });
    fireEvent.click(within(grasp()).getByRole('button', { name: 'Set position' }));
    expect(grasp()).toHaveTextContent('The grasp point needs a number for each of X, Y and Z.');
    fireEvent.change(within(grasp()).getByRole('textbox', { name: 'Grasp point Z' }), { target: { value: '55' } });
    fireEvent.click(within(grasp()).getByRole('button', { name: 'Set position' }));
    expect(grasp()).toHaveTextContent('Set by hand');
    expect(spies.setGraspPoint).toHaveBeenLastCalledWith([expect.any(Number), expect.any(Number), 55]);
    // A jaw offers no grasp point of its own.
    fireEvent.click(tree().getByRole('button', { name: /^Left jaw(,\s*\w+)?$/ }));
    expect(screen.queryByRole('region', { name: 'Grasp point' })).not.toBeInTheDocument();

    // The preview opens and closes both jaws from the one pinion, and says so.
    command('Preview motion');
    const scrub = (seconds: number) => fireEvent.change(screen.getByRole('slider', { name: 'Preview time' }), { target: { value: String(seconds) } });
    const strip = screen.getByRole('region', { name: 'Motion preview' });
    scrub(0);
    // It starts where the gripper is, a turn of 45°, and sweeps the pinion's range: both jaws, the same distance.
    expect(strip).toHaveTextContent('Gripper: 6.28 mm and 6.28 mm of travel on its jaws from closed.');
    scrub(1);
    expect(strip).toHaveTextContent('Gripper: 12.6 mm and 12.6 mm of travel on its jaws from closed.');
    fireEvent.click(screen.getByRole('button', { name: 'Stop preview' }));

    // One Undo takes back the grasp point, and another lets the right jaw move on its own again.
    command('Undo');
    command('Undo');
    fireEvent.click(tree().getByRole('button', { name: /^Gripper body(,\s*\w+)?$/ }));
    expect(grasp()).toHaveTextContent('Set between the jaws');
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
