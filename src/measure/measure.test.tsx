// Measuring an arm from the workspace: the start card, the table, the test rings and what leaves
// the project. See docs/measuring.md.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import { parseDocument, saveDocument } from '../precision/documentFile';
import { newAssembly } from '../precision/documents';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { placeInHand } from '../test/placing';
import type { SlicerApi } from '../print/slicerApi';
import { newReference, withReference } from './reference';
import type { MeasureView } from './view';
import { WORN_NOTE } from './worn';

const scene = vi.hoisted(() => ({ view: null as unknown }));
vi.mock('../precision/SceneController', () => ({ SceneController: class {
  setParts() {} setView() {} setSelected() {} setDimensions() {} setSketch() {} setFilter() {} setSketchLabels() {} setGlyphs() {}
  setPicking() {} setPoses() {} setGhosts() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} showArea() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {}
  setResult() {} setStudyMarks() {} setWiring() {} setRelations() {} setRevolve() {} reveal() {} setExploded() {} fit() {} dispose() {}
  setMeasure(view: unknown) { scene.view = view; } setHand() {} setHips() {}
} }));

const drawn = () => scene.view as MeasureView | null;
const slicer: SlicerApi = {
  status: async () => ({ name: 'PrusaSlicer', available: true, version: '2.9.8', path: '/usr/bin/prusa-slicer', install: '', config: null, config_problem: null }),
  slice: async () => { throw Error('Not sliced here.'); }, open: async () => {}, file: async () => new Uint8Array(),
};
const workspace = async () => {
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={inProcessKernel} createSlicer={() => slicer} />);
  await waitFor(() => expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible());
  return memory;
};
const panel = () => screen.getByRole('complementary', { name: 'Measure' });
const field = (name: string) => within(panel()).getByRole('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const fill = (row: number, distance: number, around: number, width: number) => {
  type(`Reading ${row}, distance from wrist`, String(distance));
  type(`Reading ${row}, around`, String(around));
  type(`Reading ${row}, width`, String(width));
};
const button = (name: string | RegExp, scope = panel()) => within(scope).getByRole('button', { name });
const command = (name: string) => within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name });
const tab = (name: RegExp) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('tab', { name }));
const document = (name: RegExp) => within(screen.getByRole('navigation', { name: 'Open documents' })).getByRole('button', { name });
const measureSomething = async () => {
  fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Standard robotics' }));
  fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Measure something' }));
  await screen.findByRole('complementary', { name: 'Measure' });
};

/** The text of the next file the browser is given. */
function downloads() {
  const files: Blob[] = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => { files.push(blob); return 'blob:test'; }, revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return async (at: number) => { await waitFor(() => expect(files.length).toBeGreaterThan(at)); return files[at]!.text(); };
}

