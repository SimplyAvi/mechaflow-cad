import { expect, test, type Page } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';
import { openCoordinates, openExactValues } from './journeys/shared';

const commands = (page: Page) => page.getByRole('toolbar', { name: 'CAD commands' });
const command = (page: Page, name: string) => commands(page).getByRole('button', { name, exact: true }).click();
const tree = (page: Page) => page.getByRole('navigation', { name: 'Feature tree' });
const select = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
/** The option whose text starts like this, once the kernel has listed it. */
async function choose(page: Page, label: string, text: string) {
  const option = select(page, label).locator('option', { hasText: text }).first();
  await option.waitFor({ state: 'attached' });
  await select(page, label).selectOption((await option.getAttribute('value'))!);
}
async function point(page: Page, u: number, v: number) {
  await openCoordinates(page);
  await page.getByLabel('Point U (mm)').fill(String(u));
  await page.getByLabel('Point V (mm)').fill(String(v));
  await page.getByRole('button', { name: 'Add point' }).click();
}

/** A 40 by 30 plate, `depth` thick, with its Hole panel open on the top face. */
async function holedPlate(page: Page, name: string, depth: string) {
  await command(page, 'New part');
  const title = page.getByRole('textbox', { name: 'Document name' });
  await title.fill(name);
  await title.press('Enter');
  await command(page, 'Rectangle');
  await page.getByRole('button', { name: 'XY', exact: true }).click();
  await point(page, 0, 0);
  await point(page, 40, 30);
  await command(page, 'Finish sketch');
  await command(page, 'Extrude');
  await page.getByLabel('Extrusion depth (mm)').fill(depth);
  await page.getByRole('button', { name: 'Create extrusion' }).click();
  await command(page, 'Hole');
  await choose(page, 'Start face', 'Top face');
  await openExactValues(page);
}
async function makeHole(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create hole' }).click();
  await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();
  await command(page, 'Save');
  await expect(page.getByRole('contentinfo')).toContainText(`Saved ${name}`);
}

/**
 * A heat-set insert in the real app: the hole takes its size from the insert and says whether the insert would pull
 * out, Add fasteners presses the insert in and threads a screw into it, and both are listed.
 */
test('a hole is made for a threaded insert, which is placed with a screw threaded into it', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await holedPlate(page, 'Base plate', '12');
    const diameter = page.getByRole('textbox', { name: 'Diameter (mm)', exact: true });
    await select(page, 'Hole type').selectOption('insert');
    await select(page, 'Insert thread').selectOption('M4x0.7');
    await select(page, 'Insert length').selectOption('8.1');
    await expect(diameter).toHaveValue('5.7');
    await expect(page.getByText(/at least 2\.1 mm of wall round it/)).toBeVisible();
    await page.getByText('Will the insert pull out?').click();
    await page.getByRole('textbox', { name: 'Load pulling it out (N)' }).fill('200');
    await page.getByRole('textbox', { name: 'Part yield strength (MPa)' }).fill('40');
    await expect(page.getByRole('status').filter({ hasText: /^Pass\. The insert holds/ })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('insert-hole.png') });
    await makeHole(page, 'Base plate');

    await holedPlate(page, 'Lid', '4');
    await select(page, 'Screw size').selectOption('M4');
    await makeHole(page, 'Lid');

    await command(page, 'New assembly');
    for (const name of ['Base plate', 'Lid']) {
      await command(page, 'Insert component');
      await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
    }
    await command(page, 'Mate');
    const mate = page.getByRole('region', { name: 'New mate' });
    await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: 'Base plate' });
    await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
    await mate.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: 'Lid' });
    await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
    await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
    await mate.getByRole('button', { name: 'Create mate' }).click();

    await command(page, 'Add fasteners');
    const inserted = page.getByRole('article', { name: /threaded insert/ });
    const screwed = page.getByRole('article', { name: /^1 × M4 × \d+ screw with washer$/ });
    await expect(screwed).toContainText('insert');
    await page.screenshot({ path: testInfo.outputPath('insert-proposals.png') });
    await inserted.getByRole('button', { name: 'Accept', exact: true }).click();
    await screwed.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(tree(page).getByRole('button', { name: /M4 × 8\.1 heat-set threaded insert/ }).first()).toBeVisible();

    await commands(page).getByRole('tab', { name: /^Analyze/ }).click();
    await commands(page).getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks).toContainText('The insert holds');
    // An insert is wider than its hole on purpose: it is not told to be a misfit.
    await expect(checks).not.toContainText('does not go into');
    await page.screenshot({ path: testInfo.outputPath('insert-checks.png') });
  } finally {
    await stop();
  }
});

