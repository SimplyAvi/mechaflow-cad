import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { insertFromDialog } from '../test/placing';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import { saveDocument } from './documentFile';
import { insertPart, newAssembly, newPart, type PartDocument } from './documents';
import { createGeometry, type SolidPart } from './model';
import PrecisionWorkspace from './PrecisionWorkspace';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';
import { bestSnap, dropOnto, placeTarget, targetsOfMesh, type Target } from './snap';
import type { DragJoint } from './jointDrag';
import { addMate, type JointValues } from './mates';

const spies = vi.hoisted(() => ({
  events: null as unknown, setSelected: vi.fn(), setPoses: vi.fn(), setParts: vi.fn(), setMatePicking: vi.fn(), setRelations: vi.fn(), setGhosts: vi.fn(), setPlacing: vi.fn(), aimClient: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setSelected = spies.setSelected;
  setPoses = spies.setPoses;
  setParts = spies.setParts;
  setMatePicking = spies.setMatePicking; setPlacing = spies.setPlacing; setLayout() {} setFloorPlacing() {} setMeasure() {} setHand() {} setHips() {} aimClient = spies.aimClient;
  setPinning() {} setPin() {}
  setJoint() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  setGhosts = spies.setGhosts;
  setWiring() {}
  setPicking() {}
  setView() {}
  setDimensions() {}
  setSketch() {}
  setSketchLabels() {}
  setRevolve() {}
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

/** A 10 mm thick hexagonal collar with a plain hole through its middle. */
const collar = (name: string, boreMm: number): PartDocument => {
  const part = bar(name);
  part.features = [{ id: `${name}-box`, kind: 'imported-primitive', name: 'Collar', primitive: { kind: 'stack', baseMm: 0, sections: [{ shape: 'hexagon', sizeMm: 30, boreMm, lengthMm: 10 }] }, metadata: {} }];
  return part;
};

async function workspace(parts = [bar('Base'), bar('Link')]) {
  const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
  for (const part of parts) await documents.save(saveDocument(part), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  command('New assembly');
  command('Insert component');
  insertFromDialog(/^Base/);
  command('Insert component');
  insertFromDialog(/^Link/, 120);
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
    act(() => events().onMatePick(faceOf(targets, linkId, 0, 1), { x: 10, y: 10 }));
    expect(spies.setMatePicking).toHaveBeenLastCalledWith(expect.objectContaining({ instanceId: linkId }));
    expect(screen.getByRole('region', { name: 'New mate' })).toHaveTextContent('A face on Link is chosen');
    act(() => events().onMatePick(faceOf(targets, baseId, 2, 1), { x: 20, y: 20 }));
    expect(tree().getByRole('button', { name: /^Planar 1/ })).toBeVisible();
    const turned = (spies.setPoses.mock.lastCall![0] as { id: string; rotation: number[] }[]).find(pose => pose.id === linkId)!.rotation;
    expect(turned.some(angle => Math.abs(angle) > 1)).toBe(true);
    undo();
    expect(tree().queryByRole('button', { name: /^Planar 1/ })).not.toBeInTheDocument();
  });

  const chip = () => within(screen.getByRole('group', { name: 'Joint' }));
  const summary = () => screen.getByRole('region', { name: 'Assembly properties' });
  /** Picks a face on the link, then one on the base, at a point in the view. */
  const pickFaces = (linkId: string, baseId: string) => {
    command('Mate');
    const targets = worldTargets();
    act(() => events().onMatePick(faceOf(targets, linkId, 2, -1), { x: 10, y: 10 }));
    act(() => events().onMatePick(faceOf(targets, baseId, 2, 1), { x: 200, y: 120 }));
  };

  it('offers the inferred joint where the pick was made, and another choice is the same step to Undo', async () => {
    const { linkId, baseId } = await workspace();
    const before = [...linkAt(linkId)];
    pickFaces(linkId, baseId);
    expect(chip().getByRole('status')).toHaveTextContent('Link rests on Base');
    expect(chip().getByRole('radio', { name: 'Rests on' })).toBeChecked();
    expect(chip().getByRole('radio', { name: 'Rests on' })).toHaveFocus();
    // Resting on a face, it can still slide and turn there.
    expect(summary()).toHaveTextContent('Degrees of freedom3');
    expect(events().onDragStart(linkId)).toMatchObject({ dofs: ['tx', 'ty', 'rz'] });
    const resting = [...linkAt(linkId)];

    // The arrows move between the choices, and the part stays where it is.
    fireEvent.keyDown(chip().getByRole('radio', { name: 'Rests on' }), { key: 'ArrowRight' });
    expect(chip().getByRole('radio', { name: 'Fixed' })).toBeChecked();
    expect(chip().getByRole('status')).toHaveTextContent('Link is fixed to Base');
    expect(tree().getByRole('button', { name: /^Fastened 1/ })).toBeVisible();
    expect(tree().queryByRole('button', { name: /^Planar 1/ })).not.toBeInTheDocument();
    expect(summary()).toHaveTextContent('Degrees of freedom0');
    expect(linkAt(linkId)).toEqual(resting);

    // One Undo takes back the pick, whatever was chosen since.
    fireEvent.click(chip().getByRole('button', { name: 'Undo' }));
    expect(tree().queryByRole('button', { name: /^(Fastened|Planar) 1/ })).not.toBeInTheDocument();
    expect(linkAt(linkId)).toEqual(before);
    expect(screen.queryByRole('group', { name: 'Joint' })).not.toBeInTheDocument();
  });

  it('closes the chip with Escape and keeps the joint', async () => {
    const { linkId, baseId } = await workspace();
    pickFaces(linkId, baseId);
    fireEvent.keyDown(chip().getByRole('radio', { name: 'Rests on' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Joint' })).not.toBeInTheDocument();
    expect(tree().getByRole('button', { name: /^Planar 1/ })).toBeVisible();
  });

  it('joins a part dropped onto another, by the face under the pointer', async () => {
    const { linkId, baseId } = await workspace();
    events().onDragStart(linkId);
    const targets = worldTargets();
    const base = faceOf(targets, baseId, 2, 1), link = faceOf(targets, linkId, 2, -1);
    // Held well above the base, too far to snap by nearness: the pointer says which face it is over.
    const lift = new Vector3(base.center[0] - link.center[0], 0, 80);
    const moved = new Matrix4().makeTranslation(lift.x, lift.y, lift.z);
    const mine = targets.filter(item => item.instanceId === linkId).map(item => placeTarget(item, moved, linkId));
    expect(bestSnap(mine, targets.filter(item => item.instanceId === baseId), { distanceMm: 6 })).toBeNull();
    const snap = dropOnto(mine, base);
    act(() => events().onFreeDrag(linkId, { translation: lift.toArray(), snap }));
    expect(screen.getByRole('status', { name: 'Mate preview' })).toHaveTextContent('Link rests on Base. Release to mate.');
    act(() => events().onDragEnd(true, { x: 50, y: 60 }));
    expect(chip().getByRole('radio', { name: 'Rests on' })).toBeChecked();
    // Its underside is on the base's top.
    expect(linkAt(linkId)[2]).toBeCloseTo(10, 3);
  });

  it('turns about the shaft under the drop, and says shaft rather than hole', async () => {
    const { linkId, baseId } = await workspace();
    events().onDragStart(linkId);
    const moving: Target = { instanceId: linkId, kind: 'round', triangles: [], center: [80, 0, 0], axis: [0, 0, 1], radiusMm: 4, lengthMm: 7, hole: true };
    const shaft: Target = { instanceId: baseId, kind: 'round', triangles: [], center: [0, 0, 20], axis: [0, 0, 1], radiusMm: 4, lengthMm: 16, hole: false };
    act(() => events().onFreeDrag(linkId, { translation: [-80, 0, 20], snap: dropOnto([moving], shaft) }));
    act(() => events().onDragEnd(true, { x: 5, y: 5 }));
    expect(chip().getByRole('status')).toHaveTextContent('Link turns about the shaft of Base');
    expect(chip().getByRole('radio', { name: 'Turns about this shaft' })).toBeChecked();
    expect(events().onDragStart(linkId)).toMatchObject({ dofs: ['rz'] });
    fireEvent.click(chip().getByRole('radio', { name: 'Turns and slides' }));
    expect(events().onDragStart(linkId)).toMatchObject({ dofs: ['tz', 'rz'] });
  });

  it('slides along picked edges, on the line of the edge', async () => {
    const { linkId, baseId } = await workspace();
    command('Mate');
    const targets = worldTargets();
    /** The long edge at a part's front, top or bottom. */
    const front = (id: string, up: 1 | -1) => targets.filter(item => item.instanceId === id && item.kind === 'edge')
      .find(item => item.kind === 'edge' && Math.abs(item.direction[0]) > 0.99 && item.normals.some(n => n[1] < -0.9) && item.normals.some(n => n[2] * up > 0.9))!;
    act(() => events().onMatePick(front(linkId, -1), { x: 10, y: 10 }));
    expect(screen.getByRole('region', { name: 'New mate' })).toHaveTextContent('An edge on Link is chosen');
    act(() => events().onMatePick(front(baseId, 1), { x: 20, y: 20 }));
    expect(chip().getByRole('status')).toHaveTextContent('Link slides along the edge of Base');
    expect(chip().getByRole('radio', { name: 'Slides along this edge' })).toBeChecked();
    expect(events().onDragStart(linkId)).toMatchObject({ dofs: ['tz'] });
    // The joint runs along the picked edge, not an axis from a list.
    const [ax, ay, az] = (events().onDragStart(linkId) as DragJoint).axis;
    expect(Math.abs(ax)).toBeCloseTo(1, 6);
    expect([ay, az]).toEqual([0, 0]);
  });

  it('sets a range by dragging to each end stop, shows both, and takes it back in one step', async () => {
    const { linkId, baseId } = await workspace();
    command('Mate');
    const targets = worldTargets();
    const front = (id: string, up: 1 | -1) => targets.find(item => item.instanceId === id && item.kind === 'edge'
      && Math.abs(item.direction[0]) > 0.99 && item.normals.some(n => n[1] < -0.9) && item.normals.some(n => n[2] * up > 0.9))!;
    act(() => events().onMatePick(front(linkId, -1), { x: 10, y: 10 }));
    act(() => events().onMatePick(front(baseId, 1), { x: 20, y: 20 }));
    const start = [...linkAt(linkId)];
    fireEvent.click(chip().getByRole('button', { name: 'Set range by dragging' }));
    const bar = () => within(screen.getByRole('group', { name: 'Joint range' }));
    expect(bar().getByRole('status')).toHaveTextContent('Drag Link to one end stop and let go.');
    // Only what the joint moves is dragged while the range is set.
    expect(events().onDragStart(baseId)).toBeNull();
    const still: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    const drag = (tz: number) => {
      const found = events().onDragStart(linkId) as DragJoint;
      act(() => events().onSelect(linkId));
      act(() => events().onDrag(linkId, { ...still, tz: tz * found.axis[0] }));
      act(() => events().onDragEnd(true));
    };
    drag(-20);
    expect(bar().getByRole('status')).toHaveTextContent('Now drag Link to the other end stop.');
    expect(linkAt(linkId)[0]).toBeCloseTo(start[0] - 20, 3);
    expect(spies.setGhosts.mock.lastCall![0]).toHaveLength(1);
    drag(50);
    // Picking the part up selects it; the joint being set is what stays shown.
    expect(screen.getByRole('region', { name: 'Selected mate' })).toBeVisible();
    expect(bar().getByRole('status')).toHaveTextContent(/Slider 1 goes from -?20 mm to 30 mm\./);
    expect(bar().getByRole('status')).not.toHaveTextContent(/nearer stop/);
    // Both stops are shown, and the part is back where it was.
    expect(spies.setGhosts.mock.lastCall![0].map((ghost: { position: number[] }) => Math.round(ghost.position[0] - start[0])).sort((a: number, b: number) => a - b)).toEqual([-20, 30]);
    expect(linkAt(linkId)[0]).toBeCloseTo(start[0], 3);
    expect(screen.getByRole('slider', { name: 'Travel slider' })).toHaveAttribute('min', '-20');
    expect(screen.getByRole('slider', { name: 'Travel slider' })).toHaveAttribute('max', '30');
    undo();
    expect(screen.queryByRole('group', { name: 'Joint range' })).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Travel slider' })).not.toHaveAttribute('max', '30');
    expect(spies.setGhosts.mock.lastCall![0]).toHaveLength(0);
  });

  it('moves the part to the nearer stop when it was outside the dragged range, and says so', async () => {
    const { linkId, baseId } = await workspace();
    command('Mate');
    const targets = worldTargets();
    const front = (id: string, up: 1 | -1) => targets.find(item => item.instanceId === id && item.kind === 'edge'
      && Math.abs(item.direction[0]) > 0.99 && item.normals.some(n => n[1] < -0.9) && item.normals.some(n => n[2] * up > 0.9))!;
    act(() => events().onMatePick(front(linkId, -1), { x: 10, y: 10 }));
    act(() => events().onMatePick(front(baseId, 1), { x: 20, y: 20 }));
    const start = [...linkAt(linkId)];
    fireEvent.click(chip().getByRole('button', { name: 'Set range by dragging' }));
    const still: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    const drag = (tz: number) => {
      const found = events().onDragStart(linkId) as DragJoint;
      act(() => events().onSelect(linkId));
      act(() => events().onDrag(linkId, { ...still, tz: tz * found.axis[0] }));
      act(() => events().onDragEnd(true));
    };
    // Both stops on one side of where the part sits: it cannot go back, so it goes to the closer one.
    drag(10);
    // The second drag starts from the first stop.
    drag(30);
    const bar = within(screen.getByRole('group', { name: 'Joint range' }));
    expect(bar.getByRole('status')).toHaveTextContent('Slider 1 goes from 10 mm to 40 mm. Link moved to the nearer stop at 10 mm.');
    expect(linkAt(linkId)[0]).toBeCloseTo(start[0] + 10, 3);
  });

  it('cancels a range with Escape, and asks again when both stops are the same', async () => {
    const { linkId, baseId } = await workspace();
    command('Mate');
    const targets = worldTargets();
    const front = (id: string, up: 1 | -1) => targets.find(item => item.instanceId === id && item.kind === 'edge'
      && Math.abs(item.direction[0]) > 0.99 && item.normals.some(n => n[1] < -0.9) && item.normals.some(n => n[2] * up > 0.9))!;
    act(() => events().onMatePick(front(linkId, -1), { x: 10, y: 10 }));
    act(() => events().onMatePick(front(baseId, 1), { x: 20, y: 20 }));
    const start = [...linkAt(linkId)];
    // From the mate's panel, which is where it is set again later.
    fireEvent.click(within(screen.getByRole('region', { name: 'Selected mate' })).getByRole('button', { name: 'Set range by dragging' }));
    const still: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    const drag = (tz: number) => {
      events().onDragStart(linkId);
      act(() => events().onSelect(linkId));
      act(() => events().onDrag(linkId, { ...still, tz }));
      act(() => events().onDragEnd(true));
    };
    drag(15);
    drag(0);
    expect(within(screen.getByRole('group', { name: 'Joint range' })).getByRole('status')).toHaveTextContent('Both stops are in the same place.');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Joint range' })).not.toBeInTheDocument();
    expect(linkAt(linkId)).toEqual(start);
  });

  it('puts the joint chip and a half-set range away when a part is taken in hand, and the part away when a range is started', async () => {
    const { linkId, baseId } = await workspace();
    const take = () => {
      command('Insert component');
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Insert a component' })).getByRole('button', { name: /^Link/ }));
    };
    const inHand = () => screen.queryByRole('region', { name: /^Placing / });
    command('Mate');
    const targets = worldTargets();
    const front = (id: string, up: 1 | -1) => targets.find(item => item.instanceId === id && item.kind === 'edge'
      && Math.abs(item.direction[0]) > 0.99 && item.normals.some(n => n[1] < -0.9) && item.normals.some(n => n[2] * up > 0.9))!;
    act(() => events().onMatePick(front(linkId, -1), { x: 10, y: 10 }));
    act(() => events().onMatePick(front(baseId, 1), { x: 20, y: 20 }));
    expect(screen.getByRole('group', { name: 'Joint' })).toBeVisible();
    take();
    expect(inHand()).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Joint' })).not.toBeInTheDocument();

    fireEvent.click(tree().getByRole('button', { name: /^Slider 1/ }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Selected mate' })).getByRole('button', { name: 'Set range by dragging' }));
    expect(screen.getByRole('group', { name: 'Joint range' })).toBeVisible();
    expect(inHand()).not.toBeInTheDocument();
    take();
    expect(inHand()).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Joint range' })).not.toBeInTheDocument();
  });

  it('names the stop a turning part goes to when its stops are across the circle, and none when it was inside them', async () => {
    const { linkId, baseId } = await workspace();
    events().onDragStart(linkId);
    const moving: Target = { instanceId: linkId, kind: 'round', triangles: [], center: [80, 0, 0], axis: [0, 0, 1], radiusMm: 4, lengthMm: 7, hole: true };
    const shaft: Target = { instanceId: baseId, kind: 'round', triangles: [], center: [0, 0, 20], axis: [0, 0, 1], radiusMm: 4, lengthMm: 16, hole: false };
    act(() => events().onFreeDrag(linkId, { translation: [-80, 0, 20], snap: dropOnto([moving], shaft) }));
    act(() => events().onDragEnd(true, { x: 5, y: 5 }));
    const start = new Vector3(...linkAt(linkId));
    const { origin, axis } = events().onDragStart(linkId) as DragJoint;
    const still: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    const drag = (degrees: number) => {
      events().onDragStart(linkId);
      act(() => events().onSelect(linkId));
      act(() => events().onDrag(linkId, { ...still, rz: degrees * Math.PI / 180 }));
      act(() => events().onDragEnd(true));
    };
    const bar = () => within(screen.getByRole('group', { name: 'Joint range' }));
    /** How far round the joint axis the part is from where it started, either way, in degrees. */
    const turnedBy = () => {
      const pivot = new Vector3(...origin), around = new Vector3(...axis).normalize();
      const from = start.clone().sub(pivot).projectOnPlane(around), to = new Vector3(...linkAt(linkId)).sub(pivot).projectOnPlane(around);
      return Math.round(from.angleTo(to) * 180 / Math.PI);
    };
    // At 0°, with stops at 200° and 300°: 0° is 360° round, so 300° is the nearer stop, 60° away.
    fireEvent.click(chip().getByRole('button', { name: 'Set range by dragging' }));
    drag(200);
    drag(100);
    expect(bar().getByRole('status')).toHaveTextContent('Revolute 1 goes from 200° to 300°. Link moved to the nearer stop at 300°.');
    expect(turnedBy()).toBe(60);
    undo();
    expect(turnedBy()).toBe(0);
    // Stops at 340° and 380°: 0° is 360° round, inside them, so the part stays.
    fireEvent.click(within(screen.getByRole('region', { name: 'Selected mate' })).getByRole('button', { name: 'Set range by dragging' }));
    drag(340);
    drag(40);
    expect(bar().getByRole('status')).toHaveTextContent('Revolute 1 goes from 340° to 380°.');
    expect(bar().getByRole('status')).not.toHaveTextContent(/nearer stop/);
    expect(turnedBy()).toBe(0);
  });

  it('says a range a full turn or more wide turns freely, and saves no limit', async () => {
    const { linkId, baseId } = await workspace();
    events().onDragStart(linkId);
    const moving: Target = { instanceId: linkId, kind: 'round', triangles: [], center: [80, 0, 0], axis: [0, 0, 1], radiusMm: 4, lengthMm: 7, hole: true };
    const shaft: Target = { instanceId: baseId, kind: 'round', triangles: [], center: [0, 0, 20], axis: [0, 0, 1], radiusMm: 4, lengthMm: 16, hole: false };
    act(() => events().onFreeDrag(linkId, { translation: [-80, 0, 20], snap: dropOnto([moving], shaft) }));
    act(() => events().onDragEnd(true, { x: 5, y: 5 }));
    fireEvent.click(chip().getByRole('button', { name: 'Set range by dragging' }));
    const still: JointValues = { tx: 0, ty: 0, tz: 0, rz: 0 };
    const drag = (rz: number) => {
      events().onDragStart(linkId);
      act(() => events().onSelect(linkId));
      act(() => events().onDrag(linkId, { ...still, rz }));
      act(() => events().onDragEnd(true));
    };
    drag(0.5);
    // The second stop carries on from the first: 400 degrees round is more than a turn.
    drag(400 * Math.PI / 180);
    const bar = within(screen.getByRole('group', { name: 'Joint range' }));
    expect(bar.getByRole('status')).toHaveTextContent('Revolute 1 turns freely: the stops are a full turn or more apart.');
    expect(bar.getByRole('status')).not.toHaveTextContent(/goes from/);
    expect(screen.getByRole('textbox', { name: 'Rotation limit minimum' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Rotation limit maximum' })).toHaveValue('');
  });

  it('offers no range drag for a joint that closes a loop, so parts stay draggable', async () => {
    const memory = memoryProject(), documents = new SavedDocuments(memory.directory);
    let assembly = insertPart(insertPart(newAssembly('Looped'), bar('Base')), bar('Link'), [0, 30, 0]);
    const [baseId, linkId] = assembly.instances.map(instance => instance.id);
    assembly = addMate(assembly, { kind: 'slider', axis: 'X', limits: null, base: { instanceId: baseId, anchorId: 'center' }, moving: { instanceId: linkId, anchorId: 'center' } }).assembly;
    // A second slider between the same two parts, as a loaded file can have it.
    assembly.mates.push({ ...structuredClone(assembly.mates[0]), id: 'extra', name: 'Extra slider' });
    await documents.save(saveDocument(assembly), null);
    render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
    await screen.findByRole('button', { name: /^Switch project/ });
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    command('Open…');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: /^Looped/ }));
    await screen.findByRole('navigation', { name: 'Feature tree' });
    for (const name of [/^Slider 1/, /^Extra slider/]) {
      fireEvent.click(tree().getByRole('button', { name }));
      const panel = within(screen.getByRole('region', { name: 'Selected mate' }));
      expect(panel.queryByRole('button', { name: 'Set range by dragging' })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('group', { name: 'Joint range' })).not.toBeInTheDocument();
    expect(events().onDragHover(linkId)).toBe(true);
  });

  it('stacks a picked hole end to end on a picked hole, rather than one plate through the other', async () => {
    const { linkId, baseId } = await workspace();
    const before = [...linkAt(linkId)];
    command('Mate');
    const under: Target = { instanceId: baseId, kind: 'round', triangles: [], center: [0, 0, 20], axis: [0, 0, 1], radiusMm: 4, lengthMm: 16, hole: true };
    const over: Target = { instanceId: linkId, kind: 'round', triangles: [], center: [5, 3, 22], axis: [0, 0, 1], radiusMm: 4, lengthMm: 7, hole: true };
    act(() => events().onMatePick(over, { x: 10, y: 10 }));
    act(() => events().onMatePick(under, { x: 20, y: 20 }));
    expect(chip().getByRole('radio', { name: 'Turns about this hole' })).toBeChecked();
    // On the axis, the two hole centres half of 7 mm plus half of 16 mm apart: 11.5 mm, face to face.
    const [x, y, z] = linkAt(linkId);
    expect([x, y]).toEqual([expect.closeTo(before[0] - 5, 3), expect.closeTo(before[1] - 3, 3)]);
    expect(z).toBeCloseTo(before[2] + 20 + 11.5 - 22, 3);
  });

  it('stacks a hole dropped onto a hole end to end, rather than one plate through the other', async () => {
    const { linkId, baseId } = await workspace();
    const before = [...linkAt(linkId)];
    events().onDragStart(linkId);
    const under: Target = { instanceId: baseId, kind: 'round', triangles: [], center: [0, 0, 20], axis: [0, 0, 1], radiusMm: 4, lengthMm: 16, hole: true };
    const over: Target = { instanceId: linkId, kind: 'round', triangles: [], center: [5, 3, 22], axis: [0, 0, 1], radiusMm: 4, lengthMm: 7, hole: true };
    act(() => events().onFreeDrag(linkId, { translation: [0, 0, 0], snap: dropOnto([over], under) }));
    act(() => events().onDragEnd(true, { x: 5, y: 5 }));
    expect(chip().getByRole('radio', { name: 'Turns about this hole' })).toBeChecked();
    const [x, y, z] = linkAt(linkId);
    expect([x, y]).toEqual([expect.closeTo(before[0] - 5, 3), expect.closeTo(before[1] - 3, 3)]);
    expect(z).toBeCloseTo(before[2] + 20 + 11.5 - 22, 3);
  });

  it.each(['picked', 'dropped'])('says when the two holes %s differ in size, and still does after another joint is chosen', async how => {
    const { linkId, baseId } = await workspace([collar('Base', 8), collar('Link', 6)]);
    const holeOf = (id: string) => worldTargets().find(target => target.instanceId === id && target.kind === 'round' && target.hole)!;
    const link = holeOf(linkId), base = holeOf(baseId);
    if (how === 'picked') {
      command('Mate');
      act(() => events().onMatePick(link, { x: 10, y: 10 }));
      act(() => events().onMatePick(base, { x: 20, y: 20 }));
    } else {
      events().onDragStart(linkId);
      act(() => events().onFreeDrag(linkId, { translation: [0, 0, 0], snap: dropOnto([link], base) }));
      act(() => events().onDragEnd(true, { x: 5, y: 5 }));
    }
    const mismatch = /Note: .*hole in Base and .*hole in Link: .*\./;
    expect(screen.getByRole('contentinfo')).toHaveTextContent(/Link turns about the hole in Base/);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(mismatch);
    fireEvent.click(chip().getByRole('radio', { name: 'Turns and slides' }));
    expect(screen.getByRole('contentinfo')).toHaveTextContent(/Link turns and slides on the hole in Base/);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(mismatch);
  });

  it('says it in inches where the project is in US units', async () => {
    const { linkId, baseId } = await workspace([collar('Base', 8), collar('Link', 6)]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Unit system' }), { target: { value: 'us' } });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Unit system' })).toHaveDisplayValue('US customary'));
    const holeOf = (id: string) => worldTargets().find(target => target.instanceId === id && target.kind === 'round' && target.hole)!;
    command('Mate');
    act(() => events().onMatePick(holeOf(linkId), { x: 10, y: 10 }));
    act(() => events().onMatePick(holeOf(baseId), { x: 20, y: 20 }));
    // Link's 6 mm hole is 0.236 in.
    const note = screen.getByRole('contentinfo').textContent!.split('Note: ')[1];
    expect(note).toMatch(/0\.236 in hole in Link/);
    expect(note).not.toContain(' mm');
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
