import type { Locator } from '@playwright/test';
import type { Journey, Step, StepContext } from '../gate/types';
import { clickLimb, openPicker, start } from './suit-standard';

/* The suit in use. Source: the ask that the suit be usable for one arm, two arms, legs and the whole body, each with a
 * stop its wearer can reach, one monitor and one alert list (docs/suit-standard.md, "The suit in use"). */

const card = (page: StepContext['page']) => page.getByRole('region', { name: 'Suit in use' });
const canvas = (page: StepContext['page']) => page.locator('canvas[data-hips-shown="wearer"]');
const action = (bar: Locator, name: string) => bar.getByRole('group', { name: 'The suit' }).getByRole('button', { name, exact: true });
const stops = (bar: Locator) => bar.getByRole('region', { name: 'Where the stops are' }).getByRole('listitem');
const said = (bar: Locator) => bar.locator('.in-use-said');
const row = (bar: Locator, name: string) => bar.getByRole('term').filter({ hasText: name }).locator('xpath=following-sibling::dd[1]');

/** The card opened from the ribbon, in place of the suit standard's panel. */
async function openInUse({ page, expect }: StepContext): Promise<Locator> {
  await page.getByRole('button', { name: 'Suit in use', exact: true }).click();
  const bar = card(page);
  await expect(bar).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Suit standard' })).toHaveCount(0);
  await expect(page.locator('#viewport-instructions')).toContainText('The suit in use on the simulated wearer · nothing is saved');
  return bar;
}

interface Moment { frameS: number; deg: number; phase: string }

/** Starts reading the card's figures at each change, timed by the frame they were worked out for: they reach the page a
 * tenth of a second and more after that frame on a busy computer. What it gives stops reading and returns the readings. */
async function watchArms(bar: Locator): Promise<() => Promise<Moment[]>> {
  await bar.evaluate(element => {
    const seen: Moment[] = [];
    let frameS = performance.now() / 1000, watching = true;
    requestAnimationFrame(function frame(time) {
      frameS = time / 1000;
      if (watching) requestAnimationFrame(frame);
    });
    const read = () => seen.push({ frameS, deg: Number(element.getAttribute('data-shoulder-deg')), phase: element.getAttribute('data-phase')! });
    read();
    const watch = new MutationObserver(read);
    watch.observe(element, { attributes: true, attributeFilter: ['data-shoulder-deg', 'data-phase'] });
    Object.assign(window, { suitWatched: { seen, stop: () => { watching = false; watch.disconnect(); } } });
  });
  return () => bar.page().evaluate(() => {
    const { seen, stop } = (window as unknown as { suitWatched: { seen: Moment[]; stop: () => void } }).suitWatched;
    stop();
    return seen;
  });
}

