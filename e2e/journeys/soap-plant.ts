import type { Locator, Page } from '@playwright/test';
import { workspacePath } from '../gate/environment';
import type { Journey } from '../gate/types';
import { actAs, alarms, headline, nextStep, panel, pickFace, runUntilNeeded } from './plant';

/*
 * Two journeys through the dish soap plant. `soap-plant`, at the end of this file, is the whole workflow walked once
 * from the app's start screen, one step for each thing a person does there. `soap-plant-shift`, first, looks closer at
 * each part with a shift restarted between them. They are two journeys because a CI job's clock has no room for both
 * (`e2e/gate/budget.ts`).
 *
 * `soap-plant-shift` is a shift in the dish soap plant, as its quality inspector runs it: open the plant by its address on its process flow
 * drawing, play the shift and watch the mixer and the reactor work, run until the first batch is held for the
 * inspector's test, release it into the holding tanks, and run on to the next batch while the screen counts the
 * bottles filled, the cases packed and the pallets made. Then read a machine's data sheet and start the shift again
 * from another seed.
 *
 * Then the shift again as the people who keep it running: the operator reads a pump's bearing warning and shelves
 * its alarm with a reason and a time, then acknowledges and clears a jam at the labeller; the technician takes the
 * pump's work order, locks out, proves zero energy, finds the cause, repairs with a part from the store and hands the
 * pump back through its checks; the operator calls maintenance to the mixer and holds its batch, the inspector
 * releases it and the supervisor reads who did what; the engineer drills a voltage dip, which floods the alarm list,
 * and the shift ends with its downtime counted by cause. Last, the plant is reached from the app's start screen, and
 * an address that names no plant opens the first plant. The simulation is seeded, so every run of a seed with the
 * same steps taken is the same shift.
 *
 * The need it stands for: the dish soap plant works on screen for a person who opens it and plays a shift, from a batch
 * made and released to the pallets counted, and fails, signals and is repaired with its people in the loop, and not
 * only in the plant's own tests.
 */

const plantPath = (plant: string): string => `/?workspace=plant&plant=${plant}`;
export const flow = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant process flow drawing' });
/** A machine on the drawing, by the name it carries there: its accessible name is that name, a colon and its state. */
export const machine = (page: Page, name: string): Locator => flow(page).getByRole('button', { name: new RegExp(`^${name.replace(/[()/]/g, '\\$&')}:`) });
const line = (page: Page, id: string): Locator => flow(page).locator(`[data-pipe="${id}"]`);
export const floor = (page: Page): Locator => page.getByRole('group', { name: 'Dish soap plant floor map' });
export const shift = (page: Page): Locator => page.getByRole('toolbar', { name: 'Shift' });
export const clock = (page: Page): Locator => shift(page).locator('.plant-clock strong');
const batches = (page: Page): Locator => page.getByRole('list', { name: 'Batches' }).getByRole('listitem');
export const tab = (page: Page, name: string): Locator => page.getByRole('tab', { name: new RegExp(`^${name}`) });
export const said = (page: Page, text: string | RegExp): Locator => page.getByRole('status').filter({ hasText: text });
const heading = headline;
export const purpose = (page: Page): Locator => page.getByRole('region', { name: 'What this view is for' });
/** The open alarms at one priority, as the count beside the alarm list names it. */
const open = (page: Page, priority: string, count: number): Locator => alarms(page).getByRole('listitem', { name: `${priority}: ${count} open`, exact: true });
export const take = (page: Page, name: string | RegExp): Promise<void> => nextStep(page).getByRole('button', { name, exact: true }).click();
/** A table's rows on the open panel, each as its cells joined by a bar. */
const rows = (page: Page, region: string): Promise<string[]> => panel(page).getByRole('region', { name: region }).getByRole('row')
  .evaluateAll(list => list.map(row => [...row.querySelectorAll('th,td')].map(cell => cell.textContent).join(' | ')));
export const sample = (page: Page): Locator => nextStep(page).getByRole('button', { name: 'Draw a sample of Batch 0001 at P-322 transfer to holding' });
export const results = (page: Page): Locator => nextStep(page).getByRole('button', { name: "Enter the laboratory's results for Batch 0001" });
export const release = (page: Page): Locator => nextStep(page).getByRole('button', { name: 'Release Batch 0001 to the holding tanks' });

export const MIXER = 'M-321 Main mixer';
export const REACTOR = 'R-311 Neutralisation reactor';
export const TRANSFER = 'P-322 (Transfer pumps)';
export const HOLDING = 'TK-361/362 holding (Holding tanks)';
export const FEED = 'P-361 (Transfer pumps)';
export const FILLER = 'FL-403 Filler';
export const LABELLER = 'LB-405 Labeller';
const VISION = ['VI-408 Vision inspection', 'VI-408 vision inspection', 'Rejected'] as const;
export const CONTROL = 'PLC-801 to CMMS-806 Control system';

/** What the open panel says beside one of its facts. */
export const fact = (page: Page, name: string): Locator =>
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

/** The same seed's shift from 06:00 again, with the person now acting. */
async function restartShift(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Restart the shift' }).click();
}

/** What each page reported as an error since its journey opened it. */
const errors = new WeakMap<Page, string[]>();

