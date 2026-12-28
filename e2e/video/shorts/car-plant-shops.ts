/* Video 01 of the car-plant series, The car plant, shop by shop. It opens the car plant from the workspace header, reads
 * what the screen is for and its key, then walks down the floor map in the order the car's parts meet the shops, picking a
 * station in each so its panel says what it does; it opens one shop's line on its own, and plays the shift at speed. */
import type { Page } from '@playwright/test';
import { beat, said, sentence, type Actions } from '../film';
import { bring, clock, fact, figures, floor, going, level, machine, nextStep, openPlant, panel, pick, purpose, say, shift, station } from './car-plant';

/** The picked station's panel, by the name at its top. */
const picked = (page: Page, name: string) => panel(page).getByRole('heading', { level: 2, name, exact: true });
/** The panel's first line, which says what the picked station does. */
const does = (page: Page) => panel(page).locator('.plant-station-panel > p').first();
/** A figure in the shift so far, by its label: the value under it, then its note. */
const figure = (page: Page, label: string) => figures(page).getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd');
const carsMade = (page: Page) => figure(page, 'Cars made').first();
const oee = (page: Page) => figures(page).locator('.plant-hero');

export const carPlantShops: Actions = {
  'car-shops-open': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openPlant(context);
      await say(page, 1);
      await page.getByRole('banner').getByText('Simulation only', { exact: true }).hover();
      await say(page, 2);
      await page.getByRole('banner').getByText(/^Builds the MF-1 car/).hover();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('heading', { name: 'MechaFlow Plant simulation' })).toBeVisible();
      await expect(page.getByRole('banner')).toContainText('Car plantSimulation only');
      await expect(page.getByRole('banner')).toContainText('Builds the MF-1 car: presses and welds its body, paints it');
      await expect(clock(page)).toHaveText('06:00');
    },
  },

  'car-shops-guide': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await purpose(page).hover();
      await said(page, 0.12);
      await going(page).hover();
      await said(page, 0.17);
      await nextStep(page).hover();
      await say(page, 1);
      await page.getByRole('combobox', { name: 'Acting as' }).hover();
      await say(page, 2);
      await page.getByRole('list', { name: 'Station states' }).hover();
      await say(page, 4);
      await page.getByRole('list', { name: 'Alarm priorities' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(purpose(page)).toContainText('Grey is running or a planned stop, a dashed outline is waiting on a neighbour, and colour is a stop that needs people.');
      await expect(going(page)).toContainText('The plant is running');
      await expect(nextStep(page)).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Acting as' })).toHaveValue('luis');
      await expect(page.getByRole('list', { name: 'Station states' }).getByRole('listitem')).toHaveCount(12);
      await expect(page.getByRole('list', { name: 'Alarm priorities' }).getByRole('listitem')).toHaveText(['1Critical', '2High', '3Medium', '4Low']);
    },
  },

  'car-shops-press': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await page.getByRole('region', { name: 'Plant floor' }).getByRole('heading', { level: 2 }).hover();
      await say(page, 2);
      await pick(page, 'Press line A');
      await say(page, 3);
      await pick(page, 'Hot stamping line');
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Plant floor' }).getByRole('heading', { level: 2 })).toContainText('9 shops, material flowing left to right and on into the band below');
      await expect(floor(page).getByRole('button', { name: /^Press line [A-Z]:/ })).toHaveCount(3);
      await expect(picked(page, 'Hot stamping line')).toBeVisible();
      await expect(does(page)).toContainText('Heats boron steel blanks to about 930 °C');
    },
  },

  'car-shops-body': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Underbody cell'));
      await say(page, 1);
      await pick(page, 'Underbody cell');
      await station(page, 'Body side cell').hover();
      await say(page, 2);
      await pick(page, 'Framing station');
      await say(page, 3);
      await station(page, 'Respot line').hover();
      await beat(page, 1200);
      await station(page, 'Closures cell').hover();
      await beat(page, 1200);
      await station(page, 'Inline measuring').hover();
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Framing station')).toBeVisible();
      await expect(does(page)).toContainText('Clamps the underbody, both sides, the roof and its bows in one gate and welds them');
      await expect(fact(page, 'Robots')).toHaveText('8');
    },
  },

  'car-shops-paint': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await pick(page, 'Pretreatment and electrocoat');
      await say(page, 1);
      await station(page, 'Sealing line').hover();
      await say(page, 2);
      await pick(page, 'Paint booth');
      await say(page, 3);
      await station(page, 'Paint oven').hover();
      await beat(page, 1500);
      await station(page, 'Paint scan').hover();
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Paint booth')).toBeVisible();
      await expect(does(page)).toContainText('spray primer, a water-borne base coat and a clear coat outside and inside the body');
      await expect(fact(page, 'Robots')).toHaveText('12');
    },
  },

  'car-shops-foundry': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Engine die casting cell'));
      await say(page, 1);
      await pick(page, 'Engine die casting cell');
      await beat(page, 1500);
      await station(page, 'Cylinder head foundry').hover();
      await say(page, 2);
      await station(page, 'Iron moulding: knuckles').hover();
      await say(page, 3);
      await pick(page, 'Crankshaft forge');
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Crankshaft forge')).toBeVisible();
      await expect(does(page)).toContainText('Heats a steel billet to about 1,100 °C, forges it into a crankshaft');
    },
  },

  'car-shops-machining': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Block machining line'));
      await say(page, 1);
      await pick(page, 'Block machining line');
      await say(page, 2);
      await pick(page, 'Crankshaft line');
      await say(page, 3);
      await station(page, 'Gear line').hover();
      await beat(page, 1500);
      await station(page, 'Differential line').hover();
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Crankshaft line')).toBeVisible();
      await expect(does(page)).toContainText('hardens its journals and pins by induction, grinds them, rolls the fillets and balances the shaft');
    },
  },

  'car-shops-engine': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Engine assembly line'));
      await say(page, 1);
      await pick(page, 'Engine assembly line');
      await fact(page, 'Robots').hover();
      await expect(fact(page, 'Robots')).toHaveText('12');
      await say(page, 2);
      await bring(page, machine(page, '8 assemblers'));
      await say(page, 3);
      await bring(page, machine(page, '10 nutrunners'));
      await say(page, 4);
      await pick(page, 'Engine cold test');
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Engine cold test')).toBeVisible();
      await expect(does(page)).toContainText('Three test beds each turn an unfired engine with an electric motor');
    },
  },

  'car-shops-modules': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Chassis transfer press'));
      await say(page, 1);
      await pick(page, 'Chassis welding cell');
      await say(page, 2);
      await station(page, 'Bumper moulding cell').hover();
      await said(page, 0.51);
      await station(page, 'Bumper paint line').hover();
      await said(page, 0.58);
      await pick(page, 'Cockpit line');
      await say(page, 3);
      await pick(page, 'Powertrain module line');
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Powertrain module line')).toBeVisible();
      await expect(does(page)).toContainText('onto a pallet as the car\'s whole running gear');
    },
  },

  'car-shops-assembly': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Trim line'));
      await say(page, 1);
      await pick(page, 'Trim line');
      await said(page, 0.32);
      await station(page, 'Cockpit fitting').hover();
      await said(page, 0.42);
      await station(page, 'Glazing cell').hover();
      await say(page, 2);
      await pick(page, 'Marriage');
      await say(page, 3);
      await station(page, 'Wheel fitting').hover();
      await beat(page, 1200);
      await station(page, 'Seat fitting').hover();
      await beat(page, 1200);
      await station(page, 'Fluid fill').hover();
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Marriage')).toBeVisible();
      await expect(does(page)).toContainText('A driverless carrier lifts the powertrain module up into the body from below');
    },
  },

  'car-shops-end': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, station(page, 'Electrical test and software'));
      await pick(page, 'Electrical test and software');
      await say(page, 1);
      await station(page, 'Wheel alignment and headlamps').hover();
      await say(page, 2);
      await station(page, 'Roller test').hover();
      await beat(page, 1000);
      await station(page, 'Water test').hover();
      await beat(page, 1000);
      await pick(page, 'Final inspection');
      await say(page, 3);
      await station(page, 'Repair bay').hover();
    },
    check: async ({ page, expect }) => {
      await expect(picked(page, 'Final inspection')).toBeVisible();
      await expect(does(page)).toContainText('Inspectors check the paint, gaps and interior under bright light');
    },
  },

  'car-shops-line': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await pick(page, 'Glazing cell');
      await level(page, 'General assembly').click();
      const line = page.getByRole('group', { name: 'General assembly line map' });
      await say(page, 1);
      await line.hover();
      await say(page, 2);
      await line.getByText(/^\d+\/\d+$/).first().hover();
      await say(page, 3);
      await page.getByRole('region', { name: 'How a stop spreads' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(level(page, 'General assembly')).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('group', { name: 'General assembly line map' }).getByRole('button')).toHaveCount(9);
      await expect(page.getByRole('region', { name: 'How a stop spreads' })).toContainText('A stop here blocks the stations before it once the buffers between fill, and starves the ones after it once theirs run dry.');
    },
  },

  'car-shops-run': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await level(page, 'Plant').click();
      await panel(page).getByRole('button', { name: 'Close Glazing cell' }).click();
      await page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: '5 min a second' }).click();
      await shift(page).getByRole('button', { name: 'Play' }).click();
      await bring(page, station(page, 'Framing station'));
      // The shift's first fault stops the framing station about 2.7 s into play, and the crew has it working again about
      // 9.8 s in. The words keep their own clock from the step's start, so sentence 1, which tells of the stop, the repair
      // and the waiting, is placed to be said over those seconds; these waits hold back only the pointer, and let a test
      // run, which skips the words, see each state.
      await expect(station(page, 'Framing station')).toHaveAccessibleName(/^Framing station: (stopped by a fault|locked out|in repair),/);
      await expect(station(page, 'Respot line')).toHaveAccessibleName(/^Respot line: starved/);
      await say(page, 1);
      await station(page, 'Framing station').hover();
      await said(page, 0.33);
      await station(page, 'Respot line').hover();
      await expect(station(page, 'Framing station')).toHaveAccessibleName('Framing station: working', { timeout: 20_000 });
      await expect(figure(page, 'Mean repair').nth(1)).toHaveText('1 repair, stop to restart');
      await say(page, 2);
      await station(page, 'Framing station').locator('.plant-station-count').hover();
      await say(page, 3);
      await carsMade(page).hover();
      await said(page, 0.75);
      await oee(page).hover();
      await sentence(page, 4);
      await shift(page).getByRole('button', { name: 'Pause' }).click();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Plant floor' })).toBeVisible();
      await expect(page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: '5 min a second' })).toHaveAttribute('aria-checked', 'true');
      await expect(clock(page)).not.toHaveText('06:00');
      expect(Number(await carsMade(page).innerText())).toBeGreaterThan(0);
      await expect(figure(page, 'Mean repair').first()).toHaveText(/^\d+ min$/);
      await expect(figure(page, 'Mean repair').nth(1)).toHaveText(/^[1-9]\d* repairs?, stop to restart$/);
      await expect(oee(page)).toContainText(/^OEE\d+%/);
      await expect(floor(page)).toBeVisible();
    },
  },
};
