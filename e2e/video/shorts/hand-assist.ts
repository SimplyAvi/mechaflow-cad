/* Video 01 of the hand series, A hand assist worn on a lifelike hand. It opens on the simulated person wearing the assist
 * (a design made out of the film), then makes the design again on camera, step by step: the checks fail at the starting
 * pull, a relaxed stroke hand's, until the simulated wearer's looser finger is typed. Then it moves the cup grab with the
 * bar's time slider at the pace of the words. Video 02 (hand-readout.ts) makes its design with the same steps. */
import type { Locator, Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { newDesign, openWorkspace } from '../../journeys/shared';
import { beat, cut, said, sentence, type, type Actions } from '../film';

export const panel = (page: Page) => page.getByRole('complementary', { name: 'Hand assist standard' });
export const grab = (page: Page) => page.getByRole('region', { name: 'Hand assist simulation' });
export const title = (page: Page) => panel(page).getByRole('heading', { level: 3 });
export const checks = (page: Page) => panel(page).getByRole('list', { name: 'Every check, the springs, the grip and finger force first' });
export const check = (page: Page, label: string) => checks(page).getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });
const slider = (page: Page) => grab(page).getByRole('slider', { name: 'Simulation time' });
const stepButton = (page: Page, name: string) => grab(page).getByRole('list', { name: 'Steps' }).getByRole('button', { name, exact: true });

export const ALL_PASS = 'All 15 checks pass. This design is to the standard.';
/** What the checks say at the starting pull, a relaxed stroke hand's, on every sample hand. */
export const START_FAILS = '7 of 15 checks fail.';
export const pull = (page: Page) => panel(page).getByRole('textbox', { name: 'Pull that straightens a finger (N)' });
/** The simulated wearer's finger, measured looser than the published stroke hand the standard starts from. */
export const LOOSER_FINGER = '0.4';
/** A failing check in the list of what to change. */
export const toFix = (page: Page, label: string) => panel(page).getByRole('group', { name: /^What to change/ }).getByRole('listitem').filter({ hasText: `${label}.` });

/** Where each step of the cup grab starts, in seconds, read from the bar by visiting each step (so it is read inside cut, out of the film). */
const starts: Record<string, number> = {};
const readStarts = async (page: Page): Promise<void> => {
  for (const name of ['Worn', 'Reach', 'Grip', 'Lift', 'Let go', 'Linings']) {
    await stepButton(page, name).click();
    starts[name] = Number(await slider(page).inputValue());
  }
  await stepButton(page, 'Worn').click();
};

/** Moves the cup grab by its time slider, one slider position per arrow key with no pointer glide, from one step's start to
 * the next one's, between two fractions of the narration, so the hand moves steadily and is where the words say it is. The
 * grab stays paused; nothing here depends on how fast the page runs. With `past`, it ends one press into the next step, so
 * the bar names it; without, one press short, still in the step it moved through. */
const moveGrab = async (page: Page, from: string, to: string, fromShare: number, toShare: number, past = true): Promise<void> => {
  const start = starts[from]!, end = starts[to]!;
  const range = slider(page);
  const position = async () => Number(await range.inputValue());
  const step = Number(await range.getAttribute('step'));
  // The slider moves to the segment's start only when the last segment did not end there; the jump happens out of the film.
  if (Math.abs(await position() - start) > step) await cut(() => range.fill(String(start)));
  await range.evaluate((element) => element.focus());
  // Counted from where the slider is, which may be one press into the step after the last segment's `past`.
  const presses = Math.round((end - await position()) / step) + (past ? 1 : -1);
  for (let i = 1; i <= presses; i++) {
    await said(page, fromShare + (toShare - fromShare) * i / presses);
    await page.keyboard.press('ArrowRight');
  }
};

