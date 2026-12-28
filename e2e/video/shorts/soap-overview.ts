/* Video 04 of the soap-plant series, The overview and the shift handover. It opens at 10:35, after video 03's repair,
 * quality hold, guard stop and bypass (set up out of the film), shows what each role is offered, then reads the supervisor's
 * overview card by card, hands the shift over with a note and opens the whole shift log. */
import type { Page } from '@playwright/test';
import { beat, cut, sentence, type, type Actions } from '../film';
import {
  CAPPER, INES, MARTA, OWEN, PUMP,
  actAs, alarms, bring, card, clock, fact, overview, panel, say, tab, throughTheBypass, throughTheGuardStop, throughTheQualityHold,
  throughTheRepair, toTheWorkOrder,
} from './soap-plant';

/** What a role is offered beside the drawing: the alarm list where it stands there, then its tabs. */
const offered = async (page: Page): Promise<string[]> =>
  [...(await alarms(page).count() ? ['Alarms'] : []), ...await page.getByRole('tab').evaluateAll(list => list.map(item => item.textContent ?? ''))]
    .filter(name => name !== 'Machine' && name !== 'Station');
const cardRows = (page: Page, name: string): Promise<string[]> => card(page, name).getByRole('row')
  .evaluateAll(list => list.map(row => [...row.querySelectorAll('th,td')].map(cell => cell.textContent).join(' | ')));
const log = (page: Page) => panel(page).getByRole('list', { name: 'Log entries' });
const NOTE = 'Bearing set on order.';

