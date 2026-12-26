/* Video 04, Hollow links and the lightest wall: a link made a carbon tube and its thinnest wall found, then the same for a cuff shell.
 * It opens by saying, on screen and aloud, that its design is a bare layout with no person in it, and that the arm
 * assist standard's video shows the arm as a person wears it.
 * Each step waits for the sentence that says what it does (sentence), and the long waits are left out (cut). */
import type { Locator, Page } from '@playwright/test';
import { viewCommand } from '../../journeys/shared';
import { cut, sentence, type Actions } from '../film';

const layout = (page: Page) => page.getByRole('complementary', { name: 'Layout' });
const measure = (page: Page) => page.getByRole('complementary', { name: 'Measure' });
const strength = (page: Page) => layout(page).getByRole('region', { name: 'Strength of Link 1' });
const shell = (page: Page) => measure(page).getByRole('region', { name: 'Shell strength' });

const field = async (panel: Locator, name: string, value: string): Promise<void> => {
  const box = panel.getByRole('textbox', { name, exact: true });
  await box.fill(value);
  await box.press('Enter');
};

const noPersonNote = 'This design is a bare layout with no person in it: you see only the links and the cuff shell. The arm assist standard’s video shows the arm as a person wears it.';

const showNote = (page: Page, text: string) => page.evaluate((note) => {
  const banner = document.createElement('div');
  banner.setAttribute('role', 'note');
  banner.setAttribute('aria-label', 'About this video');
  banner.textContent = note;
  banner.style.cssText = 'position:fixed;top:72px;left:50%;transform:translateX(-50%);max-width:880px;padding:14px 22px;border-radius:10px;background:rgba(20,28,40,0.92);color:#fff;font:600 20px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,0.35);pointer-events:none;z-index:2147483646';
  document.body.append(banner);
}, text);

