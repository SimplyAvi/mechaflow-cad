import { expect, test, type Page } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';
import { openCoordinates, openExactValues } from './journeys/shared';

const commands = (page: Page) => page.getByRole('toolbar', { name: 'CAD commands' });
const command = (page: Page, name: string) => commands(page).getByRole('button', { name, exact: true }).click();
const tree = (page: Page) => page.getByRole('navigation', { name: 'Feature tree' });
const checksPanel = (page: Page) => page.getByRole('region', { name: 'Checks', exact: true });
async function choose(page: Page, label: string, text: string) {
  const select = page.getByRole('combobox', { name: label, exact: true });
  const option = select.locator('option', { hasText: text }).first();
  await option.waitFor({ state: 'attached' });
  await select.selectOption((await option.getAttribute('value'))!);
}
async function point(page: Page, u: number, v: number) {
  await openCoordinates(page);
  await page.getByLabel('Point U (mm)').fill(String(u));
  await page.getByLabel('Point V (mm)').fill(String(v));
  await page.getByRole('button', { name: 'Add point' }).click();
}

interface Block { name: string; width: number; depth: number; thick: number; pilotMm?: number }

/** A block on XY, with a round hole drawn in its sketch where `pilotMm` is given, in its middle. */
async function block(page: Page, { name, width, depth, thick, pilotMm }: Block) {
  await command(page, 'New part');
  const title = page.getByRole('textbox', { name: 'Document name' });
  await title.fill(name);
  await title.press('Enter');
  await command(page, 'Rectangle');
  await page.getByRole('button', { name: 'XY', exact: true }).click();
  await point(page, 0, 0);
  await point(page, width, depth);
  if (pilotMm) {
    await commands(page).getByRole('button', { name: 'Circle', exact: true }).click();
    await point(page, width / 2, depth / 2);
    await point(page, width / 2 + pilotMm / 2, depth / 2);
  }
  await command(page, 'Finish sketch');
  await command(page, 'Extrude');
  await page.getByLabel('Extrusion depth (mm)').fill(String(thick));
  await page.getByRole('button', { name: 'Create extrusion' }).click();
}

/** A hole for a pin in the middle of the top face. */
async function pinHole(page: Page, type: 'dowel' | 'clevis', size: number, x: number, y: number) {
  await command(page, 'Hole');
  await choose(page, 'Start face', 'Top face');
  await openExactValues(page);
  await page.getByRole('textbox', { name: /Center X/ }).fill(String(x));
  await page.getByRole('textbox', { name: /Center Y/ }).fill(String(y));
  await page.getByRole('combobox', { name: 'Hole type', exact: true }).selectOption('pin');
  await page.getByRole('combobox', { name: 'Pin', exact: true }).selectOption(type);
  await page.getByRole('combobox', { name: 'Pin size', exact: true }).selectOption(String(size));
  await page.getByRole('button', { name: 'Create hole' }).click();
  await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();
}

async function save(page: Page, name: string) {
  await command(page, 'Save');
  await expect(page.getByRole('contentinfo')).toContainText(`Saved ${name}`);
}

async function insert(page: Page, name: string) {
  await command(page, 'Insert component');
  await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
}

/** Put the pin in with Add fasteners and state the shear load across it. */
async function placePin(page: Page, loadN: number) {
  await command(page, 'Add fasteners');
  await page.getByRole('article', { name: /pin/ }).getByRole('button', { name: 'Accept', exact: true }).click();
  await tree(page).getByRole('button', { name: /(clevis|dowel) pin/ }).first().click();
  await command(page, 'Standard parts');
  const library = page.getByRole('complementary', { name: 'Standard parts' });
  await library.getByRole('button', { name: 'Check', exact: true }).click();
  const load = page.getByRole('textbox', { name: /Shear load/ });
  await load.fill(String(loadN));
  await load.press('Enter');
}

async function openChecks(page: Page) {
  await commands(page).getByRole('tab', { name: /^Analyze/ }).click();
  await commands(page).getByRole('button', { name: /^Checks/ }).click();
}
const pinRow = (page: Page) => checksPanel(page).getByRole('listitem').filter({ hasText: '(pin joint)', hasNotText: 'Required safety factor' });

