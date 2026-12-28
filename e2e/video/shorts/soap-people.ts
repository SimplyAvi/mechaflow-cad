/* Video 03 of the soap-plant series, The repair, the quality hold and the safety stop. It opens where video 02 left the
 * shift (the pump's warning acknowledged and its work order taken, set up out of the film), then each person takes their
 * own steps: the technician locks out, proves, finds and repairs, the operator signs off and the supervisor approves the
 * restart; the inspector samples the held batch, sends it for rework and releases it; an operator opens the filler's
 * guard and restarts it; the supervisor signs and closes a bypass; and the shift log keeps every act. */
import { beat, cut, sentence, type, type Actions } from '../film';
import {
  CAPPER, FEED, FILLER, HANA, INES, JAM, KOFI, MARTA, OWEN, PUMP, SIGN, TRANSFER,
  actAs, bring, clock, headline, machine, nextStep, outcome, panel, point, release, results, runUntilNeeded, sample, say, step, tab, take,
  toTheWorkOrder,
} from './soap-plant';

const entry = (page: Parameters<typeof panel>[0], text: string) => panel(page).getByRole('list', { name: 'Log entries' }).getByRole('listitem').filter({ hasText: text });
const station = (page: Parameters<typeof panel>[0], name: string) => panel(page).getByRole('button', { name: `Open ${name}`, exact: true });

