import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { Journey, Step, StepContext } from '../gate/types';
import { newDesign, openWorkspace, unzip } from './shared';

const CODE = /^SU1-[0-9A-F]{4}-[0-9A-F]{4}$/;
type Limb = 'arm-right' | 'arm-left' | 'leg-right' | 'leg-left';

const step = (panel: Locator, number: number) => panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const tile = (scope: Locator, name: string) => scope.locator('.suit-tiles div').filter({ hasText: name }).locator('dd');
const rows = (panel: Locator) => panel.getByRole('list', { name: 'Checks of the whole suit' }).getByRole('listitem');
const states = async (panel: Locator) => rows(panel).evaluateAll(items => items.map(item => (item as HTMLElement).dataset.state));
const code = async (panel: Locator) => (await panel.locator('[data-code]').getAttribute('data-code')) ?? '';

/** The limb picker opened from a new design, by the third way to start. */
export async function openPicker(context: StepContext): Promise<Locator> {
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Suit for a person' }).click();
  await context.expect(dialog.getByRole('heading', { name: 'Which limbs need help?' })).toBeVisible();
  return dialog;
}

/** A limb clicked on the picker's figure, where it is drawn. */
export async function clickLimb({ page }: StepContext, scope: Locator, limb: Limb): Promise<void> {
  const { x, y } = await scope.locator(`[data-limb="${limb}"]`).evaluate(element => { const box = element.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; });
  await page.mouse.click(x, y);
}

/** The picked suit sized on a simulated wearer and opened: the suit standard beside the lifelike body wearing it. */
export async function start({ page, expect }: StepContext, dialog: Locator, wearer: 'small' | 'middling' | 'large', name: string): Promise<Locator> {
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('heading', { name: `Who is the ${name.toLowerCase()} sized on?` })).toBeVisible();
  // Working a suit out holds the page for several seconds, ten and more on a slow runner, and a click waits for the page to answer; the code below is what says it is worked.
  await dialog.locator(`[data-wearer="${wearer}"]`).click({ noWaitAfter: true });
  const panel = page.getByRole('complementary', { name: 'Suit standard' });
  await expect(panel.locator('[data-code]')).toHaveText(CODE, { timeout: 60_000 });
  await expect(panel.locator('.standard-for')).toHaveText(name);
  await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(name);
  await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1, { timeout: 30_000 });
  return panel;
}

/** The suit sheet's ZIP, exported from the result. */
async function exported({ page, expect }: StepContext, panel: Locator): Promise<{ name: string; files: Map<string, Buffer> }> {
  await step(panel, 8).click();
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await panel.getByRole('button', { name: 'Export the suit sheet' }).click();
  const file = await download;
  await expect(panel.getByText(/the suit sheet, the parts list and the suit as data\.$/)).toBeVisible();
  return { name: file.suggestedFilename(), files: unzip(readFileSync(await file.path())) };
}

