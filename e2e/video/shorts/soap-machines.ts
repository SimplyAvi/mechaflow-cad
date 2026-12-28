/* Video 01 of the soap-plant series, The plant, machine by machine. From the app's start screen into the dish soap plant,
 * the guide and the stack lights, then the process flow drawing read in the order the soap meets it, from the tanker bay
 * to the pallet labeller and the utilities, with a data sheet opened in each part, a station and the station map, and
 * the shift played and paused. */
import type { Page } from '@playwright/test';
import { beat, cut, scrollAlong, sentence, type Actions } from '../film';
import {
  CONTROL, FEED, FILLER, HOLDING, LABELLER, MIXER, PUMP, REACTOR, TRANSFER,
  bring, clock, fact, floor, flow, going, machine, nextStep, panel, point, purpose, shift,
} from './soap-plant';

const legend = (page: Page) => page.getByRole('list', { name: 'How to read the drawing' }).getByRole('listitem');
/** Points at each machine in turn, scrolling the drawing to the first. */
const pointAlong = async (page: Page, names: string[]): Promise<void> => {
  await bring(page, machine(page, names[0]!), point);
  for (const name of names.slice(1)) await point(machine(page, name));
};
const sheet = (page: Page, heading: string) => panel(page).getByRole('heading', { name: heading, exact: true });
/** One of the three case machines, which share a data sheet. */
const CASES = (tag: string): string => `${tag} (Case erector, case packer and case sealer)`;

