import type { Journey } from './types';

/**
 * CI runs every journey as a job of its own (`design-gate-journey` in `.github/workflows/ci.yml`), each with its own
 * clock. This is what keeps those clocks honest: the seconds a step takes on a slow runner, as measured, against the
 * limit its job is given.
 *
 * Measured with the gate's own per-step times (`npm run gate` prints them, and the CI summary lists them): a laptop
 * run, times 1.8, which is the slowest ratio seen between it and a CI runner (the whole arm took 396 s on the laptop
 * and between 540 s and 702 s on the runner), plus 30 s for the two journeys that run the part solver for real, which
 * the laptop had no solver for. To refresh a figure, take the journey's time from a slow CI run and divide it by its
 * steps.
 */
export const SLOW_STEP_SECONDS: Record<string, number> = {
  arm: 7,
  'arm-make': 13.5,
  hand: 6.2,
  car: 4.2,
};

/** A job is to run for no more than this share of its limit, so a slower runner does not fail a good run. */
export const HEADROOM = 0.7;

export interface JobEntry {
  journey: string;
  limitMinutes: number;
  stepMinutes: number;
}

/** The matrix entries of the journey job in ci.yml: `- journey: arm` followed by its `limit_minutes: 11`. */
export function journeyJobs(workflow: string): JobEntry[] {
  const jobs: JobEntry[] = [];
  // An entry runs to the next blank line; one with `files:` runs those test files and no journey.
  for (const raw of workflow.split(/^\s*- journey:\s*/m).slice(1)) {
    const block = raw.split(/\n\s*\n/)[0]!;
    if (/^\s*files:/m.test(block)) continue;
    const number = (key: string) => {
      const found = new RegExp(`^\\s*${key}:\\s*(\\d+)`, 'm').exec(block);
      return found ? Number(found[1]) : Number.NaN;
    };
    jobs.push({ journey: block.split(/\s/)[0]!, limitMinutes: number('limit_minutes'), stepMinutes: number('step_minutes') });
  }
  return jobs;
}

/** One message per journey that has no job, no measured step time, or too little room in its job's limit. */
export function budgetProblems(journeys: Journey[], workflow: string): string[] {
  const jobs = journeyJobs(workflow);
  const problems: string[] = [];
  for (const journey of journeys) {
    const job = jobs.filter((entry) => entry.journey === journey.id);
    const seconds = SLOW_STEP_SECONDS[journey.id];
    if (job.length !== 1) {
      problems.push(`Journey ${journey.id} must have exactly one entry in the matrix of the design-gate-journey job in .github/workflows/ci.yml, and has ${job.length}.`);
    } else if (seconds === undefined) {
      problems.push(`Journey ${journey.id} has no measured step time in e2e/gate/budget.ts.`);
    } else if (!(job[0]!.limitMinutes > 0)) {
      problems.push(`The matrix entry of journey ${journey.id} has no limit_minutes.`);
    } else if (!(job[0]!.stepMinutes > job[0]!.limitMinutes)) {
      problems.push(`The step limit (step_minutes) of journey ${journey.id} must be above its limit_minutes, so that a slow run ends itself and keeps its traces.`);
    } else {
      const slow = journey.steps.length * seconds;
      const room = job[0]!.limitMinutes * 60 * HEADROOM;
      if (slow > room) {
        problems.push(`Journey ${journey.id} would take ${Math.round(slow)} s on a slow runner, over ${HEADROOM * 100}% of its ${job[0]!.limitMinutes} minute limit (${Math.round(room)} s). Split it into two journeys; do not raise the limit.`);
      }
    }
  }
  for (const job of jobs) {
    if (!journeys.some((journey) => journey.id === job.journey)) problems.push(`ci.yml runs journey ${job.journey}, which does not exist.`);
  }
  return problems;
}