export const soapOverview: Actions = {
  'soap-roles': {
    actions: async (context) => {
      const { page } = context;
      await cut(async () => {
        await toTheWorkOrder(context);
        await throughTheRepair(context);
        await throughTheQualityHold(context);
        await throughTheGuardStop(context);
        // The guard stop leaves the filler's station open, which hides the alarm list above the panels.
        await panel(page).getByRole('button', { name: `Close ${CAPPER}`, exact: true }).click();
        await throughTheBypass(context);
      });
      await sentence(page, 0, 0);
      await clock(page).hover();
      await say(page, 1);
      await actAs(page, INES);
      await say(page, 2);
      await bring(page, alarms(page).getByRole('heading', { name: /^Alarms/ }));
      await say(page, 3);
      await bring(page, page.getByRole('tablist', { name: 'Panels' }));
      await say(page, 4);
      await actAs(page, MARTA);
      await bring(page, page.getByRole('tablist', { name: 'Panels' }));
      await say(page, 5);
      await actAs(page, OWEN);
      await page.getByRole('radio', { name: 'Overview' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(clock(page)).toHaveText('10:35');
      expect(await offered(page)).toEqual(['Alarms', 'Work orders', 'Maintenance', 'Quality', 'Safety', 'People', 'Shift log']);
      await expect(page.getByRole('radiogroup', { name: 'Drawing' }).getByRole('radio')).toHaveText(['Process flow', 'Station map', 'Overview']);
    },
  },

  'soap-overview-open': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await page.getByRole('radio', { name: 'Overview' }).click();
      await say(page, 1);
      await overview(page).getByText(/^The shift on one page at/).hover();
      await say(page, 2);
      await overview(page).getByRole('status').hover();
    },
    check: async ({ page, expect }) => {
      await expect(overview(page)).toContainText('The shift on one page at 10:35, 4 h 35 min in: what the plant made against its plan, where the time went, and what is still open. Read it from the top at handover.');
      await expect(overview(page).getByRole('status')).toHaveText('Needs attention: 1 spare part at or under the reorder level.');
    },
  },

  'soap-output': {
    actions: async ({ page }) => {
      const output = card(page, 'Output against plan');
      await sentence(page, 0, 0);
      await bring(page, output.getByText(/bottles made of/));
      await say(page, 1);
      await output.getByText(/11 of 16 planned/).hover();
      await say(page, 2);
      await output.getByText(/1 was reworked/).hover();
    },
    check: async ({ page, expect }) => {
      const output = card(page, 'Output against plan');
      await expect(output).toContainText('15,307 bottles made of 21,914 planned by now');
      await expect(output).toContainText('11 of 16 planned');
      await expect(output).toContainText('1 made: 1 released, 0 held for quality, 0 rejected; 1 was reworked');
    },
  },

  'soap-oee': {
    actions: async ({ page }) => {
      const oee = card(page, 'OEE');
      await sentence(page, 0, 0);
      await bring(page, oee.getByText(/% OEE/));
      await say(page, 1);
      await oee.getByText(/with the line down/).hover();
      await say(page, 2);
      await oee.getByText(/ideal cycle/).hover();
      await say(page, 3);
      await oee.getByText(/right first time/).hover();
    },
    check: async ({ page, expect }) => {
      const oee = card(page, 'OEE');
      await expect(oee).toContainText('43% OEE');
      await expect(oee).toContainText('47%, 2 h 26 min with the line down');
      await expect(oee).toContainText('92% against a 648 s ideal cycle for one pallet');
      await expect(oee).toContainText('100%, 14,256 of 14,256 bottles right first time');
      await expect(card(page, 'Output against plan')).toContainText('11 of 16 planned, holding 14,256 bottles');
    },
  },

  'soap-downtime': {
    actions: async ({ page }) => {
      const causes = card(page, 'Downtime by cause');
      const machines = card(page, 'Downtime by machine');
      await sentence(page, 0, 0);
      await bring(page, causes);
      await say(page, 1);
      await causes.getByText('Planned maintenance', { exact: true }).hover();
      await beat(page, 1500);
      await causes.getByText('Quality hold', { exact: true }).hover();
      await say(page, 2);
      await bring(page, machines);
      await say(page, 3);
      await machines.getByRole('button', { name: PUMP }).click();
    },
    check: async ({ page, expect }) => {
      await expect(card(page, 'Downtime by cause')).toContainText(/Planned maintenance\s*2 h/);
      await expect(card(page, 'Downtime by cause')).toContainText(/Quality hold\s*1 h 30 min/);
      expect((await cardRows(page, 'Downtime by machine')).slice(1, 3)).toEqual([
        `${PUMP} | 2 h | planned maintenance 2 h`,
        'P-322 transfer to holding | 1 h 30 min | quality hold 1 h 30 min',
      ]);
      await expect(page.getByRole('tab', { name: 'Station' })).toHaveAttribute('aria-selected', 'true');
      await expect(fact(page, 'Process')).toHaveText('Feed pump');
    },
  },

  'soap-resources': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, card(page, 'Open alarms'));
      await beat(page, 900);
      await bring(page, card(page, 'Open work orders'));
      await say(page, 1);
      await bring(page, card(page, 'Spare parts').getByRole('row').filter({ hasText: 'Bearing and seal set' }));
      await say(page, 2);
      await bring(page, card(page, 'Energy and water'));
      await say(page, 3);
      await card(page, 'Energy and water').getByRole('row').filter({ hasText: 'Electricity' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(card(page, 'Open alarms')).toContainText('Raised this shift');
      await expect(card(page, 'Open work orders')).toContainText('0 open');
      expect(await cardRows(page, 'Spare parts')).toContain('Bearing and seal set | 1 | 1 | 2, here after this shift');
      expect(await cardRows(page, 'Energy and water')).toContain('Electricity | 353 kWh | 48 kWh');
    },
  },

  'soap-handover': {
    actions: async ({ page, expect }) => {
      const handover = card(page, 'Handover');
      await sentence(page, 0, 0);
      await bring(page, handover);
      await say(page, 1);
      await handover.getByText(/^Nothing is left open/).hover();
      // The typing starts 2.6 s ahead of its sentence: the click into the box and the clearing of it each wait for the
      // pointer, and on a busy machine the note was still being typed when the words had read it out.
      await sentence(page, 2, 2.6);
      await type(handover.getByLabel('Note for the next shift'), NOTE);
      await sentence(page, 4, 1);
      await handover.getByRole('button', { name: 'Hand the shift over' }).click();
      await expect(handover).toContainText('Handed over at 10:35 by Owen Clarke.');
      await say(page, 5);
      await bring(page, handover.getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first());
    },
    check: async ({ page, expect }) => {
      const handover = card(page, 'Handover');
      await expect(handover).toContainText('Nothing is left open: no lock, bypass, hold, permit, pressed emergency stop or spill.');
      await expect(handover).toContainText('Handed over at 10:35 by Owen Clarke.');
      await expect(handover.getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first())
        .toContainText(`Owen Clarke handed the shift over: 11 pallets made of 16 planned, OEE 43%; 0 work orders open`);
      await expect(handover.getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first()).toContainText(`Note: ${NOTE}`);
    },
  },

  'soap-shift-log': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await card(page, 'Handover').getByRole('button', { name: 'Open the whole shift log' }).click();
      await bring(page, log(page).getByRole('listitem').first());
      await say(page, 1);
      await log(page).getByRole('listitem').first().hover();
      await say(page, 2);
      await bring(page, log(page).getByRole('listitem').filter({ hasText: `Owen Clarke approved the restart of ${PUMP}.` }));
      await say(page, 3);
      await page.getByRole('textbox', { name: 'Seed' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(tab(page, 'Shift log')).toHaveAttribute('aria-selected', 'true');
      await expect(log(page).getByRole('listitem').first()).toContainText('Owen Clarke handed the shift over');
      await expect(log(page).getByRole('listitem').filter({ hasText: `Owen Clarke approved the restart of ${PUMP}.` })).toBeInViewport();
      await expect(page.getByRole('textbox', { name: 'Seed' })).toHaveValue('7');
    },
  },
};
