/* Video 05 of the arm series, The arm assist standard, step by step. It opens on the simulated person wearing the arm
 * assist, turned to their back and their side so the harness, the back unit, the battery and the cables along the body are
 * seen before anything else. Then a simulated arm is taken through the standard's steps but the eighth, which video 06
 * (arm-everyday.ts) has to itself, and the hand end is shown as the hand assist's cup grab on the simulated forearm and
 * hand. The app can't yet draw the whole arm lifting a load, so the closing says so on screen and aloud. */
import type { Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { newDesign, openWorkspace } from '../../journeys/shared';
import { cut, sentence, type Actions } from '../film';
import { frameHand, moveGrab, openGrab, makePieces, panel as handPanel, grab, readStarts, solidsBuilt, title as handTitle } from './hand-assist';

export const panel = (page: Page) => page.getByRole('complementary', { name: 'Arm assist standard' });
export const title = (page: Page) => panel(page).getByRole('heading', { level: 3 });
const rail = (page: Page) => panel(page).getByRole('navigation', { name: 'Steps of the standard' });
export const step = (page: Page, number: number) => rail(page).getByRole('button', { name: new RegExp(`^Step ${number}:`) });
const checks = (page: Page, name: string) => panel(page).getByRole('list', { name: `Checks of ${name}` });
export const check = (page: Page, list: string, label: string) => checks(page, list).getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });

const OUTRO_NOTE = 'Not shown, because MechaFlow can’t draw it yet: the whole arm lifting a load, with the wrist working the hand.';

const showNote = (page: Page, text: string) => page.evaluate((note) => {
  document.querySelectorAll('[aria-label="About this video"]').forEach((old) => old.remove());
  const banner = document.createElement('div');
  banner.setAttribute('role', 'note');
  banner.setAttribute('aria-label', 'About this video');
  banner.textContent = note;
  banner.style.cssText = 'position:fixed;top:72px;left:50%;transform:translateX(-50%);max-width:880px;padding:14px 22px;border-radius:10px;background:rgba(20,28,40,0.92);color:#fff;font:600 20px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,0.35);pointer-events:none;z-index:2147483646';
  document.body.append(banner);
}, text);

/** Moves the pointer to a label drawn in the view; the labels are painted over the canvas and can't be hovered. */
const pointAt = async (page: Page, label: string): Promise<void> => {
  const box = await page.getByText(label, { exact: true }).first().boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
};

export const viewport = (page: Page) => page.locator('canvas[aria-label="3D viewport"]');

/** Turns the person by the control under the view cube, which also frames what they wear, and waits until the view has
 * them from that side with these parts named: the names are placed only for what faces the camera. */
export const turnPerson = async ({ page, expect }: StepContext, to: 'Front' | 'Side' | 'Back', named: string[]): Promise<void> => {
  await page.getByRole('group', { name: 'Turn the person' }).getByRole('button', { name: `${to} of the person` }).click();
  await expect(viewport(page)).toHaveAttribute('data-worn-seen', to.toLowerCase());
  await expect.poll(async () => ((await viewport(page).getAttribute('data-worn-named')) ?? '').split(' '), `the parts named from the person's ${to.toLowerCase()}`).toEqual(expect.arrayContaining(named));
};

/** The worn parts the opening's words name, by the ids the view lists what it draws under. */
const SPOKEN = [
  'shoulder-strap-left', 'shoulder-strap-right', 'chest-strap', 'waist-belt', 'stop-button', 'back-plate', 'shoulder-motor', 'elbow-motor',
  'shoulder-drum', 'elbow-drum', 'battery', 'controller', 'power-cable', 'shoulder-cable', 'elbow-cable', 'shoulder-pulley', 'upper-cuff',
  'forearm-cuff', 'elbow-hinge', 'hand-assist',
];

/** Starts a design for a person's left shoulder, upper arm, elbow, forearm and hand and picks sample arm 12. */
export const startDesign = async (context: StepContext, film: boolean): Promise<void> => {
  const { page } = context;
  const dialog = await newDesign(context);
  await dialog.getByRole('button', { name: 'Design for a person' }).click();
  if (film) await sentence(page, 1);
  for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) await dialog.getByRole('button', { name: region, exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  if (film) await sentence(page, 2);
  await dialog.getByRole('radio', { name: 'Left' }).check();
  if (film) await sentence(page, 3);
  await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
  await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: /^Sample arm 12:/ }).click();
};

/** What the app says once the arm is drawn. */
const DRAWN = 'The arm is drawn: open the layout to drag any point of it.';

export const drawArm = async ({ page, expect }: StepContext): Promise<void> => {
  await panel(page).getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
  await expect(title(page)).toHaveText('What the arm can lift');
};

