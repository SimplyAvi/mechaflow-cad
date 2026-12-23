/* Video 02 of the hand series, The hand assist's readout, with no motor. It opens on the simulated person wearing the
 * assist (made out of the film, as in video 01), reads its checks at the starting pull, a relaxed stroke hand's, where
 * they fail, then for the simulated wearer's looser finger, where they pass, makes the hand much stiffer to show a
 * failing readout with nothing powered offered, puts the finger back, and exports the print files. */
import type { Page } from '@playwright/test';
import { beat, cut, said, sentence, type, type Actions } from '../film';
import { ALL_PASS, build, check, checks, grab, LOOSER_FINGER, panel, pull, START_FAILS, title, toFix } from './hand-assist';

const rail = (page: Page) => panel(page).getByRole('navigation', { name: 'Steps of the standard' });
const tree = (page: Page) => page.getByRole('navigation', { name: 'Feature tree' });

export const handReadout: Actions = {
  'readout-worn': {
    actions: async (context) => {
      const { page, expect } = context;
      await cut(() => build(context));
      await sentence(page, 0, 0);
      await sentence(page, 2);
      await grab(page).locator('.hand-bar-power').hover();
      await sentence(page, 3);
      await grab(page).getByRole('button', { name: 'Close the simulation' }).click();
      await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
      await expect(title(page)).toHaveText('Check the springs, the grip and the skin');
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveCount(0);
      await expect(panel(page)).toContainText(ALL_PASS);
    },
  },

  'readout-start': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await rail(page).getByRole('button', { name: /^Step 1: / }).click();
      await type(pull(page), '2');
      await sentence(page, 1);
      await rail(page).getByRole('button', { name: /^Step 6: / }).click();
      await expect(panel(page).getByRole('status').filter({ hasText: START_FAILS })).toBeVisible();
      await pull(page).hover();
      await sentence(page, 2);
      const springs = check(page, 'Springs open the hand');
      await springs.getByText('Where the limit comes from').click();
      await springs.locator('details p').hover();
      await sentence(page, 3);
      await panel(page).getByRole('status').filter({ hasText: START_FAILS }).hover();
      await sentence(page, 4);
      await springs.locator('div > p').first().hover();
      await sentence(page, 5);
      await toFix(page, 'Effort to close the hand').hover();
      await said(page, 0.9);
      await toFix(page, 'Skin at rest').hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText(START_FAILS);
      await expect(check(page, 'Springs open the hand').locator('details p')).toContainText('Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021');
      await expect(toFix(page, 'Effort to close the hand')).toContainText(/takes up to 4\.\d\d N at a middle ring/);
      await expect(toFix(page, 'Skin at rest')).toBeVisible();
    },
  },

  'readout-checks': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await pull(page).scrollIntoViewIfNeeded();
      await pull(page).hover();
      await sentence(page, 1);
      await type(pull(page), LOOSER_FINGER);
      await expect(panel(page)).toContainText(ALL_PASS);
      await sentence(page, 2);
      await panel(page).getByRole('status').filter({ hasText: ALL_PASS }).hover();
      await sentence(page, 3);
      await checks(page).scrollIntoViewIfNeeded();
      await check(page, 'Springs open the hand').hover();
      await sentence(page, 4);
      await check(page, 'Effort to close the hand').hover();
      await sentence(page, 5);
      await check(page, 'Pull on a finger at rest').hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText(ALL_PASS);
      for (const label of ['Springs open the hand', 'Effort to close the hand', 'Pull on a finger at rest']) {
        await expect(check(page, label).locator('.measure-hand-verdict')).toHaveText('Pass');
      }
      await expect(check(page, 'Effort to close the hand')).toContainText('against the 3.0 N the wearer can grip');
      await expect(check(page, 'Pull on a finger at rest')).toContainText('1.96 N (200 g)');
    },
  },

  'readout-stiff': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await rail(page).getByRole('button', { name: /^Step 1: / }).click();
      await type(pull(page), '12');
      await rail(page).getByRole('button', { name: /^Step 6: / }).click();
      await expect(toFix(page, 'Springs open the hand')).toContainText('No spring in the library is strong enough');
      // The narration says the strongest spring falls about nine newtons short: the figure the panel shows.
      const short = /leave a finger ([\d.]+) N short of opening/.exec(await toFix(page, 'Springs open the hand').innerText());
      expect(Math.round(Number(short?.[1]))).toBe(9);
      await sentence(page, 1);
      await toFix(page, 'Springs open the hand').hover();
      await sentence(page, 2);
      await toFix(page, 'Skin at rest').hover();
      await sentence(page, 3);
      await panel(page).getByRole('status').filter({ hasText: 'None of the springs fits this hand' }).hover();
      await sentence(page, 4);
      await type(pull(page), LOOSER_FINGER);
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText(ALL_PASS);
      await expect(page.getByRole('button', { name: /Wrist control/ })).toHaveCount(0);
      await expect(panel(page)).not.toContainText('Wrist control');
    },
  },

  'readout-files': {
    actions: async ({ page, expect, outputPath }) => {
      await sentence(page, 0, 0);
      await panel(page).getByRole('button', { name: 'Next step' }).click();
      await expect(title(page)).toHaveText('Try the cup grab and export the parts');
      await sentence(page, 1);
      await panel(page).getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
      const download = page.waitForEvent('download', { timeout: 180_000 });
      await panel(page).getByRole('button', { name: 'Export the parts', exact: true }).click();
      // Every printed part is meshed before the file is saved; the wait is left out of the film.
      const file = await cut(() => download);
      await file.saveAs(outputPath(file.suggestedFilename()));
      await sentence(page, 2);
      await panel(page).getByRole('status').filter({ hasText: /^Downloaded hand-assist-/ }).hover();
      await sentence(page, 3);
      await panel(page).getByText('Printed parts', { exact: true }).hover();
      await sentence(page, 4);
      await tree(page).getByRole('heading', { name: 'Components', exact: true }).hover();
      await sentence(page, 5);
      await tree(page).getByRole('button', { name: /^Forearm piece/ }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page).getByRole('status').filter({ hasText: /^Downloaded hand-assist-/ }))
        .toHaveText(/^Downloaded hand-assist-HS3-[0-9A-F]{4}-[0-9A-F]{4}\.zip: the print files and the design sheet\.$/);
      await expect(tree(page).getByRole('button', { name: /^(?!No study)/ }).first()).toHaveText(/^Forearm piece/);
    },
  },

  'readout-outro': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await panel(page).getByText('A clinician will check this before anyone wears it').hover();
      await sentence(page, 1);
      await page.getByText(/^Design draft, not a medical device\./).hover();
      await beat(page, 300);
    },
    check: async ({ page, expect }) => {
      await expect(panel(page).getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' })).toBeChecked();
      await expect(panel(page).getByRole('status').filter({ hasText: /^Downloaded hand-assist-/ })).toBeVisible();
    },
  },
};
