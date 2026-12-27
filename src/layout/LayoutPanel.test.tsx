// The layout in the workspace, worked from the panel, which is the keyboard path for the view. The
// scene is mocked; dragging in the view is tested with the real controller and in the browser.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import type { SceneEvents } from '../precision/SceneController';
import { sharedView } from '../library/view';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import type { StatedNeed } from '../checks/types';
import { unitsFor } from '../units/units';
import { CableDetail } from './CableDetail';
import { addCable, addLink, addPoint } from './edit';
import type { LayoutView } from './LayoutScene';
import { jointLoads, woundLayout } from './loads';
import { lightArm } from '../test/lightArm';
import { sideAdvice } from './windAdvice';
import type { LayoutSession } from './useLayout';

const camera = vi.hoisted(() => ({ setView: vi.fn() }));
const scene = vi.hoisted(() => ({ events: null as unknown, setLayout: vi.fn() }));
vi.mock('../precision/SceneController', () => ({ SceneController: class {
  setView = camera.setView;
  setLayout = scene.setLayout; setMeasure() {} setHand() {} setHips() {}
  constructor(_canvas: HTMLCanvasElement, events: unknown) { scene.events = events; return new Proxy(this, { get: (target, name) => name in target ? Reflect.get(target, name) : () => undefined }); }
} }));

const panel = () => screen.getByRole('complementary', { name: 'Layout' });
const press = (name: string | RegExp, scope: HTMLElement = panel()) => fireEvent.click(within(scope).getByRole('button', { name }));
const joints = () => within(within(panel()).getByRole('region', { name: 'Joints' })).getAllByRole('listitem').map(item => item.textContent);
const type = (label: string | RegExp, value: string) => {
  const field = within(panel()).getByRole('textbox', { name: label });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: 'Enter' });
};
const undo = () => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name: 'Undo' }));

const layOut = async () => {
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} />);
  await waitFor(() => expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible());
  press('Standard robotics', screen.getByRole('main'));
  press('Lay out a machine', screen.getByRole('main'));
  await screen.findByRole('complementary', { name: 'Layout' });
};

