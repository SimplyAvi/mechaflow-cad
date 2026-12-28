/* Video 01 of the car-lab series, The car and its parts. A new combustion car opens Car lab in its own document tab, and
 * the first step's five Try this items are done in order, each ticking itself: a design decision opened, a line of the
 * Engine system picked, which lights the model, the Flattened list sorted heaviest line first, a search, and the list
 * downloaded. */
import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import { parseCsv } from '../../../src/csv';
import { documentCommand } from '../../journeys/shared';
import { sentence, type, type Actions } from '../film';
import {
  allParts, bring, carLabStep, carModel, expectInOwnTab, expectStatus, expectTicked, lab, labLine, lineRows, openLab, partSearch, partsOf,
  pointAtItem, pointAtStep, say, systemRow, tableView, tryList,
} from './car-lab';

const decision = (scope: Locator, topic: string): Locator =>
  scope.getByRole('list', { name: 'Design decisions' }).getByRole('listitem').filter({ hasText: new RegExp(`^${topic}`) });
const lineSort = (scope: Locator): Locator => allParts(scope).getByRole('columnheader', { name: /^Line/ });

export const carLabParts: Actions = {
  'car-parts-open': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await page.getByRole('button', { name: 'New design…' }).hover();
      await say(page, 2);
      await openLab(context, { typed: true });
      await say(page, 4);
      await pointAtStep(lab(page), 'The car and its parts');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expectInOwnTab(context);
      await expect(carLabStep(lab(page), 'The car and its parts')).toHaveAttribute('aria-current', 'step');
      await expect(lab(page).getByRole('navigation', { name: 'Car lab steps' }).getByRole('listitem')).toHaveCount(6);
      await expectStatus(context, 'step 1 of 6: The car and its parts', 0, 5);
    },
  },

  'car-parts-guide': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await lab(page).locator('.car-lab-going').hover();
      await say(page, 2);
      await tryList(lab(page)).hover();
      await say(page, 3);
      await labLine(page).filter({ hasText: /^Try this: / }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(lab(page).locator('.car-lab-going')).toContainText('the parts list adds up 251 lines, 517 pieces, to a 1,171 kg curb mass');
      await expect(lab(page).locator('.car-lab-going')).toContainText('79.2 kg under the 1,250 kg budget');
      await expect(tryList(lab(page)).getByText(/^\d+ of \d+ done$/)).toHaveText('0 of 5 done');
    },
  },

  'car-parts-decision': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await pointAtItem(lab(page), 0);
      await say(page, 1);
      await bring(page, decision(lab(page), 'Engine type').locator('summary'));
      await decision(lab(page), 'Engine type').locator('summary').click();
      await say(page, 4);
      await bring(page, tryList(lab(page)).getByRole('listitem').first());
    },
    check: async (context) => {
      const { page, expect } = context;
      const engineType = decision(lab(page), 'Engine type');
      await expect(engineType.locator('details')).toHaveAttribute('open', '');
      await expect(engineType).toContainText('A 1.6 liter naturally aspirated four-cylinder with port fuel injection');
      await expect(engineType).toContainText('A cycle simulation of it can be checked honestly without a turbocharger map or a fuel spray model');
      await expect(engineType).toContainText('Also weighed: 1.0 liter turbocharged three-cylinder; 1.5 liter turbocharged direct injection; Gasoline-electric hybrid.');
      await expectTicked(context, lab(page), [true, false, false, false, false]);
    },
  },

  'car-parts-engine': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, systemRow(lab(page), 'Engine'));
      await say(page, 1);
      await systemRow(lab(page), 'Engine').click();
      await say(page, 2);
      await lineRows(partsOf(lab(page), 'Engine')).first().click();
      await carModel(lab(page)).hover();
      await say(page, 3);
      await pointAtStep(lab(page), 'The car and its parts');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(systemRow(lab(page), 'Engine')).toHaveAttribute('aria-expanded', 'true');
      await expect(systemRow(lab(page), 'Engine')).toContainText('76 lines');
      await expect(carModel(lab(page)).getByRole('img')).toHaveAccessibleName('The MF-1 as a see-through sketch, with Engine lit');
      await expectTicked(context, lab(page), [true, true, false, false, false]);
      await expect(carLabStep(lab(page), 'The car and its parts')).toHaveAccessibleName(/, done/);
      await expect(labLine(page).filter({ hasText: /steps done$/ })).toHaveText('1 of 6 steps done');
    },
  },

  'car-parts-heaviest': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, tableView(lab(page), 'Flattened'));
      await say(page, 1);
      await tableView(lab(page), 'Flattened').click();
      await say(page, 2);
      await lineSort(lab(page)).getByRole('button').click();
      await lineRows(allParts(lab(page))).first().hover();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(lineSort(lab(page))).toHaveAttribute('aria-sort', 'descending');
      const first = lineRows(allParts(lab(page))).first();
      await expect(first).toContainText('Body side outer panel');
      await expect(first).toContainText('56');
      await expectTicked(context, lab(page), [true, true, true, false, false]);
    },
  },

  'car-parts-search': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await type(partSearch(lab(page)), 'aluminum');
      await say(page, 1);
      await lineRows(allParts(lab(page))).first().hover();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(partSearch(lab(page))).toHaveValue('aluminum');
      await expect(lineRows(allParts(lab(page)))).toHaveCount(19);
      await expectTicked(context, lab(page), [true, true, true, true, false]);
    },
  },

  'car-parts-download': {
    actions: async ({ page, memory, outputPath }) => {
      await sentence(page, 0, 0);
      const download = page.waitForEvent('download');
      await lab(page).getByRole('button', { name: 'Download CSV' }).click();
      const file = await download;
      memory.partsFile = file.suggestedFilename();
      await file.saveAs(outputPath(file.suggestedFilename()));
      await say(page, 1);
      await documentCommand(page, 'Parts CSV').hover();
      await say(page, 2);
      await labLine(page).filter({ hasText: /^Try this: / }).hover();
      await pointAtStep(lab(page), 'Engine');
    },
    check: async (context) => {
      const { page, expect, memory, outputPath } = context;
      expect(memory.partsFile).toBe('mf-1-v1-parts.csv');
      const [, ...rows] = parseCsv(readFileSync(outputPath('mf-1-v1-parts.csv'), 'utf8'));
      expect(rows.filter((row) => row.some(Boolean))).toHaveLength(251);
      await expectTicked(context, lab(page), [true, true, true, true, true]);
      await expectStatus(context, 'step 1 of 6: The car and its parts', 5, 5);
    },
  },
};
