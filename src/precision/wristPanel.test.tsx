// The Wrist control panel in the workspace: add the sensors, move the wrist, watch the jaws, and take it out again.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import saved from '../../tests/fixtures/documents/gripper.mfassembly.json';
import { memoryProject } from '../test/memoryDirectory';
import { openDocument, saveDocument } from './documentFile';
import type { AssemblyDocument } from './documents';
import type { SolidPart } from './model';
import { driveMates } from './mates';
import PrecisionWorkspace from './PrecisionWorkspace';
import type { SceneEvents } from './SceneController';
import { SavedDocuments } from './savedDocuments';
import { dropOnto, type Target } from './snap';

const spies = vi.hoisted(() => ({ events: null as unknown, setSelected: vi.fn(), drawn: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setSelected = spies.setSelected;
  setJoint() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses = spies.drawn;
  setGhosts() {} setWiring() {} setParts = spies.drawn; setPicking() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {}
  floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {}
  setView() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {}
  setFilter() {} setExploded() {} fit() {} reveal() {} uncover() {} pin() { return () => {}; } dispose() {}
} }));

const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const open = () => fireEvent.click(commands().getByRole('button', { name: 'Wrist control' }));
const panel = () => within(screen.getByRole('complementary', { name: 'Wrist control' }));
const hand = () => panel().getByRole('status');
const moveWrist = (degrees: number) => fireEvent.change(panel().getByRole('slider', { name: /^Wrist angle/ }), { target: { value: String(degrees) } });
const gap = () => panel().getByText(/^Jaws .* apart\.$/).textContent;

const fixture = () => openDocument(saved).document as AssemblyDocument;
/** The gripper with its pinion turned: 0 closed, a quarter turn open. */
const turned = (rz: number, design = fixture()) => {
  return driveMates(design, { [design.mates.find(mate => mate.name === 'Revolute 1')!.id]: { rz } });
};
const [SHUT, HALF, WIDE] = [0, Math.PI / 4, Math.PI / 2];
const leftJaw = (of: AssemblyDocument) => of.instances.find(instance => instance.name === 'Left jaw')!;
/** The view draws the left jaw where this turn of the pinion puts it. */
const expectJawDrawn = (rz: number) => {
  const { id, positionMm } = leftJaw(turned(rz));
  const drawn = (spies.drawn.mock.lastCall![0] as SolidPart[]).find(part => part.id === id)!.position;
  positionMm.forEach((value, axis) => expect(drawn[axis]).toBeCloseTo(value));
};
/** Long enough for the jaws to cross their travel, had anything told them to. */
const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 800)));

async function gripperWorkspace(design = fixture()) {
  const memory = memoryProject();
  await new SavedDocuments(memory.directory).save(saveDocument(design), null);
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await screen.findByRole('button', { name: /^Switch project/ });
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  fireEvent.click(commands().getByRole('button', { name: 'Open…' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: /^Gripper/ }));
}