/**
 * The other fittings: a coupling modeled as its own part, a shaft end turned to its bore, a die spring pocket and a
 * retaining ring in a bore, each sized from its table and kept through a reload.
 */
test('a coupling and its shaft end, a spring pocket and a ring in a bore are sized from their tables', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New fitting');
    await select(page, 'Kind of part').selectOption('coupling');
    await select(page, 'Coupling size').selectOption('41.3');
    await select(page, 'Bore, one end').selectOption('16');
    await page.screenshot({ path: testInfo.outputPath('coupling-part.png') });
    await page.getByRole('button', { name: 'Apply' }).click();
    const coupling = /Jaw coupling 16 × \d+ mm, Ø41\.3/;
    await expect(tree(page).getByRole('button', { name: coupling })).toBeVisible();
    // Many times the insert's size, so it is framed again: a click beside it finds nothing and one on it,
    // in the middle of what the inspector leaves clear, takes it. A camera left where it was would be
    // inside the part and find it everywhere.
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await page.screenshot({ path: testInfo.outputPath('coupling-made.png') });
    const box = (await viewport.boundingBox())!;
    await page.mouse.click(box.x + 60, box.y + 160);
    await expect(viewport).toHaveAttribute('data-selected-id', '');
    await page.mouse.click(box.x + box.width * 3 / 8, box.y + box.height / 2);
    await expect(viewport).toHaveAttribute('data-selected-id', /./);

    await command(page, 'New shaft');
    await expect(tree(page).getByRole('button', { name: /^Extrude/ })).toBeVisible();
    await command(page, 'Coupling end');
    await choose(page, 'Shaft', 'Shaft ⌀ 20 mm');
    await select(page, 'Coupling size').selectOption('41.3');
    await select(page, 'Bore for this shaft').selectOption('16');
    await expect(page.getByText(/the last 18 mm of the shaft is turned to 16 mm/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('shaft-end.png') });
    await page.getByRole('button', { name: 'Cut shaft end' }).click();
    await expect(tree(page).getByRole('button', { name: /^Shaft end 1/ })).toBeVisible();
    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Shaft 1');

    await holedPlate(page, 'Spring seat', '30');
    await select(page, 'Hole type').selectOption('spring');
    await select(page, 'Hole for it').selectOption('16');
    await page.getByText('How far will it be pressed?').click();
    await page.getByRole('textbox', { name: 'Force on the spring (N)' }).fill('100');
    await expect(page.getByRole('status').filter({ hasText: /^Pass\. Pressed .* the spring holds/ })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('spring-hole.png') });
    await makeHole(page, 'Spring seat');

    await holedPlate(page, 'Hub', '20');
    await page.getByRole('textbox', { name: 'Diameter (mm)', exact: true }).fill('20');
    await page.getByRole('button', { name: 'Create hole' }).click();
    await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();
    await command(page, 'Ring groove');
    await choose(page, 'Shaft or bore', 'Bore ⌀ 20 mm');
    await expect(page.getByText(/DIN 472 - 20 × 1 retaining ring: groove ⌀ 21 mm, 1\.1 mm wide/)).toBeVisible();
    await page.getByRole('textbox', { name: 'From the end (mm)' }).fill('4');
    await page.screenshot({ path: testInfo.outputPath('bore-ring.png') });
    await page.getByRole('button', { name: 'Cut groove' }).click();
    await expect(tree(page).getByRole('button', { name: /^Ring groove 1/ })).toBeVisible();
    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Hub');

    await page.reload();
    await page.getByRole('button', { name: 'Open…' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Shaft 1/ }).first().click();
    await expect(tree(page).getByRole('button', { name: /^Shaft end 1/ })).toBeVisible();
    // The ribbon still fits on one row at the narrowest desktop width.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = await commands(page).locator('.ribbon-group').evaluateAll(groups => new Set(groups.map(group => Math.round(group.getBoundingClientRect().bottom))).size);
    expect(tops).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('narrow-ribbon.png') });
  } finally {
    await stop();
  }
});
