import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { newPart, type PartDocument } from './documents';
import { createGeometry, type SolidPart } from './model';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';
import { bestSnap, placeTarget, targetsOfMesh, type Target } from './snap';

const spies = vi.hoisted(() => ({
  events: null as unknown, setSelected: vi.fn(), setPoses: vi.fn(), setParts: vi.fn(), setMatePicking: vi.fn(), setRelations: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setSelected = spies.setSelected;
  setPoses = spies.setPoses;
  setParts = spies.setParts;
  setMatePicking = spies.setMatePicking;
  setPinning() {} setPin() {}
  setJoint() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  setWiring() {}
  setPicking() {}
  setView() {}
  setDimensions() {}
  setSketch() {}
  setSketchLabels() {}
  setGlyphs() {}
  setRelations = spies.setRelations;
  setFilter() {}
  setExploded() {}
  fit() {}
  reveal() {}
  uncover() {}
  pin() { return () => {}; }
  dispose() {}
} }));

const events = () => spies.events as Required<SceneEvents>;
const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const command = (name: string) => fireEvent.click(commands().getByRole('button', { name }));
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const undo = () => fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

const bar = (name: string): PartDocument => {
  const part = newPart(name), id = `${name}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${name}-body`, featureId: id, color: '#356caa' };
  return part;
};

async function workspace() {
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  for (const name of ['Base', 'Link']) await documents.save(saveDocument(bar(name)), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  command('New assembly');
  command('Insert component');
  const dialog = within(screen.getByRole('dialog', { name: 'Insert a component' }));
  fireEvent.click(dialog.getByRole('button', { name: /^Base/ }));
  fireEvent.click(dialog.getByRole('button', { name: /^Link/ }));
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }));
  fireEvent.click(tree().getByRole('button', { name: /^Link(,\s*\w+)?$/ }));
  const linkId = spies.setSelected.mock.lastCall![0] as string;
  const poses = spies.setPoses.mock.lastCall![0] as { id: string }[];
  return { linkId, baseId: poses.find(pose => pose.id !== linkId)!.id };
}

const linkAt = (id: string) => (spies.setPoses.mock.lastCall![0] as { id: string; position: number[] }[]).find(pose => pose.id === id)!.position;

/** The faces of the displayed solids, in the world, as the scene would read them. */
function worldTargets(): Target[] {
  const parts = spies.setParts.mock.lastCall![0] as SolidPart[];
  const poses = spies.setPoses.mock.lastCall![0] as Pick<SolidPart, 'id' | 'position' | 'rotation'>[];
  return parts.flatMap(part => {
    const pose = poses.find(item => item.id === part.id) ?? part;
    const matrix = new Matrix4().compose(new Vector3(...pose.position), new Quaternion().setFromEuler(new Euler(...pose.rotation)), new Vector3(1, 1, 1));
    return targetsOfMesh(createGeometry(part.feature)).map(target => placeTarget(target, matrix, part.id));
  });
}
const faceOf = (targets: Target[], id: string, axis: 0 | 1 | 2, sign: 1 | -1) =>
  targets.find(target => target.instanceId === id && target.kind === 'face' && target.normal[axis] * sign > 0.99)!;

