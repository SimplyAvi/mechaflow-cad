import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';
import type { SketchPresentation } from './SketchScene';
import type { DimensionContent } from './ProjectedDimensions';

const spies = vi.hoisted(() => ({
  events: null as unknown,
  setParts: vi.fn(), setView: vi.fn(), setSelected: vi.fn(), setDimensions: vi.fn(), setSketch: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setParts = spies.setParts;
  setView = spies.setView;
  setSelected = spies.setSelected;
  setDimensions = spies.setDimensions;
  setSketch = spies.setSketch;
  setFilter() {}
  fit() {}
  setExploded() {}
  dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const sketchShown = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;
const callout = () => spies.setDimensions.mock.lastCall![0] as DimensionContent | null;
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const click = (name: string, region?: string) => fireEvent.click(
  (region ? within(screen.getByRole('region', { name: region })) : screen).getByRole('button', { name }),
);
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const row = (name: string | RegExp) => tree().getByRole('button', { name });
const status = () => screen.getByRole('contentinfo');
const unavailable = (name: string) => expect(commands().getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
const addPoint = (u: number, v: number) => {
  fireEvent.change(screen.getByLabelText('Point U (mm)'), { target: { value: String(u) } });
  fireEvent.change(screen.getByLabelText('Point V (mm)'), { target: { value: String(v) } });
  click('Add point');
};
const enterLength = (label: string, value: string, submit: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  click(submit);
};

async function workspace() {
  const memory = memoryProject();
  const openProject = async () => memory.directory;
  const mount = async () => {
    const view = render(<PrecisionWorkspace openProject={openProject} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  const view = await mount();
  return { view, mount, documents: new SavedDocuments(memory.directory) };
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

    for (const uv of [[0, 0], [40, 0], [40, 20], [0, 20]] as [number, number][]) act(() => events().onSketchPoint(uv));
    expect(callout()).toMatchObject({ text: '40 mm', anchor: [20, 0, 0] });
    act(() => events().onSketchPoint([0, 0]));
    expect(screen.getByText('Loop closed. Finish the sketch.')).toBeVisible();
    command('Finish sketch');
    expect(row(/Sketch, ?4 edges/)).toHaveAttribute('aria-current', 'true');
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
    expect(row(/Sketch, ?4 edges/)).toBeVisible();
    fireEvent.click(row(/Extrude, ?12 mm/));
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('Depth12 mm');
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
    expect(row(/Extrude/)).toHaveFocus();
  });

  it('edits the depth and scales the profile from the model values', async () => {
    await workspace();
    extrudedPart();
    act(() => callout()!.onActivate!());
    expect(screen.getByLabelText('Extrusion depth (mm)')).toHaveValue('12');
    enterLength('Extrusion depth (mm)', '30', 'Apply depth');
    expect(row(/Extrude, ?30 mm/)).toBeVisible();

    command('Dimension');
    enterLength('First-edge distance (mm)', '80', 'Scale profile');
    const solid = screen.getByRole('region', { name: 'Selected solid' });
    expect(solid).toHaveTextContent('Size U80 mm');
    expect(solid).toHaveTextContent('Size V40 mm');
    expect(solid).toHaveTextContent('Depth30 mm');

    command('Edit depth');
    enterLength('Extrusion depth (mm)', '-1', 'Apply depth');
    expect(screen.getByRole('alert')).toHaveTextContent('canonical millimetre value');
    expect(row(/Extrude, ?30 mm/)).toBeVisible();
  });

  it('edits the sketch of a solid, and cancel keeps the original', async () => {
    await workspace();
    extrudedPart();
    command('Edit sketch');
    // The solid steps aside so the profile is not covered, and returns afterwards.
    expect(spies.setParts.mock.lastCall![0]).toEqual([]);
    command('Remove point');
    command('Remove point');
    click('Cancel sketch');
    expect(spies.setParts.mock.lastCall![0]).toHaveLength(1);
    expect(row(/Sketch, ?4 edges/)).toBeVisible();

    command('Edit sketch');
    command('Remove point');
    command('Remove point');
    addPoint(0, 20);
    click('Close profile', 'Sketch');
    command('Finish sketch');
    expect(row(/Sketch, ?4 edges/)).toBeVisible();
    fireEvent.click(row(/Extrude, ?12 mm/));
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('9,600 mm³');
  });

  it('draws arcs, shows and hides, and switches units', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    click('XY');
    command('Arc 180°');
    addPoint(-10, 0);
    addPoint(10, 0);
    addPoint(-10, 0);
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
    fireEvent.change(screen.getByLabelText('Display units'), { target: { value: 'in' } });
    expect(row(/Extrude, ?0\.19685 in/)).toBeVisible();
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

    for (const name of ['New part', 'Save', 'Open…', 'Download']) unavailable(name);
    command('Save');
    expect(status()).toHaveTextContent('Finish or cancel the sketch before saving.');
    command('New part');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(status()).toHaveTextContent('Finish or cancel the sketch before saving.'));
    expect(screen.getByRole('button', { name: /^Close Part 1/ })).toBeDisabled();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    // Escape puts the tool away but leaves placed points alone; only the button discards them.
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('region', { name: 'Sketch' })).toBeVisible();
    expect(status()).toHaveTextContent('Points are kept.');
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
    for (const [name, reason] of [
      ['Cut', 'Boolean cut is not implemented.'],
      ['Datum plane', 'Only the three default datum planes are available.'],
      ['Circle', 'Two 180° arcs make one.'],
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
    for (const name of ['Insert component', 'Open part', 'Edit in context', 'Explode']) unavailable(name);
    expect(commands().queryByRole('button', { name: 'New sketch' })).not.toBeInTheDocument();
    command('Tree');
    expect(screen.queryByRole('navigation', { name: 'Feature tree' })).not.toBeInTheDocument();
    expect(commands().getByRole('button', { name: 'Tree' })).toHaveAttribute('aria-expanded', 'false');
  });
});
