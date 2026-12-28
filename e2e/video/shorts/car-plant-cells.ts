/* Video 02 of the car-plant series, Each part and the robots that make it. It goes down from the floor map to a station's
 * cell, press line A first: the cell from above, the parts made there and where each is fitted, its machines by their real
 * models and figures, how each fails and who puts it right, and its guard. Then the framing station, the paint booth, the
 * engine line, the glazing cell, wheel fitting and final inspection, each read the same way, and back to the plant. */
import type { Locator, Page } from '@playwright/test';
import { beat, said, sentence, type Actions } from '../film';
import { bring, cell, fact, level, levels, machine, openCell, openPlant, parts, pick, say, section } from './car-plant';

const drawing = (page: Page, name: string): Locator => cell(page, name).getByRole('figure', { name: `${name} from above` });
/** The key under a cell's drawing: one row for each group of robots or machines, by its letter. */
const key = (page: Page, name: string): Locator => drawing(page, name).locator('.plant-cell-key li');
const failures = (page: Page, name: string): Locator => machine(page, name).locator('details', { has: page.locator('summary', { hasText: /^How it fails and how it is put right/ }) });
const open = async (details: Locator): Promise<void> => {
  if (await details.getAttribute('open') === null) await details.locator('summary').click();
};
const heading = (page: Page): Locator => section(page, 'Machines').getByRole('heading', { level: 4 });

