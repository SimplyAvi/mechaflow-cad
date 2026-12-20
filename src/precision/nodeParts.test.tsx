import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { placeInHand } from '../test/placing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBrief } from '../intent/brief';
import { billOfMaterials } from '../library/bom';
import { choosePart } from '../library/breakdown';
import { insertItem } from '../library/part';
import { memoryProject } from '../test/memoryDirectory';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, resolvePart, type AssemblyDocument, type PartDocument } from './documents';
import { extruded } from '../test/drawingParts';
import { designOf, newerParts, nodeModel } from './nodeParts';
import PrecisionWorkspace from './PrecisionWorkspace';
import { acceptProposals, reopenProposal } from './proposals';
import { SavedDocuments } from './savedDocuments';
import { loadSketchSolver } from './sketchSolver';
import { acceptableIds, proposeSystemTree } from './systemTree';
import { removeInstance } from './mates';
import { updateComponent } from './useAssembly';
import { insertComponent } from './placeSources';

vi.mock('./SceneController', () => ({ SceneController: class {
  setSelected() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses() {} setParts() {} setPicking() {} setView() {}
  setDimensions() {} setSketch() {} setSketchLabels() {} setFilter() {} setRevolve() {} setGlyphs() {} setRelations() {} setGhosts() {} setWiring() {} setExploded() {} fit() {} reveal() {} uncover() {} dispose() {}
  pin() { return () => {}; }
} }));

