import { test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { runJourney } from './gate/runner';
import { journeys } from './journeys';

let stopBackend: (() => Promise<void>) | undefined;

/** A journey grows with every step that gets built, so its time limit does too. What a step
 * waits for still has its own, much shorter, limit. */
const STEP_BUDGET_MS = 8_000;

// Playwright requires an object pattern here even when no fixture is used.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(async ({}, testInfo) => {
  stopBackend = await startBackend(testInfo.outputPath('api-artifacts'));
});

test.afterEach(async () => {
  await stopBackend?.();
  stopBackend = undefined;
});

for (const journey of journeys) {
  test(journey.title, async ({ browser, context, page }, testInfo) => {
    test.setTimeout(journey.steps.length * STEP_BUDGET_MS);
    await runJourney(journey, { browser, context, page, testInfo });
  });
}
