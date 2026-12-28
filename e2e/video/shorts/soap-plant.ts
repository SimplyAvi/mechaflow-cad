/* What the soap-plant series' four videos share: the dish soap plant's controls found by the names a person reads on them,
 * and the shift walked unfilmed up to where a later video opens. The plant is seeded, so the same clicks from 06:00 reach
 * the same shift every time, and a video that opens later in the shift is set up by taking the earlier videos' steps
 * again out of the film. */
import type { Locator, Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { actAs, alarms, nextStep, panel, runUntilNeeded } from '../../journeys/plant';
import { beat, sentence } from '../film';

export { actAs, alarms, nextStep, panel, runUntilNeeded };

export const flow = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant process flow drawing' });
const pattern = (name: string): string => name.replace(/[()/.]/g, '\\$&');
/** A machine on the drawing by the name it carries there: its accessible name is that name, a colon and its state. */
export const machine = (page: Page, name: string): Locator => flow(page).getByRole('button', { name: new RegExp(`^${pattern(name)}:`) });
export const floor = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant floor map' });
export const shift = (page: Page): Locator => page.getByRole('toolbar', { name: 'Shift' });
export const clock = (page: Page): Locator => shift(page).locator('.plant-clock strong');
export const tab = (page: Page, name: string): Locator => page.getByRole('tab', { name: new RegExp(`^${name}`) });
/** What the last step taken reported, under the next step. */
export const outcome = (page: Page, text: string): Locator => page.getByRole('status').filter({ hasText: text });
export const purpose = (page: Page): Locator => page.getByRole('region', { name: 'What this view is for' });
export const going = (page: Page): Locator => page.getByRole('region', { name: 'What is going on' });
export const headline = (page: Page): Locator => going(page).getByRole('heading', { level: 3 });
export const step = (page: Page, name: string | RegExp): Locator => nextStep(page).getByRole('button', { name, exact: typeof name === 'string' });
export const take = (page: Page, name: string | RegExp): Promise<void> => step(page, name).click();
/** What the open panel says beside one of its facts. */
export const fact = (page: Page, name: string): Locator =>
  panel(page).getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');
export const alarm = (page: Page, id: string): Locator => alarms(page).getByRole('list', { name: 'Alarm list' }).getByRole('listitem').filter({ hasText: id });
export const overview = (page: Page): Locator => page.getByRole('region', { name: 'Plant overview' });
export const card = (page: Page, name: string): Locator => overview(page).getByRole('region', { name, exact: true });

/** The names the drawing gives the machines the videos point at. */
export const MIXER = 'M-321 Main mixer';
export const REACTOR = 'R-311 Neutralisation reactor';
export const TRANSFER = 'P-322 (Transfer pumps)';
export const HOLDING = 'TK-361/362 holding (Holding tanks)';
export const FEED = 'P-361 (Transfer pumps)';
export const FILLER = 'FL-403 Filler';
/** The stations those machines belong to, as their panels and the steps name them. */
export const PUMP = 'P-361 feed to the filler';
export const CAPPER = 'FL-403 filler and CP-404 capper';

export const INES = 'Inés Duarte, operator';
export const MARTA = 'Marta Lindqvist, maintenance technician';
export const HANA = 'Hana Sato, quality inspector';
export const KOFI = 'Kofi Mensah, operator';
export const OWEN = 'Owen Clarke, shift supervisor';

/** The step that signs video 03's interlock bypass, and the reason Kofi gives for it. */
export const SIGN = /^Sign bypass P-\d{3} at FL-403 filler and CP-404 capper$/;
export const JAM = 'clear a cap jam';

/** Waits for a sentence after the first, starting its actions 0.7 s before the words: the pointer's glide to a control
 * takes about that long, so a click lands as its sentence starts and what it does shows while the words say it. */
export const say = (page: Page, index: number): Promise<void> => sentence(page, index, 0.7);

/** The dish soap plant at 06:00, opened by its address. */
export async function openPlant({ page, expect }: StepContext): Promise<void> {
  await page.goto('/?workspace=plant&plant=dish-soap');
  await expect(flow(page)).toBeVisible();
  await expect(clock(page)).toHaveText('06:00');
}

/**
 * Brings a part of a long panel or of the drawing into view by scrolling whatever holds it, smoothly when filmed, then
 * rests the pointer on it. Playwright's own scroll before a hover jumps, which reads as a cut on film.
 */
export async function bring(page: Page, target: Locator, rest: (target: Locator) => Promise<void> = (at) => at.hover()): Promise<void> {
  await target.evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  await beat(page, 650);
  await rest(target);
}

/** Rests the pointer on a machine at the top left of the ring round its shape, and the ring lights up. The drawn pointer
 * reaches 28 px below its tip, so a tip lower down hid the tag under a small pump, the name the words say, and the stack
 * light sits at the top right. The mouse goes straight there: a locator hover first glides to the centre of the box,
 * where film taken in that pause shows the tag hidden. Where a conveyor is drawn over the corner, the pointer goes to the
 * middle of the top edge, or else halfway down the left side. */
export async function point(machine: Locator): Promise<void> {
  const ring = machine.locator('.plant-flowsymbol-ring');
  await ring.scrollIntoViewIfNeeded();
  const spot = await ring.evaluate((shape) => {
    const box = shape.getBoundingClientRect();
    const owner = shape.closest('[role="button"]');
    const spots = [{ x: 4, y: 2 }, { x: box.width / 2, y: 2 }, { x: 4, y: box.height / 2 }].map(({ x, y }) => ({ x: box.left + x, y: box.top + y }));
    return spots.find(({ x, y }) => owner?.contains(document.elementFromPoint(x, y))) ?? spots[2]!;
  });
  await machine.page().mouse.move(spot.x, spot.y);
  await beat(machine.page(), 420);
}

/** The steps up to the end of video 02's work order, unfilmed: the pump's warning acknowledged and its work order taken. */
export async function toTheWorkOrder(context: StepContext): Promise<void> {
  const { page, expect } = context;
  await openPlant(context);
  await runUntilNeeded(page);
  await expect(clock(page)).toHaveText('06:19');
  await alarm(page, 'A-0001').getByRole('button', { name: 'Acknowledge' }).click();
  await actAs(page, MARTA);
  await take(page, `Take WO-0001 at ${PUMP} yourself`);
  await expect(outcome(page, `Marta Lindqvist took WO-0001 at ${PUMP}.`)).toBeVisible();
}

/** Video 03's repair, unfilmed: locked out, proved, repaired, tested, signed off and approved. */
export async function throughTheRepair({ page, expect }: StepContext): Promise<void> {
  await runUntilNeeded(page);
  await take(page, `Lock out ${PUMP}`);
  await take(page, `Verify zero energy at ${PUMP}`);
  await take(page, `Find the cause at ${PUMP}`);
  await take(page, 'Repair P-361 filler feed pump');
  await runUntilNeeded(page);
  await take(page, `Take the lock off ${PUMP}`);
  await take(page, `Test ${PUMP} after the repair`);
  await actAs(page, INES);
  await take(page, `Sign off ${PUMP} after WO-0001`);
  await actAs(page, OWEN);
  await take(page, `Approve the restart of ${PUMP}`);
  await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'green');
}

