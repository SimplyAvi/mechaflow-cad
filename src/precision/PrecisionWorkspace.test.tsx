import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { placeInHand } from '../test/placing';
import { items } from '../library/catalog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import { partFromPrimitive } from './documentAdapter';
import { saveDocument } from './documentFile';
import { newAssembly } from './documents';
import PrecisionWorkspace from './PrecisionWorkspace';
import { sampleAssembly } from './sampleAssembly';
import { SavedDocuments } from './savedDocuments';
import type { SceneEvents } from './SceneController';

const spies = vi.hoisted(() => ({
  fail: false, events: null as unknown,
  setParts: vi.fn(), setView: vi.fn(), fit: vi.fn(), setSelected: vi.fn(), setDimensions: vi.fn(), setSketch: vi.fn(), setSketchLabels: vi.fn(), setRevolve: vi.fn(), setGlyphs: vi.fn(), setRelations: vi.fn(), setPicking: vi.fn(), setExploded: vi.fn(), dispose: vi.fn(), setPoses: vi.fn(), setJoint: vi.fn(), setCenterOfMass: vi.fn(), setGraspPoint: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) {
    if (spies.fail) throw Error('Error creating WebGL context.');
    spies.events = events;
  }
  setGhosts() {}
  pin() { return () => {}; }
  setWiring() {}
  setParts = spies.setParts;
  setView = spies.setView;
  fit = spies.fit;
  reveal() {}
  setSelected = spies.setSelected;
  setDimensions = spies.setDimensions;
  setSketch = spies.setSketch;
  setFilter() {}
  setSketchLabels = spies.setSketchLabels;
    setRevolve = spies.setRevolve;
  setGlyphs = spies.setGlyphs;
  setRelations = spies.setRelations;
  setPicking = spies.setPicking;
  setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; }
  setPinning() {} setPin() {}
  setExploded = spies.setExploded;
  setPoses = spies.setPoses;
  setJoint = spies.setJoint;
  setCenterOfMass = spies.setCenterOfMass;
  setGraspPoint = spies.setGraspPoint;
  setResult() {}
  setStudyMarks() {}
  dispose = spies.dispose;
} }));

