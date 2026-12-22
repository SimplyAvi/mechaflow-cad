import { readFileSync } from 'node:fs';
import type { Journey, Step, StepContext } from '../gate/types';
import { newDesign, openWorkspace } from './shared';

/** A simulated hand, what fails on it at the standard's starting figures, and the wearer's measured figure that
 * makes it pass (docs/hand-assist-standard.md, "The simulated hands"). */
interface Hand {
  arm: string;
  side: 'Left' | 'Right';
  /** What its pictures, and a left hand's step, are named by: a left hand's size, or the right hand's side. */
  name: 'small' | 'median' | 'large' | 'right';
  fails: string[];
  /** A figure the clinician measured before the hand is used: a wearer whose wrist raises only so far. */
  start?: { field: string; value: string };
  fix?: { field: string; value: string; remakes: boolean };
}

const HANDS: readonly Hand[] = [
  { arm: '01', side: 'Left', name: 'small', fails: ['Skin under the middle rings', 'Skin under the first rings', 'Middle knuckles, under the tongues'], fix: { field: 'Pull that straightens a finger (N)', value: '0.8', remakes: false } },
  { arm: '12', side: 'Left', name: 'median', fails: [] },
  { arm: '24', side: 'Left', name: 'large', fails: ['Wrist up opens the hand'], start: { field: 'Comfortable wrist raise (°)', value: '25' }, fix: { field: 'Comfortable wrist raise (°)', value: '40', remakes: true } },
];
/** A right hand whose spring housing ends a fraction of a degree short of where two of the cuff's arcs meet. */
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
 * measure it; the second time it is typed first, as it would be once known.
 */
async function throughTheStandard(context: StepContext, hand: Hand, rerun: boolean): Promise<{ code: string; zip: Buffer }> {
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
    ['Make the spring housing and springs', 'Check wrist effort and finger force'],
  ]) {
    await panel.getByRole('button', { name: make, exact: true }).click();
    await expect(title).toHaveText(next);
  }

  const checks = panel.getByRole('list', { name: 'Every check, wrist effort and finger force first' });
  await expect(checks.getByRole('listitem').first()).toContainText('Wrist effort to open');
  if (!rerun && hand.fails.length) {
    // Plain words: how many fail, which, and what to change.
    await expect(panel).toContainText(`${hand.fails.length} of 14 checks fail. The design is not to the standard until they pass.`);
    for (const label of hand.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('Fail');
    await expect(panel.getByRole('button', { name: 'Next step' })).toBeEnabled();
    // A wrist raised past the 70° a wrist goes fails the joint check in plain words until the figure is put back.
    const raise = panel.getByRole('textbox', { name: 'Comfortable wrist raise (°)' });
    const kept = await raise.inputValue();
    await raise.fill('80');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Joints stay in their range' })).toContainText('the wrist is raised 80° but a wrist goes 70° up at most');
    await raise.fill(kept);
    await panel.getByRole('textbox', { name: hand.fix!.field }).fill(hand.fix!.value);
    if (hand.fix!.remakes) {
      await expect(panel).toContainText('Update the pieces to these figures first');
      await panel.getByRole('button', { name: 'Update to these measurements' }).click();
    }
  }
  await expect(panel).toContainText('All 14 checks pass. This design is to the standard.');
  await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks${rerun ? '-rerun' : ''}.png`) });
  if (!rerun) {
    // The relaxed wrist's own pull is counted in the effort, and the skin is kept clear.
    await expect(checks.getByRole('listitem').filter({ hasText: 'Wrist effort to open' })).toContainText('relaxed wrist’s own pull shutting the fingers');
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
  const code = (await panel.getByText(/^HS2-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
  const exportParts = panel.getByRole('button', { name: 'Export the parts', exact: true });
  await expect(exportParts).toBeDisabled();
  await panel.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
  // Every printed part is meshed by the kernel in the browser first: 26 of them, about 6 s on a laptop.
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await exportParts.click();
  await expect(panel.getByText(/^Exporting \d+ of 26…$/)).toBeVisible();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`hand-assist-${code}.zip`);
  await expect(panel).toContainText(`Downloaded hand-assist-${code}.zip: the print files and the design sheet.`);
  return { code, zip: readFileSync(await file.path()) };
}

const handStandard = (hand: Hand): Step => ({
  id: `hand-standard.${hand.name}`,
  title: `The ${hand.name} simulated hand (sample arm ${hand.arm}) taken through the hand assist standard from its photos to its parts, ${hand.fails.length ? 'failing in plain words until the wearer’s measured figure is typed, ' : ''}and taken through again to the same design code and the same exported files`,
  run: async (context) => {
    const { expect, memory } = context;
    const first = await throughTheStandard(context, hand, false);
    const files = unzip(first.zip);
    const sheet = files.get(`hand-assist-${first.code}/design-sheet.md`)?.toString() ?? '';
    expect(sheet).toMatch(new RegExp(`^# Hand assist ${first.code}\\n`));
    expect(sheet).toContain('Nothing is powered: no motor, no battery, no sensor.');
    const prints = [...files.keys()].filter(name => name.endsWith('.stl'));
    expect(prints).toHaveLength(26);
    for (const name of prints) expect(files.get(name)!.subarray(0, 80).toString()).toContain('not a medical device');

    const second = await throughTheStandard(context, hand, true);
    expect(second.code, 'the same hand and figures give the same design').toBe(first.code);
    const again = unzip(second.zip);
    const differ = [...files.keys()].filter(name => !again.get(name)?.equals(files.get(name)!));
    expect(differ, 'the same design exports the same files, byte for byte').toEqual([]);
    expect([...again.keys()]).toEqual([...files.keys()]);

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
    title: 'A right hand (sample arm 14), whose spring housing ends by a join in the cuff, taken through the hand assist standard from its photos to its exported parts',
    run: async (context) => {
      const { zip, code } = await throughTheStandard(context, RIGHT_HAND, false);
      const files = unzip(zip);
      context.expect([...files.keys()].filter(name => name.endsWith('.stl'))).toHaveLength(26);
      context.expect(files.get(`hand-assist-${code}/design-sheet.md`)?.toString()).toContain('| Which hand | Right |');
    },
  }],
};
