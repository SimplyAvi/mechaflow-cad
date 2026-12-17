/* Episode 3, Wire: a cable at real size from the controller connector to the motor, checked against the parts,
 * given a hole where it needs one, its heat estimated, and the work kept safe by autosave. */
import type { Locator, Page } from '@playwright/test';
import { assemblySummary, documentCommand, nodePanel, saveDocumentNamed, treeNode } from '../journeys/shared';
import { assembly } from './design';
import { beat, rest, said, type, type Actions } from './film';

const motor = 'Shoulder motor';

const viewportOf = (page: Page): Locator => page.getByRole('application', { name: '3D viewport' });
const wiringPanel = (page: Page): Locator => page.getByRole('complementary', { name: 'Wiring' });

/** Opens Wiring if it is not open, taking up any newer revision of a part first. */
const openWiring = async (page: Page): Promise<Locator> => {
  const panel = wiringPanel(page);
  if (!await panel.isVisible()) await documentCommand(page, 'Wiring').click();
  await panel.getByRole('heading').first().waitFor();
  const newer = panel.getByRole('button', { name: /^Use revision \d+$/ });
  while (await newer.count()) {
    await newer.first().click();
    await page.waitForTimeout(500);
  }
  return panel;
};

/** Brings the cable up close: zoom in on the middle of the view, then slide the scene across. */
const closeOnCable = async (page: Page): Promise<void> => {
  const box = (await viewportOf(page).boundingBox())!;
  await page.mouse.move(box.x + 400, box.y + 300);
  for (let notch = 0; notch < 3; notch++) {
    await page.mouse.wheel(0, -250);
    await beat(page, 250);
  }
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + 300, box.y + 400);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y + 340, { steps: 14 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await beat(page, 600);
};

/** Puts away the card that a design node leaves over the view when the design is opened again. */
export const clearNode = async (page: Page): Promise<void> => {
  const clear = nodePanel(page).getByRole('button', { name: 'Clear selection' });
  if (await clear.isVisible()) await clear.click();
};

const currentOf = (panel: Locator): Locator => panel.getByRole('textbox', { name: /^Current of / });

const setCurrents = async (page: Page, panel: Locator, amps: string, first?: 'type'): Promise<void> => {
  const fields = currentOf(panel);
  for (let index = 0; index < await fields.count(); index++) {
    if (first === 'type' && index === 0) await type(fields.nth(0), amps);
    else await fields.nth(index).fill(amps);
    await fields.nth(index).press('Enter');
  }
  await page.waitForTimeout(600);
};