const design = (): AssemblyDocument => {
  const brief = buildBrief({ statement: 'A robot gripper', domain: { id: 'hand', chosen: true }, kind: { id: 'robot', chosen: true }, entries: {} });
  const proposed = proposeSystemTree({ ...newAssembly('Gripper'), brief });
  return acceptProposals(proposed, acceptableIds(proposed));
};
const nodeNamed = (assembly: AssemblyDocument, name: string) => assembly.nodes.find(node => node.name === name)!;
const pinnedBy = (assembly: AssemblyDocument, name: string) => resolvePart(assembly, nodeNamed(assembly, name).part!);
/** A later saved version of a node's part, with a solid. */
const modeled = (assembly: AssemblyDocument, name: string, revision = 2) => {
  const part = structuredClone(pinnedBy(assembly, name)), id = `${part.id}:box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [40, 20, 10] }, metadata: {} }];
  part.body = { id: `${part.id}:body`, featureId: id, color: '#356caa' };
  return { ...part, revision, versionId: `${part.id}:v${revision}` };
};

describe('a tree node and its part', () => {
  it('follows the part it places, and the version the component moves to', () => {
    const accepted = design(), first = modeled(accepted, 'Gripper body');
    const { assembly, instanceId } = insertComponent(accepted, first);
    expect(nodeNamed(assembly, 'Gripper body').part!.versionId).toBe(first.versionId);
    // The empty version nothing refers to is gone, and every other node is untouched.
    expect(assembly.parts.filter(part => part.id === first.id)).toEqual([first]);
    expect(nodeNamed(assembly, 'Mounting flange')).toEqual(nodeNamed(accepted, 'Mounting flange'));
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(assembly)))).document).toEqual(assembly);

    const second = modeled(accepted, 'Gripper body', 3);
    const updated = updateComponent(assembly, instanceId, second);
    expect(nodeNamed(updated, 'Gripper body').part!.versionId).toBe(second.versionId);
    expect(updated.parts.filter(part => part.id === first.id)).toEqual([second]);

    const model = nodeModel(updated, nodeNamed(updated, 'Gripper body'), () => ({ unsaved: false }))!;
    expect(model.instances.map(instance => instance.id)).toEqual([instanceId]);
    expect(model.placeable).toEqual(second);
    expect(designOf(first.id, [updated])!.node.name).toBe('Gripper body');
    expect(designOf('elsewhere', [updated])).toBeUndefined();
    expect(nodeModel(updated, nodeNamed(updated, 'Finger drive'), () => ({ unsaved: false }))).toBeNull();
    // Accepting the node cannot be taken back once it has been built on.
    const proposal = updated.proposals.find(item => item.title === 'Gripper body')!;
    expect(() => reopenProposal(updated, proposal.id)).toThrow('changed since');
  });

  it('knows which components are behind the saved part', () => {
    const accepted = design(), first = modeled(accepted, 'Gripper body');
    const { assembly, instanceId } = insertComponent(accepted, first);
    const later = modeled(accepted, 'Gripper body', 3);
    expect([...newerParts(assembly, [later])]).toEqual([[instanceId, later]]);
    expect(newerParts(assembly, [first]).size).toBe(0);
    // A revision saved without a solid cannot be placed, so there is nothing to offer.
    expect(newerParts(assembly, [{ ...later, body: null }]).size).toBe(0);
    expect(newerParts(updateComponent(assembly, instanceId, later), [later]).size).toBe(0);
  });

  it('counts only the copy a node placed of a part the library shares', () => {
    const accepted = design(), { id } = nodeNamed(accepted, 'Drive bearing');
    const filled = insertItem(choosePart(accepted, id, 'bearing-6000zz'), 'bearing-6000zz');
    const at = (assembly: AssemblyDocument) => nodeModel(assembly, nodeNamed(assembly, 'Drive bearing'), () => ({ unsaved: false }))!;
    expect(filled.instances).toHaveLength(2);
    expect(at(filled).instances.map(instance => instance.id)).toEqual([`${id}:instance`]);

    // With its own copy gone the other one does not stand in, and placing restores it.
    const removed = removeInstance(filled, `${id}:instance`);
    expect(at(removed)).toMatchObject({ library: true, instances: [] });
    const restored = insertComponent(removed, at(removed).placeable!, id);
    expect(restored.instanceId).toBe(`${id}:instance`);
    expect(at(restored.assembly).instances).toHaveLength(1);
  });

  it('swaps a hand-modeled outline for the library part chosen later', () => {
    const accepted = design(), { id } = nodeNamed(accepted, 'Drive bearing');
    const outline = insertComponent(accepted, modeled(accepted, 'Drive bearing'));
    expect(outline.instanceId).toBe(`${id}:instance`);
    expect(billOfMaterials(outline.assembly).lines).toMatchObject([{ kind: 'standard', designation: 'No library part chosen', price: null }]);
    const chosen = choosePart(outline.assembly, id, 'bearing-6000zz');
    expect(chosen.instances.map(instance => instance.id)).toEqual([`${id}:instance`]);
    expect(chosen.instances[0].positionMm).toEqual(outline.assembly.instances[0].positionMm);
    expect(chosen.parts.filter(part => part.id === pinnedBy(accepted, 'Drive bearing').id)).toEqual([]);
  });
});

const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const click = (name: string, region?: string) => fireEvent.click(
  (region ? within(screen.getByRole('region', { name: region })) : screen).getByRole('button', { name }),
);
/** Brings a tab of the design tree forward. */
const showTab = (name: string) => {
  // A part has only the tree, so it offers no tabs.
  const found = screen.queryByRole('tab', { name });
  if (found && found.getAttribute('aria-selected') !== 'true') fireEvent.click(found);
};
const tree = () => { showTab('Tree'); return within(screen.getByRole('navigation', { name: 'Feature tree' })); };
const nodeRow = (name: string) => { showTab('Plan'); return within(screen.getByRole('tree', { name: 'System tree' })).getByRole('treeitem', { name }); };
const select = (name: string) => fireEvent.keyDown(nodeRow(name), { key: 'Enter' });
const panel = () => screen.getByRole('region', { name: 'Selected node' });
const card = () => screen.getByRole('region', { name: 'Active document' });

async function workspace(assembly: AssemblyDocument, ...parts: PartDocument[]) {
  await loadSketchSolver();
  const memory = memoryProject(), documents = new SavedDocuments(memory.workspace.project('projects/my-project'));
  const mount = async () => {
    const view = render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  for (const document of [...parts, assembly]) await documents.save(saveDocument(document), null);
  return { view: await mount(), mount, documents };
}

/** Sketch a rectangle on XY, extrude it and save, in the open part. */
async function modelBlock(name: string) {
  command('New sketch');
  click('XY');
  for (const [u, v] of [[0, 0], [40, 0], [40, 20], [0, 20]]) {
    if (!screen.queryByLabelText('Point U (mm)')) click('Enter coordinates', 'Sketch');
    fireEvent.change(screen.getByLabelText('Point U (mm)'), { target: { value: String(u) } });
    fireEvent.change(screen.getByLabelText('Point V (mm)'), { target: { value: String(v) } });
    click('Add point', 'Sketch');
  }
  click('Close profile', 'Sketch');
  command('Finish sketch');
  command('Extrude');
  fireEvent.change(screen.getByLabelText('Extrusion depth (mm)'), { target: { value: '12' } });
  click('Create extrusion');
  command('Save');
  await waitFor(() => expect(screen.getByText(`Saved ${name} · revision 2`)).toBeInTheDocument());
}

/** A design with one node's part already modeled as `modelBlock` leaves it, placed and saved, for a test
 * that is about what comes after. */
function withBlock(name: string) {
  const accepted = design(), made = extruded(name, { rectangle: [40, 20] }, 12), empty = pinnedBy(accepted, name);
  const part: PartDocument = { ...empty, datumPlanes: made.datumPlanes, features: made.features, body: made.body, revision: 2, versionId: `${empty.id}:v2` };
  return { part, assembly: insertComponent(accepted, part).assembly };
}

/** Open a node's part, model it, and place it from the design it came from. */
async function modelAndPlace(name: string, placed: 'Anchored' | 'Free') {
  select(name);
  expect(within(panel()).getByRole('status')).toHaveTextContent('No geometry yet.');
  expect(within(panel()).queryByRole('button', { name: 'Place in assembly' })).toBeNull();
  click('Open part', 'Selected node');
  await waitFor(() => expect(within(card()).getByRole('textbox', { name: 'Document name' })).toHaveValue(name));
  expect(card()).toHaveTextContent('Part of Gripper');
  expect(card()).toHaveTextContent('Not saved yet');
  await modelBlock(name);

  click('Back to design', 'Active document');
  await waitFor(() => expect(panel()).toHaveTextContent('Modeled, revision 2. Not placed yet.'));
  expect(nodeRow(name)).toHaveTextContent('Modeled');
  click('Place in assembly', 'Selected node');
  placeInHand();
  expect(tree().getByRole('button', { name: new RegExp(`^${name},\\s*${placed}$`) })).toBeVisible();
  expect(nodeRow(name)).toHaveTextContent('Placed');
}

describe('from a breakdown to placed parts', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('opens a node, models it and places it', async () => {
    await workspace(design());
    expect(screen.getByRole('heading', { name: 'Nothing is placed yet' })).toBeVisible();
    await modelAndPlace('Gripper body', 'Anchored');
  });

  it('places a second part as free, mates the two, and keeps both through a reload', async () => {
    const { part, assembly } = withBlock('Gripper body');
    const { view, mount, documents } = await workspace(assembly, part);
    await modelAndPlace('Finger 1 link', 'Free');
    select('Gripper body');
    expect(panel()).toHaveTextContent('Placed in the assembly.');
    click('Select component', 'Selected node');
    expect(screen.getByRole('region', { name: 'Selected solid' })).toBeVisible();

    command('Mate');
    const form = within(screen.getByRole('region', { name: 'New mate' }));
    const pick = (label: string, option: string) => fireEvent.change(form.getByRole('combobox', { name: label }), {
      target: { value: within(form.getByRole('combobox', { name: label })).getByRole<HTMLOptionElement>('option', { name: option }).value },
    });
    pick('Base component', 'Gripper body');
    pick('Moving component', 'Finger 1 link');
    click('Create mate');
    expect(tree().getByRole('button', { name: /^Revolute 1/ })).toBeVisible();

    command('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    const saved = (await documents.open())!.file.document as AssemblyDocument;
    expect(saved.instances.map(instance => instance.name)).toEqual(['Gripper body', 'Finger 1 link']);
    for (const instance of saved.instances) expect(resolvePart(saved, nodeNamed(saved, instance.name).part!).versionId).toBe(instance.reference.versionId);
    view.unmount();
    await mount();
    expect(nodeRow('Gripper body')).toHaveTextContent('Placed');
  });

  it('reaches the part from the ribbon, and reopens the one already open', async () => {
    await workspace(design());
    expect(commands().getByRole('button', { name: 'Open part' })).toHaveAttribute('aria-disabled', 'true');
    select('Gripper actuator');
    expect(panel()).toHaveTextContent('Choose a library part, or model its outline.');
    command('Open part');
    await waitFor(() => expect(within(card()).getByRole('textbox', { name: 'Document name' })).toHaveValue('Gripper actuator'));
    click('Back to design', 'Active document');
    await waitFor(() => expect(panel()).toBeVisible());
    command('Open part');
    await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Open documents' })).getAllByRole('listitem')).toHaveLength(2));
  });

  it('places a chosen library part again, and offers nothing to model', async () => {
    const accepted = design(), { id } = nodeNamed(accepted, 'Drive bearing');
    await workspace(removeInstance(choosePart(accepted, id, 'bearing-6000zz'), `${id}:instance`));
    select('Drive bearing');
    expect(within(panel()).getByRole('status')).toHaveTextContent('Chosen, not placed.');
    expect(within(panel()).queryByRole('button', { name: 'Open part' })).toBeNull();
    expect(commands().getByRole('button', { name: 'Open part' })).toHaveAttribute('aria-disabled', 'true');
    click('Place in assembly', 'Selected node');
    placeInHand();
    expect(nodeRow('Drive bearing')).toHaveTextContent('Placed');
    select('Drive bearing');
    expect(within(panel()).getByRole('button', { name: 'Change standard part' })).toBeVisible();
  });

  it('opens the page of a bought part from its component, where the design says what it uses it for', async () => {
    const accepted = design(), { id } = nodeNamed(accepted, 'Drive bearing');
    await workspace(removeInstance(choosePart(accepted, id, 'bearing-6000zz'), `${id}:instance`));
    select('Drive bearing');
    click('Place in assembly', 'Selected node');
    placeInHand();
    select('Drive bearing');
    click('Select component', 'Selected node');
    const solid = within(screen.getByRole('region', { name: 'Selected solid' }));
    // A bought part has no document of its own to open, so its page is read from the design.
    expect(solid.queryByRole('button', { name: 'Open part' })).toBeNull();
    fireEvent.click(solid.getByRole('button', { name: 'How the design uses this part' }));
    const page = await screen.findByRole('region', { name: /^How the design uses / });
    expect(within(page).getByRole('region', { name: 'In Gripper' })).toHaveTextContent('Used as Drive bearing');
    // It is the assembly on screen, so there is nothing to open.
    expect(within(page).queryByRole('button', { name: 'Open Gripper' })).toBeNull();
    expect(page).toHaveTextContent('No decision about this part is recorded in Gripper.');
    expect(page).toHaveTextContent('No wire ends on this part or is routed through it.');
    fireEvent.click(within(page).getByRole('button', { name: 'Close how the design uses this part' }));
    expect(screen.queryByRole('region', { name: /^How the design uses / })).toBeNull();
  });

  it('marks a placed part that was edited, in the tree and the list, until it is updated', async () => {
    const name = 'Finger 1 link';
    const { part, assembly } = withBlock(name);
    const { documents } = await workspace(assembly, part);
    // The plan and the tree each mark it, one tab at a time.
    const marks = () => screen.queryAllByText('Newer revision available');
    const updates = () => screen.queryAllByRole('button', { name: `Update to revision 3 for ${name}` });
    expect(marks()).toHaveLength(0);

    const editAndSave = async () => {
      select(name);
      click('Select component', 'Selected node');
      click('Open part', 'Selected solid');
      await waitFor(() => expect(within(card()).getByRole('textbox', { name: 'Document name' })).toHaveValue(name));
      fireEvent.click(tree().getByRole('button', { name: /^Extrude/ }));
      click('Edit depth');
      fireEvent.change(screen.getByLabelText('Extrusion depth (mm)'), { target: { value: '18' } });
      click('Apply depth');
      command('Save');
      await waitFor(() => expect(screen.getByText(`Saved ${name} · revision 3`)).toBeInTheDocument());
      click('Back to design', 'Active document');
      await waitFor(() => expect(marks()).toHaveLength(1));
    };
    await editAndSave();
    // Both places say so with nothing selected, and saying so has changed nothing.
    expect(nodeRow(name)).toHaveTextContent('Newer revision available');
    expect(nodeRow(name)).toHaveAccessibleDescription(/Newer revision available/);
    const row = () => tree().getByRole('button', { name: new RegExp(`^${name},`) });
    expect(row()).toHaveAccessibleDescription('Newer revision available');
    expect(marks()).toHaveLength(1);
    expect(card()).not.toHaveTextContent('Unsaved changes');
    const pinned = async () => ((await documents.open(assembly.id))!.file.document as AssemblyDocument).instances[0].reference.revision;
    expect(await pinned()).toBe(2);

    // A closed branch does not hide the mark.
    const group = nodeRow(name).parentElement!.closest<HTMLElement>('[role="treeitem"]')!;
    const branch = () => group;
    fireEvent.click(branch().querySelector('.system-twisty')!);
    expect(branch()).toHaveTextContent('Newer revision inside');
    fireEvent.click(branch().querySelector('.system-twisty')!);
    expect(branch()).not.toHaveTextContent('Newer revision inside');

    // Right reaches the button from the node and Left comes back.
    fireEvent.focus(nodeRow(name));
    nodeRow(name).focus();
    fireEvent.keyDown(nodeRow(name), { key: 'ArrowRight' });
    const [inTree] = updates();
    expect(inTree).toHaveFocus();
    expect(inTree).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(inTree, { key: 'ArrowLeft' });
    expect(nodeRow(name)).toHaveFocus();
    fireEvent.click(inTree);
    expect(marks()).toHaveLength(0);
    expect(nodeRow(name)).toHaveFocus();
    expect(screen.getByText('Updated to revision 3.')).toBeInTheDocument();

    // The update is one step, and the component list offers it too.
    command('Undo');
    expect(marks()).toHaveLength(1);
    row().focus();
    // Right opens the component's features, then reaches its study, then its update.
    fireEvent.keyDown(row(), { key: 'ArrowRight' });
    expect(row()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    const [inList] = updates();
    expect(inList).toHaveFocus();
    fireEvent.click(inList);
    expect(marks()).toHaveLength(0);
    expect(row()).toHaveFocus();
    command('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    expect(await pinned()).toBe(3);
  });
});