describe('measuring an arm', () => {
  it('starts a design from a sample arm, with its side and marked points, and opens its photos', async () => {
    await workspace();
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Try with a sample arm' }));
    const chooser = screen.getByRole('dialog', { name: 'Try with a sample arm' });
    expect(within(chooser).getAllByRole('listitem')).toHaveLength(24);
    fireEvent.click(within(chooser).getByRole('button', { name: /^Sample arm 03: Woman’s right arm/ }));
    const photos = await screen.findByRole('dialog', { name: 'Measure from photos' });
    expect(within(photos).getByText(/drawn by computer, not taken of a person/)).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Try with a sample arm' })).toBeNull();
    expect(document(/^Sample arm 03\b/)).toBeVisible();
    expect(within(panel()).getByRole('radio', { name: 'Right' })).toBeChecked();
    expect(within(panel()).getByRole('textbox', { name: 'Point 1, name' })).toHaveValue('Wrist bone');
    // This browser has no workers, so each photo says why it is not there.
    expect((await within(photos).findAllByText('This browser cannot draw the sample photos.')).length).toBe(3);
    fireEvent.click(within(photos).getByRole('button', { name: 'Close photo measuring' }));
    fireEvent.click(within(photos).getByRole('button', { name: 'Discard and close' }));
    expect(screen.queryByRole('dialog', { name: 'Measure from photos' })).toBeNull();
    // Once two readings draw the arm, the panel points on to the cuff, further down.
    expect(within(panel()).queryByRole('button', { name: 'Go to the forearm cuff' })).toBeNull();
    fill(1, 15, 145, 54);
    fill(2, 105, 203, 73);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Go to the forearm cuff' }));
    expect(within(panel()).getByRole('button', { name: 'Propose forearm cuff' })).toHaveFocus();
  });

  it('keeps each design with the sample arm it was started from', async () => {
    await workspace();
    const start = async (arm: RegExp) => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Try with a sample arm' })).getByRole('button', { name: arm }));
      const photos = await screen.findByRole('dialog', { name: 'Measure from photos' });
      await within(photos).findAllByText('This browser cannot draw the sample photos.');
      fireEvent.click(within(photos).getByRole('button', { name: 'Close photo measuring' }));
      fireEvent.click(within(photos).getByRole('button', { name: 'Discard and close' }));
    };
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Try with a sample arm' }));
    await start(/^Sample arm 03/);
    fireEvent.click(screen.getByRole('button', { name: 'New design…' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'New design' })).getByRole('button', { name: 'Try with a sample arm' }));
    await start(/^Sample arm 05/);

    fireEvent.click(document(/^Sample arm 03\b/));
    if (!screen.queryByRole('complementary', { name: 'Measure' })) command('Measure arm');
    expect(screen.queryByRole('dialog', { name: 'Measure from photos' })).toBeNull();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Measure from photos…' }));
    expect(within(screen.getByRole('dialog', { name: 'Measure from photos' })).getByText(/drawn by computer, not taken of a person/)).toBeVisible();
  });

  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    scene.view = null;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('starts a design with five blank rows, and draws the arm only between the readings as they are typed', async () => {
    await workspace();
    await measureSomething();
    expect(within(panel()).getAllByRole('textbox', { name: /^Reading \d, around$/ })).toHaveLength(5);
    expect(drawn()?.sections ?? []).toHaveLength(0);
    fill(1, 15, 165, 58);
    expect(drawn()!.sections).toHaveLength(1);
    expect(drawn()!.surface).toBeNull();
    fill(2, 195, 262, 93);
    expect(drawn()!.surface).not.toBeNull();
    expect([drawn()!.bounds![0][0], drawn()!.bounds![1][0]]).toEqual([15, 195]);
    expect(within(panel()).getByRole('status')).toHaveTextContent('Drawn only from 15 mm to 195 mm');
    expect(screen.queryByRole('region', { name: 'This assembly is empty' })).not.toBeInTheDocument();
  });

  it('drops the old line on a marked point once it can be placed, though another reads the same', async () => {
    await workspace();
    await measureSomething();
    fill(1, 15, 165, 58);
    fill(2, 195, 262, 93);
    fireEvent.click(button('Mark a point'));
    fireEvent.click(button('Mark a point'));
    const lines = () => within(within(panel()).getByRole('list', { name: 'Relief over marked points' })).getAllByRole('listitem').map(item => item.textContent);
    const before = lines();
    expect(before.filter(line => line!.includes('cannot be placed'))).toHaveLength(2);
    type('Point 1, distance from wrist', '250');
    expect(lines()).toHaveLength(before.length);
    expect(lines().filter(line => line!.includes('cannot be placed'))).toHaveLength(1);
  });

  it('marks a number that cannot be right, and keeps what was typed', async () => {
    await workspace();
    await measureSomething();
    fill(1, 15, 100, 58);
    expect(field('Reading 1, around')).toHaveAttribute('aria-invalid', 'true');
    expect(within(panel()).getByText(/A section 58 mm wide measures/)).toBeVisible();
    type('Reading 1, width', '5x');
    expect(field('Reading 1, width')).toHaveValue('5x');
    expect(field('Reading 1, width')).toHaveAttribute('aria-invalid', 'true');
  });

  it('takes back one field at a time with Undo', async () => {
    await workspace();
    await measureSomething();
    for (const value of ['1', '16', '165']) type('Reading 1, around', value);
    fireEvent.blur(field('Reading 1, around'));
    type('Reading 1, width', '58');
    fireEvent.click(command('Undo'));
    expect(field('Reading 1, width')).toHaveValue('');
    expect(field('Reading 1, around')).toHaveValue('165');
    fireEvent.click(command('Undo'));
    expect(field('Reading 1, around')).toHaveValue('');
  });

  it('makes a test ring at each complete reading in one click, and Undo takes them all back', async () => {
    await workspace();
    await measureSomething();
    expect(button('Make test rings')).toBeDisabled();
    fill(1, 15, 165, 58);
    fill(2, 105, 215, 74);
    fireEvent.click(button('Make 2 test rings'));
    const made = within(panel()).getByRole('list', { name: 'Test rings made' });
    expect(within(made).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Test ring at 15 mmOpen', 'Test ring at 105 mmOpen']);
    expect(button('Update test rings')).toBeDisabled();
    expect(panel()).toHaveTextContent('A clinician must check fit');
    // A corrected number remakes its ring.
    type('Reading 2, around', '220');
    fireEvent.click(button('Update test rings'));
    expect(button('Update test rings')).toBeDisabled();
    fireEvent.click(command('Undo'));
    fireEvent.click(command('Undo'));
    fireEvent.click(command('Undo'));
    expect(within(panel()).queryByRole('list', { name: 'Test rings made' })).not.toBeInTheDocument();
  });

  it('opens from any design, and gives a part its rings in a new one', async () => {
    await workspace();
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Standard robotics' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Sketch a part' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'XY' })).toHaveFocus());
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(command('Measure arm')).not.toHaveAttribute('aria-disabled', 'true'));
    fireEvent.click(command('Measure arm'));
    await screen.findByRole('complementary', { name: 'Measure' });
    fill(1, 15, 165, 58);
    fireEvent.click(button('Make 1 test ring in a new design'));
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Part 1 test rings'));
    expect(within(panel()).getByRole('list', { name: 'Test rings made' })).toHaveTextContent('Test ring at 15 mm');
  });

  it('leaves the measurements out of a downloaded copy unless they are included', async () => {
    await workspace();
    const file = downloads();
    await measureSomething();
    fill(1, 15, 165, 58);
    type('Posture', 'Palm down on a table');

    const download = () => fireEvent.click(command('Download'));
    const question = () => screen.getByRole('dialog', { name: 'Download Assembly 1' });
    download();
    expect(within(question()).getByRole('checkbox', { name: 'Include body measurements' })).not.toBeChecked();
    fireEvent.submit(within(question()).getByRole('button', { name: 'Download' }).closest('form')!);
    const without = await file(0);
    expect(without).not.toContain('measuredReference');
    expect(without).not.toContain('Palm down on a table');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Download Assembly 1' })).not.toBeInTheDocument());
    download();
    fireEvent.click(within(question()).getByRole('checkbox', { name: 'Include body measurements' }));
    fireEvent.submit(within(question()).getByRole('button', { name: 'Download' }).closest('form')!);
    const included = parseDocument(await file(1)).document.measuredReference!;
    expect(included.posture).toBe('Palm down on a table');
    expect(included.readings[0]).toMatchObject({ distanceMm: 15, circumferenceMm: 165, widthMm: 58 });
  });

  it('asks before a project bundle carries measurements, and leaves them out unless included', async () => {
    await workspace();
    const file = downloads();
    await measureSomething();
    fill(1, 15, 165, 58);
    type('Posture', 'Palm down on a table');
    fireEvent.click(command('Save'));
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Assembly 1'));

    const exportBundle = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Switch project/ }));
      fireEvent.click(screen.getByRole('menuitem', { name: /^Export .* bundle…$/ }));
      return screen.findByRole('dialog', { name: /^Export .* bundle$/ });
    };
    const answer = async (at: number, include: boolean) => {
      const question = await exportBundle();
      const box = within(question).getByRole('checkbox', { name: 'Include body measurements' });
      expect(box).not.toBeChecked();
      if (include) fireEvent.click(box);
      fireEvent.submit(within(question).getByRole('button', { name: 'Export bundle' }).closest('form')!);
      const text = await file(at);
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Export .* bundle$/ })).not.toBeInTheDocument());
      return text;
    };
    const without = await answer(0, false);
    expect(without).toContain('Assembly 1');
    expect(without).not.toContain('Palm down on a table');
    expect(await answer(1, true)).toContain('Palm down on a table');
  });

  it('asks for the clinician tick before any file of a ring is made, and keeps it', async () => {
    await workspace();
    const file = downloads();
    await measureSomething();
    fill(1, 15, 165, 58);
    fill(2, 105, 215, 74);
    fireEvent.click(button('Make 2 test rings'));
    const tick = (scope: HTMLElement) => within(scope).getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' });

    // The assembly as STEP.
    tab(/^Analyze/);
    fireEvent.click(command('Check fit'));
    const fit = await screen.findByRole('region', { name: 'Assembly fit' });
    expect(button('Download STEP', fit)).toBeDisabled();
    expect(button('Download STEP', fit)).toHaveAccessibleDescription('Tick this to make the file.');
    fireEvent.click(tick(fit));
    expect(tick(fit)).toBeChecked();
    expect(button('Download STEP', fit)).toBeEnabled();

    // One ring as a print file, or through the slicer.
    tab(/^Assembly/);
    fireEvent.click(command('Measure arm'));
    fireEvent.click(within(within(panel()).getByRole('list', { name: 'Test rings made' })).getByRole('button', { name: 'Open Test ring at 15 mm' }));
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Test ring at 15 mm'));
    fireEvent.click(await screen.findByRole('button', { name: 'Export STL or 3MF' }));
    const print = await screen.findByRole('region', { name: 'Print file of Test ring at 15 mm' });
    await within(print).findByText('Watertight and manifold');
    for (const name of ['Download 3MF', 'Download STL', 'Open in PrusaSlicer', 'Slice']) {
      expect(await within(print).findByRole('button', { name })).toBeDisabled();
    }
    expect(print).toHaveTextContent('A clinician must check fit');
    fireEvent.click(tick(print));
    for (const name of ['Download 3MF', 'Download STL', 'Open in PrusaSlicer', 'Slice']) expect(button(name, print)).toBeEnabled();
    fireEvent.click(button('Download STL', print));
    expect(await file(0)).toContain('clinician must check before wear');

    // The drawing of the same ring is covered by the tick already given, and says so on the sheet.
    fireEvent.click(command('2D drawing'));
    const drawing = await screen.findByRole('region', { name: /^2D drawing/ });
    await waitFor(() => expect(button('Download PDF', drawing)).toBeEnabled());
    expect(tick(drawing)).toBeChecked();
    expect(within(drawing).getByRole('img', { name: '2D drawing of Test ring at 15 mm' })).toHaveTextContent('A clinician must check');
    fireEvent.click(tick(drawing));
    for (const name of ['Download PDF', 'Download DXF', 'Download SVG']) expect(button(name, drawing)).toBeDisabled();
  });

  it('shows the note while a worn design is open, and asks before replacing a ring edited in its own document', async () => {
    await workspace();
    const note = () => screen.queryByRole('note', { name: 'Before anyone wears this' });
    expect(note()).not.toBeInTheDocument();
    await measureSomething();
    expect(note()).not.toBeInTheDocument();
    fill(1, 15, 165, 58);
    expect(note()).toHaveTextContent(WORN_NOTE);
    fireEvent.click(button('Make 1 test ring'));
    fireEvent.click(button('Open Test ring at 15 mm'));
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Test ring at 15 mm'));
    expect(note()).toHaveTextContent(WORN_NOTE);
    const rename = screen.getByLabelText('Document name');
    fireEvent.change(rename, { target: { value: 'Wrist ring' } });
    fireEvent.blur(rename);
    fireEvent.click(document(/^Assembly 1/));
    tab(/^Assembly$/);
    if (!screen.queryByRole('complementary', { name: 'Measure' })) fireEvent.click(command('Measure arm'));
    type('Reading 1, around', '170');
    fireEvent.click(button('Update test rings'));
    expect(within(panel()).getByRole('group', { name: /edited by hand/ })).toBeVisible();
  });

  it('changes nothing when Measure arm is opened and closed again', async () => {
    await workspace();
    const file = downloads();
    fireEvent.click(command('New assembly'));
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Assembly 1'));
    fireEvent.click(command('Download'));
    const before = await file(0);
    fireEvent.click(command('Measure arm'));
    expect(within(panel()).getAllByRole('textbox', { name: /^Reading \d, around$/ })).toHaveLength(5);
    expect(button('Remove measurements')).toBeDisabled();
    fireEvent.click(button('Close measurements'));
    expect(screen.queryByRole('note', { name: 'Before anyone wears this' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'This assembly is empty' })).toBeVisible();
    expect(command('Undo')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(command('Download'));
    expect(screen.queryByRole('dialog', { name: 'Download Assembly 1' })).not.toBeInTheDocument();
    expect(await file(1)).toBe(before);
    // Typing puts it in the design, and Undo takes it out again.
    fireEvent.click(command('Measure arm'));
    type('Reading 1, around', '165');
    expect(screen.getByRole('note', { name: 'Before anyone wears this' })).toBeVisible();
    fireEvent.click(command('Undo'));
    expect(field('Reading 1, around')).toHaveValue('');
    expect(screen.queryByRole('note', { name: 'Before anyone wears this' })).not.toBeInTheDocument();
  });

  it('hides the arm in one design and not in another', async () => {
    await workspace();
    await measureSomething();
    fill(1, 15, 165, 58);
    const show = () => within(panel()).getByRole('checkbox', { name: 'Show the arm in the view' });
    fireEvent.click(command('New assembly'));
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Assembly 2'));
    fireEvent.click(command('Measure arm'));
    fill(1, 20, 180, 62);
    fireEvent.click(show());
    expect(drawn()).toBeNull();
    fireEvent.click(document(/^Assembly 1/));
    await waitFor(() => expect(drawn()?.sections).toHaveLength(1));
    fireEvent.click(document(/^Assembly 2/));
    await waitFor(() => expect(drawn()).toBeNull());
  });

  it('says on screen when binary G-code cannot carry the note', async () => {
    const binary = new TextEncoder().encode('GCDE\x01');
    const memory = memoryProject();
    const slices: SlicerApi = { ...slicer, file: async () => binary, slice: async () => ({
      slicer: 'PrusaSlicer', version: '2.9.8', print_time: '22m', filament_mm: 1, filament_cm3: 1, filament_g: 1, layers: 40, settings: [], config: 'mine.ini', gcode_url: '/gcode', gcode_name: 'ring.bgcode',
    }) };
    render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={inProcessKernel} createSlicer={() => slices} />);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible());
    downloads();
    await measureSomething();
    fill(1, 15, 165, 58);
    fireEvent.click(button('Make 1 test ring'));
    fireEvent.click(button('Open Test ring at 15 mm'));
    fireEvent.click(await screen.findByRole('button', { name: 'Export STL or 3MF' }));
    const print = await screen.findByRole('region', { name: 'Print file of Test ring at 15 mm' });
    fireEvent.click(await within(print).findByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }));
    fireEvent.click(await within(print).findByRole('button', { name: 'Slice' }));
    fireEvent.click(await within(print).findByRole('button', { name: 'Download G-code' }));
    expect(await within(print).findByRole('alert')).toHaveTextContent('no room for the clinician note');
  });

  it('puts the note in the materials list of a worn design, without asking for the tick', async () => {
    await workspace();
    const file = downloads();
    await measureSomething();
    fill(1, 15, 165, 58);
    fireEvent.click(button('Make 1 test ring'));
    fireEvent.click(screen.getByRole('button', { name: 'Standard parts' }));
    const parts = screen.getByRole('complementary', { name: 'Standard parts' });
    fireEvent.click(button('Materials', parts));
    fireEvent.click(button('Download CSV', parts));
    expect((await file(0)).trimEnd().split('\r\n').at(-1)).toContain(WORN_NOTE);
  });

  it('puts the note in the STEP file of a worn assembly of bought parts only, without asking for the tick', async () => {
    await workspace();
    const file = downloads();
    await measureSomething();
    fill(1, 15, 165, 58);
    fireEvent.click(screen.getByRole('button', { name: 'Standard parts' }));
    const parts = screen.getByRole('complementary', { name: 'Standard parts' });
    fireEvent.click(within(parts).getByRole('option', { name: /608ZZ/ }));
    for (const x of [0, 100]) {
      fireEvent.click(button('Insert', parts));
      placeInHand(x);
    }
    tab(/^Analyze/);
    fireEvent.click(command('Check fit'));
    const fit = await screen.findByRole('region', { name: 'Assembly fit' });
    expect(within(fit).queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(button('Download STEP', fit));
    expect(await file(0)).toContain(WORN_NOTE);
  });

  it('marks each size as tape or photo, and says where a typed one is too far from the photos', async () => {
    const reference = newReference('2026-12-19');
    Object.assign(reference.readings[0]!, {
      distanceMm: 15, circumferenceMm: 165, widthMm: 60,
      photo: { distanceMm: 15, circumferenceMm: 163, widthMm: 60, used: ['width'] },
    });
    await workspace();
    const saved = JSON.stringify(saveDocument(withReference(newAssembly('Photographed arm'), reference)));
    fireEvent.change(screen.getByLabelText('Document file'), { target: { files: [new File([saved], 'arm.mfassembly.json')] } });
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Photographed arm'));
    fireEvent.click(command('Measure arm'));
    expect(field('Reading 1, around')).toHaveAccessibleDescription('tape');
    expect(field('Reading 1, width')).toHaveAccessibleDescription('photo');
    expect(panel()).not.toHaveTextContent('Take this reading again');
    type('Reading 1, width', '69');
    expect(field('Reading 1, width')).toHaveAccessibleDescription('tape');
    expect(panel()).toHaveTextContent('You typed 69 mm wide and the photos say 60 mm. Take this reading again.');
  });

  it('opens photo measuring from the panel, and closes it again', async () => {
    await workspace();
    await measureSomething();
    fireEvent.click(button('Measure from photos…'));
    fireEvent.click(await screen.findByRole('button', { name: 'Close photo measuring' }));
    expect(screen.queryByRole('dialog', { name: 'Measure from photos' })).not.toBeInTheDocument();
  });

  it('removes the measurements, which Undo brings back', async () => {
    await workspace();
    await measureSomething();
    fill(1, 15, 165, 58);
    fireEvent.click(button('Remove measurements'));
    expect(screen.queryByRole('complementary', { name: 'Measure' })).not.toBeInTheDocument();
    expect(drawn()).toBeNull();
    fireEvent.click(command('Undo'));
    expect(drawn()!.sections).toHaveLength(1);
  });
});

