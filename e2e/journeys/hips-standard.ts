import type { Locator } from '@playwright/test';
import type { Journey, Step, StepContext } from '../gate/types';
import { newDesign, openWorkspace } from './shared';

/** Every check of the hip assist standard, from the wearer's body to putting the suit on. */
const CHECKS = 49;
/** A suit on one leg has one more: the leg with no cord carries its own share. */
const ONE_LEG_CHECKS = CHECKS + 1;
const CODE = /^HU2-[0-9A-F]{4}-[0-9A-F]{4}$/;
/** The most a cord pulls standing up, N, and where its harness link opens. */
const PULL_CAP_N = 160, BREAK_N = 180;
/** A band round the waist is tolerated all day at this, kPa (Lee et al. 2020): no strap presses more seated upright. */
const ALL_DAY_KPA = 4.2;

/** The person's hips and legs picked on the body outline, at a standing height, and the hip assist standard opened on the
 * simulated wearer nearest it. A pick without the hip offers no standard. Picked from the list, no leg is named and the legs
 * start as both; picked on the figure's right leg, the right leg is named. Either way the suit is worn on both legs, so the
 * design it starts is named for both. */
async function startWearer(context: StepContext, heightCm: number, by: 'list' | 'figure' = 'list'): Promise<{ panel: Locator; tablet: Locator }> {
  const { page, expect } = context;
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  const pick = async (region: string) => {
    if (by === 'list') return dialog.getByRole('button', { name: region, exact: true }).click();
    // The thigh is drawn as an upright stroked line, whose box has no width, which Playwright takes as not visible: the
    // pointer clicks the middle of the part instead, where it is drawn.
    const part = dialog.locator(`.body-part[data-region="${region.toLowerCase()}"][data-side="right"]`);
    const { x, y } = await part.evaluate(element => { const box = element.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; });
    await page.mouse.click(x, y);
    await expect(dialog.getByRole('button', { name: region, exact: true })).toHaveAttribute('aria-pressed', 'true');
  };
  for (const region of ['Thigh', 'Knee']) await pick(region);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('button', { name: /^Start designing for the/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Try a simulated wearer' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Back to the body' }).click();
  await pick('Hip');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog).toContainText('Or try the hip assist standard on a lifelike simulated wearer');
  const legs = dialog.getByRole('group', { name: 'Which legs?' });
  if (by === 'list') {
    await expect(dialog.getByRole('heading', { level: 3 })).toHaveText('Both-side hip, thigh and knee');
    await expect(legs.getByRole('radio', { name: 'Both' })).toBeChecked();
    await expect(dialog).not.toContainText('Trying it starts a design for both legs');
  } else {
    await expect(dialog.getByRole('heading', { level: 3 })).toHaveText('Right hip, thigh and knee');
    await expect(legs.getByRole('radio', { name: 'Right' })).toBeChecked();
    // The suit follows the leg named; these steps work it on both, so both is chosen.
    await expect(dialog).toContainText('an elastic suit worn on the right leg');
    await legs.getByRole('radio', { name: 'Both' }).check();
  }
  await dialog.getByRole('spinbutton', { name: 'Standing height' }).fill(String(heightCm));
  await dialog.getByRole('button', { name: 'Try a simulated wearer' }).click();

  const panel = page.getByRole('complementary', { name: 'Hip assist standard' });
  await expect(panel.getByText(CODE)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue('Both-side hip, thigh and knee');
  await expect(panel.getByText('Both-side hip, thigh and knee', { exact: true })).toBeVisible();
  // The lifelike body is drawn once its skin has loaded.
  await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1, { timeout: 30_000 });
  const tablet = page.getByRole('region', { name: 'Overseer’s tablet' });
  await expect(tablet).toBeVisible();
  return { panel, tablet };
}

const step = (panel: Locator, number: number) => panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const check = (panel: Locator, list: string, label: string) => panel.getByRole('list', { name: list }).getByRole('listitem').filter({ hasText: label });
const time = (tablet: Locator) => tablet.getByRole('slider', { name: 'Scenario time' });
const scenario = (tablet: Locator) => tablet.getByRole('combobox', { name: 'Scenario' });
/** Each cord's state and pull and the wearer's own effort, as the tablet reads them now. */
async function reading(tablet: Locator): Promise<{ left: string; right: string; strength: string }> {
  const values = await tablet.getByRole('definition').allTextContents();
  return { left: values[0]!, right: values[1]!, strength: values[2]! };
}
const newtons = (text: string) => Number(/(\d+) N$/.exec(text)?.[1]);
const percents = (text: string) => [...text.matchAll(/(\d+)%/g)].map(match => Number(match[1]));
/** The end of the scenario playing: the slider at its last value. */
async function toEnd(tablet: Locator): Promise<void> {
  const slider = time(tablet);
  await slider.fill(await slider.getAttribute('max') ?? '0');
}

