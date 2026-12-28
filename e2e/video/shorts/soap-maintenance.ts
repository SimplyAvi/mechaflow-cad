/* Video 02 of the soap-plant series, When a machine needs maintenance. The shift runs from 06:00 until the filler feed
 * pump's bearing vibration passes its warning: the amber light, the guide, the alarm and its levels, the shelve form
 * and the acknowledgement as the operator; then the technician's readings, planned tasks, spare parts and the work order,
 * taken; and last a work order the operator calls from what she heard at the mixer. */
import { beat, cut, sentence, type, type Actions } from '../film';
import {
  FEED, INES, MARTA, MIXER, PUMP,
  actAs, alarm, alarms, bring, clock, going, machine, nextStep, openPlant, outcome, panel, point, runUntilNeeded, say, step, tab, take,
} from './soap-plant';

const ASK = `Acknowledge A-0001 at ${PUMP}`;
const CALL = 'Inés Duarte called maintenance to A-321 agitator at M-321 main mixer';

export const soapMaintenance: Actions = {
  'soap-wear': {
    actions: async (context) => {
      const { page, expect } = context;
      await cut(() => openPlant(context));
      await sentence(page, 0, 0);
      await clock(page).hover();
      await say(page, 1);
      await page.getByRole('combobox', { name: 'Acting as' }).hover();
      await say(page, 2);
      await runUntilNeeded(page);
      await expect(clock(page)).toHaveText('06:19');
      await say(page, 3);
      await clock(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText(INES);
      await expect(clock(page)).toHaveText('06:19');
      await expect(step(page, ASK)).toBeVisible();
    },
  },

  'soap-first-sign': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, machine(page, FEED), point);
      await say(page, 2);
      await going(page).getByText(/Asked for before a failure/).hover();
      await say(page, 3);
      await step(page, ASK).hover();
    },
    check: async ({ page, expect }) => {
      await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'amber');
      await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working, with a maintenance warning`);
      await expect(going(page)).toContainText(`${PUMP}: Asked for before a failure; waiting for a technician to be sent.`);
    },
  },

  'soap-alarm': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await alarms(page).getByRole('heading', { name: /^Alarms/ }).hover();
      await beat(page, 900);
      await alarm(page, 'A-0001').locator('.plant-priority').hover();
      await say(page, 1);
      await alarm(page, 'A-0001').getByText(/^Maintenance due soon/).hover();
      await say(page, 2);
      await alarm(page, 'A-0001').getByText(/Send a technician while it still runs/).hover();
    },
    check: async ({ page, expect }) => {
      await expect(alarm(page, 'A-0001').locator('.plant-priority')).toHaveText(/Low$/);
      await expect(alarm(page, 'A-0001')).toContainText('Maintenance due soon: P-361 filler feed pump, bearing housing vibration 4.54 mm/s RMS (warning at 4.5, limit 8.9).');
      await expect(alarm(page, 'A-0001')).toContainText('Unacknowledged. Response: Send a technician while it still runs: it stops at 8.9 mm/s RMS.');
    },
  },

  'soap-shelve': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await alarm(page, 'A-0001').getByRole('button', { name: 'Shelve' }).click();
      const form = alarms(page).getByRole('form', { name: 'Shelve A-0001' });
      await form.getByLabel('Reason').hover();
      await beat(page, 900);
      await form.getByLabel('Minutes, 120 at most').hover();
      await say(page, 1);
      await form.getByRole('button', { name: 'Shelve A-0001' }).hover();
      await say(page, 2);
      await form.getByRole('button', { name: 'Cancel' }).click();
      await expect(form).toHaveCount(0);
      await alarm(page, 'A-0001').getByRole('button', { name: 'Acknowledge' }).click();
      // Shelve moves into the place Acknowledge had, under the pointer, as if it had been pressed.
      await alarm(page, 'A-0001').getByText(/^Acknowledged by/).hover();
      await say(page, 3);
      await point(machine(page, FEED));
    },
    check: async ({ page, expect }) => {
      await expect(alarm(page, 'A-0001')).toContainText('Acknowledged by Inés Duarte at 06:19.');
      await expect(alarms(page).getByRole('list', { name: 'Shelved alarms' })).toHaveCount(0);
      await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'amber');
      await expect(step(page, ASK)).toHaveCount(0);
    },
  },

  'soap-readings': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await actAs(page, MARTA);
      await say(page, 1);
      await tab(page, 'Maintenance').click();
      await bring(page, panel(page).getByText(/readings are trended/));
      await say(page, 2);
      await panel(page).getByRole('button', { name: `P-361 filler feed pump, ${PUMP}` }).hover();
      await say(page, 3);
      const levels = panel(page).getByText(/^Warning 4\.5/);
      // Under the line's first word the pointer hides none of the levels the words read out.
      await levels.hover({ position: { x: 2, y: (await levels.boundingBox())!.height - 1 } });
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText(MARTA);
      await expect(panel(page)).toContainText('93 readings are trended. 1 is past a level.');
      const reading = panel(page).getByRole('listitem', { name: /^P-361 filler feed pump, Bearing housing vibration: past its warning level;/ });
      await expect(reading).toContainText('4.54 mm/s RMS');
      await expect(reading).toContainText('Warning 4.5 · Alarm 5.6 · Limit 8.9 mm/s RMS');
    },
  },

  'soap-planned': {
    actions: async ({ page }) => {
      const planned = panel(page).getByRole('region', { name: 'Planned maintenance' });
      const store = panel(page).getByRole('region', { name: 'Spare parts' });
      await sentence(page, 0, 0);
      // Scrolled to the label heads' row, near the table's end, so the tasks above it are in view while the words
      // describe them; scrolled to the heading, the table came into view only as the sentence ended.
      await bring(page, planned.getByRole('row').filter({ hasText: 'Calibrate the sensors' }), (row) => row.getByRole('cell').first().hover());
      await say(page, 1);
      await planned.getByRole('row').filter({ hasText: 'Calibrate the sensors' }).hover();
      await say(page, 2);
      await planned.getByText(/^Each task falls due/).hover();
      await say(page, 3);
      await bring(page, store.getByRole('row').filter({ hasText: 'Bearing and seal set' }));
    },
    check: async ({ page, expect }) => {
      const planned = panel(page).getByRole('region', { name: 'Planned maintenance' });
      await expect(planned.getByRole('row').filter({ hasText: 'Calibrate the sensors' })).toContainText('Front and back label heads');
      await expect(planned.getByRole('row').filter({ hasText: 'Calibrate the sensors' })).toContainText('99%');
      await expect(planned).toContainText('A due task raises a work order and an amber light, and no alarm.');
      await expect(panel(page).getByRole('region', { name: 'Spare parts' }).getByRole('row').filter({ hasText: 'Bearing and seal set' })).toHaveText(/^Bearing and seal set\s*2\s*1/);
    },
  },

  'soap-work-order': {
    actions: async ({ page, expect }) => {
      const order = panel(page).getByRole('listitem', { name: `WO-0001, ${PUMP}` });
      await sentence(page, 0, 0);
      await tab(page, 'Work orders').click();
      await bring(page, order.getByText(/Planned from a warning/));
      await say(page, 1);
      await order.getByText(/bearing and timing gear wear/).hover();
      await beat(page, 1200);
      await order.getByText(/^Spare part/).hover();
      await say(page, 2);
      await order.getByRole('list', { name: 'WO-0001 steps' }).hover();
      await say(page, 3);
      await take(page, `Take WO-0001 at ${PUMP} yourself`);
      await expect(outcome(page, `Marta Lindqvist took WO-0001 at ${PUMP}.`)).toBeVisible();
    },
    check: async ({ page, expect }) => {
      const order = panel(page).getByRole('listitem', { name: `WO-0001, ${PUMP}` });
      await expect(order).toContainText(`WO-0001 · Planned from a warning · ${PUMP}`);
      await expect(order).toContainText('P-361 filler feed pump: bearing and timing gear wear');
      await expect(order).toContainText('Spare part: bearing and seal set, 2 in the store.');
      await expect(order.getByRole('list', { name: 'WO-0001 steps' }).getByRole('listitem').first()).toHaveText('Reported');
      await expect(order.getByRole('list', { name: 'WO-0001 steps' }).getByRole('listitem').last()).toHaveText('Restart approved');
      await expect(outcome(page, `Marta Lindqvist took WO-0001 at ${PUMP}.`)).toBeVisible();
    },
  },

  'soap-called': {
    actions: async ({ page, expect }) => {
      const ask = panel(page).getByRole('region', { name: 'Ask for help' });
      await sentence(page, 0, 0);
      await bring(page, machine(page, MIXER), point);
      await say(page, 1);
      await actAs(page, INES);
      await machine(page, MIXER).click();
      await panel(page).getByRole('button', { name: 'Open M-321 main mixer', exact: true }).click();
      await bring(page, ask.getByRole('heading', { name: 'Ask for help' }));
      await say(page, 2);
      await ask.getByLabel('What looks wrong').selectOption({ label: 'A-321 agitator: agitator gearbox bearing and gear wear' });
      // The typing starts as soon as the pick is made, not with the sentence about the noise, and the note is short: on a
      // busy machine a longer one ran on into the next sentence, and the call came after the words had said it.
      await type(ask.getByLabel('What you saw'), 'A knocking noise');
      await say(page, 4);
      await ask.getByRole('button', { name: 'Call maintenance' }).click();
      await expect(outcome(page, CALL)).toBeVisible();
      await nextStep(page).getByRole('status').hover();
      await say(page, 5);
      await actAs(page, MARTA);
      await tab(page, 'Work orders').click();
      await say(page, 6);
      await bring(page, panel(page).getByText(/^WO-\d{4} · Called by Inés Duarte/));
      await say(page, 7);
      await panel(page).getByRole('listitem', { name: /^WO-\d{4}, M-321 main mixer$/ }).getByText(/A-321 agitator: agitator gearbox/).first().hover();
      // Videos 03 and 04 set their shift up without this call, and the words say so.
      await say(page, 8);
      await bring(page, panel(page).getByRole('listitem', { name: `WO-0001, ${PUMP}` }));
    },
    check: async ({ page, expect }) => {
      const called = panel(page).getByRole('listitem', { name: /^WO-\d{4}, M-321 main mixer$/ });
      await expect(called).toContainText(/WO-\d{4} · Called by Inés Duarte · M-321 main mixer/);
      await expect(called).toContainText('A-321 agitator: agitator gearbox bearing and gear wear');
      await expect(called.getByText(/^WO-\d{4} · Called by Inés Duarte/)).toBeInViewport();
    },
  },
};