describe('the forearm cuff', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    scene.view = null;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const queue = () => screen.getByRole('complementary', { name: 'Proposals' });
  const measureArm = () => {
    tab(/^Assembly/);
    fireEvent.click(command('Measure arm'));
  };
  const cuffParts = () => within(panel()).getByRole('list', { name: 'Cuff parts' });
  const number = (name: string) => within(panel()).getByRole('textbox', { name });
  const answer = (concern: string, label: 'Yes' | 'No') =>
    fireEvent.click(within(within(panel()).getByRole('group', { name: concern })).getByRole('radio', { name: label }));
  /** Answers no to each health question and proposes. */
  const propose = (name = 'Propose forearm cuff') => {
    fireEvent.click(button(name));
    for (const concern of ['Numb areas', 'Swelling', 'Sores', 'Stiff joints']) answer(concern, 'No');
    fireEvent.click(button('Propose cuff'));
  };
  /** A measured arm with its proposed cuff accepted, and the Measure panel open on it. */
  const accepted = async () => {
    fill(1, 15, 176, 62);
    fill(2, 80, 200, 70);
    propose();
    for (const title of ['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU']) {
      const card = await screen.findByRole('article', { name: title });
      fireEvent.click(within(card).getByRole('button', { name: 'Accept' }));
    }
    measureArm();
  };

  it('asks about the arm’s health first, sends any yes to a clinician, and saves none of the answers', async () => {
    await workspace();
    await measureSomething();
    fill(1, 15, 176, 62);
    fill(2, 80, 200, 70);
    fireEvent.click(button('Propose forearm cuff'));
    expect(within(within(panel()).getByRole('group', { name: 'Numb areas' })).getByRole('radio', { name: 'Yes' })).toHaveFocus();
    expect(button('Propose cuff')).toBeDisabled();
    for (const concern of ['Swelling', 'Sores', 'Stiff joints']) answer(concern, 'No');
    expect(button('Propose cuff')).toBeDisabled();
    answer('Numb areas', 'Yes');
    expect(within(panel()).getByRole('alert')).toHaveTextContent('See a clinician first.');
    expect(button('Propose cuff')).toBeDisabled();
    expect(screen.queryByRole('complementary', { name: 'Proposals' })).not.toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('checkbox', { name: 'A clinician has reviewed this and said to go ahead' }));
    expect(button('Propose cuff')).toBeEnabled();
    // Escape asks nothing and proposes nothing, and the next time starts blank.
    fireEvent.keyDown(within(panel()).getByRole('group', { name: 'Sores' }), { key: 'Escape' });
    expect(within(panel()).queryByRole('group', { name: 'Numb areas' })).not.toBeInTheDocument();
    expect(button('Propose forearm cuff')).toHaveFocus();
    fireEvent.click(button('Propose forearm cuff'));
    for (const radio of within(panel()).getAllByRole('radio', { name: /^(Yes|No)$/ })) expect(radio).not.toBeChecked();
    fireEvent.click(button('Cancel'));
    propose();
    expect(queue()).toHaveTextContent('2 to review');
    expect(JSON.stringify(window.localStorage)).not.toMatch(/Numb|Swelling|Stiff|clinician has reviewed/);
  }, 120_000);

  it('arrives as a proposal that is drawn before it is accepted, then updates from its numbers', async () => {
    await workspace();
    await measureSomething();
    expect(button('Propose forearm cuff')).toBeDisabled();
    expect(panel()).toHaveTextContent('Skin pressure: not checked.');
    fill(1, 15, 176, 62);
    fill(2, 80, 200, 70);
    expect(panel()).toHaveTextContent('No relief at the base of the thumb');
    propose();
    expect(queue()).toHaveTextContent('2 to review');
    expect(await screen.findByText('Dashed blue is proposed, not built', {}, { timeout: 15000 })).toBeInTheDocument();
    measureArm();
    expect(panel()).toHaveTextContent('A cuff is waiting in Proposals.');
    // A corrected reading leaves the waiting cuff behind, until it is drawn again.
    type('Reading 2, around', '236');
    expect(panel()).toHaveTextContent('drawn before the table changed');
    propose('Draw it again');
    for (const title of ['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU']) {
      fireEvent.click(within(await screen.findByRole('article', { name: title })).getByRole('button', { name: 'Accept' }));
    }
    measureArm();
    expect(within(cuffParts()).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Forearm cuff shellOpen', 'Cuff linerOpen']);
    expect(button('Update cuff')).toBeDisabled();

    fireEvent.change(number('Starts from wrist'), { target: { value: '0' } });
    expect(within(panel()).getByRole('alert')).toHaveTextContent('cannot reach past the readings');
    expect(button('Update cuff')).toBeDisabled();
    fireEvent.change(number('Starts from wrist'), { target: { value: '' } });
    fireEvent.change(number('Shell wall'), { target: { value: '3' } });
    fireEvent.click(button('Update cuff'));
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Cuff updated.');
    expect(number('Shell wall')).toHaveValue('3');
    expect(button('Update cuff')).toBeDisabled();
    fireEvent.click(command('Undo'));
    expect(number('Shell wall')).toHaveValue('2.4');
  }, 120_000);

  it('asks before replacing a part edited by hand, and asks for the clinician tick before its file', async () => {
    await workspace();
    const file = downloads();
    await measureSomething();
    await accepted();

    fireEvent.click(within(cuffParts()).getByRole('button', { name: 'Open Forearm cuff shell' }));
    const name = await screen.findByLabelText('Document name');
    await waitFor(() => expect(name).toHaveValue('Forearm cuff shell'));
    fireEvent.click(await screen.findByRole('button', { name: 'Export STL or 3MF' }));
    const print = await screen.findByRole('region', { name: 'Print file of Forearm cuff shell' });
    await within(print).findByText('Watertight and manifold', {}, { timeout: 15000 });
    expect(button('Download STL', print)).toBeDisabled();
    expect(print).toHaveTextContent('Design draft, not a medical device.');
    fireEvent.click(within(print).getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }));
    fireEvent.click(button('Download STL', print));
    expect((await file(0)).slice(0, 80)).toContain('not a medical device: clinician must check before wear');

    fireEvent.change(screen.getByLabelText('Document name'), { target: { value: 'My shell' } });
    fireEvent.blur(screen.getByLabelText('Document name'));
    fireEvent.click(document(/^Assembly 1/));
    measureArm();
    expect(cuffParts()).toHaveTextContent('edited by hand');
    fireEvent.change(number('Shell wall'), { target: { value: '3' } });
    fireEvent.click(button('Update cuff'));
    const ask = within(panel()).getByRole('group', { name: /Edited by hand: Forearm cuff shell/ });
    expect(within(ask).getByRole('button', { name: 'Keep my edits' })).toHaveFocus();
    fireEvent.keyDown(ask, { key: 'Escape' });
    expect(within(panel()).queryByRole('group', { name: /Edited by hand/ })).not.toBeInTheDocument();
    expect(number('Shell wall')).toHaveValue('3');
    fireEvent.click(button('Update cuff'));
    fireEvent.click(within(panel()).getByRole('button', { name: 'Keep my edits' }));
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Forearm cuff shell kept as edited by hand.');
    expect(cuffParts()).toHaveTextContent('edited by hand');
    fireEvent.click(button('Update cuff'));
    fireEvent.click(within(panel()).getByRole('button', { name: 'Replace them too' }));
    expect(cuffParts()).not.toHaveTextContent('edited by hand');
  }, 120_000);

  it('is proposed in a new design when the arm was measured in a part', async () => {
    await workspace();
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Standard robotics' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Start a design' })).getByRole('button', { name: 'Sketch a part' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'XY' })).toHaveFocus());
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(command('Measure arm')).not.toHaveAttribute('aria-disabled', 'true'));
    fireEvent.click(command('Measure arm'));
    await screen.findByRole('complementary', { name: 'Measure' });
    fill(1, 15, 176, 62);
    fill(2, 80, 200, 70);
    propose('Propose forearm cuff in a new design');
    await waitFor(() => expect(screen.getByLabelText('Document name')).toHaveValue('Part 1 forearm cuff'));
    expect(queue()).toHaveTextContent('2 to review');
  }, 120_000);
});
