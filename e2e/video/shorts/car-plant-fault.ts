/* Video 03 of the car-plant series, A fault answered by people. With the simulated crew off, the shift's first fault, the
 * framing station's clamp cylinder, waits for people: the operator reads and acknowledges its alarm, the team leader sends
 * a technician, the technician locks out, repairs, unlocks and tests, and the supervisor approves the restart, each by
 * acting as that person, so each step is taken by a role allowed to take it. On the way it shows what the plant engineer
 * and the administrator see of the same cell, and at the end the stop on the shift timeline and in the figures. */
import type { Locator, Page } from '@playwright/test';
import { runEnded } from '../../journeys/plant';
import { said, sentence, type Actions } from '../film';
import { bring, cell, clock, drawing, figure, figures, going, key, level, levels, nextStep, openCell, openPlant, say, station } from './car-plant';

const framing = 'Framing station';
const others = (page: Page): Locator => page.getByRole('region', { name: 'Waiting for someone else' });
const waiting = (page: Page, job: RegExp): Locator => others(page).getByRole('listitem').filter({ hasText: job });
const alarms = (page: Page): Locator => page.getByRole('region', { name: 'Alarms' });
const actingAs = (page: Page): Locator => page.getByRole('combobox', { name: 'Acting as' });
const runOn = (page: Page): Locator => nextStep(page).getByRole('button', { name: /^Run until something (new )?needs/ });
const crew = (page: Page, state: 'on' | 'off'): Locator => page.getByRole('button', { name: `Simulated crew ${state}` });

