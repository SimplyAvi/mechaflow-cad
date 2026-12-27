import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { saveDocument } from './documentFile';
import { newPart } from './documents';
import type { SceneEvents } from './SceneController';
import type { SketchPresentation } from './SketchScene';
import { loadSketchSolver } from './sketchSolver';

const spies = vi.hoisted(() => ({ events: null as unknown, setSketch: vi.fn(), setSelected: vi.fn(), setFilter: vi.fn(), setView: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setGhosts() {}
  setWiring() {}
  setParts() {}
  setView = spies.setView;
  setSelected = spies.setSelected;
  setDimensions() {}
  setSketch = spies.setSketch;
  setFilter = spies.setFilter;
  setSketchLabels() {}
  setRevolve() {} setGlyphs() {} setRelations() {}
  setPicking() {}
  setPoses() {}
  setJoint() {}
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; }
  setPinning() {} setPin() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  setExploded() {}
  fit() {}
  reveal() {}
  pin() { return () => {}; }
  dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const sketchShown = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;
const drawn = () => sketchShown().sketches[0].sketch;
const edges = () => sketchShown().sketches[0]?.sketch.entities.length;
const browser = () => within(screen.getByRole('navigation', { name: 'Sketch elements' }));
const pick = (name: string) => fireEvent.click(browser().getByRole('button', { name: new RegExp(`^${name}(,|$)`) }));
const relations = () => [...drawn().constraints, ...drawn().dimensions].map(item => item.kind).sort();
const newSketchOnXY = () => {
  command('New part');
  command('New sketch');
  fireEvent.click(screen.getByRole('button', { name: 'XY' }));
};
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const button = (name: string) => commands().getByRole('button', { name });
const command = (name: string) => fireEvent.click(button(name));
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const row = (name: string | RegExp) => tree().getByRole('button', { name });
const status = () => screen.getByRole('contentinfo');
const card = () => screen.getByRole('region', { name: 'Active document' });
const viewport = () => screen.getByRole('application', { name: '3D viewport' });
/** A key press where the focus is, as a browser delivers it. */
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body) =>
  fireEvent.keyDown(target, { key, ...init });
const undo = () => press('z', { ctrlKey: true });
const redo = () => press('Z', { ctrlKey: true, shiftKey: true });
const addPoint = (u: number, v: number) => {
  if (!screen.queryByLabelText('Point U (mm)')) fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
  fireEvent.change(screen.getByLabelText('Point U (mm)'), { target: { value: String(u) } });
  fireEvent.change(screen.getByLabelText('Point V (mm)'), { target: { value: String(v) } });
  fireEvent.click(screen.getByRole('button', { name: 'Add point' }));
};

async function workspace() {
  await loadSketchSolver();
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
}

/** New part, then a 40 x 20 x 12 block, using hotkeys for every tool. */
function modelBlock() {
  command('New part');
  press('s');
  fireEvent.click(screen.getByRole('button', { name: 'XY' }));
  for (const [u, v] of [[0, 0], [40, 0], [40, 20], [0, 20]]) addPoint(u, v);
  act(() => viewport().focus());
  press('C', { shiftKey: true });
  press('Enter');
  press('e');
  fireEvent.change(screen.getByLabelText('Extrusion depth (mm)'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create extrusion' }));
}

describe('undo, redo and the keyboard', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('takes sketch points back one at a time, then puts them back', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    fireEvent.click(screen.getByRole('button', { name: 'XY' }));
    for (const [u, v] of [[0, 0], [40, 0], [40, 20]]) addPoint(u, v);
    expect(edges()).toBe(2);
    undo();
    expect(edges()).toBe(1);
    expect(status()).toHaveTextContent('Undid Add point.');
    press('z', { metaKey: true });
    expect(edges()).toBe(0);
    redo();
    press('y', { ctrlKey: true });
    expect(edges()).toBe(2);
    redo();
    expect(status()).toHaveTextContent('Nothing to redo in this sketch.');
    command('Undo');
    expect(edges()).toBe(1);
  });

  it('leaves undo to a field while something is being typed in it', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    fireEvent.click(screen.getByRole('button', { name: 'XY' }));
    addPoint(0, 0);
    addPoint(40, 0);
    const field = screen.getByLabelText('Point U (mm)');
    fireEvent.change(field, { target: { value: '7' } });
    expect(press('z', { ctrlKey: true }, field)).toBe(true);
    expect(edges()).toBe(1);
    // Once the point is added the field has nothing of its own to take back.
    fireEvent.click(screen.getByRole('button', { name: 'Add point' }));
    expect(press('z', { ctrlKey: true }, field)).toBe(false);
    expect(edges()).toBe(1);
  });

  it('steps back through sketch, extrude, depth and rename as document edits', async () => {
    await workspace();
    modelBlock();
    press('e');
    fireEvent.change(screen.getByLabelText('Extrusion depth (mm)'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply depth' }));
    const name = screen.getByLabelText('Document name');
    fireEvent.change(name, { target: { value: 'Bracket' } });
    fireEvent.blur(name);
    expect(button('Undo')).toHaveAccessibleDescription(/Undo Rename/);

    undo();
    expect(screen.getByLabelText('Document name')).toHaveValue('Part 1');
    undo();
    expect(row(/Extrude, ?12 mm/)).toBeVisible();
    undo();
    expect(tree().queryByRole('button', { name: /Extrude/ })).not.toBeInTheDocument();
    expect(row(/^Sketch/)).toBeVisible();
    undo();
    expect(tree().getByText('No features yet. Start with a sketch.')).toBeVisible();
    expect(button('Undo')).toHaveAttribute('aria-disabled', 'true');

    for (let i = 0; i < 4; i++) redo();
    expect(screen.getByLabelText('Document name')).toHaveValue('Bracket');
    expect(row(/Extrude, ?30 mm/)).toBeVisible();
  });

  it('a new edit after undo discards the redo branch', async () => {
    await workspace();
    modelBlock();
    undo();
    press('e');
    fireEvent.change(screen.getByLabelText('Extrusion depth (mm)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create extrusion' }));
    expect(button('Redo')).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows Saved again when undo returns to the saved document, and saves an undone state', async () => {
    await workspace();
    modelBlock();
    press('s', { ctrlKey: true });
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1 · revision 1'));
    undo();
    expect(card()).toHaveTextContent('Unsaved changes');
    redo();
    expect(card()).not.toHaveTextContent('Unsaved changes');
    undo();
    press('s', { ctrlKey: true });
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1 · revision 2'));
    expect(tree().queryByRole('button', { name: /Extrude/ })).not.toBeInTheDocument();
    // History survives the save.
    redo();
    expect(row(/Extrude, ?12 mm/)).toBeVisible();
    press('s', { ctrlKey: true });
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1 · revision 3'));
  });

  it('undoes edits to a document opened from the device in the desktop app', async () => {
    const part = saveDocument({ ...newPart('From disk') });
    vi.stubGlobal('mechaflowProject', {
      currentProject: async () => ({ available: true, context: 'c', name: 'Project' }),
      importFromDevice: async () => ({ filename: 'disk.mfpart.json', bytes: new TextEncoder().encode(JSON.stringify(part)) }),
    });
    await workspace();
    command('Open…');
    fireEvent.click(screen.getByRole('button', { name: 'Open from device…' }));
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('From disk'));
    expect(button('Export…')).toBeVisible();
    const name = screen.getByLabelText('Document name');
    fireEvent.change(name, { target: { value: 'Renamed' } });
    fireEvent.blur(name);
    undo();
    expect(screen.getByLabelText('Document name')).toHaveValue('From disk');
  });

  it('keeps one history per open document', async () => {
    await workspace();
    modelBlock();
    command('New part');
    expect(button('Undo')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Open documents' })).getByRole('button', { name: /^Part 1/ }));
    expect(button('Undo')).toHaveAccessibleDescription(/Undo Extrude/);
  });

  it('takes back every drawing tool one placed point at a time', async () => {
    await workspace();
    newSketchOnXY();
    for (const [key, points, count] of [['r', [[0, 0], [40, 20]], 4], ['c', [[80, 0], [90, 0]], 5], ['a', [[0, 40], [20, 40], [10, 50]], 6], ['l', [[60, 40], [70, 50]], 7]] as const) {
      press(key);
      const before = edges();
      for (const [u, v] of points) addPoint(u, v);
      expect(edges()).toBe(count);
      for (let i = 0; i < points.length; i++) undo();
      expect(edges()).toBe(before);
      for (let i = 0; i < points.length; i++) redo();
      expect(edges()).toBe(count);
      // Leave no run of edges for the next tool to continue.
      press('v');
    }
  });

  it('brings back the tool that was placing a shape when undo restores its clicks', async () => {
    await workspace();
    newSketchOnXY();
    press('r');
    addPoint(0, 0);
    addPoint(40, 20);
    press('c');
    undo();
    expect(button('Rectangle')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Sketch' })).toHaveTextContent('Place the opposite corner.');
  });

  it('undoes and redoes constraints, dimensions and deletions', async () => {
    await workspace();
    newSketchOnXY();
    addPoint(10, 10);
    addPoint(50, 13);
    press('v');
    pick('Line 1');
    command('Horizontal');
    const level = () => drawn().points.map(point => point.uv[1]);
    expect(relations()).toEqual(['horizontal']);
    expect(level()[0]).toBeCloseTo(level()[1]);
    undo();
    expect(status()).toHaveTextContent('Undid Horizontal constraint.');
    expect(relations()).toEqual([]);
    expect(level()).toEqual([10, 13]);
    redo();
    expect(relations()).toEqual(['horizontal']);

    pick('Line 1');
    press('d');
    fireEvent.change(screen.getByLabelText('Distance (mm)'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply dimension' }));
    expect(relations()).toEqual(['distance', 'horizontal']);
    undo();
    expect(relations()).toEqual(['horizontal']);
    redo();
    expect(relations()).toEqual(['distance', 'horizontal']);

    fireEvent.click(browser().getByRole('button', { name: /^Remove Horizontal/ }));
    expect(relations()).toEqual(['distance']);
    undo();
    expect(relations()).toEqual(['distance', 'horizontal']);

    pick('Line 1');
    press('Delete');
    expect(edges()).toBe(0);
    expect(relations()).toEqual([]);
    undo();
    expect(edges()).toBe(1);
    expect(relations()).toEqual(['distance', 'horizontal']);
    redo();
    expect(edges()).toBe(0);
  });

  it('gives no two commands on screen the same hotkey', async () => {
    await workspace();
    const unique = () => {
      // New sketch and Edit sketch, Extrude and Edit depth, share a key; only one of each can run.
      const keys = [...document.querySelectorAll<HTMLElement>('[aria-keyshortcuts]')]
        .filter(item => item.getAttribute('aria-disabled') !== 'true').map(item => item.getAttribute('aria-keyshortcuts'));
      expect(keys).toEqual([...new Set(keys)]);
    };
    modelBlock();
    unique();
    press('s');
    pick('Line 1');
    unique();
    expect(button('Rectangle')).toHaveAttribute('aria-keyshortcuts', 'R');
    expect(button('Circle')).toHaveAttribute('aria-keyshortcuts', 'C');
    expect(button('Close profile')).toHaveAttribute('aria-keyshortcuts', 'Shift+C');
  });

  it('Escape closes an editor, steps back through the sketch, then discards an empty one', async () => {
    await workspace();
    command('New part');
    press('s');
    fireEvent.click(screen.getByRole('button', { name: 'XY' }));
    press('a');
    expect(button('Arc')).toHaveAttribute('aria-pressed', 'true');
    press('l');
    act(() => events().onSketchPoint([0, 0], 1));
    act(() => events().onSketchPoint([40, 0], 1));
    // The open run ends, then the tool is put away.
    press('Escape');
    press('Escape');
    expect(button('Select')).toHaveAttribute('aria-pressed', 'true');
    pick('Line 1');
    press('d');
    expect(screen.getByLabelText('Distance (mm)')).toBeVisible();
    press('Escape');
    expect(screen.queryByLabelText('Distance (mm)')).not.toBeInTheDocument();
    press('Escape');
    expect(browser().getByRole('button', { name: /^Line 1/ })).toHaveAttribute('aria-pressed', 'false');
    press('Escape');
    expect(status()).toHaveTextContent('The drawing is kept.');
    pick('Line 1');
    press('Backspace');
    press('Escape');
    expect(screen.queryByRole('region', { name: 'Sketch' })).not.toBeInTheDocument();
  });

  it('filters what a pick selects and measures the face or edge', async () => {
    await workspace();
    modelBlock();
    const filters = within(screen.getByRole('toolbar', { name: 'Selection filter' }));
    const bodyId = spies.setSelected.mock.lastCall![0] as string;
    press('F', { shiftKey: true });
    expect(filters.getByRole('button', { name: 'Faces' })).toHaveAttribute('aria-pressed', 'true');
    expect(spies.setFilter).toHaveBeenLastCalledWith('face');
    act(() => events().onSelect(bodyId, 'face-end'));
    const face = screen.getByRole('region', { name: 'Selected face' });
    expect(face).toHaveTextContent('Extruded face');
    expect(face).toHaveTextContent('800 mm²');
    expect(row(/Extrude/)).toHaveAttribute('aria-current', 'true');

    fireEvent.click(filters.getByRole('button', { name: 'Edges' }));
    expect(screen.queryByRole('region', { name: 'Selected face' })).not.toBeInTheDocument();
    act(() => events().onSelect(bodyId, 'edge-0'));
    expect(screen.getByRole('region', { name: 'Selected edge' })).toHaveTextContent('40 mm');
    press('Escape');
    expect(screen.queryByRole('region', { name: 'Selected edge' })).not.toBeInTheDocument();
  });

  it('makes the tree one tab stop, walked with arrows', async () => {
    await workspace();
    modelBlock();
    const stops = () => within(screen.getByRole('navigation', { name: 'Feature tree' })).getAllByRole('button').filter(item => item.tabIndex === 0);
    // The selected row and its own toggle.
    expect(stops().map(item => item.getAttribute('aria-label') ?? item.textContent)).toEqual(['Extrude, 12 mm', 'Hide solid']);
    const extrude = row(/^Extrude/);
    act(() => extrude.focus());
    press('ArrowRight');
    expect(row('Hide solid')).toHaveFocus();
    press('ArrowLeft');
    expect(extrude).toHaveFocus();
    press('ArrowUp');
    expect(row(/^Sketch/)).toHaveFocus();
    press('Home');
    expect(row('Hide datum planes')).toHaveFocus();
    press('ArrowDown');
    expect(row('XY plane')).toHaveFocus();
    press('ArrowLeft');
    expect(row('Hide datum planes')).toHaveFocus();
    act(() => row(/^Sketch/).focus());
    press('ArrowRight');
    press('ArrowDown');
    expect(extrude).toHaveFocus();
  });

  it('makes the sketch list one tab stop, walked with arrows', async () => {
    await workspace();
    newSketchOnXY();
    press('r');
    addPoint(0, 0);
    addPoint(40, 20);
    const stops = () => browser().getAllByRole('button').filter(item => item.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    act(() => stops()[0].focus());
    press('ArrowDown');
    expect(browser().getByRole('button', { name: /^Line 2,/ })).toHaveFocus();
    press('End');
    press('ArrowRight');
    expect(document.activeElement).toHaveAccessibleName(/^Remove /);
    expect(stops()).toHaveLength(2); // the row and its own Remove
  });

  it('makes each toolbar one tab stop', async () => {
    await workspace();
    modelBlock();
    for (const name of ['CAD commands', 'View', 'Selection filter']) {
      const toolbar = screen.getByRole('toolbar', { name });
      expect([...toolbar.querySelectorAll('button:not([role="tab"]), select')].filter(item => (item as HTMLElement).tabIndex === 0)).toHaveLength(1);
    }
    // The command tabs are a stop of their own, walked with arrows.
    expect(screen.getAllByRole('tab').filter(item => item.tabIndex === 0)).toHaveLength(1);
    act(() => button('New part').focus());
    press('ArrowRight');
    expect(button('New assembly')).toHaveFocus();
    expect(button('New assembly').tabIndex).toBe(0);
    expect(button('New part').tabIndex).toBe(-1);
  });

  it('names each hotkey on its button and lets single keys be turned off', async () => {
    await workspace();
    command('New part');
    expect(button('New sketch')).toHaveAttribute('aria-keyshortcuts', 'S');
    expect(button('New sketch')).toHaveAccessibleDescription(/New sketch S/);
    expect(button('Undo')).toHaveAttribute('aria-keyshortcuts', 'Control+Z');
    press('7');
    expect(spies.setView).toHaveBeenLastCalledWith('isometric');
    press('?', { shiftKey: true });
    const help = screen.getByRole('dialog');
    expect(within(help).getAllByRole('button')[0]).toHaveAccessibleName('Close');
    fireEvent.click(within(help).getByRole('checkbox', { name: 'Single-key shortcuts' }));
    fireEvent.click(within(help).getByRole('button', { name: 'Close' }));
    act(() => { (help as HTMLDialogElement).close(); });
    expect(button('New sketch')).not.toHaveAttribute('aria-keyshortcuts');
    press('s');
    expect(screen.queryByRole('region', { name: 'Sketch' })).not.toBeInTheDocument();
    press('z', { ctrlKey: true });
    expect(status()).toHaveTextContent('Nothing to undo.');
  });

  it('keeps focus on screen when the control that had it goes away', async () => {
    await workspace();
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Standard robotics' }));
    const start = within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Sketch a part' });
    act(() => start.focus());
    fireEvent.click(start);
    // Straight into the sketch, where choosing a plane is next.
    await waitFor(() => expect(screen.getByRole('button', { name: 'XY' })).toHaveFocus());
    drawAndFinishBlock();
    expect(viewport()).toHaveFocus();
  });

  it('says why a hotkey cannot run, and offers to show a hidden solid', async () => {
    await workspace();
    press('e');
    expect(status()).toHaveTextContent('Open or create a document first.');
    modelBlock();
    press('h');
    expect(screen.getByRole('heading', { name: 'Everything is hidden' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show solid' }));
    expect(screen.queryByRole('heading', { name: 'Everything is hidden' })).not.toBeInTheDocument();
  });
});

/** From a sketch waiting for its plane: draw the block's profile and finish. */
function drawAndFinishBlock() {
  fireEvent.click(screen.getByRole('button', { name: 'XY' }));
  for (const [u, v] of [[0, 0], [40, 0], [40, 20], [0, 20]]) addPoint(u, v);
  const close = within(screen.getByRole('region', { name: 'Sketch' })).getByRole('button', { name: 'Close profile' });
  act(() => close.focus());
  fireEvent.click(close);
  const finish = within(screen.getByRole('region', { name: 'Sketch' })).getByRole('button', { name: 'Finish sketch' });
  act(() => finish.focus());
  fireEvent.click(finish);
}
