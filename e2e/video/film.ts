/* Runs a video's steps as a test and, when recording, holds each step for as long as its narration takes, no
 * longer. See docs/walkthrough-video.md. */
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
interface Short { cover: { step: string; line: string }; steps: Script['steps'] }

export const script = JSON.parse(readFileSync(new URL('./script.json', import.meta.url), 'utf8')) as Record<EpisodeId | 'inserts', Script>;
/** The short videos' words, by slug (shorts.json); the order they are watched in is series.json. */
export const shortWords = JSON.parse(readFileSync(new URL('./shorts.json', import.meta.url), 'utf8')) as Record<string, Short>;

const joined = (file: string, steps: Script['steps'], actions: Actions): FilmStep[] => steps.map((words) => {
  const step = actions[words.id];
  if (!step) throw new Error(`${words.id} is in ${file} but has no actions.`);
  return { ...words, ...step };
});

/** Joins an episode's words to what is done on screen; every step needs both. */
export const episodeSteps = (episode: EpisodeId, actions: Actions): FilmStep[] => joined('script.json', script[episode].steps, actions);

/** The same for one of the short videos. */
export const shortSteps = (slug: string, actions: Actions): FilmStep[] => {
  const words = shortWords[slug];
  if (!words) throw new Error(`${slug} has no words in shorts.json.`);
  return joined('shorts.json', words.steps, actions);
};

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

/**
 * How long a result stays on screen after the work that made it, at least. The narration usually keeps it up longer;
 * the assembly (scripts/video/pace.mjs) cuts whatever is left of a still screen once the words have ended.
 */
const resultOnScreen = 900;

/** How long after its last word a step is held before the next one starts. */
const afterTheWords = 0.4;

/** The line being spoken: when it started, how long it lasts and when each of its sentences begins. */
let line: { started: number; seconds: number; sentences: number[] } = { started: 0, seconds: 0, sentences: [] };
/** When the take's clock started (the end of the sync flash), and the stretches left out of the video so far in this step. */
let clock = 0;
let cuts: [number, number][] = [];

/**
 * Waits until this much of the step's narration has been spoken, so that what is being
 * described is still on screen, and a click lands near the words that announce it.
 */
export const said = async (page: Page, fraction: number): Promise<void> => {
  const wait = line.started + line.seconds * fraction * 1000 - Date.now();
  if (recording && wait > 0) await page.waitForTimeout(wait);
};

/**
 * Waits until the sentence with this index (counting from 0) of the step's narration begins, a moment early so the screen
 * is already doing what the sentence says. The sentence marks are written beside the narration by narrate.py; a recording of
 * your own has none, and its sentences are placed by their length.
 */
export const sentence = async (page: Page, index: number, early = 0.15): Promise<void> => {
  if (!recording) return;
  const at = line.sentences[index];
  if (at === undefined) throw new Error(`The narration has no sentence ${index + 1}: it has ${line.sentences.length}. Run scripts/video/narrate.py.`);
  const wait = line.started + (at - early) * 1000 - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
};

/**
 * Work that takes a while and has nothing to show, such as waiting for a calculation: left out of the video, and not
 * counted against the narration's clock, so the words stay with the picture they belong to.
 */
export const cut = async <T>(work: () => Promise<T>): Promise<T> => {
  const from = Date.now();
  const result = await work();
  if (recording) {
    cuts.push([(from - clock) / 1000, (Date.now() - clock) / 1000]);
    line.started += Date.now() - from;
  }
  return result;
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

/**
 * When each sentence of a line starts, estimated from its share of the text, for a line with no sentence marks (a recording
 * of your own). The sentences are cut where narrate.py cuts them, so the indexes `sentence` is given are the same.
 */
export const estimatedStarts = (text: string, seconds: number): number[] => {
  const found = text.trim().split(/\n\s*\n/).flatMap((paragraph) => paragraph.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"\u201c\u2018])/)).filter(Boolean);
  const total = found.reduce((sum, one) => sum + one.length, 0);
  let before = 0;
  return found.map((one) => {
    const start = total ? (seconds * before) / total : 0;
    before += one.length;
    return start;
  });
};

const narration = (id: string, text: string): { seconds: number; sentences: number[] } => {
  const file = join(outputDirectory, 'narration', `${id}.wav`);
  if (!existsSync(file)) throw new Error(`No narration for ${id}. Run scripts/video/narrate.py first.`);
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
  const marks = file.replace(/\.wav$/, '.json');
  const sentences = existsSync(marks) ? (JSON.parse(readFileSync(marks, 'utf8')) as { sentences: { start: number }[] }).sentences.map((mark) => mark.start) : estimatedStarts(text, seconds);
  return { seconds, sentences };
};

export interface Timeline {
  episode: string;
  /** Seconds after the sync flash ended. `cuts` are stretches of the step left out of the video. */
  steps: { id: string; title: string; narration: string; start: number; end: number; cuts: [number, number][] }[];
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
export async function runEpisode(episode: string, steps: FilmStep[], context: StepContext, syncedAt: number): Promise<void> {
  const timeline: Timeline = { episode, steps: [] };
  clock = syncedAt;
  const timelineFile = join(outputDirectory, 'timeline', `${episode}.json`);
  mkdirSync(join(outputDirectory, 'timeline'), { recursive: true });
  for (const step of steps) {
    await test.step(`${step.id}: ${step.title}`, async () => {
      const started = Date.now();
      cuts = [];
      line = { started, ...(recording ? narration(step.id, step.narration) : { seconds: 0, sentences: [] }) };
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
      // As long as the words, then a moment after them; and long enough to see what happened.
      if (recording) await context.page.waitForTimeout(Math.max(resultOnScreen, (line.seconds + afterTheWords) * 1000 - (Date.now() - line.started)));
      timeline.steps.push({ id: step.id, title: step.title, narration: step.narration, start: (started - syncedAt) / 1000, end: (Date.now() - syncedAt) / 1000, cuts });
      writeFileSync(timelineFile, `${JSON.stringify(timeline, null, 2)}\n`);
      console.log(`${step.id} ${step.title}: ok in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    });
  }
}
