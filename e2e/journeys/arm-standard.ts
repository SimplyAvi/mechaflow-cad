import { readFileSync } from 'node:fs';
import type { Journey, Step, StepContext } from '../gate/types';
import { newDesign, openWorkspace, unzip } from './shared';

/** A simulated left arm, what its hand fails at the starting figures or the stiffness typed for it, and the hand end the journey ends on. */
interface Arm {
  arm: string;
  name: 'small' | 'median' | 'large';
  /** The checks that fail with the hand assist standard's hand, in the order the summary lists them. */
  fails: string[];
  /** Where it ends: the hand assist standard's hand, or the powered grip, which the stiffer small hand fails its skin checks without. */
  end: 'hand-standard' | 'powered-grip';
  /** A finger stiffness typed on the hand end's step once the arm passes at the starting figures. */
  stiffness?: string;
}

const ARMS: readonly Arm[] = [
  // The small arm's hand fits at the starting figures. Twice a relaxed stroke hand's stiffness takes the 3.56 N spring,
  // which presses the small hand's skin past the limits (docs/arm-assist-standard.md, "The simulated arms").
  { arm: '01', name: 'small', stiffness: '0.06', fails: ['Hand: Skin under the middle rings', 'Hand: Middle knuckles, under the tongues', 'Hand: Skin at rest'], end: 'powered-grip' },
  { arm: '12', name: 'median', fails: [], end: 'hand-standard' },
  { arm: '24', name: 'large', fails: [], end: 'hand-standard' },
];
/** The checks of a design with the hand assist standard's hand, and with the powered grip: nine of the arm's and the hand assist standard's thirteen. */
const CHECKS = { 'hand-standard': 22, 'powered-grip': 9 } as const;
/** The print files: the upper arm's cuff shell and liner and the forearm's liner, with the hand's five rings, five linings, back-of-hand shell, cover and lining, forearm piece and coil carrier; or both cuffs. */
const PRINTS = { 'hand-standard': 18, 'powered-grip': 4 } as const;

/** A new design for a person's shoulder, upper arm, elbow, forearm and hand on one side, with a simulated arm taken. */
async function startDesign(context: StepContext, side: 'Left' | 'Right', sampleArm: string): Promise<void> {
  const { page, expect } = context;
  await openWorkspace(context);
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) await dialog.getByRole('button', { name: region, exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('radio', { name: side }).check();
  await expect(dialog).toContainText('Then the arm assist standard takes it, in eight steps');
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: new RegExp(`^Sample arm ${sampleArm}:`) }).click();
}

/**
 * The person the design is for, standing in the view: the lifelike body at the default standing height of 1750 mm with the
 * designed arm level forward from the shoulder, as the standard draws it, and the lifelike hand drawn at that arm's wrist.
 * The shoulder joint is at 81.8% of the height, 1431.5 mm, under the layout's shoulder point, which is rounded to 1432 mm;
 * the elbow is the upper arm's 18.6% of the height, 326 mm, in front of it.
 */
async function expectStanding({ page, expect }: StepContext, side: 'left' | 'right'): Promise<void> {
  const viewport = page.getByRole('application', { name: '3D viewport' });
  await expect(viewport).toHaveAttribute('data-body-shown', 'standing');
  await expect(viewport).toHaveAttribute('data-body-height', '1750');
  await expect(viewport).toHaveAttribute('data-body-side', side);
  await expect(viewport).toHaveAttribute('data-body-shoulder', '0,0,1431.5');
  await expect(viewport).toHaveAttribute('data-body-elbow', '326,0,1431.5');
  await expect(viewport).toHaveAttribute('data-hand-worn', 'wrist');
}

/**
 * One way through the arm assist standard, as a person takes it: a design for the left shoulder, upper arm, elbow, forearm
 * and hand, a simulated arm taken, the person standing in the view, the arm drawn along their arm, its lift rating, motor
 * check and mass read, the summary's failures with what would make each pass, the powered grip chosen where the hand fails,
 * and the parts exported.
 */
