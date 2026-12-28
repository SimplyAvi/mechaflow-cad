/* Video 06 of the car-lab series, Service. A misfire set off in Drive it is read in Service, its code cleared before the
 * repair and stored again, cleared for good once a new ignition coil is in, and the odometer dragged to the visit it
 * names: the step's four Try this items in turn. */
import type { Locator } from '@playwright/test';
import { sentence, type Actions } from '../film';
import {
  bring, carLabStep, clearCodes, clearedNote, clockButton, cluster, codesRead, controllerLog, DRIVE_WAIT_MS, expectStatus, expectTicked,
  faultButton, figuresIn, freezeFrame, lab, labLine, litLights, nextVisit, odometer, openLab, openStep, pointAtStep, say, slide,
  storedCodes, tryList, whenSimulated,
} from './car-lab';

const install = (scope: Locator): Locator => codesRead(scope).first().getByRole('button', { name: 'Install a new pencil ignition coil' });

export const carLabService: Actions = {
  'car-service-open': {
    actions: async (context) => {
      const { page, expect } = context;
      await sentence(page, 0, 0);
      await openLab(context);
      await openStep(lab(page), 'Drive it');
      await whenSimulated(context, cluster(lab(page)));
      await say(page, 1);
      await bring(page, clockButton(lab(page), '10×'));
      await clockButton(lab(page), '10×').click();
      await say(page, 2);
      await bring(page, faultButton(lab(page), /^Misfire, cylinder 3 P0303$/));
      await faultButton(lab(page), /^Misfire, cylinder 3 P0303$/).click();
      await expect(storedCodes(lab(page))).toContainText(['P0303'], { timeout: DRIVE_WAIT_MS });
      await say(page, 3);
      await bring(page, cluster(lab(page)).getByRole('list', { name: 'Lights on the cluster' }));
      await say(page, 4);
      await bring(page, controllerLog(lab(page)).filter({ hasText: 'Fuel to cylinder 3 cut' }));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(storedCodes(lab(page))).toContainText(['Cylinder 3 misfire detected']);
      await expect(controllerLog(lab(page)).filter({ hasText: 'code P0303 stored' })).toContainText('cylinder 3 has not fired for 200 revolutions');
      // The light flashes only until the controller cuts the dead cylinder's fuel, a window of revolutions later; then it stays on.
      await expect(controllerLog(lab(page)).filter({ hasText: 'Fuel to cylinder 3 cut' })).toContainText('the check engine light stays on', { timeout: DRIVE_WAIT_MS });
      expect(await litLights(lab(page))).toContain('Check engine, on');
      await expectStatus(context, 'step 5 of 6: Drive it', 0, 3);
    },
  },

  'car-service-read': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await openStep(lab(page), 'Service');
      await bring(page, codesRead(lab(page)).first());
      await say(page, 1);
      await bring(page, freezeFrame(lab(page)));
      await say(page, 2);
      await bring(page, install(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(codesRead(lab(page))).toHaveCount(1);
      await expect(codesRead(lab(page)).first()).toContainText('P0303 Cylinder 3 misfire detected');
      await expect(codesRead(lab(page)).first()).toContainText('Likely cause: the ignition coil of cylinder 3 has failed, so that cylinder does not fire.');
      // The frame is the drive as it was when the code was stored, which falls a moment later or earlier from one run to the next.
      expect((await figuresIn(freezeFrame(lab(page))))['Vehicle speed']).toMatch(/^(9[5-9]|10[0-5]) km\/h$/);
      await expectStatus(context, 'step 6 of 6: Service', 1, 4);
      await expectTicked(context, lab(page), [true, false, false, false]);
    },
  },

  'car-service-clear-early': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await bring(page, clockButton(lab(page), 'Paused'));
      await clockButton(lab(page), 'Paused').click();
      await bring(page, clearCodes(lab(page)));
      await clearCodes(lab(page)).click();
      await say(page, 1);
      await bring(page, clearedNote(lab(page)));
      await say(page, 2);
      await bring(page, clockButton(lab(page), '10×'));
      await clockButton(lab(page), '10×').click();
      await expect(codesRead(lab(page))).toHaveCount(1, { timeout: DRIVE_WAIT_MS });
      await bring(page, codesRead(lab(page)).first());
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(clearedNote(lab(page))).toContainText('P0303 will come back: its fault is still there for the monitor to find.');
      await expect(codesRead(lab(page)).first()).toContainText('P0303 Cylinder 3 misfire detected');
      await expectTicked(context, lab(page), [true, true, false, false]);
    },
  },

  'car-service-repair': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, install(lab(page)));
      await install(lab(page)).click();
      await say(page, 1);
      await clearCodes(lab(page)).click();
      await bring(page, clearedNote(lab(page)));
      await say(page, 2);
      await pointAtStep(lab(page), 'Service');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(codesRead(lab(page))).toHaveCount(0);
      await expect(clearedNote(lab(page))).toContainText('Its fault is repaired, so it stays cleared.');
      expect((await figuresIn(lab(page).locator('dl[aria-label="Engine controller status"]')))['Check engine light']).toBe('off');
      await expectTicked(context, lab(page), [true, true, true, false]);
      await expect(carLabStep(lab(page), 'Service')).toHaveAccessibleName(/, done/);
    },
  },

  'car-service-odometer': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, odometer(lab(page)));
      await slide(page, odometer(lab(page)), 40000, { seconds: 2.4 });
      await say(page, 1);
      await bring(page, lab(page).locator('dl[aria-label="Next service visit"]'));
      await say(page, 2);
      await bring(page, tryList(lab(page)));
      await labLine(page).filter({ hasText: 'All figures simulated' }).hover();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(odometer(lab(page))).toHaveAttribute('aria-valuetext', '40,000 km');
      expect((await nextVisit(lab(page)))['Next visit']).toBe('45,000 km — in 5,000 km');
      await expect(tryList(lab(page)).getByRole('listitem').nth(3)).toContainText('replaces the engine oil and filter and the air filter');
      await expectTicked(context, lab(page), [true, true, true, true]);
      await expectStatus(context, 'step 6 of 6: Service', 4, 4);
    },
  },
};
