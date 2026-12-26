import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';
import type { SketchPresentation } from './SketchScene';
import type { DimensionContent } from './ProjectedDimensions';
import type { SketchLabel } from './sketchLabels';
import { loadSketchSolver } from './sketchSolver';
import { addPoint } from '../test/workspaceSteps';

const spies = vi.hoisted(() => ({
  events: null as unknown,
  setParts: vi.fn(), setView: vi.fn(), setSelected: vi.fn(), setDimensions: vi.fn(), setSketch: vi.fn(), setSketchLabels: vi.fn(), setRevolve: vi.fn(), setGlyphs: vi.fn(), setRelations: vi.fn(), setPicking: vi.fn(), reveal: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setGhosts() {}
  setWiring() {}
  setParts = spies.setParts;
  setView = spies.setView;
  setSelected = spies.setSelected;
  setDimensions = spies.setDimensions;
  setSketch = spies.setSketch;
  setFilter() {}
  setSketchLabels = spies.setSketchLabels;
    setRevolve = spies.setRevolve;
  setGlyphs = spies.setGlyphs;
  setRelations = spies.setRelations;
  setPicking = spies.setPicking;
  fit() {}
  reveal = spies.reveal;
  setExploded() {}
  setPoses() {}
  setJoint() {}
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; }
  setPinning() {} setPin() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  pin() { return () => {}; }
  /** Seen from the side, with Z up the screen at ten pixels to the millimetre. */
  project([x, , z]: [number, number, number]) { return { x: x * 10, y: -z * 10 }; }
  dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const sketchShown = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;
const callout = () => spies.setDimensions.mock.lastCall![0] as DimensionContent | null;
const labels = () => (spies.setSketchLabels.mock.lastCall![0] as SketchLabel[]).map(label => label.text);
const browser = () => within(screen.getByRole('navigation', { name: 'Sketch elements' }));
const pick = (name: string) => fireEvent.click(browser().getByRole('button', { name: new RegExp(`^${name}(,|$)`) }));
const definition = () => within(screen.getByRole('region', { name: 'Sketch' })).getAllByRole('status')[0];
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const ribbonTab = (name: string) => fireEvent.click(commands().getByRole('tab', { name }));
const click = (name: string, region?: string) => fireEvent.click(
  (region ? within(screen.getByRole('region', { name: region })) : screen).getByRole('button', { name }),
);
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const row = (name: string | RegExp) => tree().getByRole('button', { name });
const status = () => screen.getByRole('contentinfo');
const unavailable = (name: string) => expect(commands().getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
const enterLength = (label: string, value: string, submit: string) => {
  const field = screen.getByRole('textbox', { name: label });
  fireEvent.change(field, { target: { value } });
  fireEvent.click(within(field.closest<HTMLElement>('section, form')!).getByRole('button', { name: submit }));
};

async function workspace() {
  await loadSketchSolver();
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  const mount = async () => {
    const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  const view = await mount();
  return { view, mount, documents: new SavedDocuments(memory.workspace.project('projects/my-project')) };
}

/** A 40 x 20 rectangle on XY, entered by keyboard. */
function sketchRectangle() {
  command('New part');
  command('New sketch');
  click('XY');
  for (const [u, v] of [[0, 0], [40, 0], [40, 20], [0, 20]]) addPoint(u, v);
  click('Close profile', 'Sketch');
}
function extrudedPart(depth = '12') {
  sketchRectangle();
  command('Finish sketch');
  command('Extrude');
  enterLength('Extrusion depth (mm)', depth, 'Create extrusion');
}

describe('sketch and extrude a part', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('goes plane, sketch, extrude, tree, save and back after a reload', async () => {
    const store = await workspace();
    command('New part');
    expect(tree().getByText('No features yet. Start with a sketch.')).toBeVisible();
    command('New sketch');
    expect(sketchShown()).toMatchObject({ mode: 'pick-plane', planes: ['XY', 'XZ', 'YZ'] });
    act(() => events().onPlanePick('XZ'));
    expect(sketchShown()).toMatchObject({ mode: 'draw', activePlane: 'XZ' });
    // The camera turns to face the plane, so U is right and V is up.
    expect(spies.setView).toHaveBeenLastCalledWith('front');

    for (const uv of [[0, 0], [40.3, 0.2], [39.8, 20.1], [0, 20]] as [number, number][]) act(() => events().onSketchPoint(uv, 2));
    // A click near the start point closes onto it.
    act(() => events().onSketchPoint([0.4, 0.3], 2));
    expect(screen.getByText('Loop closed. Finish the sketch.')).toBeVisible();
    command('Finish sketch');
    expect(row(/^Sketch/)).toHaveAttribute('aria-current', 'true');
    expect(spies.setView).toHaveBeenLastCalledWith('isometric');
    expect(screen.getByRole('region', { name: 'Next step' })).toBeVisible();

    command('Extrude');
    enterLength('Extrusion depth (mm)', '12', 'Create extrusion');
    expect(row(/Extrude, ?12 mm/)).toHaveAttribute('aria-current', 'true');
    expect(spies.setParts.mock.lastCall![0]).toMatchObject([{ feature: { kind: 'profile-extrusion', plane: 'XZ', depthMm: 12 } }]);
    const solid = screen.getByRole('region', { name: 'Selected solid' });
    expect(solid).toHaveTextContent('Size U40 mm');
    expect(solid).toHaveTextContent('Size V20 mm');
    expect(solid).toHaveTextContent('Depth12 mm');
    expect(solid).toHaveTextContent('9,600 mm³');
    expect(callout()!.text).toBe('40 × 20 × 12 mm');
    // The finished sketch is consumed by the solid and hidden until asked for.
    expect(sketchShown().sketches).toEqual([]);

    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1'));
    expect((await store.documents.open())!.file.document).toMatchObject({ features: [{ kind: 'sketch' }, { kind: 'extrude', depthMm: 12 }] });
    store.view.unmount();
    await store.mount();
    expect(row(/^Sketch/)).toBeVisible();
    fireEvent.click(row(/Extrude, ?12 mm/));
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('Depth12 mm');
  });

  it('leaves the camera alone while a first depth is typed and confirmed', async () => {
    await workspace();
    sketchRectangle();
    command('Finish sketch');
    command('Extrude');
    expect(spies.setView).toHaveBeenLastCalledWith('isometric');
    spies.setView.mockClear();
    spies.reveal.mockClear();
    const drafted = () => (spies.setParts.mock.lastCall![0] as unknown[]).length;
    for (const [text, solids] of [['', 0], ['0', 0], ['0.', 0], ['0.5', 1]] as const) {
      fireEvent.change(screen.getByLabelText('Extrusion depth (mm)'), { target: { value: text } });
      expect(drafted()).toBe(solids);
    }
    expect(spies.reveal).not.toHaveBeenCalled();
    click('Create extrusion');
    expect(row(/Extrude, ?0.5 mm/)).toHaveAttribute('aria-current', 'true');
    expect(spies.setView).not.toHaveBeenCalled();
    // Keeps the angle, and refits only a solid that outgrew the view.
    expect(spies.reveal).toHaveBeenCalledOnce();
  });

  it('offers a typed size only while typing a number would set one', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XZ');
    const offered = () => screen.queryByText(/Type a size for an exact one/) !== null;
    const typeDigit = () => fireEvent.keyDown(document.body, { key: '5' });
    const boxOpen = () => screen.queryByRole('form', { name: 'Exact size' }) !== null;

    command('Rectangle');
    expect(screen.getByText(/^Click or drag to draw.*Alt-drag to orbit/)).toBeVisible();
    expect(offered()).toBe(false);
    typeDigit();
    expect(boxOpen()).toBe(false);
    act(() => events().onSketchPoint([0, 0], 2));
    expect(offered()).toBe(true);
    typeDigit();
    expect(boxOpen()).toBe(true);
    act(() => events().onSketchPoint([40, 20], 2));
    expect(offered()).toBe(false);

    command('Centerline');
    act(() => events().onSketchPoint([60, 0], 2));
    expect(screen.getByText(/^Click or drag to draw.*Alt-drag to orbit/)).toBeVisible();
    expect(offered()).toBe(false);
    typeDigit();
    expect(boxOpen()).toBe(false);
  });

  it('keeps the tree and the viewport selection together', async () => {
    await workspace();
    extrudedPart();
    const bodyId = spies.setSelected.mock.lastCall![0] as string;
    act(() => events().onSelect(null));
    expect(tree().queryByRole('button', { current: true })).not.toBeInTheDocument();
    act(() => events().onSelect(bodyId));
    expect(row(/Extrude/)).toHaveAttribute('aria-current', 'true');

    fireEvent.click(row(/Sketch/));
    expect(spies.setSelected).toHaveBeenLastCalledWith(null, undefined);
    expect(sketchShown().sketches).toMatchObject([{ plane: 'XY', highlighted: true }]);
    fireEvent.click(row('YZ plane'));
    expect(sketchShown()).toMatchObject({ planes: ['YZ'], activePlane: 'YZ' });

    // Up and down walk the rows.
    row('XY plane').focus();
    fireEvent.keyDown(row('XY plane'), { key: 'ArrowDown' });
    expect(row('XZ plane')).toHaveFocus();
    fireEvent.keyDown(row('XZ plane'), { key: 'End' });
    // The part's study closes the tree.
    expect(row(/^Study/)).toHaveFocus();
  });

  it('constrains a rectangle to fully defined, over-defines it and recovers', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    command('Rectangle');
    addPoint(0, 0);
    addPoint(60, 20);
    expect(definition()).toHaveTextContent('Under-defined · 2 sizes or positions left');
    command('Select');
    pick('Line 1');
    expect(browser().getByRole('button', { name: /^Line 1/ })).toHaveAttribute('aria-pressed', 'true');
    command('Dimension');
    enterLength('Distance (mm)', '80', 'Apply dimension');
    expect(definition()).toHaveTextContent('1 size or position left');
    expect(browser().getByRole('button', { name: /^Line 1, ?fully defined$/ })).toBeVisible();
    expect(browser().getByRole('button', { name: /^Line 2, ?under-defined$/ })).toBeVisible();
    pick('Line 2');
    command('Dimension');
    enterLength('Distance (mm)', '30', 'Apply dimension');
    expect(definition()).toHaveTextContent('Fully defined');
    expect(labels()).toEqual(['80 mm', '30 mm']);

    pick('Line 3');
    command('Dimension');
    enterLength('Distance (mm)', '50', 'Apply dimension');
    expect(definition()).toHaveTextContent('Over-defined · conflicting constraints');
    expect(browser().getByRole('button', { name: /^Line 3, ?over-defined$/ })).toBeVisible();
    fireEvent.click(browser().getByRole('button', { name: 'Remove Distance 50 mm · Line 3' }));
    expect(definition()).toHaveTextContent('Fully defined');

    // Undo brings the conflict back; redoing the removal clears it again.
    command('Undo');
    expect(definition()).toHaveTextContent('Over-defined');
    command('Finish sketch');
    expect(screen.getByRole('alert')).toHaveTextContent('over-defined');
    fireEvent.click(browser().getByRole('button', { name: 'Remove Distance 50 mm · Line 3' }));
    command('Finish sketch');
    expect(row(/Sketch, ?fully defined/)).toBeVisible();
    command('Extrude');
    enterLength('Extrusion depth (mm)', '10', 'Create extrusion');
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('24,000 mm³');
  });

  it('explains why a constraint is unavailable and refuses one that would collapse a line', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    addPoint(0, 0);
    addPoint(40, 10);
    command('Select');
    expect(commands().getByRole('button', { name: 'Parallel' })).toHaveAccessibleDescription('Select two lines.');
    pick('Line 1');
    command('Horizontal');
    expect(definition()).toHaveTextContent('1 size or position left');
    pick('Line 1');
    command('Vertical');
    expect(screen.getByRole('alert')).toHaveTextContent('collapse Line 1');
    expect(browser().queryByRole('button', { name: /^Remove Vertical/ })).not.toBeInTheDocument();
    // Delete removes the selection; Ctrl+Z brings it back.
    fireEvent.keyDown(window, { key: 'Delete' });
    expect(browser().queryByRole('button', { name: /^Line 1/ })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(browser().getByRole('button', { name: /^Line 1/ })).toBeVisible();
  });

  it('edits the depth, and a sketch dimension from the model rebuilds the solid', async () => {
    await workspace();
    extrudedPart();
    act(() => callout()!.onActivate!());
    expect(screen.getByLabelText('Extrusion depth (mm)')).toHaveValue('12');
    enterLength('Extrusion depth (mm)', '30', 'Apply depth');
    expect(row(/Extrude, ?30 mm/)).toBeVisible();

    ribbonTab('Sketch');
    command('Edit sketch');
    command('Horizontal');
    pick('Line 1');
    command('Horizontal');
    pick('Line 2');
    command('Vertical');
    pick('Line 3');
    command('Horizontal');
    pick('Line 4');
    command('Vertical');
    pick('Line 1');
    command('Dimension');
    enterLength('Distance (mm)', '80', 'Apply dimension');
    command('Finish sketch');
    fireEvent.click(row(/Extrude/));
    const solid = screen.getByRole('region', { name: 'Selected solid' });
    expect(solid).toHaveTextContent('Size U80 mm');
    expect(solid).toHaveTextContent('Size V20 mm');
    expect(solid).toHaveTextContent('Depth30 mm');

    command('Edit depth');
    for (const refused of ['-1', '0', '100001', '']) {
      enterLength('Extrusion depth (mm)', refused, 'Apply depth');
      expect(screen.getByRole('alert')).toHaveTextContent('Depth must be greater than zero and at most 100,000 mm.');
    }
    expect(row(/Extrude, ?30 mm/)).toBeVisible();
  });

  it('edits the sketch of a solid, and cancel keeps the original', async () => {
    await workspace();
    extrudedPart();
    ribbonTab('Sketch');
    command('Edit sketch');
    // The solid steps aside so the profile is not covered, and returns afterwards.
    expect(spies.setParts.mock.lastCall![0]).toEqual([]);
    pick('Line 4');
    command('Delete');
    click('Cancel sketch');
    expect(spies.setParts.mock.lastCall![0]).toHaveLength(1);
    expect(row(/^Sketch/)).toBeVisible();

    // Leaving the sketch returns the ribbon to the features of the solid.
    expect(commands().getByRole('tab', { name: 'Features' })).toHaveAttribute('aria-selected', 'true');
    ribbonTab('Sketch');
    command('Edit sketch');
    pick('Line 4');
    command('Delete');
    command('Line');
    addPoint(0, 20);
    addPoint(0, 0);
    command('Finish sketch');
    expect(row(/^Sketch/)).toBeVisible();
    fireEvent.click(row(/Extrude, ?12 mm/));
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('9,600 mm³');
  });

  it('draws arcs, shows and hides, and switches units', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    command('Arc');
    addPoint(-10, 0);
    addPoint(10, 0);
    addPoint(0, 10);
    // The second half runs back to the start of the first.
    addPoint(-10, 0);
    addPoint(0, -10);
    command('Finish sketch');
    command('Extrude');
    enterLength('Extrusion depth (mm)', '5', 'Create extrusion');
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('1,570.8 mm³');

    fireEvent.click(tree().getByRole('button', { name: 'Hide solid' }));
    expect(spies.setParts.mock.lastCall![0]).toEqual([]);
    expect(tree().getByRole('button', { name: 'Hide solid' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(tree().getByRole('button', { name: 'Hide datum planes' }));
    expect(sketchShown().planes).toEqual(['XY', 'XZ', 'YZ']);
    fireEvent.click(tree().getByRole('button', { name: 'Hide solid' }));
    // Metric offers millimeters, centimeters and meters; US customary is inches.
    expect([...screen.getByLabelText<HTMLSelectElement>('Display units').options].map(option => option.value)).toEqual(['mm', 'cm', 'm']);
    fireEvent.change(screen.getByLabelText('Display units'), { target: { value: 'cm' } });
    expect(row(/Extrude, ?0\.5 cm/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Unit system'), { target: { value: 'us' } });
    await waitFor(() => expect(row(/Extrude, ?0\.19685 in/)).toBeVisible());
    expect([...screen.getByLabelText<HTMLSelectElement>('Display units').options].map(option => option.value)).toEqual(['in']);
    const units = within(screen.getByRole('contentinfo'));
    expect(units.getByRole('combobox', { name: 'Unit system' })).toHaveDisplayValue('US customary');
    expect(units.getByRole('combobox', { name: 'Display units' })).toHaveDisplayValue('Inches');
    // Nothing stored moved: back in metric the depth is the 5 mm that was typed.
    fireEvent.change(screen.getByLabelText('Unit system'), { target: { value: 'metric' } });
    await waitFor(() => expect(row(/Extrude, ?0\.5 cm/)).toBeVisible());
  });

  it('refuses a profile that cannot be a solid, and protects a drawing in progress', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    for (const [u, v] of [[0, 0], [40, 20], [40, 0], [0, 30]]) addPoint(u, v);
    click('Close profile', 'Sketch');
    expect(screen.getByRole('alert')).toHaveTextContent('Self-crossing');
    command('Finish sketch');
    expect(screen.getByRole('alert')).toHaveTextContent('Open profile');

    // The ribbon turns contextual: document commands leave until the sketch ends.
    expect(commands().queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(status()).toHaveTextContent('Finish or cancel the sketch before saving.'));
    expect(screen.getByRole('button', { name: /^Close Part 1/ })).toBeDisabled();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    // Escape ends the run, then puts the tool away, and leaves placed points alone; only the button discards them.
    for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('region', { name: 'Sketch' })).toBeVisible();
    expect(status()).toHaveTextContent('The drawing is kept.');
    click('Cancel sketch');
    expect(status()).toHaveTextContent('The part is unchanged');
    expect(tree().getByText('No features yet. Start with a sketch.')).toBeVisible();
    command('New sketch');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Sketch' })).not.toBeInTheDocument();
  });

  it('says why an unimplemented command cannot run, and moves along the ribbon with arrows', async () => {
    await workspace();
    command('New part');
    // A part with nothing in it opens on the Sketch tab.
    expect(commands().getByRole('tab', { name: 'Sketch' })).toHaveAttribute('aria-selected', 'true');
    ribbonTab('Features');
    for (const [name, reason] of [
      ['Cut', 'Extrude a sketch first.'],
      ['Fillet', 'Extrude a sketch first.'],
      ['Extrude', 'Finish a closed sketch first.'],
    ]) {
      const button = commands().getByRole('button', { name });
      expect(button).toHaveAccessibleDescription(expect.stringContaining(reason));
      button.focus();
      expect(button).toHaveFocus();
      fireEvent.click(button);
      expect(status()).toHaveTextContent(reason);
    }
    const first = commands().getByRole('button', { name: 'New part' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(commands().getByRole('button', { name: 'New assembly' })).toHaveFocus();

    command('New assembly');
    for (const name of ['Mate', 'Anchor', 'Remove', 'Open part', 'Explode']) unavailable(name);
    expect(commands().getByRole('button', { name: 'Insert component' })).not.toHaveAttribute('aria-disabled');
    expect(commands().queryByRole('button', { name: 'New sketch' })).not.toBeInTheDocument();
    const tree = () => within(screen.getByRole('toolbar', { name: 'View' })).getByRole('button', { name: 'Tree' });
    fireEvent.click(tree());
    expect(screen.queryByRole('navigation', { name: 'Feature tree' })).not.toBeInTheDocument();
    expect(tree()).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('drawing freely, dimensioning with a tool', () => {
  const at = (u: number, v: number) => act(() => events().onSketchPoint([u, v], 1));
  const sketch = () => sketchShown().sketches.at(-1)!.sketch;
  const corners = () => sketch().points.map(point => point.uv.map(value => Math.round(value)));
  const submit = (label: string, value: string) => {
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form')!);
    return field;
  };
  const undoButton = () => commands().getByRole('button', { name: 'Undo' });
  const rectangle = async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    command('Rectangle');
    at(5, 5);
    at(45, 25);
  };

  it('draws with no number fields and keeps what was drawn level and upright', async () => {
    await rectangle();
    expect(screen.queryByLabelText('Point U (mm)')).not.toBeInTheDocument();
    expect(sketch().constraints.map(item => item.kind).sort()).toEqual(['horizontal', 'horizontal', 'vertical', 'vertical']);
    expect(definition()).toHaveTextContent('Under-defined · 4 sizes or positions left');
    expect(sketchShown().relations).toHaveLength(4);
  });

  it('opens the coordinate form on its key, ready to type in', async () => {
    await rectangle();
    fireEvent.keyDown(document.body, { key: 'u' });
    expect(screen.getByLabelText('Point U (mm)')).toHaveFocus();
  });

  it('places a dimension by picking an edge and a spot, keeping the size as drawn', async () => {
    await rectangle();
    command('Dimension');
    expect(screen.getByText('Dimension: Esc to stop')).toBeInTheDocument();
    at(25, 5);
    at(25, -8);
    const value = screen.getByLabelText('Distance (mm)');
    expect(value).toHaveValue('40');
    fireEvent.submit(value.closest('form')!);
    expect(labels()).toEqual(['40 mm']);
    expect(definition()).toHaveTextContent('3 sizes or positions left');
    // The tool stays in hand for the next one.
    expect(commands().getByRole('button', { name: 'Dimension' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps a new dimension drawn where it was put while its value box is open', async () => {
    const drawn = () => spies.setSketchLabels.mock.lastCall![0] as SketchLabel[];
    const expectAt = (u: number, v: number) => {
      expect(drawn()[0].anchor[0]).toBeCloseTo(u, 6);
      expect(drawn()[0].anchor[1]).toBeCloseTo(v, 6);
      expect(drawn()[0].arrows).toHaveLength(2);
    };
    await rectangle();
    command('Dimension');
    at(25, 5);
    at(25, -8);
    expect(labels()).toEqual(['40 mm']);
    expectAt(25, -8);
    // It is only a preview: closing the box takes it away, and the sketch never had it.
    expect(sketch().dimensions).toHaveLength(0);
    click('Close editor');
    expect(labels()).toEqual([]);

    // Two square edges: the corner of their crossing that was clicked stays drawn.
    // The first edge is still picked.
    at(45, 15);
    at(35, 12);
    expect(labels()).toEqual(['90°']);
    expectAt(35, 12);
    click('Close editor');
    expect(labels()).toEqual([]);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    // One already there, put somewhere else, is drawn once, at its new place.
    at(25, 5);
    at(25, -8);
    submit('Distance (mm)', '40');
    at(25, 5);
    at(20, -12);
    expect(labels()).toEqual(['40 mm']);
    expectAt(20, -12);
    submit('Distance (mm)', '40');
    expect(labels()).toEqual(['40 mm']);
    expectAt(20, -12);
  });

  it('keeps the first pick and says so when a pair has no distance to give', async () => {
    const names = () => browser().getAllByRole('button', { pressed: true }).map(item => item.textContent);
    await rectangle();
    command('Circle');
    at(20, 15);
    at(24, 15);
    command('Dimension');
    expect(screen.getByText('Click a line, circle or arc for its size, or two points or lines for a distance or angle.')).toBeVisible();

    // The bottom edge, then the circle's rim, then a corner that ends the edge itself.
    at(35, 5);
    expect(screen.getByText(/a point or second line to measure to/)).toBeVisible();
    const first = names();
    expect(first).toHaveLength(1);
    at(24, 15);
    expect(screen.getByRole('alert')).toHaveTextContent('A distance to the edge of a circle or arc is not supported yet. Pick its center instead. Your first pick is kept');
    expect(names()).toEqual(first);
    at(5, 5);
    expect(screen.getByRole('alert')).toHaveTextContent('These already touch, so there is no distance between them. Your first pick is kept');
    expect(names()).toEqual(first);
    // The first pick still works: it is the 40 mm edge that gets its value.
    at(25, -8);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Distance (mm)')).toHaveValue('40');
    submit('Distance (mm)', '40');
    expect(labels()).toEqual(['40 mm']);

    // Escape lets go of the pick and the message, and keeps the tool.
    at(35, 5);
    at(24, 15);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(browser().queryAllByRole('button', { pressed: true })).toEqual([]);
    expect(screen.getByText('Dimension: Esc to stop')).toBeInTheDocument();
  });

  it('dimensions a point off a line and the gap between parallel lines, and drives both', async () => {
    const uv = (id: string) => sketch().points.find(point => point.id === id)!.uv;
    const across = () => corners()[1][0] - corners()[0][0];
    const offLeft = () => uv((sketch().entities.at(-1) as { center: string }).center)[0] - uv(sketch().points[0].id)[0];
    await rectangle();
    command('Circle');
    at(20, 15);
    at(24, 15);
    command('Dimension');

    // The center first, then the left edge: 15 mm as drawn.
    at(20, 15);
    expect(screen.getByText('Click a second point, or a line, for the distance to it.')).toBeVisible();
    at(5, 20);
    at(12, 30);
    expect(screen.getByLabelText('Distance (mm)')).toHaveValue('15');
    submit('Distance (mm)', '12');
    expect(sketch().dimensions.map(item => item.kind)).toEqual(['point-line']);
    expect(offLeft()).toBeCloseTo(12);
    expect(labels()).toEqual(['12 mm']);

    // The left edge, then the right one: parallel, so their distance and no angle.
    at(corners()[0][0], 20);
    at(corners()[1][0], 20);
    at(25, 32);
    expect(Number((screen.getByLabelText('Distance (mm)') as HTMLInputElement).value)).toBeCloseTo(uv(sketch().points[1].id)[0] - uv(sketch().points[0].id)[0], 3);
    submit('Distance (mm)', '50');
    expect(sketch().dimensions.map(item => item.kind)).toEqual(['point-line', 'line-line']);
    expect(across()).toBe(50);
    expect(offLeft()).toBeCloseTo(12);
    expect(definition()).not.toHaveTextContent('Over-defined');

    // Both read as distances, and either is changed by clicking it.
    const rows = () => browser().getAllByRole('button', { name: /^Distance/ }).map(item => item.textContent);
    expect(rows()).toEqual([expect.stringMatching(/^Distance 12 mm · Center of Circle 1, Line 4$/), 'Distance 50 mm · Line 4, Line 2']);
    fireEvent.click(browser().getByRole('button', { name: /^Distance 50 mm/ }));
    submit('Distance (mm)', '30');
    expect(across()).toBe(30);
    expect(sketch().dimensions).toHaveLength(2);
    fireEvent.click(undoButton());
    expect(across()).toBe(50);

    // Removing one lets the geometry be.
    fireEvent.click(browser().getByRole('button', { name: /^Remove Distance 12 mm/ }));
    expect(labels()).toEqual(['50 mm']);
  });

  it('gives a distance to a line from the list and the Dimension command, without the pointer', async () => {
    await rectangle();
    command('Select');
    pick('Origin');
    pick('Line 2');
    command('Dimension');
    expect(screen.getByLabelText('Distance (mm)')).toHaveValue('45');
    submit('Distance (mm)', '60');
    expect(labels()).toEqual(['60 mm']);
    expect(corners()[1][0]).toBe(60);
  });

  it('gives the shape under way the size typed for it', async () => {
    await rectangle();
    command('Circle');
    at(20, 15);
    fireEvent.keyDown(document.body, { key: '1' });
    const size = screen.getByLabelText('Diameter (mm)');
    expect(size).toHaveValue('1');
    fireEvent.change(size, { target: { value: '12' } });
    click('Place shape');
    expect(labels()).toEqual(['Ø 12 mm']);
  });

  it('drags free geometry as one undo step', async () => {
    await rectangle();
    command('Select');
    act(() => { expect(events().onSketchDragStart([45, 25], 1)).toBe(true); });
    act(() => events().onSketchDrag([55, 30]));
    act(() => events().onSketchDragEnd(true));
    expect(corners()).toEqual([[5, 5], [55, 5], [55, 30], [5, 30]]);
    expect(undoButton()).toHaveAccessibleDescription(/Undo Drag/);
    fireEvent.click(undoButton());
    expect(corners()).toEqual([[5, 5], [45, 5], [45, 25], [5, 25]]);
  });

  it('moves a circle of a set size by its edge, and sizes one that has none', async () => {
    await rectangle();
    command('Circle');
    at(20, 15);
    fireEvent.keyDown(document.body, { key: '6' });
    click('Place shape');
    at(35, 15);
    at(38, 15);
    command('Select');
    const circles = () => sketch().entities.flatMap(entity => entity.kind === 'circle' ? [[...sketch().points.find(point => point.id === entity.center)!.uv, entity.radius]] : []);
    const pull = (from: [number, number], to: [number, number]) => {
      act(() => { expect(events().onSketchDragStart(from, 0.5)).toBe(true); });
      act(() => events().onSketchDrag(to));
      act(() => events().onSketchDragEnd(true));
    };
    pull([23, 15], [26, 17]);
    expect(circles()).toEqual([[23, 17, 3], [35, 15, 3]]);
    pull([38, 15], [40, 15]);
    expect(circles()).toEqual([[23, 17, 3], [35, 15, 5]]);
  });

  it('draws the whole shape when a drag starts and ends between two renders', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    command('Rectangle');
    act(() => {
      events().onSketchPoint([5, 5], 1);
      events().onSketchPoint([45, 25], 1);
    });
    expect(corners()).toEqual([[5, 5], [45, 5], [45, 25], [5, 25]]);
  });

  it('moves a line without changing its length, whatever its coordinates', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    addPoint(0.4, 3);
    addPoint(10.6, 3);
    command('Select');
    act(() => { expect(events().onSketchDragStart([5, 3], 1)).toBe(true); });
    act(() => events().onSketchDrag([6.2, 3]));
    act(() => events().onSketchDragEnd(true));
    expect(sketch().points.map(point => point.uv)).toEqual([[1.4, 3], [11.6, 3]]);
  });

  it('keeps the center of a polygon on the edge it was put on, and lets it turn', async () => {
    await rectangle();
    command('Polygon');
    at(25, 25.2);
    at(31, 25);
    const { entities, constraints } = sketch();
    const ring = entities.find(entity => entity.kind === 'circle')!, upper = entities[2];
    const onto = constraints.filter(item => item.kind === 'coincident' && item.refs[1] === upper.id);
    expect(onto.map(item => item.refs[0])).toEqual([ring.kind === 'circle' && ring.center]);
    // Only the rectangle's own four sides are held level or upright.
    expect(constraints.filter(item => item.kind === 'horizontal' || item.kind === 'vertical')).toHaveLength(4);
    expect(sketchShown().relations.filter(mark => mark.kind === 'on-edge').length).toBeGreaterThan(0);
  });

  it('keeps the keyboard in a box whose value was refused, and gives it back once one is taken', async () => {
    await rectangle();
    command('Circle');
    at(20, 15);
    fireEvent.keyDown(document.body, { key: '0' });
    expect(submit('Diameter (mm)', '0')).toHaveFocus();
    submit('Diameter (mm)', '6');
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();

    command('Dimension');
    at(25, 5);
    at(25, -8);
    expect(submit('Distance (mm)', '0')).toHaveFocus();
    submit('Distance (mm)', '40');
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();

    command('Finish sketch');
    command('Extrude');
    expect(submit('Extrusion depth (mm)', '0')).toHaveFocus();
    submit('Extrusion depth (mm)', '4');
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();
  });

  it('sets the depth on a handle that also answers the arrow keys', async () => {
    await rectangle();
    command('Finish sketch');
    command('Extrude');
    const handle = screen.getByRole('slider', { name: 'Depth handle' });
    const depth = Number(handle.getAttribute('aria-valuenow'));
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(screen.getByLabelText('Extrusion depth (mm)')).toHaveValue(String(depth + 1));
    click('Create extrusion');
    expect(row(/^Extrude/)).toHaveTextContent(`${depth + 1} mm`);
  });

  it('leaves the depth alone on a click of its handle, and never thickens a thin part by pulling it in', async () => {
    await rectangle();
    command('Finish sketch');
    command('Extrude');
    const handle = screen.getByRole('slider', { name: 'Depth handle' });
    const depth = screen.getByLabelText('Extrusion depth (mm)');
    const pull = (up: number) => {
      fireEvent.pointerDown(handle, { clientX: 100, clientY: 100 });
      fireEvent.pointerMove(handle, { clientX: 100, clientY: 100 - up });
      fireEvent.pointerUp(handle);
    };
    fireEvent.change(depth, { target: { value: '12.5' } });
    pull(1);
    expect(depth).toHaveValue('12.5');
    pull(25);
    expect(depth).toHaveValue('15');

    fireEvent.change(depth, { target: { value: '0.5' } });
    expect(Number(handle.getAttribute('aria-valuemin'))).toBeLessThanOrEqual(0.5);
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(depth).toHaveValue('0.5');
    pull(-20);
    expect(depth).toHaveValue('0.5');
    pull(25);
    expect(depth).toHaveValue('3');
  });
});

describe('fully defining a sketch when asked', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  const at = (u: number, v: number) => act(() => events().onSketchPoint([u, v], 1));
  const sketch = () => sketchShown().sketches.at(-1)!.sketch;
  const panel = () => screen.queryByRole('region', { name: 'Fully define' });
  const inPanel = () => within(panel()!);
  const rowButton = (action: string, row: RegExp) => inPanel().getByRole('button', { name: new RegExp(`^${action}: .*${row.source}`) });
  const state = () => inPanel().getAllByRole('status')[0];
  const offered = () => [...panel()!.querySelectorAll('.define-row p')].map(item => item.textContent);
  const drawn = () => spies.setSketchLabels.mock.lastCall![0] as SketchLabel[];
  const ghosts = () => drawn().filter(label => label.ghost);
  const undoButton = () => commands().getByRole('button', { name: 'Undo' });
  const shiftD = () => fireEvent.keyDown(document.body, { key: 'D', shiftKey: true });
  const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });
  /** A 40 x 20 rectangle drawn off the origin with the pointer. */
  const rectangle = async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    command('Rectangle');
    at(10, 5);
    at(50, 25);
  };
  const rows = ['Point 1 across: 10 mm from the origin', 'Point 1 up: 5 mm from the origin', 'Length: 40 mm', 'Length: 20 mm'];

  it('counts distances to lines, draws them and offers only what they leave', async () => {
    await rectangle();
    command('Circle');
    at(20, 15);
    at(24, 15);
    command('Dimension');
    const place = (first: [number, number], second: [number, number], spot: [number, number]) => {
      at(...first);
      at(...second);
      at(...spot);
      fireEvent.submit(screen.getByLabelText('Distance (mm)').closest('form')!);
    };
    // The center off the left and bottom edges, then the rectangle's width and height.
    place([20, 15], [10, 20], [14, 30]);
    place([20, 15], [35, 5], [55, 10]);
    place([10, 20], [50, 20], [30, 32]);
    place([35, 5], [35, 25], [60, 15]);
    command('Fully define');
    // Left over: the corner's place across and up, and the circle's size.
    expect(inPanel().getAllByRole('listitem')).toHaveLength(3);
    expect(labels().filter(text => text.endsWith(' mm')).length).toBeGreaterThanOrEqual(4);
    click('Keep all as drawn');
    expect(inPanel().getByRole('status')).toHaveTextContent('Fully defined');
    expect(sketch().dimensions.filter(item => item.kind === 'point-line')).toHaveLength(2);
    expect(sketch().dimensions.filter(item => item.kind === 'line-line')).toHaveLength(2);
  });

  it('waits to be asked, then lists what is free and draws it on the sketch', async () => {
    await rectangle();
    expect(panel()).not.toBeInTheDocument();
    expect(ghosts()).toEqual([]);
    expect(sketchShown().glow).toBe(false);

    command('Fully define');
    expect(state()).toHaveTextContent('Under-defined · 4 sizes or positions left');
    expect(offered()).toEqual(rows);
    expect(ghosts().map(label => label.text)).toEqual(['10 mm', '5 mm', '40 mm', '20 mm']);
    expect(ghosts().every(label => label.lines.length > 0)).toBe(true);
    // What is free glows, with an arrow at each point for the way it can go.
    expect(sketchShown().glow).toBe(true);
    expect(sketchShown().relations.filter(mark => mark.kind === 'free-both')).toHaveLength(4);
    expect(sketch().dimensions).toEqual([]);
    expect(commands().getByRole('button', { name: 'Fully define' })).toHaveAttribute('aria-pressed', 'true');
    expect(inPanel().getByRole('button', { name: 'Keep all as drawn' })).toHaveFocus();
  });

  it('keeps one as drawn, leaves one free and keeps all the rest, each one undo step', async () => {
    await rectangle();
    shiftD();
    fireEvent.click(rowButton('Keep as drawn', /Length: 40 mm/));
    expect(sketch().dimensions).toMatchObject([{ kind: 'distance', valueMm: 40 }]);
    expect(state()).toHaveTextContent('3 sizes or positions left');
    expect(offered()).toEqual(rows.filter(row => row !== 'Length: 40 mm'));
    expect(undoButton()).toHaveAccessibleDescription(/Undo Keep as drawn/);
    // The keyboard goes on to the row that took its place.
    expect(document.activeElement).toHaveAccessibleName(/^Keep as drawn: /);

    fireEvent.click(rowButton('Skip', /Point 1 up/));
    expect(inPanel().getByText('Left free')).toBeVisible();
    expect(ghosts().map(label => label.text)).toEqual(['10 mm', '20 mm']);
    fireEvent.click(inPanel().getByRole('button', { name: 'Keep all as drawn' }));
    expect(sketch().dimensions).toHaveLength(3);
    expect(state()).toHaveTextContent('1 size or position left');
    expect(offered()).toEqual(['Point 1 up: 5 mm from the origin']);
    expect(inPanel().getByRole('button', { name: 'Keep all as drawn' })).toBeDisabled();
    expect(undoButton()).toHaveAccessibleDescription(/Undo Keep all as drawn/);

    fireEvent.click(inPanel().getByRole('button', { name: /^Suggest again: / }));
    fireEvent.click(inPanel().getByRole('button', { name: 'Keep all as drawn' }));
    expect(state()).toHaveTextContent('Fully defined');
    expect(offered()).toEqual([]);
    expect(ghosts()).toEqual([]);
    expect(sketchShown().glow).toBe(true);
    expect(sketchShown().relations.filter(mark => mark.kind.startsWith('free-'))).toEqual([]);
    expect(labels().sort()).toEqual(['10 mm', '20 mm', '40 mm', '5 mm']);
    expect(browser().getByRole('button', { name: /^Edit: Across 10 mm|^Across 10 mm/ })).toBeVisible();

    fireEvent.click(undoButton());
    expect(offered()).toEqual(['Point 1 up: 5 mm from the origin']);
  });

  it('takes a typed value in the box on the drawing, and moves the sketch to it', async () => {
    await rectangle();
    command('Fully define');
    fireEvent.click(rowButton('Type value', /Point 1 across/));
    const value = screen.getByLabelText('Across (mm)');
    expect(value).toHaveValue('10');
    // The suggestion it replaces is not drawn twice.
    expect(drawn().filter(label => label.text === '10 mm')).toHaveLength(1);
    fireEvent.change(value, { target: { value: '15' } });
    fireEvent.submit(value.closest('form')!);
    // The width is not held yet, so only the left edge moves and the width offered follows it.
    expect(sketch().points.map(point => point.uv[0])).toEqual([15, 50, 50, 15]);
    expect(offered()).toContain('Length: 35 mm');
    expect(state()).toHaveTextContent('3 sizes or positions left');
    expect(document.activeElement).toHaveAccessibleName(/^Keep as drawn: /);

    // Escape in the box closes the box alone, and a second one the list.
    fireEvent.click(rowButton('Type value', /Length: 20 mm/));
    escape();
    expect(screen.queryByLabelText('Distance (mm)')).not.toBeInTheDocument();
    expect(panel()).toBeInTheDocument();
    expect(document.activeElement).toHaveAccessibleName(/^Keep as drawn: .*Length: 20 mm/);
    escape();
    expect(panel()).not.toBeInTheDocument();
  });

  it('measures from the origin or the nearest edges, and links the drawing and the list', async () => {
    await rectangle();
    command('Circle');
    at(20, 15);
    at(24, 15);
    command('Fully define');
    expect(offered()).toContain('Position across: 10 mm from the left edge');
    fireEvent.change(inPanel().getByLabelText('Measure from'), { target: { value: 'origin' } });
    expect(offered()).toContain('Position across: 20 mm from the origin');

    const item = rowButton('Keep as drawn', /Size: Ø 8 mm/).closest('li')!;
    const circle = sketch().entities.find(entity => entity.kind === 'circle')!;
    fireEvent.pointerEnter(item);
    expect(sketchShown().selection).toContain(circle.id);
    const lit = () => ghosts().filter(label => label.active).map(label => label.text);
    expect(lit()).toEqual(['Ø 8 mm']);
    fireEvent.pointerLeave(item);
    expect(lit()).toEqual([]);

    // A position lights the circle it places, and picking the circle finds all of its rows.
    fireEvent.pointerEnter(rowButton('Keep as drawn', /Position across/).closest('li')!);
    expect(sketchShown().selection).toEqual(expect.arrayContaining([circle.id]));
    expect(lit()).toEqual(['20 mm']);
    fireEvent.pointerLeave(rowButton('Keep as drawn', /Position across/).closest('li')!);
    const marked = () => [...panel()!.querySelectorAll('.define-row.is-active p')].map(row => row.textContent);
    expect(marked()).toEqual([]);
    pick('Circle 1');
    expect(marked()).toEqual(['Position across: 20 mm from the origin', 'Position up: 15 mm from the origin', 'Size: Ø 8 mm']);
    pick('Circle 1');

    // Clicking a dashed value goes to its row.
    act(() => events().onLabel(ghosts().find(label => label.text === 'Ø 8 mm')!.id));
    expect(document.activeElement).toBe(rowButton('Keep as drawn', /Size: Ø 8 mm/));
    expect(item).toHaveClass('is-active');
    expect(screen.queryByRole('form', { name: 'Dimension' })).not.toBeInTheDocument();
  });

  it('never gets in the way: closing adds nothing, and drawing, dragging and finishing carry on', async () => {
    await rectangle();
    command('Fully define');
    click('Close Fully define');
    expect(panel()).not.toBeInTheDocument();
    expect(sketch().dimensions).toEqual([]);
    expect(ghosts()).toEqual([]);

    // Open, free geometry still drags, and the values offered follow it.
    command('Fully define');
    act(() => { expect(events().onSketchDragStart([50, 25], 1)).toBe(true); });
    act(() => events().onSketchDrag([60, 30]));
    act(() => events().onSketchDragEnd(true));
    expect(offered()).toContain('Length: 50 mm');

    // A drawing tool closes it, and so does the key that opened it.
    command('Line');
    expect(panel()).not.toBeInTheDocument();
    shiftD();
    expect(panel()).toBeInTheDocument();
    shiftD();
    expect(panel()).not.toBeInTheDocument();

    command('Fully define');
    command('Finish sketch');
    expect(panel()).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Next step' })).toBeVisible();
    // It is the command's alone: coming back to the sketch opens nothing.
    ribbonTab('Sketch');
    command('Edit sketch');
    expect(panel()).not.toBeInTheDocument();
  });

  it('closes when undo or redo puts a drawing tool back in hand', async () => {
    await rectangle();
    command('Circle');
    at(20, 15);
    at(24, 15);
    command('Fully define');
    fireEvent.click(undoButton());
    expect(sketchShown().pending).toMatchObject({ tool: 'circle', anchors: [[20, 15]] });
    expect(panel()).not.toBeInTheDocument();
    expect(ghosts()).toEqual([]);

    // Back past the center, then forward to it again.
    fireEvent.click(undoButton());
    command('Fully define');
    expect(panel()).toBeInTheDocument();
    fireEvent.click(commands().getByRole('button', { name: 'Redo' }));
    expect(sketchShown().pending).toMatchObject({ tool: 'circle', anchors: [[20, 15]] });
    expect(panel()).not.toBeInTheDocument();
  });

  it('says so when the sketch contradicts itself, and offers nothing until it does not', async () => {
    await rectangle();
    command('Select');
    for (const [line, length] of [['Line 1', '40'], ['Line 3', '50']]) {
      pick(line);
      command('Dimension');
      enterLength('Distance (mm)', length, 'Apply dimension');
      command('Select');
    }
    command('Fully define');
    expect(state()).toHaveTextContent('Over-defined');
    expect(offered()).toEqual([]);
    expect(inPanel().getByText(/Remove the constraint or dimension/)).toBeVisible();
    // Nor does the drawing call anything free while its own constraints disagree.
    const free = () => sketchShown().relations.filter(mark => mark.kind.startsWith('free-'));
    expect(free()).toEqual([]);
    fireEvent.click(browser().getByRole('button', { name: 'Remove Distance 50 mm · Line 3' }));
    expect(offered()).toEqual(rows.filter(row => row !== 'Length: 40 mm'));
    expect(free()).not.toEqual([]);
  });
});
