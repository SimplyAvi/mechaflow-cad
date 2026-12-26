import type { Locator, Page } from '@playwright/test';
import { workspacePath } from '../gate/environment';
import type { Journey } from '../gate/types';
import { actAs, guidance, nextStep, panel, runUntilNeeded } from './plant';

/*
 * A shift in the dish soap plant, as its quality inspector runs it: open the plant by its address on its process flow
 * drawing, play the shift and watch the mixer and the reactor work, run until the first batch is held for the
 * inspector's test, release it into the holding tanks, and run on to the next batch while the screen counts the
 * bottles filled, the cases packed and the pallets made. Then read a machine's data sheet, start the shift again
 * from another seed, and reach the plant from the app's start screen. An address that names no plant opens the first
 * plant. The simulation is seeded, so every run of a seed is the same shift.
 *
 * The need it stands for: the dish soap plant works on screen for a person who opens it and plays a shift, from a batch
 * made and released to the pallets counted, and not only in the plant's own tests.
 */

const plantPath = (plant: string): string => `/?workspace=plant&plant=${plant}`;
const flow = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant process flow drawing' });
/** A machine on the drawing, by the name it carries there: its accessible name is that name, a colon and its state. */
const machine = (page: Page, name: string): Locator => flow(page).getByRole('button', { name: new RegExp(`^${name.replace(/[()/]/g, '\\$&')}:`) });
const line = (page: Page, id: string): Locator => flow(page).locator(`[data-pipe="${id}"]`);
const floor = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant floor map' });
const shift = (page: Page): Locator => page.getByRole('toolbar', { name: 'Shift' });
const clock = (page: Page): Locator => shift(page).locator('.plant-clock strong');
const batches = (page: Page): Locator => page.getByRole('list', { name: 'Batches' }).getByRole('listitem');
const release = (page: Page): Locator => nextStep(page).getByRole('button', { name: 'Test and release the held work at P-322 transfer to holding' });

const MIXER = 'M-321 Main mixer';
const REACTOR = 'R-311 Neutralisation reactor';
const TRANSFER = 'P-322 (Transfer pumps)';
const HOLDING = 'TK-361/362 holding (Holding tanks)';
const FEED = 'P-361 (Transfer pumps)';
const FILLER = 'FL-403 Filler';
const CONTROL = 'PLC-801 to CMMS-806 Control system';

/** What the open panel says beside one of its facts. */
const fact = (page: Page, name: string): Locator =>
  panel(page).getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');

/** What a machine's data sheet, opened from the drawing, says beside one of its facts. */
async function sheetFact(page: Page, name: string, term: string): Promise<Locator> {
  await machine(page, name).click();
  return fact(page, term);
}

/** What a station's panel says beside one of its facts, reached as a person does: the machine, then its station. */
async function stationFact(page: Page, name: string, station: string, term: string): Promise<Locator> {
  await machine(page, name).click();
  await panel(page).getByRole('button', { name: `Open ${station}`, exact: true }).click();
  return fact(page, term);
}

async function restartFrom(page: Page, seed: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Seed' }).fill(seed);
  await page.getByRole('button', { name: 'Restart from this seed' }).click();
}

/** What each page reported as an error since its journey opened it. */
const errors = new WeakMap<Page, string[]>();

