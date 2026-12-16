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
