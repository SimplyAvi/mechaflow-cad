import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { Journey, StepContext } from '../gate/types';
import { FASTENINGS } from './arm-standard';
import { newDesign, openWorkspace, unzip } from './shared';

const ARM_REGIONS = ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers'];
const LEG_REGIONS = ['Hip', 'Thigh', 'Knee'];

/** The start step of a new design for a person with these parts picked, up to the side choices. */
async function pickParts(context: StepContext, regions: string[]): Promise<Locator> {
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  for (const region of regions) await dialog.getByRole('button', { name: region, exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  return dialog;
}

/** The arm assist standard's panel of a design for both arms, with its steps and its arm choice. */
function armPanel({ page }: StepContext) {
  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  return { panel, title: panel.getByRole('heading', { level: 3 }), which: panel.getByRole('group', { name: 'Which arm' }), rail: panel.getByRole('navigation', { name: 'Steps of the standard' }) };
}

/** A whole design for both arms and the legs it is given, or for the arms alone: sample arm 12 on the left, then 06 on the
 * right, each drawn. */
async function bothArmsDrawn(context: StepContext, legs: 'Left' | 'Right' | 'Both' | null) {
  const { page, expect } = context;
  const dialog = await pickParts(context, legs ? [...ARM_REGIONS, ...LEG_REGIONS] : ARM_REGIONS);
  await dialog.getByRole('group', { name: 'Which arms?' }).getByRole('radio', { name: 'Both' }).check();
  if (legs) await dialog.getByRole('group', { name: 'Which legs?' }).getByRole('radio', { name: legs }).check();
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  const samples = page.getByRole('dialog', { name: 'Try with a sample arm' });
  await samples.getByRole('button', { name: /^Sample arm 12:/ }).click();
  await expect(samples).toBeVisible();
  await samples.getByRole('button', { name: /^Sample arm 06:/ }).click();
  const arm = armPanel(context);
  for (const side of ['Left', 'Right'] as const) {
    await arm.which.getByRole('radio', { name: side }).check();
    await arm.panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
    await expect(arm.title).toHaveText('What the arm can lift');
  }
  return arm;
}

/** The design code an arm shows on the last step of the arm assist standard. */
async function armCode({ expect }: StepContext, arm: ReturnType<typeof armPanel>, side: 'Left' | 'Right'): Promise<string> {
  await arm.which.getByRole('radio', { name: side }).check();
  await expect(arm.which.getByRole('radio', { name: side })).toBeChecked();
  await arm.rail.getByRole('button', { name: /^Step 9:/ }).click();
  await expect(arm.title).toHaveText('Pass or fail, design code and parts');
  return (await arm.panel.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
}

/**
 * A design for both arms: one person, a left arm taken from simulated arm 12 and a right arm from simulated arm 06, each
 * with its own sizes, so the arm assist standard run on each arm gives each its own design code. Choosing the arm in the
 * panel works the standard on that arm without losing what the other arm was given.
 */
export const twoArmsJourney: Journey = {
  id: 'two-arms',
  title: 'One design for both arms of a person: a simulated arm for each, and the arm assist standard run on each arm with its own sizes',
  steps: [{
    id: 'two-arms.both',
    title: 'A design for both arms takes a simulated left arm and a simulated right arm, and the arm assist standard gives each arm its own design code, which stays with it when the other arm is worked and after the design is saved and opened again',
    run: async (context) => {
      const { page, expect } = context;
      await openWorkspace(context);
      const dialog = await newDesign(context);
      await dialog.getByRole('button', { name: 'Design for a person' }).click();
      for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) await dialog.getByRole('button', { name: region, exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue' }).click();
      // The side control is the measure page's own pattern, with a third choice: both arms.
      const arms = dialog.getByRole('group', { name: 'Which arms?' });
      await expect(arms.getByRole('radio')).toHaveCount(3);
      await arms.getByRole('radio', { name: 'Both' }).check();
      await expect(dialog.getByRole('heading', { level: 3 })).toHaveText('Both-side shoulder, upper arm, elbow, forearm and hand and fingers');
      await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
      const samples = page.getByRole('dialog', { name: 'Try with a sample arm' });
      await samples.getByRole('button', { name: /^Sample arm 12:/ }).click();
      // The second arm is asked for once the first is taken.
      await expect(samples).toBeVisible();
      await samples.getByRole('button', { name: /^Sample arm 06:/ }).click();

      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      const title = panel.getByRole('heading', { level: 3 });
      const which = panel.getByRole('group', { name: 'Which arm' });
      await expect(which.getByRole('radio')).toHaveCount(2);
      const code = async (side: 'Left' | 'Right'): Promise<string> => {
        await which.getByRole('radio', { name: side }).check();
        await expect(which.getByRole('radio', { name: side })).toBeChecked();
        const rail = panel.getByRole('navigation', { name: 'Steps of the standard' });
        await rail.getByRole('button', { name: /^Step 9:/ }).click();
        await expect(title).toHaveText('Pass or fail, design code and parts');
        return (await panel.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
      };
      const draw = async (side: 'Left' | 'Right'): Promise<void> => {
        await which.getByRole('radio', { name: side }).check();
        await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
        await expect(title).toHaveText('What the arm can lift');
      };
      await draw('Left');
      await draw('Right');
      const left = await code('Left');
      const right = await code('Right');
      expect(left, 'each arm has a design code of its own').not.toBe(right);
      expect(await code('Left'), 'the left arm keeps its code while the right arm is worked').toBe(left);
      await page.screenshot({ path: context.outputPath('two-arms-standard.png') });

      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: /^Both-side shoulder/ }).first().click();
      await page.getByRole('button', { name: 'Arm standard', exact: true }).click();
      await expect(panel).toBeVisible();
      await expect(which.getByRole('radio')).toHaveCount(2);
      expect(await code('Right'), 'the right arm\'s code is the same after the design is saved and opened again').toBe(right);
      expect(await code('Left')).toBe(left);
    },
  }, {
    id: 'two-arms.legs-sides',
    title: 'A design for the hips and thighs asks Which legs? and no arm question, names the legs left, right or both, keeps the choice when it is changed on the person panel, and the hip assist standard opens on it',
    run: async (context) => {
      const { page, expect } = context;
      const dialog = await pickParts(context, ['Hip', 'Thigh']);
      await expect(dialog.getByRole('group', { name: 'Which arms?' })).toHaveCount(0);
      const legs = dialog.getByRole('group', { name: 'Which legs?' });
      await expect(legs.getByRole('radio')).toHaveCount(3);
      for (const [choice, title] of [['Left', 'Left hip and thigh'], ['Right', 'Right hip and thigh'], ['Both', 'Both-side hip and thigh']] as const) {
        await legs.getByRole('radio', { name: choice }).check();
        await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(title);
      }
      await page.screenshot({ path: context.outputPath('two-arms-legs-start.png') });
      await dialog.getByRole('button', { name: 'Try a simulated wearer' }).click();
      const hips = page.getByRole('complementary', { name: 'Hip assist standard' });
      await expect(hips).toBeVisible();
      await hips.getByRole('button', { name: 'Close the hip assist standard' }).click();
      await page.getByRole('button', { name: /^Designing for a person: Both-side hip and thigh/ }).click();
      const person = page.getByRole('complementary', { name: 'Designing for a person' });
      await person.getByRole('group', { name: 'Which legs?' }).getByRole('radio', { name: 'Left' }).check();
      await expect(person.getByText('Left hip and thigh', { exact: true })).toBeVisible();
      await page.screenshot({ path: context.outputPath('two-arms-legs-panel.png') });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: /hip and thigh/i }).first().click();
      await page.getByRole('button', { name: /^Designing for a person:/ }).click();
      await expect(page.getByRole('complementary', { name: 'Designing for a person' }).getByText('Left hip and thigh', { exact: true })).toBeVisible();
      await expect(page.getByRole('complementary', { name: 'Designing for a person' }).getByRole('group', { name: 'Which legs?' }).getByRole('radio', { name: 'Left' })).toBeChecked();
    },
  }],
};

/**
 * The whole body and the hip standard on a design for both arms: a journey of its own, because each step starts its own
 * design and the four steps together passed the share of one job's limit (docs/design-acceptance-gate.md, "Time limits").
 */
export const twoArmsBodyJourney: Journey = {
  id: 'two-arms-body',
  title: 'One design for the whole body: both arms and both legs, and the arms back when the hip assist standard closes',
  steps: [{
    id: 'two-arms-body.whole-body',
    title: 'A design for the whole body takes Both for the arms and Both for the legs, is titled for them, and after it is saved and opened again its arms keep their own codes and the hip assist standard opens on it',
    run: async (context) => {
      const { page, expect } = context;
      const arm = await bothArmsDrawn(context, 'Both');
      await expect(page.getByRole('button', { name: /^Designing for a person: Both-side/ })).toBeVisible();
      const left = await armCode(context, arm, 'Left');
      const right = await armCode(context, arm, 'Right');
      expect(left).not.toBe(right);
      await page.screenshot({ path: context.outputPath('two-arms-whole-body.png') });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: /^Both-side shoulder/ }).first().click();
      await page.getByRole('button', { name: /^Designing for a person: Both-side/ }).click();
      const person = page.getByRole('complementary', { name: 'Designing for a person' });
      await expect(person.getByRole('group', { name: 'Which arms?' }).getByRole('radio', { name: 'Both' })).toBeChecked();
      await expect(person.getByRole('group', { name: 'Which legs?' }).getByRole('radio', { name: 'Both' })).toBeChecked();
      await person.getByRole('button', { name: 'Open the arm assist standard' }).click();
      expect(await armCode(context, armPanel(context), 'Right'), 'the right arm\'s code after the design is opened again').toBe(right);
      await page.getByRole('button', { name: 'Hip standard', exact: true }).click();
      await expect(page.getByRole('complementary', { name: 'Hip assist standard' })).toBeVisible();
    },
  }, {
    id: 'two-arms-body.hips-return',
    title: 'In a design for both arms and both legs the hip assist standard shows its wearer alone, and when it closes the drawn arms are back, each arm with its own design code',
    run: async (context) => {
      const { page, expect } = context;
      const arm = await bothArmsDrawn(context, 'Both');
      const left = await armCode(context, arm, 'Left');
      const right = await armCode(context, arm, 'Right');
      const canvas = page.locator('canvas[data-scene-ready]');
      await expect(canvas).toHaveAttribute('data-worn-shown', 'worn');
      await page.getByRole('button', { name: 'Hip standard', exact: true }).click();
      const hips = page.getByRole('complementary', { name: 'Hip assist standard' });
      await hips.getByRole('combobox', { name: 'Simulated wearer' }).selectOption('middling');
      await expect(page.locator('canvas[data-hips-shown="wearer"]')).toHaveCount(1, { timeout: 30_000 });
      await expect(canvas).not.toHaveAttribute('data-worn-shown');
      await hips.getByRole('button', { name: 'Close the hip assist standard' }).click();
      await expect(canvas).toHaveAttribute('data-worn-shown', 'worn');
      await page.getByRole('button', { name: 'Arm standard', exact: true }).click();
      const again = armPanel(context);
      expect(await armCode(context, again, 'Left'), 'the left arm\'s code is back when the hip standard closes').toBe(left);
      expect(await armCode(context, again, 'Right'), 'the right arm\'s code is back when the hip standard closes').toBe(right);
    },
  }],
};

