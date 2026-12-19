/* Episode 3, Wire: the arm's electronics are put in the design, mounted, wired through the arm, and judged. */
import { expect, type Locator, type Page } from '@playwright/test';
import { assemblySummary, component, documentCommand, extrudeBlock, featureTree, nodePanel, openExactValues, ribbonTab, saveDocumentNamed, showTab, treeNode, viewCommand } from '../journeys/shared';
import { assembly } from './design';
import { rest, said, scrollAlong, type, type Actions } from './film';
import { armPlanSize } from './plan';
import { chooseStandardPart, flatView, joinedBy, putDown } from './prove';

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

/** Puts away the card that a design node leaves over the view when the design is opened again. */
export const clearNode = async (page: Page): Promise<void> => {
  const clear = nodePanel(page).getByRole('button', { name: 'Clear selection' });
  if (await clear.isVisible()) await clear.click();
};

/** The card of the cable run between two parts, in the Wiring panel's list of runs. */
const runCard = (page: Page, runs: Locator, from: string, to: string): Locator =>
  runs.locator('li.run').filter({ has: page.locator('.run-title', { hasText: new RegExp(`${from} \u00b7[\\s\\S]*${to} \u00b7`) }) }).first();

/** Opens the Checks panel on the Analyze tab, unless it is open already. */
const openChecks = async (page: Page): Promise<void> => {
  await ribbonTab(page, 'Analyze');
  if (!await page.getByRole('region', { name: 'Checks', exact: true }).isVisible()) await page.getByRole('button', { name: /^Checks/ }).click();
};

/** The row of the Checks panel with this heading. */
const checkRow = (page: Page, title: RegExp): Locator =>
  page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });

/** The arm's electronics as the plan lists them: the node, the word a person would type to find the part, the library part that fills it,
 * where it is first set down on the floor beside the arm, and where it is dragged to on the plate, in millimetres from the plate's middle. */
const electronics: { node: string; search: string; option: RegExp; down: [number, number]; at: [number, number] }[] = [
  { node: 'Power supply', search: 'power supply', option: /LRS-150-24/, down: [520, -150], at: [-48, -20] },
  { node: 'Controller', search: 'controller', option: /Arduino Uno/, down: [660, -150], at: [75, -40] },
  { node: 'Yaw motor driver', search: 'driver', option: /A4988/, down: [740, -150], at: [60, 20] },
  { node: 'Elbow motor driver', search: 'driver', option: /DRV8825/, down: [800, -150], at: [85, 20] },
  { node: 'Servo converter', search: 'converter', option: /D36V50F6/, down: [860, -150], at: [110, 20] },
  { node: 'Motor power relay', search: 'relay', option: /G2R-1-E/, down: [520, -250], at: [-70, 55] },
  { node: 'Motor rail fuse', search: 'fuse', option: /ATC-10/, down: [600, -250], at: [-30, 55] },
  { node: 'Yaw end stop', search: 'limit switch', option: /SS-5GL-F/, down: [680, -250], at: [10, 55] },
  { node: 'Elbow end stop', search: 'limit switch', option: /SS-5GL-F/, down: [760, -250], at: [40, 55] },
  { node: 'Emergency stop', search: 'emergency stop', option: /PBS113/, down: [860, -250], at: [110, 55] },
];

/** Chooses the library part for a node and waits until the node says it is placed. */
const choosePart = async (page: Page, { node, search, option, down }: typeof electronics[number]): Promise<void> => {
  await chooseStandardPart(page, node, search, option);
  await page.getByRole('complementary', { name: 'Standard parts' }).getByRole('button', { name: 'Use this part' }).click();
  // Set out on the floor beside the arm, clear of each other, until each is dragged onto the plate.
  await putDown(page, ...down);
  await expect(await treeNode(page, node)).toContainText('Placed');
};