const wholeBody: Step = {
  id: 'suit-standard.whole-body',
  title: 'A whole-body suit designed from the limb picker: both arms and both legs picked, the core, four modules and the battery listed, the suit worn on the lifelike middling wearer, each module run by its own standard, the seven whole-suit checks numbered on the body, the suit too heavy to stand up in failing with what would pass, the chin pad tried on the body and failing on presses by accident, and one suit code, parts list and export',
  run: async (context) => {
    const { page, expect, memory } = context;
    const dialog = await openPicker(context);
    await expect(dialog.getByRole('button', { name: 'Continue' })).toBeDisabled();
    // One limb on the figure, then the rest from the set.
    await clickLimb(context, dialog, 'arm-right');
    await expect(dialog.getByRole('checkbox', { name: 'Right arm' })).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'One arm' })).toHaveAttribute('aria-pressed', 'true');
    await expect(tile(dialog, 'Wearer’s stop')).toHaveText('Belt button');
    await dialog.getByRole('button', { name: 'Whole body' }).click();
    await expect(dialog.locator('.suit-worn li')).toHaveCount(6);
    await expect(dialog.locator('.suit-worn li strong')).toContainText(['Core', 'Right arm module', 'Left arm module', 'Right leg module', 'Left leg module', 'Battery and controller']);
    await expect(tile(dialog, 'Motors')).toHaveText('4');
    await expect(tile(dialog, 'Wearer’s stop')).toHaveText('Chin pad');
    const panel = await start(context, dialog, 'middling', 'Whole body suit');
    const bar = page.getByRole('group', { name: 'The suit on the wearer' });
    await expect(bar).toContainText('Whole body suit · simulated middling wearer');

    // Step 2: what is worn, weighed for this wearer.
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(/limbs/i);
    await expect(panel.locator('.suit-worn li')).toHaveCount(6);
    const weight = Number.parseFloat(await tile(panel, 'Weight').innerText());
    expect(weight, 'the whole-body suit with its back unit weighed').toBeGreaterThan(5);
    expect(weight).toBeLessThan(8);

    // Steps 4 and 5: each module by its own standard, with its own design code.
    await step(panel, 4).click();
    const arms = panel.getByRole('list', { name: 'Modules against AS-1' }).getByRole('listitem');
    await expect(arms).toHaveCount(2);
    for (const arm of await arms.all()) await expect(arm).toContainText(/Design code AS1-[0-9A-F]{4}-[0-9A-F]{4}/);
    await step(panel, 5).click();
    const legs = panel.getByRole('list', { name: 'Modules against HU-2' }).getByRole('listitem');
    // One cord family and one hip standard for both legs: one row.
    await expect(legs).toHaveCount(1);
    await expect(legs.first()).toContainText(/Design code HU2-[0-9A-F]{4}-[0-9A-F]{4}/);

    // Step 6: the suit as one thing. It is too heavy to stand up in, and says what would pass.
    await step(panel, 6).click();
    expect(await states(panel)).toEqual(['fail', 'pass', 'pass', 'pass', 'pass', 'pass', 'fail']);
    await expect(panel.locator('.suit-counts')).toHaveText('5 pass2 fail');
    const standing = rows(panel).nth(0);
    await expect(standing).toContainText('1. Standing up and sitting down');
    await expect(standing).toContainText(/What would pass: about \d\.\d kg or less added to the leg suit/);
    // The chin pad, tried on the simulated body: a dip of the chin reaches it, and looking down or a pillow presses it by accident.
    const stop = rows(panel).nth(6);
    await expect(stop).toContainText('7. A stop within reach');
    await expect(stop).toContainText('Chin pad: reached by a 25° dip of the chin, but 4 of 26 trials press it by accident');
    await expect(bar).toContainText('Whole-suit checks · numbers match the list');
    await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveAttribute('data-hips-marks', '1:fail 2:pass 3:pass 4:pass 5:pass 6:pass 7:fail');
    await rows(panel).nth(2).getByRole('button').first().click();
    await expect(page.locator('.suit-mark[data-selected="true"]')).toHaveText('3');
    await bar.getByRole('button', { name: 'Back' }).click();
    await expect(bar.getByRole('button', { name: 'Back' })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: 'Front' }).click();
    // The failing check leads to the arms, which are already the lightest their own checks allow.
    await standing.getByRole('button', { name: 'Show the lightest arms' }).click();
    await expect(panel.getByRole('list', { name: 'Modules against AS-1' })).toBeVisible();

    // Step 7: with both arms in modules the wearer's stop is the chin pad.
    await step(panel, 7).click();
    await expect(panel.getByRole('term').filter({ hasText: 'Wearer’s stop' }).locator('xpath=following-sibling::dd[1]')).toHaveText('Chin pad');

    // Step 8: not to the standard, with one code, one parts list and one export named for the suit.
    const suitCode = await code(panel);
    const { name, files } = await exported(context, panel);
    await expect(panel.locator('.standard-status')).toHaveAttribute('data-state', 'fail');
    await expect(panel.locator('.standard-status')).toContainText('This suit is not to the standard: 2 whole-suit checks fail');
    await expect(panel.getByRole('group', { name: 'What would make each failure pass' })).toContainText('Standing up and sitting down. About');
    await expect(panel.getByRole('group', { name: 'What would make each failure pass' })).toContainText('A stop within reach. No place on the chin’s forward path passes both');
    expect(name).toBe(`whole-body-suit-${suitCode}.zip`);
    expect([...files.keys()].sort()).toEqual(['parts.csv', 'suit-sheet.md', 'suit.json']);
    const sheet = files.get('suit-sheet.md')!.toString();
    expect(sheet).toMatch(new RegExp(`^# Whole body suit ${suitCode}\\n`));
    expect(sheet).toContain('Design draft, not a medical device.');
    expect(sheet).toContain('so the suit is not to the standard.');
    const listed = await panel.getByRole('table', { name: /^One parts list/ }).locator('tbody tr').count();
    // The file has a heading line and no row for the whole suit, which the table ends on.
    expect(files.get('parts.csv')!.toString().trim().split('\n')).toHaveLength(listed);
    expect(JSON.parse(files.get('suit.json')!.toString())).toMatchObject({ code: suitCode });
    memory['suit-standard-whole-body'] = suitCode;
  },
};