export const soapPeople: Actions = {
  'soap-lockout': {
    actions: async (context) => {
      const { page, expect } = context;
      await cut(() => toTheWorkOrder(context));
      await sentence(page, 0, 0);
      await bring(page, machine(page, FEED), point);
      await say(page, 1);
      await runUntilNeeded(page);
      await step(page, `Lock out ${PUMP}`).hover();
      await say(page, 2);
      await take(page, `Lock out ${PUMP}`);
      await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'red');
      await point(machine(page, FEED));
      await say(page, 3);
      await headline(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText(MARTA);
      await expect(headline(page)).toHaveText(`${PUMP} is locked out.`);
      await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'red');
    },
  },

  'soap-lock-holds': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await actAs(page, INES);
      await machine(page, FEED).click();
      await station(page, PUMP).click();
      await say(page, 1);
      await panel(page).getByText('Locked out', { exact: false }).first().hover();
      await say(page, 2);
      await nextStep(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page).getByRole('heading', { name: PUMP, level: 2 })).toBeVisible();
      await expect(panel(page)).toContainText('Locked out');
      await expect(panel(page).getByRole('button', { name: /^Restart/ })).toHaveCount(0);
      await expect(nextStep(page).getByRole('button', { name: /lock/i })).toHaveCount(0);
    },
  },

  'soap-repair': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await actAs(page, MARTA);
      await take(page, `Verify zero energy at ${PUMP}`);
      await expect(outcome(page, `Marta Lindqvist verified zero energy at ${PUMP}`)).toBeVisible();
      await nextStep(page).getByRole('status').hover();
      await say(page, 1);
      await take(page, `Find the cause at ${PUMP}`);
      await say(page, 2);
      await outcome(page, 'The bearing has play and its grease is dark.').hover();
      await say(page, 3);
      await take(page, 'Repair P-361 filler feed pump');
      await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: in repair`);
      await say(page, 4);
      await tab(page, 'Work orders').click();
      await bring(page, panel(page).getByRole('list', { name: 'WO-0001 steps' }));
    },
    check: async ({ page, expect }) => {
      await expect(outcome(page, 'Marta Lindqvist started repairing P-361 filler feed pump (120 min).')).toBeVisible();
      const steps = panel(page).getByRole('list', { name: 'WO-0001 steps' });
      await expect(steps.getByRole('listitem').filter({ hasText: 'Cause found' })).toHaveClass(/is-done/);
      await expect(steps.locator('[aria-current="step"]')).toHaveText('Repaired');
    },
  },

  'soap-handback': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      const started = await clock(page).textContent() ?? '';
      await runUntilNeeded(page);
      await expect(clock(page)).toHaveText(started.replace(/^06/, '08'));
      await clock(page).hover();
      await say(page, 1);
      await take(page, `Take the lock off ${PUMP}`);
      await beat(page, 300);
      await take(page, `Test ${PUMP} after the repair`);
      await expect(outcome(page, `Marta Lindqvist tested ${PUMP} after the repair; it works.`)).toBeVisible();
      await say(page, 2);
      await point(machine(page, FEED));
      // The sign-off sentence is short: the switch to the operator comes before it, so the press lands while it is said.
      await actAs(page, INES);
      await say(page, 3);
      await take(page, `Sign off ${PUMP} after WO-0001`);
      await say(page, 4);
      await actAs(page, OWEN);
      await take(page, `Approve the restart of ${PUMP}`);
      await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'green');
      await point(machine(page, FEED));
    },
    check: async ({ page, expect }) => {
      await expect(outcome(page, `Owen Clarke approved the restart of ${PUMP}.`)).toBeVisible();
      await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working`);
      await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'green');
    },
  },

  'soap-held': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await actAs(page, HANA);
      await runUntilNeeded(page);
      await expect(clock(page)).toHaveText('09:05');
      await clock(page).hover();
      await say(page, 1);
      await bring(page, machine(page, TRANSFER), point);
      await say(page, 2);
      await sample(page).click();
      await say(page, 3);
      await outcome(page, 'results in 45 min').hover();
    },
    check: async ({ page, expect }) => {
      await expect(headline(page)).toHaveText('P-322 transfer to holding is held for quality.');
      await expect(machine(page, TRANSFER)).toHaveAttribute('data-lamp', 'blue');
      await expect(outcome(page, 'Hana Sato drew sample S-001 of Batch 0001 and sent it to the laboratory (results in 45 min).')).toBeVisible();
    },
  },

  'soap-rework': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await runUntilNeeded(page);
      await expect(clock(page)).toHaveText('09:50');
      await results(page).hover();
      await say(page, 1);
      await results(page).click();
      await outcome(page, 'outside the limits').hover();
      await say(page, 2);
      await take(page, 'Send Batch 0001 for rework');
      await expect(outcome(page, 'dye solution')).toContainText('5 kg of 1% dye solution stirred in');
      await outcome(page, 'dye solution').hover();
      await say(page, 3);
      await sample(page).click();
      await outcome(page, 'results in 45 min').hover();
      await say(page, 4);
      await runUntilNeeded(page);
      await expect(clock(page)).toHaveText('10:35');
      await results(page).click();
      await outcome(page, 'every test is inside its limits').hover();
      await say(page, 5);
      await release(page).click();
      await say(page, 6);
      await tab(page, 'Quality').click();
      await bring(page, panel(page).getByRole('listitem', { name: 'Batch 0001' }));
    },
    check: async ({ page, expect }) => {
      await expect(outcome(page, 'Hana Sato released Batch 0001 to the holding tanks: every test is inside its limits.')).toBeVisible();
      await expect(panel(page).getByRole('listitem', { name: 'Batch 0001' })).toContainText('Released · reworked 1 time');
    },
  },

  'soap-guard': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await actAs(page, KOFI);
      await bring(page, machine(page, FILLER), point);
      await machine(page, FILLER).click();
      await say(page, 1);
      await station(page, CAPPER).click();
      await panel(page).getByRole('button', { name: 'Open the guard' }).click();
      await expect(outcome(page, `Kofi Mensah opened the guard at ${CAPPER}; its machines stopped.`)).toBeVisible();
      await say(page, 2);
      await point(machine(page, FILLER));
      await say(page, 3);
      await take(page, `Acknowledge A-0006 at ${CAPPER}`);
      await take(page, `Close the guard at ${CAPPER}`);
      await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
      await say(page, 4);
      await take(page, `Reset the safety stop at ${CAPPER}`);
      await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
      await say(page, 5);
      await take(page, `Restart ${CAPPER}`);
      await outcome(page, `Kofi Mensah restarted ${CAPPER}.`).hover();
      await say(page, 6);
      await point(machine(page, FILLER));
      await panel(page).getByText('Starved', { exact: true }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(outcome(page, `Kofi Mensah restarted ${CAPPER}.`)).toBeVisible();
      await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'amber');
      await expect(panel(page).getByText('Starved', { exact: true })).toBeVisible();
      await expect(headline(page)).toHaveText(/^The plant is running/);
    },
  },

  'soap-bypass': {
    actions: async ({ page, expect }) => {
      const asked = panel(page).getByRole('region', { name: 'Interlock bypass' });
      const permit = panel(page).getByRole('region', { name: 'Permits' }).getByRole('listitem').filter({ hasText: 'Interlock bypass' });
      await sentence(page, 0, 0);
      await tab(page, 'Safety').click();
      await bring(page, panel(page).getByRole('region', { name: 'Emergency stops' }));
      await say(page, 1);
      await bring(page, asked.getByLabel('Cell'), async (cell) => { await cell.selectOption({ label: CAPPER }); });
      // The reason is typed as soon as the cell is picked, not with the sentence that gives it: on a busy machine the
      // pick and the typing ran on, and the permit showed after the words had said it.
      await type(asked.getByLabel('Reason'), JAM);
      await say(page, 3);
      await asked.getByRole('button', { name: 'Ask for the bypass' }).click();
      await bring(page, permit);
      await expect(permit).toContainText('waiting for a signature');
      await say(page, 4);
      await actAs(page, OWEN);
      await take(page, SIGN);
      await say(page, 5);
      await tab(page, 'Safety').click();
      await bring(page, permit);
      await expect(permit).toContainText('signed by Owen Clarke');
      await expect(permit).toContainText('for 10 minutes once signed');
      await say(page, 6);
      await permit.getByRole('button', { name: /^Close P-\d{3}$/ }).click();
      await expect(permit).toHaveCount(0);
      await say(page, 7);
      await panel(page).getByRole('region', { name: 'Permits' }).getByText('No permit is open.').hover();
      // The alarm signing raised is Owen's next step once the permit is closed, and video 04's shift opens after it.
      await say(page, 8);
      await take(page, /^Acknowledge A-0007 at /);
      await outcome(page, 'Owen Clarke acknowledged A-0007').hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page).getByRole('region', { name: 'Permits' })).toContainText('No permit is open.');
      await expect(outcome(page, `Owen Clarke acknowledged A-0007: The interlocks of ${CAPPER} are bypassed`)).toBeVisible();
      await expect(panel(page).getByRole('region', { name: 'Interlock bypass' }).getByRole('button', { name: 'Ask for the bypass' })).toHaveCount(0);
    },
  },

  'soap-log': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await tab(page, 'Shift log').click();
      await bring(page, panel(page).getByRole('list', { name: 'Log entries' }).getByRole('listitem').first());
      await say(page, 1);
      await bring(page, entry(page, `Kofi Mensah opened the guard at ${CAPPER}`));
      await say(page, 2);
      // The hold's oldest entry, so the release and everything between are in view above it.
      await bring(page, entry(page, 'Hana Sato drew sample S-001'));
      await say(page, 3);
      await bring(page, entry(page, 'Marta Lindqvist started repairing P-361 filler feed pump'));
    },
    check: async ({ page, expect }) => {
      const log = panel(page).getByRole('list', { name: 'Log entries' });
      await expect(log.getByRole('listitem').first()).toContainText('Owen Clarke acknowledged A-0007');
      await expect(log.getByRole('listitem').nth(1)).toContainText('Owen Clarke closed');
      await expect(log).toContainText('Hana Sato released Batch 0001 to the holding tanks');
      await expect(log).toContainText(`Owen Clarke approved the restart of ${PUMP}.`);
      await expect(log).toContainText(`Kofi Mensah restarted ${CAPPER}.`);
      await expect(entry(page, 'Marta Lindqvist started repairing P-361 filler feed pump')).toBeInViewport();
    },
  },
};