describe('the layout panel', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('adds the arm starter by button, placed with keys or a click, and takes it back with Undo', async () => {
    await layOut();
    const events = () => scene.events as SceneEvents;
    const bar = () => screen.queryByRole('region', { name: 'Placing the Industrial arm starter' });
    const key = (name: string, shiftKey = false) => fireEvent.keyDown(document.body, { key: name, shiftKey });
    const drawn = () => within(panel()).queryByRole('region', { name: 'Joints' });
    const waistAt = () => {
      press(/^Waist/);
      return (within(panel()).getByRole('textbox', { name: /^X \(/ }) as HTMLInputElement).value;
    };

    // Escape lets it go, and nothing is recorded.
    press('Add the Industrial arm starter');
    expect(bar()).toBeVisible();
    key('Escape');
    expect(bar()).not.toBeInTheDocument();
    expect(drawn()).not.toBeInTheDocument();

    // Arrows move it over the floor, and Enter puts it down there.
    press('Add the Industrial arm starter');
    key('ArrowRight');
    key('ArrowRight', true);
    key('Enter');
    expect(bar()).not.toBeInTheDocument();
    expect(joints()).toHaveLength(4);
    expect(joints()[0]).toMatch(/Waist.*No motor/);
    expect(waistAt()).toBe('11');

    // One step takes all of it back.
    undo();
    expect(drawn()).not.toBeInTheDocument();

    // A click on the floor puts it where the click was.
    press('Add the Industrial arm starter');
    act(() => events().onFloorAim!([200, 0, 0]));
    act(() => events().onFloorPick!([300, 0, 0]));
    expect(bar()).not.toBeInTheDocument();
    expect(waistAt()).toBe('300');
  });

  it('draws links, gives each joint its torque and follows a new length', async () => {
    await layOut();
    press('Add a first link');
    press(/^Add link from/);
    expect(joints()).toHaveLength(2);
    const figure = () => joints()[0]!;
    const before = figure();
    expect(before).toMatch(/Joint 1.*N·m.*No motor/);
    type('Length (mm)', '600');
    expect(figure()).not.toBe(before);
    undo();
    await waitFor(() => expect(figure()).toBe(before));
  });

  it('adds the machine up against a target: its mass per metre, an allowance, what is on the arm and the margin', async () => {
    await layOut();
    press('Add a first link');
    const budget = () => within(panel()).getByRole('region', { name: 'Machine mass' });
    const split = (label: string) => [...budget().querySelectorAll('.mass-split > div')].find(row => row.querySelector('dt')!.textContent === label)!.textContent;
    // A link with only its size is a guess from solid PLA, and nothing says what the machine may weigh.
    expect(split('Estimated from size')).toMatch(/Estimated from size\d/);
    expect(budget()).toHaveTextContent('Nothing says what this machine may weigh');
    // A tube weighed by its mass for each metre is a chosen part: 200 mm at 214 g/m.
    type('Per metre (g/m)', '214');
    expect(within(panel()).getByText(/Weighed at 42.8 g for its length/)).toBeVisible();
    expect(split('Chosen parts')).toMatch(/42.8 g/);
    expect(split('On the moving arm')).toMatch(/42.8 g/);
    // A typed mass kept as room for something not chosen is an allowance, and is told apart.
    type('Mass (kg)', '0.4');
    fireEvent.click(within(panel()).getByRole('checkbox', { name: 'An allowance, not a part chosen' }));
    expect(split('Allowance')).toMatch(/400 g/);
    expect(split('Chosen parts')).toMatch(/0 g/);
    // The target is typed, and the margin follows.
    type('Target (kg)', '0.5');
    expect(budget()).toHaveTextContent('100 g to spare');
    expect(budget()).toHaveTextContent('Clear it to go without a target');
    type('Target (kg)', '0.3');
    expect(budget()).toHaveTextContent('100 g over');
    expect(within(budget()).getByRole('img')).toHaveAccessibleName(/400 g of the 300 g target: allowance 400 g/);
    undo();
    await waitFor(() => expect(budget()).toHaveTextContent('100 g to spare'));
  });

  it('shows the machine’s reach whatever is selected, while a point is dragged', async () => {
    await layOut();
    press('Add a first link');
    const reach = () => Number(/Reach, stretched out\s*([\d.]+)\s*mm/.exec(within(panel()).getByRole('region', { name: 'Joints' }).textContent!)![1]);
    const before = reach();
    expect(before).toBeGreaterThan(0);
    const tip = (scene.setLayout.mock.lastCall![0] as LayoutView).points.at(-1)!;
    act(() => (scene.events as Required<SceneEvents>).onLayoutDrag(tip.id, [tip.at[0] + 100, tip.at[1], tip.at[2]]));
    expect(reach()).toBeCloseTo(before + 100, 1);
  });

  it('shows the stored figure, name or ratio again when the typed one is refused', async () => {
    await layOut();
    press('Add a first link');
    const shown = (label: string) => (within(panel()).getByRole('textbox', { name: label }) as HTMLInputElement).value;
    for (const [label, refused] of [['Length (mm)', '0.5'], ['Width (mm)', '0'], ['Name', 'x'.repeat(5000)]] as const) {
      const stored = shown(label);
      type(label, refused);
      expect(shown(label)).toBe(stored);
    }
    press(/^Joint 1/);
    fireEvent.click(within(panel()).getAllByRole('button', { name: /^Mount .* on Joint 1$/ })[0]!);
    const ratio = shown('Gear ratio on Joint 1 (:1)');
    type('Gear ratio on Joint 1 (:1)', '20000');
    expect(shown('Gear ratio on Joint 1 (:1)')).toBe(ratio);
  });

  it('is not worked on in the view while it is not drawn there', async () => {
    await layOut();
    press('Add a first link');
    press(/^Add link from/);
    for (const joint of ['Joint 1', 'Joint 2']) {
      press(new RegExp(`^${joint}`));
      fireEvent.click(within(panel()).getAllByRole('button', { name: new RegExp(`^Mount .* on ${joint}$`) })[0]!);
    }
    press('Link');
    const worked = () => expect(scene.setLayout).toHaveBeenLastCalledWith(expect.objectContaining({ points: expect.any(Array) }), expect.objectContaining({ editable: true, drawing: true }));
    worked();
    const show = within(panel()).getByRole('checkbox', { name: 'Show the layout in the view' });
    fireEvent.click(show);
    expect(scene.setLayout).toHaveBeenLastCalledWith(null, expect.objectContaining({ editable: false, drawing: false }));
    fireEvent.click(show);
    worked();
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name: /^Explode/ }));
    expect(scene.setLayout).toHaveBeenLastCalledWith(null, expect.objectContaining({ editable: false, drawing: false }));
  });

  it('reshapes, rejoints, reorders and deletes anything it drew', async () => {
    await layOut();
    press('Add a first link');
    press(/^Add link from/);
    press(/^Link 1/, within(panel()).getByRole('region', { name: 'Stand-ins' }));
    press('Move Link 2 up');
    const names = () => within(within(panel()).getByRole('region', { name: 'Stand-ins' })).getAllByRole('listitem').map(item => item.textContent);
    expect(names()[0]).toMatch(/^Link 2/);
    // A joint made rigid is no longer a joint; turning again, it is back.
    press(/^Joint 2/);
    fireEvent.change(within(panel()).getByRole('combobox', { name: 'Joint' }), { target: { value: 'rigid' } });
    expect(joints()).toHaveLength(1);
    fireEvent.change(within(panel()).getByRole('combobox', { name: 'Joint' }), { target: { value: 'turns-Z' } });
    expect(joints()).toHaveLength(2);
    press(/^Link 2/, within(panel()).getByRole('region', { name: 'Stand-ins' }));
    press('Delete Link 2');
    expect(names()).toHaveLength(1);
    press('Close layout');
    expect(screen.queryByRole('complementary', { name: 'Layout' })).not.toBeInTheDocument();
  });

  it('keeps one selection, so Delete takes what was picked last', async () => {
    await layOut();
    press('Add a first link');
    press('Turn into part');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Open documents' })).getByRole('button', { name: /^Assembly 1/ }));
    await screen.findByRole('complementary', { name: 'Layout' });
    const standIns = () => within(panel()).getByRole('region', { name: 'Stand-ins' });
    const component = () => within(screen.getByRole('navigation', { name: 'Feature tree' })).getByRole('button', { name: /^Link 1/ });
    expect(standIns()).toHaveTextContent('Part');
    press(/^Link 1/, standIns());
    fireEvent.click(component());
    expect(within(standIns()).getByRole('button', { name: /^Link 1/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(window, { key: 'Delete' });
    expect(screen.queryByRole('navigation', { name: 'Feature tree' })?.textContent ?? '').not.toContain('Link 1');
    // The stand-in stays: it was the part that was deleted.
    expect(within(standIns()).getByRole('button', { name: /^Link 1/ })).toBeVisible();
    expect(standIns()).not.toHaveTextContent('Part');
  });

  it('lets go of what Undo takes away, so nothing is deleted that is not there', async () => {
    await layOut();
    press('Add a first link');
    press(/^Add link from/);
    undo();
    const rows = () => within(within(panel()).getByRole('region', { name: 'Stand-ins' })).getAllByRole('listitem');
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.keyDown(window, { key: 'Delete' });
    expect(rows()).toHaveLength(1);
    expect(document.body).not.toHaveTextContent('Deleted the cable');
  });

  it('mounts a suggested motor on a joint and judges it', async () => {
    await layOut();
    press('Add a first link');
    type('Mass (kg)', '0.5');
    press(/^Joint 1/);
    const mount = within(panel()).getAllByRole('button', { name: /^Mount .* on Joint 1$/ })[0]!;
    camera.setView.mockClear();
    fireEvent.click(mount);
    // The suggestion is mounted with the reduction it was suggested at, so it holds.
    await waitFor(() => expect(joints()[0]).toMatch(/Motor holds/));
    // The first solid on a drawn layout leaves the camera where the user has it.
    expect(camera.setView).not.toHaveBeenCalled();
    const ratio = within(panel()).getByRole('textbox', { name: 'Gear ratio on Joint 1 (:1)' }) as HTMLInputElement;
    const geared = ratio.value;
    fireEvent.change(ratio, { target: { value: '1' } });
    fireEvent.keyDown(ratio, { key: 'Enter' });
    if (geared !== '1') expect(joints()[0]).toMatch(/Motor short/);
  });

  it('sets up a tension cable: chosen from the library, judged, and tensioned to hold a joint', async () => {
    await layOut();
    press('Add a first link');
    // A mass whose tension rounds down to the figure shown and up to the next one, were the two rounded apart.
    type('Mass (kg)', '1.01');
    press('Add anchor point');
    type('Z (mm)', '600');
    press(/^Cable$/);
    // By keyboard, the points are picked in the panel.
    press('Run through Point 3');
    press('Run through Point 2');
    press('Finish cable');
    const strength = () => within(panel()).getByRole('status', { name: 'Cable 1 strength' });
    expect(strength()).toHaveTextContent(/Not checked.*No breaking strength is known/);
    fireEvent.change(within(panel()).getByRole('combobox', { name: 'Cable, from Standard parts' }), { target: { value: 'cable-ss-7x19-3-32' } });
    expect((within(panel()).getByRole('textbox', { name: 'Diameter (mm)' }) as HTMLInputElement).value).toBe('2.38');
    expect(strength()).toHaveTextContent('Pass');
    expect(within(panel()).getByRole('region', { name: 'Stand-ins' })).toBeVisible();
    // The tension that holds the joint is offered, and using it is one Undo step.
    const crossed = () => within(panel()).getByRole('region', { name: 'Joints Cable 1 crosses' });
    expect(crossed()).toHaveTextContent(/Holding it with no motor, as drawn with 25 lb in the hand and the person's arm, takes [\d.]+ N/);
    const tension = () => (within(panel()).getByRole('textbox', { name: 'Tension (N)' }) as HTMLInputElement).value;
    const before = tension();
    // The tension offered is one figure, in the sentence, on the button and once set.
    const offered = /takes ([\d.]+) N\./.exec(crossed().textContent!)![1]!;
    expect(within(crossed()).getByRole('button', { name: /^Set Cable 1 to/ })).toHaveTextContent(`Use ${offered} N`);
    press(/^Set Cable 1 to .* to hold Joint 1 as drawn with 25 lb in the hand and the person's arm$/, crossed());
    expect(tension()).not.toBe(before);
    expect(tension()).toBe(offered);
    undo();
    await waitFor(() => expect(tension()).toBe(before));
    // Far past what 3/32 in rope holds, the cable and its row in the list say so.
    type('Tension (N)', '5000');
    expect(strength()).toHaveTextContent('Fail');
    expect(within(panel()).getByRole('region', { name: 'Stand-ins' }).parentElement).toHaveTextContent(/Cable 1.*Fails/);
    // What an anchor holds is typed at the anchor, and Delete takes the cable away.
    const anchor = within(panel()).getByRole('group', { name: 'Point 2' }), holds = within(anchor).getByRole('textbox', { name: 'Holds (N)' });
    fireEvent.change(holds, { target: { value: '10' } });
    fireEvent.keyDown(holds, { key: 'Enter' });
    expect(strength()).toHaveTextContent('Point 2, anchor');
    press('Delete Cable 1', within(panel()).getByRole('region', { name: 'Cable 1' }));
    expect(within(panel()).queryByRole('status', { name: 'Cable 1 strength' })).toBeNull();
  });

  it('clears a figure of the cable that was typed or chosen', async () => {
    await layOut();
    press('Add a first link');
    press(/^Cable$/);
    press('Run through Point 2');
    press('Run through Joint 1');
    press('Finish cable');
    const shown = (label: string) => (within(panel()).getByRole('textbox', { name: label }) as HTMLInputElement).value;
    const made = () => within(panel()).getByRole('combobox', { name: 'Cable, from Standard parts' }) as HTMLSelectElement;
    for (const label of ['Diameter (mm)', 'Breaking (N)']) {
      type(label, '3');
      expect(shown(label)).toBe('3');
      expect(made().value).toBe('own');
      type(label, '');
      expect(shown(label)).toBe('');
      expect(made().value).toBe('');
    }
    fireEvent.change(made(), { target: { value: 'cable-ss-7x19-3-32' } });
    const diameter = shown('Diameter (mm)');
    type('Breaking (N)', '');
    expect(shown('Breaking (N)')).toBe('');
    expect(shown('Diameter (mm)')).toBe(diameter);
    expect(made().value).toBe('cable-ss-7x19-3-32');
    expect(within(panel()).getByRole('status', { name: 'Cable 1 strength' })).toHaveTextContent('No breaking strength is known');
  });

  it('does not call a cable held outright while its pulley sizes are unchecked', async () => {
    await layOut();
    press('Add a first link');
    press('Add anchor point');
    type('Z (mm)', '600');
    press(/^Cable$/);
    for (const name of ['Point 3', 'Point 2', 'Joint 1']) press(`Run through ${name}`);
    press('Finish cable');
    fireEvent.change(within(panel()).getByRole('combobox', { name: 'Cable, from Standard parts' }), { target: { value: 'cable-ss-7x19-3-32' } });
    const row = () => within(within(panel()).getByRole('region', { name: 'Cables' })).getByRole('listitem');
    const across = within(within(panel()).getByRole('group', { name: 'Point 2' })).getByRole('textbox', { name: 'Across (mm)' });
    fireEvent.change(across, { target: { value: '10' } });
    fireEvent.keyDown(across, { key: 'Enter' });
    expect(row()).toHaveTextContent('Fails');
    type('Diameter (mm)', '');
    expect(row()).toHaveTextContent('Holds - read first');
    expect(within(panel()).getByRole('status', { name: 'Cable 1 strength' })).toHaveTextContent(/Pass - read first.*No diameter is given for the cable/);
  });

  it('says the holding tension is for the payload carried, where there is one', () => {
    const arm = addLink(newAssembly('Machine'), { atMm: [0, 0, 100] }, { atMm: [300, 0, 100] });
    const post = addPoint(arm.assembly, [0, 0, 400], { fixed: true });
    const cabled = addCable(post.assembly, [post.pointId, arm.toId], 1).assembly;
    const assembly = { ...cabled, brief: { statement: '', templateId: 'hand-robot', requirements: [] } };
    const layout = assembly.layout!;
    const crossed = (needs: Map<string, StatedNeed>, drawn: AssemblyDocument = assembly) => {
      const loads = jointLoads(drawn, { needs, rebuilt: () => null, library: sharedView, safetyFactor: 1 });
      const shown = render(<CableDetail cable={layout.cables[0]!} session={{ layout, loads, advice: [], tensioned: null, safetyFactor: 1, change: vi.fn(), remove: vi.fn() } as unknown as LayoutSession} units={unitsFor('metric')} locked={false} />);
      const text = screen.getByRole('region', { name: 'Joints Cable 1 crosses' }).textContent;
      const button = screen.getByRole('button', { name: /^Set Cable 1 to/ }).getAttribute('aria-label');
      shown.unmount();
      return { text, button };
    };
    const carrying = crossed(new Map([['payload', { id: 'payload', value: 0.5, unit: 'kg' } as unknown as StatedNeed]]));
    expect(carrying.text).toMatch(/Holding it with no motor, as drawn with its payload, takes .* In any other pose, or without the payload, the motor makes up/);
    expect(carrying.button).toMatch(/to hold Joint 1 as drawn with its payload$/);
    const empty = crossed(new Map());
    expect(empty.text).not.toContain('payload');
    expect(empty.button).toMatch(/to hold Joint 1 as drawn$/);
    // For an arm the tension is for a person lifting, whatever payload is stated, and so is what the cables take off.
    const lifting = crossed(new Map([['payload', { id: 'payload', value: 0.5, unit: 'kg' } as unknown as StatedNeed]]), { ...assembly, brief: { statement: '', templateId: null, requirements: [] } });
    expect(lifting.button).toMatch(/to hold Joint 1 as drawn with 25 lb in the hand and the person's arm$/);
    expect(lifting.text).toContain('or without that load, the motor makes up');
    expect(lifting.text).not.toContain('payload');
  });

  it('winds a cable from a motor: the tension follows the load, and a cable on the wrong side says so and is flipped with a button', () => {
    const context = { needs: new Map<string, StatedNeed>(), rebuilt: () => null, library: sharedView, safetyFactor: 2 };
    const drawn = lightArm({ over: false });
    const change = vi.fn();
    const shown = (assembly: AssemblyDocument) => {
      const layout = assembly.layout!, loads = jointLoads(assembly, context);
      return render(<CableDetail cable={layout.cables[0]!} units={unitsFor('metric')} locked={false}
        session={{ layout, loads, tensioned: woundLayout(layout, loads), advice: sideAdvice(assembly, context, loads), safetyFactor: 2, change, remove: vi.fn() } as unknown as LayoutSession} />);
    };
    shown(drawn.assembly);
    const winding = screen.getByRole('region', { name: 'Motor that winds Elbow cable' });
    // The motor and drum are chosen, the tension is the motor's and cannot be typed, and the stage is said.
    expect(within(winding).getByRole('combobox', { name: 'Motor of' })).toHaveValue(drawn.elbow);
    expect(within(winding).getByRole('textbox', { name: 'Drum diameter (mm)' })).toHaveValue('50');
    expect(screen.getByRole('textbox', { name: /^Tension, most the motor pulls/ })).toBeDisabled();
    expect(winding).toHaveTextContent(/Holding 25 lb in the hand and the person's arm takes 8\d\d N at the drum, and at most 9\d\d N speeding it up/);
    expect(winding).toHaveTextContent('the cable steps the motor up 2:1, with 94.1% of the tension passed on by its pulleys');
    // Under the shoulder pulley it raises the shoulder to 137 N·m; over, 48.9.
    expect(within(screen.getByRole('status', { name: 'Elbow cable strength' })).getByText('Pass - read first')).toBeVisible();
    const wrong = within(winding).getByRole('list', { name: 'Where Elbow cable passes the wrong side' });
    expect(wrong).toHaveTextContent('Elbow cable passes under Shoulder and adds to what Shoulder needs: 137 N·m. Passing over it would need 48.9 N·m.');
    fireEvent.click(within(wrong).getByRole('button', { name: 'Pass over Shoulder' }));
    expect(change).toHaveBeenCalledTimes(1);
    const flipped = change.mock.calls[0]![0](drawn.assembly) as AssemblyDocument;
    expect(flipped.layout!.cables[0]!.fittings!.find(fitting => fitting.pointId === drawn.shoulder)!.otherSide).toBe(true);
    expect(change.mock.calls[0]![1]).toBe('Flip cable side');
    cleanup();
    // Passing over, nothing is wrong, and the cable can be let go of the motor.
    shown(flipped);
    expect(screen.queryByRole('list', { name: 'Where Elbow cable passes the wrong side' })).toBeNull();
    expect(within(screen.getByRole('status', { name: 'Elbow cable strength' })).getByText('Pass')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Motor of' }), { target: { value: '' } });
    expect(change.mock.calls.at(-1)![1]).toBe('Wind cable');
    expect((change.mock.calls.at(-1)![0](flipped) as AssemblyDocument).layout!.cables[0]!.drive).toBeUndefined();
  });

  it('says what the holding tension leaves out while something carried has no mass', async () => {
    await layOut();
    press('Add a first link');
    const tip = (scene.setLayout.mock.lastCall![0] as LayoutView).points.at(-1)!;
    press('Envelope');
    act(() => (scene.events as Required<SceneEvents>).onLayoutClick({ pointId: tip.id, lineId: null, atMm: tip.at }));
    press('Add anchor point');
    type('Z (mm)', '600');
    press(/^Cable$/);
    press('Run through Point 3');
    press('Run through Point 2');
    press('Finish cable');
    const crossed = () => within(panel()).getByRole('region', { name: 'Joints Cable 1 crosses' });
    expect(crossed()).toHaveTextContent('This counts only what has been weighed. Left out, no mass yet: Box 1.');
    expect(within(crossed()).getByRole('button', { name: /^Set Cable 1 to .* to hold what is weighed on Joint 1 as drawn with 25 lb in the hand and the person's arm$/ })).toBeVisible();
    press(/^Box 1/, within(panel()).getByRole('region', { name: 'Stand-ins' }));
    type('Mass (kg)', '1');
    press(/^Cable 1/, within(panel()).getByRole('region', { name: 'Cables' }));
    expect(crossed()).not.toHaveTextContent('Left out');
  });

  it('turns a link into a part that keeps the link’s length', async () => {
    await layOut();
    press('Add a first link');
    fireEvent.change(within(panel()).getByRole('combobox', { name: 'Made of' }), { target: { value: 'mat-aluminum-6061-t6' } });
    const aluminium = (within(panel()).getByRole('combobox', { name: 'Made of' }) as HTMLSelectElement).selectedOptions[0]!.textContent!;
    press('Turn into part');
    const tabs = screen.getByRole('navigation', { name: 'Open documents' });
    await waitFor(() => expect(tabs).toHaveTextContent('Link 1'));
    // The part starts in the link's material, and is then made of something else on the part.
    const material = await screen.findByRole('combobox', { name: 'Material' }) as HTMLSelectElement;
    expect(material.value).toBe('mat-aluminum-6061-t6');
    fireEvent.change(material, { target: { value: 'mat-petg-generic' } });
    const petg = material.selectedOptions[0]!.textContent!;
    fireEvent.click(within(tabs).getByRole('button', { name: /^Assembly 1/ }));
    await screen.findByRole('complementary', { name: 'Layout' });
    press(/^Link 1/, within(panel()).getByRole('region', { name: 'Stand-ins' }));
    type('Length (mm)', '300');
    expect(within(panel()).getByRole('button', { name: 'Open part' })).toBeVisible();
    // Its part is a printed bar, so it cannot be made a tube.
    expect(within(panel()).getByRole('combobox', { name: 'Section' })).toBeDisabled();
    expect(within(panel()).queryByRole('combobox', { name: 'Made of' })).not.toBeInTheDocument();
    expect(panel()).toHaveTextContent(`Made of ${petg}, as set on its part`);
    expect(panel()).not.toHaveTextContent(`Made of ${aluminium}`);
    // A mass stated for the link still sets what the joint needs, and the panel says for how long.
    type('Mass (kg)', '2');
    const atTwo = joints()[0];
    expect(panel()).toHaveTextContent('until the part has a measured weight');
    type('Mass (kg)', '5');
    expect(joints()[0]).not.toBe(atTwo);
  });
  it('makes a link a tube of a material, judges it and finds the lightest wall that holds', async () => {
    await layOut();
    press('Add a first link');
    type('Length (mm)', '500');
    const link = () => within(panel()).getByRole('region', { name: 'Link 1' });
    const figure = () => within(panel()).getByRole('button', { name: /^Joint 1/ }).textContent;
    const barFigure = figure();
    // A tube is bought, so it has nothing to turn into a part, and its section replaces the bar's width and thickness.
    fireEvent.change(within(link()).getByRole('combobox', { name: 'Section' }), { target: { value: 'tube' } });
    expect(within(link()).queryByRole('textbox', { name: /^Width/ })).not.toBeInTheDocument();
    expect(within(link()).getByRole('button', { name: 'Turn into part' })).toBeDisabled();
    fireEvent.change(within(link()).getByRole('combobox', { name: 'Made of' }), { target: { value: 'mat-aluminum-6061-t6' } });
    expect(figure()).not.toBe(barFigure);
    type('Wall (mm)', '5');
    const strength = () => within(panel()).getByRole('region', { name: 'Strength of Link 1' });
    expect(strength()).toHaveTextContent(/holds:|too weak:|stands upright|Left out/);
    // The search puts nothing in the drawing until it is used, and then says what the wall saves.
    press('Lightest wall', strength());
    expect(strength()).toHaveTextContent(/Thinnest wall that holds: .* saves/);
    const wallNow = (within(link()).getByRole('textbox', { name: 'Wall (mm)' }) as HTMLInputElement).value;
    expect(wallNow).toBe('5');
    press(/^Use /, strength());
    expect((within(link()).getByRole('textbox', { name: 'Wall (mm)' }) as HTMLInputElement).value).not.toBe('5');
    // One Undo takes the wall back.
    undo();
    expect((within(link()).getByRole('textbox', { name: 'Wall (mm)' }) as HTMLInputElement).value).toBe('5');
    // With a mass stated, the joints count that, so the search says the saving does not reach them.
    type('Mass (kg)', '1');
    press('Lightest wall', strength());
    expect(strength()).toHaveTextContent("so this does not change the machine's weight");
    fireEvent.change(within(link()).getByRole('combobox', { name: 'Section' }), { target: { value: 'bar' } });
    expect(within(link()).queryByRole('region', { name: 'Strength of Link 1' })).not.toBeInTheDocument();
  });
});
