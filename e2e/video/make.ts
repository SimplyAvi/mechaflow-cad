/* Episode 3, Make: wire it, justify it, find who makes it, and the car coda. */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { StepContext } from '../gate/types';
import { addConnector, component, documentCommand, expectRecorded, nodePanel, requirementList, ribbonTab, saveDocumentNamed, stateSentence, treeNode } from '../journeys/shared';
import { assembly, project } from './design';
import { beat, outputDirectory, rest, said, scrollThrough, type, type Actions } from './film';

const shops = 'tests/fixtures/shops/synthetic-shops.json';
const rule = 'Prompt for an explicit safety factor target';

const download = async (page: Page, press: () => Promise<void>, name: string): Promise<string> => {
  const started = page.waitForEvent('download');
  await press();
  const file = await started;
  await file.saveAs(join(outputDirectory, 'exports', name));
  return file.suggestedFilename();
};

const connectorOn = async (context: StepContext, part: string, kind: string): Promise<void> => {
  const { page } = context;
  await (await treeNode(page, part)).click();
  await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
  await page.getByRole('region', { name: 'Active document' }).getByText('Isolated part').waitFor();
  await addConnector(context, part, kind);
  await beat(page, 1500);
  await page.getByRole('button', { name: 'Back to design', exact: true }).click();
};

export const make: Actions = {
  S23: {
    actions: async (context) => {
      await connectorOn(context, 'Base plate', 'Controller motor output');
      await connectorOn(context, 'Upper arm link', 'Servo or motor with driver');
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Assembly');
    },
  },
  S24: {
    actions: async ({ page }) => {
      await documentCommand(page, 'Wiring').click();
      const panel = page.getByRole('complementary', { name: 'Wiring' });
      const newer = panel.getByRole('button', { name: /^Use revision \d+$/ });
      await panel.getByRole('heading').first().waitFor();
      while (await newer.count()) {
        await newer.first().click();
        await page.waitForTimeout(500);
      }
      await panel.getByRole('combobox', { name: 'From' }).selectOption({ label: 'Base plate · Motor output' });
      await panel.getByRole('combobox', { name: 'To', exact: true }).selectOption({ label: 'Upper arm link · Drive' });
      await beat(page, 1500);
      await panel.getByRole('button', { name: 'Connect 3 pins' }).click();
      await beat(page, 3000);
      await panel.getByRole('list', { name: 'Cable runs' }).scrollIntoViewIfNeeded();
      await beat(page, 4000);
    },
    check: async (context) => {
      const { page, expect } = context;
      const panel = page.getByRole('complementary', { name: 'Wiring' });
      const nets = panel.getByRole('table', { name: /nets/i });
      for (const net of [/V\+/, /GND/, /PWM/]) await expect(nets.getByRole('row', { name: net }).first()).toBeVisible();
      // One bend is tighter than the wire likes, and the router says so.
      await expect(panel.getByRole('list', { name: 'Cable runs' })).toContainText('Bend of');
      // The cable is judged against the exact solid of every part, and here it goes through the upper arm, which has no opening for it.
      await expect(panel.getByRole('list', { name: 'Cable runs' }).getByText(/cable runs through .* of Upper arm link/)).toBeVisible();
      await download(page, () => panel.getByRole('button', { name: 'Download WireViz' }).click(), 'harness.yml');
      await download(page, () => panel.getByRole('button', { name: 'Download CSV' }).click(), 'harness.csv');
      await documentCommand(page, 'Wiring').click();
      await saveDocumentNamed(context, assembly);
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
      await beat(page, 2500);
      // Each figure opens onto how it was worked out, and says what kind of source it is.
      await printed.getByText('How it was worked out').first().click();
      await expect(printed).toContainText('Hand calculation');
      await beat(page, 3500);
      await printed.getByRole('radio', { name: 'Choose this' }).check();
      await type(panel.getByRole('textbox', { name: 'Why this choice' }), 'Printable in a classroom and light enough for the motor.');
      await type(panel.getByRole('textbox', { name: /^Why not Aluminum/ }), 'Needs a machine shop and costs more.');
      await panel.getByRole('checkbox', { name: /^Payload: 1 kg/ }).first().check();
      await panel.getByRole('button', { name: 'Record decision' }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(page.getByRole('list', { name: 'Recorded decisions' })).toContainText('Generic PETG');
      // Nothing is linked to it yet, so the app says it rests on the user's word and not on analysis.
      await expect(page.getByRole('list', { name: 'Recorded decisions' })).toContainText('Chosen by you, not analyzed');
      await beat(page, 2000);
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Decisions').click();
      await saveDocumentNamed(context, assembly);
    },
  },
  S27: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Report').click();
      const report = page.getByRole('article', { name: /design rationale/i });
      await beat(page, 2500);
      await scrollThrough(page, report, 3600, 360);
    },
    check: async ({ page, expect }) => {
      const report = page.getByRole('article', { name: /design rationale/i });
      await expect(report.getByRole('heading', { name: 'Standards compliance matrix' })).toBeVisible();
      await expect(report).toContainText('Needs a machine shop and costs more.');
      await download(page, () => page.getByRole('button', { name: 'Download Markdown' }).click(), 'design-report.md');
      await beat(page);
      await page.getByRole('button', { name: 'Close report' }).click();
    },
  },
  S28: {
    actions: async ({ page }) => {
      await documentCommand(page, 'Sourcing').click();
      await page.getByRole('region', { name: 'Sourcing', exact: true }).getByRole('button', { name: 'Shop directory…' }).click();
      const directory = page.getByRole('dialog', { name: 'Shop directory' });
      await beat(page, 1200);
      await directory.getByLabel('Shop pack or CSV to import').setInputFiles(shops);
      await beat(page, 2000);
      await type(directory.getByRole('textbox', { name: 'Your location' }), '40.015, -105.27');
      await directory.getByRole('button', { name: 'Set', exact: true }).click();
    },
    check: async ({ page, expect }) => {
      const directory = page.getByRole('dialog', { name: 'Shop directory' });
      await expect(directory.getByRole('list', { name: 'Shops' })).toContainText('Synthetic Print Bench');
      await beat(page, 3000);
      await directory.getByRole('button', { name: 'Close shop directory' }).click();
    },
  },
  S29: {
    actions: async ({ page }) => {
      await page.getByRole('button', { name: 'Close sourcing' }).click();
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
