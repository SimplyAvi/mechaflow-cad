/* Video 05 of the car-plant series, A drill, held work and the handover. With the simulated crew on, the plant engineer
 * starts a drill at the paint booth, the paint operator answers its alarm while the crew repairs it, and the engineer finds
 * the repair in its work order and the drill marked in the shift log. A quality inspector reads the paint scan's rejects,
 * holds the booth's work and later releases it, while the operator and the administrator show what their roles may not do.
 * The rest of the shift plays, and the supervisor reads it on the overview, with the cars that left with a defect no check
 * caught, and hands it over with a lock still on. */
import type { Locator, Page } from '@playwright/test';
import { sentence, type, type Actions } from '../film';
import { actAs, alarms, bring, clock, going, nextStep, openPlant, panel, pick, say, section, station, status } from './car-plant';

const booth = 'Paint booth';
const ken = 'Ken Ito, plant engineer';
const nadia = 'Nadia Haddad, operator';
const hana = 'Hana Sato, quality inspector';
const alex = 'Alex Morgan, administrator';
const dana = 'Dana Brooks, shift supervisor';
const drill = 'Paint booth: 8 exterior painting robots, colour changer valve stuck';
const reason = 'Dirt on two bodies since the valve change';
const note = "Sam Ortiz's lock stays on the underbody cell until about 14:07.";

const tab = (page: Page, name: string): Locator => page.getByRole('tab', { name, exact: true });
/** The tabs a role is offered, leaving out those of a station or machine picked on the drawing. */
const offered = async (page: Page): Promise<string[]> =>
  (await page.getByRole('tab').allTextContents()).filter(name => name !== 'Station' && name !== 'Machine');
const alarm = (page: Page, mark: string): Locator => alarms(page).getByRole('listitem').filter({ hasText: mark });
const workOrder = (page: Page, id: string): Locator => panel(page).getByRole('listitem').filter({ hasText: new RegExp(`^${id} · `) });
const history = (page: Page, id: string): Locator => workOrder(page, id).locator('details');
const logEntry = (page: Page, text: string): Locator => panel(page).getByRole('list', { name: 'Log entries' }).getByRole('listitem').filter({ hasText: text });
/** The Quality tab's list of the latest rejects, under its heading. */
const rejects = (page: Page): Locator => panel(page).getByRole('heading', { name: 'Latest rejects' }).locator('xpath=following-sibling::ul[1]').getByRole('listitem');
const permissions = (page: Page): Locator => panel(page).getByRole('table', { name: 'Who may do what' });
/** The row of the table of who may do what for one action. */
const permission = (page: Page, action: string): Locator =>
  permissions(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: action, exact: true }) });
const overview = (page: Page): Locator => page.getByRole('region', { name: 'Plant overview' });
const card = (page: Page, name: string): Locator => overview(page).getByRole('region', { name });
const run = (page: Page, name: 'Run until something needs you' | 'Run until something new needs you'): Locator =>
  nextStep(page).getByRole('button', { name, exact: true });