const wholeBody: Step = {
  id: 'suit-in-use.whole-body',
  title: 'A whole-body suit in use: five stops listed and the four on the body numbered, the wearer’s chin pad stopping every arm, held 2 s and lowered no faster than 10° a second, the wearer with no free hand refused the reset, a helper restarting in two steps, a fall stopping the arms and calling the helper, the repair a helper may not record and a technician does, and the clinician’s overview and sign-off, all in one list and one log',
  run: async (context) => {
    const { page, expect } = context;
    const dialog = await openPicker(context);
    await dialog.getByRole('button', { name: 'Whole body' }).click();
    await start(context, dialog, 'middling', 'Whole body suit');
    const bar = await openInUse(context);

    // What is worn decides the stops: both arms in modules, so the chin pad first, and the pull-tabs for the cords.
    await expect(stops(bar).locator('b')).toHaveText(['Chin pad at the collar', 'Belt button', 'Push against an arm for 2 s', 'Stop in the app', 'Pull-tabs on the cords']);
    await expect(canvas(page)).toHaveAttribute('data-hips-marks', '1:stop 2:stop 3:stop 5:stop');
    await expect(canvas(page)).toHaveAttribute('data-hips-light', 'green');
    await expect(bar).toHaveAttribute('data-phase', 'still');
    await expect(bar).toHaveAttribute('data-shoulder-deg', '90');
    await expect(row(bar, 'Battery')).toHaveText('Battery pack, low on the back panel');
    await expect(bar.getByRole('note')).toContainText('The chin pad as tried does not pass check 7');
    await page.screenshot({ path: context.outputPath('suit-in-use-whole-body-helping.png') });

    // The wearer's own stop, with no hand.
    const arms = await watchArms(bar);
    await action(bar, 'Press the stop').click();
    await expect(bar).toHaveAttribute('data-stopped-by', 'chin-pad');
    await expect(bar.locator('.suit-in-use-stopped')).toHaveText('Stopped by the chin pad at the collar.');
    await expect(canvas(page)).toHaveAttribute('data-hips-light', 'red');
    await expect(bar).toHaveAttribute('data-phase', 'down', { timeout: 30_000 });
    const seen = await arms();
    await page.screenshot({ path: context.outputPath('suit-in-use-whole-body-stopped.png') });
    const holding = seen.filter(moment => moment.phase === 'holding'), lowering = seen.filter(moment => moment.phase === 'lowering');
    expect(holding.length, 'the arms are held first').toBeGreaterThan(0);
    expect(holding.every(moment => moment.deg === 90), 'held where they were').toBe(true);
    const heldS = lowering[0]!.frameS - holding[0]!.frameS;
    expect(heldS, 'held about 2 s before they start down, less the wait for the first frame that shows the hold').toBeGreaterThan(1.5);
    expect(heldS).toBeLessThan(3);
    expect(lowering.length, 'then they lower').toBeGreaterThan(5);
    // 10° a second over every stretch of a second or more, the 2° allowing the angle rounded to a degree at either end
    // and a frame's time up to a tenth of a second from the one its figures were worked out for.
    let fastest = 0;
    for (const [i, from] of lowering.entries()) for (const to of lowering.slice(i + 1)) {
      const s = to.frameS - from.frameS;
      if (s >= 1) fastest = Math.max(fastest, (from.deg - to.deg - 2) / s);
    }
    expect(fastest, 'no faster than 10° a second').toBeLessThanOrEqual(10);
    expect(lowering.at(-1)!.frameS - lowering[0]!.frameS, '90° at 10° a second takes 9 s').toBeGreaterThan(8);
    await expect(bar).toHaveAttribute('data-shoulder-deg', '0');

    // Two steps back, and not by the wearer, whose hands are both in modules.
    await action(bar, 'Reset stop').click();
    await expect(said(bar)).toHaveAttribute('data-outcome', 'refused');
    await expect(said(bar)).toContainText('with both arms in modules the wearer has no hand for it');
    await bar.getByRole('button', { name: 'Helper' }).click();
    await action(bar, 'Restart').click();
    await expect(said(bar)).toContainText('Reset the stop first');
    await action(bar, 'Reset stop').click();
    await expect(bar).toHaveAttribute('data-stopped-by', 'chin-pad');
    await action(bar, 'Restart').click();
    await expect(said(bar)).toHaveText('Restarted: the arms help again from the sides.');
    await expect(bar).not.toHaveAttribute('data-stopped-by');
    await expect(canvas(page)).toHaveAttribute('data-hips-light', 'green');

    // One alert list for the arms, the legs and the core; a fall is the legs' alert, and it stops the arms.
    await action(bar, 'Make a fault').click();
    const which = bar.getByRole('combobox', { name: /^Which alert happens/ });
    await expect(which.locator('option')).toHaveCount(37);
    await which.selectOption({ label: 'A fall' });
    await bar.getByRole('button', { name: 'Make it happen' }).click();
    await expect(bar).toHaveAttribute('data-open-alerts', 'fall');
    await expect(bar).toHaveAttribute('data-stopped-by', 'alert');
    await expect(bar.locator('.suit-in-use-stopped')).toHaveText('Stopped by an alert: a fall.');
    await expect(row(bar, 'Light, buzzer')).toHaveText('Red, flashing; 10 buzzes');
    const alert = bar.getByRole('region', { name: 'Alerts' }).locator('.in-use-faults [data-alert="fall"]');
    await expect(alert).toContainText('Leg modules · from HU-2');
    await expect(alert).toContainText('Go to the wearer. The arms stop and lower.');
    await expect(alert.getByRole('button', { name: 'Record the repair' })).toHaveCount(0);
    await expect(bar).toHaveAttribute('data-phase', 'down', { timeout: 10_000 });
    await action(bar, 'Reset stop').click();
    await action(bar, 'Restart').click();
    await expect(said(bar)).toHaveText('Put right first: a fall.');
    await bar.getByRole('button', { name: 'Technician' }).click();
    await alert.getByRole('button', { name: 'Record the repair' }).click();
    await expect(bar).toHaveAttribute('data-open-alerts', '');
    await action(bar, 'Restart').click();
    await expect(bar).not.toHaveAttribute('data-stopped-by');

    // The clinician looks over the one log.
    await bar.getByRole('button', { name: 'Clinician' }).click();
    const overview = bar.getByRole('region', { name: 'Overview' });
    await expect(overview.getByRole('list', { name: 'Alerts this session' }).getByRole('listitem')).toHaveText(/^A fall, at \d+ s, cleared at \d+ s$/);
    await expect(overview.getByRole('list', { name: 'Repairs' }).getByRole('listitem')).toHaveCount(1);
    await overview.getByRole('button', { name: 'Sign off the fit' }).click();
    await expect(said(bar)).toHaveText('Fit signed off.');
    await bar.getByText(/^Log, \d+ lines$/).click();
    await expect(bar.locator('.in-use-log li[data-outcome="refused"]')).toHaveCount(3);
    await page.screenshot({ path: context.outputPath('suit-in-use-whole-body-clinician.png') });
  },
};

