import { readFileSync } from 'node:fs';
import type { Journey, Step, StepContext } from '../gate/types';
import { newDesign, openWorkspace } from './shared';

/** A simulated hand, and what still fails on it once the wearer's looser finger is typed (docs/hand-assist-standard.md,
 * "The simulated hands"). */
interface Hand {
  arm: string;
  side: 'Left' | 'Right';
  /** What its pictures, and a left hand's step, are named by: a left hand's size, or the right hand's side. */
  name: 'small' | 'median' | 'large' | 'right';
  looser: string[];
}

/** Every check the standard holds a design to. */
const CHECKS = 15;
/** The printed parts: nine rings and their linings, the back-of-hand shell, its cover and its lining, the forearm
 * piece, the coil axle and the cuff's liner. */
const PRINTS = 24;
/** What fails on every hand at the starting pull, a relaxed stroke hand's: only the strongest spring opens the hand. */
const FAIL_AT_THE_START = [
  'Effort to close the hand', 'Pull on a finger at rest', 'Skin under the middle rings', 'Skin under the first rings', 'Knuckles, under the tongues',
  'Middle knuckles, under the tongues', 'Skin at rest',
];
/** The simulated wearer's finger, measured looser than the published stroke hand's: a fifth of the starting pull. */
const LOOSER_FINGER = { field: 'Pull that straightens a finger (N)', value: '0.4' };

const HANDS: readonly Hand[] = [
  // Even the lightest spring in the library presses the small hand's skin past the limits, and no figure of the
  // wearer's changes that: its checks say so, and its parts are not offered.
  { arm: '01', side: 'Left', name: 'small', looser: ['Skin under the middle rings', 'Skin under the first rings', 'Middle knuckles, under the tongues', 'Skin at rest'] },
  { arm: '12', side: 'Left', name: 'median', looser: [] },
  { arm: '24', side: 'Left', name: 'large', looser: [] },
];
const RIGHT_HAND: Hand = { arm: '14', side: 'Right', name: 'right', looser: [] };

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
 * played and the parts exported. The first time the wearer's looser finger is typed once the checks fail at the starting
 * figures, as a clinician would measure it, and the pieces are made again; the second time it is typed first, as it
 * would be once known. A hand that still fails stops at its checks, with its code and no parts.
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
  if (rerun) await panel.getByRole('textbox', { name: LOOSER_FINGER.field }).fill(LOOSER_FINGER.value);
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
  // By its whole label, since one label can be part of another: knuckles and middle knuckles.
  const item = (label: string) => checks.getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });
  await expect(checks.getByRole('listitem').first()).toContainText('Springs open the hand');
  if (!rerun) {
    // At the starting pull, a relaxed stroke hand's, the checks fail in plain words: how many, which, and where the
    // starting figure comes from.
    await expect(panel).toContainText(`${FAIL_AT_THE_START.length} of ${CHECKS} checks fail. The design is not to the standard until they pass.`);
    for (const label of FAIL_AT_THE_START) await expect(item(label)).toContainText('Fail');
    await expect(item('Springs open the hand')).toContainText('Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021');
    await expect(panel.getByRole('button', { name: 'Next step' })).toBeEnabled();
    await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks-start.png`) });
    // A wrist raised past the 70° a wrist goes fails the joint check in plain words until the figure is put back.
    const raise = panel.getByRole('textbox', { name: 'Wrist raised in use (°)' });
    const kept = await raise.inputValue();
    await raise.fill('80');
    await expect(item('Joints stay in their range')).toContainText('the wrist is raised 80° but a wrist goes 70° up at most');
    await raise.fill(kept);
    // The wearer's finger, measured looser, takes a lighter spring, so the pieces are made again to it.
    await panel.getByRole('textbox', { name: LOOSER_FINGER.field }).fill(LOOSER_FINGER.value);
    await expect(panel).toContainText('Update the pieces to these figures first');
    await panel.getByRole('button', { name: 'Update to these measurements' }).click();
    await expect(title).toHaveText('Check the springs, the grip and the skin');
  }
  if (hand.looser.length) {
    // Nothing powered is offered in the springs' place: the figures are left for a clinician to judge.
    await expect(panel).toContainText(`${hand.looser.length} of ${CHECKS} checks fail.`);
    await expect(panel).toContainText('None of the springs fits this hand within every limit');
    for (const label of hand.looser) await expect(item(label)).toContainText('a clinician should judge whether it can be worn');
    await expect(panel.getByRole('button', { name: /Wrist control/ })).toHaveCount(0);
    await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks${rerun ? '-rerun' : ''}.png`) });
    await panel.getByRole('button', { name: 'Next step' }).click();
    await expect(title).toHaveText('Try the cup grab and export the parts');
    await expect(panel.getByRole('button', { name: 'Play the cup grab', exact: true })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Export the parts', exact: true })).toBeDisabled();
    return { code: (await panel.getByText(/^HS3-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!, zip: null };
  }
  await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
  await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks${rerun ? '-rerun' : ''}.png`) });
  if (!rerun) {
    // The springs open the hand against the relaxed wrist's own pull, nothing crosses the palm, and the skin is kept clear.
    await expect(item('Springs open the hand')).toContainText('relaxed wrist’s own pull shutting the fingers');
    await expect(item('Nothing in the palm')).toContainText('Pass');
    await expect(item('Nothing passes through the skin')).toContainText('Pass');
    await expect(item('Joints stay in their range')).toContainText('Pass');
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
  const code = (await panel.getByText(/^HS3-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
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
  title: hand.looser.length
    ? `The ${hand.name} simulated hand (sample arm ${hand.arm}) taken through the hand assist standard from its photos to its checks, which fail in plain words at the starting figures and, with the wearer’s looser finger typed, say that even the lightest spring presses its skin past the limits and offer nothing powered, and taken through again to the same design code`
    : `The ${hand.name} simulated hand (sample arm ${hand.arm}) taken through the hand assist standard from its photos to its parts, failing in plain words at the starting figures until the wearer’s looser finger is typed, and taken through again to the same design code and the same exported files`,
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
    title: 'A right hand (sample arm 14) taken through the hand assist standard from its photos to its exported parts, failing in plain words at the starting figures until the wearer’s looser finger is typed',
    run: async (context) => {
      const { zip, code } = await throughTheStandard(context, RIGHT_HAND, false);
      const files = unzip(zip!);
      context.expect([...files.keys()].filter(name => name.endsWith('.stl'))).toHaveLength(PRINTS);
      context.expect(files.get(`hand-assist-${code}/design-sheet.md`)?.toString()).toContain('| Which hand | Right |');
    },
  }],
};
