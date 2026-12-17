/* Episode 3, Make: wire it (a cable at real size, checked against the parts, given a hole where it needs one,
 * its heat estimated), keep the work safe, justify it, find who makes it, and the car coda. */
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { assemblySummary, component, documentCommand, expectRecorded, nodePanel, requirementList, ribbonTab, saveDocumentNamed, stateSentence, treeNode } from '../journeys/shared';
import { assembly, project } from './design';
import { beat, outputDirectory, rest, said, scrollThrough, type, type Actions } from './film';

const shops = 'tests/fixtures/shops/synthetic-shops.json';
const hardware = 'tests/fixtures/shops/synthetic-hardware-store.json';
const rule = 'Prompt for an explicit safety factor target';
const motor = 'Shoulder motor';

const download = async (page: Page, press: () => Promise<void>, name: string): Promise<string> => {
  const started = page.waitForEvent('download');
  await press();
  const file = await started;
  await file.saveAs(join(outputDirectory, 'exports', name));
  return file.suggestedFilename();
};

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
const clearNode = async (page: Page): Promise<void> => {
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

/** What the store lookup is answered with while filming: made-up stores, and nothing is asked of the real service. */
const nearbyAnswers: Record<string, unknown[]> = {
  '[shop=hardware]': [
    { osm_type: 'node', osm_id: 9100001, category: 'shop', type: 'hardware', lat: '40.0153', lon: '-105.2701', name: 'Stubbed Hardware Counter (test data)', address: { house_number: '1', road: 'Test Street', city: 'Testville' }, extratags: { phone: '+1 555 0177', opening_hours: 'Mo-Fr 08:00-17:00' } },
    { osm_type: 'way', osm_id: 9100002, category: 'shop', type: 'hardware', lat: '40.0600', lon: '-105.3000', name: 'Stubbed Far Hardware (test data)', address: { city: 'Testville' }, extratags: null },
  ],
  '[shop=doityourself]': [],
  '[shop=trade]': [
    { osm_type: 'node', osm_id: 9100003, category: 'shop', type: 'trade', lat: '40.0200', lon: '-105.2800', name: 'Stubbed Bearing Supply (test data)', address: {}, extratags: { phone: '+1 555 0178', email: 'sales@stub.example.invalid' } },
  ],
};

export const make: Actions = {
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
      await panel.getByText('Motor leads: A+, A-, B+, B-').scrollIntoViewIfNeeded();
      await said(page, 0.64);
      await panel.getByRole('button', { name: 'Connect 4 pins' }).click();
      await panel.getByRole('table', { name: 'Nets' }).waitFor();
      await said(page, 0.78);
      await closeOnCable(page);
    },
    check: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      for (const net of [/A\+/, /A-/, /B\+/, /B-/]) await expect(panel.getByRole('table', { name: 'Nets' }).getByRole('row', { name: net }).first()).toBeVisible();
      await expect(panel).toContainText(`${motor} · Motor leads`);
      await expect(panel).toContainText('Generic pinout, check your motor’s datasheet');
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
  S25: {
    actions: async ({ page }) => {
      await (await requirementList(page)).getByRole('button', { name: 'Link a reference to Payload' }).click();
      const panel = page.getByRole('complementary', { name: 'References' });
      await type(panel.getByRole('searchbox', { name: 'Search references' }), 'safety factor');
      await beat(page, 1500);
      await panel.getByRole('button', { name: `Link ${rule}` }).click();
      await panel.getByRole('combobox', { name: `Compliance with ${rule}` }).selectOption('does-not-meet');
      await type(panel.getByRole('textbox', { name: `Reason for ${rule}` }), 'No safety factor target is set yet.');
      await panel.getByRole('button', { name: 'Record' }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect((await requirementList(page)).getByRole('button', { name: `${rule}: Does not meet` })).toBeVisible();
      await beat(page, 2000);
      await documentCommand(page, 'References').click();
      await saveDocumentNamed(context, assembly);
    },
  },
  S26: {
    actions: async ({ page, expect }) => {
      await (await component(page, 'Upper arm link')).click();
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Decisions').click();
      const panel = page.getByRole('region', { name: 'Decisions for Upper arm link' });
      await panel.getByRole('button', { name: 'Compare materials' }).click();
      await panel.getByRole('checkbox', { name: /PETG.*FDM/ }).check();
      await panel.getByRole('checkbox', { name: /Aluminum 6061-T6\s*CNC/ }).check();
      const printed = panel.getByRole('group', { name: /^Generic PETG.*, FDM/ });
      await said(page, 0.31);
      // Each figure opens onto how it was worked out, and says what kind of source it is.
      await printed.getByText('How it was worked out').first().click();
      await expect(printed).toContainText('Hand calculation');
      await said(page, 0.6);
      await printed.getByRole('radio', { name: 'Choose this' }).check();
      await type(panel.getByRole('textbox', { name: 'Why this choice' }), 'Printable in a classroom and light enough for the motor.');
      await type(panel.getByRole('textbox', { name: /^Why not Aluminum/ }), 'Needs a machine shop and costs more.');
      await panel.getByRole('checkbox', { name: /^Payload: 1 kg/ }).first().check();
      await said(page, 0.76);
      await panel.getByRole('button', { name: 'Record decision' }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      const records = page.getByRole('list', { name: 'Recorded decisions' });
      await expect(records).toContainText('Generic PETG');
      // Nothing is linked to it yet, so the app says it rests on the user's word and not on analysis.
      await expect(records).toContainText('Chosen by you, not analyzed');
      await expect(records).not.toContainText(/approved/i);
      await records.getByText('Chosen by you, not analyzed').first().scrollIntoViewIfNeeded();
      await said(page, 0.9);
    },
  },
  S26b: {
    actions: async ({ page, expect }) => {
      const panel = page.getByRole('region', { name: 'Decisions for Upper arm link' });
      const records = panel.getByRole('list', { name: 'Recorded decisions' });
      await records.getByRole('button', { name: /^Revise/ }).click();
      const torque = panel.getByRole('checkbox', { name: /Shoulder motor: torque/ });
      await torque.scrollIntoViewIfNeeded();
      await said(page, 0.2);
      await torque.check();
      await said(page, 0.38);
      await panel.getByText(/reads Backed by analysis only while it passes and is current/).scrollIntoViewIfNeeded();
      await said(page, 0.68);
      await panel.getByRole('button', { name: 'Update decision' }).click();
      await expect(records).toContainText('Backed by analysis');
    },
    check: async (context) => {
      const { page, expect } = context;
      const records = page.getByRole('list', { name: 'Recorded decisions' });
      await expect(records).toContainText('Approved for this use');
      await expect(records).toContainText('Analysis result');
      await records.getByText('Backed by analysis').first().scrollIntoViewIfNeeded();
      await said(page, 0.95);
      await saveDocumentNamed(context, assembly);
      await rest(page);
    },
  },
  S26c: {
    actions: async ({ page, expect }) => {
      const learning = page.getByRole('button', { name: 'Learning', exact: true });
      await said(page, 0.12);
      await learning.click();
      await expect(learning).toHaveAttribute('aria-pressed', 'true');
      await (await component(page, 'Forearm link')).click();
      await ribbonTab(page, 'Analyze');
      const panel = page.getByRole('region', { name: 'Decisions for Forearm link' });
      if (!await panel.isVisible()) await documentCommand(page, 'Decisions').click();
      await panel.getByRole('button', { name: 'Compare materials' }).click();
      await panel.getByRole('checkbox', { name: /PETG.*FDM/ }).check();
      await panel.getByRole('checkbox', { name: /Aluminum 6061-T6\s*CNC/ }).check();
      await expect(panel).not.toContainText('Analysis it rests on');
      await said(page, 0.55);
      const printed = panel.getByRole('group', { name: /^Generic PETG.*, FDM/ });
      await printed.getByText('How it was worked out').first().click();
      await said(page, 0.7);
      await printed.getByRole('radio', { name: 'Choose this' }).check();
      await type(panel.getByRole('textbox', { name: 'Why this choice' }), 'The same plastic as the upper arm.');
      await type(panel.getByRole('textbox', { name: /^Why not Aluminum/ }), 'Needs a machine shop.');
      await said(page, 0.86);
      await panel.getByRole('button', { name: 'Record decision' }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      const records = page.getByRole('list', { name: 'Recorded decisions' });
      await expect(records).toContainText('Chosen by you, not analyzed');
      await expect(records).toContainText('Analysis is not needed here');
      await expect(records).not.toContainText(/approved/i);
      await records.getByText('Analysis is not needed here').first().scrollIntoViewIfNeeded();
      await said(page, 0.99);
      await page.getByRole('button', { name: 'Learning', exact: true }).click();
      await saveDocumentNamed(context, assembly);
      await rest(page);
    },
  },
  S26d: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Assembly');
      await (await component(page, 'Upper arm link')).click();
      await page.getByRole('region', { name: 'Selected solid' }).getByRole('button', { name: 'Open part', exact: true }).click();
      const card = page.getByRole('region', { name: 'Active document' });
      await card.getByText(/^Isolated part · revision \d+$/).waitFor();
      await said(page, 0.22);
      await card.getByRole('button', { name: 'How the design uses this part' }).click();
      const rollup = page.getByRole('region', { name: 'How the design uses Upper arm link' });
      await rollup.waitFor();
      await said(page, 0.3);
      await scrollThrough(page, rollup, 360, 900);
      await said(page, 0.7);
      await card.getByText(/^Isolated part · revision \d+$/).hover();
    },
    check: async ({ page, expect }) => {
      const rollup = page.getByRole('region', { name: 'How the design uses Upper arm link' });
      await expect(rollup).toContainText('Which material and process for Upper arm link?');
      await expect(rollup).toContainText('Shoulder motor: torque for the joint it drives');
      await expect(rollup.getByRole('button', { name: 'Open Pick-and-place arm' })).toBeVisible();
      await said(page, 0.78);
      await page.getByRole('button', { name: 'Back to design', exact: true }).click();
      // The wire that ends on the base plate is on its page too.
      await (await component(page, 'Base plate')).click();
      await page.getByRole('region', { name: 'Selected solid' }).getByRole('button', { name: 'Open part', exact: true }).click();
      await page.getByRole('region', { name: 'Active document' }).getByRole('button', { name: 'How the design uses this part' }).click();
      const plate = page.getByRole('region', { name: 'How the design uses Base plate' });
      await expect(plate).toContainText(`Base plate · Phases to ${motor} · Motor leads`);
      await plate.getByText(`Base plate · Phases to ${motor} · Motor leads`).scrollIntoViewIfNeeded();
      await said(page, 0.97);
      await page.getByRole('button', { name: 'Back to design', exact: true }).click();
      await clearNode(page);
    },
  },
  S27: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Report').click();
      const report = page.getByRole('article', { name: /design rationale/i });
      await beat(page, 2000);
      await scrollThrough(page, report, 1200, 300);
      await said(page, 0.4);
      await report.getByRole('table', { name: 'Decisions and the evidence each rests on' }).scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const report = page.getByRole('article', { name: /design rationale/i });
      const evidence = report.getByRole('table', { name: 'Decisions and the evidence each rests on' });
      await expect(evidence.getByRole('columnheader', { name: 'Evidence' })).toBeVisible();
      await expect(evidence.getByRole('row').filter({ hasText: 'Upper arm link' })).toContainText('Backed by analysis');
      await expect(report.getByRole('heading', { name: 'Standards compliance matrix' })).toBeAttached();
      await expect(report).toContainText('Needs a machine shop and costs more.');
      await beat(page, 3000);
      await download(page, () => page.getByRole('button', { name: 'Download Markdown' }).click(), 'design-report.md');
      await beat(page);
      await page.getByRole('button', { name: 'Close report' }).click();
    },
  },
  S28: {
    actions: async ({ page, expect }) => {
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Sourcing').click();
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      await view.getByRole('button', { name: 'Shop directory…' }).click();
      const directory = page.getByRole('dialog', { name: 'Shop directory' });
      await beat(page, 1200);
      await directory.getByLabel('Shop pack or CSV to import').setInputFiles(shops);
      await beat(page, 1500);
      await directory.getByLabel('Shop pack or CSV to import').setInputFiles(hardware);
      const replace = directory.getByRole('button', { name: 'Replace with the file’s' });
      if (await replace.isVisible({ timeout: 1500 }).catch(() => false)) await replace.click();
      await expect(directory.getByRole('list', { name: 'Shops' })).toContainText('Synthetic Hardware Counter');
      await expect(directory.getByRole('list', { name: 'Shops' })).toContainText('Synthetic Print Bench');
      await said(page, 0.2);
      await directory.getByRole('button', { name: 'Close shop directory' }).click();
      await type(view.getByRole('textbox', { name: 'Your location' }), '40.015, -105.27');
      await view.getByRole('button', { name: 'Set', exact: true }).click();
      const map = view.getByRole('img', { name: /Map of 3 shops by distance and direction from you, north up/ });
      await map.scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      const key = view.getByRole('list', { name: 'Shops on the map' });
      await expect(key.getByRole('listitem').first()).toContainText('Synthetic Hardware Counter');
      await expect(view.getByRole('heading', { name: 'Not on the map: no place listed' }).locator('..')).toContainText('Synthetic Unstated Works');
      const ranked = view.getByRole('list', { name: /shops ranked/i });
      const print = ranked.getByRole('listitem').filter({ hasText: 'Synthetic Print Bench' });
      await said(page, 0.6);
      await print.scrollIntoViewIfNeeded();
      await expect(print.getByRole('link', { name: 'Call +1 555 0100' })).toBeVisible();
      await expect(print.getByRole('link', { name: 'Email quotes@print.example.invalid' })).toBeVisible();
      await said(page, 0.77);
      await view.getByRole('radio', { name: 'Hardware stores' }).check();
      await expect(ranked.getByRole('listitem')).toHaveCount(1);
      await expect(ranked.getByRole('listitem').first()).toContainText('Hardware store');
      await said(page, 0.88);
      await view.getByRole('radio', { name: 'All' }).check();
      await view.getByRole('radio', { name: 'Pick up' }).check();
      await expect(print).toContainText('Lead time, picked up');
      await print.scrollIntoViewIfNeeded();
      await said(page, 0.99);
      await view.getByRole('radio', { name: 'Deliver' }).check();
    },
  },
  S28b: {
    actions: async ({ page, expect }) => {
      // Answered here, so no request is made of the real service while filming.
      const asked: string[] = [];
      await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
        const request = route.request();
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'user-agent', 'access-control-allow-methods': 'GET,OPTIONS' };
        if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
        asked.push(request.url());
        const tag = decodeURIComponent(new URL(request.url()).searchParams.get('q') ?? '');
        await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(nearbyAnswers[tag] ?? []) });
      });
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      const panel = view.getByRole('region', { name: 'Find nearby stores online' });
      await panel.scrollIntoViewIfNeeded();
      const toggle = panel.getByRole('switch', { name: 'Allow looking up stores online' });
      await expect(toggle).not.toBeChecked();
      await expect(panel).toContainText('Off. Nothing is sent');
      expect(asked).toEqual([]);
      await said(page, 0.25);
      await panel.getByRole('group', { name: 'What is sent' }).scrollIntoViewIfNeeded();
      await said(page, 0.5);
      await toggle.click();
      await panel.getByRole('button', { name: 'Find nearby stores' }).click();
      await expect(panel.getByRole('status').filter({ hasText: 'Added 3 stores' })).toContainText('They are marked unverified');
      await said(page, 0.7);
      const buy = view.getByRole('region', { name: 'Where to buy', exact: true });
      await buy.scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      const panel = view.getByRole('region', { name: 'Find nearby stores online' });
      const buy = view.getByRole('region', { name: 'Where to buy', exact: true });
      await expect(buy).toContainText('Unverified');
      await expect(buy).toContainText('Call to confirm it exists, its hours and what it stocks.');
      await expect(buy).not.toContainText(/in stock\b(?! or)|available now/i);
      await said(page, 0.97);
      // Put back as found: the stores nobody checked go, and the lookup is off again.
      await panel.scrollIntoViewIfNeeded();
      await panel.getByRole('button', { name: /Remove 3 unverified stores/ }).click();
      await panel.getByRole('button', { name: 'Remove 3 unverified stores' }).click();
      await expect(panel).toContainText('Removed 3 unverified stores.');
      await panel.getByRole('switch', { name: 'Allow looking up stores online' }).click();
      await expect(panel.getByRole('switch', { name: 'Allow looking up stores online' })).not.toBeChecked();
      await page.unroute('https://nominatim.openstreetmap.org/**');
      await view.getByRole('button', { name: 'Close sourcing' }).click();
    },
  },
  S29: {
    actions: async ({ page }) => {
      await page.getByRole('banner').getByRole('button', { name: 'Fabrication lookup' }).click();
      const lookup = page.getByRole('dialog', { name: 'Fabrication lookup' });
      await beat(page, 2000);
      await type(lookup.getByRole('searchbox', { name: 'Search parts or a label' }), 'PETG');
    },
    check: async ({ page, expect }) => {
      const lookup = page.getByRole('dialog', { name: 'Fabrication lookup' });
      await expect(lookup.getByRole('table', { name: /fabrication/i }).getByRole('row', { name: /Base plate.*FDM-PETG-0-0-MI/ }).first()).toBeVisible();
      await expect(lookup.getByRole('table', { name: /fabrication/i }).getByRole('row', { name: /Upper arm link.*Needs analysis/ }).first()).toBeVisible();
      await beat(page, 3000);
      await lookup.getByRole('button', { name: 'Close lookup' }).click();
    },
  },
  S30: {
    actions: async ({ page }) => {
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      if (!await view.isVisible()) await documentCommand(page, 'Sourcing').click();
      await beat(page, 3000);
      await scrollThrough(page, view, 700);
    },
    check: async ({ page, expect }) => {
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      const packet = view.getByRole('button', { name: /^Quote packet for all \d+ parts$/ });
      await packet.scrollIntoViewIfNeeded();
      await download(page, () => packet.click(), 'quote-packet.zip');
      await expect(view).toContainText('Nothing was sent');
      await view.getByText('Nothing was sent').scrollIntoViewIfNeeded();
      await beat(page, 3000);
      await view.getByRole('button', { name: 'Close sourcing' }).click();
    },
  },
  S31: {
    actions: async (context) => {
      const { page } = context;
      await page.getByRole('button', { name: 'Files', exact: true }).click();
      await beat(page, 3000);
      await page.getByRole('button', { name: 'Model', exact: true }).click();
      await saveDocumentNamed(context, assembly);
      await page.getByRole('button', { name: /^Switch project/ }).click();
    },
    check: async ({ page, expect }) => {
      const bundle = page.getByRole('menuitem', { name: `Export ${project} bundle…` });
      await expect(bundle).toBeEnabled();
      const file = await download(page, () => bundle.click(), 'project-bundle.zip');
      expect(file).toContain('Gripper');
    },
  },
  K1: {
    actions: async ({ page }) => {
      await page.getByRole('button', { name: /^Switch project/ }).click();
      await page.getByRole('menuitem', { name: 'New project…' }).click();
      const dialog = page.getByRole('dialog', { name: 'New project' });
      await type(dialog.getByRole('textbox', { name: 'Project name' }), 'Road car');
      await type(dialog.getByRole('textbox', { name: 'Project purpose' }), 'A road car that reaches 240 km/h');
      await dialog.getByRole('button', { name: 'Create project' }).click();
      await page.getByRole('button', { name: 'New design…' }).click();
      const car = page.getByRole('dialog', { name: 'New design' });
      await stateSentence(car, 'A road car that reaches 240 km/h', 'Continue');
      await beat(page, 1500);
      await car.getByRole('radio', { name: /combustion/i }).check();
      await car.getByRole('button', { name: 'Create blank design' }).click();
      await page.getByRole('region', { name: /proposed (part|system) tree/i }).getByRole('button', { name: /^Accept all \d+$/ }).click();
    },
    check: async (context) => {
      await expectRecorded(context, [['Top speed', '240 km/h', 'You said']]);
    },
  },
  K1b: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Analyses').click();
      await rest(page);
    },
    check: async ({ page, expect }) => {
      const panel = page.getByRole('region', { name: 'Analyses', exact: true });
      await expect(panel.getByRole('list', { name: 'Screening checks' })).toContainText('Falls short');
      await said(page, 0.6);
      const unsupported = panel.getByRole('list', { name: 'Not analyzed' });
      await unsupported.scrollIntoViewIfNeeded();
      await expect(unsupported).toContainText('Unsupported');
      await expect(unsupported).toBeInViewport();
    },
  },
};
