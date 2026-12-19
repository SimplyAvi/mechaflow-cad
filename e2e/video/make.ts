/* Episode 4, Make: justify it (references, decisions, analysis, Learning, the part's own page), the report, find who
 * makes it, and the car coda. The wiring that comes before is episode 3, Wire (wire.ts). */
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { StepContext } from '../gate/types';
import { assemblySummary, component, documentCommand, expectRecorded, requirementList, ribbonTab, saveDocumentNamed, stateSentence, viewCommand } from '../journeys/shared';
import { assembly, project } from './design';
import { beat, outputDirectory, rest, said, scrollThrough, type, type Actions } from './film';
import { clearNode } from './wire';

const shops = 'tests/fixtures/shops/synthetic-shops.json';
const hardware = 'tests/fixtures/shops/synthetic-hardware-store.json';
const electronicsShops = 'tests/fixtures/shops/synthetic-electronics-suppliers.json';
const rule = 'Prompt for an explicit safety factor target';

const download = async (page: Page, press: () => Promise<void>, name: string): Promise<string> => {
  const started = page.waitForEvent('download');
  await press();
  const file = await started;
  await file.saveAs(join(outputDirectory, 'exports', name));
  return file.suggestedFilename();
};

/** What the store lookup is answered with while filming: made-up stores, and nothing is asked of the real service. */
const nearbyAnswers: Record<string, unknown[]> = {
  '[shop=hardware]': [
    { osm_type: 'node', osm_id: 9100001, category: 'shop', type: 'hardware', lat: '40.0153', lon: '-105.2701', name: 'Stubbed Hardware Counter (test data)', address: { house_number: '1', road: 'Test Street', city: 'Testville' }, extratags: { phone: '+1 555 0177', opening_hours: 'Mo-Fr 08:00-17:00' } },
    { osm_type: 'way', osm_id: 9100002, category: 'shop', type: 'hardware', lat: '40.0600', lon: '-105.3000', name: 'Stubbed Far Hardware (test data)', address: { city: 'Testville' }, extratags: null },
  ],
  '[shop=doityourself]': [],
  '[shop=electronics]': [
    { osm_type: 'node', osm_id: 9100004, category: 'shop', type: 'electronics', lat: '40.0250', lon: '-105.2900', name: 'Stubbed Electronics Counter (test data)', address: { road: 'Test Street', city: 'Testville' }, extratags: { phone: '+1 555 0179' } },
  ],
  '[shop=trade]': [
    { osm_type: 'node', osm_id: 9100003, category: 'shop', type: 'trade', lat: '40.0200', lon: '-105.2800', name: 'Stubbed Bearing Supply (test data)', address: {}, extratags: { phone: '+1 555 0178', email: 'sales@stub.example.invalid' } },
  ],
};


/** Brings a shop pack into the open shop directory, replacing the shops it already holds when asked, and waits until it is in. */
const importPack = async (page: Page, expect: StepContext['expect'], file: string, from: RegExp): Promise<void> => {
  const directory = page.getByRole('dialog', { name: 'Shop directory' });
  await directory.getByLabel('Shop pack or CSV to import').setInputFiles(file);
  const replace = directory.getByRole('button', { name: 'Replace with the file’s' });
  const imported = directory.getByRole('status').filter({ hasText: from });
  await expect(replace.or(imported)).toBeVisible();
  if (await replace.isVisible()) await replace.click();
  await expect(imported).toBeVisible();
};

/** The Decisions panel of a component, opened if it is not already. */
const decisionsFor = async (page: Page, name: string): Promise<Locator> => {
  const panel = page.getByRole('region', { name: `Decisions for ${name}` });
  if (!await panel.isVisible()) await documentCommand(page, 'Decisions').click();
  await panel.waitFor();
  return panel;
};

