// Starting a design for a person, and for standard robotics, from the first screen: the body outline, how the size is taken,
// what the design keeps, and what the Checks panel lists. See docs/body-outline.md.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrecisionWorkspace from '../precision/PrecisionWorkspace';
import { parseDocument } from '../precision/documentFile';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { REGIONS } from './regions';

vi.mock('../precision/SceneController', () => ({ SceneController: class {
  setParts() {} setView() {} setSelected() {} setDimensions() {} setSketch() {} setFilter() {} setSketchLabels() {} setGlyphs() {}
  setPicking() {} setPoses() {} setGhosts() {} setJoint() {} setMatePicking() {} setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} showArea() {} aimClient() { return null; } setPinning() {} setPin() {} setCenterOfMass() {} setGraspPoint() {}
  setResult() {} setStudyMarks() {} setWiring() {} setRelations() {} setRevolve() {} reveal() {} setExploded() {} fit() {} dispose() {}
} }));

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

beforeEach(() => {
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
    fireEvent.keyDown(screen.getByRole('group', { name: 'Which part of the body is it for?' }), { key: 'Escape' });
    expect(within(start()).getByRole('button', { name: 'Design for a person' })).toHaveFocus();
    press('Design for a person');
    // The figure's left of the picture is the person's right.
    fireEvent.click(figure('forearm', 'left'));
    const sizing = screen.getByRole('group', { name: 'Left forearm' });
    expect(within(sizing).getByRole('radio', { name: 'Left' })).toBeChecked();
    fireEvent.click(within(sizing).getByRole('radio', { name: 'Right' }));
    expect(screen.getByRole('group', { name: 'Right forearm' })).toBeVisible();
    expect(within(sizing).getByRole('button', { name: /Try a simulated arm/ })).toHaveTextContent('12 simulated right forearms');
    fireEvent.click(within(sizing).getByRole('button', { name: 'Back to the body' }));
    expect(screen.getByRole('button', { name: 'Forearm' })).toHaveFocus();
  });

  it('names the arm offered first when no arm of that side is an average man’s', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.click(figure('forearm', 'right'));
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
    expect(stored.kind === 'assembly' && stored.person).toEqual({ region: 'hand', side: 'left', heightMm: 1750 });
  });

  it('measures an arm of its own from photos or a tape, for the side picked', async () => {
    await workspace();
    press('Design for a person');
    press('Wrist', screen.getByRole('list', { name: 'Parts of the body' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    fireEvent.click(screen.getByRole('button', { name: /Measure their arm/ }));
    const measure = await screen.findByRole('complementary', { name: 'Measure' });
    expect(within(measure).getByRole('radio', { name: 'Left' })).toBeChecked();
    expect(documentName()).toHaveValue('Left wrist');
  });

  it('sizes a part with no photo measuring from the standard proportions at a height, and keeps the height', async () => {
    const memory = await workspace();
    press('Design for a person');
    press('Upper arm', screen.getByRole('list', { name: 'Parts of the body' }));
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
    expect(stored.kind === 'assembly' && stored.person).toEqual({ region: 'upper-arm', side: 'left', heightMm: 1600 });
  });

  it('has no side for the head and neck or the chest and back', async () => {
    await workspace();
    press('Design for a person');
    fireEvent.click(document.querySelector('.body-part[data-region="trunk"]')!);
    const sizing = screen.getByRole('group', { name: 'Chest and back' });
    expect(within(sizing).queryByRole('radio')).not.toBeInTheDocument();
    press('Start designing for the chest and back', sizing);
    await waitFor(() => expect(documentName()).toHaveValue('Chest and back'));
  });

  it('lists the checks that matter on the part of the body, and every check on request', async () => {
    await workspace();
    press('Design for a person');
    press('Knee', screen.getByRole('list', { name: 'Parts of the body' }));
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