export const soapMachines: Actions = {
  'soap-open': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await page.getByRole('link', { name: 'Plant simulation' }).hover();
      await sentence(page, 1);
      // Each plant loads behind a loading screen that shows nothing; on a busy machine it ran on past the words naming the
      // dish soap plant, so the wait is left out of the video.
      await page.getByRole('link', { name: 'Plant simulation' }).click();
      await cut(() => expect(page.getByRole('navigation', { name: 'Plants' })).toBeVisible());
      await beat(page, 700);
      await page.getByRole('navigation', { name: 'Plants' }).getByRole('link', { name: 'Dish soap plant' }).click();
      await cut(() => expect(flow(page)).toBeVisible());
      await sentence(page, 2);
      const blurb = page.getByRole('banner').getByText(/^Makes dish soap in/);
      // Under the line's first word the pointer hides none of the figures the words read out.
      await blurb.hover({ position: { x: 2, y: (await blurb.boundingBox())!.height - 1 } });
      await sentence(page, 3);
      await page.getByRole('banner').getByText('Simulation only', { exact: true }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(page).toHaveURL(/[?&]workspace=plant&plant=dish-soap$/);
      await expect(page.getByRole('banner')).toContainText('Makes dish soap in 10,000 kg batches and fills 500 mL bottles, 12 to a case, 108 cases to a pallet.');
      await expect(page.getByRole('banner')).toContainText('Simulation only');
      await expect(clock(page)).toHaveText('06:00');
    },
  },

  'soap-guide': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await purpose(page).hover();
      await beat(page, 1600);
      await going(page).hover();
      await beat(page, 1200);
      await nextStep(page).hover();
      await sentence(page, 1);
      await point(machine(page, MIXER));
      await sentence(page, 2);
      await bring(page, legend(page).first());
      await sentence(page, 3);
      await legend(page).nth(1).hover();
    },
    check: async ({ page, expect }) => {
      await expect(purpose(page)).toContainText('Each machine is grey with one lamp lit: green running, amber needs attention, blue needs a person, red stopped.');
      await expect(legend(page).first()).toHaveText('Stack light, top to bottom: red stopped or faulted, blue needs a person, amber needs attention, green running.');
      await expect(legend(page).nth(1)).toHaveText('Grey fill: what a tank holds.');
      await expect(legend(page).first()).toBeInViewport();
    },
  },

  'soap-receiving': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, page.getByText('Every machine, in the order the product meets it.', { exact: false }));
      await sentence(page, 1);
      await pointAlong(page, ['U-101 Tanker unloading station', 'TK-111 SLES bulk tank', 'TK-112 LABSA bulk tank', 'TK-113 Caustic soda bulk tank', 'TK-114 CAPB bulk tank']);
      await sentence(page, 2);
      await pointAlong(page, ['U-115 Drum and IBC station', 'TK-121 fragrance (Day tanks)', 'TK-122 dye (Day tanks)', 'TK-123 preserv. (Day tanks)', 'TK-124 citric (Day tanks)']);
      await sentence(page, 3);
      await point(machine(page, 'TK-131 Brine dissolver'));
      await sentence(page, 4);
      await pointAlong(page, ['F-201 Multimedia filter', 'SF-202 Softener', 'RO-203 Reverse osmosis unit', 'UV-204 Ultraviolet unit']);
      await sentence(page, 5);
      await pointAlong(page, ['TK-205 purified water (Purified water tank and loop)', 'P-206 loop (Purified water tank and loop)']);
    },
    check: async ({ page, expect }) => {
      await expect(machine(page, 'TK-111 SLES bulk tank')).toHaveAccessibleName(/^TK-111 SLES bulk tank: in service, \d+% full$/);
      await expect(machine(page, 'RO-203 Reverse osmosis unit')).toHaveAccessibleName('RO-203 Reverse osmosis unit: working');
      await expect(machine(page, 'P-206 loop (Purified water tank and loop)')).toBeInViewport();
    },
  },

  'soap-reactor': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, machine(page, 'WD-301 Weigh and dosing skid'), point);
      await sentence(page, 1);
      await pointAlong(page, [REACTOR, 'P-312 (Transfer pumps)']);
      await sentence(page, 2);
      await point(machine(page, MIXER));
      await sentence(page, 3);
      await machine(page, MIXER).click();
      await sentence(page, 4);
      await panel(page).getByText(/^About 2\.5 hours a batch\./).hover();
    },
    check: async ({ page, expect }) => {
      await expect(machine(page, MIXER).locator('.plant-flowsymbol-note')).toHaveText(['Batch 1, phase 1 of 10', 'Check the vessel']);
      await expect(sheet(page, MIXER)).toBeVisible();
      await expect(panel(page)).toContainText('12 m³');
      await expect(panel(page)).toContainText('About 2.5 hours a batch.');
    },
  },

  'soap-sheet': {
    actions: async ({ page }) => {
      // The hazards close the sheet: the scroll ends while their sentence is said, not with the line, or they came after it.
      await scrollAlong(page, panel(page), 0.05, 0.72);
      await sentence(page, 3);
      await panel(page).getByRole('heading', { name: 'Hazards', exact: true }).hover();
    },
    check: async ({ page, expect }) => {
      for (const part of ['Materials of construction', 'Drive and power', 'Instruments and signals', 'Interlocks', 'Failure modes', 'Maintenance plan', 'Hazards']) {
        await expect(panel(page).getByRole('heading', { name: part, exact: true }), part).toBeVisible();
      }
      // Most failure modes name a reading with its levels, some a trip too, such as the gearbox's from its standard.
      await expect(panel(page)).toContainText('ISO 20816-3');
      await expect(panel(page)).toContainText('Estimate');
      await expect(panel(page).getByRole('heading', { name: 'Hazards', exact: true })).toBeInViewport();
    },
  },

  'soap-finishing': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await pointAlong(page, [TRANSFER, 'F-331 Bag filter', 'DA-341 Vacuum deaerator']);
      await sentence(page, 1);
      await point(machine(page, 'AT-323/4 pH, viscosity (Inline viscometer and pH probe)'));
      await sentence(page, 2);
      await point(machine(page, HOLDING));
      await beat(page, 900);
      await machine(page, 'QC-371 Quality lab').click();
      // A click lands in the middle of the machine's box, over the tag the words are naming.
      await point(machine(page, 'QC-371 Quality lab'));
      await sentence(page, 3);
      await panel(page).getByText(/^Checks raw materials, batches, packaging and water/).hover();
      await sentence(page, 4);
      await point(machine(page, 'TK-363 Rework tank'));
    },
    check: async ({ page, expect }) => {
      await expect(sheet(page, 'QC-371 Quality lab')).toBeVisible();
      await expect(panel(page)).toContainText('Checks raw materials, batches, packaging and water, and keeps retained samples.');
      await expect(machine(page, TRANSFER)).toHaveAccessibleName(`${TRANSFER}: starved`);
    },
  },

  'soap-line': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, machine(page, FEED), point);
      await sentence(page, 1);
      await pointAlong(page, ['UN-401 Bottle unscrambler', 'AR-402 Air rinser', FILLER, 'CP-404 Capper']);
      await sentence(page, 2);
      await pointAlong(page, ['CV-409 Conveyor to the rinser', 'CV-409 Accumulation table before the filler', 'CV-409 Accumulation table before the labeller']);
      await sentence(page, 3);
      await machine(page, FILLER).click();
      await panel(page).getByText(/^Rotary net-weight filler, 24 heads, 120 bottles a minute/).hover();
      await sentence(page, 4);
      await pointAlong(page, [LABELLER, 'CD-406 Lot and date coder', 'CW-407 Checkweigher with reject', 'VI-408 Vision inspection']);
      await sentence(page, 5);
      await pointAlong(page, ['Rework bench (Rework tank)', 'TK-363 Rework tank']);
      await sentence(page, 6);
      await pointAlong(page, [CASES('CE-410 case erector'), CASES('PK-411 case packer'), CASES('CS-412 case sealer')]);
      await sentence(page, 7);
      await pointAlong(page, ['PZ-413 Palletiser', 'SW-414 wrapper (Stretch wrapper and pallet labeller)', 'PL-415 pallet labels (Stretch wrapper and pallet labeller)']);
    },
    check: async ({ page, expect }) => {
      await expect(sheet(page, FILLER)).toBeVisible();
      await expect(panel(page)).toContainText('Rotary net-weight filler, 24 heads, 120 bottles a minute.');
      await expect(machine(page, 'PL-415 pallet labels (Stretch wrapper and pallet labeller)')).toBeInViewport();
    },
  },

  'soap-services': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await bring(page, machine(page, 'CIP-501 Clean-in-place skid'), point);
      await sentence(page, 1);
      await point(machine(page, 'WW-601 Wastewater pretreatment'));
      await sentence(page, 2);
      await pointAlong(page, ['AC-701/AD-702 compressed air (Air compressor and dryer)', 'CH-711 Glycol chiller', 'HW-721/E-722 hot water (Hot water generator and heat exchanger)']);
      await sentence(page, 3);
      await machine(page, 'EL-731 Electrical supply').click();
      await expect(sheet(page, 'EL-731 Electrical supply')).toBeVisible();
      await expect(fact(page, 'State')).toHaveText('Not simulated');
      await fact(page, 'State').hover();
      await beat(page, 700);
      await machine(page, CONTROL).click();
      await fact(page, 'State').hover();
    },
    check: async ({ page, expect }) => {
      await expect(sheet(page, CONTROL)).toBeVisible();
      await expect(fact(page, 'State')).toHaveText('Not simulated');
      await expect(machine(page, CONTROL)).toHaveAccessibleName(`${CONTROL}: not simulated`);
    },
  },

  'soap-station': {
    actions: async ({ page }) => {
      await sentence(page, 0, 0);
      await bring(page, machine(page, FEED), point);
      await machine(page, FEED).click();
      await sentence(page, 1);
      await panel(page).getByRole('button', { name: `Open ${PUMP}`, exact: true }).click();
      await panel(page).getByText(/^Feeds released soap from the holding tanks/).hover();
      await sentence(page, 2);
      await fact(page, 'Makes').hover();
      await beat(page, 700);
      await fact(page, 'Cycle').hover();
      await beat(page, 700);
      await fact(page, 'TK-361 and TK-362 holding tanks').hover();
      await sentence(page, 3);
      await bring(page, panel(page).getByLabel('What looks wrong'));
      await beat(page, 600);
      await panel(page).getByRole('button', { name: 'Call maintenance' }).hover();
      await sentence(page, 4);
      await page.getByRole('radio', { name: 'Station map' }).click();
    },
    check: async ({ page, expect }) => {
      await expect(floor(page).getByRole('button')).toHaveCount(34);
      await expect(panel(page).getByRole('heading', { name: PUMP, level: 2 })).toBeVisible();
      await expect(panel(page).getByText(/^Feeds released soap from the holding tanks/)).toContainText('a hundred kilograms at a time');
      await expect(fact(page, 'Makes')).toHaveText('Soap at the filler');
      await expect(fact(page, 'Cycle')).toHaveText('58 s');
      await expect(fact(page, 'TK-361 and TK-362 holding tanks')).toHaveText('7,900 of 31,050 kg');
      await expect(panel(page).getByRole('button', { name: 'Call maintenance' })).toBeVisible();
    },
  },

  'soap-play': {
    actions: async ({ page, expect }) => {
      await sentence(page, 0, 0);
      await page.getByRole('radio', { name: 'Process flow' }).click();
      await expect(flow(page)).toBeVisible();
      await shift(page).getByRole('button', { name: 'Play' }).click();
      await expect(clock(page)).not.toHaveText('06:00');
      await sentence(page, 1);
      await clock(page).hover();
      await beat(page, 1200);
      await bring(page, machine(page, MIXER), point);
      await sentence(page, 2);
      await shift(page).getByRole('button', { name: 'Pause' }).click();
      await sentence(page, 3);
      await point(machine(page, FEED));
    },
    check: async ({ page, expect }) => {
      await expect(shift(page).getByRole('button', { name: 'Play' })).toBeVisible();
      await expect(clock(page)).not.toHaveText('06:00');
      await expect(page.getByRole('radio', { name: '1 min a second' })).toBeChecked();
      const stopped = await clock(page).textContent();
      // Playing at a minute a second, the clock's minutes would turn over within a second; paused, they stay.
      await page.waitForTimeout(1200);
      await expect(clock(page)).toHaveText(stopped ?? '');
    },
  },
};
