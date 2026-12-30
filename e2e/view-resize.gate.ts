import { expect, test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';

/** What the 3D view's canvas held when an observer of its size was called, and at what width. */
interface Seen {
  width: number;
  /** The share of its pixels in the view's background colour, #eef1f4. */
  background: number;
  /** The share in neither that colour nor the cleared canvas's black: what is drawn on the background. */
  drawn: number;
}

/**
 * Closing a side panel widens the 3D view, and setting the view's size clears its canvas. When the view was drawn again
 * only on the next animation frame, the browser painted the cleared canvas first: in a recording of the arm assist, the
 * person and the parts they wear went blank for three frames as the standard's panel closed, with only the parts' names
 * left floating over the view.
 */
test("closing the arm assist standard's panel widens the 3D view with the person still drawn", async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    await page.goto(workspacePath);
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await dialog.getByRole('button', { name: 'Design for a person' }).click();
    for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) await dialog.getByRole('button', { name: region, exact: true }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await dialog.getByRole('radio', { name: 'Left' }).check();
    await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
    await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: /^Sample arm 12:/ }).click();
    const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(panel).toBeVisible();
    await expect(viewport).toHaveAttribute('data-worn-seen', 'front');
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    const narrow = await viewport.evaluate((canvas: HTMLCanvasElement) => canvas.width);

    // Resize observers are called in the order they were made, after the frame's animation callbacks and before the
    // page is painted, so this one, made after the view's own, reads the canvas as the frame the view widens shows it.
    // The copy is of the view's drawing buffer, which is black in a frame the view did not draw, as at the call that
    // observing makes, so only the widened sizes are judged.
    await viewport.evaluate((canvas: HTMLCanvasElement) => {
      const seen: Seen[] = [];
      Object.assign(window, { viewResizes: seen });
      new ResizeObserver(() => {
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const context = copy.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(canvas, 0, 0);
        const { data } = context.getImageData(0, 0, copy.width, copy.height);
        let background = 0, drawn = 0;
        for (let at = 0; at < data.length; at += 4) {
          const [red, green, blue] = [data[at]!, data[at + 1]!, data[at + 2]!];
          if (Math.abs(red - 0xee) <= 2 && Math.abs(green - 0xf1) <= 2 && Math.abs(blue - 0xf4) <= 2) background++;
          else if (red + green + blue > 0) drawn++;
        }
        const pixels = data.length / 4;
        seen.push({ width: canvas.width, background: background / pixels, drawn: drawn / pixels });
      }).observe(canvas);
    });
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toBeHidden();
    await expect.poll(() => viewport.evaluate((canvas: HTMLCanvasElement) => canvas.width), { message: 'the view widens' }).toBeGreaterThan(narrow);

    const widened = (await page.evaluate(() => (window as unknown as { viewResizes: Seen[] }).viewResizes)).filter((seen) => seen.width !== narrow);
    expect(widened.length, 'frames in which the view had widened').toBeGreaterThan(0);
    for (const seen of widened) {
      // The background shows around the person, and the person and what they wear are drawn on it.
      expect(seen.background, `the view's background at ${seen.width} px wide`).toBeGreaterThan(0.5);
      expect(seen.drawn, `the person drawn at ${seen.width} px wide`).toBeGreaterThan(0.02);
    }
  } finally {
    await stop();
  }
});
