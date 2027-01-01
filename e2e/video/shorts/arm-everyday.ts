/* Video 06 of the arm series, The arm assist in everyday life. It opens on the simulated person wearing the arm assist,
 * turned to their back and their side so the harness, the battery, the motors and the cables along the body are seen first.
 * Then it reads the standard's eighth step on sample arm 12: everyday activities played on the person with their checks,
 * what still fails, and the parts the design moved out of the way or added so the device follows the arm. Then the arm
 * assist in use: a broken cable as the wearer notices it and as a helper reads it, the hold and the slow lowering, the
 * repair a helper may not record and a technician does, the wearer's own stop, and the clinician's overview. It ends on
 * what a day of wearing asks and on the person again. */
import type { Page } from '@playwright/test';
import type { StepContext } from '../../gate/types';
import { openWorkspace } from '../../journeys/shared';
import { beat, cut, recording, sentence, type Actions } from '../film';
import { check, drawArm, panel, startDesign, step, title, turnPerson, viewport } from './arm-standard';

const EVERYDAY = 'out of the wearer’s way';
const status = (page: Page) => panel(page).getByRole('region', { name: 'Out of the wearer’s way' }).getByRole('status');
const dayCheck = (page: Page, label: string) => panel(page).getByRole('list', { name: 'Day to day checks' }).getByRole('listitem').filter({ hasText: label });
const limits = (page: Page) => panel(page).getByRole('list', { name: 'Limits stated' }).getByRole('listitem');

const activities = (page: Page) => page.getByRole('region', { name: 'Everyday activities' });
const activity = (page: Page, name: string) => activities(page).getByRole('group', { name: 'Activity' }).getByRole('button', { name, exact: true });
const failsHere = (page: Page, label: string) => activities(page).getByRole('region', { name: 'Checks in this activity' }).getByRole('listitem').filter({ hasText: label });
const stopsShort = (page: Page) => activities(page).locator('[data-stop="true"]');

const inUse = (page: Page) => page.getByRole('region', { name: 'Arm assist in use' });
const lookAs = (page: Page, role: string) => inUse(page).getByRole('group', { name: 'Looking as' }).getByRole('button', { name: role, exact: true });
const press = (page: Page, action: string) => inUse(page).getByRole('group', { name: 'Arm' }).getByRole('button', { name: action, exact: true });
const outcome = (page: Page) => inUse(page).getByRole('status');
const notice = (page: Page) => inUse(page).getByRole('region', { name: 'What the wearer notices' });
const fault = (page: Page) => inUse(page).getByRole('region', { name: 'Faults' }).getByRole('listitem').filter({ hasText: 'Elbow cable slack or broken' });
const repair = (page: Page) => inUse(page).getByRole('region', { name: 'Repair' });
const overview = (page: Page) => inUse(page).getByRole('region', { name: 'Overview' });
const jointLimits = (page: Page) => inUse(page).getByRole('region', { name: 'Joint limits' });

/** The worn parts the opening's words name, by the ids the view lists what it draws under. */
const SPOKEN = [
  'shoulder-strap-left', 'shoulder-strap-right', 'chest-strap', 'waist-belt', 'stop-button', 'back-plate', 'battery', 'controller', 'power-cable',
  'shoulder-motor', 'elbow-motor', 'shoulder-drum', 'elbow-drum', 'shoulder-cable', 'elbow-cable', 'shoulder-pulley', 'elbow-sheath', 'sheath-stop',
  'upper-cuff', 'forearm-cuff', 'elbow-hinge', 'hand-assist',
];

/** The parts the design changes moved or added, which the words about them name. */
const CHANGED = [
  'stop-button', 'upper-cuff', 'upper-straps', 'forearm-straps', 'back-frame', 'elbow-motor', 'shoulder-drum', 'flexion-bearing', 'abduction-bearing',
  'shoulder-joint', 'forearm-ring', 'elbow-sheath', 'upper-bar', 'sheath-stop', 'shoulder-release',
];

/** The part nearest the skin, named while an activity plays, for `pointAt`. */
const MARKED = { marked: true } as const;

/** Moves the pointer to a part's name in the view, or to the marked part's. The names are painted over the canvas and let
 * the pointer through. Each time the worn parts are drawn again their names are put back hidden, and the view shows and
 * places them as it is next drawn, in an animation frame of its own. While the arm moves, as it does lowering after a
 * stop, that happens every frame, and a look in a frame of its own can come before the view's draw in each one and never
 * see the name. So the name's box is read just after a draw shows or moves it, or, where nothing is drawn again, two
 * frames from now. A name the view has not shown within a second fails the step: the words would tell of a part the
 * pointer cannot show. */
