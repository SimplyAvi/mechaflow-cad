import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayoutView } from '../layout/LayoutScene';
import { memoryProject } from '../test/memoryDirectory';
import { insertFromDialog, placementBar } from '../test/placing';
import { saveDocument } from './documentFile';
import { newPart, type PartDocument } from './documents';
import type { SolidPart } from './model';
import { PART_DRAG } from './placeSources';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { LayoutMode, SceneEvents } from './SceneController';
import { fitTargets, type Target } from './snap';

const spies = vi.hoisted(() => ({ events: null as unknown, fail: false, setParts: vi.fn(), setPoses: vi.fn(), setPlacing: vi.fn(), setLayout: vi.fn(), setFloorPlacing: vi.fn(), setMatePicking: vi.fn(), aimClient: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { if (spies.fail) throw Error('WebGL'); spies.events = events; }
  setParts = spies.setParts; setPoses = spies.setPoses; setPlacing = spies.setPlacing; setLayout = spies.setLayout; setFloorPlacing = spies.setFloorPlacing; setMeasure() {} setHand() {} setHips() {} aimClient = spies.aimClient;
  setSelected() {} setGhosts() {} setMatePicking = spies.setMatePicking; setPinning() {} setPin() {} setJoint() {} setCenterOfMass() {} setGraspPoint() {} setResult() {}
  setStudyMarks() {} setWiring() {} setPicking() {} setView() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {}
  setFilter() {} setExploded() {} fit() {} showArea() {} reveal() {} uncover() {} dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const inTree = (name: RegExp) => tree().queryByRole('button', { name });
const undo = () => fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
const announced = () => screen.getByRole('contentinfo');
const viewport = () => screen.getByLabelText('3D viewport').parentElement!;
const panel = () => within(screen.getByRole('complementary', { name: 'Standard parts' }));
const bearing = /608ZZ deep groove/;

/** The parts the view was last given, and where they are. */
const drawn = () => {
  const parts = spies.setParts.mock.lastCall![0] as SolidPart[], poses = spies.setPoses.mock.lastCall![0] as SolidPart[];
  return parts.map(part => ({ ...part, ...poses.find(pose => pose.id === part.id), carried: part.carried }));
};

const bar = (name: string): PartDocument => {
  const part = newPart(name), id = `${name}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${name}-body`, featureId: id, color: '#356caa' };
  part.material = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };
  return part;
};

async function workspace({ assembly = true, parts = [bar('Base'), bar('Link')] } = {}) {
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  for (const part of parts) await documents.save(saveDocument(part), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  if (assembly) command('New assembly');
}
/** Take a saved part in hand from the Insert dialog. */
function take(name: RegExp) {
  command('Insert component');
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Insert a component' })).getByRole('button', { name }));
}
function transfer() {
  const data = new Map<string, string>();
  return { setData: (type: string, value: string) => void data.set(type, value), get types() { return [...data.keys()]; }, effectAllowed: 'all', dropEffect: 'none' };
}
/** The option for the bearing in the Standard parts panel. */
const option = () => {
  command('Standard parts');
  fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: '608' } });
  return panel().getByRole('option', { name: bearing });
};

