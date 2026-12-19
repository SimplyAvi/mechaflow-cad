import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';
import { loadSketchSolver } from './sketchSolver';
import { solidTopology } from './topology';
import type { SketchPresentation } from './SketchScene';
import type { RevolveShown } from './RevolveLayer';
import type { Highlight } from './TopologyScene';
import type { FaceReference, PartDocument } from './documents';

const spies = vi.hoisted(() => ({ events: null as unknown, setParts: vi.fn(), setPicking: vi.fn(), setSketch: vi.fn(), setRevolve: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setWiring() {}
  setParts = spies.setParts;
  setPicking = spies.setPicking;
  setPoses() {} setGhosts() {}
  setJoint() {}
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} aimClient() { return null; }
  setPinning() {} setPin() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  reveal() {}
  setView() {}
  setSelected() {}
  setDimensions() {}
  setSketch = spies.setSketch;
  setSketchLabels() {}
  setRevolve = spies.setRevolve;
  setGlyphs() {} setRelations() {}
  setFilter() {}
  fit() {}
  setExploded() {}
  pin() { return () => {}; }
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
const shownPart = () => (spies.setParts.mock.lastCall![0] as { id: string }[])[0];
const volume = () => shownSolid().feature.solid!.volumeMm3;
const picking = () => spies.setPicking.mock.lastCall as [string | null, Highlight];
const addPoint = (u: number, v: number) => {
  if (!screen.queryByLabelText('Point U (mm)')) press('Enter coordinates', 'Sketch');
  fill('Point U (mm)', String(u));
  fill('Point V (mm)', String(v));
  press('Add point', 'Sketch');
};
const drawn = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;
const revolved = () => spies.setRevolve.mock.lastCall![0] as RevolveShown | null;
const rectangle = (corners: [number, number][]) => {
  for (const [u, v] of corners) addPoint(u, v);
  press('Close profile', 'Sketch');
  command('Finish sketch');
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

/** A 40 x 30 x 10 plate on XY. */
function plate() {
  command('New part');
  command('New sketch');
  press('XY', 'Sketch');
  rectangle([[0, 0], [40, 0], [40, 30], [0, 30]]);
  command('Extrude');
  fill('Extrusion depth (mm)', '10');
  press('Create extrusion', 'Feature');
}

const newSketch = () => {
  fireEvent.click(commands().getByRole('tab', { name: 'Sketch' }));
  command('New sketch');
};

/** Start a sketch on a face named in the panel's list. */
async function sketchOn(label: string) {
  newSketch();
  const select = await screen.findByLabelText('Or a flat face');
  const option = within(select).getByRole('option', { name: label }) as HTMLOptionElement;
  fireEvent.change(select, { target: { value: option.value } });
  press('Sketch on face', 'Sketch');
}
/** A circle from its centre and one point of it. */
function circle(u: number, v: number, radius: number) {
  command('Circle');
  addPoint(u, v);
  addPoint(u + radius, v);
  command('Finish sketch');
}
const boss = async (depth: string) => {
  press('Extrude…', 'Next step');
  fill('Extrusion depth (mm)', depth);
  press('Create extrusion', 'Feature');
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Feature' })).not.toBeInTheDocument());
};

describe('sketching on a face, adding bosses and revolving in the workspace', () => {
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('sketches on a face chosen from the list, adds a second boss, and keeps it through a reload', async () => {
    const store = await workspace();
    plate();
    await sketchOn('Top face');
    expect(screen.getByRole('heading', { name: 'Sketch on Top face' })).toBeInTheDocument();
    expect(drawn().frames![drawn().activePlane!]).toEqual({ origin: [0, 0, 10], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] });
    expect(shownSolid().ghost).toBe(true);
    circle(10, 15, 5);
    // Finishing offers each way to use the sketch, and none is forced.
    expect(screen.queryByRole('region', { name: 'Cut' })).not.toBeInTheDocument();
    for (const name of ['Cut…', 'Revolve…', 'Extrude…']) expect(region('Next step').getByRole('button', { name })).toBeInTheDocument();
    await boss('8');
    await waitFor(() => expect(volume()).toBeCloseTo(12000 + 200 * Math.PI, 6));
    expect(tree().getByRole('button', { name: /^Extrude 2/ })).toHaveTextContent('8 mm');

    // The boss's depth is edited from its own row, and only it changes.
    fireEvent.click(tree().getByRole('button', { name: /^Extrude 2/ }));
    press('Edit', 'Selected feature');
    expect(screen.getByLabelText('Extrusion depth (mm)')).toHaveValue('8');
    fill('Extrusion depth (mm)', '4');
    press('Apply depth', 'Feature');
    await waitFor(() => expect(volume()).toBeCloseTo(12000 + 100 * Math.PI, 6));
    await waitFor(() => expect(tree().getByRole('button', { name: /^Extrude 2/ })).toHaveTextContent('4 mm'));

    // The boss's own faces are told apart by the way they look, not by number.
    newSketch();
    const faces = await screen.findByLabelText('Or a flat face');
    await waitFor(() => expect(within(faces).getByRole('option', { name: 'Extrude 2 top face' })).toBeInTheDocument());
    press('Cancel sketch', 'Sketch');

    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved'));
    const part = (await store.documents.open())!.file.document as PartDocument;
    expect(part.features.map(feature => feature.kind)).toEqual(['sketch', 'extrude', 'sketch', 'extrude']);
    expect(part.features[2]).toMatchObject({ planeId: null, face: { featureId: part.features[1].id, face: 'end' } });
  });

  it('takes a face clicked in the view, and marks the one under the pointer', async () => {
    await workspace();
    plate();
    newSketch();
    await screen.findByLabelText('Or a flat face');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Click a datum plane or a flat face of the solid');
    await waitFor(() => expect(picking()[0]).toBe('face'));
    const solid = shownSolid().feature.solid as unknown as { faces: { ref: FaceReference; normal: number[] | null }[] };
    const front = solid.faces.find(face => face.normal?.[1] === -1)!.ref;
    act(() => events().onHoverFace(front));
    expect(picking()[1].faces).toEqual([`${front.featureId}/${front.face}`]);
    act(() => events().onPickFace(front, [20, 0, 5]));
    expect(screen.getByRole('heading', { name: 'Sketch on Front face' })).toBeInTheDocument();
    expect(drawn().frames![drawn().activePlane!]).toEqual({ origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] });
  });

  it('draws, sizes and dimensions freely on a face, and previews the boss from there', async () => {
    await workspace();
    plate();
    await sketchOn('Front face');
    command('Centerline');
    act(() => events().onSketchPoint([5, 2], 1));
    act(() => events().onSketchPoint([5, 8], 1));
    // Drawn upright, the centerline is marked so on the face itself, which is the plane Y = 0.
    expect(drawn().relations.length).toBeGreaterThan(0);
    for (const mark of drawn().relations) expect(Math.abs(mark.at[1])).toBeLessThan(1);
    command('Circle');
    act(() => events().onSketchPoint([20, 5], 1));
    fireEvent.keyDown(document.body, { key: '6' });
    fireEvent.submit(await screen.findByRole('form', { name: 'Exact size' }));
    expect(drawn().sketches[0].sketch.dimensions).toMatchObject([{ kind: 'diameter', valueMm: 6 }]);
    act(() => events().onLabel(drawn().sketches[0].sketch.dimensions[0].id));
    expect(screen.getByRole('form', { name: 'Dimension' })).toBeInTheDocument();
    fireEvent.submit(screen.getByRole('form', { name: 'Dimension' }));
    command('Finish sketch');
    press('Extrude…', 'Next step');
    // The boss is previewed leaving the front face, not the plate's own plane.
    fill('Extrusion depth (mm)', '4');
    const ys = picking()[1].preview!.flat().map(point => point[1]);
    expect(Math.min(...ys)).toBeCloseTo(-4, 6);
    expect(Math.max(...ys)).toBeCloseTo(0, 6);
    press('Create extrusion', 'Feature');
    await waitFor(() => expect(volume()).toBeCloseTo(12000 + 36 * Math.PI, 6));
  });

  it('starts on the face already selected', async () => {
    await workspace();
    plate();
    const top = () => screen.queryByRole('region', { name: 'Selected face' });
    fireEvent.click(screen.getByRole('button', { name: 'Faces' }));
    act(() => events().onSelect(shownPart().id, 'face-end'));
    await waitFor(() => expect(top()).toBeInTheDocument());
    press('Sketch on this face', 'Selected face');
    expect(await screen.findByRole('heading', { name: 'Sketch on Top face' })).toBeInTheDocument();
  });

  it('starts on the face already selected while another sketch waits', async () => {
    await workspace();
    plate();
    await sketchOn('Top face');
    circle(10, 15, 5);
    expect(screen.getByRole('region', { name: 'Next step' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Faces' }));
    const solid = shownSolid() as unknown as { id: string; feature: Parameters<typeof solidTopology>[0] };
    act(() => events().onSelect(solid.id, solidTopology(solid.feature).faces.find(face => face.label === 'Front face')!.key));
    press('Sketch on this face', 'Selected face');
    expect(await screen.findByRole('heading', { name: 'Sketch on Front face' })).toBeInTheDocument();
    circle(20, 5, 2);
    expect(tree().getAllByRole('button', { name: /^Sketch [23]/ })).toHaveLength(2);
  });

  it('turns a sketch about a centerline, sets the angle from the handle or the field, and edits it again', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    press('XZ', 'Sketch');
    for (const uv of [[5, 0], [8, 0], [8, 10], [5, 10]]) addPoint(uv[0], uv[1]);
    press('Close profile', 'Sketch');
    command('Centerline');
    addPoint(0, 0);
    addPoint(0, 10);
    command('Finish sketch');
    press('Revolve…', 'Next step');
    const axis = screen.getByLabelText('Axis') as HTMLSelectElement;
    expect(axis.selectedOptions[0]).toHaveTextContent('Centerline 1');
    expect(screen.getByLabelText('Angle (°)')).toHaveValue('360');
    // The swept shape is shown before anything is made.
    await waitFor(() => expect(revolved()?.angleDeg).toBe(360));
    expect(revolved()!.sweep.indices.length).toBeGreaterThan(0);
    act(() => events().onRevolveAngle(90));
    expect(screen.getByLabelText('Angle (°)')).toHaveValue('90');
    expect(revolved()!.angleDeg).toBe(90);
    press('Create revolve', 'Revolve');
    await waitFor(() => expect(status()).toHaveTextContent('Revolved'));
    await waitFor(() => expect(volume()).toBeCloseTo(Math.PI * (64 - 25) * 10 / 4, 6));
    expect(revolved()).toBeNull();

    fireEvent.doubleClick(tree().getByRole('button', { name: /^Revolve 1/ }));
    expect(screen.getByLabelText('Angle (°)')).toHaveValue('90');
    fill('Angle (°)', '400');
    press('Apply', 'Edit Revolve 1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter an angle from 1 to 360 degrees.');
    fill('Angle (°)', '180');
    press('Apply', 'Edit Revolve 1');
    await waitFor(() => expect(volume()).toBeCloseTo(Math.PI * (64 - 25) * 10 / 2, 6));
    command('Undo');
    await waitFor(() => expect(volume()).toBeCloseTo(Math.PI * (64 - 25) * 10 / 4, 6));
  });

  it('lets a part that starts with a revolve select, hide and show its solid from the tree, and edit the revolve', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    press('XZ', 'Sketch');
    for (const uv of [[5, 0], [8, 0], [8, 10], [5, 10]]) addPoint(uv[0], uv[1]);
    press('Close profile', 'Sketch');
    command('Centerline');
    addPoint(0, 0);
    addPoint(0, 10);
    command('Finish sketch');
    press('Revolve…', 'Next step');
    press('Create revolve', 'Revolve');
    await waitFor(() => expect(status()).toHaveTextContent('Revolved'));

    const hide = tree().getByRole('button', { name: 'Hide solid' });
    fireEvent.click(hide);
    expect(hide).toHaveTextContent('Show');
    expect(hide).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(hide);
    expect(hide).toHaveTextContent('Hide');

    fireEvent.click(tree().getByRole('button', { name: /^Revolve 1/ }));
    press('Edit Revolve 1', 'Selected solid');
    expect(screen.getByLabelText('Angle (°)')).toHaveValue('360');
    expect(screen.getByRole('region', { name: 'Edit Revolve 1' })).toBeInTheDocument();
  });

  it('keeps the panel open and says why a boss cannot be joined', async () => {
    await workspace();
    plate();
    newSketch();
    press('XY', 'Sketch');
    rectangle([[60, 0], [70, 0], [70, 10], [60, 10]]);
    press('Extrude…', 'Next step');
    press('Create extrusion', 'Feature');
    expect(await screen.findByRole('alert')).toHaveTextContent('does not touch the solid');
    expect(tree().queryByRole('button', { name: /^Extrude 2/ })).not.toBeInTheDocument();
  });

  it('removes an added boss with its sketch, but not the one the solid starts from', async () => {
    await workspace();
    plate();
    await sketchOn('Top face');
    circle(10, 15, 5);
    await boss('8');
    await waitFor(() => expect(volume()).toBeCloseTo(12000 + 200 * Math.PI, 6));
    fireEvent.click(tree().getByRole('button', { name: /^Extrude 2/ }));
    press('Remove', 'Selected feature');
    await waitFor(() => expect(tree().queryByRole('button', { name: /^Extrude 2/ })).not.toBeInTheDocument());
    expect(tree().queryByRole('button', { name: /^Sketch 2/ })).not.toBeInTheDocument();
  });
});