const middling: Step = {
  id: 'hips-standard.middling',
  title: 'The middling simulated wearer taken through the hip assist standard: the elastic suit worn on the lifelike body seated with its flesh pressed onto the seat, out of the way of the seat, table and armrests, every strap under 4.2 kPa sitting upright hooked on, loose for walking, standing up by the natural technique within their strength under 160 N a cord, a knee caught in Steady, the tabs, Steady slide and hooking on from the overseer’s tablet, a cord breaking until its repair is signed off, a fall, putting it on seated, and every check passing',
  run: async (context) => {
    const { page, expect, memory } = context;
    const { panel, tablet } = await startWearer(context, 175);
    await expect(panel.getByRole('combobox', { name: 'Simulated wearer' })).toHaveValue('middling');
    await expect(tablet).toContainText('No motor: elastic cords');
    // Seated with the feet drawn back, the cords are already stretched a little.
    await expect(scenario(tablet)).toHaveValue('stand-up');
    const seated = await reading(tablet);
    expect(seated.left).toMatch(/^Pulling, \d+ N$/);
    // The wearer's flesh lies on the seat: unpressed, the skin's deepest point would be more than 20 mm under the seat's
    // top, and no part of the skin drawn is.
    const view = page.locator('canvas[data-hips-shown="wearer"]');
    expect(Number(await view.getAttribute('data-hips-seat-press'))).toBeGreaterThan(20);
    await expect(view).toHaveAttribute('data-hips-in-seat', '0.0');
    await page.screenshot({ path: context.outputPath('hips-worn-seated.png') });

    // Out of the way: the seat, a table, a chair's arms, and light.
    await step(panel, 2).click();
    const fitting = 'Checks of the fitting, out of the way';
    for (const label of ['Nothing under the seat', 'Fits under a table', 'Fits between a chair’s arms', 'Light']) await expect(check(panel, fitting, label)).toContainText('Pass');
    await expect(panel).toContainText('Where each piece sits, out of the way');
    // Sitting upright with the cords hooked on, every strap presses under what is worn all day, so the wearer sits a while
    // hooked on with no tab to pull.
    for (const label of ['Hip belt: sitting hooked on', 'Thigh cuffs: sitting hooked on', 'Shank cuffs: sitting hooked on']) {
      await expect(check(panel, fitting, label)).toContainText('Pass');
      await expect(check(panel, fitting, label)).toContainText(`within the ${ALL_DAY_KPA} kPa worn all day`);
    }
    await expect(panel.getByRole('definition').filter({ hasText: new RegExp(`^As long as the wearer likes, seated upright: no waist or leg strap presses over ${ALL_DAY_KPA} kPa; leaning to a table they press up to \\d\\.\\d kPa, so the wearer pulls the tabs first$`) })).toBeVisible();
    // Leaning to a table the cords pull about twice as hard: the claim is for sitting upright, and the table is shown.
    await expect(panel.getByRole('row', { name: /^Thigh cuffs/ }).filter({ hasText: 'kPa' }).last()).toContainText(/\d\.\d kPa$/);
    await expect(panel.getByRole('columnheader', { name: 'Leaning to a table: pressure' })).toBeVisible();
    await page.screenshot({ path: context.outputPath('hips-fitting.png') });

    // Walking leaves the cords loose.
    await step(panel, 3).click();
    await expect(check(panel, 'Checks of cords and bands', 'Walking leaves the cords loose')).toContainText('Pass');
    await expect(panel.getByRole('row', { name: /^Walking, the deepest step/ })).toContainText('5 N');
    // Seated upright only the first band pulls, what the tablet read seated; the second band's tether is just taut there,
    // and both together pull their most at the deepest lean.
    await expect(panel.getByRole('definition').filter({ hasText: /^\d+ latex tubes, \d+ mm at rest, \d+ N\/m, taut from \d+\.\d cm: seated upright$/ })).toBeVisible();
    expect(newtons((await panel.getByRole('row', { name: /^Sitting upright, the feet drawn back/ }).textContent())!)).toBe(newtons(seated.left));
    await expect(panel.getByRole('row', { name: /^The deepest lean standing up or sitting down/ })).toContainText(`${PULL_CAP_N} N`);

    // The natural technique, chosen from the techniques tried, with the phases and the muscles that lead each.
    await step(panel, 4).click();
    await expect(panel.getByRole('table', { name: /^The techniques tried/ })).toContainText('(chosen)');
    await expect(panel.getByRole('table', { name: /^The phases of standing up/ })).toContainText('The hips leave the seat');
    const without = await panel.getByRole('row', { name: /^Standing up, without the suit/ }).textContent();
    expect(Math.max(...percents(without!)), 'without the suit the wearer is past their strength').toBeGreaterThan(100);
    await expect(check(panel, 'Checks of standing up the natural way', 'The wearer stands up by themselves')).toContainText('Pass');
    // Standing up on the wearer, read from the tablet as it goes: the cords pull most as the hips leave the seat, never
    // past 160 N, and the wearer stays within their own strength.
    await panel.getByRole('button', { name: 'Show the technique' }).click();
    let most = 0, effort = 0;
    for (let t = 0.5; t <= 4.5; t += 0.25) {
      // The reading of the moment before is taken off the view, so that only this moment's drawing can give the next.
      await view.evaluate(canvas => canvas.removeAttribute('data-hips-in-seat'));
      await time(tablet).fill(t.toFixed(2));
      const now = await reading(tablet);
      most = Math.max(most, newtons(now.left), newtons(now.right));
      effort = Math.max(effort, ...percents(now.strength));
      await expect(view, `no skin in the seat ${t} s into standing up`).toHaveAttribute('data-hips-in-seat', '0.0');
      if (Math.abs(t - 2) < 0.01) await page.screenshot({ path: context.outputPath('hips-rising.png') });
    }
    expect(most).toBeGreaterThan(0.8 * PULL_CAP_N);
    expect(most).toBeLessThanOrEqual(PULL_CAP_N);
    expect(effort).toBeGreaterThan(0);
    expect(effort, 'with the suit and the technique the wearer stays within their strength').toBeLessThan(100);
    await toEnd(tablet);
    await expect(tablet.getByRole('definition').first()).toHaveText(/^Loose, \d+ N$/);
    // Standing clear of the chair, the seat presses nothing.
    await expect(view).toHaveAttribute('data-hips-seat-press', '0.0');
    await page.screenshot({ path: context.outputPath('hips-standing.png') });

    // Steadying the legs: a knee giving way is caught in Steady, and the tablet calls the overseer; without the suit it is not.
    // Steady holds the knees, so the slides go back to Rise before walking.
    await step(panel, 5).click();
    await expect(panel).toContainText('Before walking, the slides go back to Rise');
    await expect(panel.getByRole('definition').filter({ hasText: /^Bends to \d+° and straightens$/ })).toBeVisible();
    await expect(check(panel, 'Checks of steadying the legs and falls', 'Steady catches a knee giving way')).toContainText('Pass');
    await panel.getByRole('button', { name: 'Show a knee giving way in Steady' }).click();
    await toEnd(tablet);
    await expect(tablet.getByRole('region', { name: 'Alerts' })).toContainText('Call: A knee gave way while standing.');
    await scenario(tablet).selectOption('knee-gives-bare');
    await toEnd(tablet);
    await expect(tablet).toContainText('No alerts.');
    await expect(tablet.getByRole('definition').first()).toHaveText('Not worn in this scenario');
    await page.screenshot({ path: context.outputPath('hips-knee-no-suit.png') });

    // Training, then standing up without the suit.
    await step(panel, 6).click();
    await expect(check(panel, 'Checks of training and weaning', 'After training, standing up without the suit')).toContainText('Pass');

    // Controls: the roles, and the presses on the tablet.
    await step(panel, 8).click();
    const roles = panel.getByRole('table', { name: 'Who sees and does what' });
    for (const role of ['Wearer', 'Overseer', 'Clinician', 'Technician']) await expect(roles.getByRole('rowheader', { name: role })).toBeVisible();
    await scenario(tablet).selectOption('stand-up');
    await time(tablet).fill('2');
    await tablet.getByRole('button', { name: 'Pull the tabs' }).click();
    await time(tablet).fill('2.3');
    let now = await reading(tablet);
    expect([now.left, now.right]).toEqual([expect.stringMatching(/^Let go, 0 N$/), expect.stringMatching(/^Let go, 0 N$/)]);
    await expect(tablet.getByRole('region', { name: 'Alerts' })).toContainText('The cords have been let go with the pull-tab.');
    // Part way up, the cords would pull: they cannot be hooked on.
    await tablet.getByRole('button', { name: 'Hook the cords on' }).click();
    await time(tablet).fill('2.6');
    await expect(tablet.getByRole('status')).toContainText('Not hooked on');
    // Sitting back with the legs stretched out, they hook on and are ready to stand.
    await scenario(tablet).selectOption('hook-on');
    await expect(tablet.getByRole('definition').first()).toHaveText(/^Let go, 0 N$/);
    await toEnd(tablet);
    now = await reading(tablet);
    expect(now.left).toMatch(/^Pulling, \d+ N$/);
    expect(newtons(now.left)).toBe(newtons(seated.left));
    // Standing still, the slide to Steady, and back to Rise to walk.
    await scenario(tablet).selectOption('stand-up');
    await toEnd(tablet);
    await tablet.getByRole('button', { name: 'Slide to Steady' }).click();
    await toEnd(tablet);
    await expect(tablet.getByRole('definition').first()).toHaveText(/^Steady, \d+ N$/);
    await tablet.getByRole('button', { name: 'Slide back to Rise' }).click();
    await toEnd(tablet);
    await expect(tablet.getByRole('definition').first()).toHaveText(/^Loose, \d+ N$/);

    // A cord breaks: the alert stays open, with who puts it right and how, until the repair is signed off.
    await panel.getByRole('button', { name: 'Show a fault drill' }).click();
    await expect(scenario(tablet)).toHaveValue('drill-cord-off');
    await toEnd(tablet);
    const alerts = tablet.getByRole('region', { name: 'Alerts' });
    await expect(alerts).toContainText('The left cord is carrying nothing');
    await expect(alerts).toContainText('Technician: Seat the rope back on its arcs');
    await page.screenshot({ path: context.outputPath('hips-cord-breaks.png') });
    // Each role makes only its own presses: the overseer cannot sign off a repair, a technician can.
    const pressedBy = tablet.getByRole('combobox', { name: 'Pressed by' });
    await expect(pressedBy).toHaveValue('Wearer');
    await pressedBy.selectOption('Overseer');
    await expect(tablet.getByRole('button', { name: 'Sign off the repair' })).toBeDisabled();
    await expect(tablet).toContainText('Only a technician signs off a repair.');
    await pressedBy.selectOption('Technician');
    await expect(tablet.getByRole('button', { name: 'Pull the tabs' })).toBeDisabled();
    await tablet.getByRole('button', { name: 'Sign off the repair' }).click();
    await expect(alerts).toContainText('signed off');
    await expect(alerts).not.toContainText('Technician: Seat the rope back on its arcs');
    await expect(tablet.getByRole('button', { name: 'Sign off the repair' })).toBeDisabled();

    // A fall calls the overseer.
    await scenario(tablet).selectOption('drill-fall-back');
    await toEnd(tablet);
    await expect(alerts).toContainText('Call: A fall');

    // Putting it on, seated, and hooking the cords on.
    await step(panel, 9).click();
    await expect(panel.getByRole('table', { name: 'Putting it on and taking it off' })).toContainText('Sit back with the legs stretched out');
    await expect(check(panel, 'Checks of putting it on', 'It goes on seated')).toContainText('Pass');

    await step(panel, 10).click();
    await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
    const tick = panel.getByRole('checkbox', { name: /^A clinician will fit it/ });
    await tick.check();
    await expect(tick).toBeChecked();
    await page.screenshot({ path: context.outputPath('hips-summary.png') });
    memory['hips-code-middling'] = (await panel.getByText(CODE).textContent())!;
  },
};