/** Opens the cup grab paused at its first step. */
const openGrab = async (page: Page, expect: StepContext['expect']): Promise<void> => {
  await panel(page).getByRole('button', { name: 'Play the cup grab', exact: true }).click();
  const toggle = grab(page).getByRole('button', { name: /^(Pause|Play)/ });
  if ((await toggle.textContent()) === 'Pause') await toggle.click();
  await expect(toggle).toHaveText(/^Play/);
  await stepButton(page, 'Worn').click();
};

/** The kernel takes many seconds to build the forearm piece, and until it has, the view draws the cuff shell in its place
 * and the building note: a frame filmed before then shows the cuff shell, not the forearm piece. */
const solidsBuilt = async (page: Page, expect: StepContext['expect']): Promise<void> => {
  await expect(page.getByText('Building the solid…')).toBeHidden({ timeout: 120_000 });
};

const sampleArm = async ({ page, expect }: StepContext): Promise<Locator> => {
  const photos = page.getByRole('dialog', { name: 'Measure from photos' });
  await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 90_000 });
  return photos;
};

/** Starts a design for a person's left forearm, wrist and fingers and picks sample arm 12. */
const startDesign = async (context: StepContext, film: boolean): Promise<void> => {
  const { page } = context;
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  if (film) await sentence(page, 1);
  await dialog.getByRole('button', { name: 'Forearm', exact: true }).click();
  await dialog.getByRole('button', { name: /^Forearm, wrist and fingers/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  if (film) await sentence(page, 2);
  await dialog.getByRole('radio', { name: 'Left' }).check();
  if (film) await sentence(page, 3);
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: /^Sample arm 12:/ }).click();
};

/** The photos read, the table filled and the standard opened. */
const readPhotos = async (context: StepContext, film: boolean): Promise<void> => {
  const { page } = context;
  // A cut inside the opening's own cut would keep what the opening leaves out, so only the filmed run cuts the wait.
  const photos = film ? await cut(() => sampleArm(context)) : await sampleArm(context);
  if (film) await sentence(page, 1);
  await photos.getByRole('button', { name: 'Next' }).click();
  await photos.getByRole('button', { name: 'Next' }).click();
  if (film) await sentence(page, 2);
  await photos.getByRole('button', { name: 'Fill the table' }).click();
  await page.getByRole('complementary', { name: 'Measure' }).getByRole('button', { name: 'Continue the hand assist standard' }).click();
};

/** The hand's sizes, the cuff questions and the cuff. */
const fitCuff = async ({ page, expect }: StepContext, film: boolean): Promise<void> => {
  if (film) await sentence(page, 1);
  await panel(page).getByRole('button', { name: /^Use the simulated hand, / }).click();
  await expect(title(page)).toHaveText('Fit the forearm cuff');
  if (film) await sentence(page, 2);
  await panel(page).getByRole('button', { name: 'Fit the cuff…' }).click();
  if (film) await sentence(page, 3);
  for (const no of await panel(page).getByRole('radio', { name: 'No' }).all()) await no.check();
  await panel(page).getByRole('button', { name: 'Fit the cuff', exact: true }).click();
  await expect(title(page)).toHaveText('Size the finger rings and linings');
};

/** The rings and linings, the hand piece and cables, the forearm piece and springs. */
const makePieces = async ({ page, expect }: StepContext, film: boolean): Promise<void> => {
  let next = 0;
  for (const [make, after] of [
    ['Make the rings and linings', 'Route the cables'],
    ['Make the hand piece and route the cables', 'Choose the springs'],
    ['Make the forearm piece and springs', 'Check the springs, the grip and the skin'],
  ]) {
    if (film) await sentence(page, next++);
    await panel(page).getByRole('button', { name: make, exact: true }).click();
    await expect(title(page)).toHaveText(after!, { timeout: 60_000 });
  }
  // A cut inside the opening's own cut would keep what the opening leaves out, so the opening waits at its end instead.
  if (film) await cut(() => solidsBuilt(page, expect));
};