/**
 * Putting on and taking off a design for both arms, from the ask to judge the one-hand check with neither hand free and
 * to show how a wearer or helper puts such a suit on and takes it off: a journey of its own, because working step 8 out
 * for both arms would take `two-arms` past the share of its job's limit (docs/design-acceptance-gate.md, "Time limits").
 */
export const twoArmsDonningJourney: Journey = {
  id: 'two-arms-donning',
  title: 'A design for both arms leaves no hand free: each arm’s one-hand check fails, and step 8 lists how a helper puts the suit on and takes it off',
  steps: [{
    id: 'two-arms-donning.no-free-hand',
    title: 'In a design for both arms, step 8 fails each arm’s one-hand check because neither hand is free, still reads where the other hand comes to each fastening, and lists the steps of putting the suit on and taking it off, a helper closing and opening every fastening the check names and the wearer doing what takes no hand',
    run: async (context) => {
      const { page, expect } = context;
      const arm = await bothArmsDrawn(context, null);
      const status = arm.panel.getByRole('region', { name: 'Out of the wearer’s way' }).getByRole('status');
      const oneHand = arm.panel.getByRole('list', { name: 'Checks of out of the wearer’s way' }).getByRole('listitem').filter({ hasText: 'Put on and taken off with one hand' });
      const steps = arm.panel.getByRole('group', { name: 'Putting on and taking off' });
      /** A table of steps as read: each step's words, without its number, and who does it. */
      const read = async (caption: string) => {
        const rows = await steps.getByRole('table', { name: caption }).locator('tbody tr').evaluateAll(items => items.map(item => ({ label: item.querySelector('th')!.textContent!, who: item.querySelector('td')!.textContent! })));
        expect(rows.map(row => row.label.match(/^\d+/)?.[0]), `${caption}: the steps are numbered in order`).toEqual(rows.map((_, i) => String(i + 1)));
        return rows.map(row => ({ text: row.label.replace(/^\d+\. /, ''), who: row.who }));
      };
      /** The place of the one step that names a fastening, which a helper does. */
      const stepOf = (rows: { text: string; who: string }[], fastening: string, what: string): number => {
        const at = rows.flatMap((row, i) => row.text.includes(fastening) ? [i] : []);
        expect(at, `${what}: ${fastening} in one step`).toHaveLength(1);
        expect(rows[at[0]!]!.who, `${what}: ${fastening}`).toBe('Helper');
        return at[0]!;
      };
      for (const [side, worn, free] of [['Left', 'left', 'right'], ['Right', 'right', 'left']] as const) {
        await arm.which.getByRole('radio', { name: side }).check();
        await arm.rail.getByRole('button', { name: /^Step 8:/ }).click();
        await expect(arm.title).toHaveText('Out of the wearer’s way');
        await expect(status).toHaveText(/^\d+ of 20 checks of this step fail\. They are not yet part of the result in step 9\.$/, { timeout: 90_000 });

        // The check: no hand is free, so it fails; the other hand's reach to each fastening is still read, to a figure.
        await expect(oneHand.locator('.measure-hand-verdict')).toHaveText('Fail');
        const text = (await oneHand.locator('p').first().textContent())!;
        expect(text).toContain(`No hand is free: this design is for both arms, so the ${free} hand, which would work the ${worn} arm’s buckles and straps, is on an arm the device helps too. A helper puts the suit on and takes it off.`);
        for (const fastening of FASTENINGS) expect(text, `the one-hand check reads ${fastening}`).toContain(fastening);
        expect(text).toMatch(new RegExp(`, a ${free} hand that could work them reaches each of .+ to within \\d+(\\.\\d)? mm\\. Limit: a free hand within 10 mm\\.$`));
        await expect(oneHand.locator('.standard-remedy')).toHaveText('To pass: A design for one arm, whose other hand is free to work each buckle and strap. With both arms worn no place for a strap passes it: a helper puts the suit on and takes it off.');
        await expect(oneHand.locator('.standard-matters')).toHaveText('Why it matters: With both arms worn no hand can be counted on to work a buckle or a strap, so the wearer waits for a helper each time the suit goes on and each time it comes off.');
        await oneHand.evaluate(item => item.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: context.outputPath(`two-arms-donning-${worn}-check.png`) });

        // The steps: the wearer sits, which takes no hand, and a helper does the rest, each fastening the check names
        // closed once and opened once, the harness on before either cuff’s straps close and off after both have opened.
        await expect(steps.getByRole('heading', { level: 4 })).toHaveText('Putting on and taking off');
        await expect(steps).toContainText(`These steps name the ${worn} arm’s fastenings; pick the ${free} arm under Which arm for its own.`);
        const on = await read('Putting it on, seated'), off = await read('Taking it off, seated');
        for (const [what, rows] of [['putting on', on], ['taking off', off]] as const) {
          expect(rows[0], what).toEqual({ text: 'Sit upright on a chair with armrests, clear of its back, and let each forearm rest on its armrest.', who: 'Wearer' });
          expect(rows.slice(1).map(row => row.who), `${what}: a helper does every other step`).toEqual(rows.slice(1).map(() => 'Helper'));
        }
        const closed = FASTENINGS.map(fastening => stepOf(on, fastening, 'putting on')), opened = FASTENINGS.map(fastening => stepOf(off, fastening, 'taking off'));
        // FASTENINGS names the two buckles first, then each cuff's straps.
        expect(Math.max(...closed.slice(0, 2)), 'the buckles close before a cuff’s strap does').toBeLessThan(Math.min(...closed.slice(2)));
        expect(Math.max(...opened.slice(2)), 'the cuffs’ straps open before a buckle does').toBeLessThan(Math.min(...opened.slice(0, 2)));
        expect(on.map(row => row.text)).toContain(`Fit the hand assist on the ${worn} hand: the back-of-hand piece, a ring on each finger, and the thumb ring with its strap.`);
        expect(on.at(-1)!.text).toBe(`Fit the ${free} arm’s cuffs and hand the same way, with the straps its own reading of this step names.`);
        expect(off.map(row => row.text)).toContain(`Free the ${free} arm’s hand and cuffs the same way.`);
        expect(off.at(-1)!.text).toBe('Slip both shoulder straps off and lift the suit away backwards by its back frame, each arm’s part with it.');
        await steps.evaluate(item => item.scrollIntoView({ block: 'start' }));
        await page.screenshot({ path: context.outputPath(`two-arms-donning-${worn}-steps.png`) });
      }
    },
  }],
};