const sample = (page: Page): Promise<void> => take(page, 'Draw a sample of Batch 0001 at P-322 transfer to holding');
const results = (page: Page): Promise<void> => take(page, "Enter the laboratory's results for Batch 0001");

/** Video 03's quality hold, unfilmed: sampled, failed, reworked, sampled again and released at 10:35. */
export async function throughTheQualityHold({ page, expect }: StepContext): Promise<void> {
  await actAs(page, HANA);
  await runUntilNeeded(page);
  await sample(page);
  await runUntilNeeded(page);
  await results(page);
  await take(page, 'Send Batch 0001 for rework');
  await sample(page);
  await runUntilNeeded(page);
  await results(page);
  await take(page, 'Release Batch 0001 to the holding tanks');
  await expect(clock(page)).toHaveText('10:35');
}

/** Video 03's guard stop, unfilmed: the filler's guard opened, closed, reset and the filler restarted. */
export async function throughTheGuardStop({ page, expect }: StepContext): Promise<void> {
  await actAs(page, KOFI);
  await machine(page, FILLER).click();
  await panel(page).getByRole('button', { name: `Open ${CAPPER}`, exact: true }).click();
  await panel(page).getByRole('button', { name: 'Open the guard' }).click();
  await take(page, `Acknowledge A-0006 at ${CAPPER}`);
  await take(page, `Close the guard at ${CAPPER}`);
  await take(page, `Reset the safety stop at ${CAPPER}`);
  await take(page, `Restart ${CAPPER}`);
  await expect(machine(page, FILLER)).not.toHaveAttribute('data-lamp', 'red');
}

/** Video 03's bypass, unfilmed: asked for by Kofi, signed by Owen and closed at once, so that video 04's shift log holds
 * it as video 03 ended. Owen then acknowledges the alarm the bypass raised, the next step video 03 leaves him. */
export async function throughTheBypass({ page, expect }: StepContext): Promise<void> {
  const asked = panel(page).getByRole('region', { name: 'Interlock bypass' });
  const permit = panel(page).getByRole('region', { name: 'Permits' }).getByRole('listitem').filter({ hasText: 'Interlock bypass' });
  await tab(page, 'Safety').click();
  await asked.getByLabel('Cell').selectOption({ label: CAPPER });
  await asked.getByLabel('Reason').fill(JAM);
  await asked.getByRole('button', { name: 'Ask for the bypass' }).click();
  await actAs(page, OWEN);
  await take(page, SIGN);
  await tab(page, 'Safety').click();
  await permit.getByRole('button', { name: /^Close P-\d{3}$/ }).click();
  await expect(permit).toHaveCount(0);
  await take(page, /^Acknowledge A-0007 at /);
}
