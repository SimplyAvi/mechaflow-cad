import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { Journey, Step, StepContext } from '../gate/types';
import { documentCommand, newDesign, openWorkspace, unzip } from './shared';

/** A simulated hand, what fails on it at the standard's starting figures, and the wearer's measured figure that
 * makes it pass, if any does (docs/hand-assist-standard.md, "The simulated hands"). */
interface Hand {
  arm: string;
  side: 'Left' | 'Right';
  /** What its pictures, and a left hand's step, are named by: a left hand's size, or the right hand's side. */
  name: 'small' | 'median' | 'large' | 'right';
  fails: string[];
  /** A figure the clinician measured before the hand is used: a wearer whose grip is weak. */
  start?: { field: string; value: string };
  fix?: { field: string; value: string };
  /** How its failing check's fix reads in a US customary project, with the figure in `start` converted. */
  fixInUs?: string;
  /** The grip in `start` as its field shows it in lbf, a grip in lbf that passes, typed there and read back as typed, and
   * that grip in newtons as the metric field then shows it. */
  gripInUs?: { shown: string; typed: string; stored: string };
  /** A stiffer finger typed once its checks pass, the springs it takes, and the checks that then fail: the pieces are
   * made again to it, then to the starting stiffness again. */
  stiffer?: { value: string; spring: string; fails: string[] };
  /** A figure typed on the Measure step and one outside its limits typed over it, which is not saved: the figure the
   * field starts at, the two typed, and the limits the panel then states. */
  mistyped?: { field: string; from: string; typed: string; outside: string; said: string };
}

/** Every check the standard holds a design to. */
const CHECKS = 13;
/** The printed parts: five rings, a middle ring on each finger and a thumb ring, and their linings, the back-of-hand
 * shell, its cover and its lining, the forearm piece, the pulley carrier, the coil lid and the cuff's liner. */
const PRINTS = 17;

const HANDS: readonly [Hand, Hand, Hand] = [
  // The small hand passes at the starting figures: pulleys where its cables turn and long middle rings keep its skin
  // within the limits with the lightest spring that opens it.
  { arm: '01', side: 'Left', name: 'small', fails: [] },
  // Twice a relaxed stroke hand's stiffness takes the next spring up, which presses the median hand's skin past the
  // limits: its checks say so and offer nothing powered in the springs' place.
  {
    arm: '12', side: 'Left', name: 'median', fails: [],
    stiffer: { value: '0.06', spring: 'Each 3.56 N spring', fails: ['Skin under the middle rings', 'Middle knuckles, under the tongues', 'Skin at rest'] },
  },
  // A grip of 0.5 N is 0.112 lbf, or 0.112404 to the six figures its field shows, and 0.75 lbf is 3.33617 N.
  {
    arm: '24', side: 'Left', name: 'large', fails: ['Effort to close the hand'], start: { field: 'Grip at a middle ring (N)', value: '0.5' }, fix: { field: 'Grip at a middle ring (N)', value: '3' },
    fixInUs: 'against the 0.112 lbf the wearer can grip', gripInUs: { shown: '0.112404', typed: '0.75', stored: '3.33617' },
  },
];
const [SMALL, MEDIAN, LARGE] = HANDS;
// The standard starts a wearer's grip at 3 N and takes 0.2 to 50 N.
const RIGHT_HAND: Hand = {
  arm: '14', side: 'Right', name: 'right', fails: [],
  mistyped: { field: 'Grip at a middle ring (N)', from: '3', typed: '4', outside: '400', said: 'The wearer’s grip at a middle ring is 0.2 to 50 N.' },
};