describe('wrist control in the workspace', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });

  it('adds the two sensors, then opens and closes the gripper as the wrist goes up and down', async () => {
    await gripperWorkspace();
    open();
    expect(panel().getByText(/wrist up opens the hand, wrist down closes it/)).toBeInTheDocument();
    fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
    expect(panel().getByRole('button', { name: 'Hand sensor' })).toBeInTheDocument();
    expect(panel().getByRole('button', { name: 'Forearm sensor' })).toBeInTheDocument();
    expect(panel().getByText('Wrist up 20° or more, held 0.5 s:')).toBeInTheDocument();
    expect(panel().getByText(/Not wired yet/)).toBeInTheDocument();
    expect(hand()).toHaveTextContent('Hand closed');
    const shut = gap();

    moveWrist(40);
    // Not at once: the wrist has to stay there.
    expect(hand()).toHaveTextContent('Hand closed');
    await waitFor(() => expect(hand()).toHaveTextContent('Hand open'), { timeout: 3000 });
    await waitFor(() => expect(gap()).not.toBe(shut));
    moveWrist(5);
    expect(panel().getByText('In between: the hand stays open.')).toBeInTheDocument();
    moveWrist(-40);
    await waitFor(() => expect(hand()).toHaveTextContent('Hand closed'));
    await waitFor(() => expect(gap()).toBe(shut));
  });

  it('stays open when a sensor is picked up in the view, and holds the jaws it is moving', async () => {
    await gripperWorkspace();
    open();
    fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
    const made = openDocument(saved).document as AssemblyDocument;
    const jaw = made.instances.find(instance => instance.name === 'Left jaw')!.id;
    const view = spies.events as Required<SceneEvents>;
    fireEvent.click(panel().getByRole('button', { name: 'Hand sensor' }));
    // The jaws are the wrist's to move; a sensor, which nothing holds, can still be picked up.
    expect(view.onDragHover(jaw)).toBe(false);
    expect(view.onDragStart(jaw)).toBeNull();
    fireEvent.click(panel().getByRole('button', { name: 'Hand sensor' }));
    const sensor = spies.setSelected.mock.lastCall![0] as string;
    let taken: unknown;
    act(() => { taken = view.onDragStart(sensor); });
    expect(taken).not.toBeNull();
    expect(panel().getByRole('button', { name: 'Hand sensor' })).toBeInTheDocument();
  });

  it('keeps the thresholds it is given, refuses one out of range and lets go of the gripper on Escape', async () => {
    await gripperWorkspace();
    open();
    fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
    const opens = () => panel().getByRole('textbox', { name: 'Opens at, degrees up' });
    fireEvent.change(opens(), { target: { value: '90' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save thresholds' }));
    expect(panel().getByRole('alert')).toHaveTextContent('from 5 to 60');
    fireEvent.change(opens(), { target: { value: '35' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save thresholds' }));
    expect(panel().getByText('Wrist up 35° or more, held 0.5 s:')).toBeInTheDocument();

    // A fraction is shown as it was saved, and saving another setting does not change it.
    const hold = () => panel().getByRole('textbox', { name: 'Hold before opening, s' });
    fireEvent.change(opens(), { target: { value: '22.5' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save thresholds' }));
    expect(opens()).toHaveValue('22.5');
    fireEvent.change(hold(), { target: { value: '0.25' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save thresholds' }));
    expect(panel().getByText('Wrist up 22.5° or more, held 0.25 s:')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Wrist control' })).not.toBeInTheDocument();
    open();
    expect(opens()).toHaveValue('22.5');
    fireEvent.click(panel().getByRole('button', { name: 'Remove wrist control and its sensors' }));
    expect(panel().getByRole('button', { name: 'Add wrist control' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Hand sensor/ })).not.toBeInTheDocument();
  });

  it('keeps the jaws where the wrist has them while a sensor is dragged', async () => {
    await gripperWorkspace();
    open();
    fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
    moveWrist(40);
    await waitFor(() => expectJawDrawn(WIDE), { timeout: 3000 });
    fireEvent.click(panel().getByRole('button', { name: 'Hand sensor' }));
    const sensor = spies.setSelected.mock.lastCall![0] as string;
    const view = spies.events as Required<SceneEvents>;
    act(() => { view.onDragStart(sensor); });
    act(() => { view.onFreeDrag(sensor, { translation: [10, 0, 0], snap: null }); });
    expect(hand()).toHaveTextContent('Hand open');
    expectJawDrawn(WIDE);
    act(() => { view.onDragEnd(true); });
    expectJawDrawn(WIDE);
    // Only the sensor was moved: the design keeps the jaws it was saved with.
    fireEvent.click(panel().getByRole('button', { name: 'Close wrist control' }));
    expectJawDrawn(SHUT);
  });

  it.each([[40, WIDE, false], [0, SHUT, true]] as const)(
    'with the wrist at %i°, joins a part dropped on a jaw only where the design has that jaw', async (angle, turn, joins) => {
      await gripperWorkspace();
      open();
      fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
      fireEvent.click(panel().getByRole('button', { name: 'Hand sensor' }));
      const sensor = spies.setSelected.mock.lastCall![0] as string;
      const drawn = (id: string) => (spies.drawn.mock.lastCall![0] as SolidPart[]).find(part => part.id === id)!.position;
      const from = [...drawn(sensor)];
      moveWrist(angle);
      await waitFor(() => expectJawDrawn(turn), { timeout: 3000 });
      const { id: jaw } = leftJaw(fixture()), [x, y, z] = drawn(jaw);
      const face = (instanceId: string, center: readonly [number, number, number], up: 1 | -1): Target => ({
        instanceId, kind: 'face', triangles: [], center: [...center], normal: [0, 0, up], u: [1, 0, 0], v: [0, 1, 0], halfU: 5, halfV: 5, areaMm2: 100,
      });
      const view = spies.events as Required<SceneEvents>;
      act(() => { view.onDragStart(sensor); });
      let marks: boolean | undefined;
      act(() => { marks = view.onFreeDrag(sensor, { translation: [10, 0, 0], snap: dropOnto([face(sensor, [from[0] + 10, from[1], from[2]], -1)], face(jaw, [x, y, z + 10], 1)) }); });
      expect(marks).toBe(joins);
      expectJawDrawn(turn);
      if (!joins) expect(drawn(sensor)).toEqual([from[0] + 10, from[1], from[2]].map(value => expect.closeTo(value)));
      act(() => { view.onDragEnd(true, { x: 5, y: 5 }); });
      expectJawDrawn(turn);
      expect(/Hand sensor rests on Left jaw/.test(screen.getByRole('contentinfo').textContent!)).toBe(joins);
      const offJaw = drawn(sensor).map((value, axis) => value - drawn(jaw)[axis]);
      fireEvent.click(panel().getByRole('button', { name: 'Close wrist control' }));
      expectJawDrawn(SHUT);
      if (joins) expect(drawn(sensor).map((value, axis) => value - drawn(jaw)[axis])).toEqual(offJaw.map(value => expect.closeTo(value)));
      else expect(drawn(sensor)).toEqual([from[0] + 10, from[1], from[2]].map(value => expect.closeTo(value)));
    });

  it.each([[40, 'open', WIDE], [-40, 'closed', SHUT]] as const)(
    'leaves a part-way-open gripper as saved until the wrist crosses a threshold: %i° says %s', async (angle, then, turn) => {
      await gripperWorkspace(turned(HALF));
      open();
      fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
      fireEvent.click(panel().getByRole('button', { name: 'Close wrist control' }));
      open();
      await settle();
      expect(hand()).toHaveTextContent('Hand part open');
      expectJawDrawn(HALF);
      moveWrist(5);
      await settle();
      expect(panel().getByText('In between: the hand stays part open.')).toBeInTheDocument();
      expectJawDrawn(HALF);
      moveWrist(angle);
      await waitFor(() => expect(hand()).toHaveTextContent(`Hand ${then}`), { timeout: 3000 });
      await waitFor(() => expectJawDrawn(turn));
    });

  const limitTo = (degrees: number) => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Rotation limit minimum' }), { target: { value: '0' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Rotation limit maximum' }), { target: { value: String(degrees) } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply limits' }));
  };

  it('follows the design until the wrist asks for something', async () => {
    const limitless = fixture();
    limitless.mates.find(mate => mate.name === 'Revolute 1')!.limits = null;
    await gripperWorkspace(turned(HALF, limitless));
    fireEvent.click(screen.getByRole('button', { name: /^Revolute 1/ }));
    open();
    fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
    expect(panel().getByText(/The pinion has no limits/)).toBeInTheDocument();
    limitTo(90);
    await settle();
    expect(hand()).toHaveTextContent('Hand part open');
    expectJawDrawn(HALF);
    // The same turn is now the end of the range.
    limitTo(45);
    await settle();
    expect(hand()).toHaveTextContent('Hand open');
    expectJawDrawn(HALF);
  });

  it('keeps what the wrist asked for when the range changes', async () => {
    await gripperWorkspace(turned(HALF));
    fireEvent.click(screen.getByRole('button', { name: /^Revolute 1/ }));
    open();
    fireEvent.click(panel().getByRole('button', { name: 'Add wrist control' }));
    moveWrist(-40);
    await waitFor(() => expectJawDrawn(SHUT));
    moveWrist(0);
    limitTo(60);
    await settle();
    expect(hand()).toHaveTextContent('Hand closed');
    expectJawDrawn(SHUT);
  });
});