const pointAt = async (page: Page, name: string | typeof MARKED): Promise<void> => {
  const box = await page.evaluate(wanted => new Promise<{ x: number; y: number; width: number; height: number } | null>(done => {
    const look = () => {
      const shown = [...document.querySelectorAll<HTMLElement>('.worn-labels > *')]
        .find(label => !label.hidden && (wanted === null ? label.classList.contains('is-marked') : label.textContent === wanted));
      if (!shown) return;
      const { x, y, width, height } = shown.getBoundingClientRect();
      finish({ x, y, width, height });
    };
    // A mutation is answered once the draw that made it has finished, before anything else can hide the names again.
    const drawn = new MutationObserver(look);
    const late = setTimeout(() => finish(null), 1000);
    const finish = (box: { x: number; y: number; width: number; height: number } | null) => {
      drawn.disconnect();
      clearTimeout(late);
      done(box);
    };
    const names = document.querySelector('.worn-labels');
    if (names) drawn.observe(names, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'style'] });
    requestAnimationFrame(() => requestAnimationFrame(look));
  }), typeof name === 'string' ? name : null);
  if (!box) throw new Error(`${typeof name === 'string' ? name : 'The marked part'} is not named in the view to point at.`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
};

/** Zooms the view in on a named part as a person would from the keyboard, until a smaller part beside it is named too:
 * round the shoulder a small part's name has no room among the larger parts' names until the view is enlarged. Before
 * each press of the plus key the arrow keys bring the named part back to the middle of the view, since the view is not
 * enlarged about the middle of what shows and would carry the part out of sight. */
const zoomInOn = async ({ page, expect }: StepContext, near: string, part: string): Promise<void> => {
  const view = viewport(page);
  await view.focus();
  const drawn = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const offset = async () => {
    await drawn();
    const [canvas, label] = [await view.boundingBox(), await page.locator('.worn-labels').getByText(near, { exact: true }).first().boundingBox()];
    if (!canvas || !label) throw new Error(`${near} is not named in the view to zoom in on.`);
    return { across: label.x + label.width / 2 - canvas.x - canvas.width / 2, down: label.y + label.height / 2 - canvas.y - canvas.height / 2, high: label.height };
  };
  // An arrow key pans the view by a fixed step, read off the first press, so the part is brought to within half a step,
  // or within half its name's height before any press. A step read off a press across is kept over one read up or down:
  // a name can move from over its part to under it as others come into view, which moves it up or down only.
  let panPx = 0, readAcross = true;
  const middle = async () => {
    let at = await offset();
    for (let presses = 0; presses < 40; presses++) {
      const sideways = Math.abs(at.across) >= Math.abs(at.down), off = sideways ? at.across : at.down;
      if (Math.abs(off) <= Math.max(panPx, at.high) / 2) return;
      await page.keyboard.press(sideways ? (at.across > 0 ? 'ArrowRight' : 'ArrowLeft') : (at.down > 0 ? 'ArrowDown' : 'ArrowUp'));
      const now = await offset(), moved = Math.abs(sideways ? now.across - at.across : now.down - at.down);
      if (!panPx || sideways && !readAcross) [panPx, readAcross] = [moved, sideways];
      at = now;
    }
    throw new Error(`${near} did not come to the middle of the view with the arrow keys.`);
  };
  const named = async () => {
    await drawn();
    return ((await view.getAttribute('data-worn-named')) ?? '').split(' ').includes(part);
  };
  for (let presses = 0; presses < 12 && !(await named()); presses++) {
    await middle();
    await page.keyboard.press('+');
  }
  expect(await named(), `${part} is named once the view is zoomed in on ${near}`).toBe(true);
};

/** Picks an activity, which plays it once from its start, and waits until the view shows it with what it needs round the person. */
const play = async ({ page, expect }: StepContext, name: string, id: string, around = ''): Promise<void> => {
  await activity(page, name).click();
  await expect(viewport(page)).toHaveAttribute('data-activity-shown', id);
  if (around) await expect(viewport(page)).toHaveAttribute('data-surroundings', around);
};

/** Takes the activity to a moment by its slider, over this long on film, so the person moves there instead of jumping. Each
 * position is set as a drag would set it, since a fill walks the pointer to the slider first every time, which would stutter.
 * Posing the person takes longer than a frame, so where the slider stands is read off the clock: a fixed count of positions
 * would run past the words they are filmed under. An activity still playing is held where it is before the pointer goes to
 * the slider: each step of a hover waits on a frame of the motion, and the motion would be over by the time it got there. */