export const armStandard: Actions = {
  'arm-worn': {
    actions: async (context) => {
      const { page, expect } = context;
      await cut(async () => {
        await openWorkspace(context);
        await startDesign(context, false);
        // The panel is closed so the person has the whole view, and the names of what they wear the room to be read.
        await panel(page).getByRole('button', { name: 'Close' }).click();
        // The reload in the next step offers to restore a design only once it has been autosaved.
        await expect(page.getByText(/^Autosaved \d/)).toBeVisible();
        await expect(viewport(page)).toHaveAttribute('data-worn-seen', 'front');
      });
      await sentence(page, 0, 0);
      await sentence(page, 1);
      await pointAt(page, 'Chest strap');
      await sentence(page, 2);
      await pointAt(page, 'Stop button');
      await sentence(page, 3);
      await turnPerson(context, 'Back', ['back-plate', 'battery', 'controller']);
      await sentence(page, 4);
      await pointAt(page, 'Back plate');
      await sentence(page, 5);
      await pointAt(page, 'Battery');
      await sentence(page, 6);
      await turnPerson(context, 'Side', ['upper-cuff', 'forearm-cuff']);
      await pointAt(page, 'Shoulder sector');
      await sentence(page, 7);
      await pointAt(page, 'Upper arm cuff');
      await sentence(page, 8);
      await pointAt(page, 'Hand assist');
      await sentence(page, 9);
      await turnPerson(context, 'Front', ['chest-strap', 'stop-button']);
    },
    check: async ({ page, expect }) => {
      await expect(viewport(page)).toHaveAttribute('data-body-shown', 'standing');
      await expect(viewport(page)).toHaveAttribute('data-worn-shown', 'worn');
      const drawn = ((await viewport(page).getAttribute('data-worn-parts')) ?? '').split(' ');
      expect(drawn, 'every part the words name is drawn on the person').toEqual(expect.arrayContaining(SPOKEN));
    },
  },

  'arm-start': {
    actions: async (context) => {
      const { page } = context;
      await cut(async () => {
        await openWorkspace(context);
        // The reload offers to restore the design just filmed; a new design starts clean.
        await page.getByRole('button', { name: 'Discard' }).click();
      });
      await sentence(page, 0, 0);
      await startDesign(context, true);
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toBeVisible();
      await expect(title(page)).toHaveText('Motors and cables');
    },
  },

  'arm-body': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await rail(page).hover();
      await sentence(page, 1);
      await step(page, 1).click();
      await expect(title(page)).toHaveText('Body and size');
      await sentence(page, 3);
      await step(page, 2).click();
      await expect(title(page)).toHaveText('Forearm and upper-arm cuffs');
      await sentence(page, 4);
      await step(page, 3).click();
      await expect(title(page)).toHaveText('The hand end');
      await sentence(page, 5);
      await panel(page).getByRole('radio', { name: /^The hand assist standard/ }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page).getByRole('radio', { name: /^The hand assist standard/ })).toBeChecked();
      await expect(panel(page).getByRole('radio', { name: /^The powered grip/ })).not.toBeChecked();
    },
  },

  'arm-motors': {
    actions: async (context) => {
      const { page, expect } = context;
      await step(page, 4).click();
      await expect(title(page)).toHaveText('Motors and cables');
      await sentence(page, 1);
      await panel(page).getByText('The two motors at the back', { exact: true }).hover();
      await sentence(page, 2);
      await panel(page).getByText('Cable', { exact: true }).first().hover();
      await sentence(page, 3);
      await drawArm(context);
      await turnPerson(context, 'Side', ['upper-cuff', 'forearm-cuff']);
      await sentence(page, 4);
      await page.getByText(DRAWN).hover();
    },
    check: async ({ page, expect }) => {
      await expect(title(page)).toHaveText('What the arm can lift');
      await expect(page.getByText('Forearm cuff', { exact: true }).first()).toBeVisible();
    },
  },

  'arm-lift': {
    actions: async ({ page }) => {
      await sentence(page, 1);
      await panel(page).getByText('Lifts, elbow bent', { exact: true }).hover();
      await sentence(page, 2);
      await panel(page).getByText('Lifts, arm straight out', { exact: true }).hover();
      await sentence(page, 3);
      await panel(page).getByText('Rated, elbow bent', { exact: true }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(title(page)).toHaveText('What the arm can lift');
      await expect(panel(page)).toContainText('48.1 lb, held by the Elbow motor');
      await expect(panel(page)).toContainText('against the 25 lb rating');
      await expect(panel(page)).toContainText('against the 20 lb rating');
      await expect(panel(page)).toContainText('32.6 lb, held by the Shoulder motor');
      await expect(panel(page)).toContainText('All 2 checks of this step pass.');
    },
  },

  'arm-motor': {
    actions: async ({ page, expect }) => {
      await step(page, 6).click();
      await expect(title(page)).toHaveText('Motor check and cable sides');
      await sentence(page, 1);
      await check(page, 'motor check and cable sides', 'Shoulder motor').hover();
      await sentence(page, 1, -2.5);
      await check(page, 'motor check and cable sides', 'Elbow motor').hover();
      await sentence(page, 3);
      await check(page, 'motor check and cable sides', 'Cable sides').hover();
    },
    check: async ({ page, expect }) => {
      for (const motor of ['Shoulder motor', 'Elbow motor']) {
        await expect(check(page, 'motor check and cable sides', motor)).toContainText('100:1');
        await expect(check(page, 'motor check and cable sides', motor)).toContainText('with a safety factor of 2');
      }
      await expect(check(page, 'motor check and cable sides', 'Cable sides')).toContainText('Pass');
    },
  },

  'arm-mass': {
    actions: async ({ page, expect }) => {
      await step(page, 7).click();
      await expect(title(page)).toHaveText('Mass and the lightest walls');
      await sentence(page, 1);
      await panel(page).getByText('The machine weighs', { exact: true }).hover();
      await sentence(page, 2);
      await panel(page).getByText('Of it, on the arm', { exact: true }).hover();
      await sentence(page, 3);
      await panel(page).getByText('Left to spare', { exact: true }).hover();
      await sentence(page, 4);
      await checks(page, 'mass and the lightest walls').hover();
    },
    check: async ({ page, expect }) => {
      await expect(checks(page, 'mass and the lightest walls')).toContainText('2.12 kg against 5 kg');
      await expect(panel(page)).toContainText('2.12 kg');
      await expect(panel(page)).toContainText('2.88 kg');
      await expect(panel(page)).toContainText('All 7 checks of this step pass.');
    },
  },

  'arm-result': {
    actions: async ({ page, expect }) => {
      await step(page, 9).click();
      await expect(title(page)).toHaveText('Pass or fail, design code and parts');
      await sentence(page, 1);
      await panel(page).getByRole('status').filter({ hasText: 'All 25 checks pass' }).hover();
      await sentence(page, 2);
      await panel(page).getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).hover();
      await sentence(page, 3);
      await panel(page).getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).hover();
      await sentence(page, 4);
      await panel(page).getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
      const download = page.waitForEvent('download', { timeout: 300_000 });
      await panel(page).getByRole('button', { name: 'Export the parts', exact: true }).click();
      // Every printed part is meshed by the kernel first, which takes minutes and has nothing new to show.
      await cut(async () => { await download; });
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText('All 25 checks pass. This design is to the standard.');
      await expect(panel(page)).toContainText(/Downloaded arm-assist-AS1-[0-9A-F]{4}-[0-9A-F]{4}\.zip/);
    },
  },

  'arm-hand-reach': {
    actions: async (context) => {
      const { page, expect } = context;
      // The hand end's own standard is made on the same design out of the film, then its cup grab is opened paused at its first step.
      await cut(async () => {
        await page.getByRole('button', { name: 'Hand standard', exact: true }).click();
        const hand = handPanel(page);
        await hand.getByRole('button', { name: 'Fit the cuff…' }).click();
        for (const no of await hand.getByRole('radio', { name: 'No' }).all()) await no.check();
        await hand.getByRole('button', { name: 'Fit the cuff', exact: true }).click();
        await expect(handTitle(page)).toHaveText('Size the finger rings and linings');
        await makePieces(context, false);
        await hand.getByRole('button', { name: 'Next step' }).click();
        await openGrab(page, expect);
        await readStarts(page);
        await frameHand(page);
        await solidsBuilt(page, expect);
      });
      await sentence(page, 0, 0);
      await sentence(page, 1);
      await moveGrab(page, 'Reach', 'Grip', 0.25, 0.97);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toContainText('Grip: the wearer pushes the fingers closed against the springs');
    },
  },

  'arm-hand-grip': {
    actions: async ({ page }) => {
      await moveGrab(page, 'Grip', 'Lift', 0, 0.47);
      await moveGrab(page, 'Lift', 'Let go', 0.49, 0.62);
      await moveGrab(page, 'Let go', 'Linings', 0.63, 0.97, false);
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'release');
      await expect(grab(page)).toContainText('The springs pull the cables back and open the fingers');
    },
  },

  'arm-outro': {
    actions: async ({ page }) => {
      await sentence(page, 2, 0.4);
      await showNote(page, OUTRO_NOTE);
      await sentence(page, 4);
      await grab(page).getByText('Simulated person, not a real one.').hover();
    },
    check: async ({ page, expect }) => {
      await expect(grab(page)).toHaveAttribute('data-step', 'release');
      await expect(grab(page).getByText('Simulated person, not a real one.')).toBeVisible();
      await expect(page.getByRole('note', { name: 'About this video' })).toHaveText(OUTRO_NOTE);
    },
  },
};