/** Each leg's own muscles' moments as the tablet reads them on the stairs, N·m a kilogram: the knee's and the hip's, each one
 * figure for both legs or the left's and the right's. */
const legsApart = (text: string) => /left \d+\.\d, right \d+\.\d/.test(text);
/** The cords' pulls while a stairs scenario plays, read every quarter second, and whether the two legs ever read apart. */
async function climb(tablet: Locator): Promise<{ most: number; apart: boolean }> {
  const end = Number(await time(tablet).getAttribute('max'));
  let most = 0, apart = false;
  for (let t = 0; t <= end; t += 0.25) {
    await time(tablet).fill(t.toFixed(2));
    const now = await reading(tablet);
    most = Math.max(most, newtons(now.left), newtons(now.right));
    apart ||= legsApart(now.strength);
  }
  return { most, apart };
}

/** How far the lowest skin of each drawn foot is above its step, as the view says it (`data-hips-soles`, mm, the left then
 * the right): the left foot a centimetre or more clear with the right on its step, and both on their steps. */
const IN_THE_AIR = /^\d{2,}\.\d 0\.0$/, ON_THE_STEPS = '0.0 0.0';

const stairs: Step = {
  id: 'hips-standard.stairs',
  title: 'The middling simulated wearer up and down a stair a foot to each step, each leg read apart on the overseer’s tablet, the cords under their links and no alert; the moments beside older adults’ on the same stair, and the same wearer with the left knee weaker standing up',
  run: async (context) => {
    const { page, expect } = context;
    const { panel, tablet } = await startWearer(context, 175);
    await step(panel, 7).click();
    const checks = 'Checks of stairs, and one knee weaker';
    for (const label of ['The stairs raise no alert', 'The links stay closed on the stairs']) await expect(check(panel, checks, label)).toContainText('Pass');
    // Each leg's most moments, set beside what older adults make on the same stair (Hood 2012).
    const moments = panel.getByRole('table', { name: /^Each leg’s most moment on the stairs/ });
    await expect(moments.getByRole('row', { name: /^Going up, older adults/ })).toContainText('1.14');
    for (const leg of ['left', 'right']) await expect(moments.getByRole('row', { name: new RegExp(`^Going up, the ${leg} leg`) })).toBeVisible();
    // With the left knee weaker the two knees use different shares of their own strength, and less weight on the left foot
    // eases the left knee and loads the right.
    const weak = panel.getByRole('table', { name: /^With the left knee at \d+% of the right’s strength/ });
    // A row's label may carry a share of its own, so its cells are its last four figures: each knee's, then each hip's.
    const cells = async (name: RegExp) => percents((await weak.getByRole('row', { name }).textContent())!).slice(-4);
    const [evenLeft, evenRight] = await cells(/^The weight even on both feet/);
    const [shiftedLeft, shiftedRight] = await cells(/of the weight on the left foot/);
    expect(evenLeft, 'the weaker knee uses more of its strength').toBeGreaterThan(evenRight!);
    expect(shiftedLeft).toBeLessThan(evenLeft!);
    expect(shiftedRight).toBeGreaterThan(evenRight!);
    await page.screenshot({ path: context.outputPath('hips-stairs-step.png') });

    // Up the stairs: the stair drawn under the wearer, each leg's muscles read apart, the cords under their links.
    await panel.getByRole('button', { name: 'Show going up the stairs' }).click();
    await expect(scenario(tablet)).toHaveValue('stairs-up');
    // There is no chair on the stairs, so no seat presses the wearer.
    await expect(page.locator('canvas[data-hips-shown="wearer"]')).not.toHaveAttribute('data-hips-seat-press');
    await expect(tablet.getByRole('term').nth(2)).toHaveText('Their own muscles');
    await time(tablet).fill('3');
    await page.screenshot({ path: context.outputPath('hips-stairs-up.png') });
    // The drawn foot bends at the ball, so its toes rest on the step instead of sinking into it: with the left foot in the
    // air the view reads its skin clear of its step, and as the left foot's push-off from the first step ends (2.82 s, the
    // heel 30° up) both feet read on their steps.
    const wearer = page.locator('canvas[data-hips-shown="wearer"]');
    await expect(wearer).toHaveAttribute('data-hips-soles', IN_THE_AIR);
    await time(tablet).fill('2.82');
    await expect(wearer).toHaveAttribute('data-hips-soles', ON_THE_STEPS);
    await page.screenshot({ path: context.outputPath('hips-stairs-push-off.png') });
    const up = await climb(tablet);
    expect(up.apart, 'the two legs read apart at some moment of the climb').toBe(true);
    expect(up.most).toBeLessThan(BREAK_N);
    await expect(tablet.getByRole('region', { name: 'Alerts' })).toContainText('No alerts.');

    // Down the stairs, the same.
    await scenario(tablet).selectOption('stairs-down');
    await time(tablet).fill('3');
    await page.screenshot({ path: context.outputPath('hips-stairs-down.png') });
    // The same as the first foot to go down lands toes first (1.92 s, its toes 20° down).
    await expect(wearer).toHaveAttribute('data-hips-soles', IN_THE_AIR);
    await time(tablet).fill('1.92');
    await expect(wearer).toHaveAttribute('data-hips-soles', ON_THE_STEPS);
    await page.screenshot({ path: context.outputPath('hips-stairs-landing.png') });
    const down = await climb(tablet);
    expect(down.apart).toBe(true);
    expect(down.most).toBeLessThan(BREAK_N);
    await expect(tablet.getByRole('region', { name: 'Alerts' })).toContainText('No alerts.');
  },
};

