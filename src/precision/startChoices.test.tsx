// Where a design starts: four ways in, none of which asks anything first, and requirements
// that any design can be given. See docs/frontend.md.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { parseDocument } from './documentFile';

vi.mock('./SceneController', () => ({ SceneController: class {
  setParts() {} setView() {} setSelected() {} setDimensions() {} setSketch() {} setFilter() {} setSketchLabels() {} setGlyphs() {}
  setPicking() {} setPoses() {} setGhosts() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} showArea() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {}
  setResult() {} setStudyMarks() {} setWiring() {} setRelations() {} setRevolve() {} reveal() {} setExploded() {} fit() {} dispose() {}
} }));

const workspace = async () => {
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
  await waitFor(() => expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible());
  return { memory, view, openWorkspace };
};

const click = (name: string | RegExp, scope = screen.getByRole('main')) => fireEvent.click(within(scope).getByRole('button', { name }));
const start = () => screen.getByRole('region', { name: 'Start a design' });
/** Who it is for comes first: standard robotics opens the four ways to start a machine. */
const robotics = (scope: HTMLElement = start()) => fireEvent.click(within(scope).getByRole('button', { name: 'Standard robotics' }));
const command = (name: string) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name }));
const documentName = () => screen.getByLabelText('Document name');
const openTabs = () => screen.getByRole('navigation', { name: 'Open documents' });
const requirementsTab = () => {
  fireEvent.click(screen.getByRole('tab', { name: 'Requirements' }));
  return screen.getByRole('region', { name: 'Requirements' });
};
const add = (label: string, value: string, unit = '') => {
  fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
  const form = within(screen.getByRole('form', { name: 'Add a requirement' }));
  fireEvent.change(form.getByRole('combobox', { name: 'Name' }), { target: { value: label } });
  fireEvent.change(form.getByRole('textbox', { name: 'Value' }), { target: { value } });
  fireEvent.change(form.getByRole('textbox', { name: 'Unit (optional)' }), { target: { value: unit } });
  fireEvent.click(form.getByRole('button', { name: 'Add' }));
};

describe('the ways to start a design', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('asks who it is for first, with the sentence below, and offers four ways to start a machine', async () => {
    await workspace();
    expect(within(within(start()).getByRole('list', { name: 'Who it is for' })).getAllByRole('button').map(way => way.textContent))
      .toEqual([expect.stringMatching(/^Design for a person/), expect.stringMatching(/^Standard robotics/)]);
    expect(within(start()).queryByRole('list', { name: 'Ways to start' })).not.toBeInTheDocument();
    expect(within(start()).getByRole('textbox', { name: 'What are you building?' })).toBeVisible();
    robotics();
    expect(within(start()).getByRole('button', { name: 'Sketch a part' })).toHaveFocus();
    const ways = within(within(start()).getByRole('list', { name: 'Ways to start' })).getAllByRole('button');
    expect(ways.map(way => way.getAttribute('aria-labelledby') && document.getElementById(way.getAttribute('aria-labelledby')!)!.textContent))
      .toEqual(['Sketch a part', 'Lay out a machine', 'Use a starter', 'Measure something']);
    expect(within(start()).getByRole('textbox', { name: 'What are you building?' })).toBeVisible();
  });

  it('opens a new part with its sketch waiting for a plane', async () => {
    await workspace();
    robotics();
    click('Sketch a part');
    await waitFor(() => expect(screen.getByRole('button', { name: 'XY' })).toHaveFocus());
    expect(openTabs()).toHaveTextContent('Part 1');
  });

  it('opens an empty assembly to lay a machine out in, with the link tool in hand', async () => {
    await workspace();
    robotics();
    click('Lay out a machine');
    expect(documentName()).toHaveValue('Assembly 1');
    const panel = await screen.findByRole('complementary', { name: 'Layout' });
    expect(within(panel).getByRole('button', { name: 'Link' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('region', { name: 'This assembly is empty' })).not.toBeInTheDocument();
    // Closing the panel leaves an empty assembly, which offers the drawing again.
    fireEvent.click(within(panel).getByRole('button', { name: 'Close layout' }));
    const empty = screen.getByRole('region', { name: 'This assembly is empty' });
    expect(within(empty).queryByRole('button', { name: /part tree/i })).not.toBeInTheDocument();
    fireEvent.click(within(empty).getByRole('button', { name: 'Draw the layout' }));
    expect(screen.getByRole('complementary', { name: 'Layout' })).toBeVisible();
  });

  it('keeps an empty assembly’s own heading and buttons once it is given a requirement', async () => {
    await workspace();
    const unchanged = () => {
      const empty = screen.getByRole('region', { name: 'This assembly is empty' });
      expect(empty).toHaveTextContent('Add parts you draw');
      expect(empty).not.toHaveTextContent('Its requirements are recorded');
      expect(within(empty).getAllByRole('button').map(button => button.textContent))
        .toEqual(['Draw the layout', 'Insert a standard part', 'Insert component…']);
    };
    robotics();
    click('Lay out a machine');
    fireEvent.click(await screen.findByRole('button', { name: 'Close layout' }));
    add('Waterproof depth', '2', 'm');
    expect(requirementsTab()).toHaveTextContent(/Waterproof depth.*2 m/);
    unchanged();
    command('New assembly');
    add('Waterproof depth', '2', 'm');
    unchanged();
  });

  it('starts from a starter with what it assumes, its plan waiting for review', async () => {
    await workspace();
    robotics();
    click('Use a starter');
    const starters = screen.getByRole('group', { name: 'Choose a starter' });
    expect(within(starters).getAllByRole('button')[0]).toHaveFocus();
    fireEvent.keyDown(starters, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Use a starter' })).toHaveFocus();

    click('Use a starter');
    click('Industrial pick-and-place');
    expect(documentName()).toHaveValue('Pick-and-place arm');
    expect(screen.getByRole('region', { name: /proposed (part|system) tree/i })).toBeVisible();
    const requirements = requirementsTab();
    expect(requirements).toHaveTextContent(/Kind.*You said.*Industrial pick-and-place/);
    expect(requirements).toHaveTextContent(/Payload.*Assumed.*2 kg/);
    expect(requirements).not.toHaveTextContent('“');
    // It comes drawn: the Layout panel lists the arm's joints, none with a motor chosen, and Undo takes the drawing back.
    command('Layout');
    const joints = () => within(screen.getByRole('complementary', { name: 'Layout' })).queryByRole('region', { name: 'Joints' });
    expect(within(joints()!).getAllByRole('listitem')).toHaveLength(4);
    expect(joints()!).toHaveTextContent(/Waist.*No motor.*Elbow/);
    command('Undo');
    expect(joints()).not.toBeInTheDocument();
  });

  it('keeps a starter’s design through a save and a new page', async () => {
    const { view, openWorkspace } = await workspace();
    robotics();
    click('Use a starter');
    click('Robot hand or gripper');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Robot gripper'));
    view.unmount();
    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await waitFor(() => expect(documentName()).toHaveValue('Robot gripper'));
    expect(requirementsTab()).toHaveTextContent(/Fingers.*Assumed.*3/);
  });

  it('offers the same three from New design', async () => {
    await workspace();
    command('New part');
    command('New design…');
    const dialog = screen.getByRole('dialog', { name: 'New design' });
    robotics(dialog);
    click('Sketch a part', dialog);
    expect(dialog).not.toHaveAttribute('open');
    await waitFor(() => expect(screen.getByRole('button', { name: 'XY' })).toHaveFocus());
    expect(openTabs()).toHaveTextContent('Part 2');
  });

  it('starts blank for a design of the user’s own kind, with no plan proposed or offered', async () => {
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'A cable-driven tentacle arm that sorts socks, 0.5 kg payload' } });
    click('Continue');
    fireEvent.click(within(screen.getByRole('group', { name: 'What kind of arm?' })).getByRole('radio', { name: 'Something else' }));
    // What the sentence gave is still asked about and recorded.
    expect(screen.getByRole('textbox', { name: 'Payload' })).toHaveValue('0.5');
    click('Create blank design');
    const empty = screen.getByRole('region', { name: 'Blank design' });
    expect(empty).toHaveTextContent('Add parts you draw, saved parts or standard ones');
    expect(within(empty).queryByRole('button', { name: /part tree/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /proposed (part|system) tree/i })).not.toBeInTheDocument();
    const requirements = requirementsTab();
    expect(requirements).toHaveTextContent(/Payload.*You said.*0\.5 kg/);
    expect(requirements).not.toHaveTextContent('Kind');
  });

  it('asks nothing before creating: a sentence no template reads still starts', async () => {
    await workspace();
    fireEvent.change(screen.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'A sock folding machine' } });
    click('Continue');
    click('Create blank design');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(documentName()).toHaveValue('New design');
  });
});