const mixes: Step = {
  id: 'suit-standard.mixes',
  title: 'One suit changed limb by limb: a left arm alone on the small wearer passes with the belt button by the free hand and the checks of other modules not part of it, two legs pass all seven with no motor, an arm and both legs is a suit of its own, and the same limbs give the same suit code again',
  run: async (context) => {
    const { expect, memory } = context;
    const dialog = await openPicker(context);
    await clickLimb(context, dialog, 'arm-left');
    await expect(dialog.getByRole('checkbox', { name: 'Left arm' })).toBeChecked();
    await expect(tile(dialog, 'Motors')).toHaveText('2');
    const panel = await start(context, dialog, 'small', 'Left arm suit');
    const limbs = panel.getByRole('group', { name: 'Limbs' }), sets = panel.getByRole('group', { name: 'Sets' });

    // One arm: the last limb stays, the checks between modules and of the legs' slides are not part of the suit, and the rest pass.
    const oneArm = await code(panel);
    await expect(limbs.getByRole('checkbox', { name: 'Left arm' })).toBeDisabled();
    await expect(tile(panel, 'Wearer’s stop')).toHaveText('Belt button');
    await step(panel, 6).click();
    expect(await states(panel)).toEqual(['pass', 'pass', 'pass', 'pass', 'not-part', 'not-part', 'pass']);
    await step(panel, 8).click();
    await expect(panel.locator('.standard-status')).toHaveText('Every module passes its own standard and all 5 whole-suit checks pass. This suit is to the standard.');

    // Two legs: no motor, no battery to stop, every check part of the suit.
    await step(panel, 2).click();
    await sets.getByRole('button', { name: 'Two legs' }).click({ noWaitAfter: true });
    await expect(panel.locator('.standard-for')).toHaveText('Both legs suit');
    await expect(panel.locator('[data-code]')).not.toHaveText(oneArm, { timeout: 60_000 });
    await expect(panel.locator('[data-code]')).toHaveText(CODE);
    const twoLegs = await code(panel);
    await expect(tile(panel, 'Motors')).toHaveText('0');
    await expect(tile(panel, 'Wearer’s stop')).toHaveText('Pull-tabs');
    await step(panel, 6).click();
    expect(await states(panel)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass']);
    const { name, files } = await exported(context, panel);
    expect(name).toBe(`both-legs-suit-${twoLegs}.zip`);
    expect(files.get('suit-sheet.md')!.toString()).toContain('every module passes its own standard and every whole-suit check passes, so the suit is to the standard.');

    // An arm with both legs: a mix no set names.
    await step(panel, 2).click();
    await limbs.getByRole('checkbox', { name: 'Left arm' }).click({ noWaitAfter: true });
    await expect(limbs.getByRole('checkbox', { name: 'Left arm' })).toBeChecked({ timeout: 60_000 });
    await expect(panel.locator('.standard-for')).toHaveText('Left arm and both legs suit');
    await expect(panel.locator('[data-code]')).not.toHaveText(twoLegs, { timeout: 60_000 });
    const mix = await code(panel);
    await expect(panel.locator('.suit-worn li')).toHaveCount(5);
    await expect(sets.getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(tile(panel, 'Wearer’s stop')).toHaveText('Belt button');

    // Back to the arm alone: the same limbs, wearer and arm give the same suit.
    await limbs.getByRole('checkbox', { name: 'Left leg' }).click({ noWaitAfter: true });
    await expect(limbs.getByRole('checkbox', { name: 'Left leg' })).not.toBeChecked({ timeout: 60_000 });
    await limbs.getByRole('checkbox', { name: 'Right leg' }).click({ noWaitAfter: true });
    await expect(limbs.getByRole('checkbox', { name: 'Right leg' })).not.toBeChecked({ timeout: 60_000 });
    await expect(panel.locator('.standard-for')).toHaveText('Left arm suit');
    await expect(panel.locator('[data-code]')).toHaveText(oneArm, { timeout: 60_000 });
    expect(new Set([oneArm, twoLegs, mix, memory['suit-standard-whole-body']]).size, 'four suits, four codes').toBe(4);
  },
};

export const suitStandardJourney: Journey = {
  id: 'suit-standard',
  title: 'The suit standard: a whole-body suit designed from the limb picker and checked as one thing, and one suit changed between one arm, two legs and a mix',
  steps: [wholeBody, mixes],
};
