import { appendFileSync } from 'node:fs';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { RESULT_ATTACHMENT } from './runner';
import type { JourneyResult, StepStatus } from './types';

const marks: Record<StepStatus, string> = {
  passing: 'PASS',
  failed: 'FAIL',
  pending: 'pending',
  promotable: 'PROMOTE',
  'not-run': 'not run',
};

export default class GateReporter implements Reporter {
  private journeys: JourneyResult[] = [];

  // The list reporter names a journey only when it ends; CI needs to know which one is running.
  onTestBegin(test: TestCase): void {
    console.log(`[stage] gate journey: ${test.title}`);
  }

  onTestEnd(_test: TestCase, result: TestResult): void {
    const body = result.attachments.find((attachment) => attachment.name === RESULT_ATTACHMENT)?.body;
    if (body) this.journeys.push(JSON.parse(body.toString()) as JourneyResult);
  }

  onEnd(): void {
    if (this.journeys.length === 0) return;
    const summary = ['## Design acceptance', '', '| Journey | Passing | Pending | Ready to promote | Failing | Not run |', '| --- | --- | --- | --- | --- | --- |'];
    const details: string[] = [];
    for (const journey of this.journeys) {
      const count = (status: StepStatus) => journey.steps.filter((step) => step.status === status).length;
      const counts = (['passing', 'pending', 'promotable', 'failed', 'not-run'] as const).map(count);
      summary.push(`| ${journey.title} | ${counts.join(' | ')} |`);
      console.log(`\n${journey.title}: ${counts[0]} passing, ${counts[1]} pending, ${counts[2]} ready to promote, ${counts[3]} failing, ${counts[4]} not run`);
      details.push('', `<details><summary>${journey.title}: every step</summary>`, '', '| Result | Step | Follow-up | Detail |', '| --- | --- | --- | --- |');
      for (const step of journey.steps) {
        const detail = step.status === 'failed' || step.status === 'not-run' ? step.error ?? '' : '';
        console.log(`  ${marks[step.status].padEnd(8)} ${step.id}${step.task ? ` [${step.task}]` : ''}${detail ? ` - ${detail}` : ''}`);
        if (process.env.GATE_DEBUG && step.status === 'pending') console.log(`           ${step.error}`);
        details.push(`| ${marks[step.status]} | ${step.title} (\`${step.id}\`) | ${step.task ?? ''} | ${detail.replaceAll('|', '\\|')} |`);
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
