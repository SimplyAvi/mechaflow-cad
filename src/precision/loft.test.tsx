import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import { loadSketchSolver } from './sketchSolver';
import type { SketchPresentation } from './SketchScene';
import type { PartDocument } from './documents';
import { DOCUMENT_SCHEMA_VERSION } from './documents';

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

const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const region = (name: string | RegExp) => within(screen.getByRole('region', { name }));
const press = (name: string, inside: string | RegExp) => fireEvent.click(region(inside).getByRole('button', { name }));
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const status = () => screen.getByRole('contentinfo');
const shownSolid = () => (spies.setParts.mock.lastCall![0] as { feature: { kind: string; solid?: { volumeMm3: number } }; ghost?: boolean }[])[0];
const volume = () => shownSolid().feature.solid!.volumeMm3;
const addPoint = (u: number, v: number) => {
  if (!screen.queryByLabelText('Point U (mm)')) press('Enter coordinates', 'Sketch');
  fill('Point U (mm)', String(u));
  fill('Point V (mm)', String(v));
  press('Add point', 'Sketch');
};
const drawn = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;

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

const newSketch = () => {
  fireEvent.click(commands().getByRole('tab', { name: 'Sketch' }));
  command('New sketch');
};
const features = () => fireEvent.click(commands().getByRole('tab', { name: 'Features' }));
/** A square about the origin on a datum plane or a plane of the part's own. */
function square(plane: string, half: number) {
  press(plane, 'Sketch');
  command('Rectangle');
  addPoint(-half, -half);
  addPoint(half, half);
  command('Finish sketch');
}
/** A plane `offset` mm above XY. */
async function planeAt(offset: string) {
  features();
  command('Datum plane');
  fill('Offset (mm)', offset);
  press('Create plane', 'Plane');
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Plane' })).not.toBeInTheDocument());
}
/** Squares of 40 on XY and of 20 on a plane 30 mm up. */
async function twoProfiles() {
  command('New part');
  newSketch();
  square('XY', 20);
  await planeAt('30');
  newSketch();
  square('Plane 1', 10);
}
/** What the loft panel lists, top to bottom: each name, and whether it is taken. */
const listed = () => region(/Loft/).getAllByRole('checkbox').map(box => [box.closest('label')!.textContent, (box as HTMLInputElement).checked]);
const made = async (status_: string) => {
  await waitFor(() => expect(status()).toHaveTextContent(status_));
};
/** h/3 (A + a + √(Aa)) for the two squares. */
const FRUSTUM = 30 / 3 * (1600 + 400 + 800);

