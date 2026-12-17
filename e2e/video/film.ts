/* Runs the walkthrough's steps as a test and, when recording, holds each step for as
 * long as its narration takes. See docs/walkthrough-video.md. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, type Locator, type Page } from '@playwright/test';
import type { StepContext } from '../gate/types';
import type { EpisodeId } from './episodes';

export { episodeIds, wantedEpisodes, type EpisodeId } from './episodes';

export interface FilmStep {
  id: string;
  title: string;
  narration: string;
  /** What must be true when the step is done; `check` asserts it. */
  expected: string;
  actions: (context: StepContext) => Promise<void>;
  check: (context: StepContext) => Promise<void>;
}

export type Actions = Record<string, Pick<FilmStep, 'actions' | 'check'>>;

export const recording = process.env.VIDEO_RECORD !== '0';
export const outputDirectory = resolve(process.env.VIDEO_OUT || 'video-out');

interface Script { title: string; steps: { id: string; title: string; narration: string; expected: string }[] }

export const script = JSON.parse(readFileSync(new URL('./script.json', import.meta.url), 'utf8')) as Record<EpisodeId | 'inserts', Script>;

/** Joins an episode's words to what is done on screen; every step needs both. */
export const episodeSteps = (episode: EpisodeId, actions: Actions): FilmStep[] => script[episode].steps.map((words) => {
  const step = actions[words.id];
  if (!step) throw new Error(`${words.id} is in script.json but has no actions.`);
  return { ...words, ...step };
});

/** A pause that only matters to a viewer. */
export const beat = async (page: Page, milliseconds = 900): Promise<void> => {
  if (recording) await page.waitForTimeout(milliseconds);
};

/** Types where a viewer can follow it; a test run just fills. */
export const type = async (field: Locator, value: string): Promise<void> => {
  if (!recording) {
    await field.fill(value);
    return;
  }
  await field.click();
  await field.fill('');
  await field.pressSequentially(value, { delay: value.length > 40 ? 28 : 90 });
};

/** Takes the pointer off the ribbon, so its tooltip does not stay over the picture. */
export const rest = async (page: Page): Promise<void> => {
  if (recording) await page.mouse.move(640, 240);
};

/** Moves slowly down a long panel so it can be read. */
export const scrollThrough = async (page: Page, over: Locator, distance: number, pause = 220): Promise<void> => {
  await over.hover();
  for (let moved = 0; moved < distance; moved += 120) {
    await page.mouse.wheel(0, 120);
    await beat(page, pause);
  }
};

/** How long a step's result stays on screen, however long the work to get there took. */
const resultOnScreen = 2500;

/** The line being spoken: when it started and how long it lasts. */
let line = { started: 0, seconds: 0 };

/**
 * Waits until this much of the step's narration has been spoken, so that what is being
 * described is still on screen, and a click lands near the words that announce it.
 */
export const said = async (page: Page, fraction: number): Promise<void> => {
  const wait = line.started + line.seconds * fraction * 1000 - Date.now();
  if (recording && wait > 0) await page.waitForTimeout(wait);
};

/**
 * Scrolls a long list from its top to its end at the pace of the narration, between the fractions of the line given, so each
 * part of the list is on screen as the words reach it. The list is `over` or what scrolls inside it or around it; it is moved
 * itself, so the page behind it never moves when the list ends.
 */
export const scrollAlong = async (page: Page, over: Locator, from: number, to: number): Promise<void> => {
  await over.hover();
  const list = await over.evaluateHandle((element) => {
    const scrolls = (candidate: Element): boolean => candidate.scrollHeight > candidate.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(candidate).overflowY);
    const range = (candidate: Element): number => candidate.scrollHeight - candidate.clientHeight;
    const inside = [...element.querySelectorAll('*')].filter(scrolls).sort((a, b) => range(b) - range(a))[0];
    let around: Element | null = element;
    while (around && !scrolls(around)) around = around.parentElement;
    return inside ?? around ?? element;
  });
  const left = () => list.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);
  const steps = Math.max(1, Math.ceil(await left() / 120));
  for (let step = 0; step < steps && await left() > 0; step++) {
    await said(page, from + (to - from) * step / steps);
    await list.evaluate((element) => element.scrollBy({ top: 120, behavior: 'smooth' }));
    await beat(page, 60);
  }
  await list.dispose();
};

const narrationSeconds = (id: string): number => {
  const file = join(outputDirectory, 'narration', `${id}.wav`);
  if (!existsSync(file)) throw new Error(`No narration for ${id}. Run scripts/video/narrate.py first.`);
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
};

export interface Timeline {
  episode: EpisodeId;
  /** Seconds after the sync flash ended. */
  steps: { id: string; title: string; narration: string; start: number; end: number }[];
}

/** A magenta flash the assembly script finds in the video, to line the sound up with it. */
export const syncFlash = async (page: Page): Promise<number> => {
  await page.evaluate(() => new Promise<void>((done) => {
    const flash = document.createElement('div');
    flash.style.cssText = 'position:fixed;inset:0;background:#f0f;z-index:2147483647';
    document.body.append(flash);
    setTimeout(() => { flash.remove(); requestAnimationFrame(() => requestAnimationFrame(() => done())); }, 700);
  }));
  return Date.now();
};

/**
 * Runs the steps in order on one page. The first failed expectation stops the take,
 * leaving a screenshot and the step's name behind.
 */
export async function runEpisode(episode: EpisodeId, steps: FilmStep[], context: StepContext, syncedAt: number): Promise<void> {
  const timeline: Timeline = { episode, steps: [] };
  const timelineFile = join(outputDirectory, 'timeline', `${episode}.json`);
  mkdirSync(join(outputDirectory, 'timeline'), { recursive: true });
  for (const step of steps) {
    await test.step(`${step.id}: ${step.title}`, async () => {
      const started = Date.now();
      line = { started, seconds: recording ? narrationSeconds(step.id) : 0 };
      try {
        await step.actions(context);
        await step.check(context);
        if (await context.page.getByRole('tooltip').filter({ visible: true }).count()) await rest(context.page);
      } catch (error) {
        const screenshot = join(outputDirectory, 'failures', `${step.id}.png`);
        await context.page.screenshot({ path: screenshot });
        console.error(`${step.id} failed. Expected: ${step.expected} Screenshot: ${screenshot}`);
        throw error;
      }
      // As long as the narration, and long enough afterwards to see what happened.
      if (recording) await context.page.waitForTimeout(Math.max(resultOnScreen, (line.seconds + 0.8) * 1000 - (Date.now() - started)));
      timeline.steps.push({ id: step.id, title: step.title, narration: step.narration, start: (started - syncedAt) / 1000, end: (Date.now() - syncedAt) / 1000 });
      writeFileSync(timelineFile, `${JSON.stringify(timeline, null, 2)}\n`);
      console.log(`${step.id} ${step.title}: ok in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    });
  }
}
