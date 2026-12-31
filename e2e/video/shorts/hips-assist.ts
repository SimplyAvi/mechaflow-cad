/* Video 01 of the hips series, A passive hip assist worn on a lifelike body. It opens on the middling simulated wearer
 * seated in the suit (a design made out of the film), makes the design again on camera from the body outline, then plays
 * each scenario on the overseer's tablet at the pace of the words: standing up, a knee caught in Steady, the tabs and
 * hooking on, a cord coming off and its repair, and a fall; then a smaller wearer, training and the clinician's tick. */
import type { Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { newDesign, openWorkspace } from '../../journeys/shared';
import { beat, cut, said, sentence, type Actions } from '../film';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Hip assist standard' });
const tablet = (page: Page) => page.getByRole('region', { name: 'Overseer’s tablet' });
const time = (page: Page) => tablet(page).getByRole('slider', { name: 'Scenario time' });
const scenario = (page: Page) => tablet(page).getByRole('combobox', { name: 'Scenario' });
const cords = (page: Page) => tablet(page).getByRole('definition');
const alerts = (page: Page) => tablet(page).getByRole('region', { name: 'Alerts' });
const step = (page: Page, number: number) => panel(page).getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const check = (page: Page, list: string, label: string) => panel(page).getByRole('list', { name: list }).getByRole('listitem').filter({ hasText: label });
const CODE = /^HU2-[0-9A-F]{4}-[0-9A-F]{4}$/;
const percents = (text: string) => [...text.matchAll(/(\d+)%/g)].map(match => Number(match[1]));

/** The body outline with the hip, thigh and knee picked, a standing height typed, and the standard opened on the wearer. */
const startWearer = async (context: StepContext, film: boolean): Promise<void> => {
  const { page, expect } = context;
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  for (const region of ['Hip', 'Thigh', 'Knee']) await dialog.getByRole('button', { name: region, exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('group', { name: 'Which legs?' }).getByRole('radio', { name: 'Both' }).check();
  if (film) await sentence(page, 1);
  await dialog.getByRole('spinbutton', { name: 'Standing height' }).fill('170');
  if (film) await sentence(page, 2);
  await dialog.getByRole('button', { name: 'Try a simulated wearer' }).click();
  await expect(panel(page).getByText(CODE)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1, { timeout: 30_000 });
  await expect(tablet(page)).toBeVisible();
};

/** Plays a scenario by its time slider, from one time to another, between two fractions of the narration, so the body is
 * where the words say it is. The tablet's scenario stays paused; nothing here depends on how fast the page runs. The pointer
 * rests on the slider and each position is set as a drag would set it: a fill walks the pointer there first every time,
 * which would let the picture fall behind the words. */
const along = async (page: Page, from: number, to: number, fromShare: number, toShare: number, frames = 40): Promise<void> => {
  const slider = time(page);
  await slider.hover();
  for (let i = 0; i <= frames; i++) {
    await said(page, fromShare + (toShare - fromShare) * i / frames);
    await slider.evaluate((input: HTMLInputElement, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, (from + (to - from) * i / frames).toFixed(2));
  }
};
/** Moves the pointer onto a label in the view. The labels let the pointer through to the view, so a hover would wait on them
 * for ever; the pointer is moved to where the label is drawn instead. */
const pointAt = async (page: Page, label: string | RegExp): Promise<void> => {
  // A label is placed when the view is next drawn, so the pointer waits for that draw before it reads where the label is.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const box = await page.locator('.hips-labels').getByText(label, { exact: typeof label === 'string' }).boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
};
/** The middling wearer's design code, read before the smaller wearer is chosen. */
let middlingCode = '';
const end = async (page: Page): Promise<number> => Number(await time(page).getAttribute('max'));
const choose = async (page: Page, id: string): Promise<void> => {
  await scenario(page).selectOption(id);
};

export const hipsAssist: Actions = {
  'hips-worn': {
    actions: async (context) => {
      const { page } = context;
      await cut(async () => {
        await openWorkspace(context);
        await startWearer(context, false);
      });
      await sentence(page, 0, 0);
      await pointAt(page, 'Chest harness and monitor');
      // The seat is not labelled: its flesh is what the words say rests on it, and the check reads the view for it.
      await sentence(page, 1);
      await sentence(page, 3);
      await pointAt(page, 'Hip belt, slides and tabs');
      await sentence(page, 4);
      await tablet(page).getByRole('button', { name: 'See through' }).click();
      await pointAt(page, /^Left cord \d+ N$/);
      await sentence(page, 6);
      await tablet(page).locator('.hand-bar-power').hover();
    },
    check: async ({ page, expect }) => {
      await expect(tablet(page)).toContainText('No motor: elastic cords');
      await expect(tablet(page).getByRole('button', { name: 'See through' })).toHaveAttribute('aria-pressed', 'true');
      for (const label of ['Chest harness and monitor', 'Hip belt, slides and tabs']) await expect(page.locator('.hips-labels').getByText(label, { exact: true })).toBeVisible();
      const view = page.locator('canvas[data-hips-shown="wearer"]');
      await expect(view).toHaveAttribute('data-hips-in-seat', '0.0');
      expect(Number(await view.getAttribute('data-hips-seat-press'))).toBeGreaterThan(20);
      await expect(page.locator('.hips-labels').getByText(/^Left cord \d+ N$/)).toBeVisible();
      await expect(cords(page).first()).toHaveText(/^Pulling, \d+ N$/);
    },
  },

  'hips-start': {
    actions: async (context) => {
      const { page } = context;
      await cut(async () => {
        await openWorkspace(context);
        // The reload offers to restore the design just filmed; a new design starts clean.
        await page.getByRole('button', { name: 'Discard' }).click();
      });
      await sentence(page, 0, 0);
      await startWearer(context, true);
      await sentence(page, 3);
      await panel(page).getByText(CODE).hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page).getByRole('combobox', { name: 'Simulated wearer' })).toHaveValue('middling');
      await expect(panel(page).getByText(CODE)).toBeVisible();
      // The strength the next step's words give the wearer.
      await expect(panel(page)).toContainText('70% of a healthy older adult’s');
    },
  },

  'hips-stand': {
    actions: async ({ page }) => {
      // The skin is drawn whole to stand up, whatever the opening left the toggle at.
      const through = tablet(page).getByRole('button', { name: 'See through' });
      if (await through.getAttribute('aria-pressed') === 'true') await through.click();
      await choose(page, 'stand-up');
      // The feet draw back and the chest leans over the first two sentences; the hips leave the seat by the third.
      await along(page, 0, 2.1, 0, 0.5);
      await along(page, 2.1, await end(page), 0.5, 0.95);
    },
    check: async ({ page, expect }) => {
      await expect(cords(page).first()).toHaveText(/^Loose, \d+ N$/);
      await expect(cords(page).nth(1)).toHaveText(/^Loose, \d+ N$/);
    },
  },

  'hips-strength': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await cut(() => time(page).fill('2.2'));
      await tablet(page).getByRole('definition').nth(2).hover();
      await sentence(page, 1);
      await step(page, 4).click();
      await sentence(page, 2);
      await panel(page).getByRole('row', { name: /^Standing up, without the suit/ }).hover();
      await sentence(page, 3);
      await panel(page).getByRole('row', { name: /^Standing up, with it/ }).hover();
    },
    check: async ({ page, expect }) => {
      // The words say the wearer would need more than their hips have without the suit, and about nine tenths with it.
      const without = (await panel(page).getByRole('row', { name: /^Standing up, without the suit/ }).textContent())!;
      expect(Math.max(...percents(without))).toBeGreaterThan(100);
      const withIt = (await panel(page).getByRole('row', { name: /^Standing up, with it/ }).textContent())!;
      expect(percents(withIt).slice(0, 2).every(share => share >= 85 && share <= 95)).toBe(true);
      await expect(check(page, 'Checks of standing up the natural way', 'The wearer stands up by themselves')).toContainText('Pass');
    },
  },

  'hips-out-of-way': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await cut(() => time(page).fill('0'));
      await step(page, 2).click();
      await sentence(page, 1);
      await check(page, 'Checks of the fitting, out of the way', 'Thigh cuffs: room').hover();
      await sentence(page, 2);
      await check(page, 'Checks of the fitting, out of the way', 'Nothing under the seat').hover();
      await sentence(page, 3);
      await check(page, 'Checks of the fitting, out of the way', 'Fits between a chair’s arms').hover();
      await sentence(page, 4);
      await check(page, 'Checks of the fitting, out of the way', 'Light').hover();
      await sentence(page, 5);
      await check(page, 'Checks of the fitting, out of the way', 'Thigh cuffs: sitting hooked on').hover();
    },
    check: async ({ page, expect }) => {
      const fitting = 'Checks of the fitting, out of the way';
      for (const label of ['Nothing under the seat', 'Fits under a table', 'Fits between a chair’s arms', 'Light']) await expect(check(page, fitting, label)).toContainText('Pass');
      // The narration says no strap presses harder sitting upright than a waistband worn all day.
      await expect(check(page, fitting, 'Thigh cuffs: sitting hooked on')).toContainText('Pass');
      await expect(check(page, fitting, 'Thigh cuffs: sitting hooked on')).toContainText('within the 4.2 kPa worn all day');
      // The narration says about fifteen millimetres over the seat and one point seven kilograms.
      await expect(check(page, fitting, 'Nothing under the seat')).toContainText(/passes 1[5-6] mm over the seat/);
      await expect(check(page, fitting, 'Light')).toContainText(/1\.7\d kg/);
    },
  },

  'hips-walk': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await step(page, 3).click();
      await sentence(page, 1);
      await check(page, 'Checks of cords and bands', 'Walking leaves the cords loose').hover();
      await sentence(page, 2);
      await panel(page).getByRole('row', { name: /^Walking, the deepest step/ }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(check(page, 'Checks of cords and bands', 'Walking leaves the cords loose')).toContainText('Pass');
      await expect(check(page, 'Checks of cords and bands', 'Walking leaves the cords loose')).toContainText('the cords pull only their 5 N take-up');
    },
  },

  'hips-steady': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await step(page, 5).click();
      await panel(page).getByRole('button', { name: 'Show a knee giving way in Steady' }).click();
      // Shown from the panel, a scenario plays at once; the film moves it by the words instead.
      const toggle = tablet(page).getByRole('button', { name: /^(Pause|Play)/ });
      if ((await toggle.textContent()) === 'Pause') await toggle.click();
      await cut(() => time(page).fill('0'));
      await sentence(page, 2);
      await along(page, 0, await end(page), 0.45, 0.8, 30);
      await alerts(page).hover();
      await sentence(page, 4);
      await panel(page).getByText('Before walking, the slides go back to Rise', { exact: false }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(scenario(page)).toHaveValue('knee-gives');
      await expect(alerts(page)).toContainText('Call: A knee gave way while standing.');
      // Caught within twenty degrees.
      const caught = (await panel(page).getByRole('definition').filter({ hasText: /^Bends to \d+° and straightens$/ }).textContent())!;
      expect(Number(/(\d+)°/.exec(caught)![1])).toBeLessThan(20);
    },
  },

  'hips-stairs': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await step(page, 7).click();
      await sentence(page, 1);
      await panel(page).getByRole('button', { name: 'Show going up the stairs' }).hover();
      await sentence(page, 2);
      await panel(page).getByRole('button', { name: 'Show going up the stairs' }).click();
      // Shown from the panel, a scenario plays at once; the film moves it by the words instead.
      const toggle = tablet(page).getByRole('button', { name: /^(Pause|Play)/ });
      if ((await toggle.textContent()) === 'Pause') await toggle.click();
      await cut(() => time(page).fill('0'));
      await along(page, 0, await end(page), 0.23, 0.56, 40);
      await sentence(page, 6);
      await cords(page).first().hover();
      await sentence(page, 7);
      await choose(page, 'stairs-down');
      if ((await toggle.textContent()) === 'Pause') await toggle.click();
      await cut(() => time(page).fill('0'));
      await along(page, 0, await end(page), 0.69, 0.80, 30);
      await sentence(page, 8);
      await panel(page).getByRole('table', { name: /^With the left knee at \d+% of the right’s strength/ }).hover();
      await sentence(page, 9);
      await check(page, 'Checks of stairs, and one knee weaker', 'The links stay closed on the stairs').hover();
    },
    check: async ({ page, expect }) => {
      await expect(check(page, 'Checks of stairs, and one knee weaker', 'The stairs raise no alert')).toContainText('Pass');
      await expect(check(page, 'Checks of stairs, and one knee weaker', 'The links stay closed on the stairs')).toContainText('Pass');
      await expect(scenario(page)).toHaveValue('stairs-down');
      await expect(alerts(page)).toContainText('No alerts.');
    },
  },

  'hips-controls': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await choose(page, 'stand-up');
      await tablet(page).getByRole('group', { name: 'Controls' }).hover();
      await sentence(page, 1);
      await tablet(page).getByRole('button', { name: 'Pull the tabs' }).click();
      await cut(() => time(page).fill('0.3'));
      await sentence(page, 2);
      await choose(page, 'hook-on');
      await along(page, 0, await end(page), 0.62, 0.97, 30);
    },
    check: async ({ page, expect }) => {
      await expect(scenario(page)).toHaveValue('hook-on');
      await expect(cords(page).first()).toHaveText(/^Pulling, \d+ N$/);
    },
  },

  'hips-faults': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await choose(page, 'drill-cord-off');
      await sentence(page, 1);
      await along(page, 0, await end(page), 0.25, 0.5, 30);
      await sentence(page, 2);
      await alerts(page).getByText('Technician: Seat the rope back on its arcs', { exact: false }).hover();
      await sentence(page, 3);
      await tablet(page).getByRole('combobox', { name: 'Pressed by' }).selectOption('Technician');
      await said(page, 0.85);
      await tablet(page).getByRole('button', { name: 'Sign off the repair' }).click();
    },
    check: async ({ page, expect }) => {
      await expect(alerts(page)).toContainText('The left cord is carrying nothing');
      await expect(alerts(page)).toContainText('signed off');
      await expect(tablet(page).getByRole('button', { name: 'Sign off the repair' })).toBeDisabled();
    },
  },

  'hips-falls': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await choose(page, 'drill-fall-back');
      await along(page, 0, await end(page), 0.05, 0.85, 30);
      await alerts(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(alerts(page)).toContainText('Call: A fall');
    },
  },

  'hips-sizes': {
    actions: async ({ page, expect }) => {
      const code = await panel(page).getByText(CODE).textContent();
      middlingCode = code!;
      await sentence(page, 0, 0);
      await step(page, 1).click();
      await sentence(page, 1);
      await panel(page).getByRole('combobox', { name: 'Simulated wearer' }).selectOption('small');
      await cut(() => expect(panel(page).getByText(CODE)).not.toHaveText(code!, { timeout: 30_000 }));
      await panel(page).getByText(CODE).hover();
      await sentence(page, 2);
      await step(page, 9).click();
      await panel(page).getByRole('table', { name: 'Putting it on and taking it off' }).hover();
    },
    check: async ({ page, expect }) => {
      // The smaller wearer's own design: another design code than the middling wearer's.
      await expect(panel(page).getByText(CODE)).not.toHaveText(middlingCode);
      await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1);
      await expect(check(page, 'Checks of putting it on', 'It goes on seated')).toContainText('Pass');
    },
  },

  'hips-training': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await step(page, 6).click();
      await sentence(page, 1);
      await check(page, 'Checks of training and weaning', 'After training, standing up without the suit').hover();
      await sentence(page, 2);
      await step(page, 10).click();
      await panel(page).getByText(/^All \d+ checks pass\./).hover();
      await sentence(page, 3);
      await panel(page).getByRole('checkbox', { name: /^A clinician will fit it/ }).check();
      await beat(page, 300);
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText(/All \d+ checks pass\. This design is to the standard\./);
      await expect(panel(page).getByRole('checkbox', { name: /^A clinician will fit it/ })).toBeChecked();
      await expect(tablet(page)).toContainText('Simulated person, not a real one.');
    },
  },
};
