import { readFileSync } from 'node:fs';
import type { Journey, Step, StepContext } from '../gate/types';
import { newDesign, openWorkspace } from './shared';

/** A simulated hand, what fails on it at the standard's starting figures, and the wearer's measured figure that
 * makes it pass, if any does (docs/hand-assist-standard.md, "The simulated hands"). */
interface Hand {
  arm: string;
  side: 'Left' | 'Right';
  /** What its pictures, and a left hand's step, are named by: a left hand's size, or the right hand's side. */
  name: 'small' | 'median' | 'large' | 'right';
  fails: string[];
  /** A figure the clinician measured before the hand is used: a wearer whose grip is weak. */
  start?: { field: string; value: string };
  fix?: { field: string; value: string };
  /** A stiffer finger typed once its checks pass, the springs it takes, and the checks that then fail: the pieces are
   * made again to it, then to the starting stiffness again. */
  stiffer?: { value: string; spring: string; fails: string[] };
}

/** Every check the standard holds a design to. */
const CHECKS = 13;
/** The printed parts: five rings, a middle ring on each finger and a thumb ring, and their linings, the back-of-hand
 * shell, its cover and its lining, the forearm piece, the coil carrier and the cuff's liner. */
const PRINTS = 16;

const HANDS: readonly Hand[] = [
  // The lightest spring that opens the small hand presses its skin past the limits, and no figure of the wearer's
  // changes that: its checks say so, and its parts are not offered.
  { arm: '01', side: 'Left', name: 'small', fails: ['Skin under the middle rings', 'Middle knuckles, under the tongues', 'Skin at rest'] },
  // Twice a relaxed stroke hand's stiffness takes the next spring up, which presses the median hand's skin past the limits.
  {
    arm: '12', side: 'Left', name: 'median', fails: [],
    stiffer: { value: '0.06', spring: 'Each 3.56 N spring', fails: ['Skin under the middle rings', 'Middle knuckles, under the tongues', 'Skin at rest'] },
  },
  { arm: '24', side: 'Left', name: 'large', fails: ['Effort to close the hand'], start: { field: 'Grip at a middle ring (N)', value: '0.5' }, fix: { field: 'Grip at a middle ring (N)', value: '3' } },
];
const RIGHT_HAND: Hand = { arm: '14', side: 'Right', name: 'right', fails: [] };

/** The files in a ZIP the app wrote, each stored as it is. */
function unzip(bytes: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const size = bytes.readUInt32LE(at + 18), nameLength = bytes.readUInt16LE(at + 26), extra = bytes.readUInt16LE(at + 28);
    const start = at + 30 + nameLength + extra;
    files.set(bytes.subarray(at + 30, at + 30 + nameLength).toString(), bytes.subarray(start, start + size));
    at = start + size;
  }
  return files;
}

/**
 * One way through the standard, as a person takes it: a design for the hand's side, the simulated arm's photos read,
 * the simulated hand's sizes taken, the cuff fitted, the rings, cables and springs made, the checks read, the cup grab
 * played and the parts exported. The first time the wearer's figure is typed when a check fails, as a clinician would
 * measure it, and a stiffer finger typed once the checks pass has the pieces made again to it and back; the second time
 * the figure is typed first, as it would be once known. A hand no figure fixes stops at its checks, with its code and no
 * parts.
 */