export const wire: Actions = {
  S23: {
    actions: async (context) => {
      const { page } = context;
      await (await treeNode(page, 'Base plate')).click();
      await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
      await page.getByRole('region', { name: 'Active document' }).getByText('Isolated part').waitFor();
      await said(page, 0.12);
      await documentCommand(page, 'Connector').click();
      const form = page.getByRole('region', { name: 'New connector' });
      await form.getByRole('combobox', { name: /^Kind/ }).selectOption({ label: 'Stepper motor phases' });
      await form.getByRole('combobox', { name: /^Face/ }).selectOption({ label: 'Bottom face' });
      await said(page, 0.45);
      await type(form.getByRole('textbox', { name: /^Position/ }).first(), '20');
      await form.getByRole('button', { name: 'Add connector' }).click();
      await page.getByRole('region', { name: 'Selected connector' }).waitFor();
      await said(page, 0.8);
      // Seen from below, where it sits.
      await page.getByRole('button', { name: 'Bottom', exact: true }).click();
      await saveDocumentNamed(context, 'Base plate');
      await rest(page);
      await said(page, 1);
      await page.getByRole('button', { name: 'Back to design', exact: true }).click();
      await clearNode(page);
      // The motion labels crowd the picture of the cable, so they go.
      await (await assemblySummary(page)).getByRole('checkbox', { name: 'Show motion labels' }).uncheck();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Assembly');
    },
  },
  S24: {
    actions: async ({ page }) => {
      const panel = await openWiring(page);
      await said(page, 0.15);
      // Both motors list their leads; the shoulder motor's are the first.
      await panel.getByText('Motor leads: A+, A-, B+, B-').first().scrollIntoViewIfNeeded();
      await said(page, 0.64);
      // With two motors there is more than one pair to join, so the two ends are chosen.
      const form = panel.getByRole('form', { name: 'Connect pins' });
      for (const [end, connector] of [[0, 'Base plate \u00b7 Phases'], [1, `${motor} \u00b7 Motor leads`]] as const) {
        await form.getByRole('combobox').nth(end).selectOption({ label: connector });
      }
      await panel.getByRole('button', { name: 'Connect 4 pins' }).click();
      await panel.getByRole('table', { name: 'Nets' }).waitFor();
      await said(page, 0.78);
      await closeOnCable(page);
    },
    check: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      for (const net of [/A\+/, /A-/, /B\+/, /B-/]) await expect(panel.getByRole('table', { name: 'Nets' }).getByRole('row', { name: net }).first()).toBeVisible();
      await expect(panel).toContainText(`${motor} · Motor leads`);
      await expect(panel).toContainText('Generic pinout, check the maker’s datasheet');
    },
  },
  S24b: {
    actions: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      const runs = panel.getByRole('list', { name: 'Cable runs' });
      await runs.scrollIntoViewIfNeeded();
      await said(page, 0.1);
      await panel.getByRole('button', { name: 'Check against the parts' }).click();
      await expect(runs.getByText(/Base plate has no opening there/)).toBeVisible();
      await said(page, 0.7);
      await runs.getByRole('button', { name: /^Show me: .*goes through Base plate/ }).first().click();
      await expect(viewportOf(page)).toHaveAttribute('data-fit-marks', /^[1-9]/);
    },
    check: async ({ page, expect }) => {
      await expect(wiringPanel(page).getByRole('list', { name: 'Cable runs' })).toContainText(/cable runs through .* of Base plate/);
    },
  },
  S24c: {
    actions: async (context) => {
      const { page, expect } = context;
      const panel = wiringPanel(page);
      const openings = panel.getByRole('region', { name: 'Openings for cables' });
      const queue = page.getByRole('complementary', { name: 'Proposals' });
      await openings.scrollIntoViewIfNeeded();
      await openings.getByRole('combobox').selectOption({ label: 'Base plate' });
      await expect(viewportOf(page)).toHaveAttribute('data-pinned', 'true');
      const here = openings.getByRole('group', { name: 'Where cables cross Base plate' });
      await here.scrollIntoViewIfNeeded();
      await said(page, 0.43);
      await here.getByRole('button', { name: /^Review a [\d.]+ mm hole$/ }).click();
      const hole = queue.getByRole('article', { name: /Drill a hole for the .* cable in Base plate/ });
      await hole.waitFor();
      await said(page, 0.57);
      await hole.getByRole('button', { name: 'Accept', exact: true }).click();
      await said(page, 0.63);
      await openWiring(page);
      await expect(panel.getByRole('list', { name: 'Cable runs' })).toContainText(/goes through the [\d.]+ mm hole in Base plate/);
      await said(page, 0.76);
      // The plate's own drawing carries the callout, with no edit.
      await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /^Base plate/ }).click();
      await saveDocumentNamed(context, 'Base plate');
      await rest(page);
      await documentCommand(page, '2D drawing').click();
      await expect(page.getByRole('region', { name: '2D drawing Base plate' }).getByRole('img', { name: '2D drawing of Base plate' })).toContainText(/Ø[\d.]+ THRU/);
    },
    check: async ({ page, expect }) => {
      await said(page, 0.97);
      await page.getByRole('button', { name: 'Close drawing' }).click();
      await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /^Pick-and-place arm/ }).click();
      await openWiring(page);
      await expect(wiringPanel(page).getByRole('list', { name: 'Cable runs' })).not.toContainText('has no opening there');
      await closeOnCable(page);
    },
  },
  S24d: {
    actions: async ({ page }) => {
      const panel = await openWiring(page);
      const runs = panel.getByRole('list', { name: 'Cable runs' });
      await currentOf(panel).first().scrollIntoViewIfNeeded();
      await said(page, 0.03);
      await setCurrents(page, panel, '2', 'type');
      await runs.scrollIntoViewIfNeeded();
      await said(page, 0.44);
      await runs.locator('details.figure-working').first().locator('summary').click();
      await said(page, 0.58);
      await currentOf(panel).first().scrollIntoViewIfNeeded();
      await setCurrents(page, panel, '10');
      await runs.scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      const runs = panel.getByRole('list', { name: 'Cable runs' });
      await expect(runs).toContainText(/an opening at least [\d.]+ mm across where it goes through Base plate/);
      await expect(runs).toContainText('estimate');
      await said(page, 0.94);
      await currentOf(panel).first().scrollIntoViewIfNeeded();
      await setCurrents(page, panel, '2');
      await expect(runs).toContainText(/stays 10 °C under its heat limit/);
      await runs.scrollIntoViewIfNeeded();
    },
  },
  A1: {
    actions: async ({ page, expect }) => {
      await said(page, 0.12);
      await page.getByText(/^Autosaved \d\d:\d\d$/).hover();
      await said(page, 0.37);
      await page.getByRole('switch', { name: 'Autosave' }).hover();
      await said(page, 0.49);
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Unsaved changes');
      await page.getByRole('region', { name: 'Active document' }).getByText(/^Assembly · revision \d+$/).hover();
      await said(page, 0.6);
      await page.reload();
      const recovered = page.getByRole('region', { name: 'Recovered unsaved changes' });
      await expect(recovered).toContainText(/Recovered unsaved changes from \d\d:\d\d/);
      await said(page, 0.78);
      await recovered.getByRole('button', { name: 'Restore' }).click();
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Unsaved changes');
    },
    check: async (context) => {
      const { page, expect } = context;
      await said(page, 0.9);
      await saveDocumentNamed(context, assembly);
      await rest(page);
      await expect(page.getByRole('region', { name: 'Recovered unsaved changes' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Saved');
    },
  },
};
