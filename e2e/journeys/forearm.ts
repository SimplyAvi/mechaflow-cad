import type { Journey, Step } from '../gate/types';
import * as shared from './shared';

/** Measuring a limb starts from a design of its own, so it needs nothing another journey built. */
export const forearm: Journey = {
  id: 'forearm',
  title: 'A forearm measured for something worn',
  steps: [shared.measureArm('forearm'), shared.measurePhotos('forearm'), shared.measureLive('forearm'), shared.forearmCuff('forearm')],
};

/** The bug this step guards: the panel once asked for these two figures to no significant figures, which threw, and the
 * page showed The 3D workspace could not start in place of the workspace. In US customary the springs check's sentence
 * once kept the lever in millimetres beside the figure in inches, and the figures kept their forces in newtons beside
 * sentences in pounds-force; each is asked to read as the other does. The wearer's stiffness and grip fields once took
 * newtons there too, and the hand assist proposal's values and edit form once showed and took N·m and N; they are asked
 * to take and show lbf·in and lbf, keeping the numbers stored, and to name each spring in lbf as the arm panel does,
 * where they once named it in newtons, keeping the spring. The checks then read such a figure back rounded in newtons
 * before it was converted, 1 lbf as 0.989 lbf; they are asked to read it back as typed. */
const handFigures: Step = {
  id: 'forearm.hand-figures',
  title: 'A sample arm whose forearm cuff is accepted shows the hand assist’s figures in the Measure arm panel, the cable’s lever over a knuckle and the cable taken up in whole millimetres, the lever as the springs check gives it, in inches too in US customary, the forces in pounds-force as the checks give them, the wearer’s stiffness and grip shown and typed in lbf·in and lbf, read back as typed in the checks, and kept through a change back to metric, then shown and typed in lbf·in and lbf in the hand assist proposal’s values and edit form, its springs named in lbf there as in the arm panel and the one picked kept, and the workspace stays',
  run: async (context) => {
    const { page, expect } = context;
    await shared.openWorkspace(context);
    const dialog = await shared.newDesign(context);
    await dialog.getByRole('button', { name: 'Try with a sample arm' }).click();
    await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: 'Start with an average man’s arm' }).click();
    const photos = page.getByRole('dialog', { name: 'Measure from photos' });
    await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 60_000 });
    const next = photos.getByRole('button', { name: 'Next' });
    await next.click();
    await next.click();
    await photos.getByRole('button', { name: 'Fill the table' }).click();
    const panel = page.getByRole('complementary', { name: 'Measure' });
    await panel.getByRole('button', { name: 'Go to the forearm cuff' }).click();
    await panel.getByRole('button', { name: 'Propose forearm cuff' }).click();
    for (const no of await panel.getByRole('radio', { name: 'No' }).all()) await no.check();
    await panel.getByRole('button', { name: 'Propose cuff' }).click();
    const queue = page.getByRole('complementary', { name: 'Proposals' });
    for (const title of ['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU']) {
      await queue.getByRole('article', { name: title }).getByRole('button', { name: 'Accept' }).click();
    }

    await shared.ribbonTab(page, 'Assembly');
    await shared.documentCommand(page, 'Measure arm').click();
    const hand = panel.getByRole('region', { name: 'Hand assist' });
    await hand.getByRole('button', { name: /^Use the sample arm’s hand, / }).click();
    await hand.getByRole('button', { name: 'Open the cuff along the palm side' }).click();
    const figure = (term: string) => hand.getByRole('term').filter({ hasText: term }).locator('xpath=following-sibling::dd');
    const lever = figure('Cable’s lever over a knuckle');
    await expect(lever).toHaveText(/^\d+ mm straight, \d+ mm or more as it closes$/);
    await expect(figure('Cable taken up opening')).toHaveText(/^\d+ mm to \d+ mm$/);
    const [, straight, closing] = /^(\d+) mm straight, (\d+) mm or more as it closes$/.exec((await lever.textContent())!)!;
    const springs = hand.getByRole('listitem').filter({ hasText: 'Springs open the hand' });
    await expect(springs).toContainText(`with a lever of ${straight} mm or more with the finger straight, and ${closing} mm or more as it closes`);

    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'US customary' });
    const inches = /^([\d.]+) in straight, ([\d.]+) in or more as it closes$/;
    await expect(lever).toHaveText(inches);
    const [, straightIn, closingIn] = inches.exec((await lever.textContent())!)!;
    await expect(springs).toContainText(`with a lever of ${straightIn} in or more with the finger straight, and ${closingIn} in or more as it closes`);
    // 200 g on a finger, the limit its pull at rest is held to, is 0.441 lbf.
    const atRest = hand.getByRole('listitem').filter({ hasText: 'Pull on a finger at rest' });
    await expect(atRest).toContainText('against 0.441 lbf (7.05 oz)');
    // Each force beside the checks reads in pounds-force, the same figure as its check's sentence gives.
    const pounds = async (term: string, shape: RegExp) => {
      const shown = hand.getByRole('term').filter({ hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd');
      await expect(shown).toHaveText(shape);
      return shape.exec((await shown.textContent())!)!.slice(1);
    };
    const [spring] = await pounds('Spring', /^([\d.]+) lbf constant-force spring, about \d+ months$/);
    const [spare] = await pounds('Springs opening the hand', /^([\d.]+) lbf to spare$/);
    await expect(springs).toContainText(`Each ${spring} lbf spring opens its finger by itself, with at least ${spare} lbf to spare`);
    const [close, grip] = await pounds('Grip to close the hand', /^up to ([\d.]+) lbf at a middle ring, against ([\d.]+) lbf$/);
    const effort = hand.getByRole('listitem').filter({ hasText: 'Effort to close the hand' });
    await expect(effort).toContainText(`takes up to ${close} lbf at a middle ring`);
    await expect(effort).toContainText(`against the ${grip} lbf the wearer can grip`);
    const [rest] = await pounds('Finger force at rest', /^([\d.]+) lbf, against 0\.441 lbf$/);
    await expect(atRest).toContainText(`with up to ${rest} lbf all the time it is worn`);
    const armSprings = hand.getByRole('combobox', { name: 'Spring on each cable' }).getByRole('option');
    await expect(armSprings.filter({ hasText: `${spring} lbf constant-force spring` })).toHaveCount(1);
    const springNames = await armSprings.allTextContents();
    // The wearer's figures are shown in lbf·in and lbf, and a grip typed in lbf is kept in newtons: the starting 0.03 N·m
    // is 0.265522 lbf·in, 3 N is 0.674427 lbf, and 1 lbf is 4.44822 N.
    const figures = hand.getByRole('group', { name: 'The wearer’s figures' });
    await expect(figures.getByRole('textbox', { name: 'Finger stiffness at each knuckle (lbf·in)' })).toHaveValue('0.265522');
    await expect(figures.getByRole('textbox', { name: 'Grip at a middle ring (lbf)' })).toHaveValue('0.674427');
    await figures.getByRole('textbox', { name: 'Grip at a middle ring (lbf)' }).fill('1');
    await pounds('Grip to close the hand', /^up to ([\d.]+) lbf at a middle ring, against 1 lbf$/);
    // The checks read it back as typed too, and a stiffness typed in lbf·in, which is put back as it was shown: the
    // starting stiffness's own sentence says it is again.
    await expect(effort).toContainText('against the 1 lbf the wearer can grip');
    const stiffness = figures.getByRole('textbox', { name: 'Finger stiffness at each knuckle (lbf·in)' });
    await stiffness.fill('0.5');
    await expect(springs).toContainText('Your figure for a finger’s stiffness at its knuckle, 0.5 lbf·in with the wrist level.');
    await stiffness.fill('0.265522');
    await expect(springs).toContainText('A finger’s stiffness at its knuckle starts at 0.266 lbf·in with the wrist level');
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'Metric' });
    await expect(figures.getByRole('textbox', { name: 'Grip at a middle ring (N)' })).toHaveValue('4.44822');

    // Proposed in US customary, the hand assist's values and its edit form read the same figures in lbf·in and lbf, and
    // 2 lbf typed in the form is 8.89644 N.
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'US customary' });
    await hand.getByRole('button', { name: 'Propose hand assist' }).click();
    const rings = page.getByRole('complementary', { name: 'Proposals' }).getByRole('article', { name: 'Finger rings', exact: true });
    // Each value is followed by where it came from: here, the figures typed in the panel.
    const proposed = (term: string) => rings.getByRole('term').filter({ hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd');
    await expect(proposed('Finger stiffness at each knuckle')).toHaveText(/^0\.265522 lbf·in\s*You set$/);
    await expect(proposed('Wearer’s grip at a middle ring')).toHaveText(/^1 lbf\s*You set$/);
    await rings.getByRole('button', { name: 'Edit' }).click();
    await expect(rings.getByRole('textbox', { name: 'Finger stiffness at each knuckle (lbf·in)' })).toHaveValue('0.265522');
    await rings.getByRole('textbox', { name: 'Wearer’s grip at a middle ring (lbf)' }).fill('2');
    // The proposal names each spring as the arm panel's list does, in lbf, and the lightest picked there is the library's
    // 0.89 N spring in metric.
    const springList = rings.getByRole('combobox', { name: 'Spring', exact: true });
    await expect(springList.getByRole('option')).toHaveText(springNames);
    await springList.selectOption({ label: '0.2 lbf constant-force spring' });
    await rings.getByRole('button', { name: 'Update proposal' }).click();
    await expect(proposed('Wearer’s grip at a middle ring')).toHaveText(/^2 lbf\s*You set$/);
    await expect(proposed('Spring')).toHaveText(/^0\.2 lbf constant-force spring\s*You set$/);
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'Metric' });
    await expect(proposed('Wearer’s grip at a middle ring')).toHaveText(/^8\.89644 N\s*You set$/);
    await expect(proposed('Spring')).toHaveText(/^0\.89 N constant-force spring\s*You set$/);
    await expect(proposed('Finger stiffness at each knuckle')).toHaveText(/^0\.03 N·m\s*You set$/);
    await expect(page.getByRole('main', { name: /3D workspace/ })).toBeVisible();
  },
};

/** The demo with no arm to hand. Its photos are drawn and then taken live at the pace of a person reading, so it has a clock of its own. */
export const forearmSample: Journey = {
  id: 'forearm-sample',
  title: 'A sample forearm tried from its photos to its cuff and the hand assist’s figures',
  steps: [shared.sampleArm('forearm'), handFigures],
};