export const carPlantCells: Actions = {
  'car-cells-levels': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openPlant(context);
      await say(page, 1);
      await pick(page, 'Press line A');
      await say(page, 2);
      await levels(page).hover();
      await say(page, 3);
      await level(page, 'Press line A').click();
    },
    check: async ({ page, expect }) => {
      await expect(levels(page).getByRole('button')).toHaveText(['1Plant', '2Press shop', '3Press line A']);
      await expect(level(page, 'Press line A')).toHaveAttribute('aria-current', 'page');
      await expect(drawing(page, 'Press line A').getByRole('img')).toHaveAccessibleName(/^Press line A from above\. A: Five-press servo tandem line, on the line/);
    },
  },

  'car-cells-press': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await drawing(page, 'Press line A').getByRole('img').hover();
      await say(page, 1);
      await key(page, 'Press line A').first().hover();
      await said(page, 0.42);
      await key(page, 'Press line A').nth(1).hover();
      await say(page, 2);
      await bring(page, parts(page, 'Made here'));
      await say(page, 3);
      await parts(page, 'Made here').getByRole('listitem').last().hover();
    },
    check: async ({ page, expect }) => {
      await expect(key(page, 'Press line A')).toHaveText([/^AFive-press servo tandem line on the line/, /^B6 crossbar transfer feeders around the line/]);
      await expect(parts(page, 'Made here').getByRole('listitem')).toHaveText([
        'Body side outer panel × 2: stamping; fitted at Body side cell', 'Roof panel: stamping; fitted at Framing station',
      ]);
    },
  },

  'car-cells-machines': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, machine(page, 'Five-press servo tandem line'));
      await say(page, 1);
      await machine(page, 'Five-press servo tandem line').getByText(/^Model: /).hover();
      await say(page, 2);
      await machine(page, 'Five-press servo tandem line').getByRole('term').filter({ hasText: /^Draw press$/ }).hover();
      await say(page, 3);
      await bring(page, machine(page, '6 crossbar transfer feeders'));
    },
    check: async ({ page, expect }) => {
      const press = machine(page, 'Five-press servo tandem line');
      await expect(press.getByText(/^Model: /)).toHaveText('Model: AIDA five-press servo tandem line, from AIDA servo tandem lines');
      await expect(press.getByRole('definition').first()).toHaveText('25,000 kN');
      await expect(press).toContainText('up to 20 strokes a minute');
      const feeders = machine(page, '6 crossbar transfer feeders');
      await expect(feeders.getByText(/^Model: /)).toHaveText('Model: Schuler Crossbar Feeder, from Schuler press line automation brochure');
      await expect(feeders).toContainText('up to 23 strokes a minute');
    },
  },

  'car-cells-fails': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      const press = failures(page, 'Five-press servo tandem line');
      await bring(page, press.locator('summary'));
      await open(press);
      await say(page, 1);
      await press.getByRole('listitem').filter({ hasText: /^Main drive bearing failure/ }).hover();
      await say(page, 3);
      const feeders = failures(page, '6 crossbar transfer feeders');
      await bring(page, feeders.locator('summary'));
      await open(feeders);
      await bring(page, feeders.getByRole('listitem').first());
    },
    check: async ({ page, expect }) => {
      await expect(failures(page, 'Five-press servo tandem line').getByRole('listitem').first()).toHaveText(
        /^Main drive bearing failure: Wears out: follows its main drive bearing vibration, which warns at [\d.]+ mm\/s\. It stops the station\. Put right by a maintenance technician in \d+ min, locked out/,
      );
      await expect(failures(page, '6 crossbar transfer feeders').getByRole('listitem')).toHaveText([/^Double blank or misfeed: .* Put right by an operator in 4 min: open the gate; take out the double blank/]);
    },
  },

  'car-cells-guard': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, section(page, 'Safety cell'));
      await say(page, 3);
      await drawing(page, 'Press line A').getByText('Fence', { exact: true }).hover();
      await said(page, 0.85);
      await drawing(page, 'Press line A').getByText(/^Door, interlocked: /).hover();
    },
    check: async ({ page, expect }) => {
      await expect(section(page, 'Safety cell')).toContainText('Fenced press line with interlocked gates; opening one cuts power to the presses and their transfer at once. Opening a guard is stop category 0');
      await expect(section(page, 'Safety cell')).toContainText('Guard closed');
      await expect(drawing(page, 'Press line A')).toContainText('Door, interlocked: closed');
      await expect(drawing(page, 'Press line A')).toContainText('Light curtain');
    },
  },

  'car-cells-framing': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, 'Framing station');
      await say(page, 1);
      await bring(page, machine(page, '8 spot welding robots'));
      await say(page, 2);
      await bring(page, machine(page, '8 spot welding robots').getByRole('term').filter({ hasText: /^Welds per body$/ }));
      await say(page, 3);
      await bring(page, parts(page, 'Fitted here'));
    },
    check: async ({ page, expect }) => {
      await expect(drawing(page, 'Framing station').getByRole('img')).toHaveAccessibleName(/^Framing station from above\. A: 8 spot welding robots, around the line, no fault\. B: Framing gate, on the line/);
      await expect(machine(page, '8 spot welding robots').getByText(/^Model: /)).toHaveText('Model: FANUC R-2000iC/210F, from FANUC R-2000iC/210F product page');
      await expect(machine(page, '8 spot welding robots')).toContainText('Welds per body300');
      await expect(machine(page, 'Framing gate').getByText(/^Model: /)).toHaveText('Model: Comau Open RoboGate, from Comau Open RoboGate');
      await expect(parts(page, 'Fitted here').getByRole('listitem').filter({ hasText: /^Roof panel/ })).toHaveText('Roof panel: spot welded');
    },
  },

  'car-cells-framing-guard': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, section(page, 'Safety cell'));
      await drawing(page, 'Framing station').getByText('Light curtain', { exact: true }).hover();
      await say(page, 1);
      await section(page, 'Safety cell').hover();
      await say(page, 3);
      await bring(page, section(page, 'Quality'));
    },
    check: async ({ page, expect }) => {
      await expect(section(page, 'Safety cell')).toContainText('Opening a guard is stop category 1: the robots brake to a stop, then power is cut.');
      await expect(section(page, 'Quality')).toContainText('About 0.8% come out with: body out of shape at a framing point.');
    },
  },

  'car-cells-paint': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, 'Paint booth');
      await say(page, 1);
      await bring(page, fact(page, 'Robots'));
      await say(page, 2);
      await bring(page, machine(page, '8 exterior painting robots'));
      await say(page, 3);
      await bring(page, machine(page, '4 interior painting robots'));
      await say(page, 4);
      await bring(page, section(page, 'Quality'));
    },
    check: async ({ page, expect }) => {
      await expect(fact(page, 'Robots')).toHaveText('12');
      await expect(key(page, 'Paint booth')).toHaveText([/^A8 exterior painting robots around the line/, /^B4 interior painting robots around the line/]);
      await expect(machine(page, '8 exterior painting robots').getByText(/^Model: /)).toHaveText(/^Model: ABB IRB 5500-22 FlexPainter, from /);
      await expect(machine(page, '8 exterior painting robots')).toContainText('Spray the outside of the body with high-speed rotary bells');
      await expect(machine(page, '4 interior painting robots').getByText(/^Model: /)).toHaveText(/^Model: Dürr EcoRP E043i, from /);
      await expect(machine(page, '4 interior painting robots')).toContainText('Paint inside the door openings, hood and tailgate');
      await expect(section(page, 'Quality')).toContainText('About 6% come out with: dirt or crater in the paint.');
    },
  },

  'car-cells-engine': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, 'Engine assembly line');
      await say(page, 1);
      await bring(page, machine(page, '12 assembly robots'));
      await say(page, 2);
      await bring(page, machine(page, '10 nutrunners'));
      await say(page, 3);
      // A list longer than six parts opens closed; a person opens it to read it.
      await bring(page, parts(page, 'Fitted here').locator('summary'));
      await open(parts(page, 'Fitted here'));
      await beat(page, 400);
      await parts(page, 'Fitted here').getByRole('listitem').first().hover();
    },
    check: async ({ page, expect }) => {
      await expect(fact(page, 'Robots')).toHaveText('12');
      await expect(heading(page)).toHaveText(['12 assembly robots', '10 nutrunners', '8 assemblers']);
      await expect(machine(page, '12 assembly robots')).toContainText('Lift the crankshaft, head and flywheel into place');
      await expect(machine(page, '12 assembly robots').getByText(/^Model: /)).toHaveText('Model: ABB IRB 6700-235/2.65, from ABB IRB 6700 data sheet');
      await expect(machine(page, '10 nutrunners').getByText(/^Model: /)).toHaveText(/^Model: Atlas Copco Tensor STB, from /);
      await expect(parts(page, 'Fitted here').locator('summary')).toHaveText('Fitted here (55)');
      await expect(parts(page, 'Fitted here').getByRole('listitem').first()).toHaveText('Cylinder block, open deck: bolted');
    },
  },

  'car-cells-glazing': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, 'Glazing cell');
      await say(page, 1);
      await key(page, 'Glazing cell').nth(1).hover();
      await say(page, 2);
      await key(page, 'Glazing cell').first().hover();
      await say(page, 3);
      await bring(page, parts(page, 'Fitted here'));
    },
    check: async ({ page, expect }) => {
      await expect(key(page, 'Glazing cell')).toHaveText([/^A2 glass setting robots around the line/, /^B2 adhesive robots around the line/]);
      await expect(machine(page, '2 adhesive robots')).toContainText('Run the urethane bead round each glass with a camera checking it unbroken.');
      await expect(parts(page, 'Fitted here').getByRole('listitem')).toHaveText(['Windshield: bonded, bought in', 'Tailgate window: bonded, bought in', 'Rear quarter window × 2: bonded, bought in']);
    },
  },

  'car-cells-wheels': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, 'Wheel fitting');
      await say(page, 1);
      await key(page, 'Wheel fitting').nth(1).hover();
      await say(page, 2);
      await bring(page, machine(page, '2 five-spindle nutrunner heads'));
    },
    check: async ({ page, expect }) => {
      await expect(heading(page)).toHaveText(['2 wheel robots', '2 five-spindle nutrunner heads']);
      await expect(machine(page, '2 wheel robots')).toContainText('Pick the wheel, find the hub\'s bolt holes by camera and fit it.');
      await expect(machine(page, '2 five-spindle nutrunner heads')).toContainText('record each joint against the car\'s number');
    },
  },

  'car-cells-people': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, 'Final inspection');
      await say(page, 1);
      await bring(page, section(page, 'Safety cell'));
      await say(page, 3);
      await bring(page, section(page, 'Quality'));
      await say(page, 4);
      await level(page, 'Plant').click();
    },
    check: async ({ page, expect }) => {
      await expect(section(page, 'Safety cell')).toContainText('People work beside the line; the cobots limit their force');
      await expect(section(page, 'Safety cell')).toContainText('Opening a guard is stop category 2: the robots brake to a stop and stay powered.');
      await expect(section(page, 'Quality')).toContainText('with inspectors under a light tunnel with the car\'s build record');
      await expect(level(page, 'Plant')).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('region', { name: 'Plant floor' })).toBeVisible();
    },
  },
};