/**
 * A pin's hole is read as it was made: a pilot drawn in the sketch and drilled out stays gone where a chamfer or a
 * slot has cut back the wall of the hole that replaced it.
 */
test('a pin in a chamfered hole and one through a slotted fork are judged by the holes that were made', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);

    await block(page, { name: 'Chamfered block', width: 40, depth: 30, thick: 20, pilotMm: 4 });
    await pinHole(page, 'dowel', 6, 20, 15);
    await command(page, 'Chamfer');
    for (const rim of [/^Top .*Hole 1/, /^Bottom .*Hole 1|Hole 1.*Bottom/]) await page.getByRole('checkbox', { name: rim }).first().check();
    await page.getByRole('textbox', { name: /Distance/ }).fill('1');
    await page.getByRole('button', { name: 'Create chamfer' }).click();
    await expect(tree(page).getByRole('button', { name: /^Chamfer 1/ })).toBeVisible();
    await save(page, 'Chamfered block');

    await block(page, { name: 'Slotted fork', width: 40, depth: 30, thick: 20, pilotMm: 4 });
    await commands(page).getByRole('tab', { name: 'Sketch' }).click();
    await command(page, 'New sketch');
    await choose(page, 'Or a flat face', 'Front face');
    await page.getByRole('button', { name: 'Sketch on face', exact: true }).click();
    await commands(page).getByRole('button', { name: 'Rectangle', exact: true }).click();
    await point(page, 10, 4);
    await point(page, 40, 16);
    await command(page, 'Finish sketch');
    await page.getByRole('button', { name: 'Cut…' }).click();
    await page.getByRole('button', { name: 'Create cut' }).click();
    await expect(tree(page).getByRole('button', { name: /^Cut 1/ })).toBeVisible();
    await pinHole(page, 'clevis', 6, 20, 15);
    await save(page, 'Slotted fork');

    for (const name of ['Chamfered block', 'Slotted fork']) {
      await command(page, 'New assembly');
      await insert(page, name);
      await placePin(page, 500);
      await openChecks(page);
      await expect(pinRow(page)).toContainText('will not shear off');
      await expect(pinRow(page)).not.toContainText('will not go through');
      await expect(pinRow(page).getByText('Pass', { exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    }
  } finally {
    await stop();
  }
});

/** A larger pin is offered only where its hole builds: here Ø10 would cut plates 9 mm wide in two. */
test('a larger pin is offered only where its hole can be made', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    const plates = ['Lower ear', 'Tongue', 'Upper ear'];
    for (const name of plates) {
      await block(page, { name, width: 9, depth: 30, thick: 5 });
      await pinHole(page, 'clevis', 6, 4.5, 15);
      await save(page, name);
    }
    await command(page, 'New assembly');
    for (const name of plates) await insert(page, name);
    for (let i = 1; i < plates.length; i++) {
      await command(page, 'Mate');
      const mate = page.getByRole('region', { name: 'New mate' });
      await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: plates[i - 1] });
      await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
      await mate.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: plates[i] });
      await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
      await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
      await mate.getByRole('button', { name: 'Create mate' }).click();
    }
    await placePin(page, 15000);
    await openChecks(page);
    await expect(pinRow(page)).toContainText('will shear off');
    await expect(pinRow(page)).toContainText('No larger clevis pin fits');
    await expect(pinRow(page)).toContainText('This would split the part into separate pieces');
    await expect(pinRow(page).getByRole('button', { name: /^Review:/ })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('no-size-fits.png') });

    // Asked for by hand, the same size is refused and nothing is put up for review.
    await commands(page).getByRole('tab', { name: /^Assembly/ }).click();
    await command(page, 'Standard parts');
    await page.getByRole('combobox', { name: 'Pin size', exact: true }).selectOption('10');
    await page.getByRole('button', { name: 'Review the change' }).click();
    await expect(page.getByRole('contentinfo')).toContainText('This would split the part into separate pieces');
    await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('refused-by-hand.png') });
  } finally {
    await stop();
  }
});
