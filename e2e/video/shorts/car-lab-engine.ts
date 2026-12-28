/* Video 02 of the car-lab series, The engine, view by view. The Engine step's three views each have a Try this list of
 * their own, and each item is done in turn: both camshafts turned their furthest on the design sheet, idle and full load
 * on the cycle, and on the curves and map the torque peak read, the best point found and the cruising point reached
 * again. */
import type { Locator } from '@playwright/test';
import { sentence, type Actions } from '../film';
import {
  bring, carLabStep, engineView, expectStatus, expectTicked, figuresIn, going, lab, labLine, openLab, openStep, pointAtStep, say, slide,
  tryList, whenSimulated,
} from './car-lab';

const timing = (scope: Locator): Locator => scope.getByRole('figure', { name: /Intake open/ });
const camSlider = (scope: Locator, cam: 'Intake cam advance' | 'Exhaust cam retard'): Locator => timing(scope).getByRole('slider', { name: new RegExp(`^${cam}`) });
const cycleSlider = (scope: Locator, name: 'Engine speed' | 'Load'): Locator => scope.getByRole('slider', { name: new RegExp(`^${name}`) });
const shares = (scope: Locator): Locator => scope.getByRole('table', { name: /^Where the fuel/ });
const share = (scope: Locator, name: string): Locator => shares(scope).getByRole('row').filter({ hasText: new RegExp(`^${name}`) });
const cycleGives = (scope: Locator): Locator => scope.locator('dl[aria-label="What this cycle gives"]');
const curves = (scope: Locator): Locator => scope.getByRole('region', { name: 'Full-load torque and power', exact: true });
const map = (scope: Locator): Locator => scope.getByRole('region', { name: 'Efficiency map', exact: true });
const mapSlider = (scope: Locator, name: 'Engine speed' | 'Torque'): Locator => map(scope).getByRole('slider', { name: new RegExp(`^${name}`) });
const operatingPoint = (scope: Locator): Locator => map(scope).locator('dl[aria-label="The engine at the operating point"]');
const peaks = (scope: Locator): Locator => curves(scope).locator('dl[aria-label="Peaks beside their targets"]');
const bestPoint = (scope: Locator): Locator => map(scope).locator('dl[aria-label="Best point beside its target"]');