describe('dragging and mating parts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('picks up a part nothing anchors and not the anchored one, and one Undo puts it back', async () => {
    const { linkId, baseId } = await workspace();
    expect(events().onDragHover(linkId)).toBe(true);
    expect(events().onDragHover(baseId)).toBe(false);
    expect(events().onDragStart(baseId)).toBeNull();
    expect(events().onDragStart(linkId)).toEqual({ free: true, carried: [linkId] });
    const before = [...linkAt(linkId)];
    act(() => events().onFreeDrag(linkId, { translation: [0, 30, 4], snap: null }));
    expect(linkAt(linkId)).toEqual([before[0], before[1] + 30, before[2] + 4]);
    // Letting go without a drop keeps nothing: Escape drops it.
    act(() => events().onDragEnd(false));
    expect(linkAt(linkId)).toEqual(before);
    act(() => events().onFreeDrag(linkId, { translation: [0, 30, 4], snap: null }));
    act(() => events().onDragEnd(true));
    expect(linkAt(linkId)).toEqual([before[0], before[1] + 30, before[2] + 4]);
    undo();
    expect(linkAt(linkId)).toEqual(before);
  });

  it('snaps a dragged face to a face, mates them on release, and one Undo takes the mate and the move back', async () => {
    const { linkId, baseId } = await workspace();
    const before = [...linkAt(linkId)];
    events().onDragStart(linkId);
    // Lift the link over the base so its underside is close to the base's top.
    const targets = worldTargets();
    const base = faceOf(targets, baseId, 2, 1), link = faceOf(targets, linkId, 2, -1);
    const lift = new Vector3(...base.center).sub(new Vector3(...link.center)).add(new Vector3(0, 0, 3));
    const moved = new Matrix4().makeTranslation(lift.x, lift.y, lift.z);
    const snap = bestSnap(targets.filter(item => item.instanceId === linkId).map(item => placeTarget(item, moved, linkId)), targets.filter(item => item.instanceId === baseId), { distanceMm: 6 });
    expect(snap).not.toBeNull();
    act(() => events().onFreeDrag(linkId, { translation: lift.toArray(), snap }));
    expect(screen.getByRole('status', { name: 'Mate preview' })).toHaveTextContent(/Release to mate/);
    act(() => events().onDragEnd(true));
    expect(tree().getByRole('button', { name: /^Planar 1/ })).toBeVisible();
    // It sits on the base: the link's underside is at the base's top.
    const [x, y, z] = linkAt(linkId);
    expect(x).toBeCloseTo(before[0] + lift.x, 3);
    expect(y).toBeCloseTo(before[1] + lift.y, 3);
    expect(z).toBeCloseTo(before[2] + lift.z - 3, 3);
    undo();
    expect(tree().queryByRole('button', { name: /^Planar 1/ })).not.toBeInTheDocument();
    expect(linkAt(linkId)).toEqual(before);
  });

  it('mates two clicked faces, turning the part to fit, and refuses a face against a hole', async () => {
    const { linkId, baseId } = await workspace();
    command('Mate');
    expect(spies.setMatePicking).toHaveBeenLastCalledWith(null);
    const targets = worldTargets();
    // The link's end face is brought to the base's top, which turns the link on its side.
    act(() => events().onMatePick(faceOf(targets, linkId, 0, 1)));
    expect(spies.setMatePicking).toHaveBeenLastCalledWith(expect.objectContaining({ instanceId: linkId }));
    expect(screen.getByRole('region', { name: 'New mate' })).toHaveTextContent('A face on Link is chosen');
    act(() => events().onMatePick(faceOf(targets, baseId, 2, 1)));
    expect(tree().getByRole('button', { name: /^Planar 1/ })).toBeVisible();
    const turned = (spies.setPoses.mock.lastCall![0] as { id: string; rotation: number[] }[]).find(pose => pose.id === linkId)!.rotation;
    expect(turned.some(angle => Math.abs(angle) > 1)).toBe(true);
    undo();
    expect(tree().queryByRole('button', { name: /^Planar 1/ })).not.toBeInTheDocument();
  });

  it('opens a menu from the part itself to anchor it, and from the keyboard', async () => {
    const { linkId, baseId } = await workspace();
    let opened = false;
    act(() => { opened = events().onContextMenu(linkId, { x: 40, y: 40 }); });
    expect(opened).toBe(true);
    const menu = screen.getByRole('menu', { name: 'Link' });
    expect(within(menu).getByRole('menuitem', { name: /^Anchor/ })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(within(menu).getByRole('menuitem', { name: /^Mate/ })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    act(() => { events().onContextMenu(linkId, { x: 40, y: 40 }); });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /^Anchor/ }));
    expect(tree().getByRole('button', { name: /^Link,\s*Anchored$/ })).toBeVisible();
    expect(events().onDragStart(linkId)).toBeNull();
    // The ribbon's button says the same, and releases it.
    expect(commands().getByRole('button', { name: 'Anchor' })).toHaveAttribute('aria-pressed', 'true');
    command('Anchor');
    expect(tree().getByRole('button', { name: /^Link(,\s*Free)?$/ })).toBeVisible();
    expect(events().onDragStart(baseId)).toBeNull();
  });

  it('starts a new mate with nothing chosen but the selected part', async () => {
    await workspace();
    command('Mate');
    const form = within(screen.getByRole('region', { name: 'New mate' }));
    expect(form.getByRole('combobox', { name: 'Moving component' })).toHaveDisplayValue('Link');
    expect(form.getByRole('combobox', { name: 'Base component' })).toHaveValue('');
    expect(form.getByRole('button', { name: 'Create mate' })).toBeDisabled();
  });
});
