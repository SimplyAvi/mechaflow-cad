/* Video 01 of the hand series, A hand assist worn on a lifelike hand. It opens on the simulated person wearing the assist
 * (a design made out of the film), then makes the design again on camera, step by step, and moves the cup grab with the
 * bar's time slider at the pace of the words. */
import type { Locator, Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { newDesign, openWorkspace } from '../../journeys/shared';
import { beat, cut, said, sentence, type Actions } from '../film';

const panel = (page: Page) => page.getByRole('complementary', { name: 'Hand assist standard' });
const grab = (page: Page) => page.getByRole('region', { name: 'Hand assist simulation' });
const title = (page: Page) => panel(page).getByRole('heading', { level: 3 });
const checks = (page: Page) => panel(page).getByRole('list', { name: 'Every check, wrist effort and finger force first' });
const slider = (page: Page) => grab(page).getByRole('slider', { name: 'Simulation time' });
const stepButton = (page: Page, name: string) => grab(page).getByRole('list', { name: 'Steps' }).getByRole('button', { name, exact: true });

/** Where each step of the cup grab starts, in seconds, read from the bar by visiting each step (so it is read inside cut, out of the film). */
const starts: Record<string, number> = {};
const readStarts = async (page: Page): Promise<void> => {
  for (const name of ['Worn', 'Wrist up', 'Reach', 'Wrist down', 'Lift', 'Hold']) {
    await stepButton(page, name).click();
    starts[name] = Number(await slider(page).inputValue());
  }
  await stepButton(page, 'Worn').click();
};

/** Moves the cup grab by its time slider, one slider position per arrow key with no pointer glide, from one step's start to
 * the next one's, between two fractions of the narration, so the hand moves steadily and is where the words say it is. The
 * grab stays paused; nothing here depends on how fast the page runs. */
const moveGrab = async (page: Page, from: string, to: string, fromShare: number, toShare: number): Promise<void> => {
  const start = starts[from]!, end = starts[to]!;
  const range = slider(page);
  const position = async () => Number(await range.inputValue());
  const step = Number(await range.getAttribute('step'));
  // The slider moves to the segment's start only when the last segment did not end there; the jump happens out of the film.
  if (Math.abs(await position() - start) > step) await cut(() => range.fill(String(start)));
  await range.evaluate((element) => element.focus());
  // One press past the end, so the bar has entered the step the words name.
  const presses = Math.ceil((end - start) / step) + 1;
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

const sampleArm = async ({ page, expect }: StepContext): Promise<Locator> => {
  const photos = page.getByRole('dialog', { name: 'Measure from photos' });
  await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 90_000 });
  return photos;
};

/** Starts a design for a person's left hand and picks sample arm 12. */
const startDesign = async (context: StepContext, film: boolean): Promise<void> => {
  const { page } = context;
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  if (film) await sentence(page, 1);
  await dialog.getByRole('button', { name: 'Hand and fingers', exact: true }).click();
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

/** The rings and linings, the hand piece and cables, the spring housing and springs. */
const makePieces = async ({ page, expect }: StepContext, film: boolean): Promise<void> => {
  let next = 0;
  for (const [make, after] of [
    ['Make the rings and linings', 'Route the cables'],
    ['Make the hand piece and route the cables', 'Choose the springs'],
    ['Make the spring housing and springs', 'Check wrist effort and finger force'],
  ]) {
    if (film) await sentence(page, next++);
    await panel(page).getByRole('button', { name: make, exact: true }).click();
    await expect(title(page)).toHaveText(after);
  }
};

/** Zooms the view in on the worn hand, so the cuff, rings, cables and springs fill the space under the bar. */
const frameHand = async (page: Page): Promise<void> => {
  await page.mouse.move(640, 745);
  for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
};

/** The design as a person makes it, from the start screen to the cup grab open at Worn: made out of the film for the opening. */
const build = async (context: StepContext): Promise<void> => {
  const { page, expect } = context;
  await openWorkspace(context);
  await startDesign(context, false);
  await readPhotos(context, false);
  await fitCuff(context, false);
  await makePieces(context, false);
  await expect(panel(page)).toContainText('All 14 checks pass. This design is to the standard.');
  await panel(page).getByRole('button', { name: 'Next step' }).click();
  await expect(title(page)).toHaveText('Try the cup grab and export the parts');
  await openGrab(page, expect);
  await frameHand(page);
};

export const handAssist: Actions = {
  'hand-worn': {
    actions: async (context) => {
      await cut(() => build(context));
      await sentence(context.page, 0, 0);
      await sentence(context.page, 4);
      await grab(context.page).locator('.hand-bar-power').hover();
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'worn');
      await expect(grab(page)).toContainText('Nothing is powered');
      await expect(grab(page)).toContainText('a ring with a soft lining on each finger');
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
      await expect(title(page)).toHaveText('Check wrist effort and finger force');
      await expect(panel(page)).toContainText('All 14 checks pass. This design is to the standard.');
    },
  },

  'hand-checks': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await checks(page).scrollIntoViewIfNeeded();
      await sentence(page, 2);
      await checks(page).getByRole('listitem').filter({ hasText: 'Wrist effort to open' }).hover();
      await sentence(page, 3);
      await checks(page).getByRole('listitem').filter({ hasText: 'Nothing passes through the skin' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(checks(page).getByRole('listitem').filter({ hasText: 'Wrist effort to open' })).toContainText('relaxed wrist’s own pull shutting the fingers');
      await expect(checks(page).getByRole('listitem').filter({ hasText: 'Nothing passes through the skin' })).toContainText('Pass');
    },
  },

  'hand-open': {
    actions: async ({ page, expect }) => {
      // Opening the grab, reading where its steps start and zooming on the hand all happen out of the film, so the wrist rises as its sentence begins.
      await cut(async () => {
        await panel(page).getByRole('button', { name: 'Next step' }).click();
        await openGrab(page, expect);
        await readStarts(page);
        await frameHand(page);
      });
      await sentence(page, 1);
      await moveGrab(page, 'Wrist up', 'Reach', 0.05, 0.6);
      await moveGrab(page, 'Reach', 'Wrist down', 0.62, 0.97);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Wrist down: the cables give back and the fingers close');
    },
  },

  'hand-cup': {
    actions: async ({ page }) => {
      await moveGrab(page, 'Wrist down', 'Lift', 0, 0.5);
      await moveGrab(page, 'Lift', 'Hold', 0.52, 0.9);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Held. The wrist did the work');
    },
  },

  'hand-bones': {
    actions: async ({ page }) => {
      await sentence(page, 1);
      await grab(page).getByRole('button', { name: 'Show bones' }).click();
      await sentence(page, 2);
      await moveGrab(page, 'Wrist up', 'Reach', 0.31, 0.97);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page).getByRole('button', { name: 'Show bones' })).toHaveAttribute('aria-pressed', 'true');
      await expect(grab(page)).toContainText('Reach: the wrist stays up, so the hand stays open');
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