describe('requirements added by hand', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('can be given to any assembly, saved, and taken back with Undo', async () => {
    const { view, openWorkspace, memory } = await workspace();
    command('New assembly');
    expect(screen.queryByRole('tablist', { name: 'Design tree views' })).not.toBeInTheDocument();
    add('Waterproof depth', '2', 'm');
    expect(screen.getByRole('tab', { name: 'Requirements' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Requirements' })).toHaveTextContent(/Waterproof depth.*You said.*2 m/);
    add('payload', '3');
    add('Finish', 'matte black');
    add('Payload', '4', 'lb');
    const list = screen.getByRole('region', { name: 'Requirements' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(list).toHaveTextContent(/Payload.*You said.*4 lb/);
    expect(list).toHaveTextContent(/Finish.*You said.*matte black/);
    command('Undo');
    expect(screen.getByRole('region', { name: 'Requirements' })).toHaveTextContent(/Payload.*3 kg/);

    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Assembly 1'));
    const saved = [...memory.files.entries()].find(([path]) => path.endsWith('.mfassembly.json') && !path.includes('recovery'))!;
    const stored = parseDocument(new TextDecoder().decode(saved[1])).document;
    expect(stored.kind === 'assembly' && stored.brief?.requirements.map(item => item.id)).toEqual(['custom:waterproof depth', 'payload', 'custom:finish']);
    view.unmount();
    render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await waitFor(() => expect(documentName()).toHaveValue('Assembly 1'));
    expect(requirementsTab()).toHaveTextContent(/Waterproof depth.*2 m/);
  });

  it('says what is missing or unreadable, and Escape leaves', async () => {
    await workspace();
    command('New assembly');
    add('', '2');
    expect(screen.getByRole('alert')).toHaveTextContent('Name the requirement');
    expect(screen.getByRole('combobox', { name: 'Name' })).toHaveFocus();
    fireEvent.change(screen.getByRole('combobox', { name: 'Name' }), { target: { value: 'Reach' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Value' }), { target: { value: 'far' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Reach needs a number above zero.');
    fireEvent.change(screen.getByRole('textbox', { name: 'Value' }), { target: { value: '2' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Unit (optional)' }), { target: { value: 'kg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Reach is in m or mm or cm or in or ft.');
    fireEvent.keyDown(screen.getByRole('form', { name: 'Add a requirement' }), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Add a requirement' })).toHaveFocus();
  });
});
