import { readFileSync, writeFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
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
/** The checks of a design with the hand assist standard's hand, and with the powered grip: twelve of the arm's, one for each
 * of its six links among them, and the hand assist standard's thirteen. */
const CHECKS = { 'hand-standard': 25, 'powered-grip': 12 } as const;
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
  await expect(dialog).toContainText('Then the arm assist standard takes it, in nine steps');
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  const samples = page.getByRole('dialog', { name: 'Try with a sample arm' });
  await expect(samples).toBeVisible();
  // Nobody stands in the view before there is an arm to design for, so nothing is worn there either.
  await expect(page.getByRole('application', { name: '3D viewport' })).not.toHaveAttribute('data-worn-shown');
  await samples.getByRole('button', { name: new RegExp(`^Sample arm ${sampleArm}:`) }).click();
}

/**
 * The person's standing height, typed the way a person changes it once the design is started: the person panel opened
 * from its chip over the view, the height entered in centimetres, and the arm assist standard opened again from that
 * panel. The start dialog asks no height for an arm that is measured or simulated.
 */
async function standAt({ page, expect }: StepContext, heightCm: number): Promise<void> {
  await page.getByRole('button', { name: /^Designing for a person: .+ Open details$/ }).click();
  const person = page.getByRole('complementary', { name: 'Designing for a person' });
  const height = person.getByRole('spinbutton', { name: /^Standing height/ });
  await height.fill(String(heightCm));
  await height.press('Enter');
  await person.getByRole('button', { name: 'Open the arm assist standard' }).click();
  await expect(page.getByRole('complementary', { name: 'Arm assist standard' })).toBeVisible();
  await expect(page.getByRole('application', { name: '3D viewport' })).toHaveAttribute('data-body-height', String(heightCm * 10));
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

/** Every part of the arm assist the person wears whatever the hand end is: the harness, the back plate with what rides
 * on it, the stop button and its cable, both motors at their drums, the guide pulley and the two sectors, the two cuffs and
 * their soft straps with the bars, the shoulder's three bearings and two links, the elbow's hinge and its guard's two
 * plates with what holds each to its bar, the forearm bar's ring bearing, the palm hook, the two cables and the elbow
 * cable's sheath, the power cable and the frame at the back with the shoulder release on it. */
const WORN_PARTS = [
  'shoulder-strap-left', 'shoulder-strap-right', 'chest-strap', 'alert-light', 'waist-belt', 'back-plate', 'battery', 'controller', 'stop-button', 'stop-cable',
  'shoulder-motor', 'elbow-motor', 'shoulder-drum', 'elbow-drum', 'shoulder-pulley', 'elbow-pulley', 'guide-pulley',
  'upper-cuff', 'upper-straps', 'forearm-straps', 'shoulder-joint', 'upper-bar', 'elbow-hinge', 'forearm-bar', 'forearm-cuff', 'forearm-ring', 'palm-hook', 'elbow-cable', 'shoulder-cable',
  'flexion-bearing', 'flexion-link', 'abduction-bearing', 'abduction-link', 'sheath-end', 'elbow-sheath', 'sheath-stop',
  'power-cable', 'back-frame', 'upper-guard', 'forearm-guard', 'upper-guard-fixing', 'forearm-guard-fixing', 'shoulder-release',
];
/** What the hand end adds to them: the hand assist on the back of the hand, or the space the powered grip is given. */
const WORN_HAND = { 'hand-standard': 'hand-assist', 'powered-grip': 'powered-grip' } as const;

const names = (attribute: string | null) => (attribute ?? '').split(' ').filter(Boolean);

/**
 * The arm assist as the person wears it, from the first sizes on (the ask this view is built for: every part of the arm
 * assist on the lifelike body, named where it faces the camera, with a way to turn the person to see their back). The
 * view says what it draws: every part of the list above with the hand end's; the palm hook listed as left where it is,
 * at the layout's own point in the arm's plane; the rest of the mechanism carried out beside the arm on its outer side;
 * and the back plate behind the person, at their middle, 176 mm in from the designed shoulder for a body 1750 mm tall.
 * Answers where the view says each part stands, in mm.
 */
async function expectWorn({ page, expect }: StepContext, side: 'left' | 'right', handEnd: Arm['end'] = 'hand-standard'): Promise<Record<string, [number, number, number]>> {
  const viewport = page.getByRole('application', { name: '3D viewport' }), out = side === 'left' ? 1 : -1;
  await expect(viewport).toHaveAttribute('data-worn-shown', 'worn');
  await expect.poll(async () => names(await viewport.getAttribute('data-worn-parts')).sort(), 'every part of the arm assist is drawn on the person').toEqual([...WORN_PARTS, WORN_HAND[handEnd]].sort());
  await expect(viewport).toHaveAttribute('data-worn-left', 'palm-hook');
  const places = JSON.parse((await viewport.getAttribute('data-worn-places'))!) as Record<string, [number, number, number]>;
  expect(places['palm-hook']![1], 'the palm hook stays in the arm\'s plane, where the layout has it').toBe(0);
  expect(Math.sign(places['shoulder-pulley']![1]), 'the mechanism is beside the arm, on its outer side').toBe(out);
  expect(places['back-plate']![0], 'the back plate is behind the person').toBeLessThan(0);
  expect(Math.abs(places['back-plate']![1] + out * 176), 'the back plate is at the person\'s middle').toBeLessThan(1);
  return places;
}

/** A child's forearm typed in from a tape: distance from the wrist crease, around and across, mm. */
const CHILD_READINGS = [['15', '141', '52'], ['60', '166', '60'], ['105', '199', '70']] as const;
/** What the arm assist standard says of it: 14.6% of 1050 mm is 153 mm, so a race clear of the elbow guard is at most
 * 153 − 106.5 = 46.5 mm from the wrist crease, 9 mm from the race at a quarter of the 15 to 105 mm cuff, 37.5 mm. */
const SHORT_FOREARM = 'The forearm is too short for the forearm bar’s ring bearing. Moved toward the wrist until the bar’s brackets to them are clear of the elbow guard, its two races would be 9 mm apart, middle to middle, and races 12 mm wide need 12 mm not to overlap. This forearm is 153 mm from the wrist crease to the elbow.';

/** Which side of the person the view looks at, and the worn parts it names there: only ones that face the camera. */
async function expectNamed({ page, expect }: StepContext, seen: 'front' | 'side' | 'back', named: string[], unnamed: string[]): Promise<void> {
  const viewport = page.getByRole('application', { name: '3D viewport' });
  await expect(viewport).toHaveAttribute('data-worn-seen', seen);
  await expect.poll(async () => names(await viewport.getAttribute('data-worn-named')), `the names shown from the person's ${seen}`).toEqual(expect.arrayContaining(named));
  const shown = names(await viewport.getAttribute('data-worn-named'));
  for (const part of unnamed) expect(shown, `${part} faces away from the person's ${seen} and is not named through them`).not.toContain(part);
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
  if (!rerun) {
    await expectStanding(context, 'left');
    // The person wears the arm assist the standard works out from their sizes before it is drawn in the design, seen
    // from their front with the stop button and the chest strap named and nothing on their back named through them.
    await expectWorn(context, 'left');
    await expectNamed(context, 'front', ['stop-button', 'chest-strap'], ['back-plate', 'battery', 'controller']);
    await page.screenshot({ path: context.outputPath(`arm-standard-${arm.name}-worn.png`) });
  }
  const drawn = panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ });
  await drawn.click();
  await expect(title).toHaveText('What the arm can lift');
  if (!rerun) {
    await expectStanding(context, 'left');
    await expectWorn(context, 'left');
  }
  await expect(checks('Checks of what the arm can lift')).toContainText('25 lb rating');
  await expect(panel).toContainText('All 2 checks of this step pass.');
  await step(6).click();
  await expect(title).toHaveText('Motor check and cable sides');
  await expect(checks('Checks of motor check and cable sides')).toContainText('Cable sides');
  // What a day of wearing it asks of the motors and their battery, beside the step's checks, each saying why it matters;
  // every sample arm carries the same 129.6 Wh pack.
  const day = checks('Day to day checks');
  await expect(day.getByRole('listitem')).toHaveCount(3);
  await expect(day.getByRole('listitem').filter({ hasText: 'Flies without asking the airline' })).toContainText(/^FailFlies without asking the airlineThe pack holds 129\.6 Wh, over the 100 Wh .*Why it matters: /);
  await expect(checks('Limits stated')).toContainText(/^LimitKeeps splashed water out.*IPX4/);
  if (!rerun) {
    await panel.getByRole('heading', { name: 'Day to day', level: 4 }).evaluate(heading => heading.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: context.outputPath(`arm-standard-${arm.name}-day-to-day.png`) });
  }
  await step(7).click();
  await expect(checks('Checks of mass and the lightest walls')).toContainText('against 5 kg');
  await expect(checks('Day to day checks')).toContainText(/^PassWeight on the shoulders and hipsThe harness carries \d+(\.\d+)? kg, .* N on the shoulders/);
  // The suit core's every part has a mass: nothing is left unweighed.
  await expect(checks('Day to day checks')).toContainText(/the core’s \d(\.\d+)? kg: .*back panel, plate with pad and channels \d+ g/);
  await expect(checks('Day to day checks')).not.toContainText('have no mass yet');

  await step(9).click();
  await expect(title).toHaveText('Pass or fail, design code and parts');
  if (arm.stiffness) {
    await expect(panel).toContainText(`All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`);
    await step(3).click();
    await panel.getByRole('textbox', { name: 'Finger stiffness at each knuckle (N·m)' }).fill(arm.stiffness);
    await step(9).click();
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
    // The person no longer wears the hand assist: the view draws the space the powered grip is given in its place.
    if (!rerun) await expectWorn(context, 'left', 'powered-grip');
    await step(9).click();
  }
  await expect(panel).toContainText(`All ${CHECKS[arm.end]} checks pass. This design is to the standard.`);
  await page.screenshot({ path: context.outputPath(`arm-standard-${arm.name}-passes${rerun ? '-rerun' : ''}.png`) });
  const code = (await panel.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;

  if (!rerun && arm.name === 'median') {
    // The motors are moved by dragging in the layout, which the standard reads back: the panel hands over to it.
    await step(4).click();
    await panel.getByRole('button', { name: 'Open the layout to move the motors' }).click();
    await expect(page.getByRole('complementary', { name: /^Layout/ })).toBeVisible();
    // With the layout open its points are over the person for dragging, and what is worn goes unnamed under them.
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-layout-points', /^\{"/);
    await expect(viewport).toHaveAttribute('data-worn-named', '');
    await expectWorn(context, 'left');
    await page.getByRole('button', { name: 'Arm standard', exact: true }).click();
    await expect(panel).toBeVisible();
    // Closed, the layout's lines leave the view and the worn parts' names return.
    await expect(viewport).not.toHaveAttribute('data-layout-points');
    await expect.poll(async () => names(await viewport.getAttribute('data-worn-named')).length, 'the worn parts are named again').toBeGreaterThan(0);
    await step(9).click();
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
    expect(sheet).toContain('## Beside the result: day to day');
    expect(sheet).toMatch(/\n\| Flies without asking the airline \| 6 \| Fail \| The pack holds 129\.6 Wh/);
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
 * drawn arm, wearing the arm assist, and is turned to their back, side and front. The standard's own figures are the same
 * for either side, so it is not taken on to its parts. Last, a child's right forearm measured with a tape, too short for
 * the forearm bar's ring bearing, which the standard refuses in words. */
export const armStandardRightJourney: Journey = {
  id: 'arm-standard-right',
  title: 'The arm assist standard on a right simulated arm: the person it is for standing in the view wearing the arm assist, before and after the arm is drawn, and turned to see their back; and a child\'s right forearm too short for it, refused in words',
  steps: [{
    id: 'arm-standard-right.arm-06',
    title: 'A right arm (sample arm 06) in a new arm assist design: the simulated person stands in the view at their height with the simulated hand at the right wrist, wearing the arm assist; the drawn arm lies along their right arm, and what they wear goes with the elbow when it is dragged',
    run: async (context) => {
      const { page, expect } = context;
      await startDesign(context, 'Right', '06');
      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      const title = panel.getByRole('heading', { level: 3 });
      await expect(title).toHaveText('Motors and cables');
      await expectStanding(context, 'right');
      await expectWorn(context, 'right');
      await page.screenshot({ path: context.outputPath('arm-standard-right-standing.png') });
      await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
      await expect(title).toHaveText('What the arm can lift');
      await expectStanding(context, 'right');
      const level = await expectWorn(context, 'right');
      await page.screenshot({ path: context.outputPath('arm-standard-right-drawn.png') });

      // The elbow dragged down in the layout: the person's elbow goes with it.
      await panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: /^Step 4:/ }).click();
      await panel.getByRole('button', { name: 'Open the layout to move the motors' }).click();
      await expect(page.getByRole('complementary', { name: /^Layout/ })).toBeVisible();
      const viewport = page.getByRole('application', { name: '3D viewport' }), box = (await viewport.boundingBox())!;
      // The layout's points in the order the standard draws them: the shoulder, the elbow cable's sheath stop, then the elbow.
      const [, , elbow] = Object.values(JSON.parse((await viewport.getAttribute('data-layout-points'))!) as Record<string, [number, number]>);
      await page.mouse.move(box.x + elbow![0], box.y + elbow![1]);
      await page.mouse.down();
      await page.mouse.move(box.x + elbow![0], box.y + elbow![1] + 60, { steps: 8 });
      await page.mouse.up();
      await expect.poll(async () => Number((await viewport.getAttribute('data-body-elbow'))?.split(',')[2]), 'the body\'s elbow, lowered with the layout\'s').toBeLessThan(1431.5 - 20);
      // What the person wears goes with the arm: the worn hinge is lowered with the elbow, and the forearm cuff with the
      // forearm it is on, while the palm hook stays where the layout has it, which the drag did not move.
      await expect.poll(async () => (await expectWorn(context, 'right'))['elbow-hinge']![2], 'the worn elbow hinge, lowered with the elbow').toBeLessThan(level['elbow-hinge']![2] - 20);
      const lowered = await expectWorn(context, 'right');
      expect(lowered['forearm-cuff']![2], 'the forearm cuff, lowered with the forearm').toBeLessThan(level['forearm-cuff']![2] - 5);
      expect(lowered['palm-hook']).toEqual(level['palm-hook']);
      await page.screenshot({ path: context.outputPath('arm-standard-right-elbow-moved.png') });
    },
  }, {
    id: 'arm-standard-right.worn',
    title: 'The arm assist worn by the person in a right arm design: the person is turned to their back, their side and their front, each naming only the worn parts that face the camera, and the layout\'s points are over them only while the layout is open',
    run: async (context) => {
      const { page, expect } = context;
      await startDesign(context, 'Right', '06');
      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      await expect(panel.getByRole('heading', { level: 3 })).toHaveText('Motors and cables');
      await expectWorn(context, 'right');
      await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
      await expect(panel.getByRole('heading', { level: 3 })).toHaveText('What the arm can lift');
      await expectWorn(context, 'right');
      // Each motor is in the view once, at its drum on the back: the two motor solids the document keeps at the joints,
      // inside the person's arm, are left out while the worn picture stands for them.
      const viewport = page.getByRole('application', { name: '3D viewport' });
      await expect(viewport, 'no motor solid at a joint while the arm assist is shown worn').not.toHaveAttribute('data-solids');
      const explode = page.getByRole('button', { name: 'Explode', exact: true });
      await expect(explode, 'Explode is off with a reason while there is no solid in the view to move').toHaveAttribute('aria-disabled', 'true');

      const turn = page.getByRole('group', { name: 'Turn the person' });
      const onTheFront = ['stop-button', 'chest-strap'], onTheBack = ['back-plate', 'battery', 'controller'];
      await turn.getByRole('button', { name: 'Back of the person' }).click();
      await expectNamed(context, 'back', onTheBack, [...onTheFront, 'waist-belt']);
      await page.screenshot({ path: context.outputPath('arm-standard-right-worn-back.png') });
      await turn.getByRole('button', { name: 'Side of the person' }).click();
      await expectNamed(context, 'side', ['shoulder-motor', 'elbow-motor', 'upper-cuff'], [...onTheFront, ...onTheBack]);
      await page.screenshot({ path: context.outputPath('arm-standard-right-worn-side.png') });
      await turn.getByRole('button', { name: 'Front of the person' }).click();
      await expectNamed(context, 'front', onTheFront, onTheBack);
      await page.screenshot({ path: context.outputPath('arm-standard-right-worn-front.png') });

      // A motor picked in the design tree: its card stops under the bar that turns the person, so neither covers the other.
      await page.getByRole('navigation', { name: 'Feature tree' }).getByRole('button', { name: /^NEMA 23/ }).first().click();
      const card = await page.getByRole('region', { name: 'Selected solid' }).boundingBox();
      const bar = await turn.boundingBox();
      expect(card!.y, 'the selected motor\'s card starts below the bar that turns the person').toBeGreaterThanOrEqual(bar!.y + bar!.height);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('region', { name: 'Selected solid' })).toHaveCount(0);

      // The layout opened from the standard: its points are over the worn person, the worn names give way to its own,
      // and both motors' solids are back at their joints, where the layout moves them.
      await expect(viewport).not.toHaveAttribute('data-layout-points');
      await panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: /^Step 4:/ }).click();
      await panel.getByRole('button', { name: 'Open the layout to move the motors' }).click();
      await expect(page.getByRole('complementary', { name: /^Layout/ })).toBeVisible();
      await expect(viewport).toHaveAttribute('data-layout-points', /^\{"/);
      await expect(viewport).toHaveAttribute('data-worn-named', '');
      await expect(viewport, 'both motors\' solids with the layout open').toHaveAttribute('data-solids', '2');
      await expect(explode, 'Explode is offered again with the solids in the view').not.toHaveAttribute('aria-disabled', 'true');
      await expectWorn(context, 'right');
      await page.getByRole('button', { name: 'Arm standard', exact: true }).click();
      await expect(panel).toBeVisible();
      await expect(viewport).not.toHaveAttribute('data-layout-points');
      await expect(viewport, 'no motor solid at a joint once the layout is closed').not.toHaveAttribute('data-solids');
      await expectNamed(context, 'front', onTheFront, onTheBack);
    },
  }, {
    id: 'arm-standard-right.short-forearm',
    title: 'A right arm measured with a tape for a child 105 cm tall: its forearm, drawn at 14.6% of that height, 153 mm, is too short for both of the forearm bar\'s ring bearing races, so the arm assist standard works nothing out, says above its steps that the arm is refused and says why on the step it opens on, and the child stands in the view wearing nothing',
    run: async (context) => {
      const { page, expect } = context;
      await openWorkspace(context);
      const dialog = await newDesign(context);
      await dialog.getByRole('button', { name: 'Design for a person' }).click();
      for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) await dialog.getByRole('button', { name: region, exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue' }).click();
      await dialog.getByRole('radio', { name: 'Right' }).check();
      await dialog.getByRole('button', { name: 'Measure their arm' }).click();
      const measure = page.getByRole('complementary', { name: 'Measure' });
      const field = (name: string) => measure.getByRole('textbox', { name, exact: true });
      // The smallest simulated arm's true sizes (sample arm 01), read at the places a 153 mm forearm has short of its elbow.
      for (const [index, [from, around, width]] of CHILD_READINGS.entries()) {
        await field(`Reading ${index + 1}, distance from wrist`).fill(from);
        await field(`Reading ${index + 1}, around`).fill(around);
        await field(`Reading ${index + 1}, width`).fill(width);
      }
      const viewport = page.getByRole('application', { name: '3D viewport' });
      await expect(viewport).toHaveAttribute('data-measured-sections', String(CHILD_READINGS.length));
      await measure.getByRole('button', { name: 'Close measurements' }).click();

      await page.getByRole('button', { name: /^Designing for a person: / }).click();
      const person = page.getByRole('complementary', { name: 'Designing for a person' });
      const height = person.getByRole('spinbutton', { name: 'Standing height' });
      await height.fill('105');
      await height.press('Enter');
      await person.getByRole('button', { name: 'Open the arm assist standard' }).click();

      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      await expect(panel.getByRole('heading', { level: 3 }), 'the standard opens on its first step').toHaveText('Body and size');
      await expect(panel.getByRole('alert')).toHaveText(SHORT_FOREARM);
      await expect(panel.getByRole('status'), 'the line above the steps says the measured arm is refused').toHaveText('No design code: this arm is refused. Step 1 says why.');
      await expect(viewport).toHaveAttribute('data-body-shown', 'standing');
      await expect(viewport).toHaveAttribute('data-body-height', '1050');
      await expect(viewport, 'nothing is worn on a forearm the standard works nothing out for').not.toHaveAttribute('data-worn-shown');
      await page.screenshot({ path: context.outputPath('arm-standard-right-short-forearm.png') });
    },
  }],
};