const sizes: Step = {
  id: 'hips-standard.sizes',
  title: 'Started on the figure\'s right leg, the start says its suit is worn on that leg, and with both legs chosen the design is named for both; the small and the large simulated wearer each get a design of their own that passes every check, and choosing the small wearer again shows its design',
  run: async (context) => {
    const { page, expect, memory } = context;
    const { panel } = await startWearer(context, 155, 'figure');
    const wearer = panel.getByRole('combobox', { name: 'Simulated wearer' });
    await expect(wearer).toHaveValue('small');
    const codeOf = async () => (await panel.getByText(CODE).textContent())!;
    const small = await codeOf();
    await page.screenshot({ path: context.outputPath('hips-worn-small.png') });
    await step(panel, 10).click();
    await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);

    await step(panel, 1).click();
    await wearer.selectOption('large');
    await expect(panel.getByText(CODE)).not.toHaveText(small, { timeout: 30_000 });
    const large = await codeOf();
    await step(panel, 10).click();
    await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
    await page.screenshot({ path: context.outputPath('hips-worn-large.png') });

    await step(panel, 1).click();
    await wearer.selectOption('small');
    await expect(panel.getByText(CODE)).toHaveText(small);
    const codes = [small, large, memory['hips-code-middling']].filter(Boolean);
    expect(new Set(codes).size, 'three wearers, three designs').toBe(codes.length);
  },
};

