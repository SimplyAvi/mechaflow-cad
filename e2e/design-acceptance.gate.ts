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

// A journey is many features in one session and grows with each of them. Every step
// has its own timeout for a hang; this one only bounds the whole run on a slow runner.
test.describe.configure({ timeout: 8 * 60_000 });

for (const journey of journeys) {
  test(journey.title, async ({ browser, context, page }, testInfo) => {
    await runJourney(journey, { browser, context, page, testInfo });
  });
}
