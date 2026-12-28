import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type TestInfo } from '@playwright/test';

/*
 * Intent: when a journey step fails and the runner's full-page screenshot of the page then fails or times out, the
 * gate still reports which step failed and the step's own error. In a round of the plant journey the screenshot after
 * a failed step ended the test with "TimeoutError: page.screenshot: Timeout 10000ms exceeded", so the round's log
 * named no step and no error of its own. The video runner pictured a failed step's page the same way, before it
 * printed the step's line, and the gate's probe of a pending step was set up outside the runner's guard: each is held
 * to the same intent.
 *
 * Each test starts a run of its own, with the gate's or the video steps' config, runner and reporter and a real page
 * of the app, on steps whose page breaks or whose browser ends (`failed-step-report/`), and reads what that run
 * reported.
 */

const repoRoot = resolve(import.meta.dirname, '..');
const playwright = createRequire(import.meta.url).resolve('@playwright/test/cli');

interface Run {
  exitCode: number | null;
  /** What the run printed. */
  log: string;
  /** The job summary CI would show for the run. */
  summary: string;
}

async function run(config: string, settings: NodeJS.ProcessEnv, testInfo: TestInfo): Promise<Run> {
  const summaryPath = testInfo.outputPath('job-summary.md');
  const env: NodeJS.ProcessEnv = { ...process.env, GITHUB_STEP_SUMMARY: summaryPath, FORCE_COLOR: '0' };
  // In CI this test's own run has a job: the run it starts must neither raise that job's warnings nor take its limit.
  for (const name of ['GITHUB_ACTIONS', 'GATE_GLOBAL_TIMEOUT_MS', 'GATE_DEBUG']) delete env[name];
  const child = spawn(
    process.execPath,
    [playwright, 'test', '-c', resolve(import.meta.dirname, 'failed-step-report', config)],
    // Stopped a minute before this test's own time limit, so a run that never ends is ended and its log still read.
    { cwd: repoRoot, env: { ...env, ...settings }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 },
  );
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => { log += chunk.toString(); });
  const exitCode = await new Promise<number | null>((done, failed) => {
    child.once('error', failed);
    child.once('close', done);
  });
  const logName = config.replace('.config.ts', '-run.log');
  const logPath = testInfo.outputPath(logName);
  await writeFile(logPath, log);
  await testInfo.attach(logName, { path: logPath, contentType: 'text/plain' });
  // The gate's reporter writes no summary for a run in which no journey reported its steps.
  return { exitCode, log, summary: existsSync(summaryPath) ? await readFile(summaryPath, 'utf8') : '' };
}

const gateRun = (journey: string, testInfo: TestInfo, settings: NodeJS.ProcessEnv = {}): Promise<Run> =>
  run('gate.config.ts', { GATE_JOURNEY: journey, GATE_OUTPUT_DIR: testInfo.outputPath('gate-run'), ...settings }, testInfo);

const videoRun = (brokenPage: string, testInfo: TestInfo): Promise<Run> =>
  run('video.config.ts', { BROKEN_PAGE: brokenPage, VIDEO_RECORD: '0', VIDEO_OUT: testInfo.outputPath('video-out') }, testInfo);

/** The step lines of the run's log, each without its time: the result, the step's id and what the gate says of it. */
const stepLines = (log: string): string[] => log.split('\n')
  .filter((line) => /^ {2}(PASS|FAIL|pending|PROMOTE|not run) /.test(line))
  .map((line) => line.trim().replace(/\s+\d+\.\ds\s+/, ' ').replace(/\s+/g, ' '));

/** The step rows of the job summary, each without its time. */
const stepRows = (summary: string): string[] => summary.split('\n')
  .filter((line) => /^\| (PASS|FAIL|pending|PROMOTE|not run) \|/.test(line))
  .map((line) => line.replace(/\| \d+\.\ds \|/, '| |').replace(/ +/g, ' '));

