import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { readProjectStorage, writeProjectStorage } from './projectStorage';
import type { Journey, JourneyResult, StepContext, StepResult } from './types';

export const RESULT_ATTACHMENT = 'gate-results';
const REQUIRED_TIMEOUT = 10_000;
const PENDING_TIMEOUT = 2_000;

/** The failed assertion and, when Playwright names one, the element it was waiting for. */
export const summarize = (error: unknown): string => {
  // Strip terminal colour codes so the job summary stays readable.
  // eslint-disable-next-line no-control-regex
  const lines = (error instanceof Error ? error.message : String(error)).replace(/\u001b\[[0-9;]*m/g, '').split('\n');
  const target = lines.map((line) => line.trim()).find((line) => /^(Locator:|- waiting for)/.test(line));
  return [lines[0], target?.replace(/^(Locator:|- waiting for)\s*/, '')].filter(Boolean).join(' at ');
};

/**
 * Runs a journey in order. Required steps share one page, like a user's session.
 * Pending steps are probed in a throwaway copy of that session so a half-built
 * feature can never disturb the required ones.
 */
export async function runJourney(
  journey: Journey,
  { browser, context, page, testInfo }: { browser: Browser; context: BrowserContext; page: Page; testInfo: TestInfo },
): Promise<void> {
  const memory: Record<string, string> = {};
  const results: StepResult[] = [];
  const outputPath = (name: string) => testInfo.outputPath(name);
  const stepContext = (stepPage: Page, timeout: number): StepContext => {
    stepPage.setDefaultTimeout(timeout);
    return { page: stepPage, expect: expect.configure({ timeout }), memory, outputPath };
  };
  let blockedBy: string | undefined;

  for (const step of journey.steps) {
    const base = { id: step.id, title: step.title, task: step.pending };
    if (blockedBy) {
      results.push({ ...base, status: 'not-run', error: `blocked by ${blockedBy}` });
      continue;
    }

    const started = Date.now();
    const took = () => ({ ms: Date.now() - started });

    if (step.pending) {
      let probe: BrowserContext | undefined;
      try {
        // Set up inside the try: once the browser has gone, this throws, and the step is then pending like any other
        // the probe cannot run, so the journey still ends with its results attached.
        probe = await browser.newContext({ storageState: await context.storageState() });
        const probePage = await probe.newPage();
        await writeProjectStorage(probePage, await readProjectStorage(page));
        await step.run(stepContext(probePage, PENDING_TIMEOUT));
        results.push({ ...base, ...took(), status: 'promotable' });
      } catch (error) {
        results.push({ ...base, ...took(), status: 'pending', error: summarize(error) });
      } finally {
        await probe?.close();
      }
      continue;
    }

    try {
      await test.step(`${step.id}: ${step.title}`, () => step.run(stepContext(page, REQUIRED_TIMEOUT)));
      results.push({ ...base, ...took(), status: 'passing' });
    } catch (error) {
      blockedBy = step.id;
      results.push({ ...base, ...took(), status: 'failed', error: summarize(error) });
      expect.soft(error, `${step.id} regressed`).toBeUndefined();
    }
  }

  const result: JourneyResult = { title: journey.title, steps: results };
  await testInfo.attach(RESULT_ATTACHMENT, { body: JSON.stringify(result), contentType: 'application/json' });

  if (blockedBy) {
    // Taken last, once the step's error and the results are with Playwright: a page the failed step left frozen or
    // crashed cannot be pictured, and that error ends the test. No step ran since, so the page is as the step left it.
    // Written to disk so CI uploads it with the trace.
    const screenshot = testInfo.outputPath(`${blockedBy}.png`);
    await page.screenshot({ path: screenshot, fullPage: true });
    await testInfo.attach(`${blockedBy}.png`, { path: screenshot, contentType: 'image/png' });
  }
}