async function throughTheStandard(context: StepContext, hand: Hand, rerun: boolean): Promise<{ code: string; zip: Buffer | null }> {
  const { page, expect } = context;
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  await dialog.getByRole('button', { name: 'Hand and fingers', exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('radio', { name: hand.side }).check();
  await expect(dialog).toContainText('Then the hand assist standard takes it, in seven steps');
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: new RegExp(`^Sample arm ${hand.arm}:`) }).click();
  const photos = page.getByRole('dialog', { name: 'Measure from photos' });
  // Three photos are drawn one after another in the browser, which on a slow runner takes longer than one wait.
  await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 60_000 });
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Fill the table' }).click();
  await page.getByRole('complementary', { name: 'Measure' }).getByRole('button', { name: 'Continue the hand assist standard' }).click();

  const panel = page.getByRole('complementary', { name: 'Hand assist standard' });
  const title = panel.getByRole('heading', { level: 3 });
  const rail = panel.getByRole('navigation', { name: 'Steps of the standard' });
  await expect(title).toHaveText('Measure the hand and forearm');
  const typed = rerun ? hand.fix : hand.start;
  if (typed) await panel.getByRole('textbox', { name: typed.field }).fill(typed.value);
  await panel.getByRole('button', { name: /^Use the simulated hand, / }).click();
  await expect(rail.getByRole('button', { name: /^Step 1: .*, done$/ })).toBeVisible();
  await expect(title).toHaveText('Fit the forearm cuff');
  await expect(panel.getByRole('heading', { name: 'Why' })).toBeVisible();

  await panel.getByRole('button', { name: 'Fit the cuff…' }).click();
  for (const no of await panel.getByRole('radio', { name: 'No' }).all()) await no.check();
  await panel.getByRole('button', { name: 'Fit the cuff', exact: true }).click();
  await expect(title).toHaveText('Size the finger rings and linings');
  for (const [make, next] of [
    ['Make the rings and linings', 'Route the cables'],
    ['Make the hand piece and route the cables', 'Choose the springs'],
    ['Make the forearm piece and springs', 'Check the springs, the grip and the skin'],
  ]) {
    await panel.getByRole('button', { name: make, exact: true }).click();
    await expect(title).toHaveText(next);
    if (make !== 'Make the forearm piece and springs') continue;
    // The forearm piece takes the kernel seconds to build; meanwhile the view names it where nothing covers the note.
    const building = page.getByRole('status').filter({ hasText: 'Building the solid…' });
    await expect(building).toContainText('Building the solid… Forearm piece');
    expect(await building.evaluate(note => {
      const box = note.getBoundingClientRect();
      return note.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }), 'nothing covers the building note').toBe(true);
  }

  const checks = panel.getByRole('list', { name: 'Every check, the springs, the grip and finger force first' });
  await expect(checks.getByRole('listitem').first()).toContainText('Springs open the hand');
  if (!rerun && hand.fails.length) {
    // Plain words: how many fail, which, and what to change.
    await expect(panel).toContainText(`${hand.fails.length} of ${CHECKS} checks fail. The design is not to the standard until they pass.`);
    for (const label of hand.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('Fail');
    await expect(panel.getByRole('button', { name: 'Next step' })).toBeEnabled();
    // A wrist raised past the 70° a wrist goes fails the joint check in plain words until the figure is put back.
    const raise = panel.getByRole('textbox', { name: 'Wrist raised in use (°)' });
    const kept = await raise.inputValue();
    await raise.fill('80');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Joints stay in their range' })).toContainText('the wrist is raised 80° but a wrist goes 70° up at most');
    await raise.fill(kept);
    if (hand.fix) await panel.getByRole('textbox', { name: hand.fix.field }).fill(hand.fix.value);
  }
  if (hand.fails.length && !hand.fix) {
    // Nothing powered is offered in the springs' place: the figures are left for a clinician to judge.
    await expect(panel).toContainText(`${hand.fails.length} of ${CHECKS} checks fail.`);
    await expect(panel).toContainText('None of the springs fits this hand within every limit');
    for (const label of hand.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('a clinician should judge whether it can be worn');
    await expect(panel.getByRole('button', { name: /Wrist control/ })).toHaveCount(0);
    await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks${rerun ? '-rerun' : ''}.png`) });
    await panel.getByRole('button', { name: 'Next step' }).click();
    await expect(title).toHaveText('Try the cup grab and export the parts');
    await expect(panel.getByRole('button', { name: 'Play the cup grab', exact: true })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Export the parts', exact: true })).toBeDisabled();
    return { code: (await panel.getByText(/^HS4-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!, zip: null };
  }
  await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
  await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks${rerun ? '-rerun' : ''}.png`) });
  if (!rerun && hand.stiffer) {
    // A stiffer finger, typed with the hand's measurements, needs the pieces made again: Update to these measurements
    // fits the stronger springs it takes, and once a check fails the figure can be typed back on the checks step and the
    // pieces updated again to the design that passed.
    const stiffness = panel.getByRole('textbox', { name: 'Finger stiffness at each knuckle (N·m)' });
    const springs = checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' });
    await rail.getByRole('button', { name: /^Step 1: / }).click();
    await expect(title).toHaveText('Measure the hand and forearm');
    const kept = await stiffness.inputValue();
    await stiffness.fill(hand.stiffer.value);
    await rail.getByRole('button', { name: /^Step 6: / }).click();
    await expect(title).toHaveText('Check the springs, the grip and the skin');
    await expect(panel).toContainText(`Update the pieces to these figures first. As the design stands, ${hand.stiffer.fails.length} of ${CHECKS} checks fail.`);
    await panel.getByRole('button', { name: 'Update to these measurements' }).click();
    await expect(panel).toContainText(`${hand.stiffer.fails.length} of ${CHECKS} checks fail. The design is not to the standard until they pass.`);
    for (const label of hand.stiffer.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('Fail');
    await expect(springs).toContainText(hand.stiffer.spring);
    await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks-stiffer.png`) });
    await stiffness.fill(kept);
    await expect(panel).toContainText('Update the pieces to these figures first. As the design stands, every check passes.');
    await panel.getByRole('button', { name: 'Update to these measurements' }).click();
    await expect(title).toHaveText('Check the springs, the grip and the skin');
    await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
  }
  if (!rerun) {
    // The springs open the hand against the relaxed wrist's own pull, nothing crosses the palm, and the skin is kept clear.
    await expect(checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' })).toContainText('relaxed wrist’s own pull shutting the fingers');
    // At the starting stiffness, a relaxed stroke hand's, the check names the study it comes from and the cable's lever.
    await expect(checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' })).toContainText('Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' })).toContainText(/Its cable turns the knuckle with a lever of \d+ mm or more with the finger straight/);
    await expect(checks.getByRole('listitem').filter({ hasText: 'Nothing in the palm' })).toContainText('Pass');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Nothing passes through the skin' })).toContainText('Pass');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Joints stay in their range' })).toContainText('Pass');
  }
  await panel.getByRole('button', { name: 'Next step' }).click();
  await expect(title).toHaveText('Try the cup grab and export the parts');

  if (!rerun) {
    await panel.getByRole('button', { name: 'Play the cup grab', exact: true }).click();
    const grab = page.getByRole('region', { name: 'Hand assist simulation' });
    await expect(grab).toContainText('Nothing is powered');
    await grab.getByRole('button', { name: 'Close the simulation' }).click();
    await expect(grab).toBeHidden();
  }
  const code = (await panel.getByText(/^HS4-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
  const exportParts = panel.getByRole('button', { name: 'Export the parts', exact: true });
  await expect(exportParts).toBeDisabled();
  await panel.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
  // Every printed part is meshed by the kernel in the browser first, about 6 s on a laptop.
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await exportParts.click();
  await expect(panel.getByText(new RegExp(`^Exporting \\d+ of ${PRINTS}…$`))).toBeVisible();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`hand-assist-${code}.zip`);
  await expect(panel).toContainText(`Downloaded hand-assist-${code}.zip: the print files and the design sheet.`);
  return { code, zip: readFileSync(await file.path()) };
}

const handStandard = (hand: Hand): Step => ({
  id: `hand-standard.${hand.name}`,
  title: hand.fails.length && !hand.fix
    ? `The ${hand.name} simulated hand (sample arm ${hand.arm}) taken through the hand assist standard from its photos to its checks, which say in plain words that the lightest spring that opens it presses its skin past the limits and offer nothing powered, and taken through again to the same design code`
    : `The ${hand.name} simulated hand (sample arm ${hand.arm}) taken through the hand assist standard from its photos to its parts, ${hand.fails.length ? 'failing in plain words until the wearer’s measured figure is typed, ' : ''}${hand.stiffer ? 'its pieces made again to a stiffer finger, which fails the skin checks in plain words, and back, ' : ''}and taken through again to the same design code and the same exported files`,
  run: async (context) => {
    const { expect, memory } = context;
    const first = await throughTheStandard(context, hand, false);
    const second = await throughTheStandard(context, hand, true);
    expect(second.code, 'the same hand and figures give the same design').toBe(first.code);
    if (first.zip && second.zip) {
      const files = unzip(first.zip);
      const sheet = files.get(`hand-assist-${first.code}/design-sheet.md`)?.toString() ?? '';
      expect(sheet).toMatch(new RegExp(`^# Hand assist ${first.code}\\n`));
      expect(sheet).toContain('Nothing is powered: no motor, no battery, no sensor.');
      const prints = [...files.keys()].filter(name => name.endsWith('.stl'));
      expect(prints).toHaveLength(PRINTS);
      // The forearm piece is one print file of its own.
      expect(prints).toContain(`hand-assist-${first.code}/print/Forearm piece.stl`);
      for (const name of prints) expect(files.get(name)!.subarray(0, 80).toString()).toContain('not a medical device');
      const again = unzip(second.zip);
      const differ = [...files.keys()].filter(name => !again.get(name)?.equals(files.get(name)!));
      expect(differ, 'the same design exports the same files, byte for byte').toEqual([]);
      expect([...again.keys()]).toEqual([...files.keys()]);
    }

    // Three hands, three designs.
    const others = Object.entries(memory).filter(([key]) => key.startsWith('hand-standard-code-')).map(([, code]) => code);
    expect(others).not.toContain(first.code);
    memory[`hand-standard-code-${hand.name}`] = first.code;
  },
});

/** The hand assist standard on three simulated hands, each taken through twice. Each step starts a design of its own. */
export const handStandardJourney: Journey = {
  id: 'hand-standard',
  title: 'The hand assist standard, from a simulated hand’s photos to its parts, the same every time',
  steps: HANDS.map(handStandard),
};

/** The standard on a right hand, taken through once. A journey of its own: the three left hands' job has no room for
 * a fourth step (docs/design-acceptance-gate.md, "Time limits"). */
export const handStandardRightJourney: Journey = {
  id: 'hand-standard-right',
  title: 'The hand assist standard on a right hand, from its photos to its parts',
  steps: [{
    id: 'hand-standard-right.arm-14',
    title: 'A right hand (sample arm 14) taken through the hand assist standard from its photos to its exported parts',
    run: async (context) => {
      const { zip, code } = await throughTheStandard(context, RIGHT_HAND, false);
      const files = unzip(zip!);
      context.expect([...files.keys()].filter(name => name.endsWith('.stl'))).toHaveLength(PRINTS);
      context.expect(files.get(`hand-assist-${code}/design-sheet.md`)?.toString()).toContain('| Which hand | Right |');
    },
  }],
};
