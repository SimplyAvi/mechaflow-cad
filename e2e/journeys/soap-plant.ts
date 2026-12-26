import type { Locator, Page } from '@playwright/test';
import type { Journey } from '../gate/types';
import { actAs, guidance, nextStep, panel, runUntilNeeded } from './plant';

/*
 * A shift in the dish soap plant, as its quality inspector runs it: open the plant by its address, run until the first
 * batch is held for the inspector's test, release it into the holding tanks, and run on to the next batch while the
 * screen counts the bottles filled, the cases packed and the pallets made. An address that names no plant opens the
 * first plant. The simulation is seeded, so every run of the shift is the same shift.
 *
 * The need it stands for: the dish soap plant works on screen for a person who opens it and plays a shift, from a batch
 * made and released to the pallets counted, and not only in the plant's own tests.
 */

const plantPath = (plant: string): string => `/?workspace=plant&plant=${plant}`;
const floor = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant floor map' });
const station = (page: Page, name: string): Locator => floor(page).getByRole('button', { name: new RegExp(`^${name}:`) });
const shift = (page: Page): Locator => page.getByRole('toolbar', { name: 'Shift' });
const release = (page: Page): Locator => nextStep(page).getByRole('button', { name: 'Test and release the held work at P-322 transfer to holding' });

const FEED = 'P-361 feed to the filler';
const HOLDING_TANKS = 'TK-361 and TK-362 holding tanks';

/** What a station's panel, opened from the map, says beside one of its facts. */
async function factAt(page: Page, name: string, fact: string): Promise<Locator> {
  await station(page, name).click();
  return panel(page).getByRole('term').filter({ hasText: new RegExp(`^${fact}$`) }).locator('xpath=following-sibling::dd[1]');
}

/** What each page reported as an error since its journey opened it. */
const errors = new WeakMap<Page, string[]>();

export const soapPlant: Journey = {
  id: 'soap-plant',
  title: 'A shift in the dish soap plant: a batch held for quality, its release, and bottles, cases and pallets counted',
  steps: [
    {
      id: 'soap-plant.open',
      title: 'The dish soap plant opens at its own address, says what it makes and shows its stations from unloading to pallets',
      run: async ({ page, expect }) => {
        const reported: string[] = [];
        errors.set(page, reported);
        page.on('pageerror', error => reported.push(error.message));
        page.on('console', message => { if (message.type() === 'error') reported.push(message.text()); });

        await page.goto(plantPath('dish-soap'));
        await expect(page.getByRole('heading', { name: 'MechaFlow Plant simulation' })).toBeVisible();
        await expect(page.getByRole('banner')).toContainText('Dish soap plant');
        await expect(page.getByRole('banner')).toContainText('Makes dish soap in 10,000 kg batches and fills 500 mL bottles, 12 to a case, 108 cases to a pallet.');
        for (const name of ['U-101 unloading SLES', 'Water treatment train', 'R-311 premix reactor', 'M-321 main mixer', 'P-322 transfer to holding',
          'FL-403 filler and CP-404 capper', 'PK-411 case packer', 'PZ-413 palletiser', 'CIP-501 cleaning skid', 'WW-601 wastewater plant', 'CH-711 glycol chiller']) {
          await expect(station(page, name)).toBeVisible();
        }
        await expect(floor(page).getByRole('button')).toHaveCount(34);
        await expect(shift(page)).toContainText('06:00');
        await expect(guidance(page).getByRole('heading', { level: 2 })).toHaveText(/^The plant is running/);
      },
    },
    {
      id: 'soap-plant.held-batch',
      title: 'Running as the quality inspector stops when the first batch is filtered and held for the inspector\'s test, with the holding tanks down to 32 kg and the filler out of soap',
      run: async ({ page, expect }) => {
        await actAs(page, 'Hana Sato, quality inspector');
        await runUntilNeeded(page);
        // The mixer's ten phases take 9,300 s and the transfer through the filter 1,800 s: 11,100 s from 06:00.
        await expect(shift(page)).toContainText('09:05');
        await expect(guidance(page).getByRole('heading', { level: 2 })).toHaveText('P-322 transfer to holding is held for quality.');
        await expect(station(page, 'P-322 transfer to holding')).toHaveAccessibleName('P-322 transfer to holding: held for quality');
        await expect(station(page, 'FL-403 filler and CP-404 capper')).toHaveAccessibleName('FL-403 filler and CP-404 capper: starved');
        // The shift starts with 8,000 kg in the holding tanks, two of 15 m³ at 1.035 kg a litre. The feed has sent on
        // 80 parts of 99.6 kg, and the 32 kg left are less than a part.
        await expect(await factAt(page, FEED, HOLDING_TANKS)).toHaveText('32 of 31,050 kg');
        await expect(release(page)).toBeVisible();
      },
    },
    {
      id: 'soap-plant.release',
      title: 'The quality inspector tests and releases the held batch, and its soap is in the holding tanks for the filler',
      run: async ({ page, expect }) => {
        await release(page).click();
        await expect(page.getByRole('status').filter({ hasText: 'Hana Sato tested and released the held work at P-322 transfer to holding.' })).toBeVisible();
        await expect(station(page, 'P-322 transfer to holding')).not.toHaveAccessibleName(/held/);
        await expect(release(page)).toHaveCount(0);
        // The batch's 9,960 kg join the 32 kg in the holding tanks, and the feed takes its next 99.6 kg at once.
        await expect(await factAt(page, FEED, HOLDING_TANKS)).toHaveText('9,892 of 31,050 kg');
        await expect(station(page, FEED)).toHaveAccessibleName(`${FEED}: working`);
      },
    },
    {
      id: 'soap-plant.counts',
      title: 'Running on to the next batch\'s hold, the screen counts the bottles filled, the cases packed and the pallets made',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        // The mixer makes a batch every 221 minutes, so the second is held 13,260 s after the first.
        await expect(shift(page)).toContainText('12:46');
        await expect(guidance(page).getByRole('heading', { level: 2 })).toHaveText('P-322 transfer to holding is held for quality.');
        // The starting stock and the first batch reached the filler as 180 parts of 99.5 kg: 17,910 kg, which fill
        // 34,442 bottles of 0.52 kg. This seed's checks rejected 19 of them and 7 are on the line: 34,416 in 2,868
        // cases of 12. Of those, 2,808 are on 26 pallets of 108 and 60 wait for the next.
        await expect(await factAt(page, 'FL-403 filler and CP-404 capper', 'Made')).toHaveText('34442');
        await expect(await factAt(page, 'PK-411 case packer', 'Made')).toHaveText('2868');
        await expect(await factAt(page, 'PZ-413 palletiser', 'Made')).toHaveText('26');
        const figures = page.getByRole('region', { name: 'Shift figures' });
        await expect(figures).toContainText(/Pallets made\s*26/);
        await expect(figures).toContainText('24 planned by now');
      },
    },
    {
      id: 'soap-plant.unknown-plant',
      title: 'An address that names no plant opens the first plant, and nothing on the way reported an error',
      run: async ({ page, expect }) => {
        await page.goto(plantPath('no-such-plant'));
        await expect(page.getByRole('banner')).toContainText('Car plant');
        await expect(page.getByRole('group', { name: 'Car plant floor map' })).toBeVisible();
        expect(errors.get(page)).toEqual([]);
      },
    },
  ],
};
