import { test } from '@playwright/test';
import { runJourney } from '../gate/runner';
import type { Journey } from '../gate/types';
import { openWorkspace } from '../journeys/shared';
import { clickSampleAssembly, endBrowser, pageBreaks } from './breaks';

/*
 * Journeys for `../failed-step-report.gate.ts`. They run like the journeys of `../design-acceptance.gate.ts`, one
 * chosen by GATE_JOURNEY, without a backend: the workspace opens without one.
 */

const journeys: Journey[] = Object.entries(pageBreaks).map(([id, { title, breakPage }]) => ({
  id,
  title,
  steps: [
    { id: `${id}.opens`, title: 'The workspace opens', run: openWorkspace },
    {
      id: `${id}.sample`,
      title: 'The sample assembly opens',
      run: async ({ page }) => {
        await breakPage(page);
        await clickSampleAssembly(page);
      },
    },
    { id: `${id}.after`, title: 'The workspace opens again', run: openWorkspace },
  ],
}));

journeys.push({
  id: 'gone',
  title: 'A pending step comes after the browser has ended',
  steps: [
    {
      id: 'gone.opens',
      title: 'The workspace opens, and then the browser ends',
      run: async (context) => {
        await openWorkspace(context);
        await endBrowser(context.page);
      },
    },
    // Pending only so that the runner probes it; the follow-up id is any.
    { id: 'gone.probe', title: 'The workspace opens in a copy of the session', pending: 'F1', run: openWorkspace },
    { id: 'gone.after', title: 'The workspace opens again', run: openWorkspace },
  ],
});

for (const journey of journeys.filter((candidate) => candidate.id === process.env.GATE_JOURNEY)) {
  test(journey.title, async ({ browser, context, page }, testInfo) => {
    await runJourney(journey, { browser, context, page, testInfo });
  });
}