export const wire: Actions = {
  W1: {
    actions: async ({ page }) => {
      await showTab(page, 'Plan');
      const plan = page.getByRole('tabpanel', { name: 'Plan' });
      await (await treeNode(page, 'Electrical')).scrollIntoViewIfNeeded();
      await said(page, 0.15);
      await scrollAlong(page, plan, 0.15, 0.9);
    },
    check: async ({ page, expect }) => {
      // A part to buy says Standard and, once it is placed, Placed; a part to make says neither until it is modeled and placed.
      for (const { node } of electronics) {
        await expect(await treeNode(page, node)).toContainText('Standard');
        await expect(await treeNode(page, node)).not.toContainText('Placed');
      }
      for (const node of ['Electronics plate', 'Cable harness']) await expect(await treeNode(page, node)).not.toContainText(/Standard|Placed/);
    },
  },
  W2: {
    actions: async (context) => {
      const { page, expect } = context;
      await (await treeNode(page, 'Electronics plate')).click();
      await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
      await page.getByRole('region', { name: 'Active document' }).getByText('Isolated part').waitFor();
      const material = page.getByRole('combobox', { name: 'Material' });
      await material.selectOption({ label: 'Generic PETG printed polymer' });
      await expect(material.locator('option:checked')).toHaveText('Generic PETG printed polymer');
      await said(page, 0.2);
      await extrudeBlock(context, [260, 150, 6]);
      await expect(await featureTree(page)).toContainText('6 mm');
      await said(page, 0.45);
      for (const [made, [x, y]] of [[10, 10], [250, 10], [10, 140], [250, 140]].entries()) {
        await documentCommand(page, 'Hole').click();
        await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
        await openExactValues(page);
        await page.getByRole('textbox', { name: /Center X/ }).fill(String(x));
        await page.getByRole('textbox', { name: /Center Y/ }).fill(String(y));
        await page.getByRole('textbox', { name: /Diameter/ }).fill('3.4');
        await page.getByRole('button', { name: 'Create hole' }).click();
        await expect(await featureTree(page)).toContainText(`Hole ${made + 1}`);
      }
      await expect((await featureTree(page)).getByText('\u2300 3.4 mm')).toHaveCount(4);
      await saveDocumentNamed(context, 'Electronics plate');
      await rest(page);
      await said(page, 0.8);
      await page.getByRole('button', { name: 'Back to design', exact: true }).click();
      await nodePanel(page).getByRole('button', { name: 'Place in assembly' }).click();
      await putDown(page, 700);
    },
    check: async ({ page, expect }) => {
      await expect(await component(page, 'Electronics plate')).toBeVisible();
      // 260 by 150 by 6 mm less four 3.4 mm holes, to the four figures the working gives.
      const volume = Number((260 * 150 * 6 - 4 * Math.PI * 1.7 ** 2 * 6).toPrecision(4));
      await (await treeNode(page, 'Electronics plate')).press('Enter');
      await expect(nodePanel(page).getByRole('group', { name: 'Weight of Electronics plate' })).toContainText(`Volume of the modeled solid: ${volume} mm\u00b3.`);
    },
  },
  W3: {
    actions: async ({ page }) => {
      await said(page, 0.12);
      for (const part of electronics) {
        await choosePart(page, part);
      }
    },
    check: async ({ page, expect }) => {
      for (const { node } of electronics) await expect(await treeNode(page, node)).toContainText('Placed');
      // The fuse and the stop have no weight in the library: each says it is not counted yet, not guessed.
      for (const node of ['Motor rail fuse', 'Emergency stop']) {
        await (await treeNode(page, node)).press('Enter');
        const weight = nodePanel(page).getByRole('group', { name: `Weight of ${node}` });
        await expect(weight).toContainText('Not counted yet');
        await expect(weight).toContainText('so the assembly leaves it out.');
      }
    },
  },
  W4: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Assembly');
      await said(page, 0.1);
      // Seen from above, each part is dragged onto the plate where it is to sit, while the plate is still clear of the arm.
      const top = await flatView(page, 'Top', ['Base plate', 'Electronics plate']);
      const [plateX, plateY] = await top.center('Electronics plate');
      for (const { node, at: [x, y] } of electronics) {
        await top.put(node, plateX + x, plateY + y);
        await joinedBy(page, `${node} rests on Electronics plate`, 'Fixed');
      }
      // Then the loaded plate is dragged against the base plate, on the side the arm does not sweep, and held there.
      await top.put('Electronics plate', -130, 40);
      await joinedBy(page, 'Electronics plate rests on Base plate', 'Fixed');
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
      await (await assemblySummary(page)).getByRole('checkbox', { name: 'Show motion labels' }).uncheck();
      await viewCommand(page, 'Fit').click();
      await said(page, 0.7);
      // Screws go through the plate's four holes, and are proposed for review, not added.
      await expect(page.getByText('Building the solid…')).toBeHidden();
      const queue = page.getByRole('complementary', { name: 'Proposals' });
      await documentCommand(page, 'Add fasteners').click();
      await queue.getByRole('article', { name: /^4 × M3 × \d+ screws with washers$/ }).getByRole('button', { name: 'Accept' }).click();
      await queue.getByRole('article', { name: /^4 × M3 nuts$/ }).getByRole('button', { name: 'Accept' }).click();
    },
    check: async ({ page, expect }) => {
      const properties = await assemblySummary(page);
      // Fastened parts add no freedom: still the shoulder, the elbow and the pinion. The plate and the nine parts with a published weight are counted.
      await expect(properties).toContainText(/Degrees of freedom\s*3/);
      await expect(properties).toContainText(`Counts 20 of ${armPlanSize()} planned parts.`);
      await expect(properties).toContainText('No published mass: Motor rail fuse, Emergency stop.');
      await expect(await featureTree(page)).toContainText('socket head cap screw');
    },
  },
  W5: {
    actions: async ({ page }) => {
      const panel = await openWiring(page);
      const section = panel.getByRole('region', { name: /The arm.s wiring/ });
      await section.scrollIntoViewIfNeeded();
      await said(page, 0.35);
      await section.getByRole('button', { name: 'Wire the arm' }).click();
      await expect(section.getByRole('button', { name: 'The arm is wired' })).toBeDisabled();
    },
    check: async ({ page, expect }) => {
      const section = wiringPanel(page).getByRole('region', { name: /The arm.s wiring/ });
      await expect(section).toContainText('67 pins wired · 17 left alone · 0 open');
      await expect(section).not.toContainText('Not placed yet');
      await expect(section.getByText('Review the 26 wires')).toBeVisible();
      await expect(section.getByRole('status')).toHaveText('Every pin that matters is connected or marked unused.');
    },
  },
  W5b: {
    actions: async ({ page }) => {
      const section = wiringPanel(page).getByRole('region', { name: /The arm.s wiring/ });
      await section.getByText(/^Review the \d+ wires$/).click();
      const wires = section.getByRole('table', { name: 'Wires the arm calls for' });
      await wires.scrollIntoViewIfNeeded();
      await expect(wires).toContainText('18 AWG, 6.5 A per wire. Rated output current, from the library');
      await expect(wires).toContainText('20 AWG, 2.5 A per wire. Stall current at 6 V, from the library');
      await expect(wires).toContainText('20 AWG, 2 A per wire. Rated current per phase, from the library');
      await expect(wires).toContainText('24 AWG, 50 mA per wire. Assumed');
      await said(page, 0.2);
      await scrollAlong(page, wires, 0.2, 0.62);
      await section.getByText(/^Review the \d+ wires$/).click();
      await section.getByText(/pins? left alone on purpose$/).click();
      await section.getByRole('list', { name: 'Unused pins' }).scrollIntoViewIfNeeded();
      await said(page, 0.7);
    },
    check: async ({ page, expect }) => {
      const section = wiringPanel(page).getByRole('region', { name: /The arm.s wiring/ });
      const unused = section.getByRole('list', { name: 'Unused pins' });
      await expect(unused).toContainText('Mains side: the wall cord and its inlet are not part of this harness.');
      await expect(unused).toContainText('The board is powered over its USB cable, which is not part of this harness.');
    },
  },
  W6: {
    actions: async ({ page }) => {
      const panel = await openWiring(page);
      const runs = panel.getByRole('list', { name: 'Cable runs' });
      await runs.scrollIntoViewIfNeeded();
      await said(page, 0.08);
      await panel.getByRole('button', { name: 'Check against the parts' }).click();
      await page.waitForTimeout(2500);
      const trunk = runCard(page, runs, 'Motor rail fuse', 'Motor power relay');
      await trunk.scrollIntoViewIfNeeded();
      await said(page, 0.22);
      const servo = runCard(page, runs, 'Servo converter', 'Gripper actuator');
      await servo.scrollIntoViewIfNeeded();
      await said(page, 0.4);
      await servo.getByRole('button', { name: /^Show me: .*goes through Upper arm link/ }).first().click();
      await expect(viewportOf(page)).toHaveAttribute('data-fit-marks', /^[1-9]/);
      await said(page, 0.6);
      // A hole is offered where a cable crosses a wall square on, and only then.
      const openings = panel.getByRole('region', { name: 'Openings for cables' });
      await openings.scrollIntoViewIfNeeded();
      await openings.getByRole('combobox').selectOption({ label: 'Upper arm link' });
      await expect(openings).toContainText('Upper arm link pinned.');
      await said(page, 0.72);
    },
    check: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      const runs = panel.getByRole('list', { name: 'Cable runs' });
      await expect(runCard(page, runs, 'Motor rail fuse', 'Motor power relay'))
        .toContainText('The 1.82 mm cable runs through 6 mm of Electronics plate in at its top face and out at its bottom face. Electronics plate has no opening there.');
      await expect(runCard(page, runs, 'Servo converter', 'Gripper actuator'))
        .toContainText('The 2.92 mm cable runs through 110 mm of Upper arm link. Upper arm link has no opening there.');
      const openings = panel.getByRole('region', { name: 'Openings for cables' });
      // Along the link nothing can be drilled; square through a wall, a hole is offered for review.
      await expect(openings).toContainText('The Servo converter to Gripper actuator cable goes through 110 mm of Upper arm link with no opening');
      await expect(openings).toContainText('The cable does not go in at a flat face of Upper arm link that a hole could start from. Move a waypoint so it goes in square to a flat face.');
      await expect(openings).toContainText('The Elbow motor driver to Elbow motor cable goes through 20 mm of Upper arm link with no opening');
      await expect(openings.getByRole('button', { name: 'Review a 4.1 mm hole' })).toBeVisible();
    },
  },
  W7: {
    actions: async ({ page }) => {
      // Back out from the close-up of the last step.
      await viewCommand(page, 'Fit').click();
      const panel = await openWiring(page);
      const trunk = runCard(page, panel.getByRole('list', { name: 'Cable runs' }), 'Motor rail fuse', 'Motor power relay');
      await trunk.scrollIntoViewIfNeeded();
      await said(page, 0.12);
      await trunk.locator('details.figure-working').first().locator('summary').click();
      await said(page, 0.4);
      // More current than the supply gives: the wire runs hotter than the plastic allows.
      const current = panel.getByRole('textbox', { name: /^Current of 24 V fused/ });
      await current.scrollIntoViewIfNeeded();
      await said(page, 0.55);
      await type(current, '10');
      await current.press('Enter');
      await trunk.scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      const trunk = runCard(page, panel.getByRole('list', { name: 'Cable runs' }), 'Motor rail fuse', 'Motor power relay');
      await expect(trunk).toContainText('24 V fused is estimated at 62.5 °C. Electronics plate is Generic PETG printed polymer, whose heat deflection temperature is 70 °C, and a wire is kept 10 °C under that: 60 °C.');
      await expect(trunk).toContainText('Give the cable an opening at least 2.2 mm across where it goes through Electronics plate (the cable is 1.82 mm), or a sleeve or grommet rated for at least 63 °C.');
      await expect(trunk).toContainText('The opening is an estimate: treat it as a minimum.');
      await said(page, 0.9);
      // Back to what the supply gives, and the first reading returns.
      const current = panel.getByRole('textbox', { name: /^Current of 24 V fused/ });
      await current.scrollIntoViewIfNeeded();
      await type(current, '6.5');
      await current.press('Enter');
      const heat = trunk.getByRole('status').filter({ hasText: /warmest wire/ });
      await expect(heat).toContainText('The warmest wire, 24 V fused, is estimated at 49.5 °C, 9.5 °C above 40 °C air. It goes through Generic PETG printed polymer, and stays 10 °C under its heat limit.');
      await expect(heat).toContainText('An estimate, not a thermal simulation.');
      await trunk.scrollIntoViewIfNeeded();
    },
  },
  W8: {
    actions: async ({ page }) => {
      const panel = await openWiring(page);
      const rules = panel.getByRole('region', { name: /^Voltage and pin rules/ });
      await rules.scrollIntoViewIfNeeded();
      await expect(rules).toContainText('Not checked');
      await said(page, 0.14);
      await rules.getByRole('button', { name: 'Check the rules' }).click();
      await expect(rules.getByRole('button', { name: 'The rules are checked' })).toBeDisabled();
      await expect(rules).toContainText('Pass');
      await expect(rules).toContainText('10 pins on a rail are inside the range the part takes, every pin the 13 parts need are connected or left alone with a reason, and the parts that have a ground share one.');
      await said(page, 0.32);
      await rules.getByText('How it was worked out').click();
      await expect(rules).toContainText('It does not simulate voltage drop, ripple, load or the order of switching on.');
      await said(page, 0.42);
      await rules.getByText('How it was worked out').click();
      // The servo moved off its own 6 V net onto the 24 V the relay switches: the net changed, so the answer is out of date.
      await panel.getByRole('button', { name: 'Remove net Servo 6 V' }).click();
      await expect(rules).toContainText('Out of date');
      const connect = panel.getByRole('form', { name: 'Connect pins' });
      const pick = async (end: 'From' | 'To', part: RegExp): Promise<void> => {
        const select = connect.getByRole('combobox', { name: end });
        await select.selectOption(await select.locator('option').filter({ hasText: part }).first().getAttribute('value') ?? '');
      };
      await said(page, 0.55);
      await pick('From', /^Gripper actuator/);
      await pick('To', /^Motor power relay .*Contacts/);
      for (const pin of ['SIGNAL', 'GND']) await connect.getByRole('combobox', { name: `Pin for ${pin}` }).selectOption('');
      await connect.getByRole('combobox', { name: 'Pin for V+' }).selectOption('NO');
      await connect.getByRole('button', { name: /^Connect 1 pin$/ }).click();
      await rules.getByRole('button', { name: 'Check the rules again' }).click();
      await rules.getByRole('heading', { name: /^Voltage and pin rules/ }).scrollIntoViewIfNeeded();
      await said(page, 0.72);
    },
    check: async ({ page, expect }) => {
      const panel = wiringPanel(page);
      const rules = panel.getByRole('region', { name: /^Voltage and pin rules/ });
      await expect(rules).toContainText('Fail');
      const finding = rules.getByRole('list', { name: 'Voltage and pin findings' }).getByRole('listitem').first();
      await expect(finding).toContainText('Gripper actuator V+');
      await expect(finding).toContainText('\u201c24 V switched\u201d');
      await expect(finding).toContainText('it takes 4.8 V to 7.2 V (too high: over the published maximum)');
      await expect(finding).toContainText('a DC-DC converter between this net and the supply');
      await said(page, 0.88);
      // Undo takes back the check, the wire and the removed net: the arm is wired as it was and the check stands.
      for (let step = 0; step < 3; step += 1) await documentCommand(page, 'Undo').click();
      await expect(rules).toContainText('Pass');
      await expect(rules).toContainText('inside the range the part takes');
    },
  },
  W9: {
    actions: async ({ page }) => {
      await wiringPanel(page).getByRole('button', { name: 'Close wiring' }).click();
      await openChecks(page);
      const supply = checkRow(page, /^Power supply: 24 V power budget$/);
      await supply.scrollIntoViewIfNeeded();
      await said(page, 0.12);
      await supply.getByText('How it was worked out').click();
      await said(page, 0.4);
      const converter = checkRow(page, /^Servo converter: 6 V power budget$/);
      await converter.scrollIntoViewIfNeeded();
      await said(page, 0.58);
      const fuse = checkRow(page, /^Motor rail fuse: fuse against the wire it protects$/);
      await fuse.scrollIntoViewIfNeeded();
      await said(page, 0.7);
      await fuse.getByText('How it was worked out').click();
      await expect(fuse).toContainText('Allied Wire & Cable');
      // A thinner wire than the fuse protects fails the fuse, naming the wire and what to use.
      await said(page, 0.8);
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Wiring').click();
      await wiringPanel(page).getByRole('combobox', { name: 'Wire gauge of Stop to relay coil' }).selectOption('22');
      await wiringPanel(page).getByRole('button', { name: 'Close wiring' }).click();
      await openChecks(page);
      await expect(fuse).toContainText('Fail');
      await expect(fuse).toContainText('Stop to relay coil is 22 AWG, and the table allows it 9 A, while Motor rail fuse is rated 10 A');
      await expect(fuse).toContainText('Use a fuse rated at most 9 A, or a thicker wire (20 AWG or thicker for Stop to relay coil)');
      await fuse.scrollIntoViewIfNeeded();
      await said(page, 0.93);
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Wiring').click();
      await wiringPanel(page).getByRole('combobox', { name: 'Wire gauge of Stop to relay coil' }).selectOption('20');
      await wiringPanel(page).getByRole('button', { name: 'Close wiring' }).click();
      await openChecks(page);
    },
    check: async ({ page, expect }) => {
      const supply = checkRow(page, /^Power supply: 24 V power budget$/);
      await expect(supply).toContainText('Pass');
      await expect(supply).toContainText('2.94 A at worst, of 6.5 A rated, which keeps 55 % free (this check asks for 20 %)');
      await expect(supply.getByRole('table', { name: /^Figures: Power supply/ })).toContainText('adding the phase currents would count 4 A');
      await expect(supply).toContainText('It is an estimate, not a simulation');
      await expect(checkRow(page, /^Servo converter: 6 V power budget$/)).toContainText('2.5 A at worst, of 5.5 A rated, which keeps 55 % free');
      const fuse = checkRow(page, /^Motor rail fuse: fuse against the wire it protects$/);
      await expect(fuse).toContainText('Pass');
      await expect(fuse).toContainText('the thinnest wire behind it, Stop to relay coil at 20 AWG, may carry 13 A');
    },
  },
  W10: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Assembly');
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      if (!await parts.isVisible()) await documentCommand(page, 'Standard parts').click();
      await parts.getByRole('button', { name: 'Check', exact: true }).click();
      const list = parts.getByRole('list', { name: 'Standard parts in this assembly' });
      const timing = {
        'Yaw motor driver': [0.1, 0.32, /Shoulder motor is rated 2 A per phase and A4988 .* gives 1 A on the bare board: it needs cooling/],
        'Elbow motor driver': [0.45, 0.62, /is rated [\d.]+ A per phase and DRV8825 .* gives 1\.5 A on the bare board: it needs cooling\. With a heat sink or fan the maker gives up to 2\.2 A/],
      } as const;
      for (const [driver, [read, fix, bare]] of Object.entries(timing)) {
        await list.getByRole('button', { name: new RegExp(`^${driver}`) }).click();
        const section = parts.getByRole('region', { name: new RegExp(`^What cools ${driver.split(' ')[0]}`) });
        const result = section.getByRole('status', { name: /^Driver check for/ });
        await expect(result).toContainText('Fail');
        await expect(result).toContainText(bare);
        await said(page, read);
        // Saying what cools it re-checks the driver at once.
        const cooling = section.getByRole('combobox', { name: 'Cooling' });
        await cooling.focus();
        await said(page, fix);
        await cooling.selectOption('extra');
        await expect(result).toContainText('Pass');
        await expect(result).toContainText(/gives 24 V, inside its .* motor supply range/);
      }
    },
    check: async ({ page, expect }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      const list = parts.getByRole('list', { name: 'Standard parts in this assembly' });
      await list.getByRole('button', { name: /^Yaw motor driver/ }).click();
      await expect(parts.getByRole('status', { name: /^Driver check for/ })).toContainText('runs Shoulder motor at 2 A per phase');
      await expect(parts.getByRole('status', { name: /^Driver check for/ })).toContainText('with the cooling you stated');
      await list.getByRole('button', { name: /^Elbow motor driver/ }).click();
      await expect(parts.getByRole('status', { name: /^Driver check for/ })).toContainText('Pass');
      await said(page, 0.8);
      await parts.getByRole('button', { name: 'Close standard parts' }).click();
      // The Checks panel says the same, with the working and where each figure comes from.
      await openChecks(page);
      const row = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem')
        .filter({ has: page.getByRole('heading', { name: /motor current and supply voltage/ }) }).first();
      await row.scrollIntoViewIfNeeded();
      await expect(row).toContainText('Pass');
      await row.getByText('How it was worked out').click();
      await expect(row).toContainText('does not check that a heat sink or fan is big enough');
      await expect(row).toContainText('Source:');
      await expect(row).toContainText('not a thermal or electrical simulation');
    },
  },
  W11: {
    actions: async ({ page }) => {
      await openChecks(page);
      const row = checkRow(page, /^Stop in the motor power path \(advisory\)$/);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toContainText('Pass');
      await expect(row).toContainText('A stop is present: Emergency stop opens the motor power of Yaw motor driver, Elbow motor driver and Servo converter (it feeds Gripper actuator)');
      await expect(row).toContainText('Emergency stop is in series with the coil of Motor power relay, whose normally open contact is the motor supply.');
      await expect(row).toContainText('Pass - read first');
      await expect(row).toContainText('Releasing the stop can bring motor power back on its own: this check does not look for a reset, and the arm’s wiring plan has none (the standards ask that one is needed).');
      await expect(row).toContainText('It does not certify that the arm stops, or how quickly.');
      await said(page, 0.25);
      await row.getByText('How it was worked out').click();
      await expect(row).toContainText('ISO 13850');
      await expect(row).toContainText('IEC 60204-1');
      await expect(row).toContainText('named here and not reproduced');
      await said(page, 0.5);
      // Take the stop out, and the check says so, with what to add.
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Standard parts').click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await parts.getByRole('button', { name: 'Check', exact: true }).click();
      await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /^Emergency stop/ }).click();
      await parts.getByRole('button', { name: 'Remove from assembly' }).click();
      await parts.getByRole('button', { name: 'Close standard parts' }).click();
      await openChecks(page);
      await expect(row).toContainText('Fail');
      await expect(row).toContainText('No stop in the power path: Yaw motor driver, Elbow motor driver and Servo converter (it feeds Gripper actuator) can be fed from a power supply with nothing a stop would open.');
      await expect(row).toContainText('Add a latching emergency stop with a normally closed contact');
      await row.scrollIntoViewIfNeeded();
      await said(page, 0.8);
      await documentCommand(page, 'Undo').click();
    },
    check: async ({ page, expect }) => {
      const row = checkRow(page, /^Stop in the motor power path \(advisory\)$/);
      await expect(row).toContainText('A stop is present');
      // Nothing it says claims the arm is safe or certified, apart from the standards' own titles and the words that it does not certify.
      const text = (await row.innerText()).replaceAll('Safety of machinery', '').replaceAll('does not certify', '');
      expect(text).not.toMatch(/\bsafe|certif|complian|approved|guarantee/i);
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
