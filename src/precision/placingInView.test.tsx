import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import { placementBar } from '../test/placing';
import { saveDocument } from './documentFile';
import { newPart } from './documents';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';

// Only the GPU is unavailable in jsdom: the real view aims the part the workspace holds.
vi.mock('three', async importOriginal => {
  const three = await importOriginal<typeof import('three')>();
  return { ...three, WebGLRenderer: class {
    shadowMap = {};
    setPixelRatio() {}
    setSize() {}
    render(scene: InstanceType<typeof three.Scene>, camera: InstanceType<typeof three.Camera>) { scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); }
    dispose() {}
  } };
});

const canvas = () => screen.getByLabelText('3D viewport');
const position = () => ['X', 'Y', 'Z'].map(axis => Number((placementBar().getByRole('textbox', { name: axis }) as HTMLInputElement).value));
const point = (clientX: number, clientY: number) => fireEvent(canvas(), new MouseEvent('pointermove', { clientX, clientY, bubbles: true }));

async function holdBar() {
  const memory = memoryProject(), part = newPart('Bar');
  part.features = [{ id: 'bar-box', kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: 'bar-body', featureId: 'bar-box', color: '#356caa' };
  await new SavedDocuments(memory.directory).save(saveDocument(part), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  const commands = within(screen.getByRole('toolbar', { name: 'CAD commands' }));
  fireEvent.click(commands.getByRole('button', { name: 'New assembly' }));
  fireEvent.click(commands.getByRole('button', { name: 'Insert component' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Insert a component' })).getByRole('button', { name: /^Bar/ }));
}

describe('turning a part in hand under a resting pointer', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1200, 800));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each([
    ['nudged', () => { for (let i = 0; i < 3; i++) fireEvent.keyDown(canvas(), { key: 'ArrowRight' }); }, 30],
    ['typed', () => {
      const x = placementBar().getByRole('textbox', { name: 'X' });
      fireEvent.change(x, { target: { value: '500' } });
      fireEvent.blur(x);
    }, null],
  ] as const)('keeps a %s position until the pointer moves again', async (_, move, by) => {
    await holdBar();
    point(700, 450);
    const [x, y, z] = position();
    move();
    const moved = [by === null ? 500 : x + by, y, z];
    expect(position()).toEqual(moved);
    fireEvent.click(placementBar().getByRole('button', { name: 'Turn about Z' }));
    expect(position()).toEqual(moved);
    point(700, 450);
    expect(position()).toEqual([x, y, z]);
  });
});
