/* The narrated walkthrough: four episodes on one project, run as a test and,
 * unless VIDEO_RECORD=0, recorded. See docs/walkthrough-video.md. */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { startBackend } from '../gate/backend';
import { workspacePath } from '../gate/environment';
import { idlePath, readProjectStorage, writeProjectStorage } from '../gate/projectStorage';
import type { StepContext } from '../gate/types';
import { design } from './design';
import { episodeSteps, outputDirectory, recording, runEpisode, syncFlash, wantedEpisodes, type Actions, type EpisodeId } from './film';
import { make } from './make';
import { glideBeforeActions, showPointer } from './pointer';
import { prove } from './prove';
import { wire } from './wire';

const episodes: [EpisodeId, Actions][] = [['design', design], ['prove', prove], ['wire', wire], ['make', make]];
const size = { width: 1440, height: 900 };

test('the walkthrough, step by step', async ({ browser, baseURL }) => {
  test.setTimeout(60 * 60_000);
  const wanted = wantedEpisodes();
  for (const folder of ['raw', 'exports', 'failures', 'storage']) mkdirSync(join(outputDirectory, folder), { recursive: true });
  const stop = await startBackend(join(outputDirectory, 'api-artifacts'));
  const context = await browser.newContext({
    baseURL, viewport: size, acceptDownloads: true, locale: 'en-US', timezoneId: 'UTC',
    reducedMotion: 'no-preference',
    ...(recording ? { recordVideo: { dir: join(outputDirectory, 'raw'), size } } : {}),
  });
  try {
    if (recording) await showPointer(context);
    let seeded = false;
    for (const [index, [episode, actions]] of episodes.entries()) {
      if (!wanted.includes(episode)) continue;
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      // Re-taking a later episode starts from the project as the one before it left it.
      const previous = episodes[index - 1]?.[0];
      if (previous && !wanted.includes(previous) && !seeded) {
        const saved = join(outputDirectory, 'storage', `${previous}.json`);
        if (!existsSync(saved)) throw new Error(`Run the ${previous} episode first: ${saved} is missing.`);
        await writeProjectStorage(page, JSON.parse(readFileSync(saved, 'utf8')));
      }
      seeded = true;
      if (recording) glideBeforeActions(page);
      await page.goto(workspacePath);
      await expect(page.getByRole('toolbar', { name: 'CAD commands' })).toBeVisible();
      const syncedAt = recording ? await syncFlash(page) : Date.now();
      const stepContext: StepContext = {
        page, expect: expect.configure({ timeout: 20_000 }), memory: {},
        outputPath: (name) => join(outputDirectory, 'exports', name),
      };
      try {
        await runEpisode(episode, episodeSteps(episode, actions), stepContext, syncedAt);
        // The app is left first: after a save it goes on tidying the project folder, and a file it removes while
        // the copy walks the folder stops the copy (NotFoundError). Once it is left, what is stored is what the next episode opens.
        await page.goto(idlePath);
        writeFileSync(join(outputDirectory, 'storage', `${episode}.json`), JSON.stringify(await readProjectStorage(page)));
      } finally {
        const video = page.video();
        await page.close();
        if (video) await video.saveAs(join(outputDirectory, 'raw', `${episode}.webm`));
      }
    }
  } finally {
    await context.close();
    await stop();
  }
});
