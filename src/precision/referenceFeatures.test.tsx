import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';
import { loadSketchSolver } from './sketchSolver';
import type { Highlight } from './TopologyScene';
import type { SketchPresentation } from './SketchScene';
import type { KernelSolid } from '../kernel/types';

const spies = vi.hoisted(() => ({ events: null as unknown, setParts: vi.fn(), setPicking: vi.fn(), setSketch: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setWiring() {}
  setParts = spies.setParts;
  setPicking = spies.setPicking;
  pin() { return () => {}; }
  setPoses() {}
  setGhosts() {}
  setJoint() {}
  setMatePicking() {}
  setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} aimClient() { return null; }
  setPinning() {} setPin() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  setRevolve() {}
  reveal() {}
  setView() {}
  setSelected() {}
  setDimensions() {}
  setSketch = spies.setSketch;
  setSketchLabels() {}
  setGlyphs() {} setRelations() {}
  setFilter() {}
  fit() {}
  setExploded() {}
  dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const region = (name: string | RegExp) => within(screen.getByRole('region', { name }));
const press = (name: string, inside: string | RegExp) => fireEvent.click(region(inside).getByRole('button', { name }));
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const status = () => screen.getByRole('contentinfo');
const shownSolid = () => (spies.setParts.mock.lastCall![0] as { feature: { kind: string; solid?: { volumeMm3: number } }; ghost?: boolean }[])[0];
const volume = () => shownSolid().feature.solid!.volumeMm3;
const picking = () => spies.setPicking.mock.lastCall as [string | null, Highlight];
const addPoint = (u: number, v: number) => {
  if (!screen.queryByLabelText('Point U (mm)')) press('Enter coordinates', 'Sketch');
  fill('Point U (mm)', String(u));
  fill('Point V (mm)', String(v));
  press('Add point', 'Sketch');
};

async function workspace(createKernel: () => GeometryKernel = inProcessKernel) {
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  const mount = async () => {
    const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} createKernel={createKernel} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  return { view: await mount(), mount, documents: new SavedDocuments(memory.workspace.project('projects/my-project')) };
}

/** The in-process kernel, whose answers can be held back. */
function heldKernel() {
  let release = () => {}, held = Promise.resolve();
  const create = (): GeometryKernel => {
    const kernel = inProcessKernel();
    return { ...kernel, evaluate: async (part, options) => { await held; return kernel.evaluate(part, options); } };
  };
  return { create, hold: () => { held = new Promise<void>(resolve => { release = resolve; }); }, release: () => release() };
}

/** An 80 x 30 x 10 plate on XY. */
function plate() {
  command('New part');
  command('New sketch');
  press('XY', 'Sketch');
  for (const [u, v] of [[0, 0], [80, 0], [80, 30], [0, 30]]) addPoint(u, v);
  press('Close profile', 'Sketch');
  command('Finish sketch');
  command('Extrude');
  fill('Extrusion depth (mm)', '10');
  press('Create extrusion', 'Feature');
}

const solid = () => shownSolid().feature.solid as unknown as KernelSolid;
const sketchShown = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;
/** The option of a select that reads like this, once the kernel has listed it. */
async function choose(label: string, option: RegExp) {
  const select = await screen.findByLabelText<HTMLSelectElement>(label);
  const found = await waitFor(() => within(select).getAllByRole('option', { name: option })[0] as HTMLOptionElement);
  fireEvent.change(select, { target: { value: found.value } });
}
const created = async (message: string) => waitFor(() => expect(status()).toHaveTextContent(message));

/** A 4.2 mm through hole at (20, 15) on top of the plate. */
async function drill() {
  command('Hole');
  await choose('Start face', /^Top face/);
  fill('Center X (mm)', '20');
  fill('Diameter (mm)', '4.2');
  press('Create hole', 'Hole');
  await created('Hole made');
  await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 2.1 ** 2 * 10, 4));
}