/** A design for an arm and the hips, as a person starts one: sample arm 12 as the left arm, drawn, with the arm assist
 * standard open on what the arm can lift. */
async function armAndHips(context: StepContext): Promise<Locator> {
  const { page, expect } = context;
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers', 'Hip', 'Thigh']) await dialog.getByRole('button', { name: region, exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('group', { name: 'Which arms?' }).getByRole('radio', { name: 'Left' }).check();
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: /^Sample arm 12:/ }).click();
  const arm = page.getByRole('complementary', { name: 'Arm assist standard' });
  await arm.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
  await expect(arm.getByRole('heading', { level: 3 })).toHaveText('What the arm can lift');
  return arm;
}

const withArm: Step = {
  id: 'hips-standard.with-arm',
  title: 'In a design for an arm and the hips, the hip assist standard’s view shows its wearer alone: the measured arm, the hand beside it and the person wearing the arm assist give way with their names until the standard closes, and are back after',
  run: async (context) => {
    const { page, expect } = context;
    await armAndHips(context);

    // Everything the design draws of the arm, and a name of each kind: the measured arm's first reading and its chip,
    // and the person the arm is for standing in the view wearing the arm assist, a worn part's name and the bar that
    // turns them. Drawn worn, the arm's layout and its motors are in the view only while the layout is open.
    const canvas = page.locator('canvas[data-scene-ready]');
    const drawn = ['data-measured-sections', 'data-hand-shown', 'data-body-shown', 'data-worn-shown'];
    const names = [
      page.getByText('15 mm', { exact: true }), page.getByText(/^Measured arm, /), page.getByText('Stop button', { exact: true }),
      page.getByRole('group', { name: 'Turn the person' }),
    ];
    const armShown = async () => {
      for (const attribute of drawn) await expect(canvas, attribute).toHaveAttribute(attribute);
      await expect(canvas).toHaveAttribute('data-worn-shown', 'worn');
      for (const name of names) await expect(name.first()).toBeVisible();
    };
    const armGone = async () => {
      for (const attribute of drawn) await expect(canvas, attribute).not.toHaveAttribute(attribute);
      for (const name of names) await expect(name).toHaveCount(0);
    };
    await armShown();

    // Opened before a wearer is chosen, the view is empty; with the middling wearer, it is theirs alone.
    await page.getByRole('button', { name: 'Hip standard', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Hip assist standard' });
    await expect(panel.getByRole('combobox', { name: 'Simulated wearer' })).toHaveValue('');
    await armGone();
    await panel.getByRole('combobox', { name: 'Simulated wearer' }).selectOption('middling');
    await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByText('Chest harness and monitor', { exact: true })).toBeVisible();
    await armGone();
    await page.screenshot({ path: context.outputPath('hips-with-arm.png') });

    await panel.getByRole('button', { name: 'Close the hip assist standard' }).click();
    await expect(panel).toBeHidden();
    await expect(canvas).not.toHaveAttribute('data-hips-shown');
    await armShown();
  },
};

/** Asked: the suit is malleable to one leg as well as two. A design for the left hip, thigh and knee has one cord, on the left
 * leg; the other leg stands up with a healthy older adult's strength of its own, and the tablet and the body show one cord. */
const oneLeg: Step = {
  id: 'hips-standard.one-leg',
  title: 'A design for the left hip, thigh and knee works the hip assist standard on one leg: one cord on the left leg, the other leg standing up with its own strength, one cord read on the tablet and drawn on the body, and every check passing',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await dialog.getByRole('button', { name: 'Design for a person' }).click();
    for (const region of ['Hip', 'Thigh', 'Knee']) await dialog.getByRole('button', { name: region, exact: true }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await dialog.getByRole('group', { name: 'Which legs?' }).getByRole('radio', { name: 'Left' }).check();
    await dialog.getByRole('spinbutton', { name: 'Standing height' }).fill('170');
    await dialog.getByRole('button', { name: 'Try a simulated wearer' }).click();
    const panel = page.getByRole('complementary', { name: 'Hip assist standard' });
    await expect(panel.getByText(CODE)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1, { timeout: 30_000 });
    const tablet = page.getByRole('region', { name: 'Overseer’s tablet' });

    // The wearer's step says what the suit is: one cord, the other leg with its own strength.
    await expect(panel).toContainText('The suit has one cord, on the left leg');
    await expect(panel.getByRole('definition').filter({ hasText: /^One, on the left leg/ })).toBeVisible();
    // One cord is read on the tablet and drawn on the body, and the leg without one is not named.
    const cords = tablet.getByLabel('The cords now');
    await expect(cords).toContainText('Left cord');
    await expect(cords).not.toContainText('Right cord');
    await expect(page.getByText(/^Left cord [\d.]+ (N|lbf)$/).first()).toBeVisible();
    await expect(page.getByText(/^Right cord/)).toHaveCount(0);
    await page.screenshot({ path: context.outputPath('hips-one-leg.png') });

    // One cord's pull falls on one shoulder and one side of the belt, and each is checked.
    await step(panel, 2).click();
    const fitting = 'Checks of the fitting, out of the way';
    await expect(check(panel, fitting, 'The uneven pull on the shoulders')).toContainText('all falls on one shoulder, none on the other');
    for (const label of ['The uneven pull on the shoulders', 'The uneven press on the belt', 'Light']) await expect(check(panel, fitting, label)).toContainText('Pass');
    await page.screenshot({ path: context.outputPath('hips-one-leg-fitting.png') });

    // The leg with no cord carries its own share.
    await step(panel, 4).click();
    await expect(check(panel, 'Checks of standing up the natural way', 'The leg with no cord carries its own share')).toContainText('Pass');

    await step(panel, 10).click();
    await expect(panel).toContainText(`All ${ONE_LEG_CHECKS} checks pass. This design is to the standard.`);
  },
};

/** Asked: in a US customary project every check sentence in the hand, arm and hip assist panels shows its figures in inches
 * and pounds-force, the hand's figure fields take lbf·in, and the overseer's tablet and the cords' labels in the view read
 * each cord's pull in lbf. The checks are written in metric and converted as they are shown; the figures are typed from
 * their sources: the arm is held to 5 kg, 11 lb; a finger's pull at rest to 200 g, 0.441 lbf or 7.05 oz; the middling
 * wearer is 1700 mm tall, 5.58 ft; a band is worn all day at 4.2 kPa, 0.609 psi; a cord pulls at most 160 N, 36 lbf; a
 * finger twice as stiff as the starting 0.03 N·m is 0.531 lbf·in. */
const usCustomary: Step = {
  id: 'hips-standard.us-customary',
  title: 'In a US customary design for an arm and the hips, the arm assist standard’s and the hip assist standard’s checks, what their steps decided and why, the arm’s pulleys and To pass rows, the hand’s stiffness typed, the simulated wearers and the tablet’s cords give their figures in pounds, pounds-force, lbf·in, feet, psi and lbf/in',
  run: async (context) => {
    const { page, expect } = context;
    const arm = await armAndHips(context);
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'US customary' });
    const decided = (panel: Locator, label: string) => panel.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd');

    // Twice a relaxed stroke hand's stiffness fails the hand's skin checks, which the summary decides To pass rows for.
    await step(arm, 3).click();
    await arm.getByRole('textbox', { name: 'Finger stiffness at each knuckle (lbf·in)' }).fill('0.531');
    // The shoulder's 120 mm and the elbow's 100 mm sectors, each figure in inches, never two bare beside the last's.
    await step(arm, 4).click();
    await expect(decided(arm, 'Sectors at the shoulder and the elbow')).toHaveText('4.72 in, 3.94 in');
    await step(arm, 7).click();
    // The 5 kg a wearable machine is held to is 11 lb.
    await expect(arm.getByText('The whole machine against 11 lb, with every link at the thinnest wall that holds.')).toBeVisible();
    await expect(decided(arm, 'Target')).toHaveText('11 lb');
    await expect(check(arm, 'Checks of mass and the lightest walls', 'Mass of the machine')).toContainText(/[\d.]+ lb against 11 lb\./);
    await step(arm, 9).click();
    await expect(check(arm, 'Every check', 'Hand: Pull on a finger at rest')).toContainText('against 0.441 lbf (7.05 oz)');
    await expect(decided(arm, 'To pass: Hand: Skin at rest')).toHaveText(/^At rest the springs press up to \d+ mmHg \([\d.]+ psi\) under a middle ring, against 33 mmHg for all-day wear\./);

    await page.getByRole('button', { name: 'Hip standard', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Hip assist standard' });
    const wearer = panel.getByRole('combobox', { name: 'Simulated wearer' });
    // The wearers' 1550 mm and 55 kg, 1700 mm and 72 kg, and 1880 mm and 100 kg.
    await expect(wearer.getByRole('option')).toHaveText(['Choose a simulated wearer', 'Small: 5.09 ft, 121 lb', 'Middling: 5.58 ft, 159 lb', 'Large: 6.17 ft, 220 lb']);
    await wearer.selectOption('middling');
    await expect(panel.getByText(CODE)).toBeVisible({ timeout: 30_000 });
    await expect(check(panel, 'Checks of body and strength', 'A suit size fits')).toContainText('Size M fits 5.58 ft.');
    await expect(decided(panel, 'Wearer')).toHaveText('5.58 ft, 159 lb: a simulated person, not a real one');
    await step(panel, 2).click();
    await expect(check(panel, 'Checks of the fitting, out of the way', 'Hip belt: sitting hooked on')).toContainText('within the 0.609 psi worn all day');
    await step(panel, 3).click();
    await expect(decided(panel, 'Band in Rise')).toHaveText(/^2 latex tubes side by side, [\d.]+ in at rest, [\d.]+ lbf\/in$/);
    // Seated, the tablet and the cords' labels in the view read each cord's pull as the cords' table beside them does, in
    // lbf, and the stand-up's words give its peak pull, PULL_CAP_N, in lbf too.
    const tablet = page.getByRole('region', { name: 'Overseer’s tablet' });
    await time(tablet).fill('0');
    const seated = /([\d.]+) lbf$/.exec((await panel.getByRole('row', { name: /^Sitting upright, the feet drawn back/ }).textContent())!)![1];
    await expect(tablet.getByRole('definition').nth(0)).toHaveText(`Pulling, ${seated} lbf`);
    await expect(tablet.getByRole('definition').nth(1)).toHaveText(`Pulling, ${seated} lbf`);
    await expect(page.locator('.hips-labels > .measure-label')).toContainText([`Left cord ${seated} lbf`, `Right cord ${seated} lbf`]);
    await expect(tablet).toContainText('the cords give back the lean’s stretch, up to 36 lbf, and the wearer stands.');
    // One band stiff enough for the deepest lean's 160 N would press the straps past the 4.2 kPa worn all day.
    await expect(panel.getByRole('heading', { name: 'Why' }).locator('xpath=following-sibling::ul[1]')).toContainText('One band stiff enough to pull 36 lbf at the deepest lean would press the straps past the 0.609 psi worn all day seated upright');
    await page.screenshot({ path: context.outputPath('hips-us-customary.png') });
  },
};

/** The hip assist standard on the simulated wearers. Each step starts a design of its own. */
/** Asked: one core both the arm assist and the hip assist wear, every part of it weighed, with its own checks. On the hip
 * assist's wearer: the suit's mass lists the core's straps, chest band, monitor, belt, back panel and belt docks beside the
 * legs' own parts, and the core's checks read the shoulders at 360 N (the two cords at their 180 N break links, under 376 N),
 * the straps under 16 kPa and 4.2 kPa seated, the modules clear in the everyday activities and in standing up and sitting
 * down, and the slides and pull-tabs reached. */
const suitCore: Step = {
  id: 'hips-standard.suit-core',
  title: 'The legs’ suit core is weighed part by part in the suit’s mass, and its checks pass: 360 N on the shoulders, straps under 16 kPa and 4.2 kPa seated, modules clear of each other and the slides and pull-tabs reached',
  run: async (context) => {
    const { expect } = context;
    const { panel } = await startWearer(context, 175);
    await step(panel, 2).click();
    const mass = panel.getByRole('table', { name: /^The suit’s mass/ });
    for (const part of ['Two shoulder straps', 'Chest band', 'Buckle on the chest band', 'Monitor on the chest band', 'Hip belt', 'Buckle on the hip belt', 'Back panel, plate with pad and channels', 'Two belt docks', 'Two end links', 'Two slides and pull-tabs']) {
      await expect(mass.getByRole('row', { name: new RegExp(`^${part}`) })).toContainText(/\d+ g/);
    }
    // The band's and the belt's buckles are the parts library's, each at the mass its seller lists.
    await expect(mass.getByRole('row', { name: /^Buckle on the chest band/ })).toContainText(/8\.1 g.*The library's mass for Side-release buckle, 25 mm webbing/);
    await expect(mass.getByRole('row', { name: /^Buckle on the hip belt/ })).toContainText(/79 g.*The library's mass for Side-release buckle, 50 mm webbing/);
    await mass.getByRole('row', { name: /^Two shoulder straps/ }).evaluate(row => row.scrollIntoView({ block: 'start' }));
    await context.page.screenshot({ path: context.outputPath('hips-suit-mass.png') });
    // Legs and hands work with no power: no battery, controller or stop button in the legs' core.
    for (const part of ['Battery pack', 'Controller', 'Stop button', 'Back frame to the belt']) await expect(mass.getByRole('row', { name: new RegExp(`^${part}`) })).toHaveCount(0);
    const core = panel.getByRole('table', { name: /^The suit core these legs wear/ });
    await expect(core.getByRole('row', { name: /^Weight on the shoulders/ })).toContainText(/Pass.*360 N on the shoulders, under the 376 N they bear, 16 N to spare/);
    await expect(core.getByRole('row', { name: /^Straps/ })).toContainText(/Pass.*at most 16 kPa loaded and 4\.2 kPa seated/);
    await expect(core.getByRole('row', { name: /^Modules clear of each other/ })).toContainText(/Pass.*the least gap is/);
    await expect(core.getByRole('row', { name: /^Hands reach the slides and pull-tabs/ })).toContainText(/Pass.*Every slide and pull-tab is reached standing/);
    await expect(core.getByRole('row', { name: /^One cord family/ })).toContainText(/Pass.*at least 10 times its working pull.*2 end links/);
    await context.page.screenshot({ path: context.outputPath('hips-suit-core.png') });
  },
};

export const hipsStandardJourney: Journey = {
  id: 'hips-standard',
  title: 'The hip assist standard on three lifelike simulated wearers: the elastic suit worn, out of the way, standing up by the natural technique, steadied, up and down the stairs, overseen from the tablet through faults and falls, alone in the view of a design for an arm and the hips, and its checks with the arm assist standard’s in US customary',
  steps: [middling, stairs, sizes, suitCore, withArm, usCustomary, oneLeg],
};
