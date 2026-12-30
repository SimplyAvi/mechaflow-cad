// Starting a design for a person, and for standard robotics, from the first screen: the body outline, how the size is taken,
// what the design keeps, and what the Checks panel lists. See docs/body-outline.md.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Vector3, type Matrix4 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import { parseDocument } from '../precision/documentFile';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { REGIONS } from './regions';

/** The person standing in the view and what they wear, as the workspace last handed them to the scene. */
const scene = vi.hoisted(() => ({ wearer: null as { body: { trim: unknown }; armFrame: Matrix4 | null } | null, worn: null as object | null }));
vi.mock('../precision/SceneController', async () => ({ SceneController: (await import('../test/sceneStandIn')).sceneStandIn({
  setHand: (_view: unknown, wearer: typeof scene.wearer) => { scene.wearer = wearer; },
  setWorn: (worn: object | null) => { scene.worn = worn; },
}) }));

const workspace = async () => {
  const memory = memoryProject();
  render(<PrecisionWorkspace openWorkspace={async () => memory.workspace} createKernel={inProcessKernel} />);
  await waitFor(() => expect(screen.getByRole('region', { name: 'Start a design' })).toBeVisible());
  return memory;
};
const start = () => screen.getByRole('region', { name: 'Start a design' });
const press = (name: string | RegExp, scope: HTMLElement = start()) => fireEvent.click(within(scope).getByRole('button', { name }));
const figure = (region: string, side: 'left' | 'right') => document.querySelector<SVGElement>(`.body-part[data-region="${region}"][data-side="${side}"]`)!;
const documentName = () => screen.getByRole('textbox', { name: 'Document name' });
const command = (name: string) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name }));
const tab = (name: RegExp) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('tab', { name }));
const person = () => screen.getByRole('complementary', { name: 'Designing for a person' });
const picker = () => screen.getByRole('group', { name: 'Which parts of the body is it for?' });
const parts = () => screen.getByRole('list', { name: 'Parts of the body' });
const next = () => press('Continue', picker());

beforeEach(() => {
  scene.wearer = null;
  scene.worn = null;
  vi.unstubAllGlobals();
  window.localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the first question: who it is for', () => {
  it('offers a person and standard robotics side by side, with the sentence below them', async () => {
    await workspace();
    const who = within(start()).getByRole('list', { name: 'Who it is for' });
    expect(within(who).getAllByRole('button').map(button => button.textContent)).toEqual([
      expect.stringMatching(/^Design for a person/), expect.stringMatching(/^Standard robotics/),
    ]);
    expect(within(start()).getByRole('textbox', { name: 'What are you building?' })).toBeVisible();
  });

  it('keeps today’s four starts under standard robotics, and Back asks again with focus on the answer', async () => {
    await workspace();
    press('Standard robotics');
    expect(within(within(start()).getByRole('list', { name: 'Ways to start' })).getAllByRole('button')).toHaveLength(4);
    press('Back');
    expect(within(start()).getByRole('button', { name: 'Standard robotics' })).toHaveFocus();
    expect(within(start()).queryByRole('list', { name: 'Ways to start' })).not.toBeInTheDocument();
  });

  it('starts a machine under standard robotics with no person in it, and every check', async () => {
    const memory = await workspace();
    press('Standard robotics');
    press('Lay out a machine');
    await screen.findByRole('complementary', { name: 'Layout' });
    expect(screen.queryByRole('button', { name: /^Designing for a person/ })).not.toBeInTheDocument();
    tab(/^Analyze$/);
    command('Checks');
    expect(screen.getByRole('region', { name: 'Checks' })).not.toHaveTextContent('that matter on');
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Assembly 1'));
    const saved = [...memory.files.entries()].find(([path]) => path.endsWith('.mfassembly.json') && !path.includes('recovery'))!;
    expect(parseDocument(new TextDecoder().decode(saved[1])).document).not.toHaveProperty('person');
  });
});