const codeShown = async (panel: Locator): Promise<string> => (await panel.getByText(/^HS5-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;

/**
 * A bug fixed: a figure typed outside its limits is never saved, and it came back with what its field said of it when
 * Redo returned to the figures it was typed over. Undo and Redo show the figures saved, and a last Undo leaves the
 * design at the figure it started with.
 */
async function mistypedFigure({ page, expect }: StepContext, panel: Locator, { field, from, typed, outside, said }: NonNullable<Hand['mistyped']>) {
  const figure = panel.getByRole('textbox', { name: field });
  const problem = panel.getByRole('alert').filter({ hasText: said });
  await expect(figure).toHaveValue(from);
  await figure.fill(typed);
  await figure.fill(outside);
  await expect(problem).toBeVisible();
  await documentCommand(page, 'Undo').click();
  await expect(figure).toHaveValue(from);
  await expect(problem).toHaveCount(0);
  await documentCommand(page, 'Redo').click();
  await expect(figure).toHaveValue(typed);
  await expect(problem).toHaveCount(0);
  await documentCommand(page, 'Undo').click();
  await expect(figure).toHaveValue(from);
}

/**
 * The start of the standard, as a person takes it: a design for the hand's side, the simulated arm's photos read and
 * the simulated hand's sizes taken, with a wearer's figure typed first if one is given. The standard shows the design's
 * code from here on.
 */
async function measured(context: StepContext, hand: Hand, typed?: { field: string; value: string }) {
  const { page, expect } = context;
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  await dialog.getByRole('button', { name: 'Hand and fingers', exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('radio', { name: hand.side }).check();
  await expect(dialog).toContainText('Then the hand assist standard takes it, in seven steps');
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: new RegExp(`^Sample arm ${hand.arm}:`) }).click();
  const photos = page.getByRole('dialog', { name: 'Measure from photos' });
  // Three photos are drawn one after another in the browser, which on a slow runner takes longer than one wait.
  await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 60_000 });
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Fill the table' }).click();
  await page.getByRole('complementary', { name: 'Measure' }).getByRole('button', { name: 'Continue the hand assist standard' }).click();

  const panel = page.getByRole('complementary', { name: 'Hand assist standard' });
  const title = panel.getByRole('heading', { level: 3 });
  const rail = panel.getByRole('navigation', { name: 'Steps of the standard' });
  await expect(title).toHaveText('Measure the hand and forearm');
  if (hand.mistyped) await mistypedFigure(context, panel, hand.mistyped);
  if (typed) await panel.getByRole('textbox', { name: typed.field }).fill(typed.value);
  await panel.getByRole('button', { name: /^Use the simulated hand, / }).click();
  await expect(rail.getByRole('button', { name: /^Step 1: .*, done$/ })).toBeVisible();
  await expect(title).toHaveText('Fit the forearm cuff');
  return { panel, title, rail };
}

/** A hand's design code as the standard shows it once the hand is measured with the figure its design is exported to:
 * what tells hands' designs apart, without making their parts. */
async function measuredCode(context: StepContext, hand: Hand): Promise<string> {
  return codeShown((await measured(context, hand, hand.fix)).panel);
}

/**
 * One way through the standard, as a person takes it: the hand measured, the cuff fitted, the rings, cables and springs
 * made, the checks read, the cup grab played and the parts exported. The first time the wearer's figure is typed when a
 * check fails, as a clinician would measure it, and a stiffer finger typed once the checks pass has the pieces made
 * again to it and back; the second time the figure is typed first, as it would be once known.
 */