/** The everyday activities in the order the bar lists them: what is round the person in each, as the view names it, and
 * the moment of it last checked, its furthest (docs/arm-assist-standard.md, "Out of the wearer's way"). */
const ACTIVITIES = [
  { id: 'rest', label: 'Arm at rest', around: '', furthest: 0 },
  { id: 'walk', label: 'Walk', around: '', furthest: 0.5 },
  { id: 'mouth', label: 'Hand to mouth', around: 'chair table', furthest: 0.5 },
  { id: 'comb', label: 'Comb the hair', around: '', furthest: 0.5 },
  { id: 'wash', label: 'Wash under the arm', around: '', furthest: 0.5 },
  { id: 'reach', label: 'Reach forward', around: 'chair table', furthest: 0.5 },
  { id: 'across', label: 'Reach across', around: 'chair table', furthest: 0.5 },
  { id: 'shelf', label: 'Reach up', around: '', furthest: 0.5 },
  { id: 'behind', label: 'Behind the back', around: '', furthest: 0.5 },
  { id: 'chair', label: 'Sit back', around: 'chair armrests', furthest: 0 },
  { id: 'car', label: 'Car seat', around: 'car-seat', furthest: 0 },
  { id: 'doorway', label: 'Doorway', around: 'doorway', furthest: 0.5 },
  { id: 'bed', label: 'Lie in bed', around: 'bed', furthest: 0 },
  { id: 'coat', label: 'Put on a coat', around: '', furthest: 0.5 },
  { id: 'bend', label: 'Bend fully', around: '', furthest: 0.5 },
  { id: 'lift', label: 'Assisted lift', around: '', furthest: 1 },
] as const;
/** The step's checks, in the order the panel lists them. */
const EVERYDAY_CHECKS = [
  'Presses only where it is worn', 'Cables clear of the inside of the elbow', 'Cables clear of the armpit', 'Cables clear of the neck', 'Cables clear of the face',
  'Cuffs clear of each other at full bend', 'The device’s joints follow the arm’s', 'Warm motors off the skin', 'Clear of the chair', 'Clear of the armrests',
  'Clear of a car seat', 'No higher than the head', 'Clear of the table', 'Clear of the door frame', 'Narrower than an accessible doorway', 'Clear of the bed',
  'Fits under a coat sleeve', 'Put on and taken off with one hand', 'Shoulder straps press lightly', 'Off for CPR within 10 s',
];
/** The checks the design passes on every simulated arm; the others still fail on some or all of them (docs/arm-assist-standard.md). */
const PASSING_EVERYDAY = EVERYDAY_CHECKS.filter(label => ![
  'Fits under a coat sleeve',
].includes(label));
/** Every fastening the one-hand check reads, as its sentence names them: each buckle, and each strap of both cuffs. */
const FASTENINGS = [
  'the chest strap buckle', 'the waist belt buckle', 'the upper arm cuff strap nearest the elbow', 'the upper arm cuff strap nearest the shoulder',
  'the forearm cuff strap nearest the elbow', 'the forearm cuff strap nearest the wrist',
];
/** A reach the person stops short of a study's angles, as the panel and the activity bar word it. */
const STOP_WORDS = /^The [a-z ()]+? meets the [a-z ]+, so the person stops at shoulder .+, elbow bent \d+°, short of the study’s shoulder .+, elbow bent \d+°\.$/;
/** A check's figure: a depth or a gap in millimetres, for the straps a pressure in kilopascals, or for taking it off, a
 * time in seconds. */