describe('designing for a person', () => {
  it('draws the body and lets every part of it be picked, from the figure or the list', async () => {
    await workspace();
    press('Design for a person');
    const list = screen.getByRole('list', { name: 'Parts of the body' });
    const names = within(list).getAllByRole('button').map(button => document.getElementById(button.getAttribute('aria-labelledby')!)!.textContent);
    expect(names).toEqual(REGIONS.map(region => region.label));
    expect(within(list).getAllByRole('button')[0]).toHaveFocus();
    expect(screen.getByRole('img', { name: /standing human figure inside a circle and a square/ })).toBeInTheDocument();
    for (const region of REGIONS) expect(document.querySelector(`.body-part[data-region="${region.id}"]`), region.id).not.toBeNull();
    // Pointing at a name lights the part on both sides of the figure.
    fireEvent.pointerEnter(within(list).getByRole('button', { name: 'Wrist' }));
    expect(document.querySelectorAll('.body-part[data-region="wrist"][data-lit]')).toHaveLength(2);
    fireEvent.pointerLeave(within(list).getByRole('button', { name: 'Wrist' }));
    expect(document.querySelectorAll('[data-lit]')).toHaveLength(0);
  });

  it('goes back to who it is for with Escape, then on to the region with the figure’s side kept', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.keyDown(picker(), { key: 'Escape' });
    expect(within(start()).getByRole('button', { name: 'Design for a person' })).toHaveFocus();
    press('Design for a person');
    // The figure's left of the picture is the person's right.
    fireEvent.click(figure('forearm', 'left'));
    next();
    const sizing = screen.getByRole('group', { name: 'Left forearm' });
    expect(within(sizing).getByRole('radio', { name: 'Left' })).toBeChecked();
    fireEvent.click(within(sizing).getByRole('radio', { name: 'Right' }));
    expect(screen.getByRole('group', { name: 'Right forearm' })).toBeVisible();
    expect(within(sizing).getByRole('button', { name: /Try a simulated arm/ })).toHaveTextContent('12 simulated right forearms');
    fireEvent.click(within(sizing).getByRole('button', { name: 'Back to the body' }));
    expect(screen.getByRole('button', { name: 'Forearm' })).toHaveFocus();
  });

  it('picks several parts, each click on the figure or the list turning one on or off, and goes on only once one is picked', async () => {
    await workspace();
    press('Design for a person');
    const continueButton = within(picker()).getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();
    press('Shoulder', parts());
    fireEvent.click(figure('upper-arm', 'left'));
    expect(within(parts()).getByRole('button', { name: 'Shoulder' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(parts()).getByRole('button', { name: 'Upper arm' })).toHaveAttribute('aria-pressed', 'true');
    // The figure's own side is the one lit, for every part picked.
    expect([...document.querySelectorAll('.body-part[data-selected]')].map(part => `${part.getAttribute('data-region')} ${part.getAttribute('data-side')}`))
      .toEqual(expect.arrayContaining(['shoulder left', 'upper-arm left']));
    expect(document.querySelectorAll('.body-part[data-selected][data-side="right"]')).toHaveLength(0);
    // A second click drops a part, and with none left there is nothing to go on to.
    press('Shoulder', parts());
    expect(within(parts()).getByRole('button', { name: 'Shoulder' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(figure('upper-arm', 'left'));
    expect(within(parts()).getByRole('button', { name: 'Upper arm' })).toHaveAttribute('aria-pressed', 'false');
    expect(document.querySelectorAll('.body-part[data-selected]')).toHaveLength(0);
    expect(continueButton).toBeDisabled();
    press('Elbow', parts());
    press('Upper arm', parts());
    expect(continueButton).toBeEnabled();
    next();
    // Both are sized, from the head down, each length once.
    const sizing = screen.getByRole('group', { name: 'Left upper arm and elbow' });
    expect(within(sizing).getAllByRole('listitem').map(item => item.firstChild!.textContent)).toEqual(['Upper arm, shoulder to elbow', 'Forearm, elbow to wrist']);
    // Back keeps what was picked.
    press('Back to the body', sizing);
    expect(within(parts()).getByRole('button', { name: 'Upper arm' })).toHaveFocus();
    expect(within(parts()).getByRole('button', { name: 'Elbow' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers the forearm, wrist and fingers wrap in one click, and keeps all three in the design', async () => {
    const memory = await workspace();
    press('Design for a person');
    press(/^Forearm, wrist and fingers/, picker());
    for (const name of ['Forearm', 'Wrist', 'Hand and fingers']) expect(within(parts()).getByRole('button', { name }), name).toHaveAttribute('aria-pressed', 'true');
    expect(within(picker()).getByRole('button', { name: /^Forearm, wrist and fingers/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(figure('wrist', 'left'));
    expect(within(parts()).getByRole('button', { name: 'Wrist' })).toHaveAttribute('aria-pressed', 'true');
    next();
    const sizing = screen.getByRole('group', { name: 'Left forearm, wrist and hand and fingers' });
    fireEvent.click(within(sizing).getByRole('button', { name: /Measure their arm/ }));
    const measure = await screen.findByRole('complementary', { name: 'Measure' });
    expect(within(measure).getByRole('radio', { name: 'Left' })).toBeChecked();
    expect(documentName()).toHaveValue('Left forearm, wrist and hand and fingers');
    fireEvent.click(within(measure).getByRole('button', { name: 'Close measurements' }));
    fireEvent.click(screen.getByRole('button', { name: /^Designing for a person: Left forearm, wrist and hand and fingers/ }));
    // All three are measured with the arm, so their sizes are in Measurements, not taken from the proportions.
    expect(person()).toHaveTextContent('This arm is measured in the design. Its sizes are in Measurements.');
    expect(within(person()).queryByRole('list', { name: /^Sizes of/ })).not.toBeInTheDocument();
    expect(person()).toHaveTextContent('Only the checks that matter on the forearm, wrist and hand and fingers are listed');

    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Left forearm, wrist and hand and fingers'));
    const saved = [...memory.files.entries()].find(([path]) => path.endsWith('.mfassembly.json') && !path.includes('recovery'))!;
    const stored = parseDocument(new TextDecoder().decode(saved[1])).document;
    expect(stored.kind === 'assembly' && stored.person).toEqual({ regions: ['forearm', 'wrist', 'hand'], arms: 'left', legs: null, heightMm: 1750 });
  });

  it('keeps the arm Layout out of a design for the hand', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.click(figure('hand', 'left'));
    next();
    fireEvent.click(within(screen.getByRole('group', { name: 'Left hand and fingers' })).getByRole('button', { name: /Measure their arm/ }));
    fireEvent.click(await within(await screen.findByRole('complementary', { name: 'Measure' })).findByRole('button', { name: 'Close measurements' }));
    tab(/^Assembly$/);
    const toolbar = screen.getByRole('toolbar', { name: 'CAD commands' });
    expect(within(toolbar).getByRole('button', { name: 'Layout' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(toolbar).getByRole('button', { name: 'Link' })).toHaveAttribute('aria-disabled', 'true');
    // Pressing the unavailable command, and the Link tool, leaves the panel closed.
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Layout' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Link' }));
    expect(screen.queryByRole('complementary', { name: 'Layout' })).not.toBeInTheDocument();
  });

  it('keeps the arm Layout, and its empty-design words, in a design for the shoulder', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.click(figure('shoulder', 'left'));
    next();
    press('Start designing for the shoulder', screen.getByRole('group', { name: 'Left shoulder' }));
    const empty = await screen.findByRole('region', { name: /^Designing for the/ });
    expect(empty).toHaveTextContent('take a standard one, or draw the layout.');
    tab(/^Assembly$/);
    expect(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name: 'Layout' })).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(empty).getByRole('button', { name: 'Draw the layout' }));
    expect(screen.getByRole('complementary', { name: 'Layout' })).toBeVisible();
  });

  it('names the arm offered first when no arm of that side is an average man’s', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.click(figure('forearm', 'right'));
    next();
    fireEvent.click(within(screen.getByRole('group', { name: 'Right forearm' })).getByRole('button', { name: /Try a simulated arm/ }));
    const chooser = screen.getByRole('dialog', { name: 'Try with a sample arm' });
    // The sample arms table has the man's arm of average length and girth on the left only.
    expect(within(chooser).queryByRole('button', { name: 'Start with an average man’s arm' })).not.toBeInTheDocument();
    expect(within(chooser).getByRole('button', { name: 'Start with the nearest to an average man’s arm: Man’s right arm, average length, very slim' })).toBeInTheDocument();
  });

  it('measures the arm of the side picked, and the design keeps the person it is for', async () => {
    const memory = await workspace();
    press('Design for a person');
    fireEvent.click(figure('hand', 'left'));
    next();
    const sizing = screen.getByRole('group', { name: 'Left hand and fingers' });
    expect(within(sizing).getByRole('button', { name: /Measure their arm/ })).toHaveFocus();
    fireEvent.click(within(sizing).getByRole('button', { name: /Try a simulated arm/ }));
    const chooser = screen.getByRole('dialog', { name: 'Try with a sample arm' });
    // Only the arms of the side picked are offered, and the average man's arm is the nearest of them.
    expect(within(chooser).getAllByRole('listitem')).toHaveLength(12);
    expect(chooser).toHaveTextContent('12 left forearms');
    expect(within(chooser).queryByRole('button', { name: /right arm/ })).not.toBeInTheDocument();
    fireEvent.click(within(chooser).getByRole('button', { name: 'Start with an average man’s arm' }));
    const photos = await screen.findByRole('dialog', { name: 'Measure from photos' });
    await within(photos).findAllByText('This browser cannot draw the sample photos.');
    fireEvent.click(within(photos).getByRole('button', { name: 'Close photo measuring' }));
    fireEvent.click(within(photos).getByRole('button', { name: 'Discard and close' }));
    expect(documentName()).toHaveValue('Left hand and fingers, sample arm 12');
    const measure = screen.getByRole('complementary', { name: 'Measure' });
    expect(within(measure).getByRole('radio', { name: 'Left' })).toBeChecked();

    fireEvent.click(within(measure).getByRole('button', { name: 'Close measurements' }));
    fireEvent.click(screen.getByRole('button', { name: /^Designing for a person: Left hand and fingers/ }));
    expect(person()).toHaveTextContent('Left hand and fingers');
    expect(person()).toHaveTextContent('Only the checks that matter on the hand and fingers are listed');
    expect(within(person()).getByRole('button', { name: 'Open measurements and the forearm cuff' })).toBeVisible();

    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Left hand and fingers'));
    const saved = [...memory.files.entries()].find(([path]) => path.endsWith('.mfassembly.json') && !path.includes('recovery'))!;
    const stored = parseDocument(new TextDecoder().decode(saved[1])).document;
    expect(stored.kind === 'assembly' && stored.person).toEqual({ regions: ['hand'], arms: 'left', legs: null, heightMm: 1750 });
  });

  it('measures an arm of its own from photos or a tape, for the side picked', async () => {
    await workspace();
    press('Design for a person');
    press('Wrist', parts());
    next();
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: /Measure their arm/ }));
    const measure = await screen.findByRole('complementary', { name: 'Measure' });
    expect(within(measure).getByRole('radio', { name: 'Left' })).toBeChecked();
    expect(documentName()).toHaveValue('Left wrist');
  });

  it('wears an arm measured with a tape but no hand sizes at the standing person\'s wrist, the body keeping its own hand', async () => {
    await workspace();
    press('Design for a person');
    for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) press(region, parts());
    next();
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: /Measure their arm/ }));
    const measure = await screen.findByRole('complementary', { name: 'Measure' });
    // Two forearm readings from the tape, distance from the wrist, around and across, mm; the hand is not measured yet.
    for (const [row, values] of [[1, ['15', '165', '58']], [2, ['120', '235', '74']]] as const) {
      ['distance from wrist', 'around', 'width'].forEach((name, i) =>
        fireEvent.change(within(measure).getByRole('textbox', { name: `Reading ${row}, ${name}` }), { target: { value: values[i] } }));
    }
    await waitFor(() => expect(scene.wearer?.armFrame).toBeTruthy());
    // The measured rings go on the body's forearm, its arm level forward before the arm is drawn: the shoulder at 81.8% of
    // 1750 mm, the upper arm and forearm 18.6% and 14.6% of it long, each rounded to the millimetre by the standard.
    const wrist = new Vector3(0, 0, 60).applyMatrix4(scene.wearer!.armFrame!);
    expect(Math.abs(wrist.x - (325.5 + 255.5))).toBeLessThan(1.5);
    expect(Math.abs(wrist.y)).toBeLessThan(1);
    expect(Math.abs(wrist.z - 1431.5)).toBeLessThan(1);
    // No lifelike hand is drawn without the hand's sizes, so the body's own forearm and hand stay whole.
    expect(scene.wearer!.body.trim).toBeNull();
  });

  it('leaves the hip assist\'s wearer alone in the view of a design for an arm and the hips, and brings the arm\'s person back after', async () => {
    // Intent: a design can be for a whole arm and the hips together. The hip assist standard shows its own wearer, sat
    // and stood through each scenario, so while it is open the arm's standing person, what they wear and the bar that
    // turns them must be out of the view, where two bodies would stand through each other; closing it brings them back.
    await workspace();
    press('Design for a person');
    for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers', 'Hip', 'Thigh']) press(region, parts());
    next();
    fireEvent.click(within(screen.getByRole('group', { name: 'Which arms?' })).getByRole('radio', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: /Try a simulated arm/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Try with a sample arm' })).getByRole('button', { name: /^Sample arm 12:/ }));
    await screen.findByRole('complementary', { name: 'Arm assist standard' });
    const turnBar = () => screen.queryByRole('group', { name: 'Turn the person' });
    await waitFor(() => expect(scene.worn).not.toBeNull());
    expect(scene.wearer?.armFrame).toBeTruthy();
    expect(turnBar()).toBeVisible();

    command('Hip standard');
    await screen.findByRole('complementary', { name: 'Hip assist standard' });
    expect(scene.wearer).toBeNull();
    expect(scene.worn).toBeNull();
    expect(turnBar()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close the hip assist standard' }));
    await waitFor(() => expect(scene.worn).not.toBeNull());
    expect(scene.wearer?.armFrame).toBeTruthy();
    expect(turnBar()).toBeVisible();
  });

  it('starts a design for the hip and the leg below it for both legs, the legs the hip assist suit is worn on', async () => {
    const memory = await workspace();
    press('Design for a person');
    for (const region of ['Hip', 'Thigh', 'Knee']) press(region, parts());
    expect([...document.querySelectorAll('.body-part[data-selected]')].map(part => part.getAttribute('data-side')).sort())
      .toEqual(['left', 'left', 'left', 'right', 'right', 'right']);
    next();
    const sizing = screen.getByRole('group', { name: 'Both-side hip, thigh and knee' });
    const legs = within(sizing).getByRole('group', { name: 'Which legs?' });
    expect(within(legs).getByRole('radio', { name: 'Both' })).toBeChecked();
    expect(sizing).not.toHaveTextContent('Trying it starts');
    press('Start designing for the hip, thigh and knee', sizing);

    await waitFor(() => expect(documentName()).toHaveValue('Both-side hip, thigh and knee'));
    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Both-side hip, thigh and knee'));
    const saved = [...memory.files.entries()].find(([path]) => path.endsWith('.mfassembly.json') && !path.includes('recovery'))!;
    const stored = parseDocument(new TextDecoder().decode(saved[1])).document;
    expect(stored.kind === 'assembly' && stored.person).toEqual({ regions: ['hip', 'thigh', 'knee'], arms: null, legs: 'both', heightMm: 1750 });
  });

  it('adds and drops a part on both legs with a click on the figure, once the legs start as both for the hip assist', async () => {
    await workspace();
    press('Design for a person');
    for (const region of ['Hip', 'Thigh']) press(region, parts());
    const lit = (region: string) => [...document.querySelectorAll(`.body-part[data-region="${region}"][data-selected]`)].map(part => part.getAttribute('data-side')).sort();
    fireEvent.click(figure('knee', 'right'));
    expect(lit('knee')).toEqual(['left', 'right']);
    expect(lit('hip')).toEqual(['left', 'right']);
    fireEvent.click(figure('knee', 'left'));
    expect(lit('knee')).toEqual([]);
    expect(lit('thigh')).toEqual(['left', 'right']);
    fireEvent.click(figure('knee', 'left'));
    next();
    expect(screen.getByRole('group', { name: 'Both-side hip, thigh and knee' })).toBeVisible();
  });

  it('starts the hip assist on a simulated wearer for both legs when one leg was picked on the figure', async () => {
    // Intent: the suit the hip assist standard makes is worn on both legs, so the design its simulated wearer starts is named
    // for both, not for the leg picked, which a reader of the list of designs would take it to be for alone.
    await workspace();
    press('Design for a person');
    for (const region of ['hip', 'thigh', 'knee']) fireEvent.click(figure(region, 'right'));
    next();
    const sizing = screen.getByRole('group', { name: 'Right hip, thigh and knee' });
    expect(within(within(sizing).getByRole('group', { name: 'Which legs?' })).getByRole('radio', { name: 'Right' })).toBeChecked();
    expect(sizing).toHaveTextContent('Trying it starts a design for both legs, not the right leg alone.');
    press('Try a simulated wearer', sizing);

    await waitFor(() => expect(documentName()).toHaveValue('Both-side hip, thigh and knee'));
    const hips = await screen.findByRole('complementary', { name: 'Hip assist standard' });
    expect(hips).toHaveTextContent('Both-side hip, thigh and knee');
    expect(screen.getByRole('button', { name: /^Designing for a person: Both-side hip, thigh and knee/ })).toBeVisible();
  });

  it('sizes a part with no photo measuring from the standard proportions at a height, and keeps the height', async () => {
    const memory = await workspace();
    press('Design for a person');
    press('Upper arm', parts());
    next();
    const sizing = screen.getByRole('group', { name: 'Right upper arm' });
    expect(within(sizing).queryByText(/Measure their arm/)).not.toBeInTheDocument();
    expect(within(sizing).getByRole('list', { name: /Sizes of the upper arm/ })).toHaveTextContent('Upper arm, shoulder to elbow32.6 cm');
    expect(within(sizing).getByRole('spinbutton', { name: /^Standing height/ })).toHaveFocus();
    // A height no one has cannot be started from.
    fireEvent.change(within(sizing).getByRole('spinbutton', { name: /^Standing height/ }), { target: { value: '12' } });
    expect(within(sizing).getByRole('button', { name: 'Start designing for the upper arm' })).toBeDisabled();
    fireEvent.change(within(sizing).getByRole('spinbutton', { name: /^Standing height/ }), { target: { value: '160' } });
    expect(within(sizing).getByRole('list', { name: /Sizes of the upper arm/ })).toHaveTextContent('29.8 cm');
    fireEvent.click(within(sizing).getByRole('radio', { name: 'Left' }));
    press('Start designing for the upper arm', sizing);

    await waitFor(() => expect(documentName()).toHaveValue('Left upper arm'));
    expect(person()).toHaveTextContent('Sized from the standard body proportions at 160 cm tall.');
    expect(within(person()).getByRole('list', { name: /Sizes of the upper arm/ })).toHaveTextContent('29.8 cm');
    // The height can be changed in the panel, and Undo takes it back.
    const height = within(person()).getByRole('spinbutton', { name: /^Standing height/ });
    fireEvent.change(height, { target: { value: '180' } });
    fireEvent.keyDown(height, { key: 'Enter' });
    await waitFor(() => expect(within(person()).getByRole('list', { name: /Sizes of the upper arm/ })).toHaveTextContent('33.5 cm'));
    command('Undo');
    await waitFor(() => expect(within(person()).getByRole('list', { name: /Sizes of the upper arm/ })).toHaveTextContent('29.8 cm'));
    // The field follows Undo too, so leaving it does not put the undone height back.
    expect(height).toHaveValue(160);
    fireEvent.blur(height);
    expect(within(person()).getByRole('list', { name: /Sizes of the upper arm/ })).toHaveTextContent('29.8 cm');

    command('Save');
    await waitFor(() => expect(screen.getByRole('contentinfo')).toHaveTextContent('Saved Left upper arm'));
    const saved = [...memory.files.entries()].find(([path]) => path.endsWith('.mfassembly.json') && !path.includes('recovery'))!;
    const stored = parseDocument(new TextDecoder().decode(saved[1])).document;
    expect(stored.kind === 'assembly' && stored.person).toEqual({ regions: ['upper-arm'], arms: 'left', legs: null, heightMm: 1600 });
  });

  it('has no side for the head and neck or the chest and back', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.click(document.querySelector('.body-part[data-region="trunk"]')!);
    next();
    const sizing = screen.getByRole('group', { name: 'Chest and back' });
    expect(within(sizing).queryByRole('radio')).not.toBeInTheDocument();
    press('Start designing for the chest and back', sizing);
    await waitFor(() => expect(documentName()).toHaveValue('Chest and back'));
  });

  it('lists the checks that matter on the part of the body, and every check on request', async () => {
    await workspace();
    press('Design for a person');
    press('Knee', parts());
    next();
    press('Start designing for the knee', screen.getByRole('group', { name: 'Right knee' }));
    await screen.findByRole('complementary', { name: 'Designing for a person' });
    expect(person()).toHaveTextContent('Only the checks that matter on the knee are listed');
    tab(/^Analyze$/);
    command('Checks');
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(checks).toHaveTextContent('Only the checks that matter on the knee are listed');
    fireEvent.click(within(checks).getByRole('button', { name: 'Show every check' }));
    expect(checks).toHaveTextContent('Every check is listed.');
    fireEvent.click(screen.getByRole('button', { name: /^Designing for a person: Right knee/ }));
    expect(person()).toHaveTextContent('Every check is listed.');
    expect(within(person()).getByRole('checkbox', { name: 'Show every check' })).toBeChecked();
    fireEvent.click(within(person()).getByRole('checkbox', { name: 'Show every check' }));
    expect(person()).toHaveTextContent('Only the checks that matter on the knee are listed');
  });
});