const seek = async ({ page, expect }: StepContext, to: number, seconds = 1.4): Promise<void> => {
  const slider = activities(page).getByRole('slider', { name: 'Moment of the activity' });
  const set = (share: number) => slider.evaluate((input: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, share.toFixed(2));
  const playing = Number(await slider.inputValue());
  // The slider only tells the bar of a value that differs from the one it shows, so the hold moves it a hundredth on.
  await set(playing + (to > playing ? 0.01 : -0.01));
  await slider.hover();
  const from = Number(await slider.inputValue()), started = Date.now();
  for (let passed = 0; recording && passed < seconds * 1000; passed = Date.now() - started) {
    await set(from + (to - from) * passed / (seconds * 1000));
    await beat(page, 40);
  }
  await set(to);
  await expect(viewport(page)).toHaveAttribute('data-activity-share', to.toFixed(2));
};

/** The arm in the phase the words tell of. A stop holds 2 s and lowers for 9 s in the page's own time, so this waits that out. */
const phase = async ({ page, expect }: StepContext, name: 'still' | 'down'): Promise<void> => {
  await expect(viewport(page)).toHaveAttribute('data-in-use-phase', name, { timeout: 20_000 });
};

export const armEveryday: Actions = {
  'everyday-worn': {
    actions: async (context) => {
      const { page, expect } = context;
      await cut(async () => {
        await openWorkspace(context);
        await startDesign(context, false);
        await drawArm(context);
        // The panel is closed so the person has the whole view, and the names of what they wear the room to be read.
        await panel(page).getByRole('button', { name: 'Close the arm assist standard' }).click();
        await expect(viewport(page)).toHaveAttribute('data-worn-seen', 'front');
      });
      await sentence(page, 0, 0);
      await sentence(page, 1);
      await pointAt(page, 'Chest strap');
      await sentence(page, 2);
      await pointAt(page, 'Stop button');
      await sentence(page, 3);
      await turnPerson(context, 'Back', ['back-plate', 'battery', 'controller']);
      await pointAt(page, 'Battery');
      await sentence(page, 4);
      await pointAt(page, 'Shoulder motor');
      await sentence(page, 5);
      await turnPerson(context, 'Side', ['shoulder-drum', 'shoulder-pulley', 'sheath-stop', 'upper-cuff', 'forearm-cuff']);
      await pointAt(page, 'Shoulder drum');
      await sentence(page, 6);
      await pointAt(page, 'Shoulder sector');
      await sentence(page, 6, -2.6);
      await pointAt(page, 'Sheath stop');
      await sentence(page, 7);
      await pointAt(page, 'Upper arm cuff');
      await sentence(page, 7, -1.8);
      await pointAt(page, 'Forearm cuff');
      await sentence(page, 9);
      await turnPerson(context, 'Front', ['chest-strap', 'waist-belt', 'stop-button']);
    },
    check: async ({ page, expect }) => {
      await expect(viewport(page)).toHaveAttribute('data-body-shown', 'standing');
      await expect(viewport(page)).toHaveAttribute('data-worn-shown', 'worn');
      const drawn = ((await viewport(page).getAttribute('data-worn-parts')) ?? '').split(' ');
      expect(drawn, 'every part the words name is drawn on the person').toEqual(expect.arrayContaining(SPOKEN));
    },
  },

  'everyday-step': {
    actions: async ({ page, expect }) => {
      // The step's checks are worked out on the worn body once it is opened, which takes a while and has nothing to show.
      await cut(async () => {
        await page.getByRole('button', { name: /^Arm standard/ }).click();
        await step(page, 8).click();
        await expect(title(page)).toHaveText('Out of the wearer’s way');
        await expect(status(page)).toHaveText(/checks? of this step/, { timeout: 90_000 });
      });
      await sentence(page, 0, 0);
      await title(page).hover();
      await sentence(page, 1);
      await panel(page).getByText('16, from the arm at rest to the assisted lift').hover();
      await sentence(page, 2);
      await check(page, EVERYDAY, 'Presses only where it is worn').hover();
      await sentence(page, 3);
      await status(page).hover();
      await sentence(page, 4);
      await panel(page).getByText('Left where it is and not judged: palm hook.').hover();
    },
    check: async ({ page, expect }) => {
      await expect(status(page)).toHaveText('1 of 20 checks of this step fail. They are not yet part of the result in step 9.');
      await expect(panel(page).getByRole('list', { name: `Checks of ${EVERYDAY}` }).getByRole('listitem')).toHaveCount(20);
      await expect(panel(page)).toContainText('16, from the arm at rest to the assisted lift');
      await expect(panel(page).getByText('Left where it is and not judged: palm hook.')).toBeVisible();
      await expect(viewport(page)).toHaveAttribute('data-worn-left', 'palm-hook');
    },
  },

  'everyday-eat': {
    actions: async (context) => {
      const { page, expect } = context;
      await panel(page).getByRole('button', { name: 'Play the activities' }).click();
      await expect(viewport(page)).toHaveAttribute('data-activity-shown', 'rest');
      await sentence(page, 1);
      await play(context, 'Hand to mouth', 'mouth', 'chair table');
      await sentence(page, 2);
      await activities(page).getByText('Where the angles come from').click();
      await sentence(page, 3);
      await activities(page).getByText('Where the angles come from').click();
      await seek(context, 0.5);
      await pointAt(page, MARKED);
      await sentence(page, 4);
      await activities(page).locator('[data-marked]').hover();
    },
    check: async ({ page, expect }) => {
      await expect(activity(page, 'Hand to mouth')).toHaveAttribute('aria-pressed', 'true');
      await expect(activities(page)).toContainText('Eating and drinking at a table: the hand brought up to the mouth.');
      await expect(activities(page).locator('[data-marked="sheath-stop"]')).toContainText('Sheath stop, 4.7 mm from the skin');
      await expect(viewport(page)).toHaveAttribute('data-worn-marked', 'sheath-stop');
      await expect(page.locator('.worn-labels .is-marked')).toHaveText('Sheath stop · nearest, 4.7 mm from the skin');
      await expect(activities(page)).toContainText('Gates DH, Walters LS, Cowley J, Wilken JM, Resnik L. Range of motion requirements for upper-limb activities of daily living.');
    },
  },

  'everyday-reaches': {
    actions: async (context) => {
      const { page, expect } = context;
      await play(context, 'Comb the hair', 'comb');
      // Taken to its furthest moment and held there, where the words read the nearest part.
      await seek(context, 0.5, 2);
      await sentence(page, 1);
      await pointAt(page, MARKED);
      await expect(activities(page).locator('[data-marked="sheath-stop"]')).toContainText('Sheath stop, 4.8 mm from the skin');
      await expect(page.locator('.worn-labels .is-marked')).toHaveText('Sheath stop · nearest, 4.8 mm from the skin');
      await sentence(page, 2);
      await play(context, 'Wash under the arm', 'wash');
      await sentence(page, 3);
      await seek(context, 0.5);
      await sentence(page, 4);
      await stopsShort(page).hover();
      await expect(stopsShort(page)).toContainText('The hand meets the trunk, short of the study’s shoulder 55° forward and 8° across, elbow bent 104°.');
      await sentence(page, 5);
      await play(context, 'Behind the back', 'behind');
      await seek(context, 0.5, 1.5);
      await stopsShort(page).hover();
    },
    check: async ({ page, expect }) => {
      await expect(stopsShort(page)).toContainText('The hand meets the thigh, short of the study’s shoulder 68° back and 23° out, elbow bent 101°.');
      const stops = panel(page).getByRole('group', { name: 'Reaches stopped short' });
      await expect(stops).toContainText('Wash under the arm. The hand meets the trunk');
      await expect(stops).toContainText('Behind the back. The hand meets the thigh');
      await expect(check(page, EVERYDAY, 'Presses only where it is worn')).toContainText('the nearest, the sheath stop, is 4.5 mm from it in wash under the arm');
    },
  },

  'everyday-places': {
    actions: async (context) => {
      const { page } = context;
      await activities(page).getByRole('group', { name: 'Activity' }).hover();
      await sentence(page, 1);
      await play(context, 'Sit back', 'chair', 'chair armrests');
      await sentence(page, 2);
      await check(page, EVERYDAY, 'Clear of the chair').hover();
      await sentence(page, 3);
      await play(context, 'Doorway', 'doorway', 'doorway');
      // Walked to the doorway and stood in it, where the words give its width.
      await seek(context, 0.5, 2.2);
      await check(page, EVERYDAY, 'Narrower than an accessible doorway').hover();
      await sentence(page, 4);
      await play(context, 'Lie in bed', 'bed', 'bed');
      await check(page, EVERYDAY, 'Clear of the bed').hover();
      await sentence(page, 5);
      await play(context, 'Car seat', 'car', 'car-seat');
      await check(page, EVERYDAY, 'Clear of a car seat').hover();
      await sentence(page, 6);
      await play(context, 'Arm at rest', 'rest');
      await check(page, EVERYDAY, 'No higher than the head').hover();
    },
    check: async ({ page, expect }) => {
      await expect(check(page, EVERYDAY, 'Clear of the chair')).toContainText('The nearest part to the backrest is the battery, 4.5 mm clear');
      await expect(check(page, EVERYDAY, 'Narrower than an accessible doorway')).toContainText('the person and the device are 114 mm narrower than the 813 mm doorway');
      await expect(check(page, EVERYDAY, 'Clear of the bed')).toContainText('The nearest part to the mattress is the shoulder cable, 9.8 mm clear');
      await expect(check(page, EVERYDAY, 'Clear of a car seat')).toContainText('The nearest part to the seat back is the back frame, 4.5 mm clear');
      await expect(check(page, EVERYDAY, 'No higher than the head')).toContainText('the highest part, the shoulder drum, is 38 mm below the top of the head');
      for (const label of ['Clear of the chair', 'Narrower than an accessible doorway', 'Clear of the bed', 'Clear of a car seat', 'No higher than the head']) await expect(check(page, EVERYDAY, label)).toContainText('Pass');
      await expect(viewport(page)).toHaveAttribute('data-activity-shown', 'rest');
    },
  },

  'everyday-fails': {
    actions: async (context) => {
      const { page, expect } = context;
      await status(page).hover();
      await sentence(page, 1);
      await play(context, 'Put on a coat', 'coat');
      await check(page, EVERYDAY, 'Fits under a coat sleeve').hover();
      await sentence(page, 2);
      await failsHere(page, 'Fits under a coat sleeve').hover();
      await expect(failsHere(page, 'Fits under a coat sleeve')).toContainText('Round the forearm near its cuff’s wrist end, 137 mm past a sleeve’s ease; the forearm bar stands furthest out.');
      await sentence(page, 3);
      await check(page, EVERYDAY, 'Fits under a coat sleeve').locator('.standard-remedy').hover();
    },
    check: async ({ page, expect }) => {
      const failing: Record<string, string> = {
        'Fits under a coat sleeve': 'round the forearm near its cuff’s wrist end, the device adds 196 mm of girth, 137 mm past a sleeve’s 58.6 mm; the forearm bar stands furthest out',
      };
      for (const [label, words] of Object.entries(failing)) {
        await expect(check(page, EVERYDAY, label)).toContainText('Fail');
        await expect(check(page, EVERYDAY, label)).toContainText(words);
        await expect(check(page, EVERYDAY, label).locator('.standard-remedy')).toContainText('To pass:');
      }
      await expect(panel(page).getByRole('list', { name: `Checks of ${EVERYDAY}` }).locator('li[data-pass="false"]')).toHaveCount(1);
    },
  },

  'everyday-changes': {
    actions: async (context) => {
      const { page, expect } = context;
      await activities(page).getByRole('button', { name: 'Close the everyday activities' }).click();
      await expect(activities(page)).toHaveCount(0);
      await turnPerson(context, 'Front', ['stop-button']);
      await sentence(page, 1);
      await pointAt(page, 'Stop button');
      await sentence(page, 2);
      await pointAt(page, 'Upper arm cuff');
      await sentence(page, 2, -2.4);
      await pointAt(page, 'Forearm cuff straps');
      await sentence(page, 3);
      await check(page, EVERYDAY, 'Cuffs clear of each other at full bend').hover();
      await sentence(page, 4);
      await turnPerson(context, 'Back', ['back-plate']);
      await pointAt(page, 'Back plate');
      await sentence(page, 5);
      await sentence(page, 6);
      await pointAt(page, 'Elbow motor');
      await sentence(page, 7);
      await turnPerson(context, 'Side', ['shoulder-drum', 'shoulder-joint', 'sheath-stop']);
      await pointAt(page, 'Shoulder drum');
      await sentence(page, 8);
      await sentence(page, 9);
      await pointAt(page, 'Shoulder ring bearing');
      await sentence(page, 10);
      await check(page, EVERYDAY, 'The device’s joints follow the arm’s').hover();
      await sentence(page, 11);
      await pointAt(page, 'Sheath stop');
      await sentence(page, 12);
      await zoomInOn(context, 'Elbow drum', 'shoulder-release');
      await pointAt(page, 'Shoulder release');
      await sentence(page, 13);
      await check(page, EVERYDAY, 'Off for CPR within 10 s').hover();
      // Turned to their side again, framed as the next step starts from.
      await turnPerson(context, 'Side', ['shoulder-drum', 'shoulder-joint', 'sheath-stop']);
    },
    check: async ({ page, expect }) => {
      const drawn = ((await viewport(page).getAttribute('data-worn-parts')) ?? '').split(' ');
      expect(drawn, 'every changed part the words name is drawn on the person').toEqual(expect.arrayContaining(CHANGED));
      await expect(check(page, EVERYDAY, 'Cuffs clear of each other at full bend')).toContainText('Bending fully, at 150° the cuffs are 12 mm apart.');
      await expect(check(page, EVERYDAY, 'The device’s joints follow the arm’s')).toContainText('The device’s joints stay together within the 3 mm liner in every activity: at most 1 mm apart');
      for (const label of ['Presses only where it is worn', 'Cuffs clear of each other at full bend', 'The device’s joints follow the arm’s', 'Clear of the chair', 'Clear of a car seat', 'No higher than the head', 'Clear of the bed']) {
        await expect(check(page, EVERYDAY, label)).toContainText('Pass');
      }
      await expect(check(page, EVERYDAY, 'Presses only where it is worn')).toContainText('No part presses into the skin where it is not worn');
      await expect(check(page, EVERYDAY, 'Off for CPR within 10 s')).toContainText('Pass');
      await expect(check(page, EVERYDAY, 'Off for CPR within 10 s')).toContainText('A helper takes it off the trunk in about 7 s, in 4 steps, within the 10 s before compressions start. Limit: 10 s.');
    },
  },

  'everyday-fault': {
    actions: async (context) => {
      const { page, expect } = context;
      await panel(page).getByRole('button', { name: 'Try it in use' }).click();
      await phase(context, 'still');
      await expect(viewport(page)).toHaveAttribute('data-in-use-shoulder', '90');
      await sentence(page, 1);
      await inUse(page).getByText('Green, steady; no buzz').hover();
      await sentence(page, 2);
      await inUse(page).getByLabel('Make a fault happen').selectOption({ label: 'Elbow cable slack or broken' });
      // The arm stops as the fault happens, so the press waits for the words that say it stops.
      await sentence(page, 2, -1.3);
      await inUse(page).getByRole('button', { name: 'Make it happen' }).click();
      await expect(outcome(page)).toHaveText('Elbow cable slack or broken made to happen: drum against joint 25°, past 5°. The arm stops and lowers.');
      await expect(inUse(page)).toContainText('The arm is coming down at 10° a second and cannot drop.');
      await sentence(page, 3);
      await inUse(page).getByText('Since the stop').hover();
      await sentence(page, 4);
      await pointAt(page, 'Light and buzzer');
      await sentence(page, 5);
      await inUse(page).getByText('Since the stop').hover();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(notice(page)).toContainText('Stop: the light on your shoulder strap is red, flashing 2 times a second, and it buzzes 10 times.');
      await expect(notice(page)).toContainText('The arm stops where it is, is held there 2 s, then lowers to your side slowly and lets go.');
      await expect(viewport(page)).toHaveAttribute('data-in-use-light', 'red');
      await phase(context, 'down');
      await expect(inUse(page)).toContainText('Down at the side, the motors let go');
      await expect(inUse(page)).toContainText(/Since the stop\s*\d+\.\d s, down after 11 s/);
    },
  },

  'everyday-helper': {
    actions: async ({ page }) => {
      await lookAs(page, 'Helper').click();
      await fault(page).locator('strong').hover();
      await sentence(page, 2);
      await fault(page).getByText('What it means.').hover();
      await sentence(page, 4);
      await fault(page).getByText('What to do.').hover();
    },
    check: async ({ page, expect }) => {
      await expect(fault(page)).toHaveAttribute('data-severity', 'stop');
      await expect(fault(page)).toContainText('Stop: Elbow cable slack or broken');
      await expect(fault(page)).toContainText('What it means. The elbow cable is slack or broken, so its motor no longer holds the elbow');
      await expect(fault(page)).toContainText('What to do. Hold the wearer’s arm under the elbow while it lowers. Do not restart: a technician fits a new elbow cable.');
      await expect(notice(page), 'a helper is not shown what the wearer notices').toHaveCount(0);
    },
  },

  'everyday-repair': {
    actions: async ({ page, expect }) => {
      await fault(page).getByRole('button', { name: 'Open the repair' }).click();
      await repair(page).getByRole('heading').hover();
      await sentence(page, 1);
      await repair(page).getByText('Spares').hover();
      await sentence(page, 2);
      await repair(page).getByRole('button', { name: 'Record the repair' }).click();
      await expect(outcome(page)).toHaveText('Only a technician may record a repair.');
      await sentence(page, 3);
      await outcome(page).hover();
      await sentence(page, 4);
      await lookAs(page, 'Technician').click();
      await repair(page).getByRole('button', { name: 'Record the repair' }).click();
      await expect(outcome(page)).toHaveText('Repair recorded: elbow cable slack or broken is cleared.');
      await outcome(page).hover();
      await sentence(page, 5);
      await press(page, 'Restart').click();
      await expect(outcome(page)).toHaveText('Reset the stop first: restarting takes two steps, so one press can never start the arm.');
      await sentence(page, 6);
      await press(page, 'Reset stop').click();
      await expect(outcome(page)).toHaveText('Stop reset. It does not start the arm: press Restart for that.');
      await sentence(page, 6, -1.4);
      await press(page, 'Restart').click();
    },
    check: async ({ page, expect }) => {
      await expect(outcome(page)).toHaveText('Restarted: the arm assist helps again from the side.');
      await expect(repair(page)).toContainText('3.2 mm (1/8 in) HMPE braided cord, 943 mm');
      for (const heading of ['How to tell', 'The part', 'Spares', 'Tools', 'Check afterwards', 'Inspect']) await expect(repair(page).getByRole('term').filter({ hasText: heading })).toHaveCount(1);
      await expect(inUse(page)).toHaveAttribute('data-open-faults', '');
      await expect(viewport(page)).toHaveAttribute('data-in-use-light', 'green');
    },
  },

  'everyday-stop': {
    actions: async (context) => {
      const { page, expect } = context;
      await lookAs(page, 'Wearer').click();
      await sentence(page, 1);
      await press(page, 'Lift').click();
      await expect(outcome(page)).toHaveText('Lifting: the arm goes up to held out in front.');
      await expect(viewport(page)).toHaveAttribute('data-in-use-shoulder', '90', { timeout: 10_000 });
      await phase(context, 'still');
      await sentence(page, 2);
      await notice(page).getByRole('button', { name: 'Show my hand on the stop' }).click();
      await pointAt(page, 'Stop button');
      await sentence(page, 3, -0.6);
      await press(page, 'Press the stop').click();
      await expect(outcome(page)).toHaveText('Stop button pressed: the arm holds, then lowers to the side.');
      await sentence(page, 4);
      await inUse(page).getByText('Since the stop').hover();
      await sentence(page, 5);
      await notice(page).getByText(/^You can always move against the motors\./).hover();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(notice(page)).toContainText('Your stop is the red button on the front of your belt, toward your right hand. Checked on the body, your right hand reaches it');
      await expect(notice(page)).toContainText('the shoulder gives way to 146 N at the hand, about 15 kg');
      await expect(inUse(page)).toContainText('Red, steady; 1 buzz');
      await phase(context, 'down');
      await expect(inUse(page)).toContainText(/Since the stop\s*\d+\.\d s, down after 11 s/);
    },
  },

  'everyday-overview': {
    actions: async ({ page, expect }) => {
      await inUse(page).getByRole('group', { name: 'Looking as' }).hover();
      await sentence(page, 1);
      await lookAs(page, 'Clinician').click();
      await overview(page).getByRole('heading').hover();
      await sentence(page, 2);
      await overview(page).getByText('Hours of use').hover();
      await sentence(page, 3);
      await overview(page).getByRole('list', { name: 'Repairs' }).hover();
      await sentence(page, 4);
      await overview(page).getByRole('button', { name: 'Sign off the fit' }).click();
      await expect(outcome(page)).toHaveText('Fit signed off.');
      await jointLimits(page).getByRole('heading').hover();
      await sentence(page, 5);
      await jointLimits(page).getByRole('slider', { name: /^Shoulder raised to/ }).hover();
    },
    check: async ({ page, expect }) => {
      // The hours go on counting while the arm helps, so a take that lasts as long as its words reads a hundredth more.
      await expect(overview(page)).toContainText(/Hours of use\s*31\.5[01]/);
      // The 1,240 lifts before this session and the one the wearer has just made.
      await expect(overview(page)).toContainText(/Lifts\s*1,241/);
      await expect(overview(page).getByRole('list', { name: 'Faults this session' }).getByRole('listitem')).toHaveText([/^Elbow cable slack or broken, at \d+ s, cleared at \d+ s$/]);
      await expect(overview(page).getByRole('list', { name: 'Repairs' }).getByRole('listitem')).toHaveText([/^Repaired: elbow cable slack or broken at \d+ s, with 3\.2 mm \(1\/8 in\) HMPE braided cord$/]);
      await expect(overview(page).getByRole('list', { name: 'Sign-offs' }).getByRole('listitem')).toHaveCount(2);
      await expect(jointLimits(page).getByRole('slider', { name: /^Shoulder raised to/ })).toHaveValue('142');
      await expect(jointLimits(page).getByRole('slider', { name: /^Elbow bent to/ })).toHaveValue('150');
    },
  },

  'everyday-added': {
    actions: async (context) => {
      const { page, expect } = context;
      await inUse(page).getByRole('button', { name: 'Close the arm assist in use' }).click();
      await expect(inUse(page)).toHaveCount(0);
      // The view is left close on the arm in use, under the card that turns the person: the turn frames the worn body again.
      await turnPerson(context, 'Front', ['chest-strap', 'waist-belt', 'stop-button']);
      await sentence(page, 1);
      await check(page, EVERYDAY, 'Warm motors off the skin').hover();
      await expect(check(page, EVERYDAY, 'Warm motors off the skin')).toContainText('The nearest a motor comes to the skin is 56 mm');
      await expect(check(page, EVERYDAY, 'Warm motors off the skin')).toContainText('Its winding may reach 70 °C, above the 43 °C skin may touch.');
      await sentence(page, 2);
      await check(page, EVERYDAY, 'Put on and taken off with one hand').hover();
      await expect(check(page, EVERYDAY, 'Put on and taken off with one hand')).toContainText('Pass');
      await sentence(page, 2, -2.6);
      await check(page, EVERYDAY, 'Shoulder straps press lightly').hover();
      await expect(check(page, EVERYDAY, 'Shoulder straps press lightly')).toContainText('1.4 kPa, under the 5.6 kPa held all day');
      await sentence(page, 3);
      await step(page, 9).click();
      await expect(title(page)).toHaveText('Pass or fail, design code and parts');
      await sentence(page, 4);
      await dayCheck(page, 'Liners come out and wash').hover();
      await sentence(page, 4, -2);
      await dayCheck(page, 'Charges overnight').hover();
      await sentence(page, 4, -4);
      await dayCheck(page, 'Weight on the shoulders and hips').hover();
      await sentence(page, 5);
      await dayCheck(page, 'Lasts a day of use').hover();
      await sentence(page, 6);
      await dayCheck(page, 'Flies without asking the airline').hover();
      await sentence(page, 7);
      await dayCheck(page, 'No finger caught at the elbow hinge').hover();
      await sentence(page, 8);
      await limits(page).first().hover();
      await sentence(page, 8, -2.5);
      await limits(page).last().hover();
    },
    check: async ({ page, expect }) => {
      await expect(panel(page)).toContainText('What a day of wearing it asks: read beside the result, not yet part of it. 2 of 6 fail. 2 limits are stated');
      const passing: Record<string, string> = {
        'Liners come out and wash': 'lifts out of its shell',
        'Charges overnight': 'full within 1.5 h, inside a 7 h night',
        'Weight on the shoulders and hips': '24.4 N on the shoulders and 10.5 N on the hips, under the 145 N and 135 N',
        'No finger caught at the elbow hinge': 'The elbow guard covers it: a plate on each bar reaching 100 mm from the hinge',
      };
      const failing: Record<string, string> = {
        'Lasts a day of use': 'enough for 3.2 hours of an active arm',
        'Flies without asking the airline': 'The pack holds 129.6 Wh, over the 100 Wh',
      };
      for (const [label, words] of Object.entries(passing)) await expect(dayCheck(page, label)).toHaveText(new RegExp(`^Pass.*${words}`));
      for (const [label, words] of Object.entries(failing)) await expect(dayCheck(page, label)).toHaveText(new RegExp(`^Fail.*${words}`));
      await expect(dayCheck(page, 'No finger caught at the elbow hinge').locator('.standard-remedy')).toHaveCount(0);
      await expect(limits(page)).toHaveText([/^Limit\s*Keeps splashed water out/, /^Limit\s*Quiet at the ear.*No sound level is given by the motors’ maker/]);
    },
  },

  'everyday-outro': {
    actions: async (context) => {
      const { page } = context;
      await panel(page).getByRole('button', { name: 'Close the arm assist standard' }).click();
      await turnPerson(context, 'Front', ['chest-strap', 'waist-belt', 'stop-button']);
      await sentence(page, 3);
      await page.getByText(/^Design draft, not a medical device\./).hover();
    },
    check: async ({ page, expect }) => {
      await expect(viewport(page)).toHaveAttribute('data-body-shown', 'standing');
      await expect(viewport(page)).toHaveAttribute('data-worn-shown', 'worn');
      await expect(viewport(page)).toHaveAttribute('data-worn-seen', 'front');
      await expect(page.getByText(/^Design draft, not a medical device\. A clinician must check fit, skin and joint movement before anyone wears this\./)).toBeVisible();
    },
  },
};