const FIGURE: Readonly<Record<string, RegExp>> = { 'Shoulder straps press lightly': /\d kPa\b/, 'Off for CPR within 10 s': /\d s\b/ };
/** Where a limit, or the angles of the activity its figure is read in, come from: a study with its year and link, or a doc. */
const CITED = /(\b(19|20)\d{2}\b.*https:\/\/)|docs\/[a-z-]+\.md/;

/**
 * The standard's step "Out of the wearer's way" for a new design with a simulated arm: the arm drawn, the step opened and
 * worked out in the app on the person wearing the arm assist, and each check read Pass or Fail in millimetres, in an
 * activity at an angle, with where its limit comes from and, failing, what would make it pass; the palm hook listed as
 * left where it is and judged by none of them. The step's verdict is its own: the result in the last step is `result`,
 * as it was before this step was added, with the step's checks read beside it. The reaches the person stops short, where
 * the hand or what is worn on the forearm or the hand meets the body, are listed in words. Answers the labels of the checks that fail, and the
 * words of each reach stopped short by its activity's label. `heightCm` is the person's standing height where it is not
 * the 175 cm a design starts with, and `passing` the checks held to Pass for that person.
 */
async function readEveryday(context: StepContext, side: 'Left' | 'Right', sampleArm: string, name: string, result: string, { heightCm, passing = PASSING_EVERYDAY }: { heightCm?: number; passing?: readonly string[] } = {}): Promise<{ fails: string[]; stops: Record<string, string> }> {
  const { page, expect } = context;
  await startDesign(context, side, sampleArm);
  if (heightCm) await standAt(context, heightCm);
  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  const title = panel.getByRole('heading', { level: 3 });
  const step = (number: number) => panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
  await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
  await expect(title).toHaveText('What the arm can lift');
  await expect(step(8)).toHaveAccessibleName(/^Step 8: Out of the wearer’s way, /);
  await step(8).click();
  await expect(title).toHaveText('Out of the wearer’s way');
  // What the step is for, said on the panel before anything is read.
  await expect(panel).toContainText('The arm assist worn through everyday activities, from eating to lying in bed');
  // The step's own status, not the design code above the steps, which is a status too.
  const status = panel.getByRole('region', { name: 'Out of the wearer’s way' }).getByRole('status');
  await expect(status).toHaveText(/^(\d+ of 20 checks of this step fail\. They are not yet part of the result in step 9\.|All 20 checks of this step pass\.)$/, { timeout: 90_000 });
  const rows = panel.getByRole('list', { name: 'Checks of out of the wearer’s way' }).getByRole('listitem');
  const read = await rows.evaluateAll(items => items.map(item => ({
    verdict: item.querySelector('.measure-hand-verdict')?.textContent ?? '', label: item.querySelector('strong')?.textContent ?? '',
    text: item.querySelector('p')?.textContent ?? '', fix: item.querySelector('.standard-remedy')?.textContent ?? null, basis: item.querySelector('details p')?.textContent ?? '',
  })));
  expect(read.map(row => row.label)).toEqual(EVERYDAY_CHECKS);
  // What the design decisions have made pass reads Pass; any of these failing again undoes one of them.
  expect(read.filter(row => passing.includes(row.label) && row.verdict !== 'Pass').map(row => `${row.label}: ${row.text}`)).toEqual([]);
  // A strap left out of the reading would let the check pass without it.
  const oneHand = read.find(row => row.label === 'Put on and taken off with one hand')!;
  for (const fastening of FASTENINGS) expect(oneHand.text, `the one-hand check reads ${fastening}`).toContain(fastening);
  for (const row of read) {
    expect(row.verdict, row.label).toMatch(/^(Pass|Fail)$/);
    // The figure, the activity it is read in, and the limit it is held to.
    expect(row.text, row.label).toMatch(FIGURE[row.label] ?? /\d mm/);
    expect(row.text, row.label).toMatch(/ Limit: .+\.$/);
    expect(row.basis, row.label).toMatch(CITED);
    expect(`${row.text}${row.basis}${row.fix ?? ''}`, row.label).not.toMatch(/palm hook/i);
    if (row.verdict === 'Fail') expect(row.fix, row.label).toMatch(/^To pass: .*\d (mm|s)\b/);
    else expect(row.fix, row.label).toBeNull();
  }
  const fails = read.filter(row => row.verdict === 'Fail').map(row => row.label);
  await expect(status).toHaveText(fails.length ? `${fails.length} of 20 checks of this step fail. They are not yet part of the result in step 9.` : 'All 20 checks of this step pass.');
  await expect(step(8)).toHaveAccessibleName(`Step 8: Out of the wearer’s way, ${fails.length ? 'fails' : 'passes'}`);
  await expect(panel.getByText('Left where it is and not judged: palm hook.')).toBeVisible();
  const stopped = await panel.getByRole('group', { name: 'Reaches stopped short' }).getByRole('listitem').evaluateAll(items => items.map(item => {
    const label = item.querySelector('strong')!.textContent!;
    return [label.replace(/\.$/, ''), item.textContent!.slice(label.length).trim()] as const;
  }));
  const stops = Object.fromEntries(stopped);
  for (const [label, words] of stopped) {
    expect(ACTIVITIES.map(activity => activity.label), 'a reach stopped short is one of the activities').toContain(label);
    expect(words, label).toMatch(STOP_WORDS);
  }
  // On each of the six simulated arms the hand meets the body washing under the other arm (docs/arm-assist-standard.md,
  // decision 8), so the step lists at least that.
  expect(Object.keys(stops), 'washing under the other arm stops short').toContain('Wash under the arm');
  // Where a limit comes from opens under its check.
  const first = rows.first();
  await first.getByText('Where the limit comes from').click();
  await expect(first.locator('details p')).toBeVisible();
  writeFileSync(context.outputPath(`arm-everyday-${name}-checks.json`), JSON.stringify({ checks: read, stops }, null, 2));
  await page.screenshot({ path: context.outputPath(`arm-everyday-${name}-checks.png`) });
  // What a day of wearing it asks of this step, beside its checks: the elbow's pinch, which the elbow guard's plates cover
  // on every simulated arm, with why it matters, and the noise at the ear stated as a limit, worked out on the worn body.
  const day = panel.getByRole('list', { name: 'Day to day checks' }).getByRole('listitem');
  await expect(day).toHaveCount(1);
  await expect(day).toContainText(/^PassNo finger caught at the elbow hinge.*\d mm.*The elbow guard covers it: .*Why it matters: /);
  const stated = panel.getByRole('list', { name: 'Limits stated' }).getByRole('listitem');
  await expect(stated).toHaveText(/^LimitQuiet at the earStanding, the .+ \d+ mm .*at most \d+(\.\d)? dBA measured 1 m away\./);
  await panel.getByRole('heading', { name: 'Day to day', level: 4 }).evaluate(heading => heading.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: context.outputPath(`arm-everyday-${name}-day-to-day.png`) });

  await step(9).click();
  await expect(title).toHaveText('Pass or fail, design code and parts');
  await expect(panel.getByRole('region', { name: 'Pass or fail, design code and parts' }).getByRole('status')).toHaveText(result);
  await expect(panel).toContainText(`Out of the wearer’s way, step 8: read beside the result, not yet part of it. ${fails.length} of 20 fail.`);
  await expect(panel.getByRole('list', { name: 'Out of the wearer’s way', exact: true }).getByRole('listitem')).toHaveCount(20);
  // Every step's day-to-day checks together, and the limits stated: the design's own, and the worn body's at the ear.
  await expect(panel.getByRole('list', { name: 'Day to day checks' }).getByRole('listitem')).toHaveCount(6);
  await expect(panel.getByRole('list', { name: 'Limits stated' }).getByRole('listitem')).toHaveText([/^LimitKeeps splashed water out/, /^LimitQuiet at the ear/]);
  await panel.getByRole('list', { name: 'Day to day checks' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: context.outputPath(`arm-everyday-${name}-summary.png`) });
  await step(8).click();
  return { fails, stops };
}

/**
 * What keeps the name of the part nearest the skin from showing in the view, as a person sees it: not named there, not
 * whole inside the view, or covered by a bar over the view or by another name or chip in it. Nothing, where it shows.
 */
const markedNameUnseen = (page: StepContext['page']) => page.evaluate(() => {
  const name = document.querySelector<HTMLElement>('.measure-label.is-marked');
  if (!name?.checkVisibility()) return ['the marked part is not named in the view'];
  const box = name.getBoundingClientRect(), view = document.querySelector('canvas[aria-label="3D viewport"]')!.getBoundingClientRect();
  const unseen: string[] = [];
  if (box.left < view.left || box.right > view.right || box.top < view.top || box.bottom > view.bottom) unseen.push('its name is not whole inside the view');
  for (const other of document.querySelectorAll('[data-workspace-overlay], .measure-label, .layout-label, .motion-glyph')) {
    if (other === name || !other.checkVisibility()) continue;
    // A drawing over the view, as the view cube is, covers what it draws, not the whole of its square.
    const covering = other instanceof SVGSVGElement ? [...other.children].map(drawn => drawn.getBoundingClientRect()) : [other.getBoundingClientRect()];
    if (covering.some(at => at.left < box.right && box.left < at.right && at.top < box.bottom && box.top < at.bottom)) unseen.push(`${other.getAttribute('aria-label') ?? other.textContent} covers its name`);
  }
  return unseen;
});

/**
 * The activity bar: opened from the step, each activity picked in turn on the person wearing the arm assist, with what
 * is round them in it drawn in the view and the part nearest the skin marked there and named on the bar. `motion` plays
 * each from its start to its end; under reduced motion nothing plays, and each is shown at its furthest moment. `pictures`
 * are the activities photographed. A reach the panel lists as stopped short, in `stops`, says so on the bar in the same
 * words; any other says nothing of stopping. Closed, the person stands as the design has them again.
 */
