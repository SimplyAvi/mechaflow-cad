import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import { loadSketchSolver } from '../precision/sketchSolver';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { createSlicerApi, SlicerUnreachable, type SliceResult, type SlicerApi, type SlicerStatus } from './slicerApi';

vi.mock('../precision/SceneController', () => ({ SceneController: class {
  setGhosts() {}
  setWiring() {} setParts() {} setPicking() {} setPoses() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {}
  reveal() {} setView() {} setSelected() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {}
  setFilter() {} fit() {} setExploded() {} dispose() {}
  pin() { return () => {}; }
} }));

const command = (name: string) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name }));
const region = (name: string | RegExp) => within(screen.getByRole('region', { name }));
const press = (name: string, inside: string | RegExp) => fireEvent.click(region(inside).getByRole('button', { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const panel = () => region('Print file of Part 1');

const installed: SlicerStatus = { name: 'PrusaSlicer', available: true, version: '2.9.8', path: '/usr/bin/prusa-slicer', install: '', config: null, config_problem: null };
const sliced: SliceResult = {
  slicer: 'PrusaSlicer', version: '2.9.8', print_time: '22m 0s', filament_mm: 1717.16, filament_cm3: 4.13, filament_g: 5.25, layers: 40,
  settings: [{ label: 'Layer height', value: '0.2 mm' }], config: null, gcode_url: null, gcode_name: null,
};

function slicer(over: Partial<SlicerApi> = {}) {
  return {
    status: vi.fn(async () => installed),
    slice: vi.fn(async () => sliced),
    open: vi.fn(async () => {}),
    file: vi.fn(async () => new Uint8Array()),
    ...over,
  } satisfies SlicerApi;
}

/** An L standing on the foot of its upright: the arm needs support until it is laid down. */
async function bracket(api: SlicerApi = slicer(), createKernel = inProcessKernel) {
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={createKernel} createSlicer={() => api} />);
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  command('New part');
  command('New sketch');
  press('XZ', 'Sketch');
  for (const [u, v] of [[0, 0], [10, 0], [10, 30], [30, 30], [30, 40], [0, 40]]) {
    if (!screen.queryByLabelText('Point U (mm)')) fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
    fill('Point U (mm)', String(u));
    fill('Point V (mm)', String(v));
    press('Add point', 'Sketch');
  }
  press('Close profile', 'Sketch');
  command('Finish sketch');
  command('Extrude');
  fill('Extrusion depth (mm)', '8');
  press('Create extrusion', 'Feature');
}

const openPanel = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Export STL or 3MF' }));
  await panel().findByText('Watertight and manifold');
};
const process = (value: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Manufacturing process' }), { target: { value } });

describe('the print file of a part in the workspace', () => {
  let downloads: { name: string; blob: Blob }[];
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    downloads = [];
    let blob: Blob;
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (value: Blob) => { blob = value; return 'blob:mesh'; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push({ name: this.download, blob }); });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('says what has not been checked about the part before it is saved, and saves it anyway', async () => {
    await bracket();
    await openPanel();
    const notes = panel().getByRole('status', { name: 'Before you print' });
    expect(notes).toHaveTextContent(/Nothing has been checked about this design yet|have not been made/);
    expect(notes).toHaveTextContent('The file is still made.');
    fireEvent.click(panel().getByRole('button', { name: 'Download 3MF' }));
    await waitFor(() => expect(downloads.map(item => item.name)).toEqual(['Part 1.3mf']));
  });

  it('checks the mesh, saves both formats and hands the STL to PrusaSlicer', async () => {
    const api = slicer();
    await bracket(api);
    await openPanel();
    expect(panel().getByText(/Stands as modeled, Z up:/)).toHaveTextContent('30 × 8 × 40 mm');
    fireEvent.click(panel().getByRole('button', { name: 'Download 3MF' }));
    fireEvent.click(panel().getByRole('button', { name: 'Download STL' }));
    await waitFor(() => expect(downloads.map(item => item.name)).toEqual(['Part 1.3mf', 'Part 1.stl']));
    expect(downloads[1].blob.size).toBe(84 + 50 * 20);

    fireEvent.click(await panel().findByRole('button', { name: 'Open in PrusaSlicer' }));
    await panel().findByText(/Sent to PrusaSlicer/);
    expect(api.open).toHaveBeenCalledWith('Part 1', expect.objectContaining({ length: 1084 }));
    // Without a process there is nothing to slice it with, and the button says so.
    expect(panel().getByRole('button', { name: 'Slice' })).toBeDisabled();
    expect(panel().getByRole('button', { name: 'Slice' })).toHaveAccessibleDescription(/Choose FDM 3D printing/);
  });

  it('keeps the mesh when the part is renamed, and names the file after it', async () => {
    const meshes = vi.fn();
    await bracket(slicer(), () => {
      const kernel = inProcessKernel();
      return { ...kernel, evaluate: (part, options) => { if (options?.tolerance) meshes(); return kernel.evaluate(part, options); } };
    });
    await openPanel();
    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'Elbow' } });
    fireEvent.blur(screen.getByLabelText('Document name'));
    const renamed = region('Print file of Elbow');
    expect(renamed.getByText('Watertight and manifold')).toBeInTheDocument();
    fireEvent.click(renamed.getByRole('button', { name: 'Download 3MF' }));
    await waitFor(() => expect(downloads.map(item => item.name)).toEqual(['Elbow.3mf']));
    expect(meshes).toHaveBeenCalledTimes(1);
  });

  it('slices with the print setup, and drops the result once the part is turned', async () => {
    const api = slicer();
    await bracket(api);
    process('fdm');
    await openPanel();
    fireEvent.click(await panel().findByRole('button', { name: 'Slice' }));
    const result = within(await panel().findByRole('region', { name: 'Slicing result' }));
    expect(result.getByText('MechaFlow estimate')).toBeInTheDocument();
    expect(result.getByText('22m 0s')).toBeInTheDocument();
    expect(result.getByText('1.72 m, 5.25 g')).toBeInTheDocument();
    expect(result.getByText(/No G-code is offered/)).toBeInTheDocument();
    expect(result.queryByRole('button', { name: 'Download G-code' })).not.toBeInTheDocument();
    expect(api.slice).toHaveBeenCalledWith('Part 1', expect.anything(), expect.objectContaining({ bed_mm: [220, 220, 250], layer_height_mm: 0.2, supports: true }), expect.anything());

    fireEvent.click(panel().getByRole('button', { name: 'Change which way up' }));
    const setup = region('3D print of Part 1');
    expect(await setup.findByText(/This way up needs support\. Try/)).toBeInTheDocument();
    fireEvent.click(setup.getByRole('button', { name: 'Print +Y up' }));
    fireEvent.click(await setup.findByRole('button', { name: 'Export and slice' }));
    await panel().findByText('Watertight and manifold');
    expect(panel().getByText(/Stands as set for printing, \+Y up:/)).toHaveTextContent('30 × 40 × 8 mm');
    expect(panel().queryByRole('region', { name: 'Slicing result' })).not.toBeInTheDocument();
  });

  it('says PrusaSlicer is not installed, and looks again when asked', async () => {
    let here = false;
    const api = slicer({ status: vi.fn(async () => ({ ...installed, available: here, install: 'Install PrusaSlicer from prusa3d.com.' })) });
    await bracket(api);
    await openPanel();
    expect(await panel().findByText('PrusaSlicer is not installed.')).toBeInTheDocument();
    expect(panel().getByText('Install PrusaSlicer from prusa3d.com.')).toBeInTheDocument();
    expect(panel().queryByRole('button', { name: 'Slice' })).not.toBeInTheDocument();
    expect(panel().getByRole('button', { name: 'Download 3MF' })).toBeEnabled();
    here = true;
    fireEvent.click(panel().getByRole('button', { name: 'Check again' }));
    expect(await panel().findByRole('button', { name: 'Open in PrusaSlicer' })).toBeEnabled();
  });

  it('says when the local service cannot be used, and why a slice failed', async () => {
    const status = vi.fn<SlicerApi['status']>()
      .mockRejectedValueOnce(new SlicerUnreachable('It did not answer.'))
      .mockResolvedValue(installed);
    await bracket(slicer({ status, slice: vi.fn(async () => { throw Error('PrusaSlicer did not slice it: too small.'); }) }));
    process('fdm');
    await openPanel();
    expect(await panel().findByText('The local slicing service is not available.')).toBeInTheDocument();
    fireEvent.click(panel().getByRole('button', { name: 'Check again' }));
    fireEvent.click(await panel().findByRole('button', { name: 'Slice' }));
    expect(await panel().findByRole('alert')).toHaveTextContent('PrusaSlicer did not slice it: too small.');
    fireEvent.click(panel().getByRole('button', { name: 'Close print file' }));
    expect(screen.queryByRole('region', { name: 'Print file of Part 1' })).not.toBeInTheDocument();
  });
});

describe('talking to the slicing service', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const api = createSlicerApi(() => 'http://127.0.0.1:8000');
  const answer = (status: number, body: unknown) => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('posts the STL as JSON and passes on why it was refused', async () => {
    const fetch = answer(422, { detail: 'PrusaSlicer did not slice it: too small.' });
    await expect(api.open('Arm', new Uint8Array([1, 2, 3]))).rejects.toThrow('PrusaSlicer did not slice it: too small.');
    expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:8000/api/slicer/open');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"Arm","stl_base64":"AQID"}' });
  });

  it('counts a service without these routes, or none at all, as unreachable', async () => {
    answer(404, { detail: 'Not Found' });
    await expect(api.status()).rejects.toThrow(SlicerUnreachable);
    vi.stubGlobal('fetch', vi.fn(async () => { throw TypeError('Failed to fetch'); }));
    await expect(api.status()).rejects.toThrow('Nothing answered at http://127.0.0.1:8000.');
    await expect(createSlicerApi(() => undefined).status()).rejects.toThrow(SlicerUnreachable);
  });
});