describe('placing an inserted part', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    spies.fail = false;
    spies.aimClient.mockReturnValue({ positionMm: [40, -30, 0], snap: null });
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('rides the cursor and is recorded only where it is put down, as one Undo step', async () => {
    await workspace();
    take(/^Base/);
    expect(screen.queryByRole('dialog', { name: 'Insert a component' })).not.toBeInTheDocument();
    // In hand: drawn, but not a component yet, and the keyboard is in the view.
    expect(drawn()).toMatchObject([{ name: 'Base', carried: true, position: [0, 0, 0] }]);
    expect(inTree(/^Base/)).not.toBeInTheDocument();
    expect(screen.getByText('No components in this assembly.')).toBeVisible();
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();
    expect(spies.setPlacing).toHaveBeenLastCalledWith(expect.objectContaining({ turn: [0, 0, 0, 1] }));

    act(() => events().onPlaceAim({ positionMm: [12, 34, 5], snap: null }));
    expect(drawn()).toMatchObject([{ position: [12, 34, 5] }]);
    expect(placementBar().getByRole('textbox', { name: 'Y' })).toHaveValue('34');

    act(() => events().onPlaceDrop({ positionMm: [12, 34, 5], snap: null }));
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
    expect(inTree(/^Base,\s*Anchored$/)).toBeVisible();
    expect(drawn()).toMatchObject([{ position: [12, 34, 5] }]);
    expect(announced()).toHaveTextContent('Inserted Base and anchored it.');
    expect(spies.setPlacing).toHaveBeenLastCalledWith(null);
    undo();
    expect(inTree(/^Base/)).not.toBeInTheDocument();
  });

  it('gives the pointer to one command at a time, so a starter in hand is put away by the next', async () => {
    await workspace();
    for (const name of [/^Base/, /^Link/]) {
      take(name);
      act(() => events().onPlaceDrop({ positionMm: [0, 0, 0], snap: null }));
    }
    command('Layout');
    const starterBar = () => screen.queryByRole('region', { name: 'Placing the Industrial arm starter' });
    const others: (() => void)[] = [
      () => command('Mate'),
      () => take(/^Base/),
      () => command('Explode'),
      () => {
        fireEvent.click(inTree(/^Link/)!);
        command('Anchor');
      },
    ];
    for (const start of others) {
      // Taking the starter ends the command before it and shows the drawing, even from the exploded view.
      fireEvent.click(screen.getByRole('button', { name: 'Add the Industrial arm starter' }));
      expect(starterBar()).toBeVisible();
      expect(spies.setFloorPlacing).toHaveBeenLastCalledWith(true);
      expect(spies.setMatePicking).toHaveBeenLastCalledWith(undefined);
      expect(spies.setPlacing).toHaveBeenLastCalledWith(null);
      expect((spies.setLayout.mock.lastCall![0] as LayoutView).points).toHaveLength(6);
      start();
      expect(starterBar()).not.toBeInTheDocument();
      expect(spies.setFloorPlacing).toHaveBeenLastCalledWith(false);
    }
    expect(commands().getByRole('button', { name: 'Explode' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('drops it at the origin on Escape', async () => {
    await workspace();
    take(/^Base/);
    act(() => events().onPlaceAim({ positionMm: [12, 34, 5], snap: null }));
    fireEvent.keyDown(screen.getByLabelText('3D viewport'), { key: 'Escape' });
    expect(inTree(/^Base,\s*Anchored$/)).toBeVisible();
    expect(drawn()).toMatchObject([{ position: [0, 0, 0] }]);
  });

  it.each([
    ['placed from the bar', () => {
      fireEvent.change(placementBar().getByRole('textbox', { name: 'X' }), { target: { value: '25' } });
      fireEvent.click(placementBar().getByRole('button', { name: 'Place' }));
    }],
    ['dropped at the origin with Escape', () => fireEvent.keyDown(screen.getByLabelText('3D viewport'), { key: 'Escape' })],
  ])('still takes an inserted part, %s, on a machine that cannot show the 3D view', async (_, put) => {
    spies.fail = true;
    await workspace();
    expect(screen.getByRole('heading', { name: '3D view unavailable' })).toBeVisible();
    fireEvent.click(option());
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    expect(inTree(bearing)).not.toBeInTheDocument();
    put();
    expect(inTree(bearing)).toBeVisible();
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
  });

  it('still takes a dragged part on a machine that cannot show the 3D view', async () => {
    spies.fail = true;
    await workspace();
    const source = option(), data = transfer();
    fireEvent.dragStart(source, { dataTransfer: data });
    fireEvent.dragEnter(viewport(), { dataTransfer: data });
    fireEvent.dragOver(viewport(), { dataTransfer: data });
    fireEvent.drop(viewport(), { dataTransfer: data });
    expect(inTree(bearing)).toBeVisible();
  });

  it('takes a part that starts with a revolve in hand, and turns it about its middle', async () => {
    const part = newPart('Wheel');
    // A profile from (0, 2) to (10, 6) turned fully about the X axis: 10 mm long, its middle 5 mm from the origin.
    part.features = [
      { id: 's', kind: 'sketch', name: 'Sketch', planeId: part.datumPlanes[0].id, dimensions: [], constraints: [], metadata: {},
        points: [{ id: 'a', uv: [0, 2] }, { id: 'b', uv: [10, 2] }, { id: 'c', uv: [10, 6] }, { id: 'd', uv: [0, 6] }, { id: 'e', uv: [-5, 0] }, { id: 'f', uv: [15, 0] }],
        entities: [
          { id: 'ab', kind: 'line', start: 'a', end: 'b' }, { id: 'bc', kind: 'line', start: 'b', end: 'c' },
          { id: 'cd', kind: 'line', start: 'c', end: 'd' }, { id: 'da', kind: 'line', start: 'd', end: 'a' },
          { id: 'axis', kind: 'line', start: 'e', end: 'f', construction: true },
        ] },
      { id: 'r', kind: 'revolve', name: 'Revolve', sketchId: 's', axisId: 'axis', angleDeg: 360, metadata: {} },
    ];
    part.body = { id: 'wheel-body', featureId: 'r', color: '#356caa' };
    await workspace({ parts: [part] });
    take(/^Wheel/);
    fireEvent.click(placementBar().getByRole('button', { name: 'Turn about Z' }));
    expect(placementBar().getByRole('textbox', { name: 'X' })).toHaveValue('5');
    expect(placementBar().getByRole('textbox', { name: 'Y' })).toHaveValue('-5');
    fireEvent.click(placementBar().getByRole('button', { name: 'Place' }));
    expect(inTree(/^Wheel,\s*Anchored/)).toBeVisible();
  });

  it('turns by quarters, moves by arrows and typed figures, and is put away with Delete', async () => {
    await workspace();
    take(/^Base/);
    const canvas = screen.getByLabelText('3D viewport');
    fireEvent.click(placementBar().getByRole('button', { name: 'Turn about Z' }));
    expect(drawn()[0].rotation![2]).toBeCloseTo(Math.PI / 2, 2);
    fireEvent.keyDown(canvas, { key: 'Z', shiftKey: true });
    expect(drawn()[0].rotation![2]).toBeCloseTo(0, 2);
    fireEvent.keyDown(canvas, { key: 'ArrowRight' });
    fireEvent.keyDown(canvas, { key: 'ArrowUp', shiftKey: true });
    fireEvent.keyDown(canvas, { key: 'PageUp' });
    expect(drawn()).toMatchObject([{ position: [10, 1, 10] }]);
    fireEvent.change(placementBar().getByRole('textbox', { name: 'X' }), { target: { value: '2 in' } });
    expect(drawn()).toMatchObject([{ position: [50.8, 1, 10] }]);
    fireEvent.change(placementBar().getByRole('textbox', { name: 'X' }), { target: { value: 'far' } });
    expect(placementBar().getByRole('button', { name: 'Place' })).toBeDisabled();
    fireEvent.keyDown(canvas, { key: 'Delete' });
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
    expect(drawn()).toEqual([]);
    expect(inTree(/^Base/)).not.toBeInTheDocument();
  });

  it('goes back to the part on screen when a part that started an assembly is not inserted', async () => {
    await workspace({ assembly: false });
    command('New part');
    const open = () => within(screen.getByRole('navigation', { name: 'Open documents' }));
    expect(open().getByRole('button', { name: /^Part 1,/ })).toHaveAttribute('aria-current', 'page');
    const before = open().getAllByRole('button', { name: /^Close / }).length;
    const undoing = () => commands().getByRole('button', { name: /^Undo/ });
    const undoBefore = [undoing().getAttribute('aria-label') ?? undoing().textContent, (undoing() as HTMLButtonElement).disabled];
    fireEvent.click(option());
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    expect(open().getByRole('button', { name: /^Assembly 1,/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: /^Placing/ })).toBeInTheDocument();

    fireEvent.click(placementBar().getByRole('button', { name: 'Don’t insert' }));
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
    expect(open().queryByRole('button', { name: /^Assembly 1,/ })).not.toBeInTheDocument();
    expect(open().getByRole('button', { name: /^Part 1,/ })).toHaveAttribute('aria-current', 'page');
    expect(open().getAllByRole('button', { name: /^Close / })).toHaveLength(before);
    expect([undoing().getAttribute('aria-label') ?? undoing().textContent, (undoing() as HTMLButtonElement).disabled]).toEqual(undoBefore);
  });

  it('still goes back when the part in hand was swapped for another, inserted or dragged', async () => {
    await workspace({ assembly: false });
    command('New part');
    const open = () => within(screen.getByRole('navigation', { name: 'Open documents' }));
    const isBack = () => {
      expect(open().queryByRole('button', { name: /^Assembly/ })).not.toBeInTheDocument();
      expect(open().getByRole('button', { name: /^Part 1,/ })).toHaveAttribute('aria-current', 'page');
    };
    const insert = () => fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    const other = () => {
      fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: '625' } });
      return panel().getByRole('option', { name: /625/ });
    };
    fireEvent.click(option());
    insert();
    fireEvent.click(other());
    insert();
    expect(screen.getByRole('region', { name: /^Placing 625/ })).toBeInTheDocument();
    fireEvent.click(placementBar().getByRole('button', { name: 'Don’t insert' }));
    isBack();

    insert();
    const source = other(), data = transfer();
    fireEvent.dragStart(source, { dataTransfer: data });
    fireEvent.dragOver(viewport(), { dataTransfer: data });
    expect(open().getByRole('button', { name: /^Assembly/ })).toHaveAttribute('aria-current', 'page');
    fireEvent.dragLeave(viewport(), { dataTransfer: data });
    isBack();
  });

  it('keeps the assembly a part started once Escape has put the part in it', async () => {
    await workspace({ assembly: false });
    command('New part');
    fireEvent.click(option());
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    fireEvent.keyDown(screen.getByLabelText('3D viewport'), { key: 'Escape' });
    const open = within(screen.getByRole('navigation', { name: 'Open documents' }));
    expect(open.getByRole('button', { name: /^Assembly 1,/ })).toHaveAttribute('aria-current', 'page');
    expect(tree().getByRole('button', { name: bearing })).toBeVisible();
  });

  it('records the mate a snap previewed in the same step as the insert', async () => {
    await workspace();
    command('Insert component');
    insertFromDialog(/^Base/);
    take(/^Link/);
    const id = drawn().find(part => part.carried)!.id;
    const face = (instanceId: string, z: number, center: number): Target => ({
      kind: 'face', instanceId, triangles: [], center: [0, 0, center], normal: [0, 0, z], areaMm2: 2000, halfU: 50, halfV: 10, u: [1, 0, 0], v: [0, 1, 0],
    });
    const baseId = drawn().find(part => !part.carried)!.id;
    const moving = face(id, -1, 5), base = face(baseId, 1, 5);
    const snap = { moving, base, fit: fitTargets(moving, base)!, cost: 0 };
    act(() => events().onPlaceAim({ positionMm: [0, 0, 10], snap }));
    expect(screen.getByRole('status', { name: 'Mate preview' })).toHaveTextContent('Link rests on Base. Click to mate.');
    act(() => events().onPlaceDrop({ positionMm: [0, 0, 10], snap }));
    expect(inTree(/^Fastened|^Planar/)).toBeVisible();
    expect(announced()).toHaveTextContent('Inserted Link. Link rests on Base.');
    undo();
    expect(inTree(/^Link/)).not.toBeInTheDocument();
    expect(inTree(/^Planar/)).not.toBeInTheDocument();
    expect(inTree(/^Base/)).toBeVisible();
  });

  it('joins a part put over a hole as dropping it there would, so it turns about the hole', async () => {
    await workspace();
    command('Insert component');
    insertFromDialog(/^Base/);
    take(/^Link/);
    const id = drawn().find(part => part.carried)!.id, baseId = drawn().find(part => !part.carried)!.id;
    const moving: Target = { instanceId: id, kind: 'round', triangles: [], center: [0, 0, 8], axis: [0, 0, 1], radiusMm: 4, lengthMm: 16, hole: false };
    const base: Target = { instanceId: baseId, kind: 'round', triangles: [], center: [0, 0, 0], axis: [0, 0, 1], radiusMm: 4, lengthMm: 10, hole: true };
    const aim = { positionMm: [0, 0, 8] as [number, number, number], snap: { moving, base, fit: fitTargets(moving, base)!, cost: 0 } };
    act(() => events().onPlaceAim(aim));
    expect(screen.getByRole('status', { name: 'Mate preview' })).toHaveTextContent('Link turns about the hole in Base. Click to mate.');
    act(() => events().onPlaceDrop(aim));
    expect(inTree(/^Revolute 1/)).toBeVisible();
    expect(events().onDragStart(drawn().find(part => part.name === 'Link')!.id)).toMatchObject({ dofs: ['rz'] });
  });

  it('says when the hole a part is put over does not suit its own, as picking or dropping it there does', async () => {
    const collar = (name: string, boreMm: number): PartDocument => {
      const part = bar(name);
      part.features = [{ id: part.body!.featureId, kind: 'imported-primitive', name: 'Collar', primitive: { kind: 'stack', baseMm: 0, sections: [{ shape: 'hexagon', sizeMm: 30, boreMm, lengthMm: 10 }] }, metadata: {} }];
      return part;
    };
    await workspace({ parts: [collar('Base', 8), collar('Link', 6)] });
    command('Insert component');
    insertFromDialog(/^Base/);
    expect(announced()).not.toHaveTextContent('Note:');
    take(/^Link/);
    const id = drawn().find(part => part.carried)!.id, baseId = drawn().find(part => !part.carried)!.id;
    const hole = (instanceId: string, radiusMm: number, z: number): Target => ({ instanceId, kind: 'round', triangles: [], center: [0, 0, z], axis: [0, 0, 1], radiusMm, lengthMm: 10, hole: true });
    const moving = hole(id, 3, 15), base = hole(baseId, 4, 5);
    act(() => events().onPlaceDrop({ positionMm: [0, 0, 10], snap: { moving, base, fit: fitTargets(moving, base)!, cost: 0 } }));
    expect(announced()).toHaveTextContent(/Link turns about the hole in Base\..*Note: .*8 mm hole in Base and .*6 mm hole in Link: /);
  });

  it.each([
    ['nudged with an arrow', () => fireEvent.keyDown(screen.getByLabelText('3D viewport'), { key: 'ArrowRight' })],
    ['given a typed position', () => {
      const x = placementBar().getByRole('textbox', { name: 'X' });
      fireEvent.change(x, { target: { value: '25' } });
      fireEvent.blur(x);
    }],
    ['turned from the bar', () => fireEvent.click(placementBar().getByRole('button', { name: 'Turn about Z' }))],
  ])('stops marking the mate in the view once the part is %s', async (_, move) => {
    await workspace();
    take(/^Base/);
    act(() => events().onPlaceDrop({ positionMm: [0, 0, 0], snap: null }));
    take(/^Link/);
    const [baseId, linkId] = ['Base', 'Link'].map(name => drawn().find(part => part.name.startsWith(name))!.id);
    const face = (instanceId: string, z: number): Target => ({
      kind: 'face', instanceId, triangles: [0], center: [0, 0, 10], normal: [0, 0, z], areaMm2: 400, halfU: 10, halfV: 10, u: [1, 0, 0], v: [0, 1, 0],
    });
    const moving = face(linkId, -1), base = face(baseId, 1);
    const snap = { moving, base, fit: fitTargets(moving, base)!, cost: 0 };
    act(() => events().onPlaceAim({ positionMm: [0, 0, 10], snap }));
    expect(spies.setPlacing).toHaveBeenLastCalledWith(expect.objectContaining({ id: linkId, snap }));
    move();
    expect(spies.setPlacing).toHaveBeenLastCalledWith(expect.objectContaining({ id: linkId, snap: null }));
  });

  const motor = (name: RegExp, action = 'Choose a standard part') => {
    fireEvent.keyDown(within(screen.getByRole('tree', { name: 'System tree' })).getByRole('treeitem', { name: 'Shoulder motor' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: action }));
    fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: 'stepper' } });
    fireEvent.click(panel().getByRole('option', { name }));
    fireEvent.click(panel().getByRole('button', { name: 'Use this part' }));
  };
  it.each([
    ['as it was placed', () => {}],
    ['and its part then swapped', () => {
      if (!screen.queryByRole('tree', { name: 'System tree' })) fireEvent.click(screen.getByRole('tab', { name: 'System' }));
      motor(/NEMA 23 stepper/, 'Change standard part');
    }],
    ['and the snap mate then deleted', () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Tree' }));
      fireEvent.click(inTree(/^Planar/)!);
      fireEvent.keyDown(window, { key: 'Delete' });
      expect(inTree(/^Planar/)).not.toBeInTheDocument();
    }],
    ['and the part it was snapped to then removed', () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Tree' }));
      fireEvent.click(inTree(/^Base/)!);
      fireEvent.keyDown(window, { key: 'Delete' });
      expect(inTree(/^Base/)).not.toBeInTheDocument();
    }, false],
  ])('still undoes an accepted tree node whose part was snapped %s', async (_, after, keepsBase = true) => {
    await workspace({ assembly: false });
    fireEvent.click(within(screen.getByRole('group', { name: 'Document' })).getByRole('button', { name: 'New design…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'New design' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'A robot arm, 5 lb payload' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    fireEvent.click(dialog.getByRole('radio', { name: /industrial/i }));
    fireEvent.click(dialog.getByRole('button', { name: 'Create blank design' }));
    fireEvent.click(screen.getByRole('button', { name: /^Accept all \d+$/ }));
    take(/^Base/);
    act(() => events().onPlaceDrop({ positionMm: [200, 0, 0], snap: null }));
    motor(/NEMA 17/);
    const motorId = drawn().find(part => part.carried)!.id, baseId = drawn().find(part => part.name.startsWith('Base'))!.id;
    const face = (instanceId: string, z: number): Target => ({
      kind: 'face', instanceId, triangles: [], center: [200, 0, 10], normal: [0, 0, z], areaMm2: 400, halfU: 10, halfV: 10, u: [1, 0, 0], v: [0, 1, 0],
    });
    const moving = face(motorId, -1), base = face(baseId, 1);
    const snap = { moving, base, fit: fitTargets(moving, base)!, cost: 0 };
    act(() => events().onPlaceAim({ positionMm: [200, 0, 10], snap }));
    act(() => events().onPlaceDrop({ positionMm: [200, 0, 10], snap }));
    expect(announced()).toHaveTextContent('Shoulder motor rests on Base.');
    after();
    if (!screen.queryByRole('complementary', { name: 'Proposals' })) fireEvent.click(screen.getByRole('button', { name: /^Proposals/ }));
    const queue = within(screen.getByRole('complementary', { name: 'Proposals' }));
    fireEvent.keyDown(within(queue.getByRole('tree', { name: 'Proposed parts' })).getByRole('treeitem', { name: /Shoulder motor/ }), { key: 'Enter' });
    fireEvent.click(queue.getByRole('button', { name: 'Undo accept' }));
    expect(queue.queryByRole('alert')).not.toBeInTheDocument();
    expect(queue.getByRole('article', { name: 'Shoulder motor' })).toHaveTextContent('To review');
    fireEvent.click(screen.getByRole('tab', { name: 'Tree' }));
    expect(inTree(/^Planar|^Fastened/)).not.toBeInTheDocument();
    if (keepsBase) expect(inTree(/^Base/)).toBeVisible();
  });

  it.each([['a servo', 'MG996R', /MG996R/, 'shaft'], ['a bearing', '608', bearing, 'middle']])('takes %s in hand to stand on a joint by the right part of it', async (_, search, name, mounts) => {
    await workspace();
    command('Layout');
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Layout' })).getByRole('button', { name: 'Add a first link' }));
    command('Standard parts');
    fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: search } });
    fireEvent.click(panel().getByRole('option', { name }));
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    expect(spies.setPlacing).toHaveBeenLastCalledWith(expect.objectContaining({ mounts }));
  });

  it('mounts a placed part dragged onto a joint, moves it to another, and leaves it there when let go elsewhere', async () => {
    await workspace();
    command('Layout');
    const layout = within(screen.getByRole('complementary', { name: 'Layout' }));
    fireEvent.click(layout.getByRole('button', { name: 'Add a first link' }));
    fireEvent.click(layout.getByRole('button', { name: /^Add link from/ }));
    const [first, second] = (spies.setLayout.mock.lastCall![0] as LayoutView).points;
    command('Standard parts');
    fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: 'stepper' } });
    fireEvent.click(panel().getByRole('option', { name: /NEMA 17/ }));
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    act(() => events().onPlaceDrop({ positionMm: [500, 300, 0], snap: null }));
    const at = () => [...drawn()[0]!.position], { id } = drawn()[0]!, loose = at();
    const dragTo = (mount?: string) => {
      expect(events().onDragHover(id, true)).toBe(true);
      expect(events().onDragStart(id, true)).toMatchObject({ free: true, mounts: expect.arrayContaining(mount ? [mount] : []) });
      act(() => events().onFreeDrag(id, { translation: [7, 0, 0], snap: null, ...mount && { mount } }));
    };
    dragTo(first!.id);
    expect(screen.getByRole('status', { name: 'Mate preview' })).toHaveTextContent('Release to mount on Joint 1.');
    act(() => events().onDragEnd(true));
    expect(at()).toEqual([...first!.at]);
    expect(announced()).toHaveTextContent('on Joint 1.');
    dragTo(second!.id);
    act(() => events().onDragEnd(true));
    expect(at()).toEqual([...second!.at]);
    dragTo();
    expect(at()).toEqual([...second!.at]);
    act(() => events().onDragEnd(true));
    expect(at()).toEqual([...second!.at]);
    // With the joints out of view there is nowhere to take it, so the drag is the camera's.
    expect(events().onDragHover(id, false)).toBe(false);
    expect(events().onDragStart(id, false)).toBeNull();
    undo();
    expect(at()).toEqual([...first!.at]);
    undo();
    expect(at()).toEqual(loose);
  });

  it('keeps an unanchored mounted part on its joint, alone or by what is mated to it, unless it is let go on another', async () => {
    await workspace();
    command('Layout');
    const layout = within(screen.getByRole('complementary', { name: 'Layout' }));
    fireEvent.click(layout.getByRole('button', { name: 'Add a first link' }));
    fireEvent.click(layout.getByRole('button', { name: /^Add link from/ }));
    const [first, second] = (spies.setLayout.mock.lastCall![0] as LayoutView).points;
    command('Standard parts');
    fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: 'stepper' } });
    fireEvent.click(panel().getByRole('option', { name: /NEMA 17/ }));
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    act(() => events().onPlaceDrop({ positionMm: [...first!.at], snap: null, mount: { pointId: first!.id, turn: [0, 0, 0, 1] } }));
    const { id } = drawn()[0]!, at = (part: string) => [...drawn().find(item => item.id === part)!.position];
    const away = (part: string) => {
      act(() => events().onFreeDrag(part, { translation: [0, 300, 0], snap: null }));
      act(() => events().onDragEnd(true));
    };
    command('Anchor');
    expect(commands().getByRole('button', { name: 'Anchor' })).toHaveAttribute('aria-pressed', 'false');
    expect(events().onDragHover(id, false)).toBe(false);
    expect(events().onDragStart(id, false)).toBeNull();
    expect(events().onDragStart(id, true)).toMatchObject({ free: true, carried: [id], mounts: [second!.id] });
    // What is said of it before it is dragged is what dragging it does.
    act(() => events().onHover(id));
    expect(screen.getByRole('status', { name: 'Relationship' })).toHaveTextContent(/is held in place by the layout$/);
    act(() => events().onHover(null));
    away(id);
    expect(at(id)).toEqual([...first!.at]);

    take(/^Link/);
    const linkId = drawn().find(part => part.carried)!.id;
    const face = (instanceId: string, z: number): Target => ({
      kind: 'face', instanceId, triangles: [], center: [...first!.at], normal: [0, 0, z], areaMm2: 400, halfU: 10, halfV: 10, u: [1, 0, 0], v: [0, 1, 0],
    });
    const moving = face(linkId, -1), base = face(id, 1);
    act(() => events().onPlaceDrop({ positionMm: [...first!.at], snap: null }));
    command('Mate');
    act(() => events().onMatePick(moving, { x: 10, y: 10 }));
    act(() => events().onMatePick(base, { x: 200, y: 120 }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Joint' })).getByRole('radio', { name: 'Fixed' }));
    const held = at(linkId);
    expect(events().onDragStart(linkId, true)).toBeNull();
    away(linkId);
    expect([at(id), at(linkId)]).toEqual([[...first!.at], held]);
    undo();

    expect(events().onDragStart(id, true)).toMatchObject({ mounts: [second!.id] });
    act(() => events().onFreeDrag(id, { translation: [0, 0, 0], snap: null, mount: second!.id }));
    act(() => events().onDragEnd(true));
    expect(at(id)).toEqual([...second!.at]);
  });

  it('gives the view to one command at a time: a layout tool, a mate, a range or a part in hand', async () => {
    await workspace();
    take(/^Base/);
    act(() => events().onPlaceDrop({ positionMm: [0, 0, 0], snap: null }));
    take(/^Link/);
    act(() => events().onPlaceDrop({ positionMm: [0, 0, 300], snap: null }));
    const [baseId, linkId] = ['Base', 'Link'].map(name => drawn().find(part => part.name.startsWith(name))!.id);
    command('Layout');
    const layout = within(screen.getByRole('complementary', { name: 'Layout' }));
    const tool = () => fireEvent.click(layout.getByRole('button', { name: 'Link' }));
    const worked = () => { const { editable, drawing } = spies.setLayout.mock.lastCall![1] as LayoutMode; return [editable, drawing]; };
    const rubber = () => (spies.setLayout.mock.lastCall![0] as LayoutView).preview;
    tool();
    expect(worked()).toEqual([true, true]);
    act(() => events().onLayoutClick({ pointId: null, lineId: null, atMm: [0, 0, 500] }));
    act(() => events().onLayoutHover({ pointId: null, atMm: [100, 0, 500] }));
    expect(rubber()).not.toBeNull();

    command('Mate');
    expect(spies.setMatePicking).toHaveBeenLastCalledWith(null);
    expect([worked(), rubber()]).toEqual([[false, false], null]);
    tool();
    expect(spies.setMatePicking).toHaveBeenLastCalledWith(undefined);
    expect(worked()).toEqual([true, true]);

    const edge = (instanceId: string, z: number): Target => ({ kind: 'edge', instanceId, center: [0, 0, z], direction: [1, 0, 0], lengthMm: 100, triangles: [], normals: [[0, 1, 0], [0, 0, 1]] });
    command('Mate');
    act(() => events().onMatePick(edge(linkId, 300), { x: 10, y: 10 }));
    act(() => events().onMatePick(edge(baseId, 10), { x: 20, y: 20 }));
    expect(worked()).toEqual([true, true]);
    fireEvent.click(within(screen.getByRole('group', { name: 'Joint' })).getByRole('button', { name: 'Set range by dragging' }));
    expect(screen.getByRole('group', { name: 'Joint range' })).toBeVisible();
    expect(worked()).toEqual([false, false]);
    tool();
    expect(screen.queryByRole('group', { name: 'Joint range' })).not.toBeInTheDocument();
    expect(worked()).toEqual([true, true]);

    take(/^Link/);
    expect(worked()).toEqual([false, false]);
    tool();
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
    expect(worked()).toEqual([true, true]);
  });

  it('still tries the joint a mounted part turns on, and leaves an anchored part to the camera', async () => {
    await workspace();
    command('Layout');
    const layout = within(screen.getByRole('complementary', { name: 'Layout' }));
    fireEvent.click(layout.getByRole('button', { name: 'Add a first link' }));
    fireEvent.click(layout.getByRole('button', { name: /^Add link from/ }));
    const [first, second] = (spies.setLayout.mock.lastCall![0] as LayoutView).points;
    const insert = (search: string, name: RegExp, mount?: string) => {
      if (!screen.queryByRole('complementary', { name: 'Standard parts' })) command('Standard parts');
      fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value: search } });
      fireEvent.click(panel().getByRole('option', { name }));
      fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
      act(() => events().onPlaceDrop({ positionMm: [...first!.at], snap: null, ...mount && { mount: { pointId: mount, turn: [0, 0, 0, 1] } } }));
      return drawn().at(-1)!.id;
    };
    insert('stepper', /NEMA 17/, first!.id);
    const wheel = insert('608', bearing, first!.id);
    expect(events().onDragStart(wheel, true)).toMatchObject({ dofs: ['rz'], mounts: [second!.id] });
    const turn = () => drawn().find(part => part.id === wheel)!.rotation;
    const before = [...turn()];
    act(() => events().onDrag(wheel, { tx: 0, ty: 0, tz: 0, rz: 0.5 }));
    act(() => events().onDragEnd(true));
    expect(turn()).not.toEqual(before);
    const plate = insert('608', bearing);
    expect(events().onDragStart(plate, true)).toMatchObject({ free: true });
    command('Anchor');
    expect(events().onDragHover(plate, true)).toBe(false);
    expect(events().onDragStart(plate, true)).toBeNull();
  });

  it('still undoes an accepted tree node whose motor was dropped on a joint', async () => {
    await workspace({ assembly: false });
    fireEvent.click(within(screen.getByRole('group', { name: 'Document' })).getByRole('button', { name: 'New design…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'New design' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'A robot arm, 5 lb payload' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    fireEvent.click(dialog.getByRole('radio', { name: /industrial/i }));
    fireEvent.click(dialog.getByRole('button', { name: 'Create blank design' }));
    fireEvent.click(screen.getByRole('button', { name: /^Accept all \d+$/ }));
    command('Layout');
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Layout' })).getByRole('button', { name: 'Add a first link' }));
    const pointId = (spies.setLayout.mock.lastCall![0] as LayoutView).points[0]!.id;
    if (!screen.queryByRole('tree', { name: 'System tree' })) fireEvent.click(screen.getByRole('tab', { name: 'System' }));
    motor(/NEMA 17/);
    act(() => events().onPlaceDrop({ positionMm: [0, 0, 0], snap: null, mount: { pointId, turn: [0, 0, 0, 1] } }));
    expect(announced()).toHaveTextContent('Mounted on Joint 1.');
    if (!screen.queryByRole('complementary', { name: 'Proposals' })) fireEvent.click(screen.getByRole('button', { name: /^Proposals/ }));
    const queue = within(screen.getByRole('complementary', { name: 'Proposals' }));
    fireEvent.keyDown(within(queue.getByRole('tree', { name: 'Proposed parts' })).getByRole('treeitem', { name: /Shoulder motor/ }), { key: 'Enter' });
    fireEvent.click(queue.getByRole('button', { name: 'Undo accept' }));
    expect(queue.queryByRole('alert')).not.toBeInTheDocument();
    expect(queue.getByRole('article', { name: 'Shoulder motor' })).toHaveTextContent('To review');
  });

  it('keeps the next copy in hand until the quantity is placed, and leaves out the rest on Escape', async () => {
    await workspace();
    fireEvent.click(option());
    fireEvent.change(panel().getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '3' } });
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    expect(screen.getByRole('region', { name: /^Placing/ })).toHaveTextContent('1 of 3');
    act(() => events().onPlaceDrop({ positionMm: [30, 0, 0], snap: null }));
    expect(announced()).toHaveTextContent('1 of 3 placed. Click to place the next one.');
    expect(screen.getByRole('region', { name: /^Placing/ })).toHaveTextContent('2 of 3');
    fireEvent.keyDown(screen.getByLabelText('3D viewport'), { key: 'Escape' });
    expect(announced()).toHaveTextContent('2 of 3 placed. The other 1 was not inserted.');
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
    expect(tree().getAllByRole('button', { name: bearing })).toHaveLength(2);
  });

  it('leaves Escape typed in another panel’s field to that field', async () => {
    await workspace();
    fireEvent.click(option());
    fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
    fireEvent.keyDown(panel().getByRole('searchbox', { name: 'Search parts' }), { key: 'Escape' });
    expect(screen.getByRole('region', { name: /^Placing/ })).toBeInTheDocument();
    fireEvent.keyDown(placementBar().getByRole('textbox', { name: 'X' }), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
    expect(tree().getByRole('button', { name: bearing })).toBeVisible();
  });

  it('takes a part dragged from the Standard parts panel, showing where it will land', async () => {
    await workspace();
    const source = option(), data = transfer();
    expect(source).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(source, { dataTransfer: data });
    expect(data.types).toEqual([PART_DRAG]);
    fireEvent.dragEnter(viewport(), { dataTransfer: data });
    expect(viewport()).toHaveClass('is-receiving');
    expect(screen.getByText(/^Drop to place 608ZZ/)).toBeVisible();
    expect(drawn()).toMatchObject([{ carried: true }]);
    // Leaving the view takes it off again.
    fireEvent.dragLeave(viewport(), { dataTransfer: data });
    expect(viewport()).not.toHaveClass('is-receiving');
    expect(drawn()).toEqual([]);

    fireEvent.dragEnter(viewport(), { dataTransfer: data });
    fireEvent.dragOver(viewport(), { dataTransfer: data });
    expect(spies.aimClient).toHaveBeenCalled();
    fireEvent.drop(viewport(), { dataTransfer: data });
    fireEvent.dragEnd(source, { dataTransfer: data });
    expect(viewport()).not.toHaveClass('is-receiving');
    expect(tree().getByRole('button', { name: bearing })).toBeVisible();
    expect(drawn()).toMatchObject([{ carried: undefined, position: [40, -30, 0] }]);
  });

  it('takes a saved part dragged from the Files dock, and starts an assembly when none is open', async () => {
    await workspace({ assembly: false });
    fireEvent.click(screen.getByRole('button', { name: 'Files' }));
    // The dock reads the project’s files before it lists them.
    const source = await screen.findByRole('button', { name: /^Base/ }), data = transfer();
    fireEvent.dragStart(source, { dataTransfer: data });
    fireEvent.dragOver(viewport(), { dataTransfer: data });
    expect(screen.getByText('Drop to start an assembly with Base')).toBeVisible();
    fireEvent.drop(viewport(), { dataTransfer: data });
    expect(screen.getByRole('button', { name: /^Assembly 1,/ })).toBeInTheDocument();
    expect(drawn()).toMatchObject([{ name: 'Base', position: [0, 0, 0] }]);
  });

  it('ignores anything else dragged over the view', async () => {
    await workspace();
    const data = transfer();
    data.setData('text/plain', 'hello');
    fireEvent.dragOver(viewport(), { dataTransfer: data });
    expect(viewport()).not.toHaveClass('is-receiving');
    expect(screen.queryByRole('region', { name: /^Placing/ })).not.toBeInTheDocument();
  });
});
