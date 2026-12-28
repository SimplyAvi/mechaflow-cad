/* Video 05 of the car-lab series, Drive it. The step's three Try this items are done in turn: cruise control cancelled
 * with the brake and resumed, the automatic WLTC run taken over with the accelerator, and Overheating set off until the
 * red coolant light comes on, then repaired. */
import type { Locator } from '@playwright/test';
import { sentence, type Actions } from '../film';
import {
  bring, carLabStep, clockButton, cluster, controllerLog, cruiseButton, DRIVE_WAIT_MS, expectStatus, expectTicked, faultButton, lab,
  labLine, litLights, openLab, openStep, pedal, pointAtStep, reading, say, whenSimulated,
} from './car-lab';

const controls = (scope: Locator): Locator => scope.getByRole('region', { name: 'Controls', exact: true });
const faults = (scope: Locator): Locator => scope.getByRole('region', { name: 'Inject a fault', exact: true });
const logCard = (scope: Locator): Locator => scope.getByRole('region', { name: 'What the engine controller did', exact: true });
const logLine = (scope: Locator, says: string | RegExp): Locator => controllerLog(scope).filter({ hasText: says });

export const carLabDrive: Actions = {
  'car-drive-open': {
    actions: async (context) => {
      const { page } = context;
      await sentence(page, 0, 0);
      await openLab(context);
      await openStep(lab(page), 'Drive it');
      await whenSimulated(context, cluster(lab(page)));
      await say(page, 1);
      await bring(page, cluster(lab(page)));
      await say(page, 2);
      await bring(page, controls(lab(page)));
      await say(page, 3);
      await bring(page, faults(lab(page)));
      await bring(page, logCard(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(carLabStep(lab(page), 'Drive it')).toHaveAttribute('aria-current', 'step');
      await expect(lab(page).locator('.car-lab-going')).toContainText('cruise control is holding 100 km/h in 6th at about 2,400 rpm');
      expect([await reading(lab(page), 'Speed'), await reading(lab(page), 'Cruise control'), await reading(lab(page), 'Gear')]).toEqual(['100 km/h', 'Cruise 100', '6']);
      await expect(clockButton(lab(page), 'Real time')).toHaveAttribute('aria-pressed', 'true');
      await expectStatus(context, 'step 5 of 6: Drive it', 0, 3);
    },
  },

  'car-drive-brake': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await pedal(lab(page), 'Brake').press('PageUp');
      await expect.poll(() => reading(lab(page), 'Cruise control')).toBe('Set 100');
      await say(page, 1);
      await pedal(lab(page), 'Brake').press('Home');
      await bring(page, cluster(lab(page)));
      await say(page, 2);
      await cruiseButton(lab(page), 'RES +').click();
      await say(page, 3);
      await bring(page, logCard(lab(page)));
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(logLine(lab(page), 'Cruise cancelled')).toContainText('brake pressed');
      await expect(logLine(lab(page), 'Cruise holding 100 km/h again')).toContainText('RES + pressed');
      expect(await reading(lab(page), 'Cruise control')).toBe('Cruise 100');
      await expect(pedal(lab(page), 'Brake')).toHaveAttribute('aria-valuenow', '0');
      await expectTicked(context, lab(page), [true, false, false]);
    },
  },

  'car-drive-takeover': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await clockButton(lab(page), '10×').click();
      await lab(page).getByRole('button', { name: 'Run WLTC automatically' }).click();
      await say(page, 1);
      await bring(page, controls(lab(page)));
      await expect.poll(async () => Number(await pedal(lab(page), 'Accelerator').getAttribute('aria-valuenow')), { timeout: DRIVE_WAIT_MS }).toBeGreaterThan(0);
      await say(page, 2);
      await pedal(lab(page), 'Accelerator').press('PageUp');
      await bring(page, logCard(lab(page)));
      await say(page, 3);
      await clockButton(lab(page), 'Real time').click();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(logLine(lab(page), 'Automatic run started')).toContainText('driving the WLTC class 3b in the gears of the fuel step');
      await expect(logLine(lab(page), 'Driver took over')).toContainText(/accelerator pressed [\d,]+ s into the WLTC/);
      await expect(clockButton(lab(page), 'Real time')).toHaveAttribute('aria-pressed', 'true');
      await expectTicked(context, lab(page), [true, true, false]);
    },
  },

  'car-drive-overheat': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await bring(page, lab(page).getByRole('button', { name: 'Stop and reset' }));
      await lab(page).getByRole('button', { name: 'Stop and reset' }).click();
      await say(page, 1);
      await bring(page, faultButton(lab(page), /^Overheating P0217$/));
      await faultButton(lab(page), /^Overheating P0217$/).click();
      // Set off at real time, the climb is then played at sixty times, so it takes the seconds the words about it take.
      await say(page, 2);
      await clockButton(lab(page), '60×').click();
      await bring(page, cluster(lab(page)));
      await say(page, 3);
      await bring(page, logCard(lab(page)));
      await expect.poll(() => litLights(lab(page)), { timeout: DRIVE_WAIT_MS }).toContain('Engine temperature, on');
      await say(page, 4);
      await clockButton(lab(page), 'Real time').click();
      await bring(page, cluster(lab(page)).getByRole('list', { name: 'Lights on the cluster' }));
      await say(page, 5);
      await bring(page, faultButton(lab(page), /^Overheating/));
      await faultButton(lab(page), /^Overheating/).click();
      await bring(page, logCard(lab(page)));
      await say(page, 6);
      await pointAtStep(lab(page), 'Drive it');
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(logLine(lab(page), 'Fault set off: Overheating')).toContainText('The thermostat sticks shut, so no coolant reaches the radiator.');
      await expect(logLine(lab(page), 'Fan on full, torque limited to 50 %')).toContainText('coolant 112 °C, over the 112 °C limit; code P0217 stored');
      await expect(logLine(lab(page), 'Engine temperature light on')).toContainText('coolant 120 °C: stop safely and switch the engine off');
      await expect(logLine(lab(page), 'Fault repaired: Overheating')).toContainText('its code stays stored until Clear codes in Service');
      await expectTicked(context, lab(page), [true, true, true]);
      await expect(carLabStep(lab(page), 'Drive it')).toHaveAccessibleName(/, done/);
      await expect(labLine(page).filter({ hasText: /steps done$/ })).toHaveText('1 of 6 steps done');
    },
  },
};