async function throughTheStandard(context: StepContext, arm: Arm, rerun: boolean): Promise<{ first: string; code: string; zip: Buffer }> {
  const { page, expect } = context;
  await startDesign(context, 'Left', arm.arm);

  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  const title = panel.getByRole('heading', { level: 3 });
  const rail = panel.getByRole('navigation', { name: 'Steps of the standard' });
  const step = (number: number) => rail.getByRole('button', { name: new RegExp(`^Step ${number}:`) });
  const checks = (name: string) => panel.getByRole('list', { name });
  await expect(title).toHaveText('Motors and cables');
  await expect(step(1)).toHaveAccessibleName(/done$/);
  if (!rerun) await expectStanding(context, 'left');
  const drawn = panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ });
  await drawn.click();
  await expect(title).toHaveText('What the arm can lift');
  if (!rerun) await expectStanding(context, 'left');
  await expect(checks('Checks of what the arm can lift')).toContainText('25 lb rating');
  await expect(panel).toContainText('All 2 checks of this step pass.');
  await step(6).click();
  await expect(title).toHaveText('Motor check and cable sides');
  await expect(checks('Checks of motor check and cable sides')).toContainText('Cable sides');
  await step(7).click();
  await expect(checks('Checks of mass and the lightest walls')).toContainText('against 5 kg');

  await step(8).click();
  await expect(title).toHaveText('Pass or fail, design code and parts');
  if (arm.stiffness) {
    await expect(panel).toContainText(`All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`);
    await step(3).click();
    await panel.getByRole('textbox', { name: 'Finger stiffness at each knuckle (N·m)' }).fill(arm.stiffness);
    await step(8).click();
  }
  const first = (await panel.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
  if (arm.fails.length) {
    // Plain words: how many fail, which, and what would make each pass.
    await expect(panel).toContainText(`${arm.fails.length} of ${CHECKS['hand-standard']} checks fail. The design is not to the standard until they pass.`);
    const fix = panel.getByRole('group', { name: 'What would make each failure pass' });
    for (const label of arm.fails) await expect(fix).toContainText(label.replace('Hand: ', ''));
    await expect(panel.getByRole('button', { name: 'Export the parts', exact: true })).toBeDisabled();
    await page.screenshot({ path: context.outputPath(`arm-standard-${arm.name}-fails${rerun ? '-rerun' : ''}.png`) });
    // The powered grip is the other hand end: it is chosen and every check passes.
    await step(3).click();
    await panel.getByRole('radio', { name: /^The powered grip/ }).check();
    // The hand end is nothing the drawing reads: the arm stays drawn and no step asks for it again.
    await expect(step(4)).toHaveAccessibleName(/done$/);
    await step(8).click();
  }
  await expect(panel).toContainText(`All ${CHECKS[arm.end]} checks pass. This design is to the standard.`);
  await page.screenshot({ path: context.outputPath(`arm-standard-${arm.name}-passes${rerun ? '-rerun' : ''}.png`) });
  const code = (await panel.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;

  if (!rerun && arm.name === 'median') {
    // The motors are moved by dragging in the layout, which the standard reads back: the panel hands over to it.
    await step(4).click();
    await panel.getByRole('button', { name: 'Open the layout to move the motors' }).click();
    await expect(page.getByRole('complementary', { name: /^Layout/ })).toBeVisible();
    await page.getByRole('button', { name: 'Arm standard', exact: true }).click();
    await expect(panel).toBeVisible();
    await step(8).click();
  }

  const exportParts = panel.getByRole('button', { name: 'Export the parts', exact: true });
  await expect(exportParts).toBeDisabled();
  await panel.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
  // Every printed part is meshed by the kernel in the browser first.
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await exportParts.click();
  await expect(panel.getByText(new RegExp(`^Exporting \\d+ of ${PRINTS[arm.end]}…$`))).toBeVisible();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`arm-assist-${code}.zip`);
  await expect(panel).toContainText(`Downloaded arm-assist-${code}.zip: the print files and the design sheet.`);
  return { first, code, zip: readFileSync(await file.path()) };
}

