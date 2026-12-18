import { expect, test, type Page } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';
import { openCoordinates, openExactValues } from './journeys/shared';

const commands = (page: Page) => page.getByRole('toolbar', { name: 'CAD commands' });
const command = (page: Page, name: string) => commands(page).getByRole('button', { name, exact: true }).click();
const tree = (page: Page) => page.getByRole('navigation', { name: 'Feature tree' });
/** The option whose text starts like this, once the kernel has listed it. */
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

/**
 * The reference features, in the real app with the real kernel: a plane of the user's own with a polygon drawn on it,
 * a pattern, and a thread, kept through a reload.
 */
test('a plane, a polygon pocket, a pattern and a thread are built, saved and reopened', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New part');
    await command(page, 'Rectangle');
    await page.getByRole('button', { name: 'XY', exact: true }).click();
    await point(page, 0, 0);
    await point(page, 80, 40);
    await command(page, 'Finish sketch');
    await command(page, 'Extrude');
    await page.getByLabel('Extrusion depth (mm)').fill('10');
    await page.getByRole('button', { name: 'Create extrusion' }).click();

    await command(page, 'Hole');
    await choose(page, 'Start face', 'Top face');
    await openExactValues(page);
    await page.getByLabel('Center X (mm)').fill('12');
    await page.getByLabel('Center Y (mm)').fill('12');
    await page.getByRole('textbox', { name: 'Diameter (mm)', exact: true }).fill('4.2');
    await page.getByRole('button', { name: 'Create hole' }).click();
    await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();

    await command(page, 'Linear pattern');
    await page.getByLabel('Spacing (mm)').fill('28');
    await page.getByLabel('Copies in all').fill('3');
    await page.getByRole('button', { name: 'Create pattern' }).click();
    await expect(tree(page).getByRole('button', { name: /Linear pattern 1\s*,\s*3 copies/ })).toBeVisible();

    await command(page, 'Thread');
    await choose(page, 'Hole or shaft', 'Hole 1 wall');
    await expect(page.getByLabel('Thread size')).toHaveValue('M5x0.8');
    await page.getByRole('button', { name: 'Add thread' }).click();
    await expect(tree(page).getByRole('button', { name: /Thread 1\s*,\s*M5x0\.8/ })).toBeVisible();

    await command(page, 'Datum plane');
    await choose(page, 'From', 'Top face');
    await page.getByRole('textbox', { name: 'Offset (mm)', exact: true }).fill('5');
    await page.getByRole('button', { name: 'Create plane' }).click();
    await page.getByRole('button', { name: 'Sketch on this plane' }).click();
    await expect(page.getByRole('heading', { name: 'Sketch on Plane 1' })).toBeVisible();
    await commands(page).getByRole('button', { name: 'Polygon', exact: true }).click();
    await point(page, 40, 28);
    await point(page, 48, 28);
    await command(page, 'Finish sketch');
    await page.getByRole('button', { name: 'Cut…' }).click();
    // The pocket reaches 3 mm into a solid 5 mm below the plane.
    await page.getByRole('radio', { name: 'To a depth' }).check();
    await expect(page.getByRole('checkbox', { name: 'Cut the other way' })).toBeChecked();
    await page.getByRole('textbox', { name: 'Depth (mm)', exact: true }).fill('8');
    await page.getByRole('button', { name: 'Create cut' }).click();
    await expect(tree(page).getByRole('button', { name: /^Cut 1/ })).toBeVisible();

    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Part 1');
    await page.reload();
    await page.getByRole('button', { name: 'Open…' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Part 1/ }).first().click();
    for (const row of [/Linear pattern 1\s*,\s*3 copies/, /Thread 1\s*,\s*M5x0\.8/, /Plane 1\s*,\s*Offset 5 mm/, /^Cut 1/]) {
      await expect(tree(page).getByRole('button', { name: row })).toBeVisible();
    }
    // Every command of the part fits on one row of the ribbon at the narrowest desktop width.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = await commands(page).locator('.ribbon-group').evaluateAll(groups => new Set(groups.map(group => Math.round(group.getBoundingClientRect().bottom))).size);
    expect(tops).toBe(1);
  } finally {
    await stop();
  }
});
