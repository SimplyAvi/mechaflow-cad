import { test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { HEADROOM, SLOW_STEP_SECONDS } from './gate/budget';
import { runJourney } from './gate/runner';
import { journeys } from './journeys';
import type { Journey } from './gate/types';

let stopBackend: (() => Promise<void>) | undefined;

/** A journey grows with every step that gets built, so its time limit does too: its steps at the time each takes on
 * a slow runner (measured, see `gate/budget.ts`), with the room that keeps a good run from failing on a slower one.
 * What a step waits for still has its own, much shorter, limit. */
const journeyBudgetMs = (journey: Journey): number => (
  Math.ceil((journey.steps.length * (SLOW_STEP_SECONDS[journey.id] ?? 12)) / HEADROOM) * 1000
);

/** CI runs one journey to a job, named here; without it every journey runs, one after another. */
const only = process.env.GATE_JOURNEY;
if (only && !journeys.some((journey) => journey.id === only)) {
  throw new Error(`GATE_JOURNEY=${only} names no journey. They are: ${journeys.map((journey) => journey.id).join(', ')}.`);
}

// Playwright requires an object pattern here even when no fixture is used.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(async ({}, testInfo) => {
  stopBackend = await startBackend(testInfo.outputPath('api-artifacts'));
});

test.afterEach(async () => {
  await stopBackend?.();
  stopBackend = undefined;
});

for (const journey of journeys.filter((candidate) => !only || candidate.id === only)) {
  test(journey.title, async ({ browser, context, page }, testInfo) => {
    test.setTimeout(journeyBudgetMs(journey));
    await runJourney(journey, { browser, context, page, testInfo });
  });
}
