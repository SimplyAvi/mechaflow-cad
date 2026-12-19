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
import type { Highlight } from './TopologyScene';
import { DOCUMENT_SCHEMA_VERSION, type PartDocument } from './documents';
import { holesOf } from '../library/fasteners';

const spies = vi.hoisted(() => ({ events: null as unknown, setParts: vi.fn(), setPicking: vi.fn(), fit: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setGhosts() {}
  setWiring() {}
  setParts = spies.setParts;
  setPicking = spies.setPicking;
  setPoses() {}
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
  setSketch() {}
  setSketchLabels() {}
  setRevolve() {} setGlyphs() {} setRelations() {}
  setFilter() {}
  fit = spies.fit;
  setExploded() {}
  pin() { return () => {}; }
  /** Looking straight down on the plate's top face, a pixel to the millimetre. */
  onPlane({ x, y }: { x: number; y: number }) { return [x, y, 10]; }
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
  if (!screen.queryByLabelText('Point U (mm)')) fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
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

/** Pick a face by its label once the kernel has listed them. */
async function startFace(label: string) {
  const select = await screen.findByLabelText('Start face');
  const option = within(select).getByRole('option', { name: label }) as HTMLOptionElement;
  fireEvent.change(select, { target: { value: option.value } });
}
const tick = async (name: RegExp) => fireEvent.click(await screen.findByRole('checkbox', { name }));

describe('cut, hole, fillet and chamfer in the workspace', () => {
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('sketches a window, cuts it through, then saves and rebuilds it after a reload', async () => {
    const store = await workspace();
    plate();
    command('Cut');
    expect(status()).toHaveTextContent('draw the area to remove');
    press('XY', 'Sketch');
    // The solid stays in view, see-through, so the cut can be placed against it.
    expect(shownSolid().ghost).toBe(true);
    for (const [u, v] of [[10, 10], [30, 10], [30, 20], [10, 20]]) addPoint(u, v);
    press('Close profile', 'Sketch');
    command('Finish sketch');
    expect(region('Cut').getByRole('radio', { name: 'Through all' })).toBeChecked();
    press('Create cut', 'Cut');
    await waitFor(() => expect(status()).toHaveTextContent('Cut made'));
    await waitFor(() => expect(volume()).toBeCloseTo(22000, 6));
    expect(tree().getByRole('button', { name: /Cut 1, ?Through/ })).toHaveAttribute('aria-current', 'true');
    // Both sketches say how defined they are.
    await waitFor(() => expect(tree().getByRole('button', { name: /Sketch 2, ?under-defined/i })).toBeVisible());
    expect(tree().getByRole('button', { name: /^Sketch, ?under-defined/i })).toBeVisible();
    expect(region('Selected feature').getByText('Through')).toBeVisible();

    // The cut's own sketch can be reopened from the tree, and the solid follows it.
    fireEvent.doubleClick(tree().getByRole('button', { name: /Sketch 2/ }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Sketch elements' })).getByRole('button', { name: /^Line 1(,|$)/ }));
    command('Dimension');
    fill('Distance (mm)', '30');
    fireEvent.click(screen.getByRole('button', { name: 'Apply dimension' }));
    command('Finish sketch');
    // Nothing else holds the other sides, so only the direction of the change is certain: more is removed.
    await waitFor(() => expect(volume()).toBeLessThan(21500));
    command('Undo');
    await waitFor(() => expect(volume()).toBeCloseTo(22000, 6));

    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1'));
    expect((await store.documents.open())!.file).toMatchObject({ schema_version: DOCUMENT_SCHEMA_VERSION, document: { features: [{ kind: 'sketch' }, { kind: 'extrude' }, { kind: 'sketch' }, { kind: 'cut', depthMm: null }] } });
    store.view.unmount();
    spies.setParts.mockClear();
    await store.mount();
    await waitFor(() => expect(volume()).toBeCloseTo(22000, 6));
  });

  it('drills a hole on a chosen or clicked face and edits it from the tree', async () => {
    await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    // A new hole needs no numbers: the exact fields stay folded away, and its size is on the model.
    expect(screen.getByText('Exact values').closest('details')).not.toHaveAttribute('open');
    expect(screen.getByLabelText('Size on the model (mm)')).toHaveValue(screen.getByLabelText<HTMLInputElement>('Diameter (mm)').value);
    // Faces read in the same order as the edge list, whatever order the kernel holds them in.
    expect([...screen.getByLabelText<HTMLSelectElement>('Start face').options].slice(1).map(option => option.textContent))
      .toEqual(['Top face', 'Bottom face', 'Front face', 'Back face', 'Right face', 'Left face']);
    expect(screen.getByLabelText('Center X (mm)')).toHaveValue('40');
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('15');
    // With the hole on a face, a click takes an edge to dimension from, else another face.
    expect(picking()[0]).toBe('face-or-edge');
    expect(picking()[1].faces).toHaveLength(1);
    // A click in the view moves the center there, to the nearest millimetre.
    const [, marked] = picking();
    const [featureId, face] = marked.faces[0].split('/');
    act(() => events().onPickFace({ featureId, face }, [20.3, 14.8, 10]));
    expect(screen.getByLabelText('Center X (mm)')).toHaveValue('20');
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('15');
    fill('Diameter (mm)', '10');
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 250, 5));

    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1, ?⌀ 10 mm/ }));
    fill('Diameter (mm)', '6');
    fireEvent.click(await screen.findByRole('radio', { name: 'To a depth' }));
    fill('Depth (mm)', '4');
    press('Apply', 'Edit Hole 1');
    await waitFor(() => expect(status()).toHaveTextContent('Hole 1 updated'));
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 9 * 4, 5));
  });

  it('holds a bearing bore at the distance typed from an edge', async () => {
    const store = await workspace();
    plate();
    command('Bearing seat');
    const place = await screen.findByLabelText<HTMLSelectElement>('Where it goes');
    fireEvent.change(place, { target: { value: (await within(place).findByRole<HTMLOptionElement>('option', { name: 'Top face' })).value } });
    const from = screen.getByLabelText<HTMLSelectElement>('Dimension from edge');
    const left = [...from.options].find(option => /, 30 mm$/.test(option.textContent ?? ''))!;
    fireEvent.change(from, { target: { value: left.value } });
    expect(screen.getByLabelText('Distance from edge (mm)')).toHaveValue('40');
    fill('Distance from edge (mm)', '20');
    fireEvent.click(screen.getByRole('button', { name: 'Apply distance' }));
    expect(screen.queryByLabelText('Distance from edge (mm)')).not.toBeInTheDocument();
    expect(['20', '60']).toContain(screen.getByLabelText<HTMLInputElement>('Center X (mm)').value);
    press('Cut seat', 'Bearing seat');
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * (11 ** 2 * 7 + 10 ** 2 * 3), 4));
    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved'));
    const saved = (await store.documents.open())!.file.document as PartDocument;
    expect(saved.features.at(-1)!.metadata.holePosition).toMatchObject({ distanceMm: 20 });
  });

  it('has clicks choose faces, not bodies, from the moment Hole is pressed', async () => {
    let start = () => {};
    const started = new Promise<void>(resolve => { start = resolve; });
    await workspace(() => {
      const real = inProcessKernel();
      return { ...real, evaluate: async (part, options) => { await started; return real.evaluate(part, options); } };
    });
    plate();
    command('Hole');
    expect(region('Hole').getByText('Starting the geometry kernel…')).toBeVisible();
    expect(spies.setPicking.mock.lastCall).toMatchObject(['face', {}, false]);
    start();
    await screen.findByLabelText('Start face');
    await waitFor(() => expect(spies.setPicking.mock.lastCall).toMatchObject(['face', {}, true]));
    press('Cancel', 'Hole');
    expect(picking()[0]).toBeNull();
  });

  it('dimensions a hole from the edges of the part, like a sketch point', async () => {
    const store = await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('15');
    // The plate's long top edges run along X at Y = 0 and Y = 30, so the middle is 15 from either.
    const from = screen.getByLabelText<HTMLSelectElement>('Dimension from edge');
    const long = [...from.options].filter(option => /, 80 mm$/.test(option.textContent ?? ''));
    expect(long).toHaveLength(2);
    // Upright edges cross the top face, so nothing is measured along it from them.
    expect([...from.options].some(option => /, 10 mm$/.test(option.textContent ?? ''))).toBe(false);
    const ref = (key: string) => {
      const [a, b, index] = key.split('|');
      const face = (text: string) => ({ featureId: text.split('/')[0], face: text.split('/')[1] });
      return { faces: [face(a), face(b)] as [ReturnType<typeof face>, ReturnType<typeof face>], index: Number(index) };
    };

    // Picked in the view, the edge is marked and its distance opens on the model, already measured.
    act(() => events().onPickEdge(ref(long[0].value)));
    expect(picking()[1].edges).toEqual([long[0].value]);
    expect(screen.getByLabelText('Distance from edge (mm)')).toHaveValue('15');
    fill('Distance from edge (mm)', '8.12345');
    fireEvent.click(screen.getByRole('button', { name: 'Apply distance' }));
    // The hole moves straight off that edge: across it only, and on the same side.
    expect(screen.getByLabelText('Center X (mm)')).toHaveValue('40');
    const y = screen.getByLabelText<HTMLInputElement>('Center Y (mm)').value;
    expect(y).toBe('8.1235');
    expect(screen.queryByLabelText('Distance from edge (mm)')).not.toBeInTheDocument();

    // The other long edge, chosen from the list, measures to the far side: the plate is 30 wide.
    fireEvent.change(from, { target: { value: long[1].value } });
    expect(screen.getByLabelText('Distance from edge (mm)')).toHaveValue('21.8765');
    fireEvent.click(screen.getByRole('button', { name: 'Stop dimensioning' }));
    expect(screen.queryByLabelText('Distance from edge (mm)')).not.toBeInTheDocument();

    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));

    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved'));
    // The second edge was never accepted, so the first still holds the hole.
    const saved = (await store.documents.open())!.file.document as PartDocument;
    expect(saved.features.at(-1)!.metadata.holePosition).toEqual({ edge: ref(long[0].value), distanceMm: 8.12345 });
    fireEvent.change(screen.getByLabelText('Unit system'), { target: { value: 'us' } });
    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    expect(await screen.findByLabelText('Center Y (in)')).toHaveValue('0.3198');
  });

  /** The options of the hole panel's edge list for the plate's long top edges: Y = 0, then the far one. */
  const longEdges = () => [...screen.getByLabelText<HTMLSelectElement>('Dimension from edge').options].filter(option => /, 80 mm$/.test(option.textContent ?? ''));
  const measureFrom = (value: string) => fireEvent.change(screen.getByLabelText('Dimension from edge'), { target: { value } });

  it('drops an edge dimension that is cancelled, and refuses one for a hole with no center', async () => {
    const store = await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    const [near] = longEdges();
    fill('Center X (mm)', '');
    measureFrom(near.value);
    expect(region('Hole').getByRole('alert')).toHaveTextContent('Place the hole on a face');
    expect(screen.getByLabelText('Center X (mm)')).toHaveValue('');
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('15');
    fill('Center X (mm)', '40');

    measureFrom(near.value);
    expect(screen.getByLabelText('Distance from edge (mm)')).toHaveValue('15');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Distance from edge (mm)')).not.toBeInTheDocument();
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1'));
    const saved = (await store.documents.open())!.file.document as PartDocument;
    expect(saved.features.at(-1)!.metadata).not.toHaveProperty('holePosition');
  });

  it('holds a hole from two edges, replaces a parallel one, and lets both go when it is moved', async () => {
    const store = await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    const [front, back] = longEdges();
    const [left, right] = [...screen.getByLabelText<HTMLSelectElement>('Dimension from edge').options].filter(option => /, 30 mm$/.test(option.textContent ?? ''));
    const center = () => ['X', 'Y'].map(axis => Number(screen.getByLabelText<HTMLInputElement>(`Center ${axis} (mm)`).value));
    const hold = (value: string, mm: string) => {
      measureFrom(value);
      fill('Distance from edge (mm)', mm);
      fireEvent.click(screen.getByRole('button', { name: 'Apply distance' }));
    };
    hold(front.value, '8');
    const [, y] = center();
    expect([8, 22]).toContain(y);
    hold(left.value, '12');
    const [x] = center();
    expect([12, 68]).toContain(x);
    // The second edge moves the hole along the first only.
    expect(center()).toEqual([x, y]);
    const held = () => region('Hole').getByText(/^Held/);
    expect(held()).toHaveTextContent(/^Held 8 mm from .* and 12 mm from /);
    expect(held()).not.toHaveTextContent('took the place');

    // Cancelling another dimension leaves both that were accepted.
    measureFrom(right.value);
    fireEvent.click(screen.getByRole('button', { name: 'Stop dimensioning' }));
    expect(held()).toHaveTextContent(/^Held 8 mm from .* and 12 mm from /);

    // The back edge runs the same way as the front one, 30 across from it.
    hold(back.value, '5');
    expect(center()).toEqual([x, y === 8 ? 25 : 5]);
    expect(held()).toHaveTextContent(/^Held 12 mm from .* and 5 mm from .*took the place/);
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1'));
    const saved = (await store.documents.open())!.file.document as PartDocument;
    expect((saved.features.at(-1)!.metadata.holePosition as { distanceMm: number }[]).map(item => item.distanceMm)).toEqual([12, 5]);
    expect(holesOf(saved).map(hole => hole.from.slice(0, 2))).toEqual([[x, y === 8 ? 25 : 5]]);

    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    await screen.findByLabelText('Center X (mm)');
    expect(region('Edit Hole 1').getByText(/^Held 12 mm from .* and 5 mm from /)).toBeVisible();
    fill('Center X (mm)', '30');
    expect(region('Edit Hole 1').queryByText(/^Held/)).not.toBeInTheDocument();
  });

  it('keeps a held hole where it is when its handle is only clicked, and moves it by as much as it is dragged', async () => {
    await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    const center = () => ['X', 'Y'].map(axis => Number(screen.getByLabelText<HTMLInputElement>(`Center ${axis} (mm)`).value));
    const [front] = longEdges();
    const left = [...screen.getByLabelText<HTMLSelectElement>('Dimension from edge').options].find(option => /, 30 mm$/.test(option.textContent ?? ''))!;
    for (const [value, mm] of [[front.value, '8.5'], [left.value, '12']]) {
      measureFrom(value);
      fill('Distance from edge (mm)', mm);
      fireEvent.click(screen.getByRole('button', { name: 'Apply distance' }));
    }
    const before = center();
    const handle = screen.getByRole('button', { name: 'Move hole' });
    // Gripped off its middle, as a hand does.
    const grip = { clientX: before[0] + 9, clientY: before[1] - 6 };
    fireEvent.pointerDown(handle, grip);
    fireEvent.pointerMove(handle, { ...grip, clientX: grip.clientX + 1 });
    fireEvent.pointerUp(handle);
    expect(center()).toEqual(before);
    expect(region('Hole').getByText(/^Held/)).toHaveTextContent(/^Held 8.5 mm from .* and 12 mm from /);

    fireEvent.pointerDown(handle, grip);
    fireEvent.pointerMove(handle, { clientX: grip.clientX + 10, clientY: grip.clientY + 0.5 });
    fireEvent.pointerUp(handle);
    expect(center()).toEqual([before[0] + 10, before[1] + 0.5]);
    expect(region('Hole').queryByText(/^Held/)).not.toBeInTheDocument();
  });

  it('records where a held hole went when its edge moved, without an undo step of its own', async () => {
    const store = await workspace();
    command('New part');
    command('New sketch');
    press('XY', 'Sketch');
    command('Rectangle');
    act(() => events().onSketchPoint([0, 0], 1));
    act(() => events().onSketchPoint([80, 30], 1));
    command('Finish sketch');
    command('Extrude');
    fill('Extrusion depth (mm)', '10');
    press('Create extrusion', 'Feature');
    command('Hole');
    await startFace('Top face');
    for (const { value } of longEdges()) {
      measureFrom(value);
      fill('Distance from edge (mm)', '8');
      fireEvent.click(screen.getByRole('button', { name: 'Apply distance' }));
      if (screen.getByLabelText<HTMLInputElement>('Center Y (mm)').value === '22') break;
    }
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('22');
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));

    // The plate is made 40 wide and saved at once: the save waits for the hole to follow its edge.
    fireEvent.doubleClick(tree().getByRole('button', { name: /^Sketch/ }));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Sketch elements' })).getByRole('button', { name: /^Line 2(,|$)/ }));
    command('Dimension');
    fill('Distance (mm)', '40');
    fireEvent.click(screen.getByRole('button', { name: 'Apply dimension' }));
    command('Finish sketch');
    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved Part 1'));
    const saved = (await store.documents.open())!.file.document as PartDocument;
    expect(holesOf(saved).map(hole => hole.from)).toEqual([[40, expect.closeTo(32, 6), 0]]);
    await waitFor(() => expect(volume()).toBeCloseTo(80 * 40 * 10 - Math.PI * 2.5 ** 2 * 10, 5));
    expect(status()).not.toHaveTextContent('Unsaved changes');
    command('Undo');
    expect(status()).toHaveTextContent('Undid Edit sketch.');
  });

  it('shows the depth a blank field cuts, shallower by the gap typed', async () => {
    await workspace();
    plate();
    command('Seal groove');
    const select = await screen.findByLabelText('Groove in');
    fireEvent.change(select, { target: { value: (await within(select).findByRole<HTMLOptionElement>('option', { name: 'Top face' })).value } });
    const depth = () => screen.getByLabelText('Groove depth (mm)');
    // Trelleborg's axial groove for a 2.65 ring is 2 deep to the mating face.
    expect(depth()).toHaveAttribute('placeholder', '2 standard');
    fill('Gap to the mating part (mm)', '0.1');
    expect(depth()).toHaveAttribute('placeholder', '1.9 standard');
    press('Cut groove', 'Seal groove');
    await waitFor(() => expect(status()).toHaveTextContent('Groove cut'));
    // The 20 mm ring's groove is 25.3 across outside and 17.7 inside.
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI / 4 * (25.3 ** 2 - 17.7 ** 2) * 1.9, 5));
  });

  it('groups the modeling tools under tabs, as established CAD tools do', async () => {
    await workspace();
    plate();
    const tabs = () => commands().getAllByRole('tab').map(tab => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? '*' : ''}`);
    const groups = () => Object.fromEntries(within(commands().getByRole('tabpanel')).getAllByRole('group')
      .map(group => [group.getAttribute('aria-label'), within(group).getAllByRole('button').map(button => button.textContent)]));
    expect(tabs()).toEqual(['Features*', 'Sketch', 'Analyze']);
    expect(groups()).toEqual({
      'Add material': ['Extrude', 'Revolve', 'Loft', 'Edit depth'], 'Remove material': ['Cut', 'Hole', 'Thread', 'Keyway', 'Ring groove', 'Seal groove', 'Bearing seat', 'Coupling end', 'Standard holes'],
      Pattern: ['Linear pattern', 'Circular pattern', 'Mirror'], Edges: ['Fillet', 'Chamfer'], Reference: ['Datum plane', 'Connector'], Body: ['Measure arm'],
    });
    // The tooltip names the group; the description stays what the command says.
    const cut = commands().getByRole('button', { name: 'Cut' });
    expect(within(cut.parentElement!).getByRole('tooltip')).toHaveTextContent(/^Features · Remove material/);
    expect(cut).toHaveAccessibleDescription(/^Extruded cut:/);

    const selected = commands().getByRole('tab', { name: 'Features' });
    selected.focus();
    fireEvent.keyDown(selected, { key: 'ArrowRight' });
    expect(commands().getByRole('tab', { name: 'Sketch' })).toHaveFocus();
    expect(tabs()).toEqual(['Features', 'Sketch*', 'Analyze']);
    expect(groups()).toEqual({ Sketch: ['New sketch', 'Edit sketch'], Draw: ['Line', 'Rectangle', 'Circle', 'Arc', 'Polygon'], Body: ['Measure arm'] });
    fireEvent.click(commands().getByRole('tab', { name: 'Analyze' }));
    expect(groups()).toEqual({ Studies: ['Study', 'Analyses'], Check: ['Checks'], Rationale: ['Decisions', 'Report'] });

    command('New assembly');
    expect(tabs()).toEqual(['Assembly*', 'Analyze']);
    expect(groups()).toEqual({
      Layout: ['Layout', 'Link', 'Envelope', 'Cable'], Components: ['Insert component', 'Standard parts', 'Open part', 'Remove'], Position: ['Mate', 'Anchor'],
      Fasteners: ['Add fasteners'], 'Explode & motion': ['Explode', 'Preview motion'], Electrical: ['Wiring'], Body: ['Measure arm'],
    });
    fireEvent.click(commands().getByRole('tab', { name: 'Analyze' }));
    expect(groups()).toMatchObject({ Check: ['Checks', 'Check fit', 'Size fasteners'] });
  });

  it('starts a sketch with the tool picked on the Sketch tab', async () => {
    await workspace();
    command('New part');
    command('Rectangle');
    press('XY', 'Sketch');
    expect(commands().getByRole('button', { name: 'Rectangle' })).toHaveAttribute('aria-pressed', 'true');
    addPoint(0, 0);
    addPoint(40, 20);
    command('Finish sketch');
    // Leaving the sketch returns to the features, where the next step is.
    expect(commands().getByRole('tab', { name: 'Features' })).toHaveAttribute('aria-selected', 'true');
    command('Extrude');
    fill('Extrusion depth (mm)', '10');
    press('Create extrusion', 'Feature');
    expect(shownSolid().feature.kind).toBe('profile-extrusion');
  });

  /** Pick the face or edge of the solid that has this label, as a click in the view would. */
  const select = (filter: 'Faces' | 'Edges', find: (topology: ReturnType<typeof solidTopology>) => string) => {
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Selection filter' })).getByRole('button', { name: filter }));
    const solid = shownSolid() as unknown as { id: string; feature: Parameters<typeof solidTopology>[0] };
    act(() => events().onSelect(solid.id, find(solidTopology(solid.feature))));
  };
  /** The edge along the middle of the top front of the plate. */
  const topFront = (topology: ReturnType<typeof solidTopology>) => topology.edges.find(edge =>
    edge.points.every(([, y, z]) => Math.abs(y) < 1e-6 && Math.abs(z - 10) < 1e-6))!.key;

  it('starts a fillet and a chamfer on the edge already selected', async () => {
    await workspace();
    plate();
    select('Edges', topFront);
    command('Fillet');
    const box = await screen.findByRole('checkbox', { name: /^Top \/ Front, 80 mm/ });
    await waitFor(() => expect(box).toBeChecked());
    expect(screen.getByRole('group', { name: 'Edges, 1 chosen' })).toBeVisible();
    fill('Radius (mm)', '3');
    press('Create fillet', 'Fillet');
    await waitFor(() => expect(status()).toHaveTextContent('Edges filleted'));

    // On a solid the kernel built, the selection carries its name already.
    await waitFor(() => expect(shownSolid().feature.kind).toBe('mesh'));
    select('Edges', topology => topology.edges.find(edge => Math.abs(edge.lengthMm - 30) < 1e-6)!.key);
    command('Chamfer');
    expect(await screen.findByRole('group', { name: 'Edges, 1 chosen' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    // Closing the panel drops the selection with it: the next one starts empty.
    command('Chamfer');
    expect(await screen.findByRole('group', { name: 'Edges, 0 chosen' })).toBeVisible();
  });

  it('starts a hole on the face already selected, sized by type and screw', async () => {
    await workspace();
    plate();
    select('Faces', topology => topology.faces.find(face => face.label === 'Extruded face')!.key);
    command('Hole');
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>('Start face').selectedOptions[0]).toHaveTextContent('Top face'));
    expect(screen.getByLabelText('Center X (mm)')).toHaveValue('40');
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('15');

    fireEvent.click(screen.getByText('Exact values'));
    const type = screen.getByLabelText('Hole type'), size = screen.getByLabelText('Screw size');
    // 5 mm is no screw's clearance hole.
    expect(size).toHaveValue('');
    fireEvent.change(size, { target: { value: 'M5' } });
    expect(screen.getByLabelText('Diameter (mm)')).toHaveValue('5.5');
    fireEvent.change(type, { target: { value: 'tapMm' } });
    expect(screen.getByLabelText('Diameter (mm)')).toHaveValue('4.2');
    // A size chosen from the list names a screw, so the hole carries its thread.
    expect(screen.getByText(/Drilled for tapping M5x0\.8\. The thread is drawn on the hole/)).toBeVisible();
    // A diameter typed by hand is its own size.
    fill('Diameter (mm)', '7');
    expect(size).toHaveValue('');
    fireEvent.change(size, { target: { value: 'M5' } });
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 2.1 ** 2 * 10, 5));
    // Editing it reads the type and size back from the diameter.
    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    expect(screen.getByLabelText('Hole type')).toHaveValue('tapMm');
    expect(screen.getByLabelText('Screw size')).toHaveValue('M5');
  });

  it('counts the shear planes of a hole only once it is made', async () => {
    await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    fireEvent.click(screen.getByText('Exact values'));
    fireEvent.change(screen.getByLabelText('Screw size'), { target: { value: 'M5' } });
    fireEvent.click(screen.getByText('Will the screw shear off?'));
    fill('Load across the screw (N)', '8000');
    const planes = () => screen.getByLabelText<HTMLSelectElement>('Shear planes');
    expect(planes().selectedOptions[0]).toHaveTextContent('Counted once the hole is made');
    expect(screen.queryByText(/will shear off:/)).not.toBeInTheDocument();
    fireEvent.change(planes(), { target: { value: '2' } });
    expect(screen.getByText(/across 2 shear planes through the thread/)).toBeVisible();
    expect(screen.queryByText(/^Set to 2 shear planes/)).not.toBeInTheDocument();
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    expect(await screen.findByText('Set to 2 shear planes; the hole as drawn shows 1.')).toBeInTheDocument();
    expect(planes().options[0]).toHaveTextContent('As drawn (1)');
  });

  it('keeps the metric screw a hole is for while the sizes are shown in inches', async () => {
    await workspace();
    plate();
    fireEvent.change(screen.getByLabelText('Unit system'), { target: { value: 'us' } });
    command('Hole');
    await startFace('Top face');
    // ISO 273 medium clearance: 3.4 mm for M3 and 6.6 mm for M6; the M5 tap drill is 4.2 mm.
    for (const [thread, kind, inches] of [['M3', 'holeMm', '0.1339'], ['M5', 'tapMm', '0.1654'], ['M6', 'holeMm', '0.2598']]) {
      fireEvent.change(screen.getByLabelText('Screw size'), { target: { value: thread } });
      fireEvent.change(screen.getByLabelText('Hole type'), { target: { value: kind } });
      expect(screen.getByLabelText('Diameter (in)')).toHaveValue(inches);
      expect(screen.getByLabelText('Screw')).toHaveValue('socket-head');
    }
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 3.3 ** 2 * 10, 5));
    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    expect(screen.getByLabelText('Screw size')).toHaveValue('M6');
    expect(screen.getByLabelText('Screw')).toHaveValue('socket-head');
  });

  it('never asks how a standard screw is made, whose estimated weight says so', async () => {
    await workspace();
    command('New screw');
    fill('Screw size', 'M10x1.25');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const weight = await screen.findByRole('group', { name: 'Weight' });
    await waitFor(() => expect(weight).toHaveTextContent('Estimated'));
    expect(weight).not.toHaveTextContent(/publishes|Published/);
    expect(screen.queryByRole('combobox', { name: 'Manufacturing process' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recommend fabrication' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export STL or 3MF' })).toBeInTheDocument();
    fireEvent.click(commands().getByRole('tab', { name: 'Analyze' }));
    fireEvent.click(commands().getByRole('button', { name: /^Checks/ }));
    expect(screen.getByRole('region', { name: 'Checks' })).not.toHaveTextContent('no manufacturing process');
  });

  it('frames a standard part again only when it becomes another kind', async () => {
    await workspace();
    const shown = () => (shownSolid()?.feature as { revision?: string } | undefined)?.revision;
    const open = (name: RegExp) => fireEvent.doubleClick(tree().getByRole('button', { name }));
    /** Apply the open panel, and wait for the solid the kernel builds of it. */
    const applied = async () => {
      const before = shown();
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
      await waitFor(() => expect(shown()).not.toBe(before));
    };
    command('New screw');
    await waitFor(() => expect(shown()).toBeDefined());
    fill('Screw size', 'M10x1.25');
    await applied();
    open(/M10/);
    fireEvent.change(screen.getByLabelText('Screw length'), { target: { value: '60' } });
    await applied();
    command('New pin');
    await waitFor(() => expect(shown()).toBeDefined());
    fireEvent.change(screen.getByLabelText('Pin size'), { target: { value: '10' } });
    await applied();
    expect(spies.fit).not.toHaveBeenCalled();

    command('New fitting');
    await waitFor(() => expect(shown()).toBeDefined());
    fill('Kind of part', 'coupling');
    await applied();
    await waitFor(() => expect(spies.fit).toHaveBeenCalledTimes(1));
    open(/coupling/i);
    fill('Coupling size', '41.3');
    await applied();
    expect(spies.fit).toHaveBeenCalledTimes(1);
  });

  it('goes back to the part’s own strength when the one stated for an insert is cleared', async () => {
    const { documents } = await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    fill('Hole type', 'insert');
    const strength = () => screen.getByLabelText(/^Part yield strength/);
    fireEvent.change(screen.getByLabelText(/^Load pulling it out/), { target: { value: '200' } });
    for (const gone of ['', 'abc', '200000']) {
      fireEvent.change(strength(), { target: { value: '500' } });
      expect(screen.getByText(/The insert holds/)).toBeInTheDocument();
      fireEvent.change(strength(), { target: { value: gone } });
      // This plate has no material, so nothing is left to judge it by.
      expect(screen.queryByText(/The insert holds/)).not.toBeInTheDocument();
      expect(screen.getByText(/has no yield strength/)).toBeInTheDocument();
    }
    fireEvent.change(strength(), { target: { value: '' } });
    press('Create hole', 'Hole');
    await waitFor(() => expect(tree().getByRole('button', { name: /^Hole 1/ })).toBeVisible());
    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved'));
    const saved = (await documents.open())!.file.document as PartDocument;
    const hole = saved.features.find(feature => feature.kind === 'hole');
    expect(hole?.kind === 'hole' && hole.standard?.check).toEqual({ axialN: 200 });
  });

  it('drops the bore of a coupling size that has none for the shaft, and picks one again when a size does', async () => {
    await workspace();
    command('New part');
    command('New sketch');
    press('XY', 'Sketch');
    command('Circle');
    addPoint(0, 0);
    addPoint(2.5, 0);
    command('Finish sketch');
    command('Extrude');
    fill('Extrusion depth (mm)', '40');
    press('Create extrusion', 'Feature');
    command('Coupling end');
    await screen.findByLabelText('Coupling size');
    const bore = () => screen.getByLabelText('Bore for this shaft');
    fill('Coupling size', '41.3');
    expect(bore()).toHaveDisplayValue('Pick a shaft');
    const shaft = await screen.findByRole('option', { name: 'Shaft ⌀ 5 mm' }) as HTMLOptionElement;
    fill('Coupling size', '19.1');
    fill('Shaft', shaft.value);
    expect(bore()).toHaveValue('5');
    fill('Bore for this shaft', '4');
    fill('Coupling size', '15');
    expect(bore()).toHaveValue('4');

    // Ruland's MJC41 starts at a 10 mm bore.
    fill('Coupling size', '41.3');
    expect(bore()).toHaveDisplayValue('None fits');
    expect(screen.getByText('This shaft is thinner than every bore of this coupling.')).toBeVisible();
    expect(screen.queryByText(/place a coupling with this bore on it/)).not.toBeInTheDocument();

    fill('Coupling size', '19.1');
    expect(bore()).toHaveValue('5');
    expect(screen.queryByText('This shaft is thinner than every bore of this coupling.')).not.toBeInTheDocument();
    expect(screen.getByText(/MJC19: the last 9.8 mm of the shaft is already 5 mm/)).toBeVisible();
  });

  it('clears a stated load when the hole type gives it another meaning, and takes a rivet right through', async () => {
    const { documents } = await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    fill('Hole type', 'insert');
    fireEvent.change(screen.getByLabelText(/^Load pulling it out/), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText(/^Part yield strength/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('radio', { name: 'To a depth' }));
    fill('Hole type', 'rivet');
    expect(screen.getByLabelText(/^Load across the rivet/)).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Through all' })).toBeChecked();
    fireEvent.change(screen.getByLabelText(/^Load across the rivet/), { target: { value: '300' } });
    // Across a pin is the load across the rivet; the pin's steel is not the plate's.
    fill('Hole type', 'pin');
    expect(screen.getByLabelText(/^Load across the pin/)).toHaveValue('300');
    fireEvent.change(screen.getByLabelText(/^Shear strength/), { target: { value: '400' } });
    fill('Hole type', 'insert');
    expect(screen.getByLabelText(/^Load pulling it out/)).toHaveValue('');
    expect(screen.getByLabelText(/^Part yield strength/)).toHaveValue('');
    fill('Hole type', 'rivet');
    fireEvent.change(screen.getByLabelText(/^Load across the rivet/), { target: { value: '300' } });
    press('Create hole', 'Hole');
    await waitFor(() => expect(tree().getByRole('button', { name: /^Hole 1/ })).toBeVisible());
    command('Save');
    await waitFor(() => expect(status()).toHaveTextContent('Saved'));
    const saved = (await documents.open())!.file.document as PartDocument;
    const hole = saved.features.find(feature => feature.kind === 'hole');
    expect(hole).toMatchObject({ depthMm: null, standard: { component: 'rivet', check: { shearN: 300 } } });
  });

  it('undoes and redoes features as document edits, closing any open editor', async () => {
    await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    fill('Diameter (mm)', '10');
    press('Create hole', 'Hole');
    const drilled = 24000 - Math.PI * 250;
    await waitFor(() => expect(volume()).toBeCloseTo(drilled, 5));

    command('Undo');
    expect(status()).toHaveTextContent('Undid Hole.');
    expect(tree().queryByRole('button', { name: /Hole 1/ })).not.toBeInTheDocument();
    // A plain extrusion is drawn again without the kernel.
    expect(shownSolid().feature.kind).toBe('profile-extrusion');
    command('Redo');
    expect(status()).toHaveTextContent('Redid Hole.');
    await waitFor(() => expect(volume()).toBeCloseTo(drilled, 5));

    // An open editor would still show the value from before, so undo closes it.
    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    fill('Diameter (mm)', '6');
    press('Apply', 'Edit Hole 1');
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 90, 5));
    fireEvent.doubleClick(tree().getByRole('button', { name: /Hole 1/ }));
    command('Undo');
    expect(status()).toHaveTextContent('Undid Edit Hole 1.');
    expect(screen.queryByRole('region', { name: 'Edit Hole 1' })).not.toBeInTheDocument();
    await waitFor(() => expect(volume()).toBeCloseTo(drilled, 5));

    // Delete removes the selected feature, and undo brings it back.
    fireEvent.click(tree().getByRole('button', { name: /Hole 1/ }));
    fireEvent.keyDown(window, { key: 'Delete' });
    expect(status()).toHaveTextContent('Hole 1 removed.');
    expect(tree().queryByRole('button', { name: /Hole 1/ })).not.toBeInTheDocument();
    command('Undo');
    expect(status()).toHaveTextContent('Undid Remove Hole 1.');
    expect(tree().getByRole('button', { name: /Hole 1/ })).toBeVisible();
  });

  it('selects faces and edges of an exact solid through the selection filter', async () => {
    await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    // The filter would fight the panel for the same clicks.
    expect(screen.getByRole('button', { name: 'Faces' })).toHaveAttribute('aria-disabled', 'true');
    fill('Diameter (mm)', '10');
    press('Create hole', 'Hole');
    await waitFor(() => expect(status()).toHaveTextContent('Hole made'));
    await waitFor(() => expect(volume()).toBeCloseTo(24000 - Math.PI * 250, 5));

    const solid = shownSolid() as unknown as { id: string; feature: Parameters<typeof solidTopology>[0] };
    const { faces, edges, faceAt } = solidTopology(solid.feature);
    expect(faces.map(face => face.label)).toContain('Hole 1 wall');
    const top = faces.find(face => face.label === 'Top face')!;
    expect(top.areaMm2).toBeCloseTo(2400 - Math.PI * 25, 5);
    expect(edges.map(edge => edge.label)).toContain('Top / Hole 1 wall');
    // Every mesh triangle belongs to exactly one named face.
    const triangles = (solid.feature as { solid: { indices: Uint32Array } }).solid.indices.length / 3;
    const owners = new Set(Array.from({ length: triangles }, (_, triangle) => faceAt([0, 0, 0], [0, 0, 1], triangle)));
    expect([...owners].sort()).toEqual(faces.map(face => face.key).sort());

    fireEvent.click(screen.getByRole('button', { name: 'Faces' }));
    act(() => events().onSelect(solid.id, top.key));
    expect(region('Selected face').getByRole('heading', { name: 'Top face' })).toBeVisible();
  });

  it('refuses what the kernel cannot build and changes nothing', async () => {
    await workspace();
    plate();
    command('Hole');
    await startFace('Top face');
    fill('Center X (mm)', '500');
    // The preview says so beside the hole, before anything is confirmed.
    expect(await screen.findByText(/misses the solid/)).toBeInTheDocument();
    press('Create hole', 'Hole');
    expect(await region('Hole').findByRole('alert')).toHaveTextContent('misses the solid');
    expect(tree().queryByRole('button', { name: /Hole 1/ })).not.toBeInTheDocument();
    fill('Diameter (mm)', '0');
    press('Create hole', 'Hole');
    expect(region('Hole').getByRole('alert')).toHaveTextContent('diameter greater than zero');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Hole' })).not.toBeInTheDocument();

    command('Fillet');
    await tick(/Top \/ Front, 80 mm/);
    fill('Radius (mm)', '50');
    expect(await screen.findByText(/does not fit/)).toBeInTheDocument();
    press('Create fillet', 'Fillet');
    expect(await region('Fillet').findByRole('alert')).toHaveTextContent('does not fit');
    expect(tree().queryByRole('button', { name: /Fillet 1/ })).not.toBeInTheDocument();
  });

  it('fillets and chamfers chosen edges, follows a depth edit, and removes a feature', async () => {
    await workspace();
    plate();
    command('Fillet');
    // The keyboard lands on the first edge, without marking it as chosen.
    await waitFor(() => expect(region('Fillet').getAllByRole('checkbox')[0]).toHaveFocus());
    await tick(/Top \/ Front, 80 mm/);
    expect(picking()[0]).toBe('edge');
    expect(picking()[1].edges).toHaveLength(1);
    fill('Radius (mm)', '3');
    press('Create fillet', 'Fillet');
    const rounded = (depth: number) => 80 * 30 * depth - (1 - Math.PI / 4) * 9 * 80;
    await waitFor(() => expect(volume()).toBeCloseTo(rounded(10), 5));
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();

    command('Chamfer');
    await tick(/Bottom \/ Back, 80 mm/);
    press('Create chamfer', 'Chamfer');
    await waitFor(() => expect(volume()).toBeCloseTo(rounded(10) - 2 * 80, 5));

    // The same edges are blended after the plate gets thicker.
    command('Edit depth');
    fill('Extrusion depth (mm)', '18');
    press('Apply depth', 'Feature');
    await waitFor(() => expect(volume()).toBeCloseTo(rounded(18) - 2 * 80, 5));

    fireEvent.click(tree().getByRole('button', { name: /Chamfer 1/ }));
    press('Remove', 'Selected feature');
    await waitFor(() => expect(volume()).toBeCloseTo(rounded(18), 5));
    expect(tree().queryByRole('button', { name: /Chamfer 1/ })).not.toBeInTheDocument();
  });

  it('marks a feature that an edit broke, and says why', async () => {
    await workspace();
    plate();
    command('Fillet');
    await tick(/Top \/ Front, 80 mm/);
    fill('Radius (mm)', '8');
    press('Create fillet', 'Fillet');
    await waitFor(() => expect(status()).toHaveTextContent('Edges filleted'));
    fireEvent.click(tree().getByRole('button', { name: /Extrude/ }));
    command('Edit depth');
    fill('Extrusion depth (mm)', '2');
    press('Apply depth', 'Feature');
    await waitFor(() => expect(tree().getByRole('button', { name: /Fillet 1, ?Failed/ })).toBeVisible());
    fireEvent.click(tree().getByRole('button', { name: /Fillet 1/ }));
    expect(region('Selected feature').getByRole('alert')).toHaveTextContent('does not fit');
    // The plate up to the failed feature is still what is shown.
    await waitFor(() => expect(volume()).toBeCloseTo(80 * 30 * 2, 5));
  });

  it('says so when the kernel cannot start, and keeps the document', async () => {
    let fail = true;
    const flaky = (): GeometryKernel => {
      const real = inProcessKernel();
      return { ...real, evaluate: part => fail ? Promise.reject(Error('Download failed.')) : real.evaluate(part) };
    };
    await workspace(flaky);
    plate();
    command('Fillet');
    expect(await region('Fillet').findByRole('alert')).toHaveTextContent('Download failed.');
    expect(region('Fillet').getByRole('button', { name: 'Create fillet' })).toBeDisabled();
    fail = false;
    press('Retry', 'Fillet');
    await tick(/Top \/ Front, 80 mm/);
    expect(region('Fillet').queryByRole('alert')).not.toBeInTheDocument();
  });
});