describe('lofts in the workspace', () => {
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('blends two waiting sketches, keeps a later hole through an edit, and reopens both', async () => {
    const store = await workspace();
    command('New part');
    newSketch();
    square('XY', 20);
    features();
    // One profile is nothing to blend.
    expect(commands().getByRole('button', { name: 'Loft' })).toHaveAttribute('aria-disabled', 'true');
    await planeAt('30');
    // A sketch that waits does not stop the next one.
    newSketch();
    square('Plane 1', 10);
    expect(status()).toHaveTextContent('Loft blends the waiting profiles');
    press('Loft…', 'Next step');
    // Both are taken, from the lower plane up, and lit in the view.
    expect(listed()).toEqual([['SketchXY plane', true], ['Sketch 2Plane 1', true]]);
    expect(drawn().sketches.filter(item => item.highlighted)).toHaveLength(2);
    press('Create loft', 'Loft');
    await made('Lofted');
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM, 3));
    expect(tree().getByRole('button', { name: /^Loft 1, ?2 profiles/ })).toBeInTheDocument();

    features();
    command('Hole');
    await waitFor(() => expect(within(screen.getByLabelText('Start face')).getByRole('option', { name: 'Top face' })).toBeInTheDocument());
    const faces = screen.getByLabelText<HTMLSelectElement>('Start face');
    fireEvent.change(faces, { target: { value: within(faces).getByRole<HTMLOptionElement>('option', { name: 'Top face' }).value } });
    fill('Diameter (mm)', '6');
    press('Create hole', 'Hole');
    await made('Hole made');
    const bore = Math.PI * 9 * 30;
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM - bore, 3));

    // Raising the top plane lengthens the loft, and the hole stays on its end.
    fireEvent.doubleClick(tree().getByRole('button', { name: /^Plane 1/ }));
    await screen.findByLabelText('Offset (mm)');
    fill('Offset (mm)', '45');
    press('Apply', /Edit Plane 1/);
    await made('Plane 1 updated');
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM * 1.5 - bore * 1.5, 3));
    expect(screen.queryByRole('region', { name: 'Rebuild problem' })).not.toBeInTheDocument();
    command('Undo');
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM - bore, 3));

    command('Save');
    await made('Saved Part 1');
    const saved = (await store.documents.open())!.file;
    expect(saved).toMatchObject({ schema_version: DOCUMENT_SCHEMA_VERSION });
    expect((saved.document as PartDocument).features.map(item => item.kind)).toEqual(['sketch', 'plane', 'sketch', 'loft', 'hole']);
    store.view.unmount();
    spies.setParts.mockClear();
    await store.mount();
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM - bore, 3));
  });

  it('takes a section drawn after it, lets the order be changed, and says when the order is wrong', async () => {
    await workspace();
    await twoProfiles();
    features();
    command('Loft');
    press('Create loft', 'Loft');
    await made('Lofted');
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM, 3));

    await planeAt('15');
    newSketch();
    square('Plane 2', 25);
    features();
    fireEvent.doubleClick(tree().getByRole('button', { name: /^Loft 1, ?2 profiles/ }));
    // The solid is shown through, so the profiles inside it can be seen.
    await waitFor(() => expect(shownSolid().ghost).toBe(true));
    expect(listed()).toEqual([['SketchXY plane', true], ['Sketch 2Plane 1', true], ['Sketch 3Plane 2', false]]);
    fireEvent.click(region(/Loft/).getByRole('checkbox', { name: /Sketch 3/ }));
    // It was added at the end, above the top: out of order until it is moved between the two.
    press('Apply', /Edit Loft 1/);
    await waitFor(() => expect(region(/Edit Loft 1/).getByRole('alert')).toHaveTextContent('Sketch 3 is out of order'));
    press('Move Sketch 3 up', /Edit Loft 1/);
    expect(listed().map(([name]) => name)).toEqual(['SketchXY plane', 'Sketch 3Plane 2', 'Sketch 2Plane 1']);
    expect(region(/Edit Loft 1/).queryByRole('alert')).not.toBeInTheDocument();
    press('Apply', /Edit Loft 1/);
    await made('Loft 1 updated');
    await waitFor(() => expect(volume()).toBeGreaterThan(FRUSTUM * 1.2));
    expect(tree().getByRole('button', { name: /^Loft 1, ?3 profiles/ })).toBeInTheDocument();

    command('Undo');
    await waitFor(() => expect(volume()).toBeCloseTo(FRUSTUM, 3));
  });

  it('discards a stray profile before there is a solid, while another waits', async () => {
    await workspace();
    command('New part');
    newSketch();
    square('XY', 20);
    const discard = () => region('Next step').queryByRole('button', { name: 'Discard sketch' });
    expect(discard()).not.toBeInTheDocument();
    newSketch();
    square('XZ', 10);
    fireEvent.click(tree().getByRole('button', { name: /^Sketch,/ }));
    press('Discard sketch', 'Next step');
    expect(status()).toHaveTextContent('Sketch discarded');
    expect(tree().queryByRole('button', { name: /^Sketch,/ })).not.toBeInTheDocument();
    expect(tree().getByRole('button', { name: /^Sketch 2/ })).toBeInTheDocument();
    expect(discard()).not.toBeInTheDocument();
  });

  it('asks for two profiles, and removes an added loft with its sketches', async () => {
    await workspace();
    await twoProfiles();
    features();
    // Extrude takes the sketch picked in the tree, not only the newest.
    fireEvent.click(tree().getByRole('button', { name: /^Sketch,/ }));
    command('Extrude');
    command('Extrude');
    fill('Extrusion depth (mm)', '10');
    press('Create extrusion', 'Feature');
    await waitFor(() => expect(volume()).toBeCloseTo(16000, 3));
    await planeAt('50');
    newSketch();
    square('Plane 2', 5);
    features();
    command('Loft');
    fireEvent.click(region('Loft').getByRole('checkbox', { name: /Sketch 3/ }));
    press('Create loft', 'Loft');
    expect(region('Loft').getByRole('alert')).toHaveTextContent('Choose at least two profiles.');
    fireEvent.click(region('Loft').getByRole('checkbox', { name: /Sketch 3/ }));
    // The plate reaches 10 mm, so the loft from 30 mm up does not touch it.
    press('Create loft', 'Loft');
    await waitFor(() => expect(region('Loft').getByRole('alert')).toHaveTextContent('does not touch the solid'));
    press('Close editor', 'Loft');
    expect(shownSolid().ghost).toBeFalsy();

    features();
    command('Edit depth');
    fill('Extrusion depth (mm)', '30');
    press('Apply depth', 'Feature');
    await waitFor(() => expect(volume()).toBeCloseTo(48000, 3));
    features();
    command('Loft');
    press('Create loft', 'Loft');
    await made('Lofted');
    await waitFor(() => expect(volume()).toBeCloseTo(48000 + 20 / 3 * (400 + 100 + 200), 3));
    press('Remove', 'Selected feature');
    await waitFor(() => expect(volume()).toBeCloseTo(48000, 3));
    expect(tree().queryByRole('button', { name: /^Sketch [23]/ })).not.toBeInTheDocument();
  });
});