async function playEveryday(context: StepContext, name: string, motion: boolean, activities: readonly (typeof ACTIVITIES)[number][], pictures: readonly string[], stops: Record<string, string>): Promise<void> {
  const { page, expect } = context;
  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  const viewport = page.getByRole('application', { name: '3D viewport' });
  const bar = page.getByRole('region', { name: 'Everyday activities' });
  const play = panel.getByRole('button', { name: 'Play the activities' });
  await play.click();
  await expect(bar).toBeVisible();
  await expect(play, 'the bar is open already').toBeDisabled();
  await expect(viewport).toHaveAttribute('data-activity-shown', 'rest');
  // The bar sits over the view's left, clear of the panel on its right.
  const [over, beside] = [(await bar.boundingBox())!, (await panel.boundingBox())!];
  expect(over.x + over.width, 'the activity bar is clear of the standard\'s panel').toBeLessThanOrEqual(beside.x);
  await expect(bar).toContainText('Simulated person, not a real one. Nothing is saved.');
  const slider = bar.getByRole('slider', { name: 'Moment of the activity' });
  for (const activity of activities) {
    const choice = bar.getByRole('group', { name: 'Activity' }).getByRole('button', { name: activity.label, exact: true });
    // An activity of a second can be over before an assertion reads it, so the bar's button and moment are kept at each change.
    if (motion) await page.evaluate(() => {
      const bar = document.querySelector('[aria-label="Everyday activities"]')!;
      const seen: { button: string; percent: number }[] = [];
      const watch = new MutationObserver(() => seen.push({
        button: bar.querySelector('.motion-bar-controls button')!.textContent!,
        percent: Number(bar.querySelector('.activity-bar-time')!.textContent!.replace('%', '')),
      }));
      watch.observe(bar, { subtree: true, childList: true, characterData: true, attributes: true });
      Object.assign(window, { activityPlayed: { seen, stop: () => watch.disconnect() } });
    });
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await expect(viewport).toHaveAttribute('data-activity-shown', activity.id);
    if (activity.around) await expect(viewport).toHaveAttribute('data-surroundings', activity.around);
    else await expect(viewport).not.toHaveAttribute('data-surroundings');
    if (motion) {
      // Played from its start, it moves on through the motion and stops at its end, to be played again.
      await expect(bar.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 10_000 });
      await expect(viewport).toHaveAttribute('data-activity-share', '1.00');
      const seen = await page.evaluate(() => {
        const played = (window as unknown as { activityPlayed: { seen: { button: string; percent: number }[]; stop: () => void } }).activityPlayed;
        played.stop();
        return played.seen;
      });
      const played = seen.slice(seen.findIndex(moment => moment.button === 'Pause'));
      expect(played[0], `${activity.label} starts from its start, to be paused`).toEqual({ button: 'Pause', percent: 0 });
      expect(played.at(-1), `${activity.label} stops at its end`).toEqual({ button: 'Play again', percent: 100 });
      const percents = played.map(moment => moment.percent);
      expect(percents, `${activity.label} only moves on`).toEqual([...percents].sort((a, b) => a - b));
      expect(percents.some(percent => percent > 0 && percent < 100), `${activity.label} goes through its motion`).toBe(true);
      expect(played.every(moment => moment.button === 'Pause' || moment.percent === 100), `${activity.label} can be paused until its end`).toBe(true);
      await slider.fill(String(activity.furthest));
    } else await expect(bar.getByRole('button', { name: /^Play/ })).toHaveCount(0);
    await expect(viewport).toHaveAttribute('data-activity-share', activity.furthest.toFixed(2));
    await expect(slider).toHaveAttribute('aria-valuetext', `${Math.round(activity.furthest * 100)}% through`);
    // Beside the worn arm's angles, the bar leaves out where the arm stops.
    const stop = bar.locator('[data-stop]'), words = stops[activity.label];
    if (words) {
      await expect(stop.locator('dt')).toHaveText('Stops short of the study');
      await expect(stop.locator('dd')).toHaveText(words.replace(/, so the person stops at .+?, short of /, ', short of '));
    } else await expect(stop).toHaveCount(0);
    // The part nearest the skin: named on the bar, and marked and named in the view, its name showing even where the
    // measured arm's names would sit over and under it, as on the small right arm in the doorway.
    const nearest = bar.getByRole('definition').filter({ hasText: / mm/ });
    await expect(nearest).toHaveText(/^.+, \d+(\.\d)? mm (from|into) the skin$/);
    const marked = await bar.locator('[data-marked]').getAttribute('data-marked');
    await expect(viewport).toHaveAttribute('data-worn-marked', marked!);
    await expect(page.locator('.measure-label.is-marked')).toHaveText((await nearest.textContent())!.replace(/, (\S+ mm (from|into) the skin)$/, ' · nearest, $1'));
    await expect.poll(() => markedNameUnseen(page), `${activity.label}: the name of the part nearest the skin shows in the view`).toEqual([]);
    await expect(bar.getByRole('region', { name: 'Checks in this activity' })).toContainText(/^(Every out-of-the-way check passes in this activity\.|Fails here: .+)$/);
    if (pictures.includes(activity.id)) await page.screenshot({ path: context.outputPath(`arm-everyday-${name}-${activity.id}.png`) });
  }
  if (motion) {
    // Closing the standard with the bar open must not bring the bar back when the standard is opened again.
    await panel.getByRole('button', { name: 'Close the arm assist standard' }).click();
    await expect(panel).toHaveCount(0);
    await page.getByRole('button', { name: /^Arm standard/ }).click();
    await expect(panel).toBeVisible();
    // The standard opens on its first step; the checks are worked out again before the bar could show itself, so Play being offered again means it stayed away.
    await panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: /^Step 8:/ }).click();
    await expect(play).toBeEnabled();
  } else {
    await bar.getByRole('button', { name: 'Close the everyday activities' }).click();
  }
  await expect(bar).toHaveCount(0);
  await expect(viewport).not.toHaveAttribute('data-activity-shown');
  await expect(viewport).not.toHaveAttribute('data-surroundings');
  await expect(play).toBeEnabled();
}

/**
 * Out of the wearer's way: the standard's step that wears the arm assist through everyday activities on the lifelike
 * body, read in the panel for the simulated arms 01, 12 and 24 and a right arm, and the activity bar that plays each
 * activity in the view (the ask: checks that sample each activity along its motion, read in the panel with their figures
 * and sources, and a bar to play each activity on the worn body with the nearest part marked).
 */
export const armEverydayJourney: Journey = {
  id: 'arm-everyday',
  title: 'The arm assist worn through everyday activities: the standard\'s out-of-the-way checks read on three simulated arms and a right arm, and each activity played on the person wearing it',
  steps: [{
    id: 'arm-everyday.median',
    title: 'The median simulated arm (sample arm 12): its out-of-the-way checks read Pass or Fail with their figures and sources, beside a result they leave as it was, then each of the sixteen activities played on the person wearing the arm assist, with what is round them and the part nearest the skin marked',
    run: async (context) => {
      await context.page.emulateMedia({ reducedMotion: 'no-preference' });
      const { fails, stops } = await readEveryday(context, 'Left', '12', 'median', `All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`);
      context.memory['arm-everyday-fails-median'] = fails.join('; ');
      await playEveryday(context, 'median', true, ACTIVITIES, ['mouth', 'behind', 'wash', 'bend', 'chair', 'car', 'doorway', 'bed', 'lift'], stops);
      await expectStanding(context, 'left');
      await expectWorn(context, 'left');
    },
  }, {
    id: 'arm-everyday.small-large',
    title: 'The small and the large simulated arms (sample arms 01 and 24): each one\'s out-of-the-way checks read with their figures and sources, and the doorway and the bed shown still under reduced motion',
    run: async (context) => {
      // Steps share one page, so the motion the step before asked for is put back.
      await context.page.emulateMedia({ reducedMotion: 'reduce' });
      for (const [arm, name] of [['01', 'small'], ['24', 'large']] as const) {
        const { stops } = await readEveryday(context, 'Left', arm, name, `All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`);
        await playEveryday(context, name, false, ACTIVITIES.filter(activity => activity.id === 'doorway' || activity.id === 'bed'), ['doorway'], stops);
      }
    },
  }, {
    id: 'arm-everyday.right',
    title: 'A right arm (sample arm 06): its out-of-the-way checks read with their figures and sources, and the activities that reach across the body, behind it and up shown on the right side',
    run: async (context) => {
      await context.page.emulateMedia({ reducedMotion: 'reduce' });
      const { stops } = await readEveryday(context, 'Right', '06', 'right', `All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`);
      await playEveryday(context, 'right', false, ACTIVITIES.filter(activity => ['across', 'behind', 'shelf', 'mouth'].includes(activity.id)), ['across', 'behind', 'mouth'], stops);
      await expectStanding(context, 'right');
    },
  }],
};

/**
 * Out of the wearer's way on the smallest and the largest right arms, the two of the six simulated arms the standard is
 * held to that `arm-everyday` does not read. A journey of its own, since in `arm-everyday` they would take its job past
 * its share of the job's limit.
 */
export const armEverydayRightJourney: Journey = {
  id: 'arm-everyday-right',
  title: 'The arm assist worn through everyday activities on the small and the large right arms: the standard\'s out-of-the-way checks read on each, and the doorway and the bed shown',
  steps: [{
    id: 'arm-everyday-right.small-large',
    title: 'The small and the large right simulated arms (sample arms 03 and 22): each one\'s out-of-the-way checks read with their figures and sources, and the doorway and the bed shown still under reduced motion',
    run: async (context) => {
      await context.page.emulateMedia({ reducedMotion: 'reduce' });
      for (const [arm, name] of [['03', 'small-right'], ['22', 'large-right']] as const) {
        const { stops } = await readEveryday(context, 'Right', arm, name, `All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`);
        await playEveryday(context, name, false, ACTIVITIES.filter(activity => activity.id === 'doorway' || activity.id === 'bed'), ['doorway'], stops);
      }
    },
  }],
};

/** The standing height of the shorter person the bed is read for, cm. A back is as deep behind the shoulder as its
 * person's height makes it, and the motors, drums and pulleys the back frame carries are one size, so the frame stands
 * nearer the shoulder for a shorter person (docs/arm-assist-standard.md, design decision 23). */
const SHORT_CM = 155;
/** What that person's two large arms are held to. At this height the shoulder's abduction link still presses into the
 * forearm bent fully and the other hand does not reach the chest strap's buckle. Its yoke, a ring round the upper arm
 * that the back does not carry, also meets the mattress: on arm 24 the bed check fails by it, and on arm 22 its lowest
 * corner lies between the corners the check reads, which still read it clear (docs/arm-assist-standard.md, design
 * decision 20). */
const SHORT_LARGE_PASSING = PASSING_EVERYDAY.filter(label => !['Presses only where it is worn', 'Put on and taken off with one hand', 'Clear of the bed'].includes(label));
/** A simulated arm on that person: the sample arm, the name its pictures take, and `large` for the two large arms, held
 * to `SHORT_LARGE_PASSING`, whose bed check may fail naming the shoulder abduction link and no other part. */
