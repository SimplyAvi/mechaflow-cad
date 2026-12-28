import { expect, test, type Page } from '@playwright/test';
import { runJourney } from '../gate/runner';
import type { Journey } from '../gate/types';
import { openWorkspace } from '../journeys/shared';

/*
 * Journeys for `../failed-step-report.gate.ts`: in each, the workspace breaks at the start of the second step, which
 * then fails at its click, and the page can no longer be pictured afterwards. They run like the journeys of
 * `../design-acceptance.gate.ts`, one chosen by GATE_JOURNEY, without a backend: the workspace opens without one.
 */

const brokenBy = (id: string, title: string, breakPage: (page: Page) => Promise<void>): Journey => ({
  id,
  title,
  steps: [
    { id: `${id}.opens`, title: 'The workspace opens', run: openWorkspace },
    {
      id: `${id}.sample`,
      title: 'The sample assembly opens',
      run: async ({ page }) => {
        await breakPage(page);
        // One second, not the ten a step may wait: the click cannot land, and the wait these journeys are about is
        // the screenshot's.
        await page.getByRole('button', { name: 'Sample assembly' }).click({ timeout: 1_000 });
      },
    },
    { id: `${id}.after`, title: 'The workspace opens again', run: openWorkspace },
  ],
});

const journeys = [
  brokenBy('frozen', 'A step fails on a page that has stopped answering', async (page) => {
    // A script that never returns, as a runaway loop in the app would not. A click on such a page ends at its time
    // limit; an assertion would wait for the journey's.
    await page.evaluate(() => { setTimeout(() => { for (;;); }, 0); });
  }),
  brokenBy('crashed', 'A step fails on a page whose renderer has crashed', async (page) => {
    const crash = page.waitForEvent('crash');
    // Chromium's own crash page ends the renderer, and the navigation to it is refused.
    await expect(page.goto('chrome://crash')).rejects.toThrow();
    await crash;
  }),
];

for (const journey of journeys.filter((candidate) => candidate.id === process.env.GATE_JOURNEY)) {
  test(journey.title, async ({ browser, context, page }, testInfo) => {
    await runJourney(journey, { browser, context, page, testInfo });
  });
}