const events = () => spies.events as SceneEvents;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
// Ribbon and empty state both offer "New part"; the ribbon is always there.
const ribbon = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Document' })).getByRole('button', { name }));
const ribbonTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const tabs = () => within(screen.getByRole('navigation', { name: 'Open documents' }));
const card = () => screen.getByRole('region', { name: 'Active document' });
const tree = () => within(screen.getByRole('navigation', { name: 'Feature tree' }));
const unavailable = (name: string) => expect(screen.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
const rename = (value: string) => {
  const input = screen.getByLabelText('Document name');
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const lastParts = () => spies.setParts.mock.lastCall![0];

/** A project that outlives a workspace, as browser storage outlives a reload. */
const project = () => {
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  const mount = async () => {
    const view = render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
    await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
    return view;
  };
  return { ...memory, openWorkspace, mount, documents: new SavedDocuments(memory.workspace.project('projects/my-project')) };
};

describe('3D workspace (renderer covered by SceneController tests)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    spies.fail = false;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('starts with no document and honest, disabled tools', async () => {
    await project().mount();
    expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible();
    // Commands with nothing to act on are left out, not greyed, and so are the tabs that held only those.
    for (const name of ['Save', 'Download', 'Undo', 'Redo', 'Fit', 'Extrude', 'Cut', '2D drawing', 'Part tree', 'Checks', 'New sketch']) {
      expect(screen.queryByRole('button', { name }), name).not.toBeInTheDocument();
    }
    expect(screen.getAllByRole('tab', { name: /^(Features|Sketch|Analyze)$/ }).map(tab => tab.textContent)).toEqual(['Analyze']);
    expect(screen.queryByRole('combobox', { name: 'Display units' })).not.toBeInTheDocument();
    const commands = within(screen.getByRole('toolbar', { name: 'CAD commands' }));
    for (const name of ['New design…', 'New part', 'New assembly', 'Open…', 'Propose…', 'Standard parts', 'Sourcing', 'Report']) {
      expect(commands.getByRole('button', { name }), name).not.toHaveAttribute('aria-disabled');
    }
    expect(tree().getByText('Open or create a document to see its tree.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Classic cockpit' })).toHaveAttribute('href', '/?workspace=cockpit');
  });

  it('starts a blank design from what you are building and keeps its requirements', async () => {
    const store = project();
    const view = await store.mount();
    const say = (scope: HTMLElement, sentence: string) => {
      fireEvent.change(within(scope).getByRole('textbox', { name: 'What are you building?' }), { target: { value: sentence } });
      fireEvent.click(within(scope).getByRole('button', { name: 'Continue' }));
    };
    say(screen.getByRole('region', { name: 'Start a design' }), 'A three-finger gripper with 60 N grip');
    fireEvent.click(screen.getByRole('button', { name: 'Create blank design' }));
    expect(card()).toHaveTextContent('Assembly');
    expect(screen.getByLabelText('Document name')).toHaveValue('Robot gripper');
    const requirements = () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Requirements' }));
      return screen.getByRole('region', { name: 'Requirements' });
    };
    expect(requirements()).toHaveTextContent(/Fingers.*You said\s*3/);
    expect(requirements()).toHaveTextContent(/Grip force.*You said.*60 N/);
    click('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    view.unmount();
    await store.mount();
    expect(requirements()).toHaveTextContent(/Grip force.*60 N/);

    // A second design comes from the ribbon; Escape steps back without creating it.
    ribbon('New design…');
    const dialog = screen.getByRole('dialog', { name: 'New design' });
    say(dialog, 'A robot gripper');
    fireEvent.keyDown(within(dialog).getByRole('group', { name: 'What kind of hand?' }), { key: 'Escape' });
    expect(within(dialog).queryByRole('group', { name: 'What kind of hand?' })).not.toBeInTheDocument();
    say(dialog, 'A robot gripper');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create blank design' }));
    expect(screen.getByLabelText('Document name')).toHaveValue('Robot gripper 1');
  });

  it('creates a part, saves it and restores it in a new workspace', async () => {
    const store = project(), first = await store.mount();
    ribbon('New part');
    expect(screen.getByRole('heading', { name: 'This part has no solid yet' })).toBeVisible();
    expect(card()).toHaveTextContent('Isolated part · revision 1');
    expect(card()).toHaveTextContent('Not saved yet');
    rename('Bracket');
    click('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    expect(card()).not.toHaveTextContent('Not saved');
    expect((await store.documents.open())!.file.document).toMatchObject({ name: 'Bracket', kind: 'part', revision: 1 });
    first.unmount();

    await store.mount();
    expect(screen.getByLabelText('Document name')).toHaveValue('Bracket');
    expect(card()).toHaveTextContent('Saved');
    expect(screen.getByText('Reopened Bracket from this project.')).toBeVisible();
  });

  it('tracks unsaved changes and advances the revision once per saved edit', async () => {
    const store = project();
    await store.mount();
    ribbon('New part');
    click('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    rename('Plate');
    expect(card()).toHaveTextContent('Unsaved changes');
    expect(tabs().getByRole('button', { name: 'Plate, Part, unsaved changes' })).toHaveAttribute('aria-current', 'page');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    await waitFor(() => expect(card()).toHaveTextContent('revision 2'));
    expect(card()).toHaveTextContent('Saved');
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });

  it('shows only the active document and keeps the camera through rename and save', async () => {
    await project().mount();
    ribbon('New part');
    ribbon('Open…');
    click('Sample assembly');
    expect(lastParts()).toHaveLength(12);
    expect(spies.setView).toHaveBeenLastCalledWith('isometric');
    spies.setParts.mockClear();
    rename('Slide');
    click('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    expect(spies.setParts).not.toHaveBeenCalled();
    fireEvent.click(tabs().getByRole('button', { name: /^Part 1,/ }));
    expect(lastParts()).toEqual([]);
    expect(tree().queryByRole('button', { name: /Base plate/ })).not.toBeInTheDocument();
  });

  it('selects and measures a solid of the sample, explodes and releases the scene', async () => {
    const { unmount } = await project().mount();
    click('Sample assembly');
    expect(screen.getByLabelText('3D viewport')).toHaveFocus();
    fireEvent.click(tree().getByRole('button', { name: /^Base plate,\s*Free$/ }));
    expect(spies.setSelected).toHaveBeenLastCalledWith('slide-base', undefined);
    expect(spies.setDimensions).toHaveBeenLastCalledWith({ owner: 'slide-base', text: '164 × 92 × 10 mm', onActivate: undefined });
    // A pick in the viewport moves the tree's selection, and the other way round.
    act(() => events().onSelect('carriage'));
    expect(tree().getByRole('button', { name: /^Sliding carriage,\s*Free$/ })).toHaveAttribute('aria-current', 'true');
    expect(tree().getByRole('button', { name: /^Base plate,\s*Free$/ })).not.toHaveAttribute('aria-current');
    fireEvent.click(tree().getByRole('button', { name: /^Base plate,\s*Free$/ }));
    const panel = screen.getByRole('region', { name: 'Selected solid' });
    expect(panel).toHaveTextContent('Local X164 mm');
    expect(panel).toHaveTextContent('150,880 mm³');
    expect(screen.getByText('Selected Base plate, 164 × 92 × 10 mm')).toHaveAttribute('role', 'status');
    click('Explode');
    expect(spies.setExploded).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Explode' })).toHaveAttribute('aria-pressed', 'true');
    click('Fit');
    expect(spies.fit).toHaveBeenCalledOnce();
    click('Clear selection');
    expect(screen.queryByRole('region', { name: 'Selected solid' })).not.toBeInTheDocument();
    expect(spies.setDimensions).toHaveBeenLastCalledWith(null);
    unmount();
    expect(spies.dispose).toHaveBeenCalledOnce();
  });

  it('opens a native file in its own units, and refuses a broken one without changing anything', async () => {
    await project().mount();
    const part = partFromPrimitive(sampleAssembly()[0]);
    part.units = 'in';
    const pick = (content: string, name: string) => fireEvent.change(screen.getByLabelText('Document file'), { target: { files: [new File([content], name)] } });
    pick(JSON.stringify(saveDocument(part)), 'base.mfpart.json');
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Base plate'));
    // Reading the file is asynchronous, so the renderer is handed the solid in an effect after the DOM shows it.
    await waitFor(() => expect(lastParts()).toHaveLength(1));
    fireEvent.click(tree().getByRole('button', { name: /Imported primitive/ }));
    expect(screen.getByRole('region', { name: 'Selected solid' })).toHaveTextContent('6.45669 in');
    expect(card()).toHaveTextContent('Not saved yet');

    pick('{"format":"STEP"}', 'broken.mfpart.json');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not open broken.mfpart.json');
    expect(screen.getByLabelText('Document name')).toHaveValue('Base plate');
    expect(tabs().getAllByRole('button', { name: /^Close / })).toHaveLength(1);
  });

  it('asks before discarding unsaved work, and reopens saved documents from the list', async () => {
    const store = project();
    await store.mount();
    ribbon('New part');
    click('Close Part 1');
    expect(screen.getByRole('dialog', { name: 'Close without saving?' })).toBeVisible();
    click('Keep open');
    expect(tabs().getByRole('button', { name: /^Part 1,/ })).toBeVisible();
    click('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    click('Close Part 1');
    expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible();

    ribbon('Open…');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Open a document' })).getByRole('button', { name: /Part 1/ }));
    expect(await screen.findByDisplayValue('Part 1')).toBeVisible();
    ribbon('New part');
    expect(screen.getByLabelText('Document name')).toHaveValue('Part 2');
  });

  it('refuses to overwrite a newer copy saved from another window', async () => {
    const store = project();
    await store.mount();
    ribbon('New part');
    click('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    const other = (await store.documents.open())!;
    await store.documents.save(saveDocument({ ...other.file.document, name: 'Theirs' }, other.file), other.token);
    rename('Mine');
    click('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was overwritten');
    expect(card()).toHaveTextContent('Unsaved changes');
    expect((await store.documents.open())!.file.document.name).toBe('Theirs');
  });

  it('says so when storage is unavailable, and still lets work be downloaded', async () => {
    render(<PrecisionWorkspace openWorkspace={async () => { throw Error('This browser has no private project storage.'); }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('no private project storage');
    ribbon('New part');
    unavailable('Save');
    expect(screen.getByRole('button', { name: 'Download' })).not.toHaveAttribute('aria-disabled');
    expect(screen.getByText('Not saving in this browser')).toBeVisible();
  });

  it('offers every standard view from the keyboard-reachable ribbon', async () => {
    await project().mount();
    const views = within(screen.getByRole('toolbar', { name: 'View' }));
    for (const name of ['Iso', 'Front', 'Back', 'Left', 'Right', 'Top', 'Bottom']) fireEvent.click(views.getByRole('button', { name }));
    expect(spies.setView.mock.calls.map(call => call[0])).toEqual(['isometric', 'front', 'back', 'left', 'right', 'top', 'bottom']);
  });

  it('explains an unavailable WebGL context instead of showing a dead canvas', async () => {
    spies.fail = true;
    const view = render(<PrecisionWorkspace openWorkspace={project().openWorkspace} />);
    await act(async () => {});
    expect(screen.getByRole('alert')).toHaveTextContent('could not start WebGL');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(view.queryByRole('region', { name: 'Start a design' })).not.toBeInTheDocument();
    unavailable('Iso');
    expect(screen.getByLabelText('3D viewport')).toHaveAttribute('tabindex', '-1');
    expect(screen.queryByText(/Drag to orbit/)).not.toBeInTheDocument();
    ribbon('New part');
    unavailable('New sketch');
  });

  it('surfaces a context lost after startup', async () => {
    await project().mount();
    act(() => events().onError('The graphics context was lost. Reload to restore the 3D view.'));
    expect(screen.getByRole('alert')).toHaveTextContent('context was lost');
  });

  const startArm = async () => {
    const brief = { statement: 'A robot arm', templateId: 'arm-industrial', requirements: [{ id: 'payload', label: 'Payload', value: 5, unit: 'lb', provenance: 'user-stated' as const }] };
    const memory = project();
    await memory.documents.save(saveDocument({ ...newAssembly('Arm'), brief }), null);
    return { ...memory, view: await memory.mount() };
  };
  const panel = () => within(screen.getByRole('complementary', { name: 'References' }));
  const requirements = () => {
    fireEvent.click(screen.getByRole('tab', { name: 'Requirements' }));
    return within(screen.getByRole('region', { name: 'Requirements' }));
  };
  const rule = 'Prompt for an explicit safety factor target';

  it('cross-references a requirement, records a reasoned judgement and keeps it across a reload', async () => {
    const { view, mount } = await startArm();
    fireEvent.click(requirements().getByRole('button', { name: 'Link a reference to Payload' }));
    expect(panel().getByRole('searchbox', { name: 'Search references' })).toHaveFocus();
    fireEvent.change(panel().getByRole('searchbox', { name: 'Search references' }), { target: { value: 'safety factor' } });
    fireEvent.click(panel().getByRole('button', { name: `Link ${rule}` }));

    const state = panel().getByRole('combobox', { name: `Compliance with ${rule}` });
    expect(state).toHaveFocus();
    expect(state).toHaveValue('not-checked');
    expect(panel().getByRole('button', { name: 'Record' })).toBeDisabled();
    fireEvent.change(state, { target: { value: 'does-not-meet' } });
    fireEvent.click(panel().getByRole('button', { name: 'Record' }));
    expect(panel().getByRole('alert')).toHaveTextContent('Say why');
    fireEvent.change(panel().getByRole('textbox', { name: `Reason for ${rule}` }), { target: { value: 'No safety factor is set.' } });
    fireEvent.click(panel().getByRole('button', { name: 'Record' }));
    expect(requirements().getByRole('button', { name: `${rule}: Does not meet` })).toBeVisible();
    expect(card()).toHaveTextContent('Unsaved changes');

    ribbon('Save');
    await waitFor(() => expect(card()).toHaveTextContent('Saved'));
    view.unmount();
    await mount();
    fireEvent.click(requirements().getByRole('button', { name: `${rule}: Does not meet` }));
    expect(panel().getByRole('textbox', { name: `Reason for ${rule}` })).toHaveValue('No safety factor is set.');

    click('Unlink');
    expect(requirements().queryByRole('button', { name: `${rule}: Does not meet` })).not.toBeInTheDocument();
    expect(panel().getByRole('button', { name: 'This design' })).toHaveFocus();
    click('Undo');
    expect(requirements().getByRole('button', { name: `${rule}: Does not meet` })).toBeVisible();
    expect(panel().getByRole('textbox', { name: `Reason for ${rule}` })).toHaveValue('No safety factor is set.');
  });

  it('undoes and redoes linking and judging one step at a time, and keeps focus in the panel', async () => {
    await startArm();
    fireEvent.click(requirements().getByRole('button', { name: 'Link a reference to Payload' }));
    fireEvent.click(panel().getByRole('button', { name: `Link ${rule}` }));
    fireEvent.change(panel().getByRole('combobox', { name: `Compliance with ${rule}` }), { target: { value: 'meets' } });
    fireEvent.change(panel().getByRole('textbox', { name: `Reason for ${rule}` }), { target: { value: 'Set to 2.' } });
    const record = panel().getByRole('button', { name: 'Record' });
    record.focus();
    fireEvent.click(record);
    expect(panel().getByRole('combobox', { name: `Compliance with ${rule}` })).toHaveFocus();

    click('Undo');
    expect(panel().getByRole('combobox', { name: `Compliance with ${rule}` })).toHaveValue('not-checked');
    expect(panel().getByRole('textbox', { name: `Reason for ${rule}` })).toHaveValue('');
    click('Undo');
    expect(panel().getByText(/Nothing is linked yet/)).toBeVisible();
    click('Redo');
    click('Redo');
    expect(requirements().getByRole('button', { name: `${rule}: Meets` })).toBeVisible();
  });

  it('closes the references panel with Escape and returns focus to where it was opened', async () => {
    await startArm();
    const opener = screen.getByRole('button', { name: 'References' });
    opener.focus();
    fireEvent.click(opener);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(panel().getByRole('searchbox', { name: 'Search references' }), { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'References' })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('toggles with its hotkey without pulling focus off the viewport, and moves focus in on opening', async () => {
    await startArm();
    const viewport = screen.getByRole('application', { name: '3D viewport' });
    const hotkey = () => fireEvent.keyDown(document.activeElement!, { key: 'i' });
    viewport.focus();
    hotkey();
    expect(panel().getByRole('searchbox', { name: 'Search references' })).toHaveFocus();
    fireEvent.click(panel().getByRole('button', { name: 'This design' }));
    viewport.focus();
    hotkey();
    expect(screen.queryByRole('complementary', { name: 'References' })).not.toBeInTheDocument();
    expect(viewport).toHaveFocus();
    hotkey();
    expect(panel().getByRole('button', { name: 'This design' })).toHaveFocus();
  });

  it('shows references or proposals on the right, one at a time', async () => {
    await startArm();
    const proposals = () => screen.getByRole('button', { name: /^Proposals/ });
    const open = () => screen.queryAllByRole('complementary', { name: /^(References|Proposals)$/ }).map(item => item.getAttribute('aria-label'));
    click('References');
    expect(open()).toEqual(['References']);
    fireEvent.click(proposals());
    expect(open()).toEqual(['Proposals']);
    click('References');
    expect(open()).toEqual(['References']);
    expect(proposals()).toHaveAttribute('aria-expanded', 'false');
  });

  it('imports a file, attaches a copy, and says why nothing came in from a bad one', async () => {
    const { files } = await startArm();
    click('References');
    const choose = (content: string) => {
      const file = new File([content], 'refs.csv', { type: 'text/csv' });
      file.text = async () => content;
      fireEvent.change(panel().getByLabelText('Reference file'), { target: { files: [file] } });
    };
    await waitFor(() => expect(panel().getByRole('button', { name: 'Import JSON or CSV…' })).toBeEnabled());
    choose('kind,issuing_body,identifier,title,summary\ndatasheet,A,M-7,Gear motor,\n');
    expect(await panel().findByRole('alert')).toHaveTextContent('Nothing was imported. Row 2: summary is missing.');
    choose('kind,issuing_body,identifier,title,summary\ndatasheet,A,M-7,Gear motor,Torque curves.\n');
    await waitFor(() => expect(panel().getByRole('button', { name: 'Link Gear motor' })).toBeVisible());

    fireEvent.click(panel().getByRole('button', { name: /^Gear motor/ }));
    const copy = new File(['pdf'], 'motor.pdf');
    copy.arrayBuffer = async () => new TextEncoder().encode('pdf').buffer;
    fireEvent.change(panel().getByLabelText('File for M-7'), { target: { files: [copy] } });
    await waitFor(() => expect(panel().getByRole('button', { name: 'Download copy' })).toBeVisible());
    expect([...files.keys()].some(path => path.startsWith('projects/my-project/references/files/') && path.endsWith('/motor.pdf'))).toBe(true);
  });

  describe('proposals', () => {
    const queue = () => within(screen.getByRole('complementary', { name: 'Proposals' }));
    const entry = (title: string) => within(queue().getByRole('article', { name: title }));
    const press = (title: string, name: string) => fireEvent.click(entry(title).getByRole('button', { name }));
    const waiting = () => screen.getByRole('button', { name: /^Proposals/ });
    /** What the renderer was last given: each solid as built or only proposed. */
    const solids = () => lastParts().map((part: { proposed?: boolean }) => part.proposed ? 'proposed' : 'built');
    const request = (sentence: string, recipe?: string) => {
      fireEvent.click(within(screen.getByRole('group', { name: 'Automate' })).getByRole('button', { name: 'Propose…' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Propose a part or joint' }));
      fireEvent.change(dialog.getByRole('textbox', { name: 'Describe a part or joint' }), { target: { value: sentence } });
      if (recipe) fireEvent.click(dialog.getByRole('radio', { name: recipe }));
      fireEvent.click(dialog.getByRole('button', { name: 'Propose' }));
    };

    it('starts a blank part with a proposal, applies it only on accept, and undoes it', async () => {
      await project().mount();
      request('mounting plate 80 x 60 mm with M4 holes, 5 mm thick');
      expect(screen.getByLabelText('Document name')).toHaveValue('Mounting plate 1');
      expect(screen.queryByRole('dialog', { name: 'Propose a part or joint' })).not.toBeInTheDocument();
      const title = 'Mounting plate with M4 holes';
      expect(queue().getByRole('article', { name: title })).toHaveFocus();
      expect(waiting()).toHaveAccessibleName('Proposals, 1 to review');
      expect(entry(title).getByRole('list', { name: 'Changes' })).toHaveTextContent('80 × 60 mm, holes 4 × Ø4.5 mm');
      expect(queue().getByText(/No load, strength or fit has been analyzed/)).toBeVisible();
      // Drawn as proposed, but not in the document.
      expect(solids()).toEqual(['proposed']);
      expect(tree().getByText('No features yet. Accept a proposal or start with a sketch.')).toBeVisible();
      ribbonTab('Features');
      unavailable('Extrude');

      press(title, 'Accept');
      expect(solids()).toEqual(['built']);
      expect(tree().getByRole('button', { name: /Plate outline/ })).toBeVisible();
      expect(waiting()).toHaveAccessibleName('Proposals');

      press(title, 'Undo accept');
      expect(solids()).toEqual(['proposed']);
      expect(tree().queryByRole('button', { name: /Plate outline/ })).not.toBeInTheDocument();
      expect(queue().getByRole('article', { name: title })).toHaveFocus();

      // Each decision is also one step for Undo and Redo, like any other edit.
      press(title, 'Accept');
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
      expect(solids()).toEqual(['proposed']);
      expect(entry(title).getByText('To review')).toBeVisible();
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
      expect(solids()).toEqual(['built']);
      expect(screen.getByText(`Redid Accept ${title}.`)).toBeInTheDocument();
      press(title, 'Undo accept');

      // The pick hint follows the filter only while something built can be picked.
      press(title, 'Accept');
      click('Faces');
      expect(screen.getByText(/Click a face to select/)).toBeVisible();
      press(title, 'Undo accept');
      expect(screen.getByText(/Click a solid to select/)).toBeVisible();

      press(title, 'Reject');
      expect(solids()).toEqual([]);
      expect(entry(title).getByText('Rejected')).toBeVisible();
      // Nothing is left to wait for, so modeling by hand is the next step again.
      expect(screen.getByRole('heading', { name: 'This part has no solid yet' })).toBeVisible();
    });

    it('edits a proposal before accepting it, and explains a value it cannot build', async () => {
      await project().mount();
      request('mounting plate with M4 holes');
      const title = 'Mounting plate with M4 holes';
      press(title, 'Edit');
      const width = entry(title).getByRole('textbox', { name: 'Width (mm)' });
      fireEvent.change(width, { target: { value: '10' } });
      press(title, 'Update proposal');
      expect(entry(title).getByRole('alert')).toHaveTextContent(/hole/i);
      fireEvent.change(width, { target: { value: '120' } });
      press(title, 'Update proposal');
      expect(entry(title).getByRole('list', { name: 'Changes' })).toHaveTextContent('120 × 60 mm');
      expect(entry(title).getByText('You set')).toBeVisible();
      expect(tree().queryByRole('button', { name: /Plate outline/ })).not.toBeInTheDocument();
    });

    it('holds a dependent proposal until what it needs is accepted, and keeps decisions across a reload', async () => {
      const store = project(), view = await store.mount();
      request('a joint with a NEMA 17 motor mount');
      const mount = 'Motor mount plate', link = 'Output link', joint = 'Revolute joint at the motor shaft';
      const accept = entry(link).getByRole('button', { name: 'Accept' });
      expect(accept).toHaveAttribute('aria-disabled', 'true');
      expect(accept).toHaveAccessibleDescription(`Accept “${mount}” first.`);
      fireEvent.click(accept);
      expect(entry(link).getByText('To review')).toBeVisible();

      press(mount, 'Accept');
      press(link, 'Accept');
      press(joint, 'Accept');
      press('NEMA 17 motor from the library', 'Accept');
      press('4 × M3 × 10 motor screws with washers', 'Accept');
      const mates = within(screen.getByRole('list', { name: 'Mates' }));
      expect(mates.getByText('Driven · Revolute · 0°')).toBeInTheDocument();
      // The motor and its screws are fastened to the mount, so the joint is the one freedom left.
      expect(mates.getAllByText('Static · Fastened')).toHaveLength(9);
      expect(screen.getByRole('region', { name: 'Assembly properties' })).toHaveTextContent('Degrees of freedom1');
      expect(entry(mount).getByRole('button', { name: 'Undo accept' })).toHaveAccessibleDescription(`Undo “${link}” first.`);
      click('Save');
      await waitFor(() => expect(card()).toHaveTextContent('Saved'));
      view.unmount();
      await store.mount();
      // Nothing waits, so the queue stays closed until asked for.
      expect(screen.queryByRole('complementary', { name: 'Proposals' })).not.toBeInTheDocument();
      fireEvent.click(waiting());
      press(joint, 'Undo accept');
      // The joint goes; the hardware stays fastened to the mount.
      expect(screen.getByRole('list', { name: 'Mates' })).not.toHaveTextContent('Revolute');
    });

    it('hides proposed geometry on request and closes the queue without deciding anything', async () => {
      await project().mount();
      request('something flat', 'Mounting plate');
      fireEvent.click(queue().getByRole('checkbox', { name: 'Show proposed geometry' }));
      expect(solids()).toEqual([]);
      click('Close proposals');
      expect(waiting()).toHaveAttribute('aria-expanded', 'false');
      expect(waiting()).toHaveAccessibleName('Proposals, 1 to review');
    });

    it('says why a request cannot be proposed and creates nothing', async () => {
      await project().mount();
      request('a wing for a drone');
      const dialog = within(screen.getByRole('dialog', { name: 'Propose a part or joint' }));
      expect(dialog.getByRole('alert')).toBeVisible();
      expect(screen.queryByLabelText('Document name')).not.toBeInTheDocument();
    });
  });

  describe('standard parts', () => {
    const panel = () => within(screen.getByRole('complementary', { name: 'Standard parts' }));
    const search = (value: string) => fireEvent.change(panel().getByRole('searchbox', { name: 'Search parts' }), { target: { value } });
    const listed = () => within(panel().getByRole('listbox', { name: 'Parts' })).getAllByRole('option');

    it('walks the results with the keyboard and starts an assembly by inserting one', async () => {
      await project().mount();
      click('Standard parts');
      expect(panel().getByRole('searchbox', { name: 'Search parts' })).toHaveFocus();
      search('608');
      fireEvent.keyDown(panel().getByRole('searchbox'), { key: 'ArrowDown' });
      expect(listed()[0]).toHaveFocus();
      expect(listed()[0]).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(panel().getByRole('button', { name: 'Insert' }));
      placeInHand();
      expect(tree().getByRole('button', { name: /608ZZ/ })).toHaveTextContent('standard');
      expect(tabs().getByRole('button', { name: /^Assembly 1,/ })).toBeInTheDocument();
      // One step, which Undo takes back.
      click('Undo');
      expect(tree().queryByRole('button', { name: /608ZZ/ })).not.toBeInTheDocument();
    });

    it('shows a picture with every part, browsed as pictures or as a list', async () => {
      await project().mount();
      click('Standard parts');
      const pictures = panel().getByRole('group', { name: 'Browse as' });
      expect(within(pictures).getByRole('button', { name: 'Pictures' })).toHaveAttribute('aria-pressed', 'true');
      expect(panel().getByRole('listbox', { name: 'Parts' })).toHaveClass('is-pictures');
      expect(listed()).toHaveLength(items.length);
      expect(listed().every(option => option.querySelector('svg.part-picture'))).toBe(true);
      fireEvent.click(within(pictures).getByRole('button', { name: 'List' }));
      expect(panel().getByRole('listbox', { name: 'Parts' })).toHaveClass('is-list');
      expect(listed()).toHaveLength(items.length);
      // The chosen part is drawn with its sizes beside the facts, and its everyday names.
      fireEvent.click(panel().getByRole('option', { name: /608ZZ/ }));
      expect(panel().getByRole('img', { name: /Simplified outline of 608ZZ deep groove ball bearing/ })).toBeVisible();
      expect(panel().getByText(/Also called .*wheel bearing/)).toBeVisible();
    });

    it('finds parts in everyday words and says what to try when none match', async () => {
      await project().mount();
      click('Standard parts');
      // A bearing, a motor and a coupling each go on a shaft.
      const inCategories = (...categories: string[]) => items.filter(item => categories.includes(item.category)).length;
      for (const [words, count] of [['bolt', 47], ['allen screw', 47], ['wheel bearing', inCategories('bearing')], ['shaft', inCategories('bearing', 'motor', 'coupling')]] as const) {
        search(words);
        expect(panel().getByRole('status')).toHaveTextContent(`${count} parts`);
        expect(listed()).toHaveLength(count);
      }
      search('sprocket');
      expect(panel().getByText('No standard part matches. The library is a starting set', { exact: false })).toBeVisible();
      expect(panel().getByText(/Try everyday words such as bolt/)).toBeVisible();
    });

    it('narrows the parts by hole, shaft, length and the torque a motor must give', async () => {
      await project().mount();
      click('Standard parts');
      const filters = panel().getByText('Filter by size or need');
      fireEvent.click(filters);
      const type = (label: RegExp | string, value: string) => fireEvent.change(panel().getByLabelText(label), { target: { value } });
      type(/^Hole diameter/, '8');
      expect(listed().map(option => option.textContent)).toEqual([
        'M8 hex nut', 'M8 plain washer', 'M8 × 12.7 heat-set threaded insert', 'Light load die spring', 'Medium load die spring', 'Heavy load die spring',
        'Jaw coupling 8 × 8 mm', 'Jaw coupling 8 × 10 mm', '608ZZ',
      ].map(name => expect.stringContaining(name)));
      expect(filters).toHaveTextContent('1 on');
      // A unit can be typed with the number, in either system; an unreadable size says so.
      type(/^Hole diameter/, '0.315 in');
      expect(listed().map(option => option.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('608ZZ')]));
      type(/^Hole diameter/, 'eight');
      expect(panel().getByLabelText(/^Hole diameter/)).toHaveAttribute('aria-invalid', 'true');
      expect(filters).not.toHaveTextContent('on');
      type(/^Hole diameter/, '');
      type(/^Shaft diameter/, '5');
      type(/^Length/, '16');
      expect(listed()).toHaveLength(1);
      expect(listed()[0]).toHaveTextContent('M5 × 16 socket head cap screw');
      fireEvent.click(panel().getByRole('button', { name: 'Clear filters' }));
      expect(listed()).toHaveLength(items.length);
      fireEvent.change(panel().getByRole('combobox', { name: /Rated for at least/ }), { target: { value: 'torqueNm' } });
      type(/^Torque needed/, '1');
      // The motor that gives it, and the couplings rated to carry it.
      expect(listed().map(option => option.textContent)).toEqual(['Jaw coupling', 'Jaw coupling', 'Jaw coupling', 'Jaw coupling', 'NEMA 23', 'CubeMars AK80-64', 'CubeMars AK60-39', 'CubeMars AK45-36', 'Damiao DM-J4340', 'RobStride RS03'].map(name => expect.stringContaining(name)));
      type(/^Torque needed/, '50');
      expect(panel().queryByRole('listbox', { name: 'Parts' })).not.toBeInTheDocument();
      expect(panel().getByText(/loosen a filter/)).toBeVisible();
    });

    it('moves across the pictures with the arrow keys, and through the list with up and down', async () => {
      await project().mount();
      click('Standard parts');
      const options = () => listed();
      search('bearing');
      const last = options().length - 1;
      fireEvent.keyDown(panel().getByRole('searchbox'), { key: 'ArrowDown' });
      fireEvent.keyDown(options()[0], { key: 'ArrowRight' });
      expect(options()[1]).toHaveFocus();
      fireEvent.keyDown(options()[1], { key: 'End' });
      expect(options()[last]).toHaveFocus();
      fireEvent.keyDown(options()[last], { key: 'ArrowLeft' });
      expect(options()[last - 1]).toHaveFocus();
      fireEvent.click(within(panel().getByRole('group', { name: 'Browse as' })).getByRole('button', { name: 'List' }));
      // A list has one column, so sideways does nothing and down steps on.
      fireEvent.keyDown(options()[last - 1], { key: 'ArrowRight' });
      expect(options()[last - 1]).toHaveFocus();
      fireEvent.keyDown(options()[last - 1], { key: 'ArrowDown' });
      expect(options()[last]).toHaveFocus();
    });

    it('closes on Escape and gives focus back to what opened it', async () => {
      await project().mount();
      const opener = screen.getByRole('button', { name: 'Standard parts' });
      opener.focus();
      fireEvent.click(opener);
      fireEvent.keyDown(panel().getByRole('searchbox'), { key: 'Escape' });
      expect(screen.queryByRole('complementary', { name: 'Standard parts' })).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    });

    it('shows every part that fits a tree node, whatever was searched before', async () => {
      await project().mount();
      click('Standard parts');
      search('608');
      ribbon('New design…');
      const dialog = within(screen.getByRole('dialog', { name: 'New design' }));
      fireEvent.change(dialog.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'A robot arm, 5 lb payload' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
      fireEvent.click(dialog.getByRole('radio', { name: /industrial/i }));
      fireEvent.click(dialog.getByRole('button', { name: 'Create blank design' }));
      fireEvent.click(screen.getByRole('button', { name: /^Accept all \d+$/ }));
      const node = within(screen.getByRole('tree', { name: 'System tree' })).getByRole('treeitem', { name: 'Shoulder motor' });
      fireEvent.keyDown(node, { key: 'Enter' });
      click('Choose a standard part');
      expect(panel().getByRole('searchbox')).toHaveValue('');
      expect(listed().length).toBeGreaterThan(1);
      // The filmed step finds the motor by what it is called in the shop, with its picture.
      search('stepper');
      expect(panel().getByRole('option', { name: /NEMA 17/ }).querySelector('svg.part-picture')).not.toBeNull();
      fireEvent.click(panel().getByRole('option', { name: /NEMA 17/ }));
      fireEvent.click(panel().getByRole('button', { name: 'Use this part' }));
      // The motor is in hand, to be put where it goes.
      placeInHand();
      expect(screen.getByRole('region', { name: 'Selected node' })).toHaveTextContent('Standard part: NEMA 17');
      expect(screen.queryByRole('complementary', { name: 'Standard parts' })).not.toBeInTheDocument();
    });

    it('still undoes an accepted tree node whose part was placed away from the origin', async () => {
      await project().mount();
      ribbon('New design…');
      const dialog = within(screen.getByRole('dialog', { name: 'New design' }));
      fireEvent.change(dialog.getByRole('textbox', { name: 'What are you building?' }), { target: { value: 'A robot arm, 5 lb payload' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
      fireEvent.click(dialog.getByRole('radio', { name: /industrial/i }));
      fireEvent.click(dialog.getByRole('button', { name: 'Create blank design' }));
      fireEvent.click(screen.getByRole('button', { name: /^Accept all \d+$/ }));
      const node = within(screen.getByRole('tree', { name: 'System tree' })).getByRole('treeitem', { name: 'Shoulder motor' });
      fireEvent.keyDown(node, { key: 'Enter' });
      click('Choose a standard part');
      search('stepper');
      fireEvent.click(panel().getByRole('option', { name: /NEMA 17/ }));
      fireEvent.click(panel().getByRole('button', { name: 'Use this part' }));
      placeInHand(40);
      if (!screen.queryByRole('complementary', { name: 'Proposals' })) fireEvent.click(screen.getByRole('button', { name: /^Proposals/ }));
      const queue = within(screen.getByRole('complementary', { name: 'Proposals' }));
      fireEvent.keyDown(within(queue.getByRole('tree', { name: 'Proposed parts' })).getByRole('treeitem', { name: /Shoulder motor/ }), { key: 'Enter' });
      fireEvent.click(queue.getByRole('button', { name: 'Undo accept' }));
      expect(queue.queryByRole('alert')).not.toBeInTheDocument();
      expect(queue.getByRole('article', { name: 'Shoulder motor' })).toHaveTextContent('To review');
      expect(screen.getByRole('contentinfo')).toHaveTextContent('is to review again.');
    });
  });
});