/**
 * The hand assist standard on each arm of a design for both: a journey of its own, because with both arms taken to their
 * parts and exported it passes the share of one job's limit that `two-arms` keeps (docs/design-acceptance-gate.md, "Time limits").
 */
export const twoHandsJourney: Journey = {
  id: 'two-hands',
  title: 'One design for the hands of both arms of a person: the hand assist standard run on each arm to its own parts',
  steps: [{
    id: 'two-hands.both',
    title: 'A design for the forearm, wrist and hand of both arms takes a simulated arm for each, works the hand assist standard on each arm to its own design code, exports each arm\'s parts under its own code with that arm\'s print files and sheet, and Remove measurements takes off the arm shown only',
    run: async (context) => {
      const { page, expect } = context;
      const dialog = await pickParts(context, ['Forearm', 'Wrist', 'Hand and fingers']);
      await dialog.getByRole('group', { name: 'Which arms?' }).getByRole('radio', { name: 'Both' }).check();
      await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
      const samples = page.getByRole('dialog', { name: 'Try with a sample arm' });
      await samples.getByRole('button', { name: /^Sample arm 12:/ }).click();
      // The first arm's photos open at once, and the second arm's sample dialog waits behind them.
      const photos = page.getByRole('dialog', { name: 'Measure from photos' });
      await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 60_000 });
      await photos.getByRole('button', { name: 'Next' }).click();
      await photos.getByRole('button', { name: 'Next' }).click();
      await photos.getByRole('button', { name: 'Fill the table' }).click();
      await page.screenshot({ path: context.outputPath('two-arms-hands-after-first-sample.png') });
      await expect(samples).toBeVisible();
      await samples.getByRole('button', { name: /^Sample arm 14:/ }).click();
      await page.screenshot({ path: context.outputPath('two-arms-hands-after-second-sample.png') });
      const measure = page.getByRole('complementary', { name: 'Measure' });
      await measure.getByRole('group', { name: 'Which arm' }).getByRole('radio', { name: 'Left' }).check();
      await measure.getByRole('button', { name: 'Continue the hand assist standard' }).click();
      const panel = page.getByRole('complementary', { name: 'Hand assist standard' });
      const title = panel.getByRole('heading', { level: 3 });
      const which = panel.getByRole('group', { name: 'Which arm' });
      const code = () => panel.getByText(/^HS5-[0-9A-F]{4}-[0-9A-F]{4}$/);
      await panel.getByRole('button', { name: /^Use the simulated hand, / }).click();
      const leftCode = (await code().textContent())!;
      await which.getByRole('radio', { name: 'Right' }).check();
      await expect(title).toHaveText('Measure the hand and forearm');
      await panel.getByRole('button', { name: 'Measure the forearm from photos' }).click();
      await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 60_000 });
      await photos.getByRole('button', { name: 'Next' }).click();
      await photos.getByRole('button', { name: 'Next' }).click();
      await photos.getByRole('button', { name: 'Fill the table' }).click();
      await page.getByRole('button', { name: 'Hand standard', exact: true }).click();
      await expect(which.getByRole('radio', { name: 'Right' })).toBeChecked();
      await panel.getByRole('button', { name: /^Use the simulated hand, / }).click();
      const rightCode = (await code().textContent())!;
      expect(leftCode, 'each arm has its own hand design code').not.toBe(rightCode);
      await which.getByRole('radio', { name: 'Left' }).check();
      await expect(code()).toHaveText(leftCode);
      await which.getByRole('radio', { name: 'Right' }).check();
      await expect(code()).toHaveText(rightCode);
      await page.screenshot({ path: context.outputPath('two-arms-hands-codes.png') });

      // Each arm taken on to its parts, the right arm first: each zip is named for its arm's code and holds that arm's own
      // print files and design sheet, and the design holds both arms' hand assists at once.
      const exportParts = panel.getByRole('button', { name: 'Export the parts', exact: true });
      const toParts = async (side: 'Left' | 'Right', armCode: string) => {
        await which.getByRole('radio', { name: side }).check();
        await expect(code()).toHaveText(armCode);
        await panel.getByRole('button', { name: 'Fit the cuff…' }).click();
        for (const no of await panel.getByRole('radio', { name: 'No' }).all()) await no.check();
        await panel.getByRole('button', { name: 'Fit the cuff', exact: true }).click();
        for (const make of ['Make the rings and linings', 'Make the hand piece and route the cables', 'Make the forearm piece and springs']) {
          await panel.getByRole('button', { name: make, exact: true }).click();
        }
        const checks = panel.getByRole('list', { name: 'Every check, the springs, the grip and finger force first' });
        await expect(checks.getByRole('listitem').first()).toContainText('Springs open the hand');
        const verdict = await panel.getByText(/checks? (pass|fail)/).first().textContent();
        for (let step = 0; step < 4 && !(await exportParts.isVisible()); step++) await panel.getByRole('button', { name: 'Next step' }).click();
        await panel.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
        const download = page.waitForEvent('download', { timeout: 120_000 });
        await exportParts.click();
        const file = await download;
        expect(file.suggestedFilename()).toBe(`hand-assist-${armCode}.zip`);
        const files = unzip(readFileSync(await file.path()));
        const prints = [...files.keys()].filter(name => name.endsWith('.stl'));
        expect(prints.length, `${side} arm's print files`).toBeGreaterThan(0);
        expect(prints).toContain(`hand-assist-${armCode}/print/Forearm piece.stl`);
        expect(files.get(`hand-assist-${armCode}/design-sheet.md`)?.toString()).toContain(`| Which hand | ${side} |`);
        return { prints, verdict };
      };
      const right = await toParts('Right', rightCode);
      const left = await toParts('Left', leftCode);
      expect(left.prints.length, 'each arm exports the same set of parts').toBe(right.prints.length);
      console.log(`two-hands.both: ${right.prints.length} print files each; right arm checks "${right.verdict}", left arm "${left.verdict}"`);
      await page.screenshot({ path: context.outputPath('two-arms-hands-both-made.png') });

      // Remove measurements takes off the arm shown only.
      await panel.getByRole('button', { name: 'Close the hand assist standard' }).click();
      await page.getByRole('button', { name: 'Measure arm', exact: true }).click();
      await measure.getByRole('group', { name: 'Which arm' }).getByRole('radio', { name: 'Right' }).check();
      await expect(measure).toContainText('Sample arm 14:');
      await measure.getByRole('button', { name: 'Remove measurements' }).click();
      await expect(measure).toBeHidden();
      await page.getByRole('button', { name: 'Measure arm', exact: true }).click();
      await expect(measure).toContainText('0 of 5 drawn');
      await measure.getByRole('group', { name: 'Which arm' }).getByRole('radio', { name: 'Left' }).check();
      await expect(measure).toContainText('5 of 5 drawn');
      await expect(measure).toContainText('Sample arm 12:');
      await page.screenshot({ path: context.outputPath('two-arms-hands-removed.png') });
    },
  }],
};