interface ShortArm { arm: string; name: string; large?: boolean }
const BED_CLEAR = /^The nearest part to the mattress is the .+, \d+(\.\d)? mm clear, in lie in bed \(.+\)\. Limit: 0 mm\.$/;
const BED_YOKE = /^In lie in bed \(.+\), the shoulder abduction link reaches \d+(\.\d)? mm into the mattress\. Limit: 0 mm\.$/;
const LYING_CLEAR = /^Every out-of-the-way check passes in this activity\.$/;
const LYING_YOKE = /^Fails here: Clear of the bed\. The shoulder abduction link, \d+(\.\d)? mm into the mattress\.$/;
const either = (a: RegExp, b: RegExp) => new RegExp(`${a.source}|${b.source}`);

/**
 * Simulated arms on a person 1550 mm tall, each in a design of its own: the standing height typed in the person panel,
 * the arm drawn to it, the out-of-the-way step read with its bed check naming the part nearest the mattress and how far
 * clear of it that is, and the person shown lying in bed wearing the arm assist, the activity bar saying no check fails
 * there. On a large arm the bed check may fail instead, naming the shoulder's abduction link and nothing the back
 * carries. The check names one part, the one furthest in, so on those two arms it is the unit test of every corner
 * (src/measure/arm/everyday.test.ts) that holds each part the back carries out of the mattress.
 */
async function lieInBedShort(context: StepContext, side: 'Left' | 'Right', arms: readonly ShortArm[]): Promise<void> {
  const { page, expect } = context;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  const viewport = page.getByRole('application', { name: '3D viewport' });
  const bar = page.getByRole('region', { name: 'Everyday activities' });
  for (const { arm, name, large = false } of arms) {
    await readEveryday(context, side, arm, name, `All ${CHECKS['hand-standard']} checks pass. This design is to the standard.`, { heightCm: SHORT_CM, passing: large ? SHORT_LARGE_PASSING : PASSING_EVERYDAY });
    const bed = panel.getByRole('list', { name: 'Checks of out of the wearer’s way' }).getByRole('listitem').filter({ hasText: 'Clear of the bed' });
    await bed.scrollIntoViewIfNeeded();
    await page.screenshot({ path: context.outputPath(`arm-everyday-${name}-bed-check.png`) });
    const reading = bed.locator('p').first();
    await expect(reading).toHaveText(large ? either(BED_CLEAR, BED_YOKE) : BED_CLEAR);
    const yoke = BED_YOKE.test((await reading.innerText()).replace(/\s+/g, ' ').trim());

    await panel.getByRole('button', { name: 'Play the activities' }).click();
    await bar.getByRole('group', { name: 'Activity' }).getByRole('button', { name: 'Lie in bed', exact: true }).click();
    await expect(viewport).toHaveAttribute('data-activity-shown', 'bed');
    await expect(viewport).toHaveAttribute('data-surroundings', 'bed');
    const here = bar.getByRole('region', { name: 'Checks in this activity' });
    await here.scrollIntoViewIfNeeded();
    await page.screenshot({ path: context.outputPath(`arm-everyday-${name}-bed.png`) });
    await expect(here).toHaveText(yoke ? LYING_YOKE : LYING_CLEAR);
    await bar.getByRole('button', { name: 'Close the everyday activities' }).click();
    await expect(bar).toHaveCount(0);
  }
}

/**
 * Lying in bed for a person 1550 mm tall, on all six simulated arms the standard is held to: the bed check fails on
 * nothing the back carries. A journey of its own, since the other everyday journeys read a person 1750 mm tall and have
 * no room left in their jobs' limits.
 */
export const armEverydayShortJourney: Journey = {
  id: 'arm-everyday-short',
  title: 'The arm assist on a person 1550 mm tall: the standing height typed in the person panel, the out-of-the-way checks read on all six simulated arms with the bed check failing on nothing the back carries, and each person shown lying in bed',
  steps: [{
    id: 'arm-everyday-short.left',
    title: 'The small, the median and the large left simulated arms (sample arms 01, 12 and 24) on a person 1550 mm tall: the height typed in the person panel, the arm drawn to it, Clear of the bed read with the nearest part and its distance, and lying in bed shown; on the large arm the check may still fail, naming only the shoulder abduction link, which the back does not carry',
    run: context => lieInBedShort(context, 'Left', [{ arm: '01', name: 'short-small' }, { arm: '12', name: 'short-median' }, { arm: '24', name: 'short-large', large: true }]),
  }, {
    id: 'arm-everyday-short.right',
    title: 'The small, the median and the large right simulated arms (sample arms 03, 06 and 22) on a person 1550 mm tall: the height typed in the person panel, the arm drawn to it, Clear of the bed read with the nearest part and its distance, and lying in bed shown; on the large arm the check may fail, naming only the shoulder abduction link, which the back does not carry',
    run: context => lieInBedShort(context, 'Right', [{ arm: '03', name: 'short-small-right' }, { arm: '06', name: 'short-median-right' }, { arm: '22', name: 'short-large-right', large: true }]),
  }],
};


/** The median arm's out-of-the-way step in a US customary project and the arm tried in use after it, in a journey of
 * their own: with `arm-everyday` the first would take that job past its share of its limit. */
export const armEverydayUsJourney: Journey = {
  id: 'arm-everyday-us',
  title: 'The arm assist worn through everyday activities and tried in use in a US customary project: a check sentence, a step decision, the activity bar and the in-use bar’s faults, repairs and log read in US units',
  steps: [{
    id: 'arm-everyday-us.median',
    title: 'The median simulated arm (sample arm 12) in a US customary project: step 8 reads a check sentence, a step decision and the activity bar, with the part nearest the skin and the 3D mark naming it, in inches and pounds-force and no millimetres',
    run: async (context) => {
      const { page, expect } = context;
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await startDesign(context, 'Left', '12');
      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      const step = (number: number) => panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
      await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
      await step(8).click();
      await expect(panel.getByRole('heading', { level: 3 })).toHaveText('Out of the wearer’s way');
      const checks = panel.getByRole('list', { name: 'Checks of out of the wearer’s way' }).getByRole('listitem');
      await expect(checks).toHaveCount(20, { timeout: 60_000 });
      await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'US customary' });
      // A check sentence: its figures in inches, none left in millimetres.
      const chair = checks.filter({ hasText: 'Clear of the chair' });
      await expect(chair).toContainText(/\d in\b/);
      await expect(chair).not.toContainText(/\bmm\b/);
      // What a step decided, read in the step before it: its lengths in inches too.
      await step(5).click();
      const decided = panel.locator('.standard-decided dd');
      await expect(decided.first()).toBeVisible();
      const words = (await decided.allTextContents()).join(' | ');
      expect(words, 'a step decision is in inches or pounds-force').toMatch(/\d (in|lbf|ft)\b/);
      expect(words, 'a step decision leaves no figure in millimetres').not.toMatch(/\bmm\b/);
      await step(8).click();
      await panel.getByRole('button', { name: 'Play the activities' }).click();
      const bar = page.getByRole('region', { name: 'Everyday activities' });
      await expect(bar).toBeVisible();
      for (const label of ['Sit back', 'Wash under the arm', 'Reach forward']) {
        await bar.getByRole('group', { name: 'Activity' }).getByRole('button', { name: label, exact: true }).click();
        const nearest = bar.getByRole('definition').filter({ hasText: / (from|into) the skin$/ });
        await expect(nearest, `${label}: the part nearest the skin`).toHaveText(/^.+, \d+(\.\d+)? in (from|into) the skin$/);
        // The 3D mark names the same part in the same units.
        await expect(page.locator('.measure-label.is-marked')).toHaveText((await nearest.textContent())!.replace(/, (\S+ in (from|into) the skin)$/, ' · nearest, $1'));
        await expect(bar).not.toContainText(/\bmm\b/);
      }
      // A failing check on the bar, where an activity has one, gives how far in inches.
      const fails = bar.getByRole('region', { name: 'Checks in this activity' }).locator('li');
      for (const text of await fails.allTextContents()) expect(text).not.toMatch(/\bmm\b/);
      await page.screenshot({ path: context.outputPath('arm-everyday-us-bar.png') });
    },
  }, {
    id: 'arm-everyday-us.in-use',
    title: 'The arm assist in use in that US customary project: a hot shoulder motor and a broken elbow cable made to happen, read as a helper and their repairs opened, the cable\'s recorded as a technician, with each reading, limit, check, pull and cut length in °F, pounds-force, inches and feet',
    run: async (context) => {
      const { page, expect } = context;
      // A tall window, so the bar shows each of its parts whole for its picture.
      await page.setViewportSize({ width: 1440, height: 1400 });
      await page.getByRole('complementary', { name: 'Arm assist standard' }).getByRole('button', { name: 'Try it in use' }).click();
      const bar = page.getByRole('region', { name: 'Arm assist in use' });
      const said = bar.getByRole('status'), roles = bar.getByRole('group', { name: 'Looking as' });
      const make = async (fault: string) => {
        await bar.getByLabel('Make a fault happen').selectOption({ label: fault });
        await bar.getByRole('button', { name: 'Make it happen' }).click();
      };
      /** A figure left in a metric unit: degrees Celsius, millimetres, newtons, newton metres or kilograms. */
      const metric = /\d (°C|mm|N|N·m|kg)(?![\w·])/;
      /** What a part of the bar says besides arm 12's shoulder motor and the cord, which keep their parts library names. */
      const besidesNames = async (part: Locator) => (await part.textContent())!.replaceAll('NEMA 23 stepper motor, 1.24 N·m (23HS22-2804S)', '').replaceAll('3.2 mm (1/8 in) HMPE braided cord', '');

      // The hot motor: 74 °C is 165.2 °F, past a limit of 70 °C, 158 °F.
      await make('Shoulder motor too hot');
      await expect(said).toHaveText('Shoulder motor too hot made to happen: winding temperature 165 °F, past 158 °F.');
      await roles.getByRole('button', { name: 'Helper' }).click();
      const faults = bar.getByRole('region', { name: 'Faults' });
      const hot = faults.getByRole('listitem').filter({ hasText: 'Shoulder motor too hot' });
      await expect(hot).toContainText('Read 165 °F, past 158 °F.');
      await hot.getByText('Where the limit comes from').click();
      await expect(hot.locator('details p')).toHaveText(/so 158 °F is set to be checked against the maker’s figure\.$/);
      await bar.screenshot({ path: context.outputPath('arm-in-use-us-fault.png') });
      await hot.getByRole('button', { name: 'Open the repair' }).click();
      const repair = bar.getByRole('region', { name: 'Repair' });
      const told = (heading: string) => repair.locator(`dt:text-is("${heading}") + dd`);
      await expect(told('Check afterwards')).toHaveText('Ten minutes of lifts at the usual help: the winding stays under 158 °F.');
      expect(await besidesNames(repair), 'the motor’s repair leaves no figure in metric').not.toMatch(metric);
      await repair.screenshot({ path: context.outputPath('arm-in-use-us-repair-motor.png') });

      // The broken cable: the cord's 10,231 N is the 2,300 lbf its maker gives, and each eye splice's 150 mm is 5.91 in.
      await make('Elbow cable slack or broken');
      // The stop holds the arm 2 s and lowers it from level over 9 s, in real time, and the bar's lines above the repair
      // change when it is down: the repair and its pictures wait for that.
      await expect(bar).toHaveAttribute('data-phase', 'down', { timeout: 20_000 });
      await faults.getByRole('listitem').filter({ hasText: 'Elbow cable slack or broken' }).getByRole('button', { name: 'Open the repair' }).click();
      await expect(repair.getByRole('heading')).toHaveText('Repair: Elbow cable slack or broken');
      await expect(told('How to tell')).toHaveText(/It carries at most [\d.,]+ lbf against the 2,300 lbf it breaks at\.$/);
      await expect(told('Spares')).toHaveText(/^3\.2 mm \(1\/8 in\) HMPE braided cord, [\d.]+ (in|ft): the [\d.]+ (in|ft) route and 5\.91 in at each end for its eye splice, from the parts library$/);
      expect(await besidesNames(faults), 'the two faults leave no figure in metric').not.toMatch(metric);
      expect(await besidesNames(repair), 'the cable’s repair leaves no figure in metric').not.toMatch(metric);
      await repair.screenshot({ path: context.outputPath('arm-in-use-us-repair-cable.png') });

      // Recorded by a technician, the repair on the overview names the cord the same way and its log reads in °F.
      await roles.getByRole('button', { name: 'Technician' }).click();
      await repair.getByRole('button', { name: 'Record the repair' }).click();
      await expect(said).toHaveText('Repair recorded: elbow cable slack or broken is cleared.');
      const overview = bar.getByRole('region', { name: 'Overview' });
      await expect(overview.getByRole('list', { name: 'Repairs' })).toContainText(/Repaired: elbow cable slack or broken at \d+ s, with 3\.2 mm \(1\/8 in\) HMPE braided cord$/);
      await overview.locator('details summary').click();
      await expect(overview.locator('details')).toContainText('wearer: Shoulder motor too hot made to happen: winding temperature 165 °F, past 158 °F.');
      expect(await besidesNames(overview), 'the overview leaves no figure in metric').not.toMatch(metric);
      await overview.screenshot({ path: context.outputPath('arm-in-use-us-overview.png') });
    },
  }],
};