export const hollowLinks: Actions = {
  'hollow-arm': {
    // Says on screen and aloud that this layout has no person in it, then two links with the study arm's lengths; the build is not filmed.
    actions: async ({ page, expect }) => {
      await showNote(page, noPersonNote);
      await expect(page.getByRole('note', { name: 'About this video' })).toHaveText(noPersonNote);
      await cut(async () => {
        await page.getByRole('button', { name: 'New design…' }).click();
        const start = page.getByRole('dialog', { name: 'New design' });
        await start.getByRole('button', { name: 'Standard robotics' }).click();
        await start.getByRole('button', { name: 'Lay out a machine' }).click();
        await layout(page).getByRole('button', { name: 'Add a first link' }).click();
        await field(layout(page), 'Length (mm)', '316');
        await layout(page).getByRole('button', { name: /^Add link from/ }).click();
        await field(layout(page), 'Length (mm)', '341');
        await viewCommand(page, 'Front').click();
        await viewCommand(page, 'Fit').click();
        await layout(page).getByRole('region', { name: 'Stand-ins' }).getByRole('button', { name: /^Link 1/ }).click();
        await page.mouse.move(700, 450);
        await page.waitForTimeout(600);
      });
      await sentence(page, 2, 0);
      await page.getByRole('note', { name: 'About this video' }).evaluate((banner) => banner.remove());
      await sentence(page, 3);
      await layout(page).getByText(/^Reach, stretched out/).first().hover();
      await sentence(page, 4);
      await layout(page).getByRole('region', { name: 'Stand-ins' }).getByRole('button', { name: /^Link 1/ }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('note', { name: 'About this video' })).toHaveCount(0);
      await expect(layout(page).getByRole('region', { name: 'Stand-ins' }).getByRole('button', { name: /^Link 1/ })).toBeVisible();
      await expect(layout(page).getByRole('region', { name: 'Stand-ins' }).getByRole('button', { name: /^Link 2/ })).toBeVisible();
    },
  },

  'hollow-tube': {
    actions: async ({ page, expect }) => {
      await sentence(page, 1);
      await layout(page).getByRole('combobox', { name: 'Section' }).selectOption('tube');
      await sentence(page, 2);
      await layout(page).getByRole('combobox', { name: 'Made of' }).selectOption('mat-carbon-fiber-nylon');
      await field(layout(page), 'Diameter (mm)', '40');
      await field(layout(page), 'Wall (mm)', '4');
      await expect(strength(page)).toContainText('Holds');
      await sentence(page, 4);
      await strength(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(strength(page)).toContainText('Holds');
      await expect(strength(page)).toContainText('24.1 N/mm²');
    },
  },

  'hollow-search': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await strength(page).getByRole('button', { name: 'Lightest wall' }).click();
      await expect(strength(page)).toContainText('Thinnest wall that holds: 2.5 mm');
      await expect(strength(page)).toContainText('saves 57.4 g');
      await sentence(page, 1);
      await strength(page).hover();
      await sentence(page, 2);
      await strength(page).getByRole('button', { name: /^Use 2\.5 mm/ }).click();
    },
    check: async ({ page, expect }) => {
      await expect(strength(page)).toContainText('Holds');
      await expect(layout(page).getByRole('textbox', { name: 'Wall (mm)', exact: true })).toHaveValue('2.5');
    },
  },

  'hollow-thin': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await field(layout(page), 'Wall (mm)', '2');
      await expect(strength(page)).toContainText('Fails');
      await expect(strength(page)).toContainText('41.4 N/mm² against 70 N/mm²');
      await sentence(page, 1);
      await strength(page).hover();
      await sentence(page, 2);
      await strength(page).getByRole('button', { name: 'Lightest wall' }).click();
      await expect(strength(page)).toContainText('Thinnest wall that holds: 2.5 mm');
      await page.waitForTimeout(1200);
      await strength(page).getByRole('button', { name: /^Use 2\.5 mm/ }).click();
    },
    check: async ({ page, expect }) => {
      await expect(strength(page)).toContainText('Holds');
    },
  },

  'hollow-cuff': {
    // A simulated arm is measured from its photos, and the cuff is proposed from its sizes.
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await page.getByRole('button', { name: 'New design…' }).click();
      const dialog = page.getByRole('dialog', { name: 'New design' });
      await dialog.getByRole('button', { name: 'Standard robotics' }).click();
      await dialog.getByRole('button', { name: 'Measure something' }).waitFor();
      await dialog.getByRole('button', { name: 'Try with a sample arm' }).click();
      await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: 'Start with an average man’s arm' }).click();
      const photos = page.getByRole('dialog', { name: 'Measure from photos' });
      await expect(photos).toContainText('drawn by computer, not taken of a person');
      await sentence(page, 1);
      await cut(async () => { await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 90_000 }); });
      const next = photos.getByRole('button', { name: 'Next' });
      await next.click();
      await sentence(page, 2);
      await next.click();
      await expect(photos).toContainText('This sample arm’s true sizes are known');
      await photos.getByRole('button', { name: 'Fill the table' }).click();
      await measure(page).getByRole('button', { name: 'Go to the forearm cuff' }).click();
    },
    check: async ({ page, expect }) => {
      await expect(measure(page).getByRole('button', { name: 'Propose forearm cuff' })).toBeVisible();
    },
  },

  'hollow-shell': {
    actions: async ({ page, expect }) => {
      await cut(async () => {
        await measure(page).getByRole('button', { name: 'Propose forearm cuff' }).click();
        for (const concern of ['Numb areas', 'Swelling', 'Sores', 'Stiff joints']) await measure(page).getByRole('group', { name: concern }).getByRole('radio', { name: 'No' }).check();
        await measure(page).getByRole('button', { name: 'Propose cuff' }).click();
        const queue = page.getByRole('complementary', { name: 'Proposals' });
        for (const title of ['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU']) await queue.getByRole('article', { name: title }).getByRole('button', { name: 'Accept' }).click();
        await page.getByRole('button', { name: 'Measure arm' }).first().click();
        await measure(page).getByRole('textbox', { name: 'Shell wall', exact: true }).scrollIntoViewIfNeeded();
        await page.mouse.move(700, 450);
      });
      await sentence(page, 0, 0);
      await measure(page).getByRole('combobox', { name: 'Shell material' }).selectOption('mat-carbon-fiber-nylon');
      await measure(page).getByRole('textbox', { name: 'Shell wall', exact: true }).fill('1.6');
      await measure(page).getByRole('button', { name: 'Update cuff' }).click();
      await cut(async () => {
        await expect(page.getByText('Cuff updated.')).toBeVisible({ timeout: 90_000 });
        await shell(page).scrollIntoViewIfNeeded();
        await page.mouse.move(700, 450);
      });
      await sentence(page, 1);
      await shell(page).getByText(/The shell wall holds/).first().hover();
      await expect(shell(page)).toContainText('Holds');
      await sentence(page, 2);
      await shell(page).getByRole('button', { name: 'Lightest wall' }).click();
      await expect(shell(page)).toContainText('Thinnest wall that holds: 1.2 mm');
    },
    check: async ({ page, expect }) => {
      await expect(shell(page)).toContainText('Thinnest wall that holds: 1.2 mm');
    },
  },

  'hollow-load': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await shell(page).getByRole('combobox').selectOption('arm-and-load');
      await expect(shell(page)).toContainText('too thin');
      await sentence(page, 2);
      await shell(page).getByRole('button', { name: 'Lightest wall' }).click();
      await expect(shell(page)).toContainText('Thinnest wall that holds: 3.2 mm');
      await shell(page).getByText(/Thinnest wall that holds/).first().hover();
    },
    check: async ({ page, expect }) => {
      await expect(shell(page)).toContainText('Thinnest wall that holds: 3.2 mm');
    },
  },

  'hollow-outro': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await shell(page).getByText('How this was worked out').hover();
    },
    check: async ({ page, expect }) => {
      await expect(shell(page)).toBeVisible();
    },
  },
};
