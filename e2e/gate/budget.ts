import { parse } from 'yaml';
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
 *
 * `arm-check` has the fifteen steps that moved out of `arm` (electronics plan to part roll-up): 142.6 s on CI in run
 * 52337959027 and about 154 s at the speed of PR 254's run 52355101292, 10.3 s a step, so 11 s a step, rounded up.
 * `arm` has its 51 steps left: 324.5 s on CI in run 52337959027 and about 353 s in run 52355101292, 6.9 s a step. Its 7 s
 * was set from a laptop run times 1.8, before the split, and kept.
 *
 * `arm-wire` keeps the figure its steps had when they were part of `arm-make`. `arm-make` has what is left of those
 * steps, the slow ones: its twelve took 283 s on CI (run 50552676080), more than 13.5 s a step allows.
 */
export const SLOW_STEP_SECONDS: Record<string, number> = {
  arm: 7,
  'arm-check': 11,
  'arm-wire': 13.5,
  'arm-make': 24,
  hand: 6.2,
  // Its 23 steps took 113.6 s on CI (run 51748495673), and 114.3 s in run 51853999128 without the car lab's steps.
  car: 5,
  // The car lab's first three steps took 16.6 s on CI (run 51853999128) when they were part of the car journey; with the
  // backend's start, about 2 s, which three steps share instead of 26, that is 6.2 s a step, rounded up. Run alone on CI,
  // its nine steps up to the top speed took 58.9 s (run 52141480220), 6.5 s a step. The warning lights beside the step
  // rail took 4.1 s to 5.8 s on a laptop over ten runs, about 11 s at the 1.98 ratio of run 52128248752 (44.1 s on CI
  // for seven steps that took 22.3 s on a laptop): ten steps in about 70 s. The two fuel on drive cycles steps took
  // 3.5 s and 4.4 s on a laptop, about 16 s at that ratio: twelve steps in about 86 s. The fuel step's tables in a
  // phone's window and 32 other window widths took 9.4 s, about 19 s: thirteen steps in about 105 s, 8.1 s a step,
  // rounded up.
  'car-lab': 8.5,
  // Its four steps walk the parts list's two views, its search and the model: over ten laptop runs 18.8 s to 20.1 s, of
  // which about 10 s for the last, which lays the list out in a phone's window and 26 other widths in both views. At the
  // 1.98 ratio of run 52128248752, 20.1 s is 39.8 s, 9.95 s a step, rounded up.
  'car-parts': 10,
  // Its five steps drive the car on the simulation's clock, at up to 60 times real time, but the overheating from 105 °C
  // at 10 times and the misfire in real time until its light flashes, about six seconds: over ten laptop runs 50.6 s to
  // 56.4 s, most near 52.5 s, of which 10.4 s to 13.1 s for the first with the page load and the engine's simulation.
  // At the 1.98 ratio of run 52128248752, 52.5 s is 104 s, 21 s a step.
  'car-drive': 21,
  // Its one step opens the Drive it step and brakes the cruising car to a stop at 10 times real time.
  'car-drive-stall': 21,
  // Its four steps read a drive's trouble codes and live data on the simulation's clock, the misfire monitor's count in
  // real time and at 10 times, and drag the schedule's odometer: over ten laptop runs 40.3 s to 43.0 s, of which about
  // 11 s for the codes, 14 s for the live data with 5 s of its clock timed, and 12 s for the phone's window and 56 other
  // widths. At the 1.98 ratio of run 52128248752, 43.0 s is 85 s, 21.3 s a step, rounded up.
  'car-service': 22,
  // Its nine steps open the car lab as a document tab, use its ribbon tab and status line, press two controls of Drive it
  // that stop acting once pressed, and tick each step's Try this items, driving the car at up to 60 times real time for
  // those of Drive it and Service: 39.1 s on a laptop. At the 1.98 ratio of run 52128248752 that is 77.4 s, 8.6 s a step,
  // rounded up.
  'car-guide': 9,
  forearm: 19,
  'forearm-sample': 47,
  'body-start': 24,
  // Each step takes one simulated hand through the standard twice from its photos, meshing 26 parts for each export.
  // On CI the median hand's took 126.6 s (run 51654940419), 2.06 times its 61.4 s on a laptop; at that ratio the small
  // hand's 76.9 s on the laptop is 158 s, and the two average 143 s a step.
  'hand-standard': 143,
  // The large hand's step, which also measures the small and median hands to tell the three designs apart: 85.5 s on
  // the laptop, 176 s at the same ratio.
  'hand-standard-large': 176,
  // One right hand through the standard once, with one export, given 96 s before CI measured it: 39.0 s in the same run.
  'hand-standard-right': 96,
  // Each step takes one simulated arm through the standard twice, drawing the arm and meshing 18 or 4 parts for each export:
  // the slowest of the three took 62.3 s on a laptop. Times 1.8, that is 112 s.
  'arm-standard': 112,
  'arm-standard-large': 112,
  // Nineteen steps of a seeded shift in the browser (ten when this was measured): 3.9 s to 5.0 s in all over ten runs on a busy laptop, so 0.9 s a step
  // times 1.8. The slowest single step, the first with the page load, took 1.8 s; 3 s a step leaves room for it.
  plant: 3,
  // The dish soap plant's whole workflow in eight steps, one seeded shift never restarted: 7.5 s in all on a busy
  // laptop, of which the first step's page loads take 2.4 s. Times 1.8 that is 13.5 s, 1.7 s a step; 3 s a step leaves
  // room for the step that plays the shift until its clock moves.
  'soap-plant': 3,
  // Sixteen steps of a seeded dish soap shift in the browser: 34 s in all in one run on a busy laptop, of which the
  // first step's page load and the shift played at five minutes a second take 12.7 s and a few seconds more, which a
  // slower runner does not stretch. 34 s times 1.8 is 61 s, 3.8 s a step; 5 s a step leaves room for a runner whose
  // clock ticks late while the shift plays. With the whole-workflow steps it would pass its job's share, so those are
  // a journey of their own.
  'soap-plant-shift': 5,
  // One right arm drawn in a new design and its elbow dragged, then the person turned to their back, side and front,
  // with no export: 7.6 s and 5.8 s on a laptop, 14 s times 1.8 for the slower step; given 30 s before CI measures it.
  'arm-standard-right': 30,
  // Two steps: both arms drawn and their codes read, then the legs' side choice. CI took 98.0 and 13.0 s (run 52805132181),
  // 55.5 s a step; given 60 s.
  'two-arms': 60,
  // Two steps: the whole body with both arms and both legs, then the hip standard closing back to the arms. CI took 84.3 and
  // 89.2 s in that run, 86.8 s a step; given 95 s.
  'two-arms-body': 95,
  // One step takes both arms' hands to their parts and exports each: 58 s on a laptop, 105 s times 1.8; given before CI
  // measures it.
  'two-hands': 105,
  // Each step works out one or two simulated wearers' suits in the browser and plays their scenarios on the lifelike body:
  // the slower of the two took 8.9 s on a laptop. Times 1.8, that is 16 s.
  'hips-standard': 16,
  // Two steps, each working out suits in the browser on the lifelike body, the second four of them and an export: 8.4 s
  // and 12.2 s on a laptop. The slower times 1.8 is 22 s.
  'suit-standard': 22,
  // Four simulated arms' out-of-the-way checks worked out in the browser, and the activities played on the person wearing
  // the arm assist, sixteen of them in real time in the first step, each reach stopped where the hand meets the body:
  // at most 53.9 s, 18.2 s and 9.7 s on a laptop in ten runs, 27.3 s a step. Times 1.8, that is 49.1 s, so 50 s.
  'arm-everyday': 50,
  // The small and the large right arms' out-of-the-way checks worked out in the browser, each with the doorway and the
  // bed shown: at most 18.7 s on a laptop in ten runs. Times 1.8, that is 34 s.
  'arm-everyday-right': 34,
  // Six simulated arms on a person 1550 mm tall, three a step, each drawn to that height, its out-of-the-way checks worked
  // out in the browser and the bed shown: 36.8 s to 44.5 s a step on a laptop in three runs, and in a fourth with other
  // work on it 111.6 s for the journey, 55.8 s a step. Times 1.8, that is 100 s.
  'arm-everyday-short': 100,
  // The median arm's step in a US customary project, then the arm tried in use there, which waits out one stop in real
  // time (2 s held, 9 s lowered): at most 12.7 s and 13.4 s on a laptop over ten runs, 26.1 s for the two. Times 1.8,
  // that is 47 s, 23.5 s a step; the 40 s a step set when the journey had its first step alone is kept.
  'arm-everyday-us': 40,
  // Three simulated arms a step for a person 1650 mm tall, each one's out-of-the-way checks worked out in the browser:
  // 40.2 s and 40.9 s on a laptop. Times 1.8, that is 74 s.
  'arm-everyday-shorter': 74,
  // The two small arms for a person 1600 mm tall, in one step: 25.1 s on a laptop. Times 1.8, that is 46 s.
  'arm-everyday-shorter-1600': 46,
  // The arm assist in use on the median arm: the first step draws it and works out its everyday checks, then waits out
  // one stop in real time (2 s held, 9 s lowered); the second waits out three, from the wearer's button, the app and an
  // empty battery. 18 to 23 s and 43 to 48 s on a laptop, 66 s at most for the two, times 1.8 is 120 s, 60 s a step.
  'arm-oversight': 60,
  // The suit in use: each of the first two steps works a suit out in the browser and waits out a stop in real time (2 s
  // held, 9 s lowered), the second after a 2 s push and a 3 s lift; the third has nothing powered. 23.0 s, 21.7 s and
  // 4.1 s on a laptop. The slowest times 1.8 is 41.4 s, so 42 s.
  'suit-in-use': 42,
};