describe('planes, patterns, polygons and threads in the workspace', () => {
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('draws a polygon by clicking on a plane of the part, free to turn, and extrudes it from there', async () => {
    await workspace();
    command('New part');
    fireEvent.click(screen.getByRole('tab', { name: 'Features' }));
    command('Datum plane');
    await screen.findByLabelText('From');
    fill('Offset (mm)', '10');
    press('Create plane', 'Plane');
    await created('Plane made');
    press('Sketch on this plane', 'Selected feature');

    command('Polygon');
    act(() => events().onSketchPoint([0, 0], 1));
    act(() => events().onSketchPoint([20, 0], 1));
    // Two of its sides come out level, and neither is held so: the polygon can still turn.
    const drawn = sketchShown().sketches[0].sketch;
    expect(drawn.entities.filter(entity => entity.kind === 'line')).toHaveLength(6);
    expect(drawn.constraints.filter(item => item.kind === 'horizontal' || item.kind === 'vertical')).toHaveLength(0);
    // Five relations hold the sides equal; each side carries one mark for it.
    expect(sketchShown().relations.filter(mark => mark.kind === 'equal')).toHaveLength(6);
    command('Finish sketch');

    command('Extrude');
    fill('Extrusion depth (mm)', '10');
    press('Create extrusion', 'Feature');
    // A hexagon 20 from centre to corner, 10 deep.
    await waitFor(() => expect(volume()).toBeCloseTo(3 * Math.sqrt(3) / 2 * 400 * 10, 3));
  });

  it('makes a datum plane, draws a polygon on it, cuts it, and reopens the part', async () => {
    const store = await workspace();
    plate();
    command('Datum plane');
    // The plane shows before it is made.
    expect(await screen.findByLabelText('From')).toHaveDisplayValue('XY plane');
    fill('Offset (mm)', '10');
    await waitFor(() => expect(picking()[1].plane).toMatchObject({ origin: [0, 0, 10], n: [0, 0, 1] }));
    press('Create plane', 'Plane');
    await created('Plane made');
    expect(tree().getByRole('button', { name: /Plane 1, ?Offset 10 mm/ })).toHaveAttribute('aria-current', 'true');

    press('Sketch on this plane', 'Selected feature');
    expect(region('Sketch').getByRole('heading', { name: 'Sketch on Plane 1' })).toBeVisible();
    command('Polygon');
    expect(sketchShown()).toMatchObject({ mode: 'draw' });
    fill('Sides', '2');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter 3 to 64 sides');
    fill('Sides', '6');
    addPoint(40, 15);
    addPoint(50, 15);
    expect(screen.getByRole('region', { name: 'Sketch' })).toHaveTextContent('6 edges');
    command('Finish sketch');
    press('Cut…', 'Next step');
    // A profile drawn above the solid cuts down into it.
    fireEvent.click(region('Cut').getByRole('radio', { name: 'To a depth' }));
    expect(region('Cut').getByRole('checkbox', { name: 'Cut the other way' })).toBeChecked();
    fill('Depth (mm)', '4');
    press('Create cut', 'Cut');
    await created('Cut made');
    const pocket = 3 * Math.sqrt(3) / 2 * 100 * 4;
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - pocket, 4));

    command('Save');
    await created('Saved Part 1');
    store.view.unmount();
    spies.setParts.mockClear();
    await store.mount();
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - pocket, 4));
    // The plane stays in the tree, and can be offset further to move what is drawn on it.
    fireEvent.doubleClick(tree().getByRole('button', { name: /Plane 1/ }));
    expect(await screen.findByLabelText('Offset (mm)')).toHaveValue('10');
  });

  it('finishes a change whose check is still running when another panel opens, and says when it is cancelled', async () => {
    const kernel = heldKernel();
    await workspace(kernel.create);
    plate();
    const hole = async () => {
      command('Hole');
      await choose('Start face', /^Top face/);
      fill('Center X (mm)', '20');
      fill('Diameter (mm)', '4.2');
    };
    await hole();
    kernel.hold();
    press('Create hole', 'Hole');
    press('Cancel', 'Hole');
    await act(async () => kernel.release());
    expect(status()).toHaveTextContent('Hole cancelled before it was applied.');
    expect(tree().queryByRole('button', { name: /^Hole 1/ })).toBeNull();

    await hole();
    kernel.hold();
    press('Create hole', 'Hole');
    command('Datum plane');
    await act(async () => kernel.release());
    await created('Hole made');
    expect(tree().getByRole('button', { name: /^Hole 1/ })).toBeVisible();
    // The panel opened meanwhile stays open.
    expect(screen.getByRole('region', { name: 'Plane' })).toBeVisible();
  });

  it('says why a checked change could not be applied, and leaves the part as it was', async () => {
    let astray = false;
    await workspace(() => {
      const kernel = inProcessKernel();
      return { ...kernel, evaluate: async (part, options) => {
        const result = await kernel.evaluate(part, options);
        // A position no document can hold, so recording it is refused after the check has passed.
        return astray ? { ...result, holes: Object.fromEntries(part.features.map(item => [item.id, [Infinity, 0] as [number, number]])) } : result;
      } };
    });
    plate();
    command('Hole');
    await choose('Start face', /^Top face/);
    fill('Center X (mm)', '20');
    fill('Diameter (mm)', '4.2');
    astray = true;
    press('Create hole', 'Hole');
    expect(await region('Hole').findByRole('alert')).not.toBeEmptyDOMElement();
    expect(tree().queryByRole('button', { name: /^Hole 1/ })).toBeNull();
  });

  it('patterns a hole and mirrors it, picking in the view or from the lists', async () => {
    await workspace();
    plate();
    await drill();
    const one = Math.PI * 2.1 ** 2 * 10;

    command('Linear pattern');
    // The newest hole is already chosen.
    expect(await screen.findByRole('checkbox', { name: 'Hole 1' })).toBeChecked();
    fill('Spacing (mm)', '15');
    fill('Copies in all', '3');
    await waitFor(() => expect(picking()[1].loops!.length).toBeGreaterThan(0));
    // A click on the hole leaves it out, and another puts it back.
    const wall = () => solid().faces.find(face => face.cylinder)!;
    act(() => events().onPickFace(wall().ref, [22.1, 15, 5]));
    expect(screen.getByRole('checkbox', { name: 'Hole 1' })).not.toBeChecked();
    act(() => events().onPickFace(wall().ref, [22.1, 15, 5]));
    expect(screen.getByRole('checkbox', { name: 'Hole 1' })).toBeChecked();
    // The direction can be an edge clicked on the model.
    press('Pick edge', 'Linear pattern');
    await waitFor(() => expect(picking()[0]).toBe('edge'));
    const front = solid().edges.find(edge => edge.ref && Math.abs(edge.lengthMm - 80) < 1e-6 && Math.abs(edge.midpoint[1]) < 1e-6 && edge.midpoint[2] > 5)!;
    act(() => events().onPickEdge(front.ref!));
    expect(screen.getByLabelText<HTMLSelectElement>('Direction').selectedOptions[0]).toHaveTextContent('Top / Front');
    press('Create pattern', 'Linear pattern');
    await created('Pattern made');
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - 3 * one, 4));
    expect(tree().getByRole('button', { name: /Linear pattern 1, ?3 copies/ })).toBeVisible();

    command('Mirror');
    await choose('Mirror about', /^XZ plane/);
    press('Create mirror', 'Mirror');
    // About the XZ plane the copies land beside the plate, so nothing is made and the panel says why.
    expect(await screen.findByRole('alert')).toHaveTextContent('Copy 1 removes nothing');
    press('Cancel', 'Mirror');

    // A plane down the middle of the plate, offset from its front face.
    command('Datum plane');
    await choose('From', /^Front face/);
    fill('Offset (mm)', '-15');
    press('Create plane', 'Plane');
    await created('Plane made');
    command('Hole');
    await choose('Start face', /^Top face/);
    fill('Center X (mm)', '10');
    fill('Center Y (mm)', '6');
    fill('Diameter (mm)', '4.2');
    press('Create hole', 'Hole');
    await created('Hole made');
    command('Mirror');
    await choose('Mirror about', /^Plane 1$/);
    press('Create mirror', 'Mirror');
    await created('Mirrored');
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - 5 * one, 4));
    // What a pattern copies cannot be removed from under it.
    fireEvent.click(tree().getByRole('button', { name: /^Hole 2/ }));
    press('Remove', 'Selected feature');
    expect(region('Selected feature').getByRole('alert')).toHaveTextContent('Remove Mirror 1 first');
  });

  it('threads a hole at a standard size and records its designation and length', async () => {
    const store = await workspace();
    plate();
    await drill();
    command('Thread');
    await choose('Hole or shaft', /⌀ 4\.2 mm/);
    // The size the hole was tapped for is offered first.
    expect(screen.getByLabelText('Thread size')).toHaveValue('M5x0.8');
    fireEvent.click(screen.getByRole('radio', { name: 'To a length' }));
    fill('Thread length (mm)', '6');
    await waitFor(() => expect(picking()[1].loops).toHaveLength(2));
    press('Add thread', 'Thread');
    await created('Thread added');
    expect(tree().getByRole('button', { name: /Thread 1, ?M5x0\.8/ })).toBeVisible();
    expect(region('Selected feature').getByText('M5x0.8, 6 mm long')).toBeVisible();
    await waitFor(() => expect(solid().threads).toMatchObject([{ lengthMm: 6, majorMm: 5 }]));

    command('Save');
    await created('Saved Part 1');
    const saved = (await store.documents.open())!.file.document;
    expect(saved).toMatchObject({ features: [{}, {}, { kind: 'hole' }, { kind: 'thread', designation: 'M5x0.8', diameterMm: 5, pitchMm: 0.8, lengthMm: 6 }] });
    // Delete takes the thread off and leaves the hole.
    fireEvent.click(tree().getByRole('button', { name: /Thread 1/ }));
    fireEvent.keyDown(window, { key: 'Delete' });
    expect(tree().queryByRole('button', { name: /Thread 1/ })).not.toBeInTheDocument();
    expect(tree().getByRole('button', { name: /Hole 1/ })).toBeVisible();
  });

  it('places a plane by clicking near three corners', async () => {
    await workspace();
    plate();
    command('Datum plane');
    fireEvent.click(await screen.findByRole('radio', { name: 'Through three points' }));
    await waitFor(() => expect(picking()[0]).toBe('face'));
    const top = await waitFor(() => solid().faces.find(face => face.normal?.[2] === 1)!);
    act(() => events().onPickFace(top.ref, [1, 1, 10]));
    act(() => events().onPickFace(top.ref, [79, 1, 10]));
    press('Create plane', 'Plane');
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose three points');
    const end = solid().faces.find(face => face.normal?.[0] === -1)!;
    act(() => events().onPickFace(end.ref, [0, 29, 1]));
    expect(picking()[1].marks).toHaveLength(3);
    press('Create plane', 'Plane');
    await created('Plane made');
    expect(tree().getByRole('button', { name: /Plane 1, ?Through 3 points/ })).toBeVisible();
  });
});
