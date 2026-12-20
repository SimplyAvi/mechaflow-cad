// The Wrist control panel in the workspace: add the sensors, move the wrist, watch the jaws, and take it out again.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import saved from '../../tests/fixtures/documents/gripper.mfassembly.json';
import { memoryProject } from '../test/memoryDirectory';
import { openDocument, saveDocument } from './documentFile';
import type { AssemblyDocument } from './documents';
import PrecisionWorkspace from './PrecisionWorkspace';
import type { SceneEvents } from './SceneController';
import { SavedDocuments } from './savedDocuments';

const spies = vi.hoisted(() => ({ events: null as unknown, setSelected: vi.fn() }));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setSelected = spies.setSelected;
  setJoint() {} setCenterOfMass() {} setGraspPoint() {} setResult() {} setStudyMarks() {} setPoses() {}
  setGhosts() {} setWiring() {} setParts() {} setPicking() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {}
  floorAt() { return null; } setLayout() {} setMeasure() {} aimClient() { return null; } setPinning() {} setPin() {}
  setView() {} setDimensions() {} setSketch() {} setSketchLabels() {} setRevolve() {} setGlyphs() {} setRelations() {}
  setFilter() {} setExploded() {} fit() {} reveal() {} uncover() {} pin() { return () => {}; } dispose() {}
} }));

const commands = () => within(screen.getByRole('toolbar', { name: 'CAD commands' }));
const open = () => fireEvent.click(commands().getByRole('button', { name: 'Wrist control' }));
const panel = () => within(screen.getByRole('complementary', { name: 'Wrist control' }));
const hand = () => panel().getByRole('status');
const moveWrist = (degrees: number) => fireEvent.change(panel().getByRole('slider', { name: /^Wrist angle/ }), { target: { value: String(degrees) } });
const gap = () => panel().getByText(/^Jaws .* apart\.$/).textContent;

async function gripperWorkspace() {
  const memory = memoryProject();
  await new SavedDocuments(memory.directory).save(saveDocument(openDocument(saved).document as AssemblyDocument), null);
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
});