export const soapPlant: Journey = {
  id: 'soap-plant',
  title: 'A shift in the dish soap plant on its process flow: machines at work, a batch held and released, counts, a data sheet, a seed and the way in',
  steps: [
    {
      id: 'soap-plant.open',
      title: 'The dish soap plant opens at its own address on its process flow, every machine with a stack light, says what the screen is for, and keeps its 34 stations one click away',
      run: async ({ page, expect }) => {
        const reported: string[] = [];
        errors.set(page, reported);
        page.on('pageerror', error => reported.push(error.message));
        page.on('console', message => { if (message.type() === 'error') reported.push(message.text()); });

        await page.goto(plantPath('dish-soap'));
        await expect(page.getByRole('heading', { name: 'MechaFlow Plant simulation' })).toBeVisible();
        await expect(page.getByRole('banner')).toContainText('Dish soap plant');
        await expect(page.getByRole('banner')).toContainText('Makes dish soap in 10,000 kg batches and fills 500 mL bottles, 12 to a case, 108 cases to a pallet.');
        // The drawing has a symbol for each machine and stretch of conveyor: 11 in receiving, 6 in purified water, 12 in
        // processing, 27 on the packaging line and 7 for cleaning, wastewater, utilities and control.
        await expect(flow(page).getByRole('button')).toHaveCount(63);
        await expect(flow(page).locator('.plant-flowsymbol > .plant-lamp')).toHaveCount(63);
        // The SLES tank opens with 32,000 kg of 55,000 kg, which leaves no room for a 24,000 kg tanker.
        await expect(machine(page, 'U-101 Tanker unloading station')).toHaveAccessibleName('U-101 Tanker unloading station: U-101 unloading SLES is blocked');
        await expect(machine(page, 'TK-111 SLES bulk tank')).toHaveAccessibleName('TK-111 SLES bulk tank: in service, 58% full');
        await expect(machine(page, MIXER)).toHaveAccessibleName(`${MIXER}: working, 0% full`);
        await expect(machine(page, FILLER)).toHaveAccessibleName(`${FILLER}: starved`);
        await expect(machine(page, 'PL-415 pallet labels (Stretch wrapper and pallet labeller)')).toBeVisible();
        await expect(machine(page, CONTROL)).toHaveAccessibleName(`${CONTROL}: not simulated`);
        await expect(page.getByRole('list', { name: 'How to read the drawing' }).getByRole('listitem').first())
          .toHaveText('Stack light, top to bottom: red stopped or faulted, blue needs a person, amber needs attention, green running.');

        const how = page.getByRole('complementary', { name: 'How this works' });
        await expect(how).toContainText('This screen runs one simulated shift in the plant, so you can watch it work, fail and be put right. Nothing here moves a real machine.');
        await expect(how.getByRole('listitem')).toHaveText([/^Run the shift\./, /^Take your step\./, /^Look closer\. Click a machine on the drawing for its data sheet and its station\./]);
        await expect(nextStep(page).getByRole('button', { name: /^Run until something needs/ })).toBeVisible();
        await expect(clock(page)).toHaveText('06:00');
        await expect(guidance(page).getByRole('heading', { level: 2 })).toHaveText(/^The plant is running/);

        await page.getByRole('radio', { name: 'Station map' }).click();
        await expect(floor(page).getByRole('button')).toHaveCount(34);
        await page.getByRole('radio', { name: 'Process flow' }).click();
        await expect(flow(page)).toBeVisible();
      },
    },
    {
      id: 'soap-plant.flow-runs',
      title: 'Playing the shift moves the clock, the levels and the lines of the stations at work, the mixer and the reactor name their batch and phase, and pausing stops it all',
      run: async ({ page, expect }) => {
        await expect(line(page, 'feed-fl-403')).toHaveClass(/is-moving/);
        await expect(line(page, 'batch-p-322')).not.toHaveClass(/is-moving/);
        await page.getByRole('radio', { name: '5 min a second' }).click();
        await shift(page).getByRole('button', { name: 'Play' }).click();
        await expect(flow(page)).toHaveClass(/is-playing/);
        // The reactor doses its acid from 06:59 to 07:37. Reaching 06:59 takes twelve seconds at five minutes a second.
        await expect(clock(page)).toHaveText(/^(06:59|07:([0-2]\d|3[0-5]))$/, { timeout: 30_000 });
        await shift(page).getByRole('button', { name: 'Pause' }).click();
        await expect(flow(page)).not.toHaveClass(/is-playing/);
        const stopped = await clock(page).innerText();

        // The mixer adds its SLES paste from 06:46, its betaine from 07:16, and cools from 07:21 to 07:39.
        const [place, phase] = stopped < '07:16' ? [4, 'Add SLES paste'] : stopped < '07:21' ? [5, 'Add betaine'] : [6, 'Cool'];
        await expect(machine(page, MIXER).locator('.plant-flowsymbol-note')).toHaveText([`Batch 1, phase ${place} of 10`, phase]);
        await expect(machine(page, REACTOR).locator('.plant-flowsymbol-note')).toHaveText(['Batch 1, phase 3 of 4', 'Dose acid under cooling']);
        await expect(batches(page).filter({ hasText: 'R-311 premix reactor' })).toContainText('Batch 1, phase 3 of 4');
        // By 06:59 the mixer holds its water, the premix and some paste, and an hour of filling has taken the holding
        // tanks from 25% to under 20%.
        await expect(machine(page, MIXER)).toHaveAccessibleName(/: working, [1-9]\d% full$/);
        await expect(machine(page, HOLDING)).toHaveAccessibleName(/: in service, 1?\d% full$/);
        // The filler is at work, so its feed line moves; the transfer has no batch yet, so its line stands.
        await expect(line(page, 'feed-fl-403')).toHaveClass(/is-moving/);
        await expect(line(page, 'batch-p-322')).not.toHaveClass(/is-moving/);

        // Paused, nothing moves on: three ticks of the clock later it reads the same.
        const mixer = await machine(page, MIXER).getAttribute('aria-label');
        await page.waitForTimeout(600);
        await expect(clock(page)).toHaveText(stopped);
        await expect(machine(page, MIXER)).toHaveAccessibleName(mixer!);
      },
    },
    {
      id: 'soap-plant.held-batch',
      title: 'Running as the quality inspector stops when the first batch is filtered and held for the inspector\'s test: the transfer\'s light asks for a person, no line moves, the holding tanks are down to 32 kg and the filler is out of soap',
      run: async ({ page, expect }) => {
        await actAs(page, 'Hana Sato, quality inspector');
        await runUntilNeeded(page);
        // The mixer's ten phases take 9,300 s and the transfer through the filter 1,800 s: 11,100 s from 06:00.
        await expect(clock(page)).toHaveText('09:05');
        await expect(guidance(page).getByRole('heading', { level: 2 })).toHaveText('P-322 transfer to holding is held for quality.');
        await expect(machine(page, TRANSFER)).toHaveAccessibleName(`${TRANSFER}: held for quality`);
        await expect(machine(page, TRANSFER)).toHaveAttribute('data-lamp', 'blue');
        await expect(flow(page).locator('.plant-pipe.is-moving')).toHaveCount(0);
        await expect(machine(page, FILLER)).toHaveAccessibleName(`${FILLER}: starved`);
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'amber');
        await expect(batches(page).filter({ hasText: 'P-322 transfer to holding' })).toContainText('Held for quality');
        // The shift starts with 8,000 kg in the holding tanks, two of 15 m³ at 1.035 kg a litre. The feed has sent on
        // 80 parts of 99.6 kg, and the 32 kg left are less than a part. The batch's 9,960 kg wait for the release.
        await expect(machine(page, HOLDING)).toHaveAccessibleName(`${HOLDING}: low: P-361 feed to the filler waits for it, 0% full`);
        await expect(await sheetFact(page, HOLDING, 'Holds')).toHaveText('32 of 31,050 kg (0%)');
        await expect(fact(page, 'On its way in')).toHaveText('9,960 kg');
        // What chance decides by this hold is how many bottles the checks reject: four at the vision inspection for seed 7.
        await expect(await stationFact(page, 'VI-408 Vision inspection', 'VI-408 vision inspection', 'Rejected')).toHaveText('4');
        await expect(release(page)).toBeVisible();
      },
    },
    {
      id: 'soap-plant.release',
      title: 'The quality inspector tests and releases the held batch, and its soap is in the holding tanks for the filler',
      run: async ({ page, expect }) => {
        await release(page).click();
        await expect(page.getByRole('status').filter({ hasText: 'Hana Sato tested and released the held work at P-322 transfer to holding.' })).toBeVisible();
        // The transfer has no second batch to move yet, so it waits, and says so at once.
        await expect(machine(page, TRANSFER)).toHaveAccessibleName(`${TRANSFER}: starved`);
        await expect(release(page)).toHaveCount(0);
        // The batch's 9,960 kg join the 32 kg in the holding tanks, and the feed takes its next 99.6 kg at once.
        await expect(machine(page, HOLDING)).toHaveAccessibleName(`${HOLDING}: in service, 32% full`);
        await expect(await sheetFact(page, HOLDING, 'Holds')).toHaveText('9,892 of 31,050 kg (32%)');
        await expect(fact(page, 'On its way in')).toHaveCount(0);
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working`);
        await expect(line(page, 'feed-p-361')).toHaveClass(/is-moving/);
      },
    },
    {
      id: 'soap-plant.counts',
      title: 'Running on to the next batch\'s hold, the screen counts the bottles filled, the cases packed and the pallets made',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        // The mixer makes a batch every 221 minutes, so the second is held 13,260 s after the first.
        await expect(clock(page)).toHaveText('12:46');
        await expect(guidance(page).getByRole('heading', { level: 2 })).toHaveText('P-322 transfer to holding is held for quality.');
        // The starting stock and the first batch reached the filler as 180 parts of 99.5 kg: 17,910 kg, which fill
        // 34,442 bottles of 0.52 kg. This seed's checks rejected 19 of them and 7 are on the line: 34,416 in 2,868
        // cases of 12. Of those, 2,808 are on 26 pallets of 108 and 60 wait for the next.
        await expect(await stationFact(page, FILLER, 'FL-403 filler and CP-404 capper', 'Made')).toHaveText('34442');
        await expect(await stationFact(page, 'PK-411 case packer (Case erector, case packer and case sealer)', 'PK-411 case packer', 'Made')).toHaveText('2868');
        await expect(await stationFact(page, 'PZ-413 Palletiser', 'PZ-413 palletiser', 'Made')).toHaveText('26');
        await expect(flow(page).getByRole('img', { name: '26 pallets finished' })).toBeVisible();
        const figures = page.getByRole('region', { name: 'Shift figures' });
        await expect(figures).toContainText(/Pallets made\s*26/);
        await expect(figures).toContainText('24 planned by now');
      },
    },
    {
      id: 'soap-plant.data-sheet',
      title: 'A machine on the drawing opens its data sheet with a drawing of it, its nine parts and what each figure rests on; a machine the simulation does not run says why it has no state',
      run: async ({ page, expect }) => {
        await machine(page, MIXER).click();
        await expect(page.getByRole('tab', { name: 'Machine' })).toHaveAttribute('aria-selected', 'true');
        const sheet = panel(page);
        await expect(sheet.getByRole('heading', { level: 2 })).toHaveText(MIXER);
        await expect(sheet.getByRole('img', { name: `Drawing of ${MIXER}` })).toBeVisible();
        await expect(sheet).toContainText('Blends the premix with water, SLES, betaine, minors and brine into finished soap.');
        await expect(sheet.getByRole('heading', { level: 3 })).toHaveText([
          'In the simulation', 'Capacity and rate', 'Materials of construction', 'Drive and power', 'Instruments and signals', 'Interlocks', 'Failure modes',
          'Maintenance plan', 'Hazards',
        ]);
        await expect(sheet.getByRole('region', { name: 'Capacity and rate' }).getByRole('listitem').first())
          .toContainText('12 m³; a 10 t batch at 1.035 kg/L is 9.7 m³, 80% full. Estimate, fitted to the batch and the line.');
        const wear = sheet.getByRole('region', { name: 'Failure modes' }).getByRole('listitem').first();
        await expect(wear).toContainText('Agitator gearbox bearing and gear wear (VIB, degraded)');
        await expect(wear.getByRole('link', { name: 'ISO 20816-3 group 2 on a rigid mounting.' })).toHaveAttribute('href', 'https://vibromera.eu/glossary/iso-20816-3');
        await sheet.getByRole('button', { name: 'Open M-321 main mixer', exact: true }).click();
        await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('M-321 main mixer');

        await machine(page, CONTROL).click();
        await expect(sheet.getByRole('heading', { level: 2 })).toHaveText(CONTROL);
        await expect(sheet.getByRole('img', { name: `Drawing of ${CONTROL}` })).toBeVisible();
        await expect(fact(page, 'Stack light')).toHaveText('Dark');
        await expect(fact(page, 'State')).toHaveText('Not simulated');
        await expect(sheet.getByRole('region', { name: 'In the simulation' })).toContainText('It has no failure of its own in the simulation.');
        await sheet.getByRole('button', { name: 'Close the data sheet of PLC-801 to CMMS-806' }).click();
        await expect(page.getByRole('tab', { name: 'Machine' })).toHaveCount(0);
      },
    },
    {
      id: 'soap-plant.seed',
      title: 'A seed that is no whole number is refused in words, and the toolbar keeps its one row; another seed starts the shift again and runs differently; the first seed runs as it did before',
      run: async ({ page, expect }) => {
        const seed = page.getByRole('textbox', { name: 'Seed' });
        await expect(seed).toHaveValue('7');
        const rested = { seed: await seed.boundingBox(), clock: await clock(page).boundingBox(), play: await shift(page).getByRole('button', { name: /^(Play|Pause)$/ }).boundingBox() };
        // One row: the clock, last on the toolbar, stands level with Play, first on it.
        expect(Math.abs(rested.clock!.y + rested.clock!.height / 2 - rested.play!.y - rested.play!.height / 2)).toBeLessThan(rested.play!.height / 2);
        await restartFrom(page, '7.5');
        await expect(page.getByRole('alert').filter({ hasText: 'A seed' })).toHaveText('A seed is a whole number from 1 to 999,999. The shift keeps seed 7.');
        await expect(clock(page)).toHaveText('12:46');
        // The refusal hangs under the field, so neither the field under the person's hands nor the clock has moved.
        expect({ seed: await seed.boundingBox(), clock: await clock(page).boundingBox() }).toEqual({ seed: rested.seed, clock: rested.clock });
        await seed.fill('12');
        await expect(page.getByRole('button', { name: 'Restart from this seed' })).toBeVisible();
        expect({ seed: await seed.boundingBox(), clock: await clock(page).boundingBox() }).toEqual({ seed: rested.seed, clock: rested.clock });

        await restartFrom(page, '12');
        await expect(clock(page)).toHaveText('06:00');
        await expect(page.getByRole('textbox', { name: 'Seed' })).toHaveValue('12');
        await expect(machine(page, MIXER)).toHaveAccessibleName(`${MIXER}: working, 0% full`);
        await runUntilNeeded(page);
        // The first batch is held at 09:05 whatever the seed; seed 12's vision inspection has rejected three bottles
        // by then, where seed 7's rejected four.
        await expect(clock(page)).toHaveText('09:05');
        await expect(await stationFact(page, 'VI-408 Vision inspection', 'VI-408 vision inspection', 'Rejected')).toHaveText('3');

        await restartFrom(page, '7');
        await expect(clock(page)).toHaveText('06:00');
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('09:05');
        await expect(await stationFact(page, 'VI-408 Vision inspection', 'VI-408 vision inspection', 'Rejected')).toHaveText('4');
      },
    },
    {
      id: 'soap-plant.from-start',
      title: 'From the app\'s start screen, Plant simulation and then Dish soap plant open the plant at its own address; Car plant and 3D workspace lead back',
      run: async ({ page, expect }) => {
        await page.goto(workspacePath);
        await page.getByRole('link', { name: 'Plant simulation' }).click();
        const plants = page.getByRole('navigation', { name: 'Plants' });
        await expect(plants.getByRole('link')).toHaveText(['Car plant', 'Dish soap plant']);
        await expect(plants.getByRole('link', { name: 'Car plant' })).toHaveAttribute('aria-current', 'page');
        await plants.getByRole('link', { name: 'Dish soap plant' }).click();
        await expect(page).toHaveURL(/[?&]workspace=plant&plant=dish-soap$/);
        await expect(plants.getByRole('link', { name: 'Dish soap plant' })).toHaveAttribute('aria-current', 'page');
        await expect(flow(page).getByRole('button')).toHaveCount(63);

        await plants.getByRole('link', { name: 'Car plant' }).click();
        await expect(page).toHaveURL(/[?&]workspace=plant&plant=car$/);
        await expect(page.getByRole('group', { name: 'Car plant floor map' })).toBeVisible();
        await page.getByRole('link', { name: '3D workspace' }).click();
        await expect(page).not.toHaveURL(/workspace=plant/);
        await expect(page.getByRole('link', { name: 'Plant simulation' })).toBeVisible();
      },
    },
    {
      id: 'soap-plant.unknown-plant',
      title: 'An address that names no plant opens the first plant, and nothing on the way reported an error',
      run: async ({ page, expect }) => {
        await page.goto(plantPath('no-such-plant'));
        await expect(page.getByRole('banner')).toContainText('Car plant');
        await expect(page.getByRole('group', { name: 'Car plant floor map' })).toBeVisible();
        await expect(page.getByRole('group', { name: /process flow drawing$/ })).toHaveCount(0);
        expect(errors.get(page)).toEqual([]);
      },
    },
  ],
};