/** The elbow guard's plate on the upper bar reaches this far from the hinge along the arm, mm (docs/arm-assist-standard.md, decision 13). */
const GUARD_REACH_MM = 100;
/** The sleeve check's sentence for the upper arm: the worse of the upper arm and the forearm leads the sentence with the
 * girth it adds, and the other follows it. Its first group is where along the cuff it is read, its last what it adds, mm. */
const UPPER_SLEEVE = /[Rr]ound the upper arm (near its cuff’s (?:elbow|shoulder) end|at its cuff’s middle), (?:it|the device) adds (\d+(?:\.\d)?) mm(?: of girth)?, within (?:the sleeve’s ease|a sleeve’s 58\.6 mm); the upper arm bar stands furthest out\./;

/**
 * A simulated arm's design for a person `heightCm` tall. The arm's start asks for no height, so it is typed on the person
 * panel and the arm assist standard is opened again from there. Answers what the device adds round the upper arm, mm.
 */
async function readSleeveAtHeight(context: StepContext, side: 'Left' | 'Right', sampleArm: string, heightCm: number, cuff: readonly [number, number]): Promise<number> {
  const { page, expect } = context;
  await startDesign(context, side, sampleArm);
  await page.getByRole('button', { name: /^Designing for a person: / }).click();
  const person = page.getByRole('complementary', { name: 'Designing for a person' });
  const height = person.getByRole('spinbutton', { name: /^Standing height/ });
  await height.fill(String(heightCm));
  await height.press('Enter');
  const viewport = page.getByRole('application', { name: '3D viewport' });
  await expect(viewport).toHaveAttribute('data-body-height', String(heightCm * 10));
  await person.getByRole('button', { name: 'Open the arm assist standard' }).click();

  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  const title = panel.getByRole('heading', { level: 3 });
  const step = (number: number) => panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
  const decided = (label: string) => panel.getByText(label, { exact: true }).locator('xpath=following-sibling::dd');
  await step(1).click();
  await expect(title).toHaveText('Body and size');
  await expect(decided('Standing height')).toHaveText(`${heightCm / 100} m`);
  await step(4).click();
  await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
  await expect(title).toHaveText('What the arm can lift');

  // The upper arm's cuff begins where the elbow guard's plate ends, so the plate is not over it.
  await step(2).click();
  await expect(title).toHaveText('Forearm and upper-arm cuffs');
  await expect(decided('Upper arm’s cuff covers, from the elbow')).toHaveText(`${cuff[0]} to ${cuff[1]} mm`);
  await expect(panel.getByRole('table', { name: 'The two cuffs, from the forearm cuff tool' }).getByRole('row', { name: /^Upper arm/ }).getByRole('cell').first()).toHaveText(`${cuff[1] - cuff[0]} mm`);
  await expect(panel).toContainText(`begins no nearer the elbow than the ${GUARD_REACH_MM} mm the elbow guard’s plate reaches along the upper bar`);

  await step(8).click();
  await expect(title).toHaveText('Out of the wearer’s way');
  await expect(panel.getByRole('region', { name: 'Out of the wearer’s way' }).getByRole('status')).toHaveText(/checks? of this step/, { timeout: 90_000 });
  const check = (label: string) => panel.getByRole('list', { name: 'Checks of out of the wearer’s way' }).getByRole('listitem').filter({ hasText: label });
  const sleeve = check('Fits under a coat sleeve');
  await expect(sleeve).toContainText(UPPER_SLEEVE);
  const addedMm = Number(UPPER_SLEEVE.exec((await sleeve.textContent())!)![2]);
  // The cuff's elbow end and its strap nearest the elbow move with where the cuff begins, and these two checks read them.
  await expect(check('Cuffs clear of each other at full bend')).toContainText(/^PassCuffs clear of each other at full bend.*at 150° the cuffs are [\d.]+ mm apart/);
  await expect(check('Put on and taken off with one hand')).toContainText(/, the other hand (reaches each of |misses (?!.*the upper arm cuff straps by ))/);
  // The plate's reach is the bars' gap's, whatever the person's height, so the guard covers the hinge to the same 100 mm.
  await expect(panel.getByRole('list', { name: 'Day to day checks' }).getByRole('listitem').filter({ hasText: 'No finger caught at the elbow hinge' }))
    .toContainText(new RegExp(`^Pass.*The elbow guard covers it: a plate on each bar reaching ${GUARD_REACH_MM} mm from the hinge`));
  await sleeve.scrollIntoViewIfNeeded();
  await page.screenshot({ path: context.outputPath(`arm-everyday-shorter-${sampleArm}-${heightCm}cm-sleeve.png`) });
  return addedMm;
}

/**
 * A person 1650 mm tall, on the six simulated arms the standard is held to. Their upper arm is 307 mm long and 32% of it
 * is 98 mm from the elbow, inside the elbow guard's reach, so the cuff begins at the 100 mm the plate reaches and ends at
 * 85% of the upper arm, 261 mm from the elbow. The coat sleeve is read along the cuff, from 2 mm in from its end, not
 * between the cuffs over the elbow, where the plate is.
 */
export const armEverydayShorterJourney: Journey = {
  id: 'arm-everyday-shorter',
  title: 'The arm assist on a person 1650 mm tall: the upper arm’s cuff begins where the elbow guard’s plate ends, and a coat sleeve goes over the upper arm’s cuff on the six simulated arms',
  steps: [{
    id: 'arm-everyday-shorter.left',
    title: 'The small, median and large left simulated arms (sample arms 01, 12 and 24) for a person 1650 mm tall: the height typed on the person panel, the upper arm’s cuff 100 to 261 mm from the elbow, and the coat sleeve check reading the upper arm along its cuff within the sleeve’s ease',
    run: async (context) => {
      await context.page.emulateMedia({ reducedMotion: 'reduce' });
      const added: Record<string, number> = {};
      for (const arm of ['01', '12', '24']) added[arm] = await readSleeveAtHeight(context, 'Left', arm, 165, [100, 261]);
      writeFileSync(context.outputPath('arm-everyday-shorter-left.json'), JSON.stringify({ heightMm: 1650, upperArmSleeveAddsMm: added }, null, 2));
    },
  }, {
    id: 'arm-everyday-shorter.right',
    title: 'The small, median and large right simulated arms (sample arms 03, 06 and 22) for a person 1650 mm tall: the same cuff, and the coat sleeve check reading the upper arm along its cuff within the sleeve’s ease',
    run: async (context) => {
      await context.page.emulateMedia({ reducedMotion: 'reduce' });
      const added: Record<string, number> = {};
      for (const arm of ['03', '06', '22']) added[arm] = await readSleeveAtHeight(context, 'Right', arm, 165, [100, 261]);
      writeFileSync(context.outputPath('arm-everyday-shorter-right.json'), JSON.stringify({ heightMm: 1650, upperArmSleeveAddsMm: added }, null, 2));
    },
  }],
};

/**
 * A person 1600 mm tall, on the two small simulated arms. For a person 1650 mm tall a cuff begun at 32% of the upper arm,
 * 98 mm from the elbow, is read where the plate ends and passes the sleeve check as the ruled cuff does. For one 1600 mm
 * tall it would begin 95 mm from the elbow and be read under the plate, 19 and 17 mm past the sleeve's ease on arms 01
 * and 03, so this is where the check itself tells the two cuffs apart.
 */
export const armEverydayShorter1600Journey: Journey = {
  id: 'arm-everyday-shorter-1600',
  title: 'The arm assist on a person 1600 mm tall: the upper arm’s cuff begins where the elbow guard’s plate ends, and a coat sleeve goes over the upper arm’s cuff on the two small simulated arms',
  steps: [{
    id: 'arm-everyday-shorter-1600.small',
    title: 'The small left and right simulated arms (sample arms 01 and 03) for a person 1600 mm tall: the upper arm’s cuff 100 to 253 mm from the elbow, and the coat sleeve check reading the upper arm along its cuff within the sleeve’s ease, the upper arm bar and not the elbow guard’s plate standing furthest out',
    run: async (context) => {
      await context.page.emulateMedia({ reducedMotion: 'reduce' });
      const added = { '01': await readSleeveAtHeight(context, 'Left', '01', 160, [100, 253]), '03': await readSleeveAtHeight(context, 'Right', '03', 160, [100, 253]) };
      writeFileSync(context.outputPath('arm-everyday-shorter-1600.json'), JSON.stringify({ heightMm: 1600, upperArmSleeveAddsMm: added }, null, 2));
    },
  }],
};

/** The arm assist in use, opened from the everyday step on the design for a simulated arm: its bar and the person's view. */
async function openInUse(context: StepContext, sampleArm: string): Promise<void> {
  const { page, expect } = context;
  await startDesign(context, 'Left', sampleArm);
  const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
  const title = panel.getByRole('heading', { level: 3 });
  await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
  await expect(title).toHaveText('What the arm can lift');
  await panel.getByRole('navigation', { name: 'Steps of the standard' }).getByRole('button', { name: /^Step 8:/ }).click();
  await expect(title).toHaveText('Out of the wearer’s way');
  await expect(panel.getByRole('region', { name: 'Out of the wearer’s way' }).getByRole('status')).toHaveText(/checks? of this step/, { timeout: 90_000 });
  await panel.getByRole('button', { name: 'Try it in use' }).click();
}

/** A change of the bar: the arm's angle and phase, when the change reached the page (`s`) and the time of the frame begun
 * last then (`frameS`), both on the page's clock. */
type Moment = { s: number; frameS: number; deg: number; phase: string };
/** What the bar showed from a moment on: each change, and each press in the bar, with the page's clock; and each phase
 * the 3D view showed, in turn. */
type Watched = { seen: Moment[]; pressedS: number[]; viewed: string[] };