export const carPlantDrillHandover: Actions = {
  'car-drill-start': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openPlant(context);
      await actAs(page, ken);
      await say(page, 1);
      await tab(page, 'Drills').click();
      await panel(page).getByText(/^A drill makes a machine fail on purpose/).hover();
      await say(page, 2);
      await bring(page, panel(page).getByRole('combobox', { name: 'Failure to drill' }));
      await panel(page).getByRole('combobox', { name: 'Failure to drill' }).selectOption({ label: drill });
      // The picked failure wraps the list to two lines, so its second line would sit under the column's edge.
      await bring(page, panel(page).getByRole('button', { name: 'Start the drill' }));
      await say(page, 3);
      await panel(page).getByRole('button', { name: 'Start the drill' }).click();
      await bring(page, station(page, booth));
      await say(page, 4);
      await bring(page, alarm(page, 'A-0001 · 06:00'));
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText(ken);
      await expect(panel(page)).toContainText('A drill makes a machine fail on purpose, so the crew practises the repair. It is marked as a drill in the log.');
      await expect(panel(page).getByRole('combobox', { name: 'Failure to drill' }).locator('option:checked')).toHaveText(drill);
      await expect(status(page, 'Ken Ito started a drill: Colour changer valve stuck at Paint booth.')).toBeVisible();
      await expect(going(page)).toContainText('Paint booth is stopped by a fault: colour changer valve stuck.');
      await expect(station(page, booth)).toHaveAccessibleName(/^Paint booth: stopped by a fault, alarm priority 2, high/);
      await expect(alarm(page, 'A-0001 · 06:00')).toContainText('Paint booth stopped: 8 exterior painting robots, colour changer valve stuck.');
    },
  },

  'car-drill-crew': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await actAs(page, nadia);
      await nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Paint booth' }).click();
      await say(page, 1);
      await run(page, 'Run until something needs you').click();
      await bring(page, alarm(page, 'A-0002 · 06:12'));
      await say(page, 2);
      await nextStep(page).getByRole('button', { name: 'Acknowledge A-0002 at Framing station' }).click();
      await run(page, 'Run until something needs you').click();
      await clock(page).hover();
      await say(page, 3);
      await bring(page, station(page, booth));
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('06:55');
      await expect(alarm(page, 'A-0001 · 06:00')).toHaveCount(0);
      await expect(alarm(page, 'A-0002 · 06:12')).toHaveCount(0);
      await expect(station(page, booth)).toHaveAccessibleName(/^Paint booth: working/);
      await expect(station(page, 'Framing station')).toHaveAccessibleName(/^Framing station: working/);
    },
  },

  'car-drill-log': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await actAs(page, ken);
      await tab(page, 'Work orders').click();
      await bring(page, workOrder(page, 'WO-0001'));
      await history(page, 'WO-0001').locator('summary').click();
      await say(page, 1);
      await history(page, 'WO-0001').getByText('06:01 Sam Ortiz sent. (Priya Nair)').hover();
      await say(page, 2);
      await bring(page, history(page, 'WO-0001').getByText('06:36 Restart approved. (Priya Nair)'));
      await expect(workOrder(page, 'WO-0001')).toContainText('WO-0001 · Repair · Paint booth');
      await expect(history(page, 'WO-0001').getByRole('listitem')).toHaveText([
        '06:00 Colour changer valve stuck stopped Paint booth.',
        '06:01 Sam Ortiz sent. (Priya Nair)',
        '06:05 Technician arrived. (Sam Ortiz)',
        '06:07 Locked out and tagged; no energy left in the cell, checked by trying to start it. (Sam Ortiz)',
        '06:07 Repair started: Lock out the robot; change the stuck valve in the colour changer; flush and spray a test panel. (Sam Ortiz)',
        '06:32 Repair done. (Sam Ortiz)',
        '06:32 Lock and tag taken off; tools out and everyone clear of the cell. (Sam Ortiz)',
        '06:35 Test cycle run at slow speed; it works. (Sam Ortiz)',
        '06:36 Restart approved. (Priya Nair)',
      ]);
      await say(page, 3);
      await tab(page, 'Shift log').click();
      await bring(page, logEntry(page, 'Drill: Paint booth stopped'));
      await say(page, 4);
      await bring(page, logEntry(page, 'Drill: Framing station stopped'));
    },
    check: async ({ page, expect }) => {
      await expect(tab(page, 'Shift log')).toHaveAttribute('aria-selected', 'true');
      await expect(logEntry(page, 'Drill: Paint booth stopped')).toHaveText('06:00Drill: Paint booth stopped: 8 exterior painting robots, colour changer valve stuck.');
      await expect(logEntry(page, 'Ken Ito started a drill')).toHaveText('06:00Ken Ito started a drill: Colour changer valve stuck at Paint booth.');
      await expect(logEntry(page, 'Drill: Framing station stopped')).toHaveText('06:12Drill: Framing station stopped: Framing gate, clamp cylinder failure.');
    },
  },

  'car-quality-rejects': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await actAs(page, hana);
      await say(page, 1);
      await panel(page).getByText('Nothing is held for a test.').hover();
      await say(page, 2);
      await bring(page, panel(page).getByRole('heading', { name: 'Latest rejects' }));
      await say(page, 3);
      await bring(page, rejects(page).nth(1));
      await expect(rejects(page)).toHaveText([
        '06:50 Paint scan rejected Body 0018: Dirt or crater in the paint.',
        '06:44 Paint scan rejected Body 0024: Dirt or crater in the paint.',
        '06:24 Engine cold test rejected Engine 0044: Bearing or piston ring misassembled.',
        '06:06 Engine cold test rejected Engine 0001: Bearing or piston ring misassembled.',
      ]);
      await say(page, 4);
      await pick(page, 'Paint scan');
      await bring(page, section(page, 'Quality'));
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText(hana);
      await expect(tab(page, 'Quality')).toBeVisible();
      await expect(section(page, 'Quality')).toContainText(
        'Checks dirt, craters, runs and sags on every painted surface with deflectometry: a striped light pattern reflected off the paint',
      );
      await expect(panel(page)).toContainText('Robots carry deflectometry sensors over every painted surface and mark each defect they find on the body for repair.');
    },
  },

  'car-quality-hold': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await pick(page, booth);
      await say(page, 1);
      await bring(page, panel(page).getByRole('form', { name: 'Hold work' }));
      await type(panel(page).getByLabel('Why the work is held'), reason);
      await panel(page).getByRole('button', { name: 'Hold the work for quality' }).click();
      await say(page, 2);
      await bring(page, station(page, booth));
      await say(page, 3);
      await bring(page, alarm(page, 'A-0004 · 06:55'));
      await tab(page, 'Quality').click();
      await panel(page).getByRole('button', { name: 'Test and release' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(status(page, `Hana Sato held the work at Paint booth: ${reason}`)).toBeVisible();
      await expect(station(page, booth)).toHaveAccessibleName(/^Paint booth: held for quality, alarm priority 3, medium/);
      await expect(alarm(page, 'A-0004 · 06:55')).toContainText(`Paint booth: work held by Hana Sato: ${reason}`);
      await expect(panel(page)).toContainText('Paint booth holds its last body until quality has tested it.');
      await expect(panel(page).getByRole('button', { name: 'Test and release' })).toBeVisible();
    },
  },

  'car-quality-roles': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await actAs(page, nadia);
      await expect(panel(page)).toContainText('Paint booth holds its last body until quality has tested it.');
      await expect(panel(page).getByRole('button', { name: 'Test and release' })).toHaveCount(0);
      await panel(page).getByText('Paint booth holds its last body').hover();
      await nextStep(page).getByRole('button', { name: 'Acknowledge A-0004 at Paint booth' }).click();
      await expect(alarm(page, 'A-0004 · 06:55')).toContainText('Acknowledged by Nadia Haddad at 06:55.');
      await say(page, 1);
      await actAs(page, alex);
      await say(page, 2);
      await bring(page, permissions(page));
      await say(page, 3);
      await bring(page, permission(page, 'Release held work'));
      await bring(page, permission(page, 'Start a drill'));
      await say(page, 4);
      await bring(page, panel(page).getByText('Administrator may do none of these.'));
      await bring(page, panel(page).getByRole('listitem').filter({ hasText: 'Alex Morgan (you)' }));
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText(alex);
      expect(await offered(page)).toEqual(['People']);
      await expect(alarms(page)).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Shift so far' })).toHaveCount(0);
      await expect(permission(page, 'Release held work').getByRole('cell')).toHaveText('Quality inspector');
      await expect(permission(page, 'Start a drill').getByRole('cell')).toHaveText('Plant engineer');
      await expect(permission(page, 'Hold work for quality').getByRole('cell')).toHaveText('Operator, Team leader, Quality inspector');
      await expect(panel(page)).toContainText('Administrator may do none of these.');
      await expect(panel(page).getByRole('listitem').filter({ hasText: 'Alex Morgan (you)' }))
        .toContainText('Manages people and settings. Runs no machine, so a mistake in an account cannot start one.');
    },
  },

  'car-quality-release': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await actAs(page, hana);
      await nextStep(page).getByRole('button', { name: 'Test and release the held work at Paint booth' }).hover();
      await say(page, 1);
      await nextStep(page).getByRole('button', { name: 'Test and release the held work at Paint booth' }).click();
      await say(page, 2);
      await bring(page, station(page, booth));
    },
    check: async ({ page, expect }) => {
      await expect(status(page, 'Hana Sato tested and released the held work at Paint booth.')).toBeVisible();
      await expect(alarm(page, 'A-0004 · 06:55')).toHaveCount(0);
      await expect(station(page, booth)).toHaveAccessibleName(/^Paint booth: working/);
      await expect(panel(page)).toContainText('Nothing is held for a test.');
    },
  },

  'car-shift-end': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await actAs(page, ken);
      await run(page, 'Run until something needs you').click();
      await clock(page).hover();
      await say(page, 1);
      await going(page).hover();
      await say(page, 2);
      await tab(page, 'Shift log').click();
      await page.getByRole('radio', { name: 'Quality' }).click();
      await bring(page, panel(page).getByRole('list', { name: 'Log entries' }).getByRole('listitem').first());
      await say(page, 3);
      await bring(page, logEntry(page, 'left the plant').first());
      await say(page, 5);
      await bring(page, logEntry(page, 'left the plant').last());
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('14:00');
      const open = alarms(page).getByRole('list', { name: 'Alarm list' }).getByRole('listitem');
      await expect(open).toHaveCount(1);
      await expect(open.filter({ hasNotText: 'Acknowledged by' })).toHaveCount(0);
      await expect(logEntry(page, 'Paint scan rejected Body 0358')).toHaveText('11:57Paint scan rejected Body 0358: Dirt or crater in the paint.');
      await expect(logEntry(page, 'Paint repair booth reworked Body 0358')).toHaveText('12:01Paint repair booth reworked Body 0358: Dirt or crater in the paint put right.');
      await expect(page.getByRole('radio', { name: 'Quality' })).toHaveAttribute('aria-checked', 'true');
      await expect(logEntry(page, 'left the plant')).toHaveText([
        "13:19Car 0419 left the plant with Dirt in a fascia's paint.",
        '12:16Car 0360 left the plant with Pillar not fully hardened.',
        '11:44Car 0326 left the plant with Electrical connector not latched.',
      ]);
    },
  },

  'car-handover': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await actAs(page, dana);
      await page.getByRole('radio', { name: 'Overview' }).click();
      await overview(page).getByRole('status').hover();
      await say(page, 1);
      await bring(page, card(page, 'Output against plan'));
      await bring(page, card(page, 'OEE'));
      await say(page, 2);
      await bring(page, card(page, 'Quality').getByRole('img'));
      await say(page, 3);
      await card(page, 'Quality').locator('dl').hover();
      await say(page, 4);
      await bring(page, card(page, 'Quality').getByRole('list', { name: 'Left with a defect' }));
      await say(page, 5);
      await bring(page, card(page, 'Handover').getByRole('list', { name: 'Left open' }));
      await bring(page, card(page, 'Open work orders').getByRole('listitem').first());
      await sentence(page, 6, 2);
      await type(card(page, 'Handover').getByLabel('Note for the next shift'), note);
      await card(page, 'Handover').getByRole('button', { name: 'Hand the shift over' }).click();
      await say(page, 7);
      await bring(page, card(page, 'Handover').getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first());
    },
    check: async ({ page, expect }) => {
      await expect(card(page, 'Output against plan')).toContainText('456 cars made of 480 planned by now');
      await expect(card(page, 'Output against plan')).toContainText('24 cars behind the plan.');
      await expect(card(page, 'OEE')).toContainText('77% OEE');
      await expect(overview(page).getByRole('status')).toHaveText('Needs attention: 1 alarm on the list, 0 not acknowledged; 6 cars left the plant with a defect no check caught; 1 work order open; 1 thing left open for the next shift (a lock, bypass, hold, permit, pressed emergency stop or spill).');
      await expect(card(page, 'Quality').locator('.plant-card-hero')).toHaveText('6 cars left with a defect no check caught');
      await expect(card(page, 'Quality').getByRole('img')).toHaveAccessibleName('456 cars made: 390 right first time, 60 put right after a check caught a defect, 6 left with a defect');
      await expect(card(page, 'Quality').locator('dl > div')).toHaveText(['Right first time390 cars', 'Put right after a check caught a defect60 cars', 'Left with a defect6 cars']);
      await expect(card(page, 'Quality').getByRole('list', { name: 'Left with a defect' }).getByRole('listitem')).toHaveText([
        "Car 0419 at 13:19Dirt in a fascia's paint",
        'Car 0360 at 12:16Pillar not fully hardened',
        'Car 0326 at 11:44Electrical connector not latched',
        'Car 0204 at 09:42Electrical connector not latched',
        'Car 0100 at 07:56Seam not sealed',
      ]);
      await expect(card(page, 'Quality')).toContainText('The latest 5 of 6.');
      await expect(card(page, 'Handover').getByRole('list', { name: 'Left open' })).toHaveText(['Underbody cell is locked out by Sam Ortiz.']);
      await expect(card(page, 'Open work orders').getByRole('listitem')).toHaveText(['WO-0016 · Underbody cellSam Ortiz is repairing the 12 spot welding robots, done at 14:07.']);
      await expect(card(page, 'Handover')).toContainText('Handed over at 14:00 by Dana Brooks.');
      await expect(card(page, 'Handover').getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first()).toHaveText(
        `14:00Dana Brooks handed the shift over: 456 cars made of 480 planned, OEE 77%; 6 cars left the plant with a defect no check caught; 1 work order open and 1 alarm on the list; 1 thing left open: Underbody cell is locked out by Sam Ortiz. Note: ${note}`,
      );
    },
  },
};
