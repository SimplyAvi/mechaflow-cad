import { expect, test, type Page } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';
import { openCoordinates } from './journeys/shared';

const commands = (page: Page) => page.getByRole('toolbar', { name: 'CAD commands' });
const command = (page: Page, name: string) => commands(page).getByRole('button', { name, exact: true }).click();
const tree = (page: Page) => page.getByRole('navigation', { name: 'Feature tree' });
const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const verdict = (page: Page) => page.getByRole('status', { name: 'Seal check' });
const limits = (page: Page) => page.getByRole('list', { name: 'Seal limits' });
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
 * Seal grooves in the real app with the real kernel: one in a face and one round a shaft, each judged against its
 * standard, following a change of seal, failing with its margin when typed wrong, and kept through a reload.
 */
test('O-ring grooves are sized from the seal, checked, and reopened', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New part');
    await command(page, 'Circle');
    await page.getByRole('button', { name: 'XY', exact: true }).click();
    await point(page, 0, 0);
    await point(page, 30, 0);
    await command(page, 'Finish sketch');
    await command(page, 'Extrude');
    await page.getByLabel('Extrusion depth (mm)').fill('20');
    await page.getByRole('button', { name: 'Create extrusion' }).click();

    // A face seal: the published groove stands in the blank fields, and the ring passes in it.
    await command(page, 'Seal groove');
    await choose(page, 'Groove in', 'Top face');
    await expect(page.getByLabel('Groove depth (mm)')).toHaveAttribute('placeholder', '2 standard');
    await expect(verdict(page)).toHaveText('Within the limits: squeeze 24.5%');
    await expect(verdict(page)).toBeInViewport();
    await expect(limits(page)).toContainText('Squeeze 24.5%, within 18.9–29.9%');
    await page.getByRole('button', { name: 'Cut groove' }).click();
    await expect(tree(page).getByRole('button', { name: /^Seal groove 1\s*,\s*20 × 2\.65/ })).toBeVisible();

    // A ring too big for the face is refused, and the reason is on screen beside the button that was pressed.
    await command(page, 'Seal groove');
    await choose(page, 'Groove in', 'Top face');
    await page.getByLabel('Inside diameter (mm)').fill('56');
    const cut = page.getByRole('button', { name: 'Cut groove' });
    await cut.click();
    const refusal = panel(page, 'Seal groove').getByRole('alert');
    await expect(refusal).toContainText('runs off the face');
    await expect(refusal).toBeInViewport({ ratio: 1 });
    await expect(cut).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('refused-groove.png') });
    await page.getByRole('button', { name: 'Close editor' }).click();

    // Round the shaft, from the keyboard: the ring that fits is chosen for it.
    await command(page, 'Seal groove');
    await page.getByRole('combobox', { name: 'Seal', exact: true }).selectOption('as568');
    await choose(page, 'Groove in', 'Curved face');
    await expect(verdict(page)).toContainText('Within the limits');
    await expect(limits(page)).toContainText('Ring stretch on the shaft');
    await page.getByRole('button', { name: 'Cut groove' }).press('Enter');
    await expect(tree(page).getByRole('button', { name: /^Seal groove 2\s*,\s*AS568-\d{3}/ })).toBeVisible();

    // A thicker ring moves the groove with it.
    await tree(page).getByRole('button', { name: /^Seal groove 1/ }).dblclick();
    await page.getByRole('combobox', { name: 'Ring thickness' }).selectOption('3.55');
    await expect(page.getByLabel('Groove depth (mm)')).toHaveAttribute('placeholder', '2.7 standard');
    await expect(verdict(page)).toContainText('Within the limits');
    // A depth typed too deep fails, saying by how much.
    await page.getByLabel('Groove depth (mm)').fill('3.3');
    await expect(verdict(page)).toContainText('Outside the limits: squeeze');
    await expect(verdict(page)).toBeInViewport();
    await expect(limits(page)).toContainText('outside');
    await expect(limits(page)).toContainText('Make the groove shallower, or use a thicker ring.');
    await panel(page, 'Edit Seal groove 1').getByRole('button', { name: 'Apply' }).click();
    await expect(tree(page).getByRole('button', { name: /^Seal groove 1\s*,\s*20 × 3\.55/ })).toBeVisible();

    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Part 1');
    await page.reload();
    await expect(tree(page).getByRole('button', { name: /^Seal groove 2/ })).toBeVisible();

    // Checks holds one row for each groove, and the failing one is counted on its tab.
    await expect(page.getByRole('tab', { name: /^Analyze/ })).toHaveAccessibleName(/1 to fix/);
    await page.getByRole('tab', { name: /^Analyze/ }).click();
    await commands(page).getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' });
    const first = checks.getByRole('listitem').filter({ hasText: 'Seal groove 1' });
    await expect(first).toContainText('Fail');
    await expect(first).toContainText('Make the groove shallower');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Seal groove 2' })).toContainText('Pass');
    await page.screenshot({ path: testInfo.outputPath('seal-grooves.png') });
  } finally {
    await stop();
  }
});