const oneArm: Step = {
  id: 'suit-in-use.one-arm',
  title: 'A left arm suit in use: the belt button by the free hand, pushing against the arm for 2 s read as a stall that stops it, the wearer resetting and restarting with the free hand, lifting, pressing the belt button, and a helper stopping in the app',
  run: async (context) => {
    const { page, expect } = context;
    const dialog = await openPicker(context);
    await clickLimb(context, dialog, 'arm-left');
    await start(context, dialog, 'small', 'Left arm suit');
    const bar = await openInUse(context);
    await expect(stops(bar).locator('b')).toHaveText(['Belt button, placed toward the free hand', 'Push against an arm for 2 s', 'Stop in the app']);
    await expect(canvas(page)).toHaveAttribute('data-hips-marks', '1:stop 2:stop');
    await expect(bar.getByRole('note')).toHaveCount(0);

    // Pushing against the arm: nothing stops at once; after the stall time the controller stops it.
    await stops(bar).nth(1).getByRole('button', { name: /^Push/ }).click();
    await expect(row(bar, 'The arm')).toContainText('Pushed against for');
    await expect(bar).not.toHaveAttribute('data-stopped-by');
    await expect(bar).toHaveAttribute('data-stopped-by', 'push-arm', { timeout: 5_000 });
    await expect(bar.locator('.suit-in-use-stopped')).toHaveText('Stopped by pushing against an arm.');
    await expect(bar).toHaveAttribute('data-phase', 'down', { timeout: 20_000 });

    // One hand is free, so the wearer resets and restarts.
    await action(bar, 'Reset stop').click();
    await action(bar, 'Restart').click();
    await expect(said(bar)).toHaveText('Restarted: the arms help again from the sides.');
    await action(bar, 'Lift').click();
    await expect(bar).toHaveAttribute('data-shoulder-deg', '90', { timeout: 10_000 });
    await expect(bar).toHaveAttribute('data-phase', 'still');
    await action(bar, 'Press the stop').click();
    await expect(bar).toHaveAttribute('data-stopped-by', 'belt-button');
    await page.screenshot({ path: context.outputPath('suit-in-use-one-arm-stopped.png') });
    // The chin pad is no part of this suit, and the belt button is not a clinician's.
    await bar.getByRole('button', { name: 'Clinician' }).click();
    await stops(bar).nth(0).getByRole('button', { name: /^Press it/ }).click();
    await expect(said(bar)).toHaveAttribute('data-outcome', 'refused');
    await expect(said(bar)).toHaveText('The clinician does not stop with the belt button.');
  },
};

const legs: Step = {
  id: 'suit-in-use.legs',
  title: 'A two-leg suit in use: nothing powered, so no stop button, the pull-tabs the one way to let the cords go, the monitor on its coin cell, a tab pulled raising a service alert that hooking the cords back on closes, and standing up counted',
  run: async (context) => {
    const { page, expect } = context;
    const dialog = await openPicker(context);
    await dialog.getByRole('button', { name: 'Two legs' }).click();
    await start(context, dialog, 'large', 'Both legs suit');
    const bar = await openInUse(context);
    await expect(bar).toHaveAttribute('data-phase', 'unpowered');
    await expect(stops(bar).locator('b')).toHaveText(['Pull-tabs on the cords']);
    await expect(canvas(page)).toHaveAttribute('data-hips-marks', '1:stop');
    await expect(bar.getByRole('region', { name: 'Where the stops are' })).toContainText('No motor anywhere in this suit, so nothing needs a stop button.');
    await expect(bar.getByRole('group', { name: 'The suit' }).getByRole('button')).toHaveText(['Stand up', 'Pull the tabs', 'Slide to Steady', 'Hook back on', 'Take it off', 'Put it back on', 'Make a fault']);
    await expect(row(bar, 'Battery')).toHaveText('The monitor’s coin cell');
    await expect(row(bar, 'The legs')).toHaveText('Cords loose, the slides at Rise; nothing powered');
    await page.screenshot({ path: context.outputPath('suit-in-use-legs.png') });

    await action(bar, 'Stand up').click();
    await expect(said(bar)).toHaveText('Stood up: the cords pull as the wearer leans to stand, and go loose upright.');
    await action(bar, 'Pull the tabs').click();
    await expect(bar).toHaveAttribute('data-cords', 'let-go');
    await expect(bar).toHaveAttribute('data-open-alerts', 'let-go');
    await expect(canvas(page)).toHaveAttribute('data-hips-light', 'yellow');
    await action(bar, 'Hook back on').click();
    await expect(bar).toHaveAttribute('data-cords', 'rise');
    await expect(bar).toHaveAttribute('data-open-alerts', '');
    await expect(canvas(page)).toHaveAttribute('data-hips-light', 'green');
    // Closing the card brings the design's own view back.
    await bar.getByRole('button', { name: 'Close the suit in use' }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator('canvas[data-hips-shown]')).toHaveCount(0);
  },
};

export const suitInUseJourney: Journey = {
  id: 'suit-in-use',
  title: 'The suit in use: a whole-body suit stopped by the chin pad and restarted by a helper, a one-arm suit stopped by a push and by the belt button, and a two-leg suit with no stop button',
  steps: [wholeBody, oneArm, legs],
};
