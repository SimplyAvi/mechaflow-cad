/* The 2D drawing in the workspace, over the real kernel and a stand-in scene. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import { loadSketchSolver } from './sketchSolver';

vi.mock('./SceneController', () => ({ SceneController: class {
  setGhosts() {}
  setWiring() {}
  setParts() {}
  setPicking() {}
  setPoses() {}
  setJoint() {}
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; }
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
  pin() { return () => {}; }
  dispose() {}
} }));

const toolbar = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(toolbar().getByRole('button', { name }));
const press = (name: string, inside: string) => fireEvent.click(within(screen.getByRole('region', { name: inside })).getByRole('button', { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const view = () => within(screen.getByRole('region', { name: /^2D drawing/ }));
const sheet = () => screen.getByRole('img', { name: /^2D drawing of/ });
/** Type into a drawing field and leave it, which is when it is written. */
const write = (label: string, value: string) => {
  const field = view().getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};

async function workspace(createKernel: () => GeometryKernel = inProcessKernel) {
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={createKernel} />);
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
}

/** An 80 x 30 x 10 plate on XY. */
function plate() {
  command('New part');
  command('New sketch');
  press('XY', 'Sketch');
  for (const [u, v] of [[0, 0], [80, 0], [80, 30], [0, 30]]) {
    if (!screen.queryByLabelText('Point U (mm)')) fireEvent.click(screen.getByRole('button', { name: 'Enter coordinates' }));
    fill('Point U (mm)', String(u));
    fill('Point V (mm)', String(v));
    press('Add point', 'Sketch');
  }
  press('Close profile', 'Sketch');
  command('Finish sketch');
  command('Extrude');
  fill('Extrusion depth (mm)', '10');
  press('Create extrusion', 'Feature');
}

describe('2D drawing', () => {
  beforeAll(async () => { await loadSketchSolver(); });
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('says why there is nothing to draw yet', async () => {
    await workspace();
    expect(toolbar().queryByRole('button', { name: '2D drawing' })).not.toBeInTheDocument();
    command('New part');
    const button = toolbar().getByRole('button', { name: '2D drawing' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('Extrude a sketch first.');
    fireEvent.click(button);
    expect(screen.queryByRole('img', { name: /2D drawing/ })).not.toBeInTheDocument();
  });

  it('draws the part, keeps the user’s settings with it as undoable steps, and returns focus', async () => {
    await workspace();
    plate();
    const button = toolbar().getByRole('button', { name: '2D drawing' });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(sheet()).toBeVisible());
    expect(sheet().querySelector('svg')).toHaveTextContent('80');
    expect(view().getByText('Every position and size is given once.', { exact: false })).toBeVisible();

    write('Finish', 'Clear anodize');
    expect(sheet()).toHaveTextContent('Clear anodize');
    fireEvent.click(view().getByRole('checkbox', { name: /X 80/ }));
    expect(view().getByText('Under-dimensioned')).toBeVisible();
    expect(view().getByText('Along X, the face at 80 mm has no dimension.')).toBeVisible();
    write('Tolerance for Z 10', '±0.1');
    expect(sheet()).toHaveTextContent('10 ±0.1');

    // Undo reaches the drawing from its own bar and from the keyboard.
    fireEvent.click(view().getByRole('button', { name: 'Undo' }));
    expect(sheet()).not.toHaveTextContent('10 ±0.1');
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(view().getByRole('checkbox', { name: /X 80/ })).toBeChecked();
    expect(view().getByLabelText('Finish')).toHaveValue('Clear anodize');

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(button).toHaveFocus());
    expect(screen.queryByRole('img', { name: /2D drawing/ })).not.toBeInTheDocument();
  });

  it('downloads the sheet as PDF, DXF and SVG named after the part', async () => {
    const saved: { name: string; blob: Blob }[] = [];
    let blob: Blob;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (value: Blob) => { blob = value; return 'blob:drawing'; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob }); });
    await workspace();
    plate();
    command('2D drawing');
    await waitFor(() => expect(sheet()).toBeVisible());
    for (const name of ['Download PDF', 'Download DXF', 'Download SVG']) fireEvent.click(view().getByRole('button', { name }));
    expect(saved.map(item => item.name)).toEqual(['part-1-drawing.pdf', 'part-1-drawing.dxf', 'part-1-drawing.svg']);
    const [pdf, dxf, svg] = await Promise.all(saved.map(item => item.blob.text()));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(dxf).toContain('ENTITIES');
    expect(svg).toContain('<title>Part 1</title>');
  });

  it('says when the kernel cannot project the views, and tries again', async () => {
    let failing = false;
    await workspace(() => {
      const real = inProcessKernel();
      return { ...real, evaluate: async (part, options) => {
        if (failing && options?.drawing) throw new Error('out of memory');
        return real.evaluate(part, options);
      } };
    });
    plate();
    failing = true;
    command('2D drawing');
    expect(await view().findByRole('alert')).toHaveTextContent('The geometry kernel is not running: out of memory');
    expect(view().getByRole('button', { name: 'Download PDF' })).toBeDisabled();
    failing = false;
    fireEvent.click(view().getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(sheet()).toBeVisible());
  });
});
