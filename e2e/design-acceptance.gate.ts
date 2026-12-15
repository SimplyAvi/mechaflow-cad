import { test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { runJourney } from './gate/runner';
import { journeys } from './journeys';

let stopBackend: (() => Promise<void>) | undefined;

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
    await runJourney(journey, { browser, context, page, testInfo });
  });
}