for (const { id, title, ownError, screenshotError } of [
  {
    id: 'frozen',
    title: 'A step fails on a page that has stopped answering',
    ownError: "locator.click: Timeout 1000ms exceeded. at getByRole('button', { name: 'Sample assembly' })",
    // The error of the plant journey's round: the runner gives the screenshot the ten seconds a step may wait.
    screenshotError: 'TimeoutError: page.screenshot: Timeout 10000ms exceeded.',
  },
  {
    id: 'crashed',
    title: 'A step fails on a page whose renderer has crashed',
    ownError: "locator.click: Target crashed at getByRole('button', { name: 'Sample assembly' })",
    screenshotError: 'Error: page.screenshot: Target crashed',
  },
]) {
  // Playwright requires an object pattern here even when no fixture is used.
  // eslint-disable-next-line no-empty-pattern
  test(`the gate names the failed step and its own error: ${title.toLowerCase()}`, async ({}, testInfo) => {
    const run = await gateRun(id, testInfo);

    expect(run.log, 'the screenshot of the failed step is what failed next').toContain(screenshotError);
    expect(stepLines(run.log)).toEqual([
      `PASS ${id}.opens`,
      `FAIL ${id}.sample - ${ownError}`,
      `not run ${id}.after - blocked by ${id}.sample`,
    ]);
    expect(run.log).toContain(`${title}: 1 passing, 0 pending, 0 ready to promote, 1 failing, 1 not run`);
    expect(stepRows(run.summary)).toEqual([
      `| PASS | The workspace opens (\`${id}.opens\`) | | | |`,
      `| FAIL | The sample assembly opens (\`${id}.sample\`) | | | ${ownError} |`,
      `| not run | The workspace opens again (\`${id}.after\`) | | | blocked by ${id}.sample |`,
    ]);
    expect(run.exitCode).toBe(1);
  });
}

// eslint-disable-next-line no-empty-pattern
test('the gate names every step when the browser has ended before a pending step is probed', async ({}, testInfo) => {
  // GATE_DEBUG prints why each pending step did not pass.
  const run = await gateRun('gone', testInfo, { GATE_DEBUG: '1' });
  const closed = 'Target page, context or browser has been closed';

  expect(stepLines(run.log)).toEqual([
    'PASS gone.opens',
    'pending gone.probe [F1]',
    `FAIL gone.after - page.goto: ${closed}`,
  ]);
  const lines = run.log.split('\n');
  const probe = lines.findIndex((line) => /^ {2}pending .* gone\.probe /.test(line));
  expect(lines[probe + 1]?.trim(), 'the probe could not be set up').toBe(`browserContext.storageState: ${closed}`);
  expect(run.log).toContain('A pending step comes after the browser has ended: 1 passing, 1 pending, 0 ready to promote, 1 failing, 0 not run');
  expect(stepRows(run.summary)).toEqual([
    '| PASS | The workspace opens, and then the browser ends (`gone.opens`) | | | |',
    '| pending | The workspace opens in a copy of the session (`gone.probe`) | | F1 | |',
    `| FAIL | The workspace opens again (\`gone.after\`) | | | page.goto: ${closed} |`,
  ]);
  expect(run.exitCode).toBe(1);
});

/** The lines the video runner prints of its steps, each without its time. */
const videoStepLines = (log: string, episode: string): string[] => log.split('\n')
  .filter((line) => line.startsWith(`${episode}.`) || line.startsWith(`No screenshot of ${episode}.`) || line.startsWith('Screenshot: '))
  .map((line) => line.replace(/: ok in \d+\.\d s$/, ': ok').replace(/\s+/g, ' '));

/** The first line of each error Playwright's list reporter gives for a failed test. */
const reportedErrors = (log: string): string[] => log.split('\n')
  .filter((line) => /^ {4}\w*Error: /.test(line))
  .map((line) => line.trim());

for (const { id, title, ownError, screenshotError, reported } of [
  {
    id: 'frozen',
    title: 'A step fails on a page that has stopped answering',
    ownError: "locator.click: Timeout 1000ms exceeded. at getByRole('button', { name: 'Sample assembly' })",
    // The page's two seconds that `failed-step-report/broken-pages.film.ts` gives every wait.
    screenshotError: 'page.screenshot: Timeout 2000ms exceeded.',
    reported: 'TimeoutError: locator.click: Timeout 1000ms exceeded.',
  },
  {
    id: 'crashed',
    title: 'A step fails on a page whose renderer has crashed',
    ownError: "locator.click: Target crashed at getByRole('button', { name: 'Sample assembly' })",
    screenshotError: 'page.screenshot: Target crashed',
    reported: 'Error: locator.click: Target crashed',
  },
]) {
  // eslint-disable-next-line no-empty-pattern
  test(`the video steps name the failed step and its own error: ${title.toLowerCase()}`, async ({}, testInfo) => {
    const run = await videoRun(id, testInfo);

    expect(videoStepLines(run.log, id)).toEqual([
      `${id}.opens The workspace opens: ok`,
      `${id}.sample failed. Expected: The sample assembly is open in the workspace. Error: ${ownError}`,
      // What Playwright adds after the screenshot's error, what it was doing then, differs from run to run.
      expect.stringContaining(`No screenshot of ${id}.sample: ${screenshotError}`),
    ]);
    expect(reportedErrors(run.log), 'the error the test failed with').toEqual([reported]);
    expect(run.exitCode).toBe(1);
  });
}