export const soapPlantShift: Journey = {
  id: 'soap-plant-shift',
  title: 'A shift in the dish soap plant on its process flow: machines at work, a batch held, tested, reworked and released, counts, a data sheet, a seed, a warning shelved, a jam cleared, a repair in every step, a call and a hold, an alarm flood, downtime by cause and the way in',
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

        await expect(page.getByRole('banner')).toContainText('Simulation only');
        await expect(purpose(page)).toContainText('Run one simulated shift and watch the plant work, fail and be put right; nothing here moves a real machine.');
        await expect(purpose(page)).toContainText('Press Play, or Run until something needs you, and click a machine for its data sheet and its station.');
        await expect(nextStep(page).getByRole('button', { name: /^Run until something (new )?needs/ })).toBeVisible();
        await expect(clock(page)).toHaveText('06:00');
        await expect(heading(page)).toHaveText(/^The plant is running/);

        await page.getByRole('radio', { name: 'Station map' }).click();
        await expect(floor(page).getByRole('button')).toHaveCount(34);
        await page.getByRole('radio', { name: 'Process flow' }).click();
        await expect(flow(page)).toBeVisible();
      },
    },
    {
      id: 'soap-plant.flow-runs',
      title: 'Played as the quality inspector, with the crew simulated, the shift moves the clock, the levels and the lines of the stations at work, the mixer and the reactor name their batch and phase, and pausing stops it all',
      run: async ({ page, expect }) => {
        // The plant opens with its first operator acting, and a stop that waits for that operator would stand through
        // the play. The inspector's first step is the batch test at 09:05, so the crew keeps the line running till then.
        await actAs(page, 'Hana Sato, quality inspector');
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
      title: 'Running as the quality inspector stops when the first batch is filtered and held for the inspector\'s test: the transfer\'s light asks for a person, the feed pump is in its planned repair, no line moves and the filler is out of soap',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        // The mixer's ten phases take 9,300 s and the transfer through the filter 1,800 s: 11,100 s from 06:00.
        await expect(clock(page)).toHaveText('09:05');
        // The heading names the stop that costs most. The feed pump's bearing passed its warning at 06:19, the crew
        // sent a technician once the 90 min for work that can wait were up, and the two-hour repair is still on.
        await expect(heading(page)).toHaveText('P-361 feed to the filler is in repair.');
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'red');
        await expect(machine(page, TRANSFER)).toHaveAccessibleName(`${TRANSFER}: held for quality`);
        await expect(machine(page, TRANSFER)).toHaveAttribute('data-lamp', 'blue');
        await expect(flow(page).locator('.plant-pipe.is-moving')).toHaveCount(0);
        await expect(machine(page, FILLER)).toHaveAccessibleName(`${FILLER}: starved`);
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'amber');
        await expect(batches(page).filter({ hasText: 'P-322 transfer to holding' })).toContainText('Held for quality');
        // The shift starts with 8,000 kg in the holding tanks, two of 15 m³ at 1.035 kg a litre. The feed sent on
        // 60 parts of 99.6 kg before it was locked out, which leaves 2,024 kg. The batch's 9,960 kg wait for the release.
        await expect(machine(page, HOLDING)).toHaveAccessibleName(`${HOLDING}: in service, 7% full`);
        await expect(await sheetFact(page, HOLDING, 'Holds')).toHaveText('2,024 of 31,050 kg (7%)');
        await expect(fact(page, 'On its way in')).toHaveText('9,960 kg');
        // What chance decides by this hold is how many bottles the checks reject: six at the vision inspection for seed 7.
        await expect(await stationFact(page, ...VISION)).toHaveText('6');
        await expect(sample(page)).toBeVisible();
        await expect(release(page)).toHaveCount(0);
      },
    },
    {
      id: 'soap-plant.release',
      title: 'An operator sees the held batch and is told to ask quality; the quality inspector samples it, finds its colour off at the laboratory\'s results 45 minutes later, sends it for rework, samples it again, and releases it into the holding tanks, where it waits for the feed pump\'s repair',
      run: async ({ page, expect }) => {
        // An operator sees the held batch and is told whom to ask, with no button to test or decide it.
        await actAs(page, 'Inés Duarte, operator');
        await tab(page, 'Quality').click();
        const held = panel(page).getByRole('listitem', { name: 'Batch 0001' });
        await expect(held).toContainText('Only quality tests and decides a batch. Ask a quality inspector.');
        await expect(held.getByRole('button')).toHaveCount(0);
        await actAs(page, 'Hana Sato, quality inspector');
        await sample(page).click();
        await expect(said(page, 'Hana Sato drew sample S-001 of Batch 0001 and sent it to the laboratory (results in 45 min).')).toBeVisible();
        // The batch stays held while the laboratory works: nothing offers a release before the results are in.
        await expect(release(page)).toHaveCount(0);
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('09:50');
        await results(page).click();
        // Seed 7's first batch has a colour of 6.8 against the 8 or more the standard asks for.
        await expect(said(page, 'Hana Sato entered the results for Batch 0001: colour and fragrance against the standard outside the limits.')).toBeVisible();
        await expect(release(page)).toHaveCount(0);
        await nextStep(page).getByRole('button', { name: 'Send Batch 0001 for rework', exact: true }).click();
        await expect(said(page, 'Hana Sato sent Batch 0001 for rework: 5 kg of 1% dye solution stirred in')).toBeVisible();
        await expect(machine(page, TRANSFER)).toHaveAccessibleName(`${TRANSFER}: held for quality`);
        await sample(page).click();
        await expect(said(page, 'Hana Sato drew sample S-002 of Batch 0001')).toBeVisible();
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('10:35');
        await results(page).click();
        await expect(said(page, 'Hana Sato entered the results for Batch 0001: every test is inside its limits.')).toBeVisible();
        await release(page).click();
        await expect(said(page, 'Hana Sato released Batch 0001 to the holding tanks:')).toBeVisible();
        // The transfer has no second batch to move yet, so it waits, and says so at once.
        await expect(machine(page, TRANSFER)).toHaveAccessibleName(`${TRANSFER}: starved`);
        await expect(release(page)).toHaveCount(0);
        // The batch's 9,960 kg and the 5 kg of dye solution stirred in join the 1,924 kg in the holding tanks, and the feed pump, repaired
        // by now, has drawn 1,992 kg of it for the filler since the first sample.
        await expect(machine(page, HOLDING)).toHaveAccessibleName(`${HOLDING}: in service, 32% full`);
        await expect(await sheetFact(page, HOLDING, 'Holds')).toHaveText('9,897 of 31,050 kg (32%)');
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
        await expect(batches(page).filter({ hasText: 'P-322 transfer to holding' })).toContainText('Held for quality');
        // What this seed's shift lost to the feed pump's repair, the filler's and its jams decides the counts: 28,821
        // bottles filled. 2,399 cases of 12 hold 28,788 of them; the rest were rejected or are on the line. Of the
        // cases, 2,376 are on 22 pallets of 108 and 23 wait for the next. The plan by 12:46 is 24 pallets.
        await expect(await stationFact(page, FILLER, 'FL-403 filler and CP-404 capper', 'Made')).toHaveText('28821');
        await expect(await stationFact(page, 'PK-411 case packer (Case erector, case packer and case sealer)', 'PK-411 case packer', 'Made')).toHaveText('2399');
        await expect(await stationFact(page, 'PZ-413 Palletiser', 'PZ-413 palletiser', 'Made')).toHaveText('22');
        await expect(flow(page).getByRole('img', { name: '22 pallets finished' })).toBeVisible();
        const figures = page.getByRole('region', { name: 'Shift so far' });
        await expect(figures).toContainText(/Pallets made\s*22/);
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
        await expect(sheet.getByRole('region', { name: 'In the simulation' })).toContainText('its failures reach the plant as a network loss to the packaging rack');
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
        // The first batch is held at 09:05 whatever the seed; seed 12's vision inspection has rejected one bottle
        // by then, where seed 7's rejected six.
        await expect(clock(page)).toHaveText('09:05');
        await expect(await stationFact(page, ...VISION)).toHaveText('1');

        await restartFrom(page, '7');
        await expect(clock(page)).toHaveText('06:00');
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('09:05');
        await expect(await stationFact(page, ...VISION)).toHaveText('6');
      },
    },
    {
      id: 'soap-plant.warning',
      title: 'As the operator, the feed pump\'s bearing vibration passes its warning level: a low alarm that names the reading and its levels and an amber light on a pump that still runs; the operator shelves the alarm with a reason for 60 minutes, its tag and message in view throughout, and sees no maintenance, people or log tab',
      run: async ({ page, expect }) => {
        await actAs(page, 'Inés Duarte, operator');
        await restartShift(page);
        await expect(clock(page)).toHaveText('06:00');
        await runUntilNeeded(page);
        // The pump's bearing housing starts this shift at 4.2 mm/s and gains 1.5 mm/s in an hour of running: it
        // passes the sheet's 4.5 mm/s warning level in its twentieth minute.
        await expect(clock(page)).toHaveText('06:19');
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working, with a maintenance warning`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'amber');
        await expect(alarms(page)).toContainText('1 not acknowledged.');
        for (const name of ['Work orders', 'Maintenance', 'People', 'Drills', 'Shift log']) await expect(tab(page, name)).toHaveCount(0);

        const alarm = alarms(page).getByRole('list', { name: 'Alarm list' }).getByRole('listitem').filter({ hasText: 'A-0001' });
        await expect(alarm).toContainText('Low');
        await expect(alarm).toContainText('Maintenance due soon: P-361 filler feed pump, bearing housing vibration 4.54 mm/s RMS (warning at 4.5, limit 8.9).');
        await expect(alarm).toContainText('Unacknowledged. Response: Send a technician while it still runs: it stops at 8.9 mm/s RMS.');
        await alarm.getByRole('button', { name: 'Shelve' }).click();
        const form = alarms(page).getByRole('form', { name: 'Shelve A-0001' });
        await form.getByLabel('Reason').fill('The bearing set is planned for the next gap');
        await form.getByLabel('Minutes, 120 at most').fill('60');
        // The open form makes the alarm taller than the list, so moving to its button scrolls the list; the alarm's tag
        // and message stay wholly in view, so the operator still sees which alarm they are shelving.
        await form.getByRole('button', { name: 'Shelve A-0001' }).hover();
        await expect(alarm.getByText('A-0001 · 06:19 · P-361 feed to the filler')).toBeInViewport({ ratio: 1 });
        await expect(alarm.getByText(/^Maintenance due soon: P-361 filler feed pump/)).toBeInViewport({ ratio: 1 });
        await form.getByRole('button', { name: 'Shelve A-0001' }).click();
        await expect(said(page, 'Inés Duarte shelved A-0001 for 60 min: The bearing set is planned for the next gap')).toBeVisible();
        await expect(open(page, 'Low', 0)).toBeVisible();
        // 60 minutes from 06:19.
        await expect(alarms(page).getByRole('list', { name: 'Shelved alarms' }).getByRole('listitem'))
          .toContainText(['Shelved by Inés Duarte until 07:19: The bearing set is planned for the next gap']);
        // A shelved alarm no longer calls for the operator, and the pump's light still asks for attention.
        await expect(alarms(page)).not.toContainText('not acknowledged.');
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'amber');
      },
    },
    {
      id: 'soap-plant.jam',
      title: 'A jam stops the labeller with a red light and an unacknowledged alarm; the operator acknowledges it, opens the guard, clears the jam, closes the guard, resets and restarts, and the light is green and the list empty',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        // What chance decides for seed 7: the labeller's first jam, three minutes after the pump's warning.
        await expect(clock(page)).toHaveText('06:22');
        await expect(heading(page)).toHaveText('LB-405 labeller is stopped by a fault: placement drift, misfeeds and skewed labels.');
        await expect(machine(page, LABELLER)).toHaveAccessibleName(`${LABELLER}: stopped by a fault`);
        await expect(machine(page, LABELLER)).toHaveAttribute('data-lamp', 'red');
        const alarm = alarms(page).getByRole('list', { name: 'Alarm list' }).getByRole('listitem').filter({ hasText: 'A-0002' });
        await expect(alarm).toContainText('LB-405 labeller stopped: Front and back label heads, placement drift, misfeeds and skewed labels.');
        await expect(alarm).toContainText('Unacknowledged. Response: An operator opens the guard, clears it, closes the guard, resets and restarts.');
        await alarm.getByRole('button', { name: 'Acknowledge' }).click();
        await expect(alarm).toContainText('Acknowledged by Inés Duarte at 06:22.');

        await take(page, 'Open the guard at LB-405 labeller');
        await take(page, 'Clear the jam at LB-405 labeller');
        await expect(machine(page, LABELLER)).toHaveAccessibleName(`${LABELLER}: in repair`);
        await runUntilNeeded(page);
        // The sheet's jam takes two minutes to clear.
        await expect(clock(page)).toHaveText('06:24');
        await take(page, 'Close the guard at LB-405 labeller');
        await take(page, 'Reset the safety stop at LB-405 labeller');
        await expect(said(page, 'Inés Duarte reset the safety stop at LB-405 labeller; it waits for a restart and does not start by itself.')).toBeVisible();
        await expect(machine(page, LABELLER)).toHaveAttribute('data-lamp', 'red');
        await take(page, 'Restart LB-405 labeller');
        await expect(machine(page, LABELLER)).toHaveAccessibleName(`${LABELLER}: working`);
        await expect(machine(page, LABELLER)).toHaveAttribute('data-lamp', 'green');
        await expect(alarms(page)).toContainText('No open alarms. 1 cleared this shift.');
      },
    },
    {
      id: 'soap-plant.repair',
      title: 'As a maintenance technician, the pump\'s reading shows past its warning with its levels and its work order names the spare part; the technician takes the order, locks out, proves zero energy, finds the cause, repairs with the part from the store, takes the lock off and tests, the operator signs off and the supervisor approves, and the store reorders the part',
      run: async ({ page, expect }) => {
        await actAs(page, 'Marta Lindqvist, maintenance technician');
        await expect(alarms(page)).toBeVisible();
        for (const name of ['Work orders', 'Maintenance']) await expect(tab(page, name)).toBeVisible();
        for (const name of ['Quality', 'People', 'Drills', 'Shift log']) await expect(tab(page, name)).toHaveCount(0);

        await tab(page, 'Maintenance').click();
        const readings = panel(page).getByRole('region', { name: 'Condition readings' });
        await expect(readings.getByRole('listitem')).toHaveAccessibleName('P-361 filler feed pump, Bearing housing vibration: past its warning level; warning at 4.5, alarm at 5.6, limit 8.9');
        // The labeller's sensors are calibrated every 500 running hours and start this shift 2 h short of that.
        expect(await rows(page, 'Planned maintenance')).toContainEqual(expect.stringMatching(/^Calibrate the sensors · Front and back label heads \| 498\.\d h \| 500 h \| 99%$/));
        expect(await rows(page, 'Spare parts')).toContain('Bearing and seal set | 2 | 1 | None');

        await tab(page, 'Work orders').click();
        const order = panel(page).getByRole('listitem', { name: 'WO-0001, P-361 feed to the filler' });
        await expect(order).toContainText('WO-0001 · Planned from a warning · P-361 feed to the filler');
        await expect(order).toContainText('P-361 filler feed pump: bearing and timing gear wear');
        await expect(order).toContainText('Spare part: bearing and seal set, 2 in the store.');
        await take(page, 'Take WO-0001 at P-361 feed to the filler yourself');
        await expect(said(page, 'Marta Lindqvist took WO-0001 at P-361 feed to the filler.')).toBeVisible();
        await runUntilNeeded(page);
        // Taken at 06:24, and the walk to the machine is four minutes. The pump was stopped for the work, not by a fault.
        await expect(clock(page)).toHaveText('06:28');
        await expect(heading(page)).toHaveText('P-361 feed to the filler is stopped for planned maintenance.');

        await take(page, 'Lock out P-361 feed to the filler');
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: locked out`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'red');
        await take(page, 'Verify zero energy at P-361 feed to the filler');
        await expect(said(page, 'Marta Lindqvist verified zero energy at P-361 feed to the filler: it does not start, and nothing stored is left.')).toBeVisible();
        await take(page, 'Find the cause at P-361 feed to the filler');
        await expect(said(page, 'Marta Lindqvist found the cause at P-361 feed to the filler: The bearing has play and its grease is dark.')).toBeVisible();
        await take(page, 'Repair P-361 filler feed pump');
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: in repair`);
        await expect(order).toContainText('Spare part: bearing and seal set, taken from the store.');
        // The sheet's bearing change takes 120 minutes.
        await expect(order).toContainText('Marta Lindqvist is repairing the P-361 filler feed pump, done at 08:28.');

        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('08:28');
        await take(page, 'Take the lock off P-361 feed to the filler');
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'blue');
        await take(page, 'Test P-361 feed to the filler after the repair');
        await expect(order).toContainText('Tested; waiting for the operator to sign it back into their care.');
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: waiting for restart approval`);

        await runUntilNeeded(page);
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'green');
        await expect(order).toContainText('Closed at 08:30.');
        await order.getByText('History').click();
        await expect(order.locator('details').getByRole('listitem')).toHaveText([
          '06:19 Asked for by its bearing housing vibration at 4.54 mm/s RMS: plan "Bearing and timing gear wear" before it reaches 8.9 mm/s RMS.',
          '06:24 Marta Lindqvist sent. (Marta Lindqvist)',
          '06:28 Technician arrived. (Marta Lindqvist)',
          '06:28 Locked out and tagged with their own lock. (Marta Lindqvist)',
          '06:28 Zero energy verified: tried to start it and nothing moved; pressure, heat and stored motion released. (Marta Lindqvist)',
          '06:28 Cause found: The bearing has play and its grease is dark. It needs 1 bearing and seal set; 2 in the store. (Marta Lindqvist)',
          '06:28 Took 1 bearing and seal set from the store; 1 left. (Marta Lindqvist)',
          '06:28 Repair started: Change the bearings and their seals, and align the drive (The pump trips at 8.9 mm/s; bearings and timing gears are renewed on condition). (Marta Lindqvist)',
          '08:28 Repair done. (Marta Lindqvist)',
          '08:28 Lock and tag taken off; tools out and everyone clear of the cell. (Marta Lindqvist)',
          '08:28 Return to service: locks off, guards on, test run at slow speed passed. (Marta Lindqvist)',
          '08:29 Signed off by the operator: the machine is clean, clear and ready to run. (Inés Duarte)',
          '08:30 Restart approved. (Owen Clarke)',
        ]);

        await tab(page, 'Maintenance').click();
        await expect(readings.getByRole('listitem', { name: /^P-361 filler feed pump/ })).toHaveCount(0);
        // One of two sets used leaves one, which is the reorder level: two are ordered, and come after the shift.
        expect(await rows(page, 'Spare parts')).toContain('Bearing and seal set | 1 | 1 | 2, here after this shift');
      },
    },
    {
      id: 'soap-plant.call-and-hold',
      title: 'The operator calls maintenance to the mixer\'s agitator with what they heard and holds the mixer\'s batch with a reason; the inspector, who may hold but not call, releases it; the supervisor, who may do neither, reads who called on the work order and each act in the shift log',
      run: async ({ page, expect }) => {
        await actAs(page, 'Inés Duarte, operator');
        await machine(page, MIXER).click();
        await panel(page).getByRole('button', { name: 'Open M-321 main mixer', exact: true }).click();
        const ask = panel(page).getByRole('region', { name: 'Ask for help' });
        const gearbox = 'A-321 agitator: agitator gearbox bearing and gear wear';
        const pick = ask.getByLabel('What looks wrong');
        await pick.selectOption({ label: gearbox });
        // The operator reads what they picked without opening the list: the face draws the whole failure, and a press
        // on it reaches the list.
        await pick.scrollIntoViewIfNeeded();
        expect(await pickFace(pick)).toEqual({ text: gearbox, cut: false, pressLandsOnList: true });
        await ask.getByLabel('What you saw').fill('A knocking noise from the gearbox');
        await ask.getByRole('button', { name: 'Call maintenance' }).click();
        await expect(said(page, 'Inés Duarte called maintenance to A-321 agitator at M-321 main mixer (WO-0006): A knocking noise from the gearbox')).toBeVisible();
        await ask.getByLabel('Why the work is held').fill('The batch looks cloudy');
        await ask.getByRole('button', { name: 'Hold the work for quality' }).click();
        await expect(said(page, 'Inés Duarte held the work at M-321 main mixer: The batch looks cloudy')).toBeVisible();
        await expect(heading(page)).toHaveText('M-321 main mixer is held for quality.');
        await expect(machine(page, MIXER)).toHaveAccessibleName(/: held for quality, \d+% full$/);
        await expect(machine(page, MIXER)).toHaveAttribute('data-lamp', 'blue');
        // Held work is not held twice: only the call is left to ask for.
        await expect(ask.getByRole('form')).toHaveAccessibleName('Call maintenance');

        await actAs(page, 'Hana Sato, quality inspector');
        await take(page, 'Test and release the held work at M-321 main mixer');
        await expect(said(page, 'Hana Sato tested and released the held work at M-321 main mixer.')).toBeVisible();
        // The agitator's open work order keeps the mixer's light amber while it works.
        await expect(machine(page, MIXER)).toHaveAccessibleName(/: working, with a maintenance warning, \d+% full$/);
        await expect(machine(page, MIXER)).toHaveAttribute('data-lamp', 'amber');
        await machine(page, MIXER).click();
        await panel(page).getByRole('button', { name: 'Open M-321 main mixer', exact: true }).click();
        await expect(ask.getByRole('form')).toHaveAccessibleName('Hold work');

        await actAs(page, 'Owen Clarke, shift supervisor');
        await machine(page, MIXER).click();
        await panel(page).getByRole('button', { name: 'Open M-321 main mixer', exact: true }).click();
        await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('M-321 main mixer');
        await expect(ask).toHaveCount(0);
        await tab(page, 'Work orders').click();
        const order = panel(page).getByRole('listitem', { name: 'WO-0006, M-321 main mixer' });
        await expect(order).toContainText('WO-0006 · Called by Inés Duarte · M-321 main mixer');
        await expect(order).toContainText(gearbox);
        await expect(order).toContainText('Spare part: bearing and seal set, 1 in the store.');
        await tab(page, 'Shift log').click();
        // Newest first, each with its simulated time and who did it.
        await expect(panel(page).getByRole('list', { name: 'Log entries' }).getByRole('listitem').filter({ hasText: 'M-321 main mixer' })).toHaveText([
          '11:06Hana Sato tested and released the held work at M-321 main mixer.',
          '11:06Inés Duarte held the work at M-321 main mixer: The batch looks cloudy',
          '11:06Inés Duarte called maintenance to A-321 agitator at M-321 main mixer (WO-0006): A knocking noise from the gearbox',
        ]);
      },
    },
    {
      id: 'soap-plant.flood-and-downtime',
      title: 'The engineer drills a voltage dip: 17 stations trip to red, the alarm list says it is a flood, keeps ten alarms and holds eight back; the operator tabs past a shelve form and back up it, each control coming clear of the alarm\'s pinned words; the run to the end of the shift shows how far it has come while the page answers, and stops where it reached when asked; the crew restarts the line, and the shift ends with its downtime counted by cause, the flood over and the planned work done with parts from the store',
      run: async ({ page, expect }) => {
        await actAs(page, 'Inés Duarte, operator');
        await restartShift(page);
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('06:19');
        await actAs(page, 'Lucía Ferrer, plant engineer');
        await tab(page, 'Drills').click();
        await panel(page).getByLabel('Disturbance to drill').selectOption({ label: 'Voltage dip: reaches 17 stations' });
        await panel(page).getByRole('button', { name: 'Start the disturbance' }).click();
        await expect(said(page, 'Lucía Ferrer started a drill: voltage dip, which stopped 17 stations.')).toBeVisible();
        await expect(machine(page, FILLER)).toHaveAccessibleName(`${FILLER}: tripped, waiting for a restart`);
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: tripped, waiting for a restart`);

        await expect(alarms(page).getByRole('status')).toHaveText('Alarm flood: more than 10 alarms in 10 min. Low and medium alarms that are not about safety are held back until the rate falls.');
        // Seventeen trips and the pump's warning of 06:19 make eighteen alarms in a minute. The list keeps the first
        // ten, the warning and nine trips, and holds the other eight trips back.
        await expect(alarms(page).getByRole('list', { name: 'Alarm list' }).locator('> li')).toHaveCount(10);
        await expect(open(page, 'Medium', 9)).toBeVisible();
        await expect(open(page, 'Low', 1)).toBeVisible();
        await expect(alarms(page)).toContainText('10 not acknowledged.');
        await expect(alarms(page).locator('summary')).toHaveText('Held back during the flood (8)');
        const capper = alarms(page).getByRole('list', { name: 'Alarm list' }).locator('> li').filter({ hasText: 'FL-403 filler and CP-404 capper stopped' });
        await expect(capper).toContainText('its drive tripped on undervoltage during a dip in the supply.');
        // With ten alarms listed, the operator opens the capper's shelve form, tabs on past it into the next alarm, which
        // scrolls the form up under the capper's pinned tag and message, and comes back up by keyboard. Each control
        // reached, Acknowledge last, must scroll wholly clear of the pinned words, so the operator sees the control they
        // are on.
        await actAs(page, 'Inés Duarte, operator');
        await capper.getByRole('button', { name: 'Shelve' }).click();
        const shelve = capper.getByRole('form', { name: /^Shelve A-\d+$/ });
        await shelve.getByLabel('Minutes, 120 at most').fill('30');
        for (let press = 0; press < 3; press++) await page.keyboard.press('Tab');
        await expect(capper.locator(':focus')).toHaveCount(0);
        const message = capper.getByText(/^FL-403 filler and CP-404 capper stopped:/);
        for (const control of [shelve.getByRole('button', { name: 'Cancel' }), shelve.getByRole('button', { name: /^Shelve A-\d+$/ }),
          shelve.getByLabel('Minutes, 120 at most'), shelve.getByLabel('Reason'), capper.getByRole('button', { name: 'Acknowledge' })]) {
          await page.keyboard.press('Shift+Tab');
          await expect(control).toBeFocused();
          const words = (await message.boundingBox())!;
          expect((await control.boundingBox())!.y).toBeGreaterThanOrEqual(words.y + words.height);
        }
        await shelve.getByRole('button', { name: 'Cancel' }).click();
        await actAs(page, 'Lucía Ferrer, plant engineer');

        // The rest of the shift is about 236,000 events, run in parts the page draws between: the bar shows how far it
        // has come, a tab opens while it runs, no task holds the page for a second, and Stop ends it where it reached.
        // The next press runs on from there to the shift's end.
        await page.evaluate(() => {
          const page = window as Window & { longestTask?: number };
          page.longestTask = 0;
          new PerformanceObserver(list => {
            for (const task of list.getEntries()) page.longestTask = Math.max(page.longestTask ?? 0, task.duration);
          }).observe({ type: 'longtask' });
        });
        await nextStep(page).getByRole('button', { name: /^Run until something (new )?needs you$/ }).click();
        const bar = nextStep(page).getByRole('progressbar', { name: 'Run until something needs you' });
        await expect(bar).toHaveAttribute('aria-valuetext', /^\d\d:\d\d, \d+% of the way from 06:19 to the shift's end at 18:00$/);
        await expect(nextStep(page)).toContainText('Until something new needs you, or the shift ends at 18:00.');
        await tab(page, 'Shift log').click();
        await expect(tab(page, 'Shift log')).toHaveAttribute('aria-selected', 'true');
        await expect(bar).toBeVisible();
        await nextStep(page).getByRole('button', { name: 'Stop' }).click();
        await expect(bar).toHaveCount(0);
        const stopped = await clock(page).textContent() ?? '';
        expect(stopped > '06:19' && stopped < '18:00', `stopped at ${stopped}`).toBe(true);
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('18:00');
        expect(await page.evaluate(() => (window as Window & { longestTask?: number }).longestTask)).toBeLessThan(1000);
        // What this seed's shift made after the dip, against the plan's 44 pallets.
        await expect(heading(page)).toHaveText('The shift is over: 32 pallets made of 44 planned.');
        const downtime = page.getByRole('group', { name: 'Downtime by cause' });
        // Each cause with the station that lost most to it, longest first. Starved and blocked are said apart: a
        // station waiting has nothing wrong with it.
        await expect(downtime.locator('.plant-lost-name')).toHaveText([
          'Planned maintenance · most at FL-403 filler and CP-404 capper',
          'Cleaning in place · most at M-321 main mixer',
          'Quality hold · most at P-322 transfer to holding',
          'Calibration · most at LB-405 labeller',
          'Minor stops · most at LB-405 labeller',
        ]);
        await expect(downtime.locator('.plant-lost-value')).toHaveText(['6 h 11 min', '5 h 30 min', '3 h 49 min', '29 min', '24 min']);
        await expect(downtime).toContainText(/Waiting, with nothing wrong at the station itself: blocked \d+ h \d+ min, starved \d+ h \d+ min of station time\./);

        // The flood is over by the end of the shift: the alarm list says no flood and holds nothing back.
        await expect(alarms(page).getByRole('status')).toHaveCount(0);
        await expect(alarms(page).locator('summary')).toHaveCount(0);
        await tab(page, 'Work orders').click();
        // The capper's chuck inserts fell due at 1,500,000 cycles, and the task took the store's one set.
        const inserts = panel(page).getByRole('listitem', { name: 'WO-0011, FL-403 filler and CP-404 capper' });
        await expect(inserts).toContainText('WO-0011 · Planned maintenance · FL-403 filler and CP-404 capper');
        await expect(inserts).toContainText('CP-404 capping heads: replace the chuck inserts');
        await expect(inserts).toContainText('Spare part: chuck insert set, taken from the store.');
        // The pump's order was done as urgent once its reading passed 5.6 mm/s, and says so no longer.
        const pump = panel(page).getByRole('listitem', { name: 'WO-0001, P-361 feed to the filler' });
        await expect(pump).toContainText('Closed at');
        await expect(pump).not.toContainText('due now');
        await tab(page, 'Maintenance').click();
        expect(await rows(page, 'Spare parts')).toContain('Chuck insert set | 0 | 0 | 1, here after this shift');
      },
    },
    {
      id: 'soap-plant.quality-panel',
      title: 'At the end of the shift the Quality tab says batch 1 was reworked once and released, draws the fill weight chart, and traces a bottle\'s code to its batch, its tests, its raw material deliveries and its pallets',
      run: async ({ page, expect }) => {
        await actAs(page, 'Hana Sato, quality inspector');
        await tab(page, 'Quality').click();
        const batch = panel(page).getByRole('listitem', { name: 'Batch 0001' });
        await expect(batch).toContainText('Released · reworked 1 time');
        await expect(batch).toContainText('Released by Hana Sato');
        await expect(panel(page).getByRole('img', { name: /^Fill weight chart: \d+ subgroups/ })).toBeVisible();
        await panel(page).getByLabel('Code on the bottle').fill('L0001 2027-01-04 BB 2030-01-04');
        await panel(page).getByRole('button', { name: 'Trace' }).click();
        const trace = panel(page).getByRole('status');
        await expect(trace).toContainText('L0001 2027-01-04 BB 2030-01-04 comes from Batch 0001;');
        await expect(trace).toContainText('Tested and released, sample S-002.');
        await expect(trace).toContainText('SLES 70% paste 0001 (1200 kg)');
        await panel(page).getByLabel('Code on the bottle').fill('L9999');
        await panel(page).getByRole('button', { name: 'Trace' }).click();
        await expect(panel(page).getByRole('status')).toHaveText('No bottle carries L9999.');
      },
    },
    {
      id: 'soap-plant.safety',
      title: 'An operator presses the packaging line\'s emergency stop and the line stops; nobody starts it by itself, an administrator may not reset it, the operator resets and restarts it, and an operator may ask for an interlock bypass that only the supervisor signs; the engineer starts a loss of cooling drill, read whole in its list',
      run: async ({ page, expect }) => {
        await restartShift(page);
        await actAs(page, 'Kofi Mensah, operator');
        await page.getByRole('radio', { name: '5 min a second' }).click();
        await shift(page).getByRole('button', { name: 'Play' }).click();
        await expect(clock(page)).toHaveText(/^06:[1-5]\d|07:/, { timeout: 30_000 });
        await shift(page).getByRole('button', { name: 'Pause' }).click();
        await tab(page, 'Safety').click();
        const zone = panel(page).getByRole('listitem', { name: 'Packaging line L-401' });
        await expect(zone).toContainText('ready');
        await zone.getByRole('button', { name: 'Press the emergency stop' }).click();
        await expect(said(page, 'Kofi Mensah pressed the emergency stop at')).toBeVisible();
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
        await expect(zone).toContainText('pressed by Kofi Mensah');
        await expect(panel(page).getByRole('button', { name: 'Ask for the bypass' })).toBeVisible();

        await actAs(page, 'Noor Haddad, administrator');
        await expect(tab(page, 'Safety')).toHaveCount(0);
        await actAs(page, 'Kofi Mensah, operator');
        await tab(page, 'Safety').click();
        await zone.getByRole('button', { name: 'Reset Packaging line L-401' }).click();
        await expect(said(page, 'Kofi Mensah reset the emergency stop at')).toBeVisible();
        // Reset brings nothing back: each station waits for a person to restart it.
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
        await machine(page, FILLER).click();
        await panel(page).getByRole('button', { name: 'Open FL-403 filler and CP-404 capper', exact: true }).click();
        await panel(page).getByRole('button', { name: 'Restart', exact: true }).click();
        await expect(said(page, 'Kofi Mensah restarted FL-403 filler and CP-404 capper.')).toBeVisible();
        await expect(machine(page, FILLER)).not.toHaveAttribute('data-lamp', 'red');

        await actAs(page, 'Owen Clarke, shift supervisor');
        await tab(page, 'Safety').click();
        await expect(panel(page).getByRole('button', { name: 'Ask for the bypass' })).toHaveCount(0);
        await expect(panel(page)).toContainText('Ask an operator, team leader or maintenance technician.');

        await actAs(page, 'Lucía Ferrer, plant engineer');
        await tab(page, 'Drills').click();
        const cooling = 'R-311 premix reactor: loss of cooling while the acid is dosed, pushing R-311 temperature up';
        const drill = panel(page).getByRole('combobox', { name: 'Safety drill' });
        await drill.selectOption({ label: cooling });
        await drill.scrollIntoViewIfNeeded();
        // The engineer reads the drill they picked without opening the list: the face draws it whole, and a press on it
        // reaches the list.
        expect(await pickFace(drill)).toEqual({ text: cooling, cut: false, pressLandsOnList: true });
        await panel(page).getByRole('button', { name: 'Start the safety drill' }).click();
        await expect(said(page, 'Lucía Ferrer started a drill: loss of cooling while the acid is dosed at R-311 premix reactor.')).toBeVisible();
      },
    },
    {
      id: 'soap-plant.work-permit',
      title: 'A repair inside the reactor needs a confined space permit before anything else: the work order says it waits for the permit to be asked for, the technician asks for it, the supervisor signs it, the technician puts on protective equipment, locks out, repairs and closes the permit',
      run: async ({ page, expect }) => {
        await restartShift(page);
        await actAs(page, 'Lucía Ferrer, plant engineer');
        await tab(page, 'Drills').click();
        const failure = panel(page).getByRole('combobox', { name: 'Failure to drill' });
        const agitator = (await failure.locator('option').allTextContents()).find(text => text.startsWith('R-311') && /agitator motor overload/i.test(text))!;
        await failure.selectOption({ label: agitator });
        await panel(page).getByRole('button', { name: 'Start the drill' }).click();
        await expect(said(page, 'Lucía Ferrer started a drill')).toBeVisible();
        await actAs(page, 'Owen Clarke, shift supervisor');
        await take(page, 'Send Marta Lindqvist');
        await actAs(page, 'Marta Lindqvist, maintenance technician');
        await runUntilNeeded(page);
        await tab(page, 'Work orders').click();
        await expect(panel(page)).toContainText('Marta Lindqvist must ask for a confined space entry permit before the work on the A-311 agitator goes on.');
        await take(page, /^Ask for a confined space entry permit for R-311 premix reactor/);
        await expect(said(page, 'Marta Lindqvist asked for a confined space entry permit (P-001)')).toBeVisible();
        await expect(panel(page)).toContainText('Permit P-001 (confined space entry) is asked for; it waits to be signed before the work on the A-311 agitator goes on.');
        await actAs(page, 'Owen Clarke, shift supervisor');
        await take(page, 'Sign permit P-001 for R-311 premix reactor');
        await expect(said(page, 'Owen Clarke signed P-001, the confined space entry permit for R-311 premix reactor')).toBeVisible();
        await actAs(page, 'Marta Lindqvist, maintenance technician');
        await machine(page, REACTOR).click();
        await panel(page).getByRole('button', { name: 'Open R-311 premix reactor', exact: true }).click();
        await panel(page).getByRole('button', { name: 'Put on protective equipment' }).click();
        await expect(said(page, 'Marta Lindqvist put on')).toBeVisible();
        await take(page, 'Lock out R-311 premix reactor');
        await take(page, 'Verify zero energy at R-311 premix reactor');
        await take(page, 'Find the cause at R-311 premix reactor');
        await take(page, /^Repair /);
        // The repair takes 120 minutes, and other work needs people before it ends.
        const close = nextStep(page).getByRole('button', { name: 'Close the permit for R-311 premix reactor', exact: true });
        for (let tries = 0; tries < 6 && !(await close.isVisible()); tries += 1) await runUntilNeeded(page);
        await take(page, 'Close the permit for R-311 premix reactor');
        await expect(said(page, 'Marta Lindqvist closed P-001: the work is done and everyone is out.')).toBeVisible();
      },
    },
    {
      id: 'soap-plant.reject-batch',
      title: 'The quality inspector samples the first batch, enters results that are outside the limits and rejects the batch, which goes to the rework tank and is not released',
      run: async ({ page, expect }) => {
        await restartShift(page);
        await actAs(page, 'Hana Sato, quality inspector');
        await runUntilNeeded(page);
        await sample(page).click();
        await runUntilNeeded(page);
        await results(page).click();
        await expect(said(page, 'Hana Sato entered the results for Batch 0001: colour and fragrance against the standard outside the limits.')).toBeVisible();
        await tab(page, 'Quality').click();
        await panel(page).getByRole('listitem', { name: 'Batch 0001' }).getByRole('button', { name: 'Reject the batch' }).click();
        await expect(said(page, 'Hana Sato rejected Batch 0001')).toBeVisible();
        await expect(panel(page).getByRole('listitem', { name: 'Batch 0001' })).toContainText('Rejected by Hana Sato');
        await expect(release(page)).toHaveCount(0);
      },
    },
    {
      id: 'soap-plant.spill',
      title: 'The engineer spills the caustic tank into its bund; the operator cannot clean it up without protective equipment, puts it on at the tank\'s station, then cleans up the spill',
      run: async ({ page, expect }) => {
        await restartShift(page);
        await actAs(page, 'Lucía Ferrer, plant engineer');
        await tab(page, 'Drills').click();
        const spill = panel(page).getByRole('combobox', { name: 'Safety drill' });
        const caustic = (await spill.locator('option').allTextContents()).find(text => text.endsWith('a spill from TK-113'))!;
        await spill.selectOption({ label: caustic });
        await panel(page).getByRole('button', { name: 'Start the safety drill' }).click();
        await expect(said(page, 'Lucía Ferrer started a drill: 200 kg of sodium hydroxide 50% spilled into the bund')).toBeVisible();
        await actAs(page, 'Inés Duarte, operator');
        await tab(page, 'Safety').click();
        await panel(page).getByRole('button', { name: 'Clean up SP-01' }).click();
        await expect(page.getByText('Not done: Put on protective equipment first: nitrile gloves, chemical goggles and a face shield, for sodium hydroxide 50%.')).toBeVisible();
        await machine(page, 'U-101 Tanker unloading station').click();
        await panel(page).getByRole('button', { name: 'Open U-101 unloading caustic soda', exact: true }).click();
        await expect(panel(page).getByRole('region', { name: 'Hazards and protective equipment' })).toContainText('Sodium hydroxide 50%');
        await panel(page).getByRole('button', { name: 'Put on protective equipment' }).click();
        await tab(page, 'Safety').click();
        await panel(page).getByRole('button', { name: 'Clean up SP-01' }).click();
        await expect(said(page, 'Inés Duarte cleaned up SP-01')).toBeVisible();
        await expect(panel(page).getByRole('region', { name: 'Spills' })).toHaveCount(0);
      },
    },
    {
      id: 'soap-plant.chart-adjust',
      title: 'An operator reads the fill weight chart on the Quality tab after the shift has run, and adjusts the filler from it: its mean is on target again',
      run: async ({ page, expect }) => {
        await restartShift(page);
        await actAs(page, 'Inés Duarte, operator');
        await runUntilNeeded(page);
        await tab(page, 'Quality').click();
        await expect(panel(page).getByRole('img', { name: /^Fill weight chart: \d+ subgroups/ })).toBeVisible();
        await panel(page).getByRole('button', { name: 'Adjust the filler' }).click();
        await expect(said(page, /Inés Duarte adjusted the filler at .*: the mean was .* off and is on target again\./)).toBeVisible();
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

/*
 * The whole workflow as one person after another walks it, in one shift from the default seed and never restarted:
 * from the app's start screen into the plant, a look at the machines, the shift played, a pump that wears until it
 * warns and alarms, the acknowledgement, the repair under lockout and the return to service, a batch held, tested,
 * reworked and released, a guard interlock tripped and reset, the roles and what each may see, and the overview the
 * supervisor reads at the end.
 *
 * The need it stands for: a person who has never seen the plant can open it and run a shift through everything it
 * does, each step telling them what happened and what comes next.
 *
 * Its step ids are permanent and carry the `plant.` prefix the car plant's journey uses. The batch step is
 * `plant.soap-quality` because `plant.quality` is the car plant's inspection step, and one id names one step.
 */
export const PUMP = 'P-361 feed to the filler';
export const CAPPER = 'FL-403 filler and CP-404 capper';
export const overview = (page: Page): Locator => page.getByRole('region', { name: 'Plant overview' });
export const card = (page: Page, name: string): Locator => overview(page).getByRole('region', { name });
const drawings = (page: Page): Locator => page.getByRole('radiogroup', { name: 'Drawing' }).getByRole('radio');
/** A card's table rows on the overview, each as its cells joined by a bar. */
export const cardRows = (page: Page, name: string): Promise<string[]> => card(page, name).getByRole('row')
  .evaluateAll(list => list.map(row => [...row.querySelectorAll('th,td')].map(cell => cell.textContent).join(' | ')));
/** What a role is offered beside the drawing: the alarm list where it stands there, then its tabs. */
export const tabs = async (page: Page): Promise<string[]> =>
  [...(await alarms(page).count() ? ['Alarms'] : []), ...await page.getByRole('tab').evaluateAll(list => list.map(item => item.textContent ?? ''))];

export const soapPlant: Journey = {
  id: 'soap-plant',
  title: 'The dish soap plant from the start screen to the overview: the machines, a shift run, a pump that warns and alarms, its repair under lockout, a batch held and released, a guard interlock, the roles and the overview',
  steps: [
    {
      id: 'plant.machines',
      title: 'From the start screen a person opens the dish soap plant, reads what the screen is for, and inspects a machine: its data sheet, then its station with what it makes, its cycle and its tank',
      run: async ({ page, expect }) => {
        const reported: string[] = [];
        errors.set(page, reported);
        page.on('pageerror', error => reported.push(error.message));
        page.on('console', message => { if (message.type() === 'error') reported.push(message.text()); });

        await page.goto(workspacePath);
        await page.getByRole('link', { name: 'Plant simulation' }).click();
        await page.getByRole('navigation', { name: 'Plants' }).getByRole('link', { name: 'Dish soap plant' }).click();
        await expect(page).toHaveURL(/[?&]workspace=plant&plant=dish-soap$/);
        await expect(page.getByRole('banner')).toContainText('Makes dish soap in 10,000 kg batches and fills 500 mL bottles, 12 to a case, 108 cases to a pallet.');
        await expect(purpose(page)).toContainText('Run one simulated shift and watch the plant work, fail and be put right; nothing here moves a real machine.');
        await expect(clock(page)).toHaveText('06:00');
        await expect(page.getByRole('combobox', { name: 'Acting as' }).locator('option:checked')).toHaveText('Inés Duarte, operator');
        await expect(flow(page).getByRole('button')).toHaveCount(63);
        await expect(machine(page, MIXER)).toHaveAccessibleName(`${MIXER}: working, 0% full`);

        await machine(page, FEED).click();
        await expect(panel(page).getByRole('heading', { name: 'P-101 to P-502 Transfer pumps' })).toBeVisible();
        await panel(page).getByRole('button', { name: `Open ${PUMP}`, exact: true }).click();
        await expect(fact(page, 'Makes')).toHaveText('Soap at the filler');
        await expect(fact(page, 'Process')).toHaveText('Feed pump');
        await expect(fact(page, 'Cycle')).toHaveText('58 s');
        await expect(fact(page, 'TK-361 and TK-362 holding tanks')).toHaveText('7,900 of 31,050 kg');
        await expect(panel(page).getByRole('button', { name: 'Call maintenance' })).toBeVisible();

        // The operator works the floor and is not offered the overview.
        await expect(drawings(page)).toHaveCount(2);
        await page.getByRole('radio', { name: 'Station map' }).click();
        await expect(floor(page).getByRole('button')).toHaveCount(34);
        await page.getByRole('radio', { name: 'Process flow' }).click();
        await expect(flow(page)).toBeVisible();
      },
    },
    {
      id: 'plant.runs',
      title: 'Play moves the clock, the mixer charges its first batch and names its phase, soap moves in the line to the filler, and Pause stops the clock',
      run: async ({ page, expect }) => {
        await shift(page).getByRole('button', { name: 'Play' }).click();
        await expect(clock(page)).not.toHaveText('06:00', { timeout: 20_000 });
        await shift(page).getByRole('button', { name: 'Pause' }).click();
        const stopped = await clock(page).textContent();
        await expect(line(page, 'feed-fl-403')).toHaveClass(/is-moving/);
        await expect(batches(page).filter({ hasText: 'M-321 main mixer' })).toContainText(/Batch 1, phase \d+ of 10/);
        await expect(heading(page)).toHaveText(/^The plant is running/);
        await expect(shift(page).getByRole('button', { name: 'Play' })).toBeVisible();
        await expect(clock(page)).toHaveText(stopped ?? '');
      },
    },
    {
      id: 'plant.signals',
      title: 'Run on and the filler feed pump\'s bearing wears past its warning: the shift stops for the operator, the pump\'s light turns amber, the alarm names the reading and its limits, and the operator acknowledges it',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('06:19');
        await expect(nextStep(page).getByRole('button', { name: `Acknowledge A-0001 at ${PUMP}` })).toBeVisible();
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working, with a maintenance warning`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'amber');
        await expect(alarms(page)).toContainText('1 not acknowledged.');

        const alarm = alarms(page).getByRole('list', { name: 'Alarm list' }).getByRole('listitem').filter({ hasText: 'A-0001' });
        await expect(alarm).toContainText('Maintenance due soon: P-361 filler feed pump, bearing housing vibration 4.54 mm/s RMS (warning at 4.5, limit 8.9)');
        await alarm.getByRole('button', { name: 'Acknowledge' }).click();
        await expect(said(page, 'Inés Duarte acknowledged A-0001')).toBeVisible();
        await expect(alarm).toContainText('Acknowledged by Inés Duarte at 06:19.');
        // Acknowledged is not repaired: the pump still warns until its bearing is changed.
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'amber');
        await expect(nextStep(page).getByRole('button', { name: `Acknowledge A-0001 at ${PUMP}` })).toHaveCount(0);
      },
    },
    {
      id: 'plant.repair',
      title: 'A technician takes the pump\'s work order and locks it out, and the operator cannot start it; the technician proves zero energy, finds the cause, repairs, takes the lock off and tests, the operator signs off and the supervisor approves the restart',
      run: async ({ page, expect }) => {
        await actAs(page, 'Marta Lindqvist, maintenance technician');
        await take(page, `Take WO-0001 at ${PUMP} yourself`);
        await expect(said(page, `Marta Lindqvist took WO-0001 at ${PUMP}.`)).toBeVisible();
        await runUntilNeeded(page);
        await take(page, `Lock out ${PUMP}`);
        await expect(heading(page)).toHaveText(`${PUMP} is locked out.`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'red');

        // Only the person whose lock is on may take it off, and nobody starts a locked machine.
        await actAs(page, 'Inés Duarte, operator');
        await machine(page, FEED).click();
        await panel(page).getByRole('button', { name: `Open ${PUMP}`, exact: true }).click();
        await expect(panel(page)).toContainText('Locked out');
        await expect(panel(page).getByRole('button', { name: /^Restart/ })).toHaveCount(0);
        await expect(nextStep(page).getByRole('button', { name: /lock/i })).toHaveCount(0);

        await actAs(page, 'Marta Lindqvist, maintenance technician');
        await take(page, `Verify zero energy at ${PUMP}`);
        await expect(said(page, `Marta Lindqvist verified zero energy at ${PUMP}: it does not start, and nothing stored is left.`)).toBeVisible();
        await take(page, `Find the cause at ${PUMP}`);
        await expect(said(page, 'The bearing has play and its grease is dark.')).toBeVisible();
        await take(page, 'Repair P-361 filler feed pump');
        await expect(said(page, 'Marta Lindqvist started repairing P-361 filler feed pump (120 min).')).toBeVisible();
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: in repair`);
        const started = await clock(page).textContent() ?? '';
        await runUntilNeeded(page);
        // The data sheet's bearing change takes 120 minutes.
        await expect(clock(page)).toHaveText(started.replace(/^06/, '08'));

        await take(page, `Take the lock off ${PUMP}`);
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: waiting for restart approval`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'blue');
        await take(page, `Test ${PUMP} after the repair`);
        await expect(said(page, `Marta Lindqvist tested ${PUMP} after the repair; it works.`)).toBeVisible();
        // A passed test does not start it: the operator takes it back and the supervisor approves.
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: waiting for restart approval`);

        await actAs(page, 'Inés Duarte, operator');
        await take(page, `Sign off ${PUMP} after WO-0001`);
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: waiting for restart approval`);
        await actAs(page, 'Owen Clarke, shift supervisor');
        await take(page, `Approve the restart of ${PUMP}`);
        await expect(said(page, `Owen Clarke approved the restart of ${PUMP}.`)).toBeVisible();
        await expect(machine(page, FEED)).toHaveAccessibleName(`${FEED}: working`);
        await expect(machine(page, FEED)).toHaveAttribute('data-lamp', 'green');
        await tab(page, 'Work orders').click();
        await expect(panel(page).getByRole('listitem', { name: `WO-0001, ${PUMP}` })).toContainText(/Closed at 08:\d\d\./);
      },
    },
    {
      id: 'plant.soap-quality',
      title: 'The first batch is held in quarantine; the inspector samples it, the laboratory fails its colour, the batch is reworked with dye, sampled again, passes and is released to the holding tanks',
      run: async ({ page, expect }) => {
        await actAs(page, 'Hana Sato, quality inspector');
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('09:05');
        await expect(heading(page)).toHaveText('P-322 transfer to holding is held for quality.');
        await expect(machine(page, TRANSFER)).toHaveAttribute('data-lamp', 'blue');

        await sample(page).click();
        await expect(said(page, 'Hana Sato drew sample S-001 of Batch 0001 and sent it to the laboratory (results in 45 min).')).toBeVisible();
        // Nothing to decide until the laboratory answers, and the batch stays where it is.
        await expect(release(page)).toHaveCount(0);
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('09:50');
        await results(page).click();
        await expect(said(page, 'colour and fragrance against the standard outside the limits')).toBeVisible();
        await expect(release(page)).toHaveCount(0);
        await take(page, 'Send Batch 0001 for rework');
        await expect(said(page, 'Hana Sato sent Batch 0001 for rework: 5 kg of 1% dye solution stirred in; it is sampled again.')).toBeVisible();

        await sample(page).click();
        await runUntilNeeded(page);
        await expect(clock(page)).toHaveText('10:35');
        await results(page).click();
        await expect(said(page, 'Hana Sato entered the results for Batch 0001: every test is inside its limits.')).toBeVisible();
        await release(page).click();
        await expect(said(page, 'Hana Sato released Batch 0001 to the holding tanks: every test is inside its limits.')).toBeVisible();
        await expect(heading(page)).toHaveText(/^The plant is running/);

        await tab(page, 'Quality').click();
        await expect(panel(page)).toContainText('Batch 0001 · Released · reworked 1 time');
        await expect(panel(page)).toContainText('Released by Hana Sato 10:35: every test is inside its limits.');
        await expect(panel(page).getByRole('table', { name: 'Results of S-002' }).getByRole('row').filter({ hasText: 'Colour and fragrance against the standard' })).toHaveText(/9\.\d+ of 10\s*at least 8\s*Pass$/);
      },
    },
    {
      id: 'plant.safety',
      title: 'An operator opens the filler\'s guard and it stops with an alarm; closing the guard does not start it and neither does the reset, and it runs again only when the operator restarts it',
      run: async ({ page, expect }) => {
        await actAs(page, 'Kofi Mensah, operator');
        await machine(page, FILLER).click();
        await panel(page).getByRole('button', { name: `Open ${CAPPER}`, exact: true }).click();
        await expect(panel(page)).toContainText('Guard closed');
        await panel(page).getByRole('button', { name: 'Open the guard' }).click();
        await expect(said(page, `Kofi Mensah opened the guard at ${CAPPER}; its machines stopped.`)).toBeVisible();
        await expect(heading(page)).toHaveText(`${CAPPER} is in a safety stop.`);
        await expect(machine(page, FILLER)).toHaveAccessibleName(`${FILLER}: in a safety stop`);
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
        await expect(panel(page)).toContainText('Guard open · safety stop latched until reset');
        // With the guard open there is nothing to reset yet.
        await expect(nextStep(page).getByRole('button', { name: /^Reset/ })).toHaveCount(0);

        await take(page, `Acknowledge A-0006 at ${CAPPER}`);
        await take(page, `Close the guard at ${CAPPER}`);
        await expect(panel(page)).toContainText('Guard closed · safety stop latched until reset');
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
        await take(page, `Reset the safety stop at ${CAPPER}`);
        await expect(said(page, `Kofi Mensah reset the safety stop at ${CAPPER}; it waits for a restart and does not start by itself.`)).toBeVisible();
        await expect(machine(page, FILLER)).toHaveAttribute('data-lamp', 'red');
        await take(page, `Restart ${CAPPER}`);
        await expect(said(page, `Kofi Mensah restarted ${CAPPER}.`)).toBeVisible();
        await expect(machine(page, FILLER)).not.toHaveAttribute('data-lamp', 'red');
        await expect(heading(page)).toHaveText(/^The plant is running/);
      },
    },
    {
      id: 'plant.roles',
      title: 'Each person is offered what their role needs and no more: operators and the inspector the alarms, quality and safety; technicians the work orders and the store; the supervisor the people and the log; the engineer the drills; the administrator only the people; and the overview only the supervisor and the engineer',
      run: async ({ page, expect }) => {
        const offered: Record<string, [string[], number]> = {
          'Inés Duarte, operator': [['Alarms', 'Quality', 'Safety'], 2],
          'Marta Lindqvist, maintenance technician': [['Alarms', 'Work orders', 'Maintenance', 'Safety'], 2],
          'Hana Sato, quality inspector': [['Alarms', 'Quality', 'Safety'], 2],
          'Owen Clarke, shift supervisor': [['Alarms', 'Work orders', 'Maintenance', 'Quality', 'Safety', 'People', 'Shift log'], 3],
          'Lucía Ferrer, plant engineer': [['Alarms', 'Work orders', 'Maintenance', 'Quality', 'Safety', 'Drills', 'Shift log'], 3],
          'Noor Haddad, administrator': [['People'], 2],
        };
        for (const [person, [panels, views]] of Object.entries(offered)) {
          await actAs(page, person);
          // The machine and the station opened in the step before stay open beside each role's own panels.
          expect((await tabs(page)).filter(name => name !== 'Machine' && name !== 'Station'), person).toEqual(panels);
          await expect(drawings(page), person).toHaveCount(views);
          await expect(page.getByRole('radio', { name: 'Overview' }), person).toHaveCount(views === 3 ? 1 : 0);
        }
        // A step is offered to the role that may take it: the administrator, who runs no machine, is offered only the run.
        await actAs(page, 'Noor Haddad, administrator');
        await expect(nextStep(page).getByRole('button')).toHaveText(['Run until something needs you']);
      },
    },
    {
      id: 'plant.overview',
      title: 'The supervisor opens the overview and reads the shift on one page: bottles against plan, OEE with its three parts, lost time by cause and machine, alarms, work orders, the store, energy and water, and what is left open, with a way from each to its panel, and hands the shift over with a note',
      run: async ({ page, expect }) => {
        await actAs(page, 'Owen Clarke, shift supervisor');
        await page.getByRole('radio', { name: 'Overview' }).click();
        await expect(overview(page)).toContainText('The shift on one page at 10:35, 4 h 35 min in: what the plant made against its plan, where the time went, and what is still open. Read it from the top at handover.');
        await expect(overview(page).getByRole('status')).toHaveText('Needs attention: 1 spare part at or under the reorder level.');
        await expect(flow(page)).toHaveCount(0);

        // 21,914 bottles is 4 h 35 min at one pallet of 1,296 every 976 s.
        await expect(card(page, 'Output against plan')).toContainText('15,307 bottles made of 21,914 planned by now');
        await expect(card(page, 'Output against plan')).toContainText('6,607 bottles behind the plan.');
        await expect(card(page, 'Output against plan')).toContainText('11 of 16 planned, holding 14,256 bottles');
        await expect(card(page, 'Output against plan')).toContainText('1 made: 1 released, 0 held for quality, 0 rejected; 1 was reworked');
        await expect(card(page, 'OEE')).toContainText('43% OEE');
        await expect(card(page, 'OEE')).toContainText('47%, 2 h 26 min with the line down');
        await expect(card(page, 'OEE')).toContainText('92% against a 648 s ideal cycle for one pallet');
        await expect(card(page, 'OEE')).toContainText('100%, 14,256 of 14,256 bottles right first time');
        // The walk's own stops, each under its reason: the pump's bearing change and the batch's hold and rework.
        await expect(card(page, 'Downtime by cause')).toContainText(/Planned maintenance\s*2 h/);
        await expect(card(page, 'Downtime by cause')).toContainText(/Quality hold\s*1 h 30 min/);
        expect((await cardRows(page, 'Downtime by machine')).slice(1, 3)).toEqual([
          'P-361 feed to the filler | 2 h | planned maintenance 2 h',
          'P-322 transfer to holding | 1 h 30 min | quality hold 1 h 30 min',
        ]);
        await expect(card(page, 'Open alarms')).toContainText('Raised this shift');
        await expect(card(page, 'Open work orders')).toContainText('0 open');
        await expect(card(page, 'Spare parts')).toContainText('1 part is at or under the reorder level');
        expect(await cardRows(page, 'Spare parts'))
          .toContain('Bearing and seal set | 1 | 1 | 2, here after this shift');
        expect(await cardRows(page, 'Energy and water')).toEqual([
          'Meter | Used this shift | Per tonne shipped',
          'Electricity | 353 kWh | 48 kWh',
          'Mains water | 22,000 kg | 2,968 kg',
          'Water to the sewer | 12,575 kg | 1,696 kg',
          'Natural gas | 222 kWh | 30 kWh',
        ]);
        await expect(card(page, 'Handover')).toContainText('Nothing is left open: no lock, bypass, hold, permit, pressed emergency stop or spill.');
        await expect(card(page, 'Handover').getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first()).toContainText(`Kofi Mensah restarted ${CAPPER}.`);
        // The supervisor writes the handover with a note, and it goes into the shift log the next shift reads.
        await card(page, 'Handover').getByLabel('Note for the next shift').fill('The bearing set is on order.');
        await card(page, 'Handover').getByRole('button', { name: 'Hand the shift over' }).click();
        await expect(card(page, 'Handover')).toContainText('Handed over at 10:35 by Owen Clarke.');
        await expect(card(page, 'Handover').getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first())
          .toContainText(/Owen Clarke handed the shift over: 11 pallets made of 16 planned, OEE 43%; 0 work orders open and \d+ alarms? on the list; nothing left open\. Note: The bearing set is on order\./);

        await card(page, 'Downtime by machine').getByRole('button', { name: 'P-361 feed to the filler' }).click();
        await expect(page.getByRole('tab', { name: 'Station' })).toHaveAttribute('aria-selected', 'true');
        await expect(fact(page, 'Process')).toHaveText('Feed pump');
        await card(page, 'Handover').getByRole('button', { name: 'Open the whole shift log' }).click();
        await expect(tab(page, 'Shift log')).toHaveAttribute('aria-selected', 'true');
        await expect(panel(page)).toContainText('Owen Clarke approved the restart of P-361 feed to the filler.');
        await expect(panel(page)).toContainText('Owen Clarke handed the shift over');

        await page.getByRole('radio', { name: 'Process flow' }).click();
        await expect(flow(page).getByRole('button')).toHaveCount(63);
        expect(errors.get(page)).toEqual([]);
      },
    },
  ],
};