/**
 * What every job pays once, against the same limit, before its first test starts: Playwright builds the app and starts
 * its preview server. Measured from `playwright test` starting to the first test starting: 3 to 5 s on CI runners (runs
 * 50150858050, 50159099030 and 50162527394); this is twice the slowest. The backend starts inside each test, so the step
 * and file times already hold it.
 */
export const STARTUP_SECONDS = 10;

/**
 * The matrix entries that run test files and no journey, by their `journey` id: the time those files take on a slow
 * runner. `e2e/reference-features.gate.ts` holds five reference features tests. On the slowest of eleven CI runs
 * (50465230667) the first three took 42.6 s, the two workspace scroll tests 8.3 s and the ratchet tests a few
 * milliseconds: 51 s. The other two are newer than that run. In CI run 50476994549 the counterbored hole test took
 * 10.1 s and the shaft keyway and ring groove test 8.0 s, while the first three took 28.4 s; scaled by 42.6 / 28.4 to
 * the slowest runner, the two take 27 s. The seal grooves test (`e2e/seal-grooves.gate.ts`) took 17.5 s on a busy
 * laptop, the fastest of ten runs; times 1.8, that is 32 s. The two fittings tests (`e2e/fittings.gate.ts`) took 14 s
 * on a laptop; times 1.8, that is 26 s. They have a job of their own, since the first one has no room for them. The
 * two tests of files written while read (`e2e/written-while-read.gate.ts`) run in that job: over ten runs on a laptop
 * the save test took 2.6 s to 2.8 s and the rename test 2.7 s to 2.9 s, and the slowest run seen of either was the save
 * test's first run on a busier laptop, 4.6 s; times 1.8, that is 9 s for each. The pan of the classic cockpit's view
 * (`e2e/view-pan.gate.ts`) runs there too: 1.3 s to 1.7 s over ten runs on a laptop; times 1.8, rounded up, 4 s. So
 * does closing the arm assist standard's panel beside the 3D view (`e2e/view-resize.gate.ts`): 5.8 s to 6.2 s over ten
 * runs on a laptop; times 1.8, rounded up, 12 s.
 *
 * The two pin joint tests (`e2e/pin-joints.gate.ts`) have no CI run to measure yet: on a busy laptop the slowest runs
 * seen took 14.3 s and 13.8 s; times 1.8, that is 51 s. With them the first job would pass its share, so they run in
 * one of their own.
 *
 * The two tests of a failed step's report (`e2e/failed-step-report.gate.ts`) run in that job. Each starts a gate run of
 * its own: on a busy laptop they took 17.7 s and 1.5 s, of which 15 s are waits no runner stretches (the ten seconds
 * the runner gives a screenshot, and five that Chromium takes to close a page that does not answer); times 1.8, that
 * is 35 s. Its test of a pending step after the browser has ended took at most 2.2 s over ten runs on a laptop; times
 * 1.8, that is 4 s. Its two tests of the video runner, on a page that has stopped answering and on one whose renderer
 * has crashed, took at most 10.1 s and 2.2 s over those runs, of which 8 s are such waits (the click's second, the two
 * seconds the video test gives a screenshot and the five to close the page); times 1.8, that is 23 s.
 */
