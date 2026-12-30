import { expect, test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { cockpitPath } from './gate/environment';

/**
 * Shift-drag pans the classic cockpit's 3D view, and the browser reads the same Shift press as extending the text
 * selection from the caret. A pan right after typing in a field selected the field's whole text, so the next key typed
 * replaced it.
 */
test('a Shift-drag pan of the classic cockpit 3D view after filling a field selects no text', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    await page.goto(cockpitPath);
    const view = page.getByRole('img', { name: 'Visual CAD authoring canvas' });
    const field = page.getByRole('textbox', { name: 'What are you building?' });
    await field.fill('A two-joint robot arm');

    const line = view.locator('line.cad-grid-line').first();
    const lineAt = async () => [await line.getAttribute('x1'), await line.getAttribute('y1')];
    const before = await lineAt();
    const orbit = page.getByText(/orbit yaw -?\d+ degrees, pitch \d+ degrees/);
    const turned = await orbit.textContent();
    await page.keyboard.down('Shift');
    await view.dragTo(view, { sourcePosition: { x: 600, y: 300 }, targetPosition: { x: 680, y: 340 } });
    await page.keyboard.up('Shift');

    // It panned: the grid moved and the view did not turn.
    await expect.poll(lineAt).not.toEqual(before);
    await expect(orbit).toHaveText(turned!);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');
    expect(await field.evaluate((input: HTMLInputElement) => input.selectionEnd! - input.selectionStart!), 'characters of the field selected').toBe(0);
  } finally {
    await stop();
  }
});
