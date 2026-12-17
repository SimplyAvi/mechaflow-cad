import { appendFileSync } from 'node:fs';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { HEADROOM } from './budget';
import { RESULT_ATTACHMENT } from './runner';
import type { JourneyResult, StepStatus } from './types';

const marks: Record<StepStatus, string> = {
  passing: 'PASS',
  failed: 'FAIL',
  pending: 'pending',
  promotable: 'PROMOTE',
  'not-run': 'not run',
};

const seconds = (ms: number | undefined): string => (ms === undefined ? '' : `${(ms / 1000).toFixed(1)}s`);

export default class GateReporter implements Reporter {
  private journeys: JourneyResult[] = [];
  private timings = new Map<string, { ms: number; limit: number }>();

  // The list reporter names a journey only when it ends; CI needs to know which one is running.
  onTestBegin(test: TestCase): void {
    console.log(`[stage] gate journey: ${test.title}`);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    // In CI the job's limit is Playwright's global time limit; a local run has only the test's own.
    this.timings.set(test.title, { ms: result.duration, limit: Number(process.env.GATE_GLOBAL_TIMEOUT_MS) || test.timeout });
    const body = result.attachments.find((attachment) => attachment.name === RESULT_ATTACHMENT)?.body;
    if (body) this.journeys.push(JSON.parse(body.toString()) as JourneyResult);
  }

  onEnd(): void {
    if (this.journeys.length === 0) return;
    const summary = ['## Design acceptance', '', '| Journey | Passing | Pending | Ready to promote | Failing | Not run | Time | Of its limit |', '| --- | --- | --- | --- | --- | --- | --- | --- |'];
    const details: string[] = [];
    for (const journey of this.journeys) {
      const count = (status: StepStatus) => journey.steps.filter((step) => step.status === status).length;
      const counts = (['passing', 'pending', 'promotable', 'failed', 'not-run'] as const).map(count);
      const timing = this.timings.get(journey.title);
      const share = timing ? timing.ms / timing.limit : undefined;
      summary.push(`| ${journey.title} | ${counts.join(' | ')} | ${seconds(timing?.ms)} | ${share === undefined ? '' : `${Math.round(share * 100)}%`} |`);
      if (timing && share !== undefined) {
        console.log(`\n${journey.title}: ${seconds(timing.ms)} of ${seconds(timing.limit)}, ${Math.round(share * 100)}% of its limit, ${seconds(timing.ms / journey.steps.length)} a step`);
        // A journey over its share of the limit passes today and fails on a slower runner: say so while it still passes.
        if (share > HEADROOM && process.env.GITHUB_ACTIONS) {
          console.log(`::warning title=Gate journey is close to its time limit::${journey.title} took ${Math.round(share * 100)}% of its limit (more than ${HEADROOM * 100}%). Split it, or find the slow steps in the step times.`);
        }
      }
      console.log(`\n${journey.title}: ${counts[0]} passing, ${counts[1]} pending, ${counts[2]} ready to promote, ${counts[3]} failing, ${counts[4]} not run`);
      details.push('', `<details><summary>${journey.title}: every step</summary>`, '', '| Result | Step | Time | Follow-up | Detail |', '| --- | --- | --- | --- | --- |');
      for (const step of journey.steps) {
        const detail = step.status === 'failed' || step.status === 'not-run' ? step.error ?? '' : '';
        console.log(`  ${marks[step.status].padEnd(8)} ${seconds(step.ms).padStart(6)} ${step.id}${step.task ? ` [${step.task}]` : ''}${detail ? ` - ${detail}` : ''}`);
        if (process.env.GATE_DEBUG && step.status === 'pending') console.log(`           ${step.error}`);
        details.push(`| ${marks[step.status]} | ${step.title} (\`${step.id}\`) | ${seconds(step.ms)} | ${step.task ?? ''} | ${detail.replaceAll('|', '\\|')} |`);
        if (step.status === 'promotable' && process.env.GITHUB_ACTIONS) {
          console.log(`::warning title=Design step ready to promote::${step.id} (${step.task}) now passes. Remove its pending marker and run npm run gate:promote.`);
        }
      }
      details.push('', '</details>');
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${[...summary, ...details].join('\n')}\n`);
    }
  }
}