export const SLOW_FILES_SECONDS: Record<string, number> = {
  ratchet: 51 + 27 + 32,
  fittings: 26 + 9 + 9 + 4 + 12,
  pins: 51 + 35 + 4 + 23,
};

/** A job is to run for no more than this share of its limit, so a slower runner does not fail a good run. */
export const HEADROOM = 0.7;

export interface JobEntry {
  journey: string;
  limitMinutes: number;
  stepMinutes: number;
  /** The test files the entry runs instead of a journey. */
  files?: string;
}

interface MatrixEntry {
  journey?: unknown;
  limit_minutes?: unknown;
  step_minutes?: unknown;
  files?: unknown;
}

/** The matrix entries of the `design-gate-journey` job in ci.yml. */
export function journeyJobs(workflow: string): JobEntry[] {
  const include: unknown = parse(workflow)?.jobs?.['design-gate-journey']?.strategy?.matrix?.include;
  if (!Array.isArray(include)) return [];
  return include.map((entry: MatrixEntry) => ({
    journey: String(entry.journey),
    limitMinutes: Number(entry.limit_minutes),
    stepMinutes: Number(entry.step_minutes),
    files: typeof entry.files === 'string' ? entry.files : undefined,
  }));
}

/** One message per journey without exactly one job, and per job with no measured time or too little room in its limit. */
export function budgetProblems(journeys: Journey[], workflow: string): string[] {
  const jobs = journeyJobs(workflow);
  const problems: string[] = [];
  for (const journey of journeys) {
    const count = jobs.filter((job) => job.files === undefined && job.journey === journey.id).length;
    if (count !== 1) {
      problems.push(`Journey ${journey.id} must have exactly one entry in the matrix of the design-gate-journey job in .github/workflows/ci.yml, and has ${count}.`);
    }
  }
  for (const job of jobs) {
    const name = job.files === undefined ? `journey ${job.journey}` : `entry ${job.journey} (${job.files})`;
    const journey = job.files === undefined ? journeys.find((candidate) => candidate.id === job.journey) : undefined;
    const step = SLOW_STEP_SECONDS[job.journey];
    const seconds = job.files !== undefined ? SLOW_FILES_SECONDS[job.journey] : journey && step !== undefined ? journey.steps.length * step : undefined;
    if (job.files === undefined && !journey) {
      problems.push(`ci.yml runs journey ${job.journey}, which does not exist.`);
    } else if (seconds === undefined) {
      problems.push(`The matrix ${name} has no measured time in e2e/gate/budget.ts.`);
    } else if (!(job.limitMinutes > 0)) {
      problems.push(`The matrix ${name} has no limit_minutes.`);
    } else if (!(job.stepMinutes > job.limitMinutes)) {
      problems.push(`The step limit (step_minutes) of the matrix ${name} must be above its limit_minutes, so that a slow run ends itself and keeps its traces.`);
    } else {
      const slow = STARTUP_SECONDS + seconds;
      const room = job.limitMinutes * 60 * HEADROOM;
      if (slow > room) {
        const fix = job.files === undefined ? 'Split it into two journeys' : 'Move a file to a job of its own';
        problems.push(`The matrix ${name} would take ${Math.round(slow)} s on a slow runner with the app's start, over ${HEADROOM * 100}% of its ${job.limitMinutes} minute limit (${Math.round(room)} s). ${fix}; do not raise the limit.`);
      }
    }
  }
  return problems;
}

/** The gate file every journey entry runs (`GATE_FILES` in ci.yml when an entry names no `files`). */
export const JOURNEY_FILE = 'e2e/design-acceptance.gate.ts';

/** One message per gate file, as a path from the repository root, that no matrix entry of the journey job runs. */
export function unrunGateFiles(gateFiles: string[], workflow: string): string[] {
  const run = new Set([JOURNEY_FILE, ...journeyJobs(workflow).flatMap((job) => job.files?.split(/\s+/) ?? [])]);
  return gateFiles
    .filter((file) => !run.has(file))
    .map((file) => `No job runs ${file}: name it in the files of a matrix entry of the design-gate-journey job in .github/workflows/ci.yml.`);
}