const armStandard = (arm: Arm): Step => ({
  id: `arm-standard.${arm.name}`,
  title: `The ${arm.name} simulated arm (sample arm ${arm.arm}) taken through the arm assist standard from its sizes to its parts, ${arm.stiffness ? 'passing at the hand assist standard’s starting figures, then with stiffer fingers ' : ''}${arm.fails.length ? 'failing in plain words at the hand assist standard’s hand with what would make each check pass, then passing with the powered grip, ' : ''}and taken through again to the same design code and the same exported files`,
  run: async (context) => {
    const { expect, memory } = context;
    const first = await throughTheStandard(context, arm, false);
    const second = await throughTheStandard(context, arm, true);
    expect(second.first, 'the same arm gives the same design to start with').toBe(first.first);
    expect(second.code, 'the same arm and choices give the same design').toBe(first.code);
    const files = unzip(first.zip);
    const sheet = files.get(`arm-assist-${first.code}/design-sheet.md`)?.toString() ?? '';
    expect(sheet).toMatch(new RegExp(`^# Arm assist ${first.code}\\n`));
    expect(sheet).toContain('every check passes, so the design is to the standard.');
    const prints = [...files.keys()].filter(name => name.endsWith('.stl'));
    expect(prints).toHaveLength(PRINTS[arm.end]);
    for (const name of prints) expect(files.get(name)!.subarray(0, 80).toString()).toContain('not a medical device');
    const again = unzip(second.zip);
    expect([...files.keys()].filter(name => !again.get(name)?.equals(files.get(name)!)), 'the same design exports the same files, byte for byte').toEqual([]);
    expect([...again.keys()]).toEqual([...files.keys()]);

    // Three arms, three designs.
    const others = Object.entries(memory).filter(([key]) => key.startsWith('arm-standard-code-')).map(([, code]) => code);
    expect(others).not.toContain(first.code);
    memory[`arm-standard-code-${arm.name}`] = first.code;
  },
});

/** The small and the median simulated arm, each taken through the arm assist standard twice. Each step starts a design of its own. */
export const armStandardJourney: Journey = {
  id: 'arm-standard',
  title: 'The arm assist standard on a small and a median simulated arm, from their sizes to their parts, the same every time',
  steps: ARMS.slice(0, 2).map(armStandard),
};

/** The large arm, in a journey of its own: with the other two the job would pass its time share. */
export const armStandardLargeJourney: Journey = {
  id: 'arm-standard-large',
  title: 'The arm assist standard on a large simulated arm, from its sizes to its parts, the same every time',
  steps: ARMS.slice(2).map(armStandard),
};

/** A right arm, mirrored from the left arms above: the person stands with their right arm level forward, then along the
 * drawn arm. The standard's own figures are the same for either side, so it is not taken on to its parts. */
export const armStandardRightJourney: Journey = {
  id: 'arm-standard-right',
  title: 'The arm assist standard on a right simulated arm: the person it is for standing in the view, before and after the arm is drawn',
  steps: [{
    id: 'arm-standard-right.arm-06',
    title: 'A right arm (sample arm 06) in a new arm assist design: the simulated person stands in the view at their height with the simulated hand at the right wrist, and the drawn arm lies along their right arm',
    run: async (context) => {
      const { page, expect } = context;
      await startDesign(context, 'Right', '06');
      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      const title = panel.getByRole('heading', { level: 3 });
      await expect(title).toHaveText('Motors and cables');
      await expectStanding(context, 'right');
      await page.screenshot({ path: context.outputPath('arm-standard-right-standing.png') });
      await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
      await expect(title).toHaveText('What the arm can lift');
      await expectStanding(context, 'right');
      await page.screenshot({ path: context.outputPath('arm-standard-right-drawn.png') });

      // The elbow dragged down in the layout: the person's elbow goes with it.
      await panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: /^Step 4:/ }).click();
      await panel.getByRole('button', { name: 'Open the layout to move the motors' }).click();
      await expect(page.getByRole('complementary', { name: /^Layout/ })).toBeVisible();
      const viewport = page.getByRole('application', { name: '3D viewport' }), box = (await viewport.boundingBox())!;
      // The layout's points in the order the standard draws them: the shoulder, then the elbow.
      const [, elbow] = Object.values(JSON.parse((await viewport.getAttribute('data-layout-points'))!) as Record<string, [number, number]>);
      await page.mouse.move(box.x + elbow![0], box.y + elbow![1]);
      await page.mouse.down();
      await page.mouse.move(box.x + elbow![0], box.y + elbow![1] + 60, { steps: 8 });
      await page.mouse.up();
      await expect.poll(async () => Number((await viewport.getAttribute('data-body-elbow'))?.split(',')[2]), 'the body\'s elbow, lowered with the layout\'s').toBeLessThan(1431.5 - 20);
      await page.screenshot({ path: context.outputPath('arm-standard-right-elbow-moved.png') });
    },
  }],
};