export const carLabEngine: Actions = {
  'car-engine-open': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openLab(context);
      await openStep(lab(page), 'Engine');
      await say(page, 1);
      await bring(page, lab(page).getByRole('region', { name: 'Cylinders and crank', exact: true }));
      await say(page, 2);
      await bring(page, going(lab(page)));
      await say(page, 3);
      await bring(page, lab(page).getByRole('tablist', { name: 'Engine views' }));
      await bring(page, tryList(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(carLabStep(lab(page), 'Engine')).toHaveAttribute('aria-current', 'step');
      await expect(engineView(lab(page), 'Design sheet')).toHaveAttribute('aria-selected', 'true');
      await expect(going(lab(page))).toContainText('4 cylinders of 79 mm bore and 81.5 mm stroke make 1,598 cm³');
      await expectStatus(context, 'step 2 of 6: Engine', 0, 2);
    },
  },

  'car-engine-intake': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, timing(lab(page)));
      await say(page, 1);
      await slide(page, camSlider(lab(page), 'Intake cam advance'), 50, { seconds: 2.5 });
      await say(page, 2);
      await bring(page, timing(lab(page)).locator('strong'));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(timing(lab(page)).locator('strong')).toHaveText('60°');
      await expect(tryList(lab(page)).getByRole('listitem').first()).toContainText('the overlap grows from 10° to 60°');
      await expectTicked(context, lab(page), [true, false]);
    },
  },

  'car-engine-exhaust': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await slide(page, camSlider(lab(page), 'Exhaust cam retard'), 40, { seconds: 2.5 });
      await say(page, 1);
      await bring(page, timing(lab(page)).locator('strong'));
      await say(page, 2);
      await bring(page, timing(lab(page)).getByText(/^The phasers turn each camshaft/));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(timing(lab(page)).locator('strong')).toHaveText('100°');
      await expect(timing(lab(page))).toContainText('at 2,500 rpm the intake camshaft is advanced 20° and the exhaust camshaft retarded 5°, 35° of overlap, which keeps some burned gas in the cylinder');
      await expectTicked(context, lab(page), [true, true]);
    },
  },

  'car-engine-idle': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, engineView(lab(page), 'Cycle'));
      await engineView(lab(page), 'Cycle').click();
      await say(page, 1);
      await slide(page, cycleSlider(lab(page), 'Engine speed'), 750, { seconds: 1 });
      await slide(page, cycleSlider(lab(page), 'Load'), 10, { seconds: 1 });
      await say(page, 2);
      await bring(page, share(lab(page), 'Pumping'));
      await say(page, 3);
      await bring(page, share(lab(page), 'Coolant'));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(cycleSlider(lab(page), 'Engine speed')).toHaveAttribute('aria-valuetext', '750 rpm');
      await expect(cycleSlider(lab(page), 'Load')).toHaveAttribute('aria-valuetext', '10 % of full-load torque');
      await expect(share(lab(page), 'Pumping')).toContainText('12.9 %');
      await expect(share(lab(page), 'Crankshaft')).toContainText('11.6 %');
      await expect(share(lab(page), 'Coolant')).toContainText('46.4 %');
      await expectTicked(context, lab(page), [true, false]);
    },
  },

  'car-engine-full': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await slide(page, cycleSlider(lab(page), 'Engine speed'), 2500, { seconds: 1.2 });
      await slide(page, cycleSlider(lab(page), 'Load'), 100, { seconds: 1.8 });
      await say(page, 1);
      await bring(page, share(lab(page), 'Crankshaft'));
      await say(page, 2);
      await bring(page, cycleGives(lab(page)).locator('dt', { hasText: /^Spark$/ }));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(share(lab(page), 'Crankshaft')).toContainText('35.1 %');
      await expect(share(lab(page), 'Pumping')).toContainText('0.4 %');
      expect((await figuresIn(cycleGives(lab(page))))['Manifold pressure']).toBe('0.987 bar');
      await expect(cycleGives(lab(page))).toContainText('held back 6° from its best timing by the knock limit');
      await expectTicked(context, lab(page), [true, true]);
    },
  },

  'car-engine-peak': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await bring(page, engineView(lab(page), 'Curves and efficiency map'));
      await engineView(lab(page), 'Curves and efficiency map').click();
      await whenSimulated(context, map(lab(page)));
      await say(page, 1);
      await bring(page, curves(lab(page)));
      await slide(page, curves(lab(page)).getByRole('slider', { name: /^Engine speed to read/ }), '4,750 rpm', { seconds: 2 });
      await say(page, 2);
      await bring(page, peaks(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      const read = await figuresIn(curves(lab(page)).locator('dl[aria-label="The curves at one speed"]'));
      expect([read['Engine speed'], read.Torque]).toEqual(['4,750 rpm', '154 N·m']);
      await expect(peaks(lab(page))).toContainText('154 N·m at 4,750 rpm');
      await expect(peaks(lab(page))).toContainText('The target was 155 N·m near 4,000 rpm.');
      await expectTicked(context, lab(page), [true, false, false]);
    },
  },

  'car-engine-best': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, map(lab(page)).getByRole('img').first());
      await say(page, 1);
      await slide(page, mapSlider(lab(page), 'Engine speed'), 2500, { seconds: 1.2 });
      await slide(page, mapSlider(lab(page), 'Torque'), 135, { seconds: 2.2 });
      await say(page, 2);
      await bring(page, operatingPoint(lab(page)));
      await say(page, 3);
      await pointAtStep(lab(page), 'Engine');
    },
    check: async (context) => {
      const { page, expect } = context;
      const point = await figuresIn(operatingPoint(lab(page)));
      expect([point['Engine speed'], point.Torque, point['Brake efficiency']]).toEqual(['2,500 rpm', '135 N·m', '35.1 %']);
      await expect(bestPoint(lab(page))).toContainText('The target was 36 %.');
      await expectTicked(context, lab(page), [true, true, false]);
      await expect(carLabStep(lab(page), 'Engine')).toHaveAccessibleName(/, done/);
      await expect(labLine(page).filter({ hasText: /steps done$/ })).toHaveText('1 of 6 steps done');
    },
  },

  'car-engine-cruise': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await slide(page, mapSlider(lab(page), 'Engine speed'), 2000, { seconds: 1.2 });
      await slide(page, mapSlider(lab(page), 'Torque'), 50, { seconds: 2.2 });
      await say(page, 1);
      await bring(page, operatingPoint(lab(page)));
      await say(page, 2);
      await bring(page, tryList(lab(page)).getByRole('listitem').nth(2));
      await pointAtStep(lab(page), 'Drag and top speed');
    },
    check: async (context) => {
      const { page, expect } = context;
      const point = await figuresIn(operatingPoint(lab(page)));
      expect([point['Engine speed'], point.Torque, point['Brake efficiency'], point['Fuel for each kWh']]).toEqual(['2,000 rpm', '50 N·m', '28.2 %', '309 g/kWh']);
      await expect(bestPoint(lab(page))).toContainText('248 g/kWh');
      await expectTicked(context, lab(page), [true, true, true]);
      await expectStatus(context, 'step 2 of 6: Engine', 3, 3);
    },
  },
};