async function throughTheStandard(context: StepContext, hand: Hand, rerun: boolean): Promise<{ code: string; zip: Buffer }> {
  const { page, expect } = context;
  const { panel, title, rail } = await measured(context, hand, rerun ? hand.fix : hand.start);
  const shownMeasured = await codeShown(panel);
  await expect(panel.getByRole('heading', { name: 'Why' })).toBeVisible();

  await panel.getByRole('button', { name: 'Fit the cuff…' }).click();
  for (const no of await panel.getByRole('radio', { name: 'No' }).all()) await no.check();
  await panel.getByRole('button', { name: 'Fit the cuff', exact: true }).click();
  await expect(title).toHaveText('Size the finger rings and linings');
  for (const [make, next] of [
    ['Make the rings and linings', 'Route the cables'],
    ['Make the hand piece and route the cables', 'Choose the springs'],
    ['Make the forearm piece and springs', 'Check the springs, the grip and the skin'],
  ]) {
    await panel.getByRole('button', { name: make, exact: true }).click();
    await expect(title).toHaveText(next);
    if (make !== 'Make the forearm piece and springs') continue;
    // The forearm piece takes the kernel seconds to build; meanwhile the view names it where nothing covers the note.
    const building = page.getByRole('status').filter({ hasText: 'Building the solid…' });
    await expect(building).toContainText('Building the solid… Forearm piece');
    expect(await building.evaluate(note => {
      const box = note.getBoundingClientRect();
      return note.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }), 'nothing covers the building note').toBe(true);
  }

  const checks = panel.getByRole('list', { name: 'Every check, the springs, the grip and finger force first' });
  await expect(checks.getByRole('listitem').first()).toContainText('Springs open the hand');
  if (!rerun && hand.fails.length) {
    // Plain words: how many fail, which, and what to change.
    await expect(panel).toContainText(`${hand.fails.length} of ${CHECKS} checks fail. The design is not to the standard until they pass.`);
    for (const label of hand.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('Fail');
    await expect(panel.getByRole('button', { name: 'Next step' })).toBeEnabled();
    const system = page.getByRole('combobox', { name: 'Unit system' });
    const decided = (label: string) => panel.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd');
    if (hand.fixInUs) {
      // Asked: in a US customary project every check sentence shows its figures in inches and pounds-force; 200 g on a
      // finger, the limit its pull at rest is held to, is 0.441 lbf or 7.05 oz. Back in metric for the steps that follow.
      const change = panel.getByRole('group', { name: /^What to change\./ }).getByRole('listitem').filter({ hasText: hand.fails[0] });
      const metricCode = await codeShown(panel);
      await system.selectOption({ label: 'US customary' });
      await expect(change).toContainText(hand.fixInUs);
      await expect(checks.getByRole('listitem').filter({ hasText: 'Pull on a finger at rest' })).toContainText('against 0.441 lbf (7.05 oz)');
      // So does what each step decided and why: the grip to close the hand the checks step decided, the same figure as
      // its check, and the springs step's limits, the wearer's grip and 200 g on a finger among them.
      await expect(decided('Grip to close the hand')).toHaveText(/^[\d.]+ lbf: fail$/);
      const close = /^([\d.]+) lbf/.exec((await decided('Grip to close the hand').textContent())!)![1];
      await expect(checks.getByRole('listitem').filter({ hasText: hand.fails[0] })).toContainText(`takes up to ${close} lbf at a middle ring`);
      await rail.getByRole('button', { name: /^Step 5: / }).click();
      await expect(decided('Grip to close the hand')).toHaveText(`up to ${close} lbf at a middle ring`);
      await expect(panel.getByRole('heading', { name: 'Why' }).locator('xpath=following-sibling::ul[1]'))
        .toContainText('with no more than their grip, 0.112 lbf at a middle ring; and at rest it pulls a finger at most 0.441 lbf (7.05 oz)');
      await rail.getByRole('button', { name: /^Step 6: / }).click();
      // Asked: the wearer's grip is shown in lbf in the field there too, and the design keeps its code either way.
      if (hand.gripInUs) await expect(panel.getByRole('textbox', { name: 'Grip at a middle ring (lbf)' })).toHaveValue(hand.gripInUs.shown);
      expect(await codeShown(panel), 'the same design in US customary').toBe(metricCode);
      await system.selectOption({ label: 'Metric' });
      await expect(change).toContainText(`against the ${hand.start!.value} N the wearer can grip`);
      await expect(panel.getByRole('textbox', { name: hand.start!.field })).toHaveValue(hand.start!.value);
      expect(await codeShown(panel), 'the same design back in metric').toBe(metricCode);
    }
    // A wrist raised past the 70° a wrist goes fails the joint check in plain words until the figure is put back.
    const raise = panel.getByRole('textbox', { name: 'Wrist raised in use (°)' });
    const kept = await raise.inputValue();
    await raise.fill('80');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Joints stay in their range' })).toContainText('the wrist is raised 80° but a wrist goes 70° up at most');
    await raise.fill(kept);
    if (hand.gripInUs) {
      // Asked: a grip typed in lbf in a US customary project passes the check it failed, and is kept in newtons.
      await system.selectOption({ label: 'US customary' });
      await panel.getByRole('textbox', { name: 'Grip at a middle ring (lbf)' }).fill(hand.gripInUs.typed);
      await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
      // Asked: the grip check and what the Measure step decided read it back as typed, not first rounded in newtons.
      await expect(checks.getByRole('listitem').filter({ hasText: 'Effort to close the hand' })).toContainText(`against the ${hand.gripInUs.typed} lbf the wearer can grip`);
      await rail.getByRole('button', { name: /^Step 1: / }).click();
      await expect(decided('Wearer’s grip at a middle ring')).toHaveText(`${hand.gripInUs.typed} lbf`);
      // Once every check passes, the checks step opened again shows no figures to change, so the figure the design is
      // exported to is typed here, on the Measure step.
      await system.selectOption({ label: 'Metric' });
      await expect(panel.getByRole('textbox', { name: hand.fix!.field })).toHaveValue(hand.gripInUs.stored);
      await panel.getByRole('textbox', { name: hand.fix!.field }).fill(hand.fix!.value);
      await rail.getByRole('button', { name: /^Step 6: / }).click();
      await expect(title).toHaveText('Check the springs, the grip and the skin');
    } else if (hand.fix) await panel.getByRole('textbox', { name: hand.fix.field }).fill(hand.fix.value);
  }
  await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
  await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks${rerun ? '-rerun' : ''}.png`) });
  if (!rerun && hand.stiffer) {
    // A stiffer finger, typed with the hand's measurements, needs the pieces made again: Update to these measurements
    // fits the stronger springs it takes, and once a check fails the figure can be typed back on the checks step and the
    // pieces updated again to the design that passed.
    const stiffness = panel.getByRole('textbox', { name: 'Finger stiffness at each knuckle (N·m)' });
    const springs = checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' });
    await rail.getByRole('button', { name: /^Step 1: / }).click();
    await expect(title).toHaveText('Measure the hand and forearm');
    const kept = await stiffness.inputValue();
    await stiffness.fill(hand.stiffer.value);
    await rail.getByRole('button', { name: /^Step 6: / }).click();
    await expect(title).toHaveText('Check the springs, the grip and the skin');
    await expect(panel).toContainText(`Update the pieces to these figures first. As the design stands, ${hand.stiffer.fails.length} of ${CHECKS} checks fail.`);
    await panel.getByRole('button', { name: 'Update to these measurements' }).click();
    await expect(panel).toContainText(`${hand.stiffer.fails.length} of ${CHECKS} checks fail. The design is not to the standard until they pass.`);
    for (const label of hand.stiffer.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('Fail');
    await expect(springs).toContainText(hand.stiffer.spring);
    // Nothing powered is offered in the springs' place: the figures are left for a clinician to judge.
    await expect(panel).toContainText('None of the springs fits this hand within every limit');
    for (const label of hand.stiffer.fails) await expect(checks.getByRole('listitem').filter({ hasText: label })).toContainText('a clinician should judge whether it can be worn');
    await expect(panel.getByRole('button', { name: /Wrist control/ })).toHaveCount(0);
    await page.screenshot({ path: context.outputPath(`hand-standard-${hand.name}-checks-stiffer.png`) });
    await stiffness.fill(kept);
    await expect(panel).toContainText('Update the pieces to these figures first. As the design stands, every check passes.');
    await panel.getByRole('button', { name: 'Update to these measurements' }).click();
    await expect(title).toHaveText('Check the springs, the grip and the skin');
    await expect(panel).toContainText(`All ${CHECKS} checks pass. This design is to the standard.`);
  }
  if (!rerun) {
    // The springs open the hand against the relaxed wrist's own pull, nothing sits in the palm or under the wrist, and the
    // skin is kept clear.
    await expect(checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' })).toContainText('relaxed wrist’s own pull shutting the fingers');
    // At the starting stiffness, a relaxed stroke hand's, the check names the study it comes from and the cable's lever.
    await expect(checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' })).toContainText('Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Springs open the hand' })).toContainText(/Its cable turns the knuckle with a lever of \d+ mm or more with the finger straight/);
    await expect(checks.getByRole('listitem').filter({ hasText: 'Nothing in the palm or under the wrist' })).toContainText('Pass');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Nothing passes through the skin' })).toContainText('Pass');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Joints stay in their range' })).toContainText('Pass');
  }
  await panel.getByRole('button', { name: 'Next step' }).click();
  await expect(title).toHaveText('Try the cup grab and export the parts');

  if (!rerun) {
    await panel.getByRole('button', { name: 'Play the cup grab', exact: true }).click();
    const grab = page.getByRole('region', { name: 'Hand assist simulation' });
    await expect(grab).toContainText('Nothing is powered');
    // The gate runs with reduced motion, under which only the cup grab's slider and steps move it: three frames on, it
    // is still at its start.
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await expect(grab.getByRole('slider', { name: 'Simulation time' })).toHaveValue('0');
    // Jumped to a step, the cup grab waits there, and the panel says it is open rather than playing.
    await grab.getByRole('list', { name: 'Steps' }).getByRole('button', { name: 'Grip', exact: true }).click();
    await expect(panel.getByText('The cup grab is open, paused', { exact: true })).toBeVisible();
    await grab.getByRole('button', { name: 'Close the simulation' }).click();
    await expect(grab).toBeHidden();
    await expect(panel.getByText(/^The cup grab is /)).toHaveCount(0);
  }
  const code = await codeShown(panel);
  // With the figure typed first, the code shown once the hand is measured is the one its parts are exported under.
  if (rerun) expect(code).toBe(shownMeasured);
  const exportParts = panel.getByRole('button', { name: 'Export the parts', exact: true });
  await expect(exportParts).toBeDisabled();
  await panel.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
  // Every printed part is meshed by the kernel in the browser first, about 6 s on a laptop.
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await exportParts.click();
  await expect(panel.getByText(new RegExp(`^Exporting \\d+ of ${PRINTS}…$`))).toBeVisible();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`hand-assist-${code}.zip`);
  await expect(panel).toContainText(`Downloaded hand-assist-${code}.zip: the print files and the design sheet.`);
  return { code, zip: readFileSync(await file.path()) };
}

/** A hand through the standard twice, and then, if others are named, each of them measured to tell its design apart. */
const handStandard = (hand: Hand, others: readonly Hand[] = []): Step => ({
  id: `hand-standard.${hand.name}`,
  title: `The ${hand.name} simulated hand (sample arm ${hand.arm}) taken through the hand assist standard from its photos to its parts, ${hand.fails.length ? 'failing in plain words until the wearer’s measured figure is typed, ' : ''}${hand.fixInUs ? 'what to change, what its steps decided and why read in US customary too, ' : ''}${hand.gripInUs ? 'its grip shown and typed in lbf there, read back as typed, with its design code kept, ' : ''}${hand.stiffer ? 'its pieces made again to a stiffer finger, which fails the skin checks in plain words and offers nothing powered, and back, ' : ''}and taken through again to the same design code and the same exported files${others.length ? `, with a design code none of the ${others.map(other => other.name).join(' and ')} hands has` : ''}`,
  run: async (context) => {
    const { expect } = context;
    const first = await throughTheStandard(context, hand, false);
    const second = await throughTheStandard(context, hand, true);
    expect(second.code, 'the same hand and figures give the same design').toBe(first.code);
    const files = unzip(first.zip);
    const sheet = files.get(`hand-assist-${first.code}/design-sheet.md`)?.toString() ?? '';
    expect(sheet).toMatch(new RegExp(`^# Hand assist ${first.code}\\n`));
    expect(sheet).toContain('Nothing is powered: no motor, no battery, no sensor.');
    const prints = [...files.keys()].filter(name => name.endsWith('.stl'));
    expect(prints).toHaveLength(PRINTS);
    // The forearm piece is one print file of its own.
    expect(prints).toContain(`hand-assist-${first.code}/print/Forearm piece.stl`);
    for (const name of prints) expect(files.get(name)!.subarray(0, 80).toString()).toContain('not a medical device');
    const again = unzip(second.zip);
    const differ = [...files.keys()].filter(name => !again.get(name)?.equals(files.get(name)!));
    expect(differ, 'the same design exports the same files, byte for byte').toEqual([]);
    expect([...again.keys()]).toEqual([...files.keys()]);

    // Three hands, three designs.
    const codes = [first.code];
    for (const other of others) codes.push(await measuredCode(context, other));
    expect(new Set(codes).size, `${codes.join(', ')}: a design for each hand`).toBe(codes.length);
  },
});

