/* What the car-lab series' six videos share: the MF-1 car lab opened from a new combustion car the way a person opens it,
 * in its own document tab, and its controls found by the names a person reads on them. Each video opens the lab afresh,
 * so it can be filmed on its own, and walks the Try this items of one step. */
import type { Locator, Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import {
  carLabStep, combustion, documentStrip, labLine, labTab, MAP_WAIT_MS, openCarLab, ribbonTabs, sentence as carSentence, tryList,
  type CarLabStep,
} from '../../journeys/vehicle';
import { beat, cut, type } from '../film';

/* The locators the gate's car journeys already define are shared, so a renamed control fails the journeys and the videos
 * in one place. */
export {
  allParts, carLabStep, carModel, clearCodes, clearedNote, clockButton, cluster, codesRead, controllerLog, cruiseButton, cycleButton, cycleMapCard,
  DRIVE_WAIT_MS, dragCard, engineView, expectTicked, faultButton, figuresIn, freezeFrame, fuelFigures, gearCard, goToStep, labLine, labTab,
  lineRows, litLights, MAP_WAIT_MS, nextVisit, odometer, partSearch, partsOf, pedal, reading, schedule, storedCodes, systemRow, tableView,
  traceCard, tryItems, tryList,
} from '../../journeys/vehicle';

/* Bringing a control into view smoothly and pacing a press to its sentence are the car-plant series' helpers, kept there. */
export { bring, say } from './car-plant';

/**
 * A new combustion car from the start screen, then Car lab from its Analyze tab: the lab opens in its own document tab at
 * step 1. The first video types the sentence where it can be read; the others fill it, as they only pass through.
 */
export async function openLab(context: StepContext, { typed = false } = {}): Promise<Locator> {
  const { page } = context;
  await page.getByRole('button', { name: 'New design…' }).click();
  const dialog = page.getByRole('dialog', { name: 'New design' });
  const field = dialog.getByRole('textbox', { name: 'What are you building?' });
  if (typed) await type(field, carSentence);
  else await field.fill(carSentence);
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
  await dialog.getByRole('radio', { name: combustion }).check();
  await dialog.getByRole('button', { name: 'Create blank design' }).click();
  return openCarLab(context);
}

/** The car lab, filling the workspace while its tab is the one shown. */
export const lab = (page: Page): Locator => page.getByRole('region', { name: 'Car lab' });

/** The lab is the document shown, in its own tab beside the design's, with the Car lab ribbon tab alone. */
export async function expectInOwnTab({ page, expect }: StepContext): Promise<void> {
  await expect(documentStrip(page).getByRole('listitem')).toHaveCount(2);
  await expect(labTab(page)).toHaveAttribute('aria-current', 'page');
  await expect(ribbonTabs(page)).toHaveText(['Car lab']);
}

/** A step opened from the rail on the left, as a person picks it. */
export async function openStep(lab: Locator, step: CarLabStep): Promise<void> {
  await carLabStep(lab, step).click();
}

/** The status bar's line names the step out of six and counts the step's Try this items done. */
export async function expectStatus({ page, expect }: StepContext, step: string, done: number, of: number): Promise<void> {
  await expect(labLine(page).first()).toHaveText(`Car lab · ${step}`);
  await expect(labLine(page).filter({ hasText: /^Try this: / })).toHaveText(`Try this: ${done} of ${of} done`);
}

/**
 * Rests the pointer on a step's number or tick in the rail, clear of its name and figures: a step's last frame is a
 * video's title card when the words name it the cover, and a pointer resting on the words hid them there.
 */
export const pointAtStep = (lab: Locator, step: CarLabStep): Promise<void> => carLabStep(lab, step).locator('.car-lab-step-number').hover();

/** Rests the pointer on a Try this item, the one the words are about. */
export const pointAtItem = (lab: Locator, position: number): Promise<void> => tryList(lab).getByRole('listitem').nth(position).hover();

/**
 * Waits, out of the film, for a card that needs the engine's simulation: on a busy machine the map can take seconds the
 * words have no use for.
 */
export const whenSimulated = ({ expect }: StepContext, card: Locator): Promise<void> =>
  cut(() => expect(card).toBeVisible({ timeout: MAP_WAIT_MS }));

/**
 * Moves a slider a key press at a time, so the film shows it travel, until it reads `to`: its value, or the words it reads
 * out. It is spread over about `seconds`; a test run presses without pausing. After 400 presses the step fails, so a
 * target the slider cannot reach is not pressed toward forever.
 */
export async function slide(page: Page, slider: Locator, to: number | string, { seconds = 1.5, key }: { seconds?: number; key?: 'ArrowRight' | 'ArrowLeft' } = {}): Promise<void> {
  const read = (): Promise<{ value: number; text: string }> => slider.evaluate((element) => ({
    value: Number((element as HTMLInputElement).value ?? element.getAttribute('aria-valuenow')),
    text: element.getAttribute('aria-valuetext') ?? (element as HTMLInputElement).value,
  }));
  const reached = async (): Promise<boolean> => {
    const now = await read();
    return typeof to === 'number' ? Math.abs(now.value - to) < 1e-6 : now.text === to;
  };
  await slider.hover();
  await slider.focus();
  const start = await read();
  const toward = key ?? (typeof to === 'number' && to < start.value ? 'ArrowLeft' : 'ArrowRight');
  let presses = 0;
  const pause = (count: number): number => Math.max(25, seconds * 1000 / Math.max(count, 1));
  const expected = typeof to === 'number' ? Math.abs(to - start.value) / Number(await slider.evaluate((element) => (element as HTMLInputElement).step || '1')) : 12;
  while (!await reached()) {
    if (++presses > 400) throw new Error(`The slider did not reach ${to} after 400 presses of ${toward}.`);
    await page.keyboard.press(toward);
    await beat(page, pause(expected));
  }
}
