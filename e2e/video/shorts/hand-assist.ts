/* Video 01 of the hand series, A hand assist worn on a lifelike hand. It opens on the simulated person wearing the assist
 * (the design is built first, out of the film), goes back through how it was designed, then plays the cup grab. */
import { expect, type Locator, type Page } from '@playwright/test';
import type { SimStep } from '../../../src/measure/hand/sim';
import type { StepContext } from '../../gate/types';
import { newDesign, openWorkspace } from '../../journeys/shared';
import { cut, sentence, type Actions } from '../film';

type SimStepId = SimStep['id'];
const stepNames: Record<SimStepId, string> = { worn: 'Worn', open: 'Wrist up', reach: 'Reach', close: 'Wrist down', lift: 'Lift', hold: 'Hold', linings: 'Linings' };

const panel = (page: Page) => page.getByRole('complementary', { name: 'Hand assist standard' });
const grab = (page: Page) => page.getByRole('region', { name: 'Hand assist simulation' });
const rail = (page: Page, step: number) => panel(page).getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${step}:`) });
const checks = (page: Page) => panel(page).getByRole('list', { name: 'Every check, wrist effort and finger force first' });

/** Plays the cup grab from the start of one step until the next named one begins, then pauses it there: where the grab
 * is is read from the bar, never counted in seconds. */
const play = async (page: Page, from: string, until: SimStepId): Promise<void> => {
  await grab(page).getByRole('list', { name: 'Steps' }).getByRole('button', { name: from, exact: true }).click();
  await grab(page).getByRole('button', { name: /^Play/ }).click();
  await expect(grab(page)).toHaveAttribute('data-step', until, { timeout: 20_000 });
  const pause: Locator = grab(page).getByRole('button', { name: 'Pause', exact: true });
  if (await pause.count()) await pause.click();
  // A recording's page is slower than the grab, so the pause can land a moment late; this puts the grab back at the step's start.
  await grab(page).getByRole('list', { name: 'Steps' }).getByRole('button', { name: stepNames[until], exact: true }).click();
};

/** The design as a person makes it, from the start screen to the checks, with the cup grab opened at Worn and paused. */
const build = async (context: StepContext): Promise<void> => {
  const { page, expect } = context;
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  await dialog.getByRole('button', { name: 'Hand and fingers', exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('radio', { name: 'Left' }).check();
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: /^Sample arm 12:/ }).click();
  const photos = page.getByRole('dialog', { name: 'Measure from photos' });
  await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 90_000 });
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Fill the table' }).click();
  await page.getByRole('complementary', { name: 'Measure' }).getByRole('button', { name: 'Continue the hand assist standard' }).click();
  const title = panel(page).getByRole('heading', { level: 3 });
  await panel(page).getByRole('button', { name: /^Use the simulated hand, / }).click();
  await expect(title).toHaveText('Fit the forearm cuff');
  await panel(page).getByRole('button', { name: 'Fit the cuff…' }).click();
  for (const no of await panel(page).getByRole('radio', { name: 'No' }).all()) await no.check();
  await panel(page).getByRole('button', { name: 'Fit the cuff', exact: true }).click();
  await expect(title).toHaveText('Size the finger rings and linings');
  for (const [make, next] of [
    ['Make the rings and linings', 'Route the cables'],
    ['Make the hand piece and route the cables', 'Choose the springs'],
    ['Make the spring housing and springs', 'Check wrist effort and finger force'],
  ]) {
    await panel(page).getByRole('button', { name: make, exact: true }).click();
    await expect(title).toHaveText(next);
  }
  await expect(panel(page)).toContainText('All 14 checks pass. This design is to the standard.');
  await panel(page).getByRole('button', { name: 'Next step' }).click();
  await expect(title).toHaveText('Try the cup grab and export the parts');
  await panel(page).getByRole('button', { name: 'Play the cup grab', exact: true }).click();
  await expect(grab(page)).toContainText('Nothing is powered');
  const pause = grab(page).getByRole('button', { name: 'Pause', exact: true });
  if (await pause.count()) await pause.click();
  await grab(page).getByRole('list', { name: 'Steps' }).getByRole('button', { name: 'Worn', exact: true }).click();
  await page.mouse.move(700, 450);
};

export const handAssist: Actions = {
  'hand-worn': {
    actions: async (context) => {
      await cut(() => build(context));
      await sentence(context.page, 0, 0);
      await sentence(context.page, 4);
      await grab(context.page).locator('.hand-bar-power').hover();
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'worn');
      await expect(grab(page)).toContainText('Nothing is powered');
      await expect(grab(page)).toContainText('a ring with a soft lining on each finger');
    },
  },

  'hand-design': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await grab(page).getByRole('button', { name: 'Close the simulation' }).click();
      await sentence(page, 1);
      await rail(page, 1).click();
      await sentence(page, 2);
      await rail(page, 2).click();
      await sentence(page, 3);
      await rail(page, 3).click();
      await sentence(page, 4);
      await rail(page, 4).click();
      await page.waitForTimeout(2500);
      await rail(page, 5).click();
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toBeHidden();
      await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText('Choose the springs');
    },
  },

  'hand-checks': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await rail(page, 6).click();
      await sentence(page, 1);
      await expect(panel(page)).toContainText('All 14 checks pass. This design is to the standard.');
      await checks(page).scrollIntoViewIfNeeded();
      await sentence(page, 2);
      await checks(page).getByRole('listitem').filter({ hasText: 'Wrist effort to open' }).hover();
      await sentence(page, 3);
      await checks(page).getByRole('listitem').filter({ hasText: 'Nothing passes through the skin' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(checks(page).getByRole('listitem').filter({ hasText: 'Wrist effort to open' })).toContainText('relaxed wrist’s own pull shutting the fingers');
      await expect(checks(page).getByRole('listitem').filter({ hasText: 'Nothing passes through the skin' })).toContainText('Pass');
    },
  },

  'hand-open': {
    actions: async ({ page }) => {
      await rail(page, 7).click();
      await panel(page).getByRole('button', { name: 'Play the cup grab', exact: true }).click();
      const pause = grab(page).getByRole('button', { name: 'Pause', exact: true });
      if (await pause.count()) await pause.click();
      await sentence(page, 1);
      await play(page, 'Wrist up', 'reach');
      await sentence(page, 5);
      await play(page, 'Reach', 'close');
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'close');
    },
  },

  'hand-cup': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await play(page, 'Wrist down', 'lift');
      await sentence(page, 3);
      await play(page, 'Lift', 'hold');
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'hold');
    },
  },

  'hand-bones': {
    actions: async ({ page }) => {
      await sentence(page, 1);
      await grab(page).getByRole('button', { name: 'Show bones' }).click();
      await sentence(page, 2);
      await play(page, 'Wrist up', 'close');
    },
    check: async ({ page, expect }) => {
      await expect(grab(page).getByRole('button', { name: 'Show bones' })).toHaveAttribute('aria-pressed', 'true');
    },
  },

  'hand-outro': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await grab(page).getByText('Simulated person, not a real one.').hover();
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Nothing is powered');
    },
  },
};