/** Starts reading the bar and the 3D view; what it gives stops reading and returns what was read. */
async function watchArm(context: StepContext): Promise<() => Promise<Watched>> {
  await context.page.evaluate(() => {
    const bar = document.querySelector('[aria-label="Arm assist in use"]')!, view = document.querySelector('[aria-label="3D viewport"]')!;
    const watched: Watched = { seen: [], pressedS: [], viewed: [] };
    // A moving arm's figures are worked out for a frame's time and reach the page after that frame is drawn, a tenth of a
    // second and more later on a busy computer, and not always equally late: so each change keeps the frame's time too.
    let frameS = performance.now() / 1000, watching = true;
    requestAnimationFrame(function frame(time) {
      frameS = time / 1000;
      if (watching) requestAnimationFrame(frame);
    });
    const read = () => watched.seen.push({ s: performance.now() / 1000, frameS, deg: Number(bar.getAttribute('data-shoulder-deg')), phase: bar.getAttribute('data-phase')! });
    // Read as the press reaches the bar, before the app's own handler takes the clock for the stop.
    const press = () => watched.pressedS.push(performance.now() / 1000);
    read();
    const watch = new MutationObserver(read);
    watch.observe(bar, { attributes: true, attributeFilter: ['data-shoulder-deg', 'data-phase'] });
    bar.addEventListener('click', press, true);
    // The view takes its phase after the bar does, so it has a watcher of its own: a moment kept for the bar at the view's
    // change would carry a later frame's time than its figures were worked out for. The view's phase is written again
    // with every pose of a moving arm, so only a new one is kept.
    const readView = () => {
      const phase = view.getAttribute('data-in-use-phase')!;
      if (phase !== watched.viewed.at(-1)) watched.viewed.push(phase);
    };
    readView();
    const watchView = new MutationObserver(readView);
    watchView.observe(view, { attributes: true, attributeFilter: ['data-in-use-phase'] });
    Object.assign(window, { armWatched: { watched, stop: () => { watching = false; watch.disconnect(); watchView.disconnect(); bar.removeEventListener('click', press, true); } } });
  });
  return () => context.page.evaluate(() => {
    const { watched, stop } = (window as unknown as { armWatched: { watched: Watched; stop: () => void } }).armWatched;
    stop();
    return watched;
  });
}

/** After a stop: held where it was for 2 s, then the shoulder coming down from level to the side at no more than 10° a
 * second over any second of the way, and still at the side. Read from the bar's figures at each change, timed by the frame
 * they were worked out for, and from each phase the 3D view showed. The lowering is over in seconds, so a step that asked
 * the page for it would fail whenever the checks before it took longer. */
function expectLowered(context: StepContext, { seen, pressedS, viewed }: Watched, what: string): void {
  const { expect } = context;
  const holding = seen.filter(moment => moment.phase === 'holding'), lowering = seen.filter(moment => moment.phase === 'lowering');
  expect(holding.length, `${what}: the arm is held first`).toBeGreaterThan(0);
  expect(holding.every(moment => moment.deg === 90), `${what}: held where it was, level`).toBe(true);
  expect(lowering.length, `${what}: then it lowers`).toBeGreaterThan(5);
  // The 2 s hold, from the press that stopped it to the first frame the bar shows it lowering for: never shorter, and
  // longer only by the wait for that frame.
  const stoppedS = pressedS.filter(s => s <= holding[0]!.s).at(-1)!, heldS = lowering[0]!.frameS - stoppedS;
  expect(heldS, `${what}: held 2 s before it starts down`).toBeGreaterThanOrEqual(1.99);
  expect(heldS, `${what}: held 2 s before it starts down`).toBeLessThan(3);
  const degrees = lowering.map(moment => moment.deg);
  expect(degrees, `${what}: it only comes down`).toEqual([...degrees].sort((a, b) => b - a));
  // 10° a second over every stretch of a second or more between the frames the figures are for, the 2° allowing the
  // angle rounded to a degree at either end and a frame's time up to a tenth of a second from the one its figures were
  // worked out for: so a lowering that starts fast and ends slow, whatever its average, fails.
  let fastest = 0;
  for (const [i, from] of lowering.entries()) for (const to of lowering.slice(i + 1)) {
    const s = to.frameS - from.frameS;
    if (s >= 1) fastest = Math.max(fastest, (from.deg - to.deg - 2) / s);
  }
  expect(fastest, `${what}: at the set speed`).toBeLessThanOrEqual(10);
  expect(seen.at(-1), `${what}: down at the side`).toMatchObject({ phase: 'down', deg: 0 });
  expect(viewed.slice(-3), `${what}: the view shows it held, then lowering, then down`).toEqual(['holding', 'lowering', 'down']);
}

/** Waits for the hold after a stop to be over, so that a picture taken next is of the arm coming down when the run is on
 * time. Late, it finds the arm already down and goes on: that the arm lowered is `expectLowered`'s to say. */
async function pastTheHold(context: StepContext): Promise<void> {
  await context.expect(context.page.getByRole('application', { name: '3D viewport' })).toHaveAttribute('data-in-use-phase', /^(lowering|down)$/, { timeout: 5_000 });
}

/**
 * The arm assist in use, on the design for the median simulated arm (the ask: make a fault happen, see it as the wearer
 * and as a helper, stop the arm and watch it lower, open the repair, record it as a technician and see it on the
 * overview as a clinician; a role cannot do another role's action). Everything is simulated and nothing is saved.
 */
