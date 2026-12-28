/* Video 04 of the car-lab series, Fuel on drive cycles. The step's three Try this items are done in turn: a second of the
 * WLTC read by dragging along its speed chart, both EPA cycles driven, and the shift-up line moved to 2,500 rpm. */
import type { Locator, Page } from '@playwright/test';
import { beat, sentence, type Actions } from '../film';
import {
  bring, carLabStep, cycleButton, cycleMapCard, expectStatus, expectTicked, figuresIn, fuelFigures, lab, labLine, openLab, openStep,
  pointAtStep, say, slide, traceCard, tryList, whenSimulated,
} from './car-lab';

const timeSlider = (scope: Locator): Locator => traceCard(scope).getByRole('slider', { name: /^Time to read/ });
const reading = (scope: Locator): Locator => scope.locator('dl[aria-label="The second being read"]');
const onTheMap = (scope: Locator): Locator => scope.locator('dl[aria-label="The cycle on the map"]');
const shiftUp = (scope: Locator): Locator => cycleMapCard(scope).getByRole('slider', { name: /^Shift up from/ });

/**
 * Drags along the cycle's speed chart from the second being read to `to`, as a person reads another second: the reading
 * follows the pointer. The chart's drag area spans the cycle's seconds evenly; each second is picked by the left edge it
 * starts at, so the pointer aims at the middle of one.
 */
async function dragAlong(page: Page, scope: Locator, to: number): Promise<void> {
  const area = traceCard(scope).locator('svg').first().locator('rect.car-lab-hit');
  await bring(page, area);
  const box = (await area.boundingBox())!;
  const seconds = Number(await timeSlider(scope).getAttribute('max')) + 1;
  const from = Number(await timeSlider(scope).inputValue());
  const x = (second: number): number => box.x + (second + 0.5) / seconds * box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(x(from), y);
  await page.mouse.down();
  const moves = 24;
  for (let move = 1; move <= moves; move++) {
    await page.mouse.move(x(from + (to - from) * move / moves), y);
    await beat(page, 50);
  }
  await page.mouse.up();
}

export const carLabFuel: Actions = {
  'car-fuel-open': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openLab(context);
      await openStep(lab(page), 'Fuel on drive cycles');
      await whenSimulated(context, cycleMapCard(lab(page)));
      await say(page, 1);
      await bring(page, lab(page).locator('.car-lab-going'));
      await say(page, 3);
      await bring(page, fuelFigures(lab(page), 'WLTC class 3b'));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(carLabStep(lab(page), 'Fuel on drive cycles')).toHaveAttribute('aria-current', 'step');
      await expect(lab(page).locator('.car-lab-going')).toContainText('The gear for each second follows the UN rule test drivers use');
      expect((await figuresIn(fuelFigures(lab(page), 'WLTC class 3b')))['Fuel use']).toBe('5.4 L/100 km');
      await expectStatus(context, 'step 4 of 6: Fuel on drive cycles', 0, 3);
    },
  },

  'car-fuel-read': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, reading(lab(page)));
      await say(page, 2);
      await dragAlong(page, lab(page), 1200);
      await say(page, 3);
      await bring(page, reading(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      const second = await figuresIn(reading(lab(page)));
      expect([second.Time, second.Speed, second['The car'], second['Engine speed'], second['Fuel flow']])
        .toEqual(['1,200 s', '86.6 km/h', 'Driving in 6th', '2,075 rpm', '5.04 L/h']);
      await expect(reading(lab(page))).toContainText('High phase');
      await expect(tryList(lab(page)).getByRole('listitem').first()).toContainText('at 1,724 s: 131 km/h in 6th at 3,146 rpm, burning 8.69 L/h');
      await expectTicked(context, lab(page), [true, false, false]);
    },
  },

  'car-fuel-epa': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, fuelFigures(lab(page), 'WLTC class 3b'));
      await say(page, 1);
      await bring(page, cycleButton(lab(page), 'EPA city (UDDS)'));
      await cycleButton(lab(page), 'EPA city (UDDS)').click();
      await say(page, 2);
      await cycleButton(lab(page), 'EPA highway (HWFET)').click();
      await bring(page, fuelFigures(lab(page), 'EPA highway (HWFET)'));
      await pointAtStep(lab(page), 'Fuel on drive cycles');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(cycleButton(lab(page), 'WLTC class 3b')).toContainText('5.4 L/100 km');
      await expect(cycleButton(lab(page), 'EPA city (UDDS)')).toContainText('5.3 L/100 km');
      await expect(cycleButton(lab(page), 'EPA highway (HWFET)')).toContainText('4.3 L/100 km');
      await expect(tryList(lab(page)).getByRole('listitem').nth(1)).toContainText('122 g/km of carbon dioxide and 928 km on a full tank');
      await expect(tryList(lab(page)).getByRole('listitem').nth(1)).toContainText('4.9 L/100 km combined');
      await expectTicked(context, lab(page), [true, true, false]);
      await expect(carLabStep(lab(page), 'Fuel on drive cycles')).toHaveAccessibleName(/, done/);
    },
  },

  'car-fuel-shift': {
    actions: async (context) => {
      const { page, expect } = context;
      await sentence(page, 0, 0);
      await cycleButton(lab(page), 'WLTC class 3b').click();
      await bring(page, cycleMapCard(lab(page)).getByRole('img').first());
      await say(page, 1);
      await bring(page, onTheMap(lab(page)));
      // Read before the shift, which the step's check reads after.
      const before = await figuresIn(onTheMap(lab(page)));
      expect([before['Shift up from'], before['Engine efficiency']]).toEqual(['1,438 rpm', '27.4 %']);
      await say(page, 2);
      await bring(page, shiftUp(lab(page)));
      await slide(page, shiftUp(lab(page)), 2500, { seconds: 2.4 });
      await bring(page, cycleMapCard(lab(page)).getByRole('img').first());
      await say(page, 3);
      await bring(page, fuelFigures(lab(page), 'WLTC class 3b'));
      await say(page, 4);
      await labLine(page).filter({ hasText: /^Try this: / }).hover();
      await pointAtStep(lab(page), 'Drive it');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(shiftUp(lab(page))).toHaveAttribute('aria-valuetext', '2,500 rpm');
      const fuel = await figuresIn(fuelFigures(lab(page), 'WLTC class 3b'));
      expect([fuel['Fuel use'], fuel['Carbon dioxide'], fuel['Range on a full tank']]).toEqual(['6.2 L/100 km', '140 g/km', '809 km']);
      expect((await figuresIn(onTheMap(lab(page))))['Engine efficiency']).toBe('24.4 %');
      await expectTicked(context, lab(page), [true, true, true]);
      await expectStatus(context, 'step 4 of 6: Fuel on drive cycles', 3, 3);
    },
  },
};
