/* Video 03 of the car-lab series, Drag and top speed. The step's three Try this items are done in turn: the largest share
 * of the drag build-up pointed at, the roof spoiler tilted up its furthest and back, and 6th regeared its tallest. */
import type { Locator } from '@playwright/test';
import { sentence, type Actions } from '../film';
import {
  bring, carLabStep, dragCard, expectStatus, expectTicked, figuresIn, gearCard, lab, labLine, openLab, openStep, pointAtStep, say, slide,
  tryList, whenSimulated,
} from './car-lab';

const bar = (scope: Locator, feature: string): Locator =>
  dragCard(scope).getByRole('list', { name: 'Drag coefficient by feature' }).getByRole('button', { name: new RegExp(`^${feature}`) });
const spoiler = (scope: Locator): Locator => dragCard(scope).getByRole('slider', { name: /^Roof spoiler angle/ });
const sixth = (scope: Locator): Locator => gearCard(scope).getByRole('slider', { name: /^6th gear ratio/ });
const carDrag = (scope: Locator): Locator => scope.locator('dl[aria-label="The car’s drag"]');
const picked = (scope: Locator): Locator => scope.locator('dl[aria-label="The feature picked"]');
const beside = (scope: Locator): Locator => scope.locator('dl[aria-label="Drag coefficient beside its target"]');
const topSpeed = (scope: Locator): Locator => scope.locator('dl[aria-label="Top speed and 6th gear"]');

export const carLabDrag: Actions = {
  'car-drag-open': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openLab(context);
      await openStep(lab(page), 'Drag and top speed');
      await whenSimulated(context, gearCard(lab(page)));
      await say(page, 1);
      await bring(page, dragCard(lab(page)).getByRole('list', { name: 'Drag coefficient by feature' }));
      await say(page, 2);
      // Off the bars before the page scrolls to the gear chart: the scroll carries whichever bar sits that far below under
      // a resting pointer, which picks it, and with another machine's text metrics that bar was Wheels and arches, ticking
      // the first item before its step. The rail does not scroll with the page. Left only once the bars' sentence is over,
      // so the pointer stays on them while they are described.
      await pointAtStep(lab(page), 'Drag and top speed');
      await bring(page, gearCard(lab(page)).getByRole('img').first());
      await say(page, 3);
      await bring(page, beside(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(carLabStep(lab(page), 'Drag and top speed')).toHaveAttribute('aria-current', 'step');
      await expect(beside(lab(page))).toContainText('0.304 built up');
      await expect(beside(lab(page))).toContainText('The target was 0.29.');
      await expectStatus(context, 'step 3 of 6: Drag and top speed', 0, 3);
    },
  },

  'car-drag-largest': {
    actions: async (context) => {
      const { page, expect } = context;
      await sentence(page, 0, 0);
      // Scrolled so the bars and the reading of the one pointed at are in view together: the pointer stays on the bar
      // while its reading is described, as any bar or part of the car it crosses afterwards is picked in its place.
      await bring(page, picked(lab(page)));
      await bar(lab(page), 'Cooling air').hover();
      await say(page, 1);
      await bar(lab(page), 'Wheels and arches').hover();
      await expect(bar(lab(page), 'Wheels and arches')).toHaveAttribute('aria-pressed', 'true');
      const feature = await figuresIn(picked(lab(page)));
      expect([feature.Feature, feature['Its drag coefficient'], feature['Front wheels'], feature['Rear wheels']])
        .toEqual(['Wheels and arches', '0.0897', 'Fender doesn\'t cover side', 'Fender doesn\'t cover side']);
      await expect(picked(lab(page))).toContainText('30 % of the car’s');
      await expect(picked(lab(page)).getByText('adds 0.0449', { exact: true })).toHaveCount(2);
      await say(page, 3);
      await bring(page, beside(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(dragCard(lab(page)).getByRole('listitem').filter({ hasText: /^MF-1, all together/ })).toContainText('0.3039');
      await expect(beside(lab(page))).toContainText('good to about 7 %; nothing here was measured in a wind tunnel');
      await expectTicked(context, lab(page), [true, false, false]);
    },
  },

  'car-drag-spoiler': {
    actions: async (context) => {
      const { page, expect } = context;
      await sentence(page, 0, 0);
      await bring(page, spoiler(lab(page)));
      await slide(page, spoiler(lab(page)), 15, { seconds: 1.8 });
      await say(page, 1);
      await bring(page, topSpeed(lab(page)));
      // Read while tilted: the step's check sees the spoiler back as designed.
      expect((await figuresIn(carDrag(lab(page))))['Drag coefficient']).toBe('0.341');
      expect((await figuresIn(topSpeed(lab(page))))['Top speed']).toBe('203 km/h in 5th');
      await expectTicked(context, lab(page), [true, true, false]);
      await say(page, 2);
      await bring(page, dragCard(lab(page)).getByText(/^The spoiler’s effect is an estimate/));
      await say(page, 3);
      await bring(page, spoiler(lab(page)));
      await slide(page, spoiler(lab(page)), 0, { seconds: 1.5 });
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(spoiler(lab(page))).toHaveAttribute('aria-valuetext', 'in line with the roof');
      const drag = await figuresIn(carDrag(lab(page)));
      expect([drag['Drag coefficient'], drag['Roof spoiler']]).toEqual(['0.304', 'in line with the roof']);
      const top = await figuresIn(topSpeed(lab(page)));
      expect([top['Top speed'], top['Top speed in 6th']]).toEqual(['211 km/h in 5th', '201 km/h']);
      await expectTicked(context, lab(page), [true, true, false]);
    },
  },

  'car-drag-sixth': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, gearCard(lab(page)).getByRole('img').first());
      await say(page, 1);
      await bring(page, topSpeed(lab(page)));
      await say(page, 2);
      await bring(page, sixth(lab(page)));
      await slide(page, sixth(lab(page)), 0.6, { seconds: 1.5 });
      await say(page, 3);
      await bring(page, topSpeed(lab(page)));
      await say(page, 4);
      await bring(page, tryList(lab(page)));
      await pointAtStep(lab(page), 'Drag and top speed');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(sixth(lab(page))).toHaveAttribute('aria-valuetext', '0.60 to 1');
      const top = await figuresIn(topSpeed(lab(page)));
      expect([top['Top speed'], top['Top speed in 6th'], top['Engine speed at 120 km/h in 6th']]).toEqual(['211 km/h in 5th', '184 km/h', '2,501 rpm']);
      await expect(tryList(lab(page)).getByRole('listitem').nth(2)).toContainText('down from 2,876 rpm, and 6th tops out at 184 km/h');
      await expectTicked(context, lab(page), [true, true, true]);
      await expect(carLabStep(lab(page), 'Drag and top speed')).toHaveAccessibleName(/, done/);
      await expect(labLine(page).filter({ hasText: /steps done$/ })).toHaveText('1 of 6 steps done');
    },
  },
};