/** Zooms the view in on the worn hand, so the forearm piece, rings, cables and springs fill the space under the bar. */
const frameHand = async (page: Page): Promise<void> => {
  await page.mouse.move(640, 745);
  for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
};

/** The design as a person makes it, from the start screen to the checks step with every check passing: made out of the film,
 * with the wearer's looser finger typed first, as it would be once measured. */
const buildToChecks = async (context: StepContext): Promise<void> => {
  const { page, expect } = context;
  await openWorkspace(context);
  await startDesign(context, false);
  await readPhotos(context, false);
  await pull(page).fill(LOOSER_FINGER);
  await fitCuff(context, false);
  await makePieces(context, false);
  await expect(panel(page)).toContainText(ALL_PASS);
};

/** The same, on to the cup grab open at Worn. */
export const build = async (context: StepContext): Promise<void> => {
  const { page, expect } = context;
  await buildToChecks(context);
  await panel(page).getByRole('button', { name: 'Next step' }).click();
  await expect(title(page)).toHaveText('Try the cup grab and export the parts');
  await openGrab(page, expect);
  await frameHand(page);
  await solidsBuilt(page, expect);
};

export const handAssist: Actions = {
  'hand-worn': {
    actions: async (context) => {
      await cut(() => build(context));
      await sentence(context.page, 0, 0);
      await sentence(context.page, 5);
      await grab(context.page).locator('.hand-bar-power').hover();
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'worn');
      await expect(grab(page)).toContainText('Nothing is powered');
      await expect(grab(page)).toContainText('a soft-lined ring on each finger');
      await expect(grab(page)).toContainText('nothing crosses the palm');
      // Each piece the narration names is labelled in the view; one that would cover another would be left out.
      for (const label of ['Forearm piece, one print', 'Constant-force springs', 'Back-of-hand piece', 'Finger rings, soft-lined', 'Cables', 'Thumb strap']) {
        await expect(page.locator('.hand-labels').getByText(label, { exact: true })).toBeVisible();
      }
    },
  },

  'hand-start': {
    actions: async (context) => {
      await cut(async () => {
        await openWorkspace(context);
        // The reload offers to restore the design just filmed; a new design starts clean.
        await context.page.getByRole('button', { name: 'Discard' }).click();
      });
      await sentence(context.page, 0, 0);
      await startDesign(context, true);
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('dialog', { name: 'Measure from photos' })).toBeVisible();
    },
  },

  'hand-photos': {
    actions: async (context) => readPhotos(context, true),
    check: async ({ page, expect }) => {
      await expect(panel(page)).toBeVisible();
      await expect(title(page)).toHaveText('Measure the hand and forearm');
    },
  },

  'hand-cuff': {
    actions: async (context) => {
      await sentence(context.page, 0, 0);
      await fitCuff(context, true);
    },
    check: async ({ page, expect }) => {
      await expect(title(page)).toHaveText('Size the finger rings and linings');
    },
  },

  'hand-pieces': {
    actions: async (context) => makePieces(context, true),
    check: async ({ page, expect }) => {
      await expect(title(page)).toHaveText('Check the springs, the grip and the skin');
      await expect(panel(page)).toContainText(START_FAILS);
    },
  },

  'hand-checks': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await panel(page).getByRole('status').filter({ hasText: START_FAILS }).hover();
      await sentence(page, 1);
      await pull(page).hover();
      await sentence(page, 2);
      const springs = check(page, 'Springs open the hand');
      await springs.getByText('Where the limit comes from').click();
      await springs.locator('details p').hover();
      await sentence(page, 3);
      await springs.locator('div > p').first().hover();
      await sentence(page, 4);
      await check(page, 'Effort to close the hand').hover();
      await said(page, 0.85);
      await check(page, 'Skin under the middle rings').hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText(START_FAILS);
      await expect(pull(page)).toHaveValue('2');
      // The starting pull names the study it comes from, and only the strongest spring opens the hand.
      await expect(check(page, 'Springs open the hand').locator('details p')).toContainText('Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021');
      await expect(check(page, 'Springs open the hand')).toContainText('Each 3.56 N spring opens its finger by itself');
      await expect(check(page, 'Effort to close the hand')).toContainText(/takes up to 4\.\d\d N at a middle ring, .* against the 3\.0 N the wearer can grip/);
      for (const label of ['Effort to close the hand', 'Skin under the middle rings']) await expect(check(page, label).locator('.measure-hand-verdict')).toHaveText('Fail');
    },
  },

  'hand-looser': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await pull(page).scrollIntoViewIfNeeded();
      await pull(page).hover();
      await sentence(page, 1);
      await type(pull(page), LOOSER_FINGER);
      await sentence(page, 2);
      const update = panel(page).getByRole('button', { name: 'Update to these measurements' });
      await panel(page).getByRole('status').filter({ hasText: 'Update the pieces to these figures first' }).hover();
      await update.hover();
      // The pieces are made again as the sentence ends; the wait for them is left out of the film.
      await sentence(page, 3, 0.5);
      await cut(async () => {
        await update.click();
        await expect(panel(page)).toContainText(ALL_PASS, { timeout: 60_000 });
        await solidsBuilt(page, expect);
      });
      await panel(page).getByRole('status').filter({ hasText: ALL_PASS }).hover();
      await sentence(page, 4);
      await check(page, 'Springs open the hand').hover();
      await sentence(page, 5);
      await check(page, 'Effort to close the hand').hover();
      await said(page, 0.92);
      await check(page, 'Nothing in the palm').hover();
    },
    check: async ({ page, expect }) => {
      await expect(title(page)).toHaveText('Check the springs, the grip and the skin');
      await expect(panel(page)).toContainText(ALL_PASS);
      await expect(check(page, 'Springs open the hand')).toContainText('Each 0.89 N spring opens its finger by itself');
      await expect(check(page, 'Springs open the hand')).toContainText('relaxed wrist’s own pull');
      await expect(check(page, 'Effort to close the hand')).toContainText(/takes up to 1\.\d\d N at a middle ring/);
      await expect(check(page, 'Nothing in the palm')).toContainText('Pass');
    },
  },

  'hand-reach': {
    actions: async ({ page, expect }) => {
      // Opening the grab, reading where its steps start and zooming on the hand all happen out of the film, so the hand
      // moves as its sentence begins.
      await cut(async () => {
        await panel(page).getByRole('button', { name: 'Next step' }).click();
        await openGrab(page, expect);
        await readStarts(page);
        await frameHand(page);
      });
      await sentence(page, 1);
      await moveGrab(page, 'Reach', 'Grip', 0.2, 0.97);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Grip: the wearer pushes the fingers closed against the springs');
    },
  },

  'hand-cup': {
    actions: async ({ page }) => {
      await moveGrab(page, 'Grip', 'Lift', 0, 0.68);
      await moveGrab(page, 'Lift', 'Let go', 0.7, 0.97);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Let go: the cup goes back down');
    },
  },

  'hand-let-go': {
    actions: async ({ page }) => {
      await moveGrab(page, 'Let go', 'Linings', 0, 0.8, false);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'release');
      await expect(grab(page)).toContainText('The springs pull the cables back and open the fingers');
    },
  },

  'hand-bones': {
    actions: async ({ page }) => {
      await sentence(page, 1);
      await grab(page).getByRole('button', { name: 'Show bones' }).click();
      await sentence(page, 2);
      await moveGrab(page, 'Grip', 'Lift', 0.31, 0.97);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page).getByRole('button', { name: 'Show bones' })).toHaveAttribute('aria-pressed', 'true');
      await expect(grab(page)).toContainText('Lift: the wearer keeps gripping');
    },
  },

  'hand-outro': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await grab(page).getByText('Simulated person, not a real one.').hover();
      await beat(page, 300);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Nothing is powered');
    },
  },
};
