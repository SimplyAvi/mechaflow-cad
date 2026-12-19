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
import { DOCUMENT_SCHEMA_VERSION } from './documents';

const spies = vi.hoisted(() => ({ events: null as unknown, setParts: vi.fn(), setPicking: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setGhosts() {}
  setWiring() {}
  setParts = spies.setParts;
  setPicking = spies.setPicking;
  setPoses() {}
  setJoint() {}
  setMatePicking() {} setPlacing() {} setLayout() {} aimClient() { return null; }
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
    // Faces read in the same order as the edge list, whatever order the kernel holds them in.
    expect([...screen.getByLabelText<HTMLSelectElement>('Start face').options].slice(1).map(option => option.textContent))
      .toEqual(['Top face', 'Bottom face', 'Front face', 'Back face', 'Right face', 'Left face']);
    expect(screen.getByLabelText('Center X (mm)')).toHaveValue('40');
    expect(screen.getByLabelText('Center Y (mm)')).toHaveValue('15');
    expect(picking()[0]).toBe('face');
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

  it('groups the modeling tools under tabs, as established CAD tools do', async () => {
    await workspace();
    plate();
    const tabs = () => commands().getAllByRole('tab').map(tab => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? '*' : ''}`);
    const groups = () => Object.fromEntries(within(commands().getByRole('tabpanel')).getAllByRole('group')
      .map(group => [group.getAttribute('aria-label'), within(group).getAllByRole('button').map(button => button.textContent)]));
    expect(tabs()).toEqual(['Features*', 'Sketch', 'Analyze']);
    expect(groups()).toEqual({
      'Add material': ['Extrude', 'Revolve', 'Edit depth'], 'Remove material': ['Cut', 'Hole', 'Thread', 'Standard holes'],
      Pattern: ['Linear pattern', 'Circular pattern', 'Mirror'], Edges: ['Fillet', 'Chamfer'], Reference: ['Datum plane', 'Connector'],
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
    expect(groups()).toEqual({ Sketch: ['New sketch', 'Edit sketch'], Draw: ['Line', 'Rectangle', 'Circle', 'Arc', 'Polygon'] });
    fireEvent.click(commands().getByRole('tab', { name: 'Analyze' }));
    expect(groups()).toEqual({ Studies: ['Study', 'Analyses'], Check: ['Checks'], Rationale: ['Decisions', 'Report'] });

    command('New assembly');
    expect(tabs()).toEqual(['Assembly*', 'Analyze']);
    expect(groups()).toEqual({
      Layout: ['Layout', 'Link', 'Envelope', 'Cable'], Components: ['Insert component', 'Standard parts', 'Open part', 'Remove'], Position: ['Mate', 'Anchor'],
      Fasteners: ['Add fasteners'], 'Explode & motion': ['Explode', 'Preview motion'], Electrical: ['Wiring'],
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
