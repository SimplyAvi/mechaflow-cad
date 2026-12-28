/* What the car-plant series' videos share: the car plant's controls, found by the names a person reads on them. The plant
 * is seeded and opens paused at 06:00, so the same clicks reach the same screen on every take. */
import type { Locator, Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { beat, sentence } from '../film';

const pattern = (name: string): string => name.replace(/[()/.]/g, '\\$&');

export const floor = (page: Page): Locator => page.getByRole('group', { name: 'Car plant floor map' });
/** A station on the floor map by its name: its button reads the name, a colon and its state. */
export const station = (page: Page, name: string): Locator => floor(page).getByRole('button', { name: new RegExp(`^${pattern(name)}:`) });
export const levels = (page: Page): Locator => page.getByRole('navigation', { name: 'Plant levels' });
/** A button on the level bar, by the name it shows: Plant, a shop or a station. */
export const level = (page: Page, name: string): Locator => levels(page).getByRole('button', { name, exact: true });
export const shift = (page: Page): Locator => page.getByRole('toolbar', { name: 'Shift' });
export const clock = (page: Page): Locator => shift(page).locator('.plant-clock strong');
export const purpose = (page: Page): Locator => page.getByRole('region', { name: 'What this view is for' });
export const going = (page: Page): Locator => page.getByRole('region', { name: 'What is going on' });
export const nextStep = (page: Page): Locator => page.getByRole('region', { name: 'Your next step' });
export const figures = (page: Page): Locator => page.getByRole('region', { name: 'Shift so far' });
export const panel = (page: Page): Locator => page.getByRole('tabpanel');
/** A part of the open station's panel: Parts, Safety cell, Quality or Machines. */
export const section = (page: Page, name: string): Locator => panel(page).getByRole('region', { name, exact: true });
/** What the open station's panel says beside one of its own facts, such as Robots or Cycle; a machine's figures below
 * can share a name with one, as the framing gate's Robots does. */
export const fact = (page: Page, name: string): Locator =>
  panel(page).locator('.plant-facts').getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');
/** One machine on the open station's panel, by the heading it carries there. */
export const machine = (page: Page, name: string): Locator =>
  section(page, 'Machines').getByRole('article').filter({ has: page.getByRole('heading', { level: 4, name, exact: true }) });
/** The parts the open station makes or fits: `Made here` or `Fitted here`. */
export const parts = (page: Page, list: 'Made here' | 'Fitted here'): Locator =>
  section(page, 'Parts').locator('details').filter({ has: page.locator('summary', { hasText: new RegExp(`^${list} \\(\\d+\\)$`) }) });
export const cell = (page: Page, name: string): Locator => page.getByRole('region', { name: `Cell: ${name}` });
/** A cell's drawing from above, with its key below. */
export const drawing = (page: Page, name: string): Locator => cell(page, name).getByRole('figure', { name: `${name} from above` });
/** The key under a cell's drawing: one row for each group of robots or machines, by its letter. */
export const key = (page: Page, name: string): Locator => drawing(page, name).locator('.plant-cell-key li');
/** A figure in the shift so far, by its label: the value under it, then its note. */
export const figure = (page: Page, label: string): Locator =>
  figures(page).getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd');

export const alarms = (page: Page): Locator => page.getByRole('region', { name: 'Alarms' });
export const actingAs = (page: Page): Locator => page.getByRole('combobox', { name: 'Acting as' });
export const runOn = (page: Page): Locator => nextStep(page).getByRole('button', { name: /^Run until something (new )?needs/ });
export const crew = (page: Page, state: 'on' | 'off'): Locator => page.getByRole('button', { name: `Simulated crew ${state}` });
export const status = (page: Page, text: string): Locator => page.getByRole('status').filter({ hasText: text });

/** The open cell's alarm response, which only the roles that see alarms are shown. */
export const response = (page: Page, name: string): Locator => cell(page, name).getByRole('region', { name: 'Alarm response' });
/** What the alarm response says beside one of its terms: Alarm, Likely cause, If nobody acts or Response. */
export const answer = (page: Page, name: string, term: string): Locator =>
  response(page, name).getByRole('term').filter({ hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd[1]');
/** The buttons for the steps in the alarm response that are the acting person's own. */
export const ownSteps = (page: Page, name: string): Locator => response(page, name).getByRole('group', { name: 'Your step here' }).getByRole('button');
export const readings = (page: Page, name: string): Locator => cell(page, name).getByRole('region', { name: 'Readings' });

export const timeline = (page: Page): Locator => page.getByRole('region', { name: 'Shift timeline' });
/** One lane of the shift timeline: a shop, Repairs or Alarms. */
export const lane = (page: Page, name: string): Locator => timeline(page).getByRole('group', { name, exact: true });

/** Switches who the screen acts as from the list at the top, the way a person picks a name there. */
export async function actAs(page: Page, person: string): Promise<void> {
  await actingAs(page).hover();
  await actingAs(page).selectOption({ label: person });
}

/** Waits for a sentence after the first, starting its actions 0.7 s before the words: the pointer's glide to a control
 * takes about that long, so a click lands as its sentence starts. */
export const say = (page: Page, index: number): Promise<void> => sentence(page, index, 0.7);

/** The car plant at 06:00, opened from the workspace header the way a person opens it. */
export async function openPlant({ page, expect }: StepContext): Promise<void> {
  await page.getByRole('link', { name: 'Plant simulation' }).click();
  await expect(floor(page)).toBeVisible();
  await expect(clock(page)).toHaveText('06:00');
}

/**
 * Brings a station on the long floor map, or a part of a long panel, into view by scrolling whatever holds it, smoothly
 * when filmed, then rests the pointer on it. Playwright's own scroll before a click jumps, which reads as a cut on film.
 */
export async function bring(page: Page, target: Locator): Promise<void> {
  await target.evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  await beat(page, 650);
  await target.hover();
}

/** Picks a station on the floor map, scrolled smoothly into view first; its panel opens beside the map. */
export async function pick(page: Page, name: string): Promise<void> {
  await bring(page, station(page, name));
  await station(page, name).click();
}

/** Opens a station's cell from wherever the view is: back to the plant, the station picked, then its name on the level bar. */
export async function openCell(page: Page, name: string): Promise<void> {
  if (await level(page, 'Plant').getAttribute('aria-current') !== 'page') await level(page, 'Plant').click();
  await pick(page, name);
  await level(page, name).click();
  await cell(page, name).waitFor();
}
