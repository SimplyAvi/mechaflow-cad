/* Video 04 of the car-plant series, A wear warning and a jam behind the guard. With the simulated crew on, the operator
 * plays the shift and takes only the operator's own steps. A worn electrode cap reading at the respot line passes its
 * warning level and becomes a work order planned from that warning, read by the plant engineer, who sees readings the
 * operator does not. Then the bumper moulding cell jams, and the operator clears it through the guard: open, clear, close,
 * reset and restart, with the guard refusing to close or reset while someone is inside. The timeline ends it. */
import type { Locator, Page } from '@playwright/test';
import { sentence, type Actions } from '../film';
import {
  actAs, actingAs, alarms, answer, bring, cell, clock, crew, drawing, going, key, lane, level, nextStep, openCell, openPlant, ownSteps, panel,
  readings, runOn, say, section, station, status, timeline,
} from './car-plant';

const respot = 'Respot line';
const bumper = 'Bumper moulding cell';
const alarm = (page: Page, mark: string): Locator => alarms(page).getByRole('listitem').filter({ hasText: mark });
const wearChart = (page: Page): Locator =>
  cell(page, respot).getByRole('figure', { name: '16 spot welding robots: electrode cap face diameter this shift' });
const workOrder = (page: Page, id: string): Locator => panel(page).getByRole('listitem').filter({ hasText: new RegExp(`^${id} · `) });
/** A button on the open station's panel, by the start of its name: one of the guard's controls (Open the guard, Close the guard,
 * Reset the safety stop, Restart) or Clear the jam. */
const control = (page: Page, name: RegExp): Locator => panel(page).getByRole('button', { name });
/** The run button by its whole label, for a press the words name. The label gains "new" while any step already waits, so a
 * pattern that takes either label would let the words name the wrong one. */
const run = (page: Page, name: 'Run until something needs you' | 'Run until something new needs you'): Locator =>
  nextStep(page).getByRole('button', { name, exact: true });
/** A refusal shows in the next step beside its reason, where the acting person looks for what to do. */
const refused = (page: Page, reason: string): Locator => nextStep(page).getByText(`Not done: ${reason}`);