/** The hand assist standard on the small and median simulated hands, each taken through twice. Each step starts a
 * design of its own. */
export const handStandardJourney: Journey = {
  id: 'hand-standard',
  title: 'The hand assist standard, from a simulated hand’s photos to its parts, the same every time',
  steps: [handStandard(SMALL), handStandard(MEDIAN)],
};

/** The large hand, in a journey of its own: with the small hand's export, the three hands took more than 70% of one
 * job's limit (docs/design-acceptance-gate.md, "Time limits"). It also measures the other two hands, so the check that
 * three hands have three designs stays in one job. */
export const handStandardLargeJourney: Journey = {
  id: 'hand-standard-large',
  title: 'The hand assist standard on a large simulated hand, from its photos to its parts, the same every time, and a design for each of three hands',
  steps: [handStandard(LARGE, [SMALL, MEDIAN])],
};

/** The standard on a right hand, taken through once. A journey of its own: neither job of the left hands has room for
 * another step (docs/design-acceptance-gate.md, "Time limits"). */
export const handStandardRightJourney: Journey = {
  id: 'hand-standard-right',
  title: 'The hand assist standard on a right hand, from its photos to its parts',
  steps: [{
    id: 'hand-standard-right.arm-14',
    title: 'A right hand (sample arm 14) taken through the hand assist standard from its photos to its exported parts, with Undo then Redo showing its saved grip and not one typed outside the limits',
    run: async (context) => {
      const { zip, code } = await throughTheStandard(context, RIGHT_HAND, false);
      const files = unzip(zip);
      context.expect([...files.keys()].filter(name => name.endsWith('.stl'))).toHaveLength(PRINTS);
      context.expect(files.get(`hand-assist-${code}/design-sheet.md`)?.toString()).toContain('| Which hand | Right |');
    },
  }],
};