export const armOversightJourney: Journey = {
  id: 'arm-oversight',
  title: 'The arm assist in use: a fault made to happen and seen by the wearer and a helper, the arm stopped and lowered, the repair recorded by a technician and the use looked over by a clinician',
  steps: [{
    id: 'arm-oversight.fault-repair',
    title: 'A broken elbow cable made to happen on the design for sample arm 12: the wearer\'s light and buzz, a helper\'s fault list, the arm held then lowered, the repair a helper may not record and a technician does, the two-step restart, an open harness buckle\'s repair with a spare buckle for the chest strap and one for the belt, and the clinician\'s overview and sign-off',
    run: async (context) => {
      const { page, expect } = context;
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await openInUse(context, '12');
      const viewport = page.getByRole('application', { name: '3D viewport' });
      const bar = page.getByRole('region', { name: 'Arm assist in use' });
      const roles = bar.getByRole('group', { name: 'Looking as' });
      const said = bar.getByRole('status');
      await expect(bar).toBeVisible();
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'still');
      await expect(viewport).toHaveAttribute('data-in-use-light', 'green');
      await expect(viewport).toHaveAttribute('data-in-use-shoulder', '90');
      await expect(roles.getByRole('button', { name: 'Wearer' })).toHaveAttribute('aria-pressed', 'true');
      // The bar sits over the view's left, clear of the standard's panel; the person wears the arm assist, the light on the shoulder strap among its parts.
      const [over, beside] = [(await bar.boundingBox())!, (await page.getByRole('complementary', { name: 'Arm assist standard' }).boundingBox())!];
      expect(over.x + over.width).toBeLessThanOrEqual(beside.x);
      await expect.poll(async () => names(await viewport.getAttribute('data-worn-parts'))).toContain('alert-light');

      // A broken cable made to happen: a stop, so the light flashes red and buzzes ten times, and the arm stops and lowers.
      const watched = await watchArm(context);
      await bar.getByLabel('Make a fault happen').selectOption({ label: 'Elbow cable slack or broken' });
      await bar.getByRole('button', { name: 'Make it happen' }).click();
      await expect(said).toHaveText('Elbow cable slack or broken made to happen: drum against joint 25°, past 5°. The arm stops and lowers.');
      await expect(viewport).toHaveAttribute('data-in-use-light', 'red');
      // The light is named on the person, its name kept over those of the straps round it.
      await expect.poll(async () => names(await viewport.getAttribute('data-worn-named'))).toContain('alert-light');
      const notice = bar.getByRole('region', { name: 'What the wearer notices' });
      await expect(notice).toContainText('Stop: the light on your shoulder strap is red, flashing 2 times a second, and it buzzes 10 times.');
      await expect(notice).toContainText('The arm stops where it is, is held there 2 s, then lowers to your side slowly and lets go.');
      await expect(bar.getByRole('region', { name: 'Faults' }), 'the wearer is not shown the fault list').toHaveCount(0);
      await notice.scrollIntoViewIfNeeded();
      await page.screenshot({ path: context.outputPath('arm-oversight-wearer.png') });

      // As a helper: the fault, how serious it is, what it means and what to do.
      await roles.getByRole('button', { name: 'Helper' }).click();
      await expect(notice).toHaveCount(0);
      const fault = bar.getByRole('region', { name: 'Faults' }).getByRole('listitem').filter({ hasText: 'Elbow cable slack or broken' });
      await expect(fault).toHaveAttribute('data-severity', 'stop');
      await expect(fault).toContainText('Stop: Elbow cable slack or broken');
      await expect(fault).toContainText('What it means. The elbow cable is slack or broken');
      await expect(fault).toContainText('What to do. Hold the wearer’s arm under the elbow while it lowers.');
      await fault.getByText('Where the limit comes from').click();
      await expect(fault.locator('details p')).toHaveText(/^The standard’s own: further apart than 5° the cable cannot be carrying the arm/);
      await pastTheHold(context);
      await fault.scrollIntoViewIfNeeded();
      await page.screenshot({ path: context.outputPath('arm-oversight-helper.png') });
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'down', { timeout: 15_000 });
      expectLowered(context, await watched(), 'stopped by the broken cable');
      await page.screenshot({ path: context.outputPath('arm-oversight-lowered.png') });

      // The repair, opened by a helper, who may not record it.
      await fault.getByRole('button', { name: 'Open the repair' }).click();
      const repair = bar.getByRole('region', { name: 'Repair' });
      for (const heading of ['How to tell', 'The part', 'Spares', 'Tools', 'Check afterwards', 'Inspect']) await expect(repair.getByRole('term').filter({ hasText: heading })).toHaveCount(1);
      await expect(repair).toContainText('3.2 mm (1/8 in) HMPE braided cord');
      await expect(repair.getByRole('listitem')).not.toHaveCount(0);
      await repair.getByRole('button', { name: 'Record the repair' }).click();
      await expect(said).toHaveText('Only a technician may record a repair.');
      await expect(said).toHaveAttribute('data-outcome', 'refused');
      await expect(bar).toHaveAttribute('data-open-faults', 'cable-slack:elbow');

      // As a technician: the repair recorded clears the fault; the sign-off is a clinician's.
      await roles.getByRole('button', { name: 'Technician' }).click();
      await repair.scrollIntoViewIfNeeded();
      await page.screenshot({ path: context.outputPath('arm-oversight-repair.png') });
      await repair.getByRole('button', { name: 'Record the repair' }).click();
      await expect(said).toHaveText('Repair recorded: elbow cable slack or broken is cleared.');
      await expect(bar).toHaveAttribute('data-open-faults', '');
      await expect(bar.getByRole('region', { name: 'Faults' })).toContainText('No faults');
      await bar.getByRole('button', { name: 'Sign off the fit' }).click();
      await expect(said).toHaveText('Only a clinician may sign off the fit.');
      // Restarting takes two steps: one press alone is refused.
      await bar.getByRole('group', { name: 'Arm' }).getByRole('button', { name: 'Restart' }).click();
      await expect(said).toHaveText('Reset the stop first: restarting takes two steps, so one press can never start the arm.');
      await bar.getByRole('button', { name: 'Reset stop' }).click();
      await expect(said).toHaveText('Stop reset. It does not start the arm: press Restart for that.');
      await bar.getByRole('group', { name: 'Arm' }).getByRole('button', { name: 'Restart' }).click();
      await expect(said).toHaveText('Restarted: the arm assist helps again from the side.');
      await expect(viewport).toHaveAttribute('data-in-use-light', 'green');

      // A harness buckle open (the ask: a spare buckle that fits the belt's 50 mm webbing, not only one 25 mm buckle): a
      // warning, so the arm keeps working, and its repair lists the buckle's switch, a buckle for the chest strap and one
      // for the belt.
      await bar.getByLabel('Make a fault happen').selectOption({ label: 'Harness strap open' });
      await bar.getByRole('button', { name: 'Make it happen' }).click();
      await expect(said).toHaveText('Harness strap open made to happen: buckles closed 1 of 2, past 2 of 2.');
      await expect(viewport).toHaveAttribute('data-in-use-light', 'yellow');
      await bar.getByRole('region', { name: 'Faults' }).getByRole('listitem').filter({ hasText: 'Harness strap open' }).getByRole('button', { name: 'Open the repair' }).click();
      await expect(repair.getByRole('heading')).toHaveText('Repair: Harness strap open');
      await expect(repair.locator('dt:text-is("Spares") + dd').getByRole('listitem')).toHaveText([
        /, 1, from the parts library$/,
        '25 mm side-release buckle for the chest strap (not in the parts library)',
        '50 mm side-release buckle for the waist belt (not in the parts library)',
      ]);
      await repair.scrollIntoViewIfNeeded();
      await page.screenshot({ path: context.outputPath('arm-oversight-harness-repair.png') });
      await repair.getByRole('button', { name: 'Record the repair' }).click();
      await expect(said).toHaveText('Repair recorded: harness strap open is cleared.');
      await expect(viewport).toHaveAttribute('data-in-use-light', 'green');

      // As a clinician: the overview with the repair on it, the fit signed off and a limit set.
      await roles.getByRole('button', { name: 'Clinician' }).click();
      const overview = bar.getByRole('region', { name: 'Overview' });
      await expect(overview.getByRole('list', { name: 'Repairs' })).toContainText(/Repaired: elbow cable slack or broken at \d+ s, with 3\.2 mm \(1\/8 in\) HMPE braided cord/);
      await expect(overview.locator('dt:text-is("Lifts") + dd')).toHaveText('1,240');
      await expect(overview.getByRole('list', { name: 'Faults this session' })).toContainText(/Elbow cable slack or broken, at \d+ s, cleared at \d+ s/);
      await overview.getByRole('button', { name: 'Sign off the fit' }).click();
      await expect(said).toHaveText('Fit signed off.');
      await expect(overview.getByRole('list', { name: 'Sign-offs' }).getByRole('listitem')).toHaveCount(2);
      // The elbow's bar dragged with the pointer toward 130° and let go, which sets it, then brought to 130° with the arrow keys.
      const elbow = bar.getByRole('region', { name: 'Joint limits' }).getByRole('slider', { name: /^Elbow bent to/ });
      await elbow.scrollIntoViewIfNeeded();
      const track = (await elbow.boundingBox())!, [least, most] = [Number(await elbow.getAttribute('min')), Number(await elbow.getAttribute('max'))];
      const y = track.y + track.height / 2;
      await page.mouse.move(track.x + track.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(track.x + track.width * (130 - least) / (most - least), y, { steps: 5 });
      await page.mouse.up();
      await expect(said).toHaveText(/^Limits set: the shoulder raised to 142°, the elbow bent to \d+°\.$/);
      const short = 130 - Number(await elbow.inputValue());
      expect(Math.abs(short), 'the drag let go near 130°').toBeLessThanOrEqual(5);
      for (let i = 0; i < Math.abs(short); i++) await elbow.press(short > 0 ? 'ArrowRight' : 'ArrowLeft');
      await expect(said).toHaveText('Limits set: the shoulder raised to 142°, the elbow bent to 130°.');
      // The actions are in the log, done and refused, a refused one with who may.
      await overview.locator('details summary').click();
      const log = overview.locator('details');
      for (const line of ['wearer: Elbow cable slack or broken made to happen', 'helper: refused. Only a technician may record a repair.', 'technician: Repair recorded: elbow cable slack or broken is cleared.',
        'technician: refused. Only a clinician may sign off the fit.', 'clinician: Fit signed off.', 'clinician: Limits set: the shoulder raised to 142°, the elbow bent to 130°.']) await expect(log).toContainText(line);
      await page.screenshot({ path: context.outputPath('arm-oversight-overview.png') });
    },
  }, {
    id: 'arm-oversight.stop-power',
    title: 'The wearer\'s stop button reached by the other hand and pressed, the arm held then lowered at the set speed and restarted in two steps, the same from a helper\'s stop in the app, an empty battery lowering it on the hold-up bank, and a helper pulling the shoulder release and taking it off the trunk, the arm\'s part left on',
    run: async (context) => {
      const { page, expect } = context;
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      const viewport = page.getByRole('application', { name: '3D viewport' });
      let bar = page.getByRole('region', { name: 'Arm assist in use' });
      // Opened again, it starts again: the arm held out, nothing wrong.
      await bar.getByRole('button', { name: 'Close the arm assist in use' }).click();
      await expect(bar).toHaveCount(0);
      await expect(viewport).not.toHaveAttribute('data-in-use-phase');
      await panel.getByRole('button', { name: 'Try it in use' }).click();
      bar = page.getByRole('region', { name: 'Arm assist in use' });
      const said = bar.getByRole('status'), arm = bar.getByRole('group', { name: 'Arm' });
      await expect(viewport).toHaveAttribute('data-in-use-shoulder', '90');
      await expect(bar).toHaveAttribute('data-open-faults', '');

      // The wearer's other hand on the stop button on the belt, its reach worked out on the body.
      const notice = bar.getByRole('region', { name: 'What the wearer notices' });
      await expect(notice).toContainText(/Your stop is the red button on the front of your belt, toward your right hand\. Checked on the body, your right hand reaches it with the shoulder \d+° forward and \d+° out, the elbow bent \d+°\./);
      await notice.getByRole('button', { name: 'Show my hand on the stop' }).click();
      await expect(notice.getByRole('button', { name: 'Put the hand down' })).toHaveAttribute('aria-pressed', 'true');
      await page.screenshot({ path: context.outputPath('arm-oversight-reach.png') });
      await notice.getByRole('button', { name: 'Put the hand down' }).click();

      // Pressed: held, then lowered at the set speed to the side.
      const watched = await watchArm(context);
      await arm.getByRole('button', { name: 'Press the stop' }).click();
      await expect(said).toHaveText('Stop button pressed: the arm holds, then lowers to the side.');
      await pastTheHold(context);
      await expect(bar.getByRole('term').filter({ hasText: 'Since the stop' })).toHaveCount(1);
      await page.screenshot({ path: context.outputPath('arm-oversight-stopped.png') });
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'down', { timeout: 15_000 });
      expectLowered(context, await watched(), 'stopped by the wearer\'s button');
      await arm.getByRole('button', { name: 'Reset stop' }).click();
      await expect(said).toHaveText('Stop button twisted out. It does not start the arm: press Restart for that.');
      await arm.getByRole('button', { name: 'Restart' }).click();
      await expect(said).toHaveText('Restarted: the arm assist helps again from the side.');
      await arm.getByRole('button', { name: 'Lift' }).click();
      await expect(viewport).toHaveAttribute('data-in-use-shoulder', '90', { timeout: 6_000 });
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'still');

      // A helper's stop in the app: the same hold, then the same slow lowering to the side.
      const roles = bar.getByRole('group', { name: 'Looking as' });
      await roles.getByRole('button', { name: 'Helper' }).click();
      const fromApp = await watchArm(context);
      await arm.getByRole('button', { name: 'Stop', exact: true }).click();
      await expect(said).toHaveText('Stopped in the app: the arm holds, then lowers to the side.');
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'down', { timeout: 15_000 });
      expectLowered(context, await fromApp(), 'stopped in the app by a helper');
      await arm.getByRole('button', { name: 'Reset stop' }).click();
      await expect(said).toHaveText('Stop reset. It does not start the arm: press Restart for that.');
      await arm.getByRole('button', { name: 'Restart' }).click();
      await expect(said).toHaveText('Restarted: the arm assist helps again from the side.');
      await roles.getByRole('button', { name: 'Wearer' }).click();
      await arm.getByRole('button', { name: 'Lift' }).click();
      await expect(viewport).toHaveAttribute('data-in-use-shoulder', '90', { timeout: 6_000 });
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'still');

      // A helper: the battery goes empty with the arm held out, and it lowers on the hold-up bank.
      await roles.getByRole('button', { name: 'Helper' }).click();
      const power = await watchArm(context);
      await bar.getByLabel('Make a fault happen').selectOption({ label: 'Battery empty or power lost' });
      await bar.getByRole('button', { name: 'Make it happen' }).click();
      await expect(said).toHaveText('Battery empty or power lost made to happen: pack voltage 23.8 V, past 24 V (3 V a cell). The arm stops and lowers on the hold-up bank.');
      await expect(bar.getByRole('definition').filter({ hasText: 'on the hold-up bank' })).toHaveCount(1);
      await expect(viewport).toHaveAttribute('data-in-use-phase', 'down', { timeout: 15_000 });
      expectLowered(context, await power(), 'the battery lost');
      await page.screenshot({ path: context.outputPath('arm-oversight-power.png') });

      // Down, the shoulder release pulled and the arm assist taken off the trunk in the listed steps: the buckles, then the
      // back plate with the frame on it.
      await arm.getByRole('button', { name: 'Pull the release' }).click();
      await expect(said).toHaveText('Shoulder release pulled: both drums let go and the arm comes away from the back frame, with what is strapped on it.');
      await expect(bar.getByText(/^Next: /)).toHaveText('Next: as a helper or a technician, take it off with Take it off, or pin the arm back on its frame with Put it back on and restart it in two steps.');
      await arm.getByRole('button', { name: 'Take it off' }).click();
      await expect(said).toHaveText('The harness is off, in the steps listed. What is strapped on the arm stays on it.');
      const off = bar.getByRole('region', { name: 'Taking it off' });
      await expect(off.getByRole('heading')).toHaveText(/^Taking it off: 4 steps, about \d+ s$/);
      for (const part of ['shoulder release', 'chest strap', 'waist belt', 'shoulder strap', 'back plate']) await expect(off, part).toContainText(part);
      // Off, the person stands free of the trunk's parts, with what is strapped on the arm still on it.
      await expect.poll(async () => names(await viewport.getAttribute('data-worn-parts')).sort(), 'only the arm\'s part is still worn').toEqual([
        'abduction-bearing', 'abduction-link', 'elbow-hinge', 'elbow-pulley', 'flexion-link', 'forearm-bar', 'forearm-cuff', 'forearm-guard', 'forearm-guard-fixing',
        'forearm-ring', 'forearm-straps', 'hand-assist', 'palm-hook', 'sheath-stop', 'shoulder-joint', 'shoulder-pulley', 'upper-bar', 'upper-cuff', 'upper-guard',
        'upper-guard-fixing', 'upper-straps',
      ]);
      await off.scrollIntoViewIfNeeded();
      await page.screenshot({ path: context.outputPath('arm-oversight-taking-off.png') });
      await arm.getByRole('button', { name: 'Restart' }).click();
      await expect(said).toHaveText('Reset the stop first: restarting takes two steps, so one press can never start the arm.');
    },
  }],
};
