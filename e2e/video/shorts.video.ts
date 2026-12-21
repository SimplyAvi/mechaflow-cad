/* The short videos: each one a few steps in the real app, run as a test and, unless VIDEO_RECORD=0, recorded.
 * See docs/walkthrough-video.md. They need no backend. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { StepContext } from '../gate/types';
import { outputDirectory, recording, runEpisode, shortSteps, syncFlash } from './film';
import { glideBeforeActions, showPointer } from './pointer';
import { shorts, wantedShorts } from './shorts/index';

const size = { width: 1440, height: 900 };

for (const slug of wantedShorts()) {
  test(`the short ${slug}, step by step`, async ({ browser, baseURL }) => {
    test.setTimeout(30 * 60_000);
    for (const folder of ['raw', 'exports', 'failures']) mkdirSync(join(outputDirectory, folder), { recursive: true });
    const context = await browser.newContext({
      baseURL, viewport: size, acceptDownloads: true, locale: 'en-US', timezoneId: 'UTC',
      reducedMotion: 'no-preference',
      ...(recording ? { recordVideo: { dir: join(outputDirectory, 'raw'), size } } : {}),
    });
    try {
      if (recording) await showPointer(context);
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      if (recording) glideBeforeActions(page);
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Lay out a machine' })).toBeVisible();
      const syncedAt = recording ? await syncFlash(page) : Date.now();
      const stepContext: StepContext = {
        page, expect: expect.configure({ timeout: 20_000 }), memory: {},
        outputPath: (name) => join(outputDirectory, 'exports', name),
      };
      try {
        await runEpisode(slug, shortSteps(slug, shorts[slug]!), stepContext, syncedAt);
      } finally {
        const video = page.video();
        await page.close();
        if (video) await video.saveAs(join(outputDirectory, 'raw', `${slug}.webm`));
      }
    } finally {
      await context.close();
    }
  });
}