export const make: Actions = {
  S25: {
    actions: async ({ page }) => {
      // The motion labels are put away so they do not crowd the picture.
      await (await assemblySummary(page)).getByRole('checkbox', { name: 'Show motion labels' }).uncheck();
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
      await viewCommand(page, 'References').click();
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
  S26e: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Assembly');
      await (await component(page, 'Gripper actuator')).click();
      await ribbonTab(page, 'Analyze');
      const panel = await decisionsFor(page, 'Gripper actuator');
      await said(page, 0.06);
      await panel.getByRole('button', { name: 'Record another choice' }).click();
      await type(panel.getByRole('textbox', { name: 'Question' }), 'Which servo opens and closes the jaws?');
      const names = panel.getByRole('textbox', { name: 'Option name' });
      await type(names.nth(0), 'SG92R micro servo');
      await type(names.nth(1), 'SG-5010 standard servo');
      await panel.getByRole('button', { name: 'Add an option' }).click();
      await type(names.nth(2), 'MG996R metal gear servo');
      await said(page, 0.2);
      await panel.getByRole('group', { name: 'MG996R metal gear servo' }).getByRole('radio', { name: 'Choose this' }).check();
      await type(panel.getByRole('textbox', { name: 'Why this choice' }), 'It is the one the grip check says holds the payload.');
      await type(panel.getByRole('textbox', { name: /^Why not SG92R/ }), 'Its torque is far short of the force each jaw needs.');
      await type(panel.getByRole('textbox', { name: /^Why not SG-5010/ }), 'The grip check names no servo but the MG996R.');
      await said(page, 0.38);
      const grip = panel.getByRole('checkbox', { name: /Gripper actuator: grip force against the payload/ });
      await grip.scrollIntoViewIfNeeded();
      await grip.check();
      await panel.getByRole('checkbox', { name: /Gripper actuator: jaw travel against the part width/ }).check();
      await panel.getByRole('checkbox', { name: /^Payload: 1 kg/ }).first().check();
      await said(page, 0.52);
      await panel.getByRole('button', { name: 'Record decision' }).click();
    },
    check: async ({ page, expect }) => {
      const records = page.getByRole('list', { name: 'Recorded decisions' });
      const servo = records.getByRole('listitem').filter({ hasText: 'Which servo opens and closes the jaws?' });
      await expect(servo).toContainText('Chose MG996R metal gear servo of 3');
      await expect(servo).toContainText('Backed by analysis');
      await expect(servo).toContainText('Approved for this use');
      await expect(servo).toContainText('Gripper actuator: grip force against the payload');
      await expect(servo).toContainText('Gripper actuator: jaw travel against the part width');
      await servo.scrollIntoViewIfNeeded();
      await said(page, 0.7);
      // The working behind the check says what the servo gives each jaw, and that it is an estimate.
      await servo.getByText('How it was worked out').first().click();
      await expect(servo).toContainText('Each jaw has to press with 18 N');
      await expect(servo).toContainText('20.2 N on each jaw: 12% to spare');
      await expect(servo).toContainText('a hand calculation');
      await said(page, 0.97);
    },
  },
  S26f: {
    actions: async ({ page, expect }) => {
      // The supply: the library holds one, so what it is weighed against is a supply it does not hold.
      await (await component(page, 'Power supply')).click();
      await ribbonTab(page, 'Analyze');
      const supply = await decisionsFor(page, 'Power supply');
      await supply.getByRole('button', { name: 'Record another choice' }).click();
      await type(supply.getByRole('textbox', { name: 'Question' }), 'Which supply feeds the motors?');
      const names = supply.getByRole('textbox', { name: 'Option name' });
      await type(names.nth(0), '24 V 6.5 A supply (Mean Well LRS-150-24)');
      await type(names.nth(1), 'A 12 V supply');
      await supply.getByRole('group', { name: '24 V 6.5 A supply (Mean Well LRS-150-24)' }).getByRole('radio', { name: 'Choose this' }).check();
      await type(supply.getByRole('textbox', { name: 'Why this choice' }), 'It feeds both drivers and the servo converter with room to spare.');
      await type(supply.getByRole('textbox', { name: /^Why not A 12 V supply/ }), 'The library holds none, and the drivers and motors are chosen for 24 V.');
      await said(page, 0.1);
      const budget = supply.getByRole('checkbox', { name: /^Power supply: 24 V power budget/ });
      await budget.scrollIntoViewIfNeeded();
      await budget.check();
      await supply.getByRole('checkbox', { name: /^Motor rail fuse: fuse against the wire it protects/ }).check();
      await said(page, 0.2);
      await supply.getByRole('button', { name: 'Record decision' }).click();
      const power = supply.getByRole('list', { name: 'Recorded decisions' }).getByRole('listitem').filter({ hasText: 'Which supply feeds the motors?' });
      await power.scrollIntoViewIfNeeded();
      // It reads backed by the figures the power budget gives, which is what the words say next.
      await expect(power).toContainText('Backed by analysis');
      await expect(power).toContainText('Motor rail fuse: fuse against the wire it protects');
      await expect(power).toContainText('2.94 A at worst, of 6.5 A rated, which keeps 55 % free');
      await said(page, 0.4);
      // The elbow's driver: the two in the library, one of which gives the motor a little more room.
      await (await component(page, 'Elbow motor driver')).click();
      await ribbonTab(page, 'Analyze');
      const driver = await decisionsFor(page, 'Elbow motor driver');
      await driver.getByRole('button', { name: 'Record another choice' }).click();
      await type(driver.getByRole('textbox', { name: 'Question' }), 'Which driver for the elbow motor?');
      const drivers = driver.getByRole('textbox', { name: 'Option name' });
      await type(drivers.nth(0), 'A4988 stepper driver');
      await type(drivers.nth(1), 'DRV8825 stepper driver');
      await driver.getByRole('group', { name: 'DRV8825 stepper driver' }).getByRole('radio', { name: 'Choose this' }).check();
      await type(driver.getByRole('textbox', { name: 'Why this choice' }), 'It gives the 2 A motor a little more room, with a heat sink fitted.');
      await type(driver.getByRole('textbox', { name: /^Why not A4988/ }), 'It gives 2 A with a heat sink, with nothing to spare.');
      await said(page, 0.55);
      const check = driver.getByRole('checkbox', { name: /^Elbow motor driver: motor current and supply voltage/ });
      await check.scrollIntoViewIfNeeded();
      await check.check();
      await said(page, 0.65);
      await driver.getByRole('button', { name: 'Record decision' }).click();
    },
    check: async ({ page, expect }) => {
      const drive = page.getByRole('list', { name: 'Recorded decisions' }).getByRole('listitem').filter({ hasText: 'Which driver for the elbow motor?' });
      await expect(drive).toContainText('Chose DRV8825 stepper driver of 2');
      await expect(drive).toContainText('Backed by analysis');
      await expect(drive).toContainText('Elbow motor driver: motor current and supply voltage');
      await expect(drive).toContainText('2 A per phase, under the 2.2 A it gives with the cooling you stated');
      await drive.scrollIntoViewIfNeeded();
      await said(page, 0.97);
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
      await said(page, 0.42);
      await page.getByRole('button', { name: 'Back to design', exact: true }).click();
      // A bought part has no document to open, so its page is read from the design beside the assembly.
      await ribbonTab(page, 'Assembly');
      await (await component(page, 'Gripper actuator')).click();
      await page.getByRole('region', { name: 'Selected solid' }).getByRole('button', { name: 'How the design uses this part' }).click();
      const servo = page.getByRole('region', { name: /^How the design uses MG996R metal gear servo/ });
      await servo.waitFor();
      await expect(servo).toContainText('Which servo opens and closes the jaws?');
      await expect(servo).toContainText('Backed by analysis');
      await expect(servo.getByRole('list', { name: /^Checks this part's decisions rest on/ })).toContainText('Gripper actuator: grip force against the payload');
      await expect(servo.getByRole('list', { name: /^Wires at this part/ })).toContainText('Servo lead');
      await servo.getByRole('list', { name: /^Wires at this part/ }).scrollIntoViewIfNeeded();
      await said(page, 0.78);
      await (await component(page, 'Elbow motor driver')).click();
      await page.getByRole('region', { name: 'Selected solid' }).getByRole('button', { name: 'How the design uses this part' }).click();
      const driver = page.getByRole('region', { name: /^How the design uses DRV8825/ });
      await driver.waitFor();
      await expect(driver).toContainText('Which driver for the elbow motor?');
      await expect(driver.getByRole('list', { name: /^Checks this part's decisions rest on/ })).toContainText('Elbow motor driver: motor current and supply voltage');
      await expect(driver.getByRole('list', { name: /^Wires at this part/ })).toContainText('Elbow motor driver');
      await driver.getByRole('list', { name: /^Wires at this part/ }).scrollIntoViewIfNeeded();
      await said(page, 0.97);
      await page.getByRole('button', { name: 'Close how the design uses this part' }).click();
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
  S27b: {
    actions: async ({ page, expect }) => {
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Standard parts').click();
      const library = page.getByRole('complementary', { name: 'Standard parts' });
      await library.getByRole('button', { name: 'Materials', exact: true }).click();
      const bill = library.getByRole('table', { name: /^Bill of materials of/ });
      await bill.waitFor();
      await said(page, 0.06);
      const wire = bill.getByRole('row').filter({ hasText: /\d+ AWG \w+ wire/ }).first();
      await wire.scrollIntoViewIfNeeded();
      await expect(wire).toContainText(/cut length/);
      await expect(wire).toContainText('Not priced');
      await expect(bill.getByRole('row').filter({ hasText: /, \d+ pins?/ }).first()).toContainText('Not priced');
      await expect(bill.getByRole('row').filter({ hasText: /A4988/ })).toContainText('$8.95');
      await said(page, 0.25);
      await library.getByRole('button', { name: 'Close standard parts' }).click();
      await ribbonTab(page, 'Analyze');
      await page.getByRole('button', { name: /^Checks/ }).click();
      const checks = page.getByRole('region', { name: 'Checks', exact: true });
      const row = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Parts at list prices against the budget' }) });
      const need = checks.getByRole('list', { name: 'Needs' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Budget', exact: true }) });
      // Stated in euros, set against prices in dollars: nothing is judged until a rate is entered, and the panel says it has none.
      await expect(row).toContainText('Not checked');
      await expect(row).toContainText('Nothing converts between them until you say what 1 EUR is in dollars');
      await expect(need).toContainText('Not checked');
      const form = checks.getByRole('form', { name: 'Budget rate' });
      await expect(form).toContainText('There is no built-in rate');
      await form.scrollIntoViewIfNeeded();
      await said(page, 0.48);
      await type(form.getByRole('textbox', { name: '1 EUR is how many US dollars' }), '1.10');
      await said(page, 0.62);
      await form.getByRole('button', { name: 'Set' }).click();
      await row.scrollIntoViewIfNeeded();
      await said(page, 0.74);
      await row.getByText('How it was worked out').click();
    },
    check: async ({ page, expect }) => {
      const checks = page.getByRole('region', { name: 'Checks', exact: true });
      const row = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Parts at list prices against the budget' }) });
      await expect(row).toContainText('Your rate: 1 EUR = 1.1 US dollars, so the budget of 300 EUR is $330.00');
      await expect(checks.getByRole('list', { name: 'Needs' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Budget', exact: true }) })).toContainText('Not checked');
      await expect(row).toContainText('Not checked');
      await expect(row).toContainText('Within budget so far: the priced standard parts come to $131.56 at list prices, under the budget of $330.00 (300 EUR)');
      await expect(row).toContainText(/planned standard parts? (is|are) not placed and priced/);
      await expect(row).toContainText('A total that leaves out parts says nothing yet about the whole design');
      await expect(row).toContainText('an estimate from list prices, not a quote');
      await said(page, 0.97);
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
      await importPack(page, expect, shops, /from synthetic-shops\.json/);
      await beat(page, 1500);
      await importPack(page, expect, hardware, /from synthetic-hardware-store\.json/);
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
  S28c: {
    actions: async ({ page, expect }) => {
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      await view.getByRole('button', { name: 'Shop directory…' }).click();
      const directory = page.getByRole('dialog', { name: 'Shop directory' });
      await beat(page, 1000);
      await importPack(page, expect, electronicsShops, /from synthetic-electronics-suppliers\.json/);
      await expect(directory.getByRole('list', { name: 'Shops' })).toContainText('Synthetic Board and Driver Supply');
      await said(page, 0.14);
      await directory.getByRole('button', { name: 'Close shop directory' }).click();
      const buy = view.getByRole('region', { name: 'Where to buy', exact: true });
      const group = (label: string) => buy.getByRole('article', { name: `Where to buy ${label}` });
      await group('controller boards').scrollIntoViewIfNeeded();
      await said(page, 0.3);
      await group('stepper drivers').scrollIntoViewIfNeeded();
      await said(page, 0.4);
      await group('power supplies').scrollIntoViewIfNeeded();
      await said(page, 0.5);
      await group('wire').scrollIntoViewIfNeeded();
      await said(page, 0.62);
      await group('connectors').scrollIntoViewIfNeeded();
      await said(page, 0.72);
      const ranked = view.getByRole('list', { name: /shops ranked/i });
      await ranked.getByRole('listitem').filter({ hasText: 'Synthetic Board and Driver Supply' }).scrollIntoViewIfNeeded();
      await said(page, 0.86);
      await view.getByRole('radio', { name: 'Electronics suppliers' }).check();
      await expect(ranked.getByRole('listitem')).toHaveCount(1);
    },
    check: async ({ page, expect }) => {
      const view = page.getByRole('region', { name: 'Sourcing', exact: true });
      const buy = view.getByRole('region', { name: 'Where to buy', exact: true });
      const group = (label: string) => buy.getByRole('article', { name: `Where to buy ${label}` });
      await expect(group('controller boards')).toContainText('May be sold at electronics suppliers.');
      await expect(group('stepper drivers')).toContainText('May be sold at electronics suppliers.');
      await expect(group('power supplies')).toContainText('May be sold at electronics suppliers and electrical suppliers.');
      const supply = group('power supplies').getByRole('list', { name: 'Nearest stores for power supplies' });
      await expect(supply.getByRole('listitem').first()).toContainText('Synthetic Board and Driver Supply (test data)');
      await expect(supply.getByRole('listitem').first()).toContainText('Electronics supplier');
      await expect(group('wire')).toContainText('May be sold at electronics suppliers, electrical suppliers and hardware stores.');
      await expect(group('wire').getByRole('list', { name: 'Wire to buy' }).getByRole('listitem').first()).toContainText(/\d+ AWG \w+ wire: /);
      await expect(group('wire')).toContainText(/cut length/);
      await expect(group('connectors').getByRole('list', { name: 'Connectors to buy' })).toContainText(/, \d+ pins?: \d+ pieces?/);
      await expect(buy).not.toContainText(/in stock\b(?! or)|available now/i);
      const electronics = view.getByRole('list', { name: /shops ranked/i }).getByRole('listitem');
      await expect(electronics).toContainText('Electronics supplier');
      await expect(electronics.getByRole('link', { name: 'Call +1 555 0103' })).toBeVisible();
      await expect(electronics.getByRole('link', { name: 'Email orders@boards.example.invalid' })).toBeVisible();
      await expect(electronics.getByText('yes, Weekdays 10 to 17')).toBeVisible();
      await expect(electronics).toContainText('Delivery');
      await expect(electronics).toContainText('Sold over the counter, not matched to your custom parts');
      await said(page, 0.97);
      await view.getByRole('radio', { name: 'All' }).check();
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
      const sends = panel.getByRole('group', { name: 'What is sent' });
      await sends.scrollIntoViewIfNeeded();
      // The kinds of store it asks for now include the electronics and electrical suppliers.
      await expect(sends).toContainText(/electronics suppliers/i);
      await expect(sends).toContainText('Your exact location');
      await said(page, 0.5);
      await toggle.click();
      await panel.getByRole('button', { name: 'Find nearby stores' }).click();
      await expect(panel.getByRole('status').filter({ hasText: 'Added 4 stores' })).toContainText('They are marked unverified');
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
      await panel.getByRole('button', { name: /Remove 4 unverified stores/ }).click();
      await panel.getByRole('button', { name: 'Remove 4 unverified stores' }).click();
      await expect(panel).toContainText('Removed 4 unverified stores.');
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
