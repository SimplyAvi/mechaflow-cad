import { expect, test } from '@playwright/test';
import { openWorkspace } from '../journeys/shared';
import { runEpisode, type FilmStep } from '../video/film';
import { clickSampleAssembly, pageBreaks } from './breaks';

/*
 * Video steps for `../failed-step-report.gate.ts`, run by the video runner as `npm run video:check` runs a short
 * video's: one page, the steps in order, nothing recorded. The one chosen by BROKEN_PAGE runs.
 */

const nothingMore = async (): Promise<void> => {};

for (const [id, { title, breakPage }] of Object.entries(pageBreaks).filter(([id]) => id === process.env.BROKEN_PAGE)) {
  const steps: FilmStep[] = [
    { id: `${id}.opens`, title: 'The workspace opens', narration: '', expected: 'The modeling workspace is shown.', actions: openWorkspace, check: nothingMore },
    {
      id: `${id}.sample`,
      title: 'The sample assembly opens',
      narration: '',
      expected: 'The sample assembly is open in the workspace.',
      actions: async ({ page }) => {
        await breakPage(page);
        await clickSampleAssembly(page);
      },
      check: nothingMore,
    },
    { id: `${id}.after`, title: 'The workspace opens again', narration: '', expected: 'The modeling workspace is shown.', actions: openWorkspace, check: nothingMore },
  ];

  test(title, async ({ page }, testInfo) => {
    // The videos give every wait twenty seconds, and the screenshot of a page that has stopped answering waits them
    // all. Two show the same here in less time; a page load keeps its twenty.
    page.setDefaultTimeout(2_000);
    page.setDefaultNavigationTimeout(20_000);
    const context = { page, expect: expect.configure({ timeout: 20_000 }), memory: {}, outputPath: (name: string) => testInfo.outputPath(name) };
    await runEpisode(id, steps, context, Date.now());
  });
}
