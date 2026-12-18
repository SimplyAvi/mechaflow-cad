import { expect, test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';

/**
 * Review starts by bringing a proposal card into view. That may scroll the queue, never the
 * workspace, which would cut off the headers and tabs with nothing to scroll them back.
 */
test('proposing loads and fixtures never scrolls the workspace', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    // A short window and the twelve-part sample, so the feature tree runs well past the workspace.
    await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto(workspacePath);
    await page.getByRole('button', { name: 'Sample assembly' }).click();
    for (const part of ['Base plate', 'Left rail support', 'Right rail support']) {
      await page.getByRole('button', { name: `Study of ${part}: No study` }).click();
      await page.getByRole('button', { name: `New study for ${part}` }).first().click();
      await page.getByRole('button', { name: 'Propose loads and fixtures' }).click();
      // The last card asked for sits too low in the queue for the queue alone to lift it.
      await expect(page.getByRole('complementary', { name: 'Proposals' }).locator('.proposal:focus')).toBeVisible();
      await expect.poll(() => page.getByRole('main', { name: '3D workspace' }).evaluate(stage => stage.scrollTop), { message: 'workspace scroll' }).toBe(0);
      await expect(page.getByRole('button', { name: 'Files', exact: true })).toBeInViewport({ ratio: 1 });
    }
  } finally {
    await stop();
  }
});

/**
 * In a short window, or with a notice above it, the Standard parts panel holds more than fits. Its insert button must
 * stay reachable by scrolling the panel, never fall past the workspace under the status bar where nothing can click it.
 */
test('the standard parts insert button stays reachable in a short window', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    await page.setViewportSize({ width: 1440, height: 560 });
    page.setDefaultTimeout(10_000);
    await page.goto(workspacePath);
    const commands = page.getByRole('toolbar', { name: 'CAD commands' });
    await commands.getByRole('button', { name: 'New assembly', exact: true }).click();
    await commands.getByRole('tab', { name: 'Assembly' }).click();
    await commands.getByRole('button', { name: 'Standard parts', exact: true }).click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await library.getByRole('searchbox', { name: 'Search parts' }).fill('608');
    await library.getByRole('option', { name: /608ZZ/ }).first().click();
    const insert = library.getByRole('button', { name: 'Insert', exact: true });
    // A trial click scrolls the button into view and fails if anything else, such as the status bar, would take the click.
    await insert.click({ trial: true, timeout: 5_000 });
    await expect(insert).toBeInViewport({ ratio: 1 });
  } finally {
    await stop();
  }
});