export const carPlantWearJam: Actions = {
  'car-wear-crew-on': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openPlant(context);
      await crew(page, 'on').hover();
      await say(page, 1);
      await actingAs(page).hover();
      await run(page, 'Run until something needs you').hover();
      await say(page, 2);
      await run(page, 'Run until something needs you').click();
      await bring(page, station(page, 'Framing station'));
      await say(page, 3);
      await nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Framing station' }).click();
      await nextStep(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(crew(page, 'on')).toHaveAttribute('aria-pressed', 'true');
      await expect(actingAs(page).locator('option:checked')).toHaveText('Luis Romero, operator');
      await expect(clock(page)).toHaveText('06:12');
      await expect(going(page)).toContainText('Framing station is stopped by a fault: clamp cylinder failure.');
      await expect(alarm(page, 'A-0001 · 06:12')).toContainText('Framing station stopped: Framing gate, clamp cylinder failure.');
      await expect(status(page, 'Luis Romero acknowledged A-0001')).toBeVisible();
      await expect(nextStep(page)).toContainText('Nothing needs you now. The crew takes every step that is not yours.');
    },
  },

  'car-wear-warning': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await run(page, 'Run until something needs you').click();
      await clock(page).hover();
      await say(page, 1);
      await going(page).hover();
      await say(page, 2);
      await bring(page, station(page, respot));
      await say(page, 3);
      await bring(page, alarm(page, 'A-0002 · 07:05'));
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('07:05');
      await expect(going(page)).toContainText('The plant is running: 68 cars made, 65 planned by now.');
      await expect(station(page, respot)).toHaveAccessibleName(/^Respot line: running a routine, alarm priority 4, low/);
      await expect(alarm(page, 'A-0002 · 07:05')).toContainText(
        'Maintenance due soon: 16 spot welding robots, electrode cap face diameter 7.44 mm (warning at 7.4, limit 8).',
      );
    },
  },

  'car-wear-readings': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await openCell(page, respot);
      await bring(page, readings(page, respot));
      await expect(readings(page, respot)).toContainText('Readings are shown only to a maintenance technician, shift supervisor or plant engineer.');
      await expect(wearChart(page)).toHaveCount(0);
      await actAs(page, 'Ken Ito, plant engineer');
      await say(page, 1);
      await bring(page, readings(page, respot).getByRole('listitem'));
      await say(page, 2);
      await bring(page, wearChart(page));
      await say(page, 3);
      await bring(page, answer(page, respot, 'If nobody acts'));
    },
    check: async ({ page, expect }) => {
      await expect(level(page, respot)).toHaveAttribute('aria-current', 'page');
      const reading = readings(page, respot).getByRole('listitem');
      await expect(reading).toContainText('7.44 mm · Past its warning level');
      await expect(reading).toContainText('Normal band 6 to 7.4 · warning 7.4 · limit 8 mm');
      await expect(wearChart(page)).toContainText('dashed amber the warning level, red the limit');
      await expect(wearChart(page)).toContainText('One reading a cycle at Respot line.');
      await expect(wearChart(page).getByRole('img')).toHaveAccessibleName(/; first past its warning level of 7\.4 at 07:05; limit 8 mm\.$/);
      await expect(answer(page, respot, 'If nobody acts')).toHaveText(
        'It makes some bad parts already, weak spot weld, and more the nearer it gets to its limit of 8 mm, about 4 h 18 min of running away.',
      );
    },
  },

  'car-wear-order': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await answer(page, respot, 'Response').hover();
      await say(page, 1);
      await page.getByRole('tab', { name: 'Work orders' }).click();
      await workOrder(page, 'WO-0002').hover();
      await expect(workOrder(page, 'WO-0002')).toContainText('WO-0002 · Planned from a warning · Respot line');
      await say(page, 2);
      await workOrder(page, 'WO-0002').getByText('Asked for before a failure; waiting for a technician to be sent.').hover();
      await say(page, 3);
      // Station goes back on before the switch: a person keeps the tab they had only when the next person has it too, and
      // the operator, who is next, has no Work orders tab.
      await page.getByRole('tab', { name: 'Station' }).click();
      await actAs(page, 'Luis Romero, operator');
      await bring(page, ownSteps(page, respot));
      await say(page, 4);
      await ownSteps(page, respot).click();
      await answer(page, respot, 'Alarm').hover();
    },
    check: async ({ page, expect }) => {
      await expect(answer(page, respot, 'Response')).toContainText('Plan "Change the electrode caps on every gun" soon');
      await expect(status(page, 'Luis Romero acknowledged A-0002')).toBeVisible();
      await expect(answer(page, respot, 'Alarm')).toContainText('Acknowledged by Luis Romero.');
    },
  },

  'car-jam-stop': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await run(page, 'Run until something needs you').click();
      await level(page, 'Plant').click();
      await clock(page).hover();
      await say(page, 1);
      await bring(page, station(page, bumper));
      await say(page, 2);
      await bring(page, alarm(page, 'A-0003 · 07:52'));
      await say(page, 3);
      await alarm(page, 'A-0003 · 07:52').getByText(/^Unacknowledged\. Response: /).hover();
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('07:52');
      await expect(going(page)).toContainText('Bumper moulding cell is stopped by a fault: fascia dropped.');
      await expect(station(page, bumper)).toHaveAccessibleName(/^Bumper moulding cell: stopped by a fault, alarm priority 3, medium/);
      await expect(alarm(page, 'A-0003 · 07:52')).toContainText('Bumper moulding cell stopped: 2 take-out robots, fascia dropped.');
      await expect(alarm(page, 'A-0003 · 07:52')).toContainText('Response: An operator opens the guard, clears it, closes the guard, resets and restarts.');
    },
  },

  'car-jam-guard': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, bumper);
      await say(page, 1);
      await key(page, bumper).nth(1).hover();
      await say(page, 2);
      await bring(page, section(page, 'Safety cell'));
      await say(page, 3);
      await bring(page, control(page, /^Open the guard/));
      await control(page, /^Open the guard/).click();
      await drawing(page, bumper).hover();
    },
    check: async ({ page, expect }) => {
      await expect(key(page, bumper).nth(1)).toHaveText(/^B2 take-out robots around the line · Failed: fascia dropped/);
      await expect(drawing(page, bumper)).toContainText('Fence');
      await expect(drawing(page, bumper)).toContainText('Light curtain');
      await expect(section(page, 'Safety cell')).toContainText('Opening a guard is stop category 1: the robots brake to a stop, then power is cut.');
      await expect(status(page, 'Luis Romero opened the guard at Bumper moulding cell; its machines stopped.')).toBeVisible();
      await expect(going(page)).toContainText('Bumper moulding cell is in a safety stop: fascia dropped.');
      await expect(drawing(page, bumper)).toContainText('Door, interlocked: open');
      await expect(drawing(page, bumper)).toContainText('Safety stop latched until reset');
    },
  },

  'car-jam-clear': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, control(page, /^Clear the jam/));
      await control(page, /^Clear the jam/).click();
      await going(page).hover();
      await say(page, 1);
      await bring(page, control(page, /^Close the guard/));
      await control(page, /^Close the guard/).click();
      await refused(page, 'Someone is still clearing the jam inside.').hover();
      await say(page, 2);
      await bring(page, control(page, /^Reset the safety stop/));
      await control(page, /^Reset the safety stop/).click();
      await refused(page, 'Close the guard first: a reset with the guard open would not hold.').hover();
      await say(page, 3);
      await drawing(page, bumper).hover();
    },
    check: async ({ page, expect }) => {
      await expect(going(page)).toContainText('Bumper moulding cell is in repair: fascia dropped.');
      await expect(going(page)).toContainText('Luis Romero is clearing it behind the open guard.');
      await expect(refused(page, 'Close the guard first: a reset with the guard open would not hold.')).toBeVisible();
      await expect(drawing(page, bumper)).toContainText('Door, interlocked: open');
    },
  },

  'car-jam-restart': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await run(page, 'Run until something new needs you').click();
      await expect(going(page)).toContainText('Press line A is stopped by a fault: double blank or misfeed.');
      await going(page).hover();
      await say(page, 1);
      await runOn(page).click();
      await clock(page).hover();
      await say(page, 2);
      await bring(page, control(page, /^Close the guard/));
      await control(page, /^Close the guard/).click();
      await bring(page, control(page, /^Reset the safety stop/));
      await control(page, /^Reset the safety stop/).click();
      await status(page, 'it waits for a restart and does not start by itself').hover();
      await say(page, 3);
      await bring(page, control(page, /^Restart/));
      await control(page, /^Restart/).click();
      await drawing(page, bumper).hover();
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('07:55');
      await expect(status(page, 'Luis Romero restarted Bumper moulding cell.')).toBeVisible();
      await expect(drawing(page, bumper)).toContainText('Door, interlocked: closed');
      await expect(going(page)).not.toContainText('Bumper moulding cell');
    },
  },

  'car-jam-timeline': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await level(page, 'Plant').click();
      await bring(page, timeline(page));
      await say(page, 1);
      await lane(page, 'Body shop').getByRole('button', { name: /^Framing station stopped by a fault/ }).hover();
      await say(page, 2);
      await lane(page, 'Body shop').getByRole('button', { name: /^Respot line stopped for planned maintenance/ }).hover();
      await say(page, 3);
      await lane(page, 'Module shop').getByRole('button', { name: /^Bumper moulding cell/ }).hover();
      await sentence(page, 4, 1.6);
      await lane(page, 'Press shop').getByRole('button', { name: /^Press line A/ }).hover();
      await say(page, 4);
      await lane(page, 'Body shop').getByRole('button', { name: /^Respot line stopped for planned maintenance/ }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(lane(page, 'Body shop').getByRole('button', { name: /^Framing station/ })).toHaveAccessibleName(
        'Framing station stopped by a fault, then locked out, in repair and waiting for restart approval, 06:12 to 06:48, 37 min',
      );
      await expect(lane(page, 'Body shop').getByRole('button', { name: /^Respot line/ })).toHaveAccessibleName(
        'Respot line stopped for planned maintenance, then locked out, in repair and waiting for restart approval, 07:10 to 07:27, 17 min',
      );
      await expect(lane(page, 'Module shop').getByRole('button', { name: /^Bumper moulding cell/ })).toHaveAccessibleName(
        'Bumper moulding cell stopped by a fault, then in a safety stop and in repair, 07:52 to 07:55, 3 min',
      );
      await expect(lane(page, 'Press shop').getByRole('button', { name: /^Press line A/ })).toHaveAccessibleName(/^Press line A stopped by a fault, 07:52 to now/);
      await expect(nextStep(page).getByRole('button', { name: 'Open the guard at Press line A' })).toBeVisible();
    },
  },
};