const response = (page: Page): Locator => cell(page, framing).getByRole('region', { name: 'Alarm response' });
/** What the alarm response says beside one of its terms: Alarm, Likely cause, If nobody acts or Response. */
const answer = (page: Page, term: string): Locator =>
  response(page).getByRole('term').filter({ hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd[1]');
const acknowledge = (page: Page): Locator => response(page).getByRole('group', { name: 'Your step here' }).getByRole('button');
const readings = (page: Page): Locator => cell(page, framing).getByRole('region', { name: 'Readings' });

const repairLevel = (page: Page): Locator => levels(page).getByRole('button', { name: /^Repair WO-\d+$/ });
const lanes = (page: Page): Locator => page.getByRole('figure', { name: /^Who takes each step/ });
/** A step's box in the lanes, which reads its name, a colon, its role and who took it or whether it is under way. */
const box = (page: Page, name: string): Locator =>
  page.getByRole('list', { name: 'Who takes each step of WO-0001' }).getByRole('listitem').filter({ hasText: new RegExp(`^${name}:`) });
/** A step's row on the repair level, which reads its number, or a tick once done, then its name. */
const step = (page: Page, name: string): Locator =>
  page.getByRole('region', { name: 'Steps' }).getByRole('listitem').filter({ hasText: new RegExp(`^(\\d|✓)${name} `) });
const signOffs = (page: Page): Locator => page.getByRole('region', { name: 'Before restart' });
const locks = (page: Page): Locator => page.getByRole('region', { name: 'Locks on the cell' });
const record = (page: Page): Locator => page.getByRole('region', { name: 'Record' });
const cost = (page: Page): Locator => page.getByRole('region', { name: 'Cost of this stop' });
const status = (page: Page, text: string): Locator => page.getByRole('status').filter({ hasText: text });

const timeline = (page: Page): Locator => page.getByRole('region', { name: 'Shift timeline' });
const lane = (page: Page, name: string): Locator => timeline(page).getByRole('group', { name, exact: true });
const timeWent = (page: Page): Locator =>
  figures(page).locator('.plant-lost').filter({ has: page.getByRole('heading', { name: 'Where the time went', exact: true }) });

/** Switches who the screen acts as from the list at the top, the way a person picks a name there. */
async function actAs(page: Page, person: string): Promise<void> {
  await actingAs(page).hover();
  await actingAs(page).selectOption({ label: person });
}

export const carPlantFault: Actions = {
  'car-fault-crew-off': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openPlant(context);
      await say(page, 1);
      await crew(page, 'on').hover();
      await say(page, 2);
      await crew(page, 'on').click();
      await say(page, 3);
      await actingAs(page).hover();
      await say(page, 4);
      await nextStep(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('06:00');
      await expect(crew(page, 'off')).toHaveAttribute('aria-pressed', 'false');
      await expect(actingAs(page).locator('option:checked')).toHaveText('Luis Romero, operator');
      await expect(nextStep(page)).toContainText('Next step · Operator', { ignoreCase: true });
    },
  },

  'car-fault-stop': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await runOn(page).hover();
      await say(page, 1);
      await runOn(page).click();
      await runEnded(page);
      await going(page).hover();
      await say(page, 2);
      await bring(page, station(page, framing));
      await say(page, 3);
      await bring(page, alarms(page).getByRole('listitem').filter({ hasText: 'A-0001 · 06:12' }));
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('06:12');
      await expect(going(page)).toContainText('Framing station is stopped by a fault: clamp cylinder failure.');
      await expect(station(page, framing)).toHaveAccessibleName(/^Framing station: stopped by a fault, alarm priority 2, high/);
      const alarm = alarms(page).getByRole('listitem').filter({ hasText: 'A-0001 · 06:12' });
      await expect(alarm).toContainText('A-0001 · 06:12 · Framing station');
      await expect(alarm).toContainText('Framing station stopped: Framing gate, clamp cylinder failure.');
      await expect(alarm).toContainText('Unacknowledged. Response: Send a maintenance technician to repair it.');
    },
  },

  'car-fault-cell': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openCell(page, framing);
      await say(page, 1);
      await key(page, framing).nth(1).hover();
      await say(page, 2);
      await bring(page, answer(page, 'Likely cause'));
      await say(page, 3);
      await answer(page, 'If nobody acts').hover();
      await say(page, 4);
      await answer(page, 'Response').hover();
    },
    check: async ({ page, expect }) => {
      await expect(level(page, framing)).toHaveAttribute('aria-current', 'page');
      await expect(key(page, framing).nth(1)).toHaveText(/^BFraming gate on the line · Failed: clamp cylinder failure/);
      await expect(answer(page, 'Likely cause')).toHaveText('Framing gate: clamp cylinder failure, a failure no reading warns of.');
      await expect(answer(page, 'If nobody acts')).toHaveText(
        'Framing station stays stopped: the stations before it block as their buffers fill, and the ones after it starve. Each hour it stands, about 64 bodies are not made here.',
      );
      await expect(answer(page, 'Response')).toHaveText('Send a maintenance technician to repair it.');
    },
  },

  'car-fault-roles': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await drawing(page, framing).hover();
      await say(page, 1);
      await actAs(page, 'Ken Ito, plant engineer');
      await bring(page, readings(page).getByRole('listitem'));
      await expect(readings(page).getByRole('listitem')).toContainText('Normal band 6 to 7.4 · warning 7.4 · limit 8 mm');
      await say(page, 2);
      await actAs(page, 'Alex Morgan, administrator');
      await drawing(page, framing).hover();
      await expect(readings(page).getByRole('listitem')).toHaveCount(0);
      await expect(response(page)).toHaveCount(0);
      await say(page, 3);
      await page.getByRole('tab', { name: 'People' }).click();
      await page.getByRole('tabpanel').getByText(/^Luis Romero · Operator/).hover();
      await expect(page.getByRole('tabpanel')).toContainText('People on shift');
      // Station goes back on before the switch: a person keeps the tab they had only when the next person has it too, and
      // the operator, who is next, has no People tab.
      await said(page, 0.82);
      await page.getByRole('tab', { name: 'Station' }).click();
      await say(page, 4);
      await actAs(page, 'Luis Romero, operator');
      await bring(page, acknowledge(page));
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('tab', { selected: true })).toHaveText('Station');
      await expect(answer(page, 'Alarm')).toContainText('Not acknowledged.');
      await expect(acknowledge(page)).toHaveText(['Acknowledge A-0001 at Framing station']);
    },
  },

  'car-fault-ack': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await acknowledge(page).click();
      await answer(page, 'Alarm').hover();
      await say(page, 1);
      await nextStep(page).hover();
      await say(page, 2);
      await bring(page, waiting(page, /^Send a technician to Framing station/).getByRole('button', { name: /^Act as Priya Nair/ }));
      await say(page, 3);
      await waiting(page, /^Send a technician to Framing station/).getByRole('button', { name: /^Act as Sam Ortiz/ }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(status(page, 'Luis Romero acknowledged A-0001')).toBeVisible();
      await expect(answer(page, 'Alarm')).toContainText('Acknowledged by Luis Romero.');
      await expect(nextStep(page)).toContainText('Nothing waits for you.');
      const job = waiting(page, /^Send a technician to Framing station/);
      await expect(job).toContainText('Send a technician to Framing station (WO-0001): a job for a team leader, shift supervisor or maintenance technician.');
      await expect(job.getByRole('button')).toHaveText(['Act as Priya Nair, team leader', 'Act as Sam Ortiz, maintenance technician']);
    },
  },

  'car-fault-send': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await waiting(page, /^Send a technician to Framing station/).getByRole('button', { name: /^Act as Priya Nair/ }).click();
      await repairLevel(page).click();
      await say(page, 1);
      await bring(page, box(page, 'Technician sent'));
      await expect(box(page, 'Technician sent')).toHaveText(/^Technician sent: Team leader, under way/);
      await say(page, 2);
      const sends = step(page, 'Technician sent').getByRole('button', { name: /^Send / });
      await expect(sends).toHaveText(['Send Sam Ortiz', 'Send Grace Kim', 'Send Ravi Menon', 'Send Eva Lindqvist']);
      await bring(page, sends.first());
      await sends.first().click();
      await say(page, 3);
      await going(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(actingAs(page).locator('option:checked')).toHaveText('Priya Nair, team leader');
      await expect(repairLevel(page)).toHaveText(/Repair WO-0001$/);
      await expect(repairLevel(page)).toHaveAttribute('aria-current', 'page');
      await expect(status(page, 'Priya Nair sent Sam Ortiz to WO-0001 at Framing station.')).toBeVisible();
      await expect(box(page, 'Technician sent')).toHaveText(/^Technician sent: Team leader, done by Priya Nair/);
      await expect(going(page)).toContainText('Sam Ortiz is on the way, there at 06:16.');
    },
  },

  'car-fault-lockout': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await runOn(page).click();
      await runEnded(page);
      await bring(page, waiting(page, /^Lock out Framing station/));
      await expect(waiting(page, /^Lock out Framing station/)).toContainText('Lock out Framing station: a job for Sam Ortiz.');
      await say(page, 1);
      await bring(page, locks(page));
      await expect(locks(page)).toContainText('Only the person who puts a lock on takes it off.');
      await say(page, 2);
      await waiting(page, /^Lock out Framing station/).getByRole('button', { name: /^Act as Sam Ortiz/ }).click();
      await bring(page, step(page, 'Locked out').getByRole('button', { name: 'Lock out Framing station' }));
      await step(page, 'Locked out').getByRole('button', { name: 'Lock out Framing station' }).click();
      await bring(page, locks(page));
      await say(page, 3);
      await step(page, 'Locked out').hover();
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('06:16');
      await expect(actingAs(page).locator('option:checked')).toHaveText('Sam Ortiz, maintenance technician');
      await expect(locks(page)).toContainText("Sam Ortiz's lock and tag, on since 06:16");
      await expect(box(page, 'Locked out')).toHaveText(/^Locked out: Maintenance technician, done by Sam Ortiz/);
      await expect(step(page, 'Locked out')).toContainText('tries to start it, to prove nothing can move.');
    },
  },

  'car-fault-repair': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, step(page, 'Repaired').getByRole('button', { name: /^Repair framing gate/ }));
      await step(page, 'Repaired').getByRole('button', { name: /^Repair framing gate/ }).click();
      await say(page, 1);
      await step(page, 'Repaired').hover();
      await say(page, 2);
      await runOn(page).click();
      await runEnded(page);
      await clock(page).hover();
      await say(page, 3);
      await going(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(step(page, 'Repaired')).toContainText('Bleed the air; change the clamp cylinder; check the clamp closes on its sensor (25 min).');
      await expect(clock(page)).toHaveText('06:41');
      await expect(box(page, 'Repaired')).toHaveText(/^Repaired: Maintenance technician, done by Sam Ortiz/);
      await expect(going(page)).toContainText('Framing station is locked out.');
      await expect(going(page)).toContainText('Repaired; Sam Ortiz takes their lock off next.');
    },
  },

  'car-fault-test': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await bring(page, signOffs(page));
      await expect(signOffs(page).getByRole('listitem')).toHaveText([
        'Repair done: yes', 'Every lock off the cell: not yet', 'Test cycle run at slow speed: not yet', 'Guard closed: yes', 'No other repair here waiting for its test: yes',
      ]);
      await say(page, 1);
      await bring(page, step(page, 'Lock off').getByRole('button', { name: 'Take the lock off Framing station' }));
      await step(page, 'Lock off').getByRole('button', { name: 'Take the lock off Framing station' }).click();
      await say(page, 2);
      await bring(page, step(page, 'Tested').getByRole('button', { name: 'Test Framing station after the repair' }));
      await step(page, 'Tested').getByRole('button', { name: 'Test Framing station after the repair' }).click();
      await say(page, 3);
      await bring(page, signOffs(page));
      await said(page, 0.9);
      await bring(page, waiting(page, /^Approve the restart of Framing station/));
    },
    check: async ({ page, expect }) => {
      await expect(signOffs(page).getByRole('listitem')).toHaveText([/: yes$/, /: yes$/, /: yes$/, /: yes$/, /: yes$/]);
      const job = waiting(page, /^Approve the restart of Framing station/);
      await expect(job).toContainText('Approve the restart of Framing station: a job for a team leader or shift supervisor.');
      await expect(job.getByRole('button')).toHaveText(['Act as Priya Nair, team leader', 'Act as Dana Brooks, shift supervisor']);
    },
  },

  'car-fault-approve': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await waiting(page, /^Approve the restart of Framing station/).getByRole('button', { name: /^Act as Dana Brooks/ }).click();
      await bring(page, step(page, 'Restart approved').getByRole('button', { name: 'Approve the restart of Framing station' }));
      await step(page, 'Restart approved').getByRole('button', { name: 'Approve the restart of Framing station' }).click();
      await say(page, 1);
      await bring(page, lanes(page));
      await say(page, 2);
      await bring(page, record(page).getByRole('listitem').last());
      await say(page, 3);
      await bring(page, cost(page));
    },
    check: async ({ page, expect }) => {
      await expect(status(page, 'Dana Brooks approved the restart of Framing station.')).toBeVisible();
      await expect(box(page, 'Restart approved')).toHaveText(/^Restart approved: Shift supervisor, done by Dana Brooks/);
      await expect(page.getByRole('list', { name: 'Who takes each step of WO-0001' }).getByRole('listitem').filter({ hasText: ', under way' })).toHaveCount(0);
      await expect(record(page).getByRole('listitem').last()).toHaveText('06:41Restart approved.Dana Brooks');
      await expect(cost(page)).toContainText('29 min stopped, time for 31 of its 56 s cycles.');
    },
  },

  'car-fault-timeline': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await level(page, 'Plant').click();
      // The whole timeline first: brought by its body shop box alone, it stops at the window's bottom edge, and the next
      // hover jumps the rest into view.
      await bring(page, timeline(page));
      await lane(page, 'Body shop').getByRole('button', { name: /^Framing station stopped by a fault/ }).hover();
      await say(page, 1);
      await lane(page, 'Repairs').getByRole('button', { name: /^WO-0001 at Framing station/ }).hover();
      // The alarm is named in the last words of the sentence about the repairs lane, so the pointer goes to it 1.4 s before
      // the next sentence begins. Timed from a sentence rather than a share of the step's whole narration, it stays with
      // those words when another sentence of this step is rewritten.
      await sentence(page, 2, 1.4);
      await lane(page, 'Alarms').getByRole('button', { name: /^A-0001 at 06:12/ }).hover();
      await say(page, 2);
      await bring(page, figure(page, 'Mean repair').first());
      await say(page, 3);
      await bring(page, timeWent(page));
      // The pointer rests on the heading: on the list it would cover the bars at the column's bottom edge.
      await timeWent(page).getByRole('heading', { name: 'Where the time went' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(lane(page, 'Body shop').getByRole('button', { name: /^Framing station/ })).toHaveAccessibleName(
        'Framing station stopped by a fault, then locked out, in repair and waiting for restart approval, 06:12 to 06:41, 29 min',
      );
      await expect(lane(page, 'Repairs').getByRole('button')).toHaveAccessibleName('WO-0001 at Framing station, 06:12 to 06:41, 29 min: Closed at 06:41.');
      await expect(lane(page, 'Alarms').getByRole('button')).toHaveAccessibleName('A-0001 at 06:12, priority 2, high: Framing station stopped: Framing gate, clamp cylinder failure.');
      await expect(figure(page, 'Mean repair')).toHaveText(['29 min', '1 repair, stop to restart']);
      await expect(timeWent(page).getByRole('listitem')).toHaveText([/^Framing station, in repair.*25 min$/, /^Framing station, stopped by a fault.*4 min$/]);
    },
  },
};
