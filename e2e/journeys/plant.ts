import { expect, type Locator, type Page } from '@playwright/test';
import { workspacePath } from '../gate/environment';
import type { Journey, StepContext } from '../gate/types';

/*
 * A shift in the car plant, as a person runs it: open the plant from the workspace and read what the screen is for and
 * its key, run until something needs them, see the alarm's priority on the map with the alarms and figures in view
 * beside it, look down from the plant to the body shop's line and the framing cell with its readings and alarm response, in
 * the operator's, the engineer's and the administrator's roles, answer the framing station's alarm and watch the line block and starve while the simulated crew repairs it, read a
 * welding robot's wear warning, read which parts a station makes and fits and which robots it has, then play every
 * role in a repair of their own, take another from its repair level step by step, look back over the shift on its
 * timeline, open a robot cell's guard, read the quality checks and figures, repair one station as two technicians in
 * turn and read whose repair, lock or test each work order waits for, in the list of work orders and on the repair
 * level, and which work order the overview's sentence is about, see what an administrator may not do, come to the
 * screen as a technician just before the crew sends one, keeping the job until they hand back, acknowledge an alarm
 * as the shift supervisor, reading the outcome whole under the technicians to send, and at the shift's end read the
 * cars that left with a defect no check caught on the overview and hand the shift over.
 * The simulation is seeded, so every run of the shift is the same shift.
 */

const guide = (page: Page): Locator => page.getByRole('region', { name: 'Guide' });
export const guidance = (page: Page): Locator => page.getByRole('region', { name: 'What is going on' });
export const nextStep = (page: Page): Locator => page.getByRole('region', { name: 'Your next step' });
const others = (page: Page): Locator => page.getByRole('region', { name: 'Waiting for someone else' });
const floor = (page: Page): Locator => page.getByRole('group', { name: 'Car plant floor map' });
const station = (page: Page, name: string): Locator => floor(page).getByRole('button', { name: new RegExp(`^${name}:`) });
export const panel = (page: Page): Locator => page.getByRole('tabpanel');
export const alarms = (page: Page): Locator => page.getByRole('region', { name: 'Alarms' });
const figures = (page: Page): Locator => page.getByRole('region', { name: 'Shift so far' });
export const headline = (page: Page): Locator => guidance(page).getByRole('heading', { level: 3 });
const levels = (page: Page): Locator => page.getByRole('navigation', { name: 'Plant levels' });
const purpose = (page: Page): Locator => guide(page).getByRole('region', { name: 'What this view is for' });

/** What a pick list draws as its chosen item, whether any of it is cut off, and whether a press at the middle of what it
 * draws lands on the list. */
export const pickFace = (pick: Locator): Promise<{ text: string; cut: boolean; pressLandsOnList: boolean }> => pick.evaluate(select => {
  const face = select.nextElementSibling as HTMLElement;
  const words = face.firstElementChild as HTMLElement;
  const box = face.getBoundingClientRect();
  return {
    text: words.textContent ?? '',
    cut: words.scrollWidth > words.clientWidth + 1 || face.scrollHeight > face.clientHeight + 1,
    pressLandsOnList: document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === select,
  };
});

export async function actAs(page: Page, person: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Acting as' }).selectOption({ label: person });
}

/** Waits for the run under way, if any, to end: a long run goes on after its press, in parts the page draws between,
 * and the box it was pressed in shows its progress until it ends. The rest of a 12-hour dish soap shift takes several
 * seconds on a fast desktop and two to three times as long on a CI runner, past the 5 s an expectation otherwise waits. */
export async function runEnded(page: Page): Promise<void> {
  await expect(nextStep(page).getByRole('progressbar', { name: 'Run until something needs you' })).toHaveCount(0, { timeout: 60_000 });
}

export async function runUntilNeeded(page: Page): Promise<void> {
  await nextStep(page).getByRole('button', { name: /^Run until something (new )?needs/ }).click();
  await runEnded(page);
}

/** Runs on until this shows: other steps may come up first, and the person leaves those for this one. */
async function runUntilShown(page: Page, target: Locator): Promise<void> {
  for (let tries = 0; tries < 8 && !(await target.isVisible()); tries += 1) await runUntilNeeded(page);
}

/** Takes the step that waits for someone else by acting as the person named on it, then takes it as them. */
async function takeAs({ page, expect }: StepContext, waiting: RegExp, person: string, button: string | RegExp): Promise<void> {
  const row = others(page).getByRole('listitem').filter({ hasText: waiting });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: new RegExp(`^Act as ${person}`) }).click();
  await nextStep(page).getByRole('button', { name: button }).click();
  await expect(page.getByRole('status').filter({ hasText: person })).toBeVisible();
}

export const plant: Journey = {
  id: 'plant',
  title: 'A shift in the car plant: a fault answered with the crew, a wear warning, a repair played in every role, a safety cell, quality and roles',
  steps: [
    {
      id: 'plant.open',
      title: 'The plant simulation opens from the workspace header, says what the view is for, keys its states and priorities, and shows the stations of every shop',
      run: async ({ page, expect }) => {
        await page.goto(workspacePath);
        await page.getByRole('link', { name: 'Plant simulation' }).click();
        await expect(page.getByRole('heading', { name: 'MechaFlow Plant simulation' })).toBeVisible();
        await expect(page.getByRole('banner')).toContainText('Simulation only');
        await expect(guide(page).getByRole('region', { name: 'What this view is for' })).toContainText(
          'Watch the whole plant on one screen. Grey is running or a planned stop, a dashed outline is waiting on a neighbour, '
          + 'and colour is a stop that needs people. A station\'s number is its most urgent alarm\'s priority, 1 the most urgent.',
        );
        await expect(guide(page).getByRole('region', { name: 'What is going on' })).toBeVisible();
        await expect(guide(page).getByRole('region', { name: 'Your next step' })).toBeVisible();
        const map = page.getByRole('region', { name: 'Plant floor' });
        await expect(map.getByRole('list', { name: 'Station states' }).getByRole('listitem')).toHaveText([
          'Working', 'Starved', 'Blocked', 'Fault', 'Tripped', 'Safety stop', 'Locked out', 'In repair', 'Needs approval', 'Quality hold', 'Routine', 'Paused', 'Planned stop',
        ]);
        // Each priority's mark holds its number, so the item reads as the number and then the word.
        await expect(map.getByRole('list', { name: 'Alarm priorities' }).getByRole('listitem')).toHaveText(['1Critical', '2High', '3Medium', '4Low']);
        for (const name of [
          'Press line A', 'Hot stamping line', 'Underbody cell', 'Body side cell', 'Framing station', 'Respot line', 'Closures cell', 'Inline measuring',
          'Rework booth', 'Paint booth', 'Engine die casting cell', 'Crankshaft line', 'Engine assembly line', 'Powertrain module line', 'Glazing cell',
          'Marriage', 'Final inspection',
        ]) {
          await expect(station(page, name)).toBeVisible();
        }
        // The long floor map scrolls inside its own column. The page never scrolls, which would push the header and
        // controls off the top over an empty band (seen on the nine-shop map).
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), 'page height past the window').toBe(0);
        // A station's name is read on the map; one cut short there could only be read by opening the station. Each
        // station button is measured, so a station that draws no name, or another one, fails too.
        const names = await floor(page).getByRole('button').evaluateAll(stations => stations.map(station => {
          const name = station.querySelector('foreignObject')?.firstElementChild;
          // The label is the name, then ': ' and the station's state; a name may hold a colon of its own.
          const label = station.getAttribute('aria-label') ?? '';
          const own = label.slice(0, label.lastIndexOf(': '));
          if (!name || name.textContent !== own) return `${own} draws no name of its own`;
          return name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1 ? `${own} is cut short` : null;
        }));
        expect(names.length, 'stations on the map').toBeGreaterThan(0);
        expect(names.filter(Boolean), 'station names cut short on the map').toEqual([]);
        await expect(page.getByRole('combobox', { name: 'Acting as' })).toHaveValue('luis');
        await expect(headline(page)).toHaveText(/^The plant is running/);
      },
    },
    {
      id: 'plant.fault',
      title: 'Running until something needs the operator stops at the framing clamp failure, with its priority on the map, its alarm and next step',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        await expect(headline(page)).toHaveText('Framing station is stopped by a fault: clamp cylinder failure.');
        await expect(station(page, 'Framing station')).toHaveAccessibleName('Framing station: stopped by a fault, alarm priority 2, high');
        await expect(nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Framing station' })).toBeVisible();
        await expect(alarms(page).getByRole('listitem').filter({ hasText: 'A-0001' })).toContainText('High');
        await expect(alarms(page)).toContainText('1 in the last 10 min');
        const open = alarms(page).getByRole('list', { name: 'Open by priority' });
        await expect(open.getByRole('listitem', { name: 'High: 1 open' })).toBeVisible();
        await expect(open.getByRole('listitem', { name: 'Critical: 0 open' })).toBeVisible();
        // A shop's stop is written under its bar as well as shown by its colour.
        await expect(figures(page).getByRole('listitem', { name: /^Body shop:/ }).getByText(/^1 stopped(, \d+ waiting)?$/)).toBeVisible();
        await expect(page.getByRole('toolbar', { name: 'Shift' })).toContainText('06:12');
      },
    },
    {
      id: 'plant.in-view',
      title: 'With the map scrolled to its last station, the overview, the alarm, OEE and output stay in view beside it, the rest of the figures scroll in their own column, and in a window 1,000 px wide the next step is whole and what the view is for has nothing to scroll',
      run: async ({ page, expect }) => {
        const last = station(page, 'Final inspection');
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeInViewport();
        await expect(guide(page)).toBeInViewport();
        await expect(nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Framing station' })).toBeInViewport();
        await expect(alarms(page).getByRole('listitem').filter({ hasText: 'A-0001' })).toBeInViewport();
        await expect(figures(page).getByText('OEE', { exact: true })).toBeInViewport();
        for (const figure of ['Availability', 'Performance', 'Quality', 'Cars made']) {
          await expect(figures(page).getByRole('term').filter({ hasText: new RegExp(`^${figure}$`) })).toBeInViewport();
        }
        // The shops and lost time below the side column's fold scroll into view there, leaving the map where it is.
        const lost = figures(page).getByRole('heading', { name: 'Where the time went' });
        await lost.scrollIntoViewIfNeeded();
        await expect(lost).toBeInViewport();
        await expect(figures(page).getByRole('listitem', { name: /^End of line: / })).toBeInViewport();
        await expect(last).toBeInViewport();
        await expect(guide(page)).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), 'page height past the window').toBe(0);
        // Half of a 1,920 px screen: the screen keeps to the window's width, so the person's next step is not cut off at
        // its right edge.
        const size = page.viewportSize()!;
        await page.setViewportSize({ width: 1000, height: 800 });
        await expect(nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Framing station' })).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'page width past the window').toBe(0);
        // The sentence on what the view is for wraps onto more rows in this window than in the wide one. Its part is as
        // tall as they are, so none of it is left to scroll to.
        await expect.poll(() => purpose(page).evaluate(part => part.scrollHeight - part.clientHeight), { message: 'What this view is for, left to scroll' }).toBe(0);
        await page.setViewportSize(size);
      },
    },
    {
      id: 'plant.drill-down',
      title: 'From the stopped framing station on the map, its shop\'s line says how the stop spreads and its cell shows the failed gate, its readings against their band and the alarm\'s response; the administrator sees the levels without them, and Plant brings the map back',
      run: async ({ page, expect }) => {
        await expect(levels(page).getByRole('button')).toHaveCount(1);
        await expect(levels(page).getByRole('button', { name: 'Plant' })).toHaveAttribute('aria-current', 'page');
        await expect(levels(page)).toContainText('Click a station on the map, then its shop or its name here, to look at its line or its cell.');
        await station(page, 'Framing station').click();
        await levels(page).getByRole('button', { name: 'Body shop' }).click();
        await expect(levels(page).getByRole('button', { name: 'Body shop' })).toHaveAttribute('aria-current', 'page');
        await expect(purpose(page)).toContainText('See one shop\'s line');
        await expect(page.getByRole('region', { name: 'Plant floor' })).toHaveCount(0);
        const shopLine = page.getByRole('region', { name: 'Body shop line' });
        await expect(shopLine.getByRole('heading', { level: 2 })).toContainText(/ · \d+% available this shift$/);
        const line = page.getByRole('group', { name: 'Body shop line map' });
        await expect(line.getByRole('button')).toHaveCount(7);
        await expect(line.getByRole('button', { name: /^Framing station:/ })).toHaveAccessibleName('Framing station: stopped by a fault, alarm priority 2, high');
        await expect(page.getByRole('region', { name: 'How a stop spreads' }).getByRole('listitem')).toHaveText([
          'Framing station is stopped by a fault.',
          'Before it, Underbody cell and Body side cell still work while the buffers between fill up.',
          'After it, Respot line, Closures cell and Inline measuring still work through what is already past it.',
        ]);

        // Where the page scrolls as one column, the faceplate sits below the floor: a station picked on the shop's line
        // opens its cell in view.
        const size = page.viewportSize()!;
        await page.setViewportSize({ width: 900, height: 800 });
        await line.getByRole('button', { name: /^Respot line:/ }).click();
        await expect(page.getByRole('region', { name: 'Cell: Respot line' }).getByRole('heading', { level: 2 })).toBeInViewport();
        await page.setViewportSize(size);
        // Under a cell its shop's line stays, to pick the next one.
        await line.getByRole('button', { name: /^Framing station:/ }).click();
        const cell = page.getByRole('region', { name: 'Cell: Framing station' });
        await expect(levels(page).getByRole('button', { name: 'Framing station' })).toHaveAttribute('aria-current', 'page');
        await expect(purpose(page)).toContainText('See one cell from above');
        await expect(cell.getByRole('img', { name: /^Framing station from above\./ })).toHaveAccessibleName(
          'Framing station from above. A: 8 spot welding robots, around the line, no fault. B: Framing gate, on the line, failed: clamp cylinder failure. '
          + 'Guarded by a fence, an interlocked door and a light curtain at the entry; the door is closed.',
        );
        await expect(cell.getByRole('region', { name: 'Readings' })).toContainText('Readings are shown only to a maintenance technician, shift supervisor or plant engineer.');
        const response = cell.getByRole('region', { name: 'Alarm response' });
        const answer = (term: string): Locator => response.getByRole('term').filter({ hasText: new RegExp(`^${term}$`) }).locator('xpath=following-sibling::dd[1]');
        await expect(answer('Alarm')).toContainText('A-0001 · High · 06:12: Framing station stopped: Framing gate, clamp cylinder failure. Unacknowledged.');
        await expect(answer('Likely cause')).toHaveText('Framing gate: clamp cylinder failure, a failure no reading warns of.');
        await expect(answer('If nobody acts')).toHaveText(/Each hour it stands, about 64 bodies are not made here\.$/);
        await expect(answer('Response')).toHaveText('Send a maintenance technician to repair it.');
        await expect(response.getByRole('group', { name: 'Your step here' }).getByRole('button')).toHaveText(['Acknowledge A-0001 at Framing station']);

        // A role that sees signals reads the welders' caps against their band and over the shift so far.
        await actAs(page, 'Ken Ito, plant engineer');
        const reading = cell.getByRole('region', { name: 'Readings' }).getByRole('listitem');
        await expect(reading).toHaveCount(1);
        await expect(reading).toContainText(/^8 spot welding robots: electrode cap face diameter[\d.]+ mm · Normal/);
        await expect(reading).toContainText('Normal band 6 to 7.4 · warning 7.4 · limit 8 mm');
        await expect(cell.getByRole('figure', { name: '8 spot welding robots: electrode cap face diameter this shift' }).getByRole('img'))
          .toHaveAccessibleName(/^Electrode cap face diameter from [\d.]+ mm at 06:00 to [\d.]+ mm at 06:1\d; not yet past its warning level of 7\.4; limit 8 mm\.$/);
        await expect(response.getByRole('group', { name: 'Your step here' })).toHaveCount(0);

        // The administrator sees the cell and its guards, but no readings, alarm, step or shift figure.
        await actAs(page, 'Alex Morgan, administrator');
        await expect(levels(page).getByRole('button')).toHaveCount(3);
        await expect(cell.getByRole('img', { name: /^Framing station from above\./ })).toBeVisible();
        await expect(shopLine.getByRole('heading', { level: 2 })).toContainText('Level 2 · 7 stations');
        await expect(shopLine.getByRole('heading', { level: 2 })).not.toContainText('available');
        await expect(cell.getByRole('region', { name: 'Readings' }).getByRole('listitem')).toHaveCount(0);
        await expect(response).toHaveCount(0);
        await expect(cell.getByRole('button')).toHaveCount(0);

        await actAs(page, 'Luis Romero, operator');
        await levels(page).getByRole('button', { name: 'Plant' }).click();
        await expect(page.getByRole('region', { name: 'Plant floor' })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Cell: Framing station' })).toHaveCount(0);
        await expect(purpose(page)).toContainText('Watch the whole plant on one screen.');
      },
    },
    {
      id: 'plant.line-stops',
      title: 'Once the operator acknowledges the alarm, playing the shift shows the cells before the stopped station blocked and the line after it starved',
      run: async ({ page, expect }) => {
        await nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Framing station' }).click();
        await expect(page.getByRole('status').filter({ hasText: 'Luis Romero acknowledged A-0001' })).toBeVisible();
        await page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: '5 min a second' }).click();
        await page.getByRole('toolbar', { name: 'Shift' }).getByRole('button', { name: 'Play' }).click();
        await expect(station(page, 'Underbody cell')).toHaveAccessibleName('Underbody cell: blocked');
        await expect(station(page, 'Body side cell')).toHaveAccessibleName('Body side cell: blocked');
        await expect(station(page, 'Respot line')).toHaveAccessibleName('Respot line: starved');
        await page.getByRole('toolbar', { name: 'Shift' }).getByRole('button', { name: 'Pause' }).click();
        await expect(station(page, 'Framing station')).toHaveAccessibleName(/^Framing station: (stopped by a fault|locked out|in repair), alarm priority 2, high$/);
      },
    },
    {
      id: 'plant.crew-repairs',
      title: 'The simulated crew sends a technician, locks out, repairs and approves the restart, and the figures count the time lost, in the body shop only',
      run: async ({ page, expect }) => {
        await runUntilNeeded(page);
        await expect(station(page, 'Framing station')).not.toHaveAccessibleName(/stopped|repair|locked|approval|alarm/);
        const lost = figures(page).getByRole('listitem').filter({ hasText: 'Framing station, in repair' });
        await expect(lost).toContainText('25 min');
        await expect(figures(page)).toContainText('1 repair, stop to restart');
        // The press shop only waited on the stopped body shop, so its availability is whole and the body shop's is not.
        await expect(figures(page).getByRole('listitem', { name: /^Press shop: 100% available/ })).toBeVisible();
        await expect(figures(page).getByRole('listitem', { name: /^Body shop: \d{1,2}% available/ })).toBeVisible();
      },
    },
    {
      id: 'plant.wear-warning',
      title: 'A welding robot\'s worn caps pass their warning level: a low alarm, a planned work order and the signal past its warning on the faceplate',
      run: async ({ page, expect }) => {
        await expect(nextStep(page).getByRole('button', { name: 'Acknowledge A-0002 at Respot line' })).toBeVisible();
        const alarm = alarms(page).getByRole('listitem').filter({ hasText: 'A-0002' });
        await expect(alarm).toContainText('Low');
        await expect(alarm).toContainText('Maintenance due soon: 16 spot welding robots, electrode cap face diameter');
        await nextStep(page).getByRole('button', { name: 'Acknowledge A-0002 at Respot line' }).click();
        await actAs(page, 'Dana Brooks, shift supervisor');
        await station(page, 'Respot line').click();
        await expect(panel(page).getByRole('img', { name: /^Electrode cap face diameter [\d.]+ mm: past its warning level; warning at 7\.4, limit 8$/ })).toBeVisible();
        await page.getByRole('tab', { name: 'Work orders' }).click();
        await expect(panel(page).getByRole('listitem', { name: /, Respot line$/ }).first()).toContainText('Planned from a warning');
      },
    },
    {
      id: 'plant.faceplate',
      title: 'A station\'s faceplate names the parts it makes and fits, how each is made and joined, and the robots that make them with their models',
      run: async ({ page, expect }) => {
        const parts = (summary: RegExp): Locator => panel(page).getByRole('region', { name: 'Parts' }).locator('details').filter({ has: page.locator('summary', { hasText: summary }) });
        await station(page, 'Press line A').click();
        await expect(parts(/^Made here \(2\)$/).getByRole('listitem')).toHaveText([
          'Body side outer panel × 2: stamping; fitted at Body side cell', 'Roof panel: stamping; fitted at Framing station',
        ]);

        await station(page, 'Closures cell').click();
        await expect(parts(/^Made here \(4\)$/).getByRole('listitem').filter({ hasText: /^Front door shell/ })).toHaveText('Front door shell × 2: hemming');
        const fitted = parts(/^Fitted here \(7\)$/);
        await fitted.locator('summary').click();
        await expect(fitted.getByRole('listitem').filter({ hasText: /^Hood hinges/ })).toHaveText('Hood hinges, latch and stay: bolted, bought in');
        const facts = (name: string) => panel(page).getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }).locator('xpath=following-sibling::dd[1]');
        await expect(facts('Makes')).toHaveText('Body');
        await expect(facts('Process')).toHaveText('Hemming cell');
        await expect(facts('Robots')).toHaveText('8');
        await expect(panel(page)).toContainText('Roller-hems the door, hood and tailgate skins over their inner panels');
        const machines = panel(page).getByRole('region', { name: 'Machines' });
        await expect(machines.getByRole('heading', { level: 4 })).toHaveText(['4 roller hemming robots', '4 handling robots']);
        const model = machines.getByRole('article').first().getByText(/^Model: /);
        await expect(model).toHaveText('Model: ABB IRB 6700-235/2.65, from ABB IRB 6700 data sheet');
        await expect(model.getByRole('link', { name: 'ABB IRB 6700 data sheet' })).toHaveAttribute('href', /^https:\/\/library\.e\.abb\.com\//);

        await station(page, 'Inline measuring').click();
        await expect(facts('Process')).toHaveText('Inspection cell');
        await expect(facts('Robots')).toHaveText('4');
        await expect(machines.getByRole('heading', { level: 4 })).toHaveText(['4 measuring robots']);
      },
    },
    {
      id: 'plant.every-role',
      title: 'With the crew off, a drilled failure is repaired by acting as each person in turn, from alarm to approved restart',
      run: async (context) => {
        const { page, expect } = context;
        await page.getByRole('button', { name: 'Simulated crew on' }).click();
        await expect(page.getByRole('button', { name: 'Simulated crew off' })).toHaveAttribute('aria-pressed', 'false');
        await actAs(page, 'Ken Ito, plant engineer');
        await page.getByRole('tab', { name: 'Drills' }).click();
        await panel(page).getByRole('combobox', { name: 'Failure to drill' }).selectOption({ label: 'Underbody cell: Underbody fixture, clamp cylinder failure' });
        await panel(page).getByRole('button', { name: 'Start the drill' }).click();
        await expect(station(page, 'Underbody cell')).toHaveAccessibleName('Underbody cell: stopped by a fault, alarm priority 2, high');

        await takeAs(context, /^Acknowledge A-\d+ at Underbody cell: a job for an operator, team leader or shift supervisor/, 'Luis Romero', /^Acknowledge A-\d+ at Underbody cell$/);
        const send = others(page).getByRole('listitem').filter({ hasText: /^Send a technician to Underbody cell/ });
        await send.getByRole('button', { name: /^Act as Priya Nair/ }).click();
        await nextStep(page).getByRole('group', { name: /^Send a technician to Underbody cell/ }).getByRole('button', { name: 'Send Sam Ortiz' }).click();
        await expect(page.getByRole('status').filter({ hasText: 'Priya Nair sent Sam Ortiz' })).toBeVisible();

        await runUntilShown(page, others(page).getByRole('listitem').filter({ hasText: /^Lock out Underbody cell/ }));
        await takeAs(context, /^Lock out Underbody cell: a job for Sam Ortiz/, 'Sam Ortiz', 'Lock out Underbody cell');
        await expect(station(page, 'Underbody cell')).toHaveAccessibleName('Underbody cell: locked out, alarm priority 2, high');
        await nextStep(page).getByRole('button', { name: /^Repair underbody fixture/ }).click();
        await expect(station(page, 'Underbody cell')).toHaveAccessibleName('Underbody cell: in repair, alarm priority 2, high');
        const unlock = nextStep(page).getByRole('button', { name: 'Take the lock off Underbody cell' });
        await runUntilShown(page, unlock);
        await unlock.click();
        await nextStep(page).getByRole('button', { name: 'Test Underbody cell after the repair' }).click();
        await expect(station(page, 'Underbody cell')).toHaveAccessibleName('Underbody cell: waiting for restart approval, alarm priority 2, high');

        await takeAs(context, /^Approve the restart of Underbody cell: a job for a team leader or shift supervisor/, 'Priya Nair', 'Approve the restart of Underbody cell');
        await expect(station(page, 'Underbody cell')).not.toHaveAccessibleName(/stopped|repair|locked|approval|alarm/);
        await page.getByRole('tab', { name: 'Work orders' }).click();
        const order = panel(page).getByRole('listitem').filter({ hasText: 'Underbody cell' }).filter({ hasText: 'clamp cylinder failure' }).first();
        await expect(order.getByRole('list', { name: /steps$/ }).getByRole('listitem')).toHaveText([
          /Reported/, /Technician sent/, /On site/, /Locked out/, /Repaired/, /Lock off/, /Tested/, /Restart approved/,
        ]);
        await expect(order).toContainText('Closed at');
        await page.getByRole('button', { name: 'Simulated crew off' }).click();
      },
    },
    {
      id: 'plant.repair-relay',
      title: 'With the crew off, a drilled repair is taken step by step from its repair level by each person in turn, each step lit in its taker\'s lane and kept in view in a narrow window, the sign-offs ticked and the record naming who did what; the operator and the administrator get no repair level',
      run: async ({ page, expect }) => {
        await page.getByRole('button', { name: 'Simulated crew on' }).click();
        await actAs(page, 'Ken Ito, plant engineer');
        await page.getByRole('tab', { name: 'Drills' }).click();
        const hemming = 'Closures cell: 4 roller hemming robots, hemming roller bearing seized';
        const failure = panel(page).getByRole('combobox', { name: 'Failure to drill' });
        await failure.selectOption({ label: hemming });
        await failure.scrollIntoViewIfNeeded();
        // The engineer reads the failure they picked without opening the list: the face draws it whole, and a press on
        // it reaches the list.
        expect(await pickFace(failure)).toEqual({ text: hemming, cut: false, pressLandsOnList: true });
        await panel(page).getByRole('button', { name: 'Start the drill' }).click();
        await expect(station(page, 'Closures cell')).toHaveAccessibleName(/^Closures cell: stopped by a fault/);

        await actAs(page, 'Priya Nair, team leader');
        await station(page, 'Closures cell').click();
        const repairLevel = levels(page).getByRole('button', { name: /^Repair WO-\d+$/ });
        await repairLevel.click();
        await expect(repairLevel).toHaveAttribute('aria-current', 'page');
        await expect(purpose(page)).toContainText('Follow one work order from its report to its restart');
        const order = (await repairLevel.textContent())!.replace(/^\d*Repair /, '');
        const relay = page.getByRole('list', { name: `Who takes each step of ${order}` });
        const box = (name: string): Locator => relay.getByRole('listitem').filter({ hasText: new RegExp(`^${name}:`) });
        const steps = page.getByRole('region', { name: 'Steps' });
        // A step's row reads its number, or a tick once done, then its name.
        const step = (name: string): Locator => steps.getByRole('listitem').filter({ hasText: new RegExp(`^(\\d|✓)${name} `) });
        await expect(relay.getByRole('listitem')).toHaveText([
          /^Reported: The plant, done by The station/, /^Technician sent: Team leader, under way/, /^On site: Maintenance technician, to come/,
          /^Locked out: Maintenance technician, to come/, /^Repaired: Maintenance technician, to come/, /^Lock off: Maintenance technician, to come/,
          /^Tested: Maintenance technician, to come/, /^Restart approved: Team leader, to come/,
        ]);
        await expect(box('Technician sent')).toHaveAttribute('aria-current', 'step');
        await expect(step('Repaired')).toContainText('Change the hemming roller; hem a test panel and check its edge (20 min).');

        // The step under way has its button on the repair level for the person whose step it is.
        await step('Technician sent').getByRole('button', { name: 'Send Grace Kim' }).click();
        await expect(page.getByRole('status').filter({ hasText: 'Priya Nair sent Grace Kim' })).toBeVisible();
        await expect(box('Technician sent')).toHaveText(/^Technician sent: Team leader, done by Priya Nair/);
        await expect(box('On site')).toHaveAttribute('aria-current', 'step');
        await runUntilShown(page, others(page).getByRole('listitem').filter({ hasText: /^Lock out Closures cell/ }));
        await expect(step('Locked out')).toContainText('Waiting for Grace Kim.');

        // The operator and the administrator see the cell, but no work order level.
        for (const person of ['Maya Chen, operator', 'Alex Morgan, administrator']) {
          await actAs(page, person);
          await expect(levels(page).getByRole('button')).toHaveText([/Plant$/, /Body shop$/, /Closures cell$/]);
          await expect(page.getByRole('region', { name: /^Repair WO-/ })).toHaveCount(0);
          await expect(page.getByRole('region', { name: 'Cell: Closures cell' })).toBeVisible();
        }

        await actAs(page, 'Grace Kim, maintenance technician');
        await expect(repairLevel).toHaveAttribute('aria-current', 'page');
        await step('Locked out').getByRole('button', { name: 'Lock out Closures cell' }).click();
        await expect(page.getByRole('region', { name: 'Locks on the cell' })).toContainText(/Grace Kim's lock and tag, on since \d\d:\d\d/);
        await step('Repaired').getByRole('button', { name: /^Repair 4 roller hemming robots/ }).click();
        const unlock = step('Lock off').getByRole('button', { name: 'Take the lock off Closures cell' });
        await runUntilShown(page, unlock);
        const signOffs = page.getByRole('region', { name: 'Before restart' }).getByRole('listitem');
        await expect(signOffs).toHaveText([
          'Repair done: yes', 'Every lock off the cell: not yet', 'Test cycle run at slow speed: not yet', 'Guard closed: yes', 'No other repair here waiting for its test: yes',
        ]);
        await unlock.click();
        // In a window too narrow for every step the relay scrolls sideways, and the step under way is brought into view.
        const full = page.viewportSize()!;
        try {
          await page.setViewportSize({ width: 1280, height: 800 });
          await step('Tested').getByRole('button', { name: 'Test Closures cell after the repair' }).click();
          await expect(box('Restart approved')).toHaveAttribute('aria-current', 'step');
          await page.getByRole('figure', { name: /^Who takes each step/ }).scrollIntoViewIfNeeded();
          await expect(box('Restart approved')).toBeInViewport({ ratio: 1 });
        } finally {
          await page.setViewportSize(full);
        }

        await actAs(page, 'Dana Brooks, shift supervisor');
        await expect(signOffs).toHaveText([/: yes$/, /: yes$/, /: yes$/, /: yes$/, /: yes$/]);
        await step('Restart approved').getByRole('button', { name: 'Approve the restart of Closures cell' }).click();
        await expect(box('Restart approved')).toHaveText(/^Restart approved: Shift supervisor, done by Dana Brooks/);
        await expect(relay.getByRole('listitem').filter({ hasText: ', under way' })).toHaveCount(0);
        await expect(page.getByRole('region', { name: 'Before restart' })).toContainText(/Restart approved by Dana Brooks at \d\d:\d\d\./);
        const record = page.getByRole('region', { name: 'Record' }).getByRole('listitem');
        await expect(record.filter({ hasText: 'Grace Kim sent.' })).toContainText('Priya Nair');
        await expect(record.last()).toHaveText(/^\d\d:\d\dRestart approved\.Dana Brooks$/);
        await levels(page).getByRole('button', { name: 'Plant' }).click();
        await expect(station(page, 'Closures cell')).not.toHaveAccessibleName(/stopped|repair|locked|approval|alarm/);
        await page.getByRole('button', { name: 'Simulated crew off' }).click();
      },
    },
    {
      id: 'plant.timeline',
      title: 'Under every level the shift timeline lays out each shop\'s stops, the repairs and the alarms against the shift\'s hours; picking a stop or an alarm picks its station, picking a repair opens it, an earlier one at the same station too; the operator gets no repairs lane and the administrator neither repairs nor alarms',
      run: async ({ page, expect }) => {
        const timeline = page.getByRole('region', { name: 'Shift timeline' });
        const lane = (name: string): Locator => timeline.getByRole('group', { name });
        const lanes = async (names: string[]): Promise<void> => {
          await expect(timeline.getByRole('group')).toHaveCount(names.length);
          for (const [index, name] of names.entries()) await expect(timeline.getByRole('group').nth(index)).toHaveAccessibleName(name);
        };
        const shops = ['Press shop', 'Body shop', 'Paint shop', 'Foundry and forge', 'Machining shop', 'Engine and gearbox assembly', 'Module shop', 'General assembly', 'End of line'];
        await lanes([...shops, 'Repairs', 'Alarms']);

        await lane('Body shop').getByRole('button', { name: /^Framing station stopped by a fault, then .*, 06:12 to \d\d:\d\d, \d+ min$/ }).click();
        await expect(station(page, 'Framing station')).toHaveAttribute('aria-pressed', 'true');
        await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Framing station');
        await lane('Alarms').getByRole('button', { name: /^A-0002 at \d\d:\d\d, priority 4, low: Maintenance due soon: 16 spot welding robots/ }).click();
        await expect(station(page, 'Respot line')).toHaveAttribute('aria-pressed', 'true');
        await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Respot line');

        // The closures cell drilled again: its earlier, closed repair opens from the timeline, though the station's
        // repair level would otherwise show the new one that stopped it. Each opens at its top, in view, though the
        // pick was made on the timeline under it.
        await actAs(page, 'Ken Ito, plant engineer');
        await page.getByRole('tab', { name: 'Drills' }).click();
        await panel(page).getByRole('combobox', { name: 'Failure to drill' }).selectOption({ label: 'Closures cell: 4 roller hemming robots, hemming roller bearing seized' });
        await panel(page).getByRole('button', { name: 'Start the drill' }).click();
        await actAs(page, 'Dana Brooks, shift supervisor');
        const closures = lane('Repairs').getByRole('button', { name: /^WO-\d+ at Closures cell, / });
        await expect(closures).toHaveCount(2);
        await expect(closures.first()).toHaveAccessibleName(/: Closed at \d\d:\d\d\.$/);
        for (const index of [0, 1]) {
          const order = (await closures.nth(index).getAttribute('aria-label'))!.split(' ')[0];
          await closures.nth(index).click();
          await expect(levels(page).getByRole('button', { name: `Repair ${order}` })).toHaveAttribute('aria-current', 'page');
          await expect(page.getByRole('region', { name: `Repair ${order} at Closures cell` }).getByRole('heading', { level: 2, name: new RegExp(`^Repair ${order} Level 4 · Closures cell`) })).toBeInViewport();
        }

        await actAs(page, 'Maya Chen, operator');
        await lanes([...shops, 'Alarms']);
        await actAs(page, 'Alex Morgan, administrator');
        await lanes(shops);
        await levels(page).getByRole('button', { name: 'Plant' }).click();
      },
    },
    {
      id: 'plant.safety-cell',
      title: 'Opening a robot cell guard stops it, and it runs again only after close, reset and restart, in that order',
      run: async ({ page, expect }) => {
        await actAs(page, 'Maya Chen, operator');
        await station(page, 'Body side cell').click();
        const controls = panel(page).getByRole('group', { name: 'What you can do at Body side cell' });
        await controls.getByRole('button', { name: 'Open the guard' }).click();
        await expect(station(page, 'Body side cell')).toHaveAccessibleName('Body side cell: in a safety stop, alarm priority 2, high');
        await controls.getByRole('button', { name: 'Restart' }).click();
        await expect(page.getByRole('alert').filter({ hasText: 'Not done: The guard is open: close it, reset at the cell, then restart.' })).toBeVisible();
        await controls.getByRole('button', { name: 'Close the guard' }).click();
        await controls.getByRole('button', { name: 'Reset the safety stop' }).click();
        await expect(page.getByRole('status').filter({ hasText: 'it waits for a restart and does not start by itself' })).toBeVisible();
        await expect(station(page, 'Body side cell')).toHaveAccessibleName('Body side cell: in a safety stop, alarm priority 2, high');
        await controls.getByRole('button', { name: 'Restart' }).click();
        await expect(station(page, 'Body side cell')).not.toHaveAccessibleName(/safety stop|alarm/);
      },
    },
    {
      id: 'plant.quality',
      title: 'The quality inspector reads what the paint scan rejected, and the shift figures show OEE and output against plan',
      run: async ({ page, expect }) => {
        await actAs(page, 'Tomás Silva, quality inspector');
        await page.getByRole('tab', { name: 'Quality' }).click();
        await expect(panel(page).getByRole('listitem').filter({ hasText: /Paint scan rejected Body \d{4}: Dirt or crater in the paint/ }).first()).toBeVisible();
        await expect(figures(page)).toContainText('OEE');
        await expect(figures(page)).toContainText(/Cars made\s*\d+/);
        await expect(figures(page)).toContainText(/planned by now/);
      },
    },
    {
      id: 'plant.two-repairs',
      title: 'With the crew off, two technicians repair one station in turn: a work order whose technician is offered no step names the other technician\'s repair, lock or test it waits for, in the list of work orders and on the repair level, the overview gives the progress of the work order for the fault it names there, with every line whole while a second stop leads it and the station\'s own line and its panel saying just now for a state under a minute old, and names its work order once that fault is repaired, and one approval restarts the station after both tests',
      run: async (context) => {
        const { page, expect } = context;
        await page.getByRole('button', { name: 'Simulated crew on' }).click();
        await actAs(page, 'Ken Ito, plant engineer');
        await page.getByRole('tab', { name: 'Drills' }).click();
        await panel(page).getByRole('combobox', { name: 'Failure to drill' }).selectOption({ label: 'Respot line: 16 spot welding robots, weld gun servo fault' });
        await panel(page).getByRole('button', { name: 'Start the drill' }).click();
        await expect(station(page, 'Respot line')).toHaveAccessibleName(/^Respot line: stopped by a fault/);
        await takeAs(context, /^Acknowledge A-\d+ at Respot line: a job for an operator, team leader or shift supervisor/, 'Luis Romero', /^Acknowledge A-\d+ at Respot line$/);

        // The Respot line now has two repairs open: the cap change its wear warning asked for, and the drilled servo fault.
        await actAs(page, 'Priya Nair, team leader');
        await page.getByRole('tab', { name: 'Work orders' }).click();
        const orderFor = (failure: string): Locator => panel(page).getByRole('listitem', { name: /^WO-\d+, Respot line$/ }).filter({ hasText: failure });
        const idOf = async (order: Locator): Promise<string> => (await order.getAttribute('aria-label'))!.split(',')[0];
        const caps = orderFor('worn electrode caps');
        const servo = orderFor('weld gun servo fault');
        const [capsId, servoId] = [await idOf(caps), await idOf(servo)];
        const stage = (order: Locator, name: string): Locator => order.getByRole('list', { name: /steps$/ }).getByRole('listitem').filter({ hasText: new RegExp(`^${name}$`) });
        const send = (id: string): Locator => nextStep(page).getByRole('group', { name: `Send a technician to Respot line (${id})` });
        await send(capsId).getByRole('button', { name: 'Send Sam Ortiz' }).click();
        await send(servoId).getByRole('button', { name: 'Send Grace Kim' }).click();
        await runUntilShown(page, others(page).getByRole('listitem').filter({ hasText: /^Lock out Respot line: a job for Sam Ortiz/ }));
        await takeAs(context, /^Lock out Respot line: a job for Sam Ortiz/, 'Sam Ortiz', 'Lock out Respot line');
        await takeAs(context, /^Lock out Respot line: a job for Grace Kim/, 'Grace Kim', 'Lock out Respot line');

        // Only one repairs at a time. While Sam changes the caps, the servo order waits for Sam's repair, in the list of
        // work orders and on the repair level of the fault that stopped the station, and Grace is offered no step.
        await actAs(page, 'Sam Ortiz, maintenance technician');
        await nextStep(page).getByRole('button', { name: /^Repair 16 spot welding robots/ }).click();
        await page.getByRole('tab', { name: 'Work orders' }).click();
        const repairWait = new RegExp(`Locked out; waiting for Sam Ortiz's repair \\(${capsId}\\), done at \\d{2}:\\d{2}, before Grace Kim starts the repair\\.`);
        await expect(servo).toContainText(repairWait);
        await expect(others(page).getByRole('listitem').filter({ hasText: /a job for Grace Kim/ })).toHaveCount(0);
        // The Closures cell's drilled fault leads the overview, so the Respot line has a line of its own there, and it
        // carries the servo order's wait for Sam's repair, which wraps onto several rows. Every line under What is going
        // on shows whole, with nothing left to scroll to, here and in a window 1,000 px wide, where they wrap further.
        const respotLine = guidance(page).getByRole('listitem').filter({ hasText: /^Respot line is / });
        await expect(headline(page)).toHaveText(/^Closures cell is stopped by a fault/);
        // The shift has not run on since Sam started, so the repair is under a minute old, and the Respot line's line
        // says so in the words the headline's line uses, with no count of seconds.
        await expect(respotLine).toHaveText(new RegExp(`^Respot line is in repair: weld gun servo fault, just now\\. ${repairWait.source}$`));
        const size = page.viewportSize()!;
        for (const viewport of [size, { width: 1000, height: 800 }]) {
          await page.setViewportSize(viewport);
          await expect.poll(() => guidance(page).evaluate(part => part.scrollHeight - part.clientHeight), { message: `${viewport.width} px window` }).toBe(0);
        }
        await page.setViewportSize(size);
        await station(page, 'Respot line').click();
        // The station's own panel words that age as its line in the overview does.
        await expect(panel(page).getByRole('paragraph').filter({ hasText: /^\s*In repair / })).toHaveText('In repair just now');
        await levels(page).getByRole('button', { name: `Repair ${servoId}` }).click();
        await expect(page.getByRole('region', { name: `Repair ${servoId} at Respot line` }).getByRole('paragraph').first()).toHaveText(repairWait);
        await levels(page).getByRole('button', { name: 'Plant' }).click();
        await page.getByRole('tab', { name: 'Work orders' }).click();

        // With the caps changed and both locks on, the cap order waits for its own technician.
        const unlock = nextStep(page).getByRole('button', { name: 'Take the lock off Respot line' });
        await runUntilShown(page, unlock);
        await page.getByRole('tab', { name: 'Work orders' }).click();
        await expect(caps).toContainText('Repaired; Sam Ortiz takes their lock off next.');
        await expect(stage(caps, 'Lock off')).toHaveAttribute('aria-current', 'step');
        // The Respot line's line names the servo fault, which nobody has started, so the sentence after it is the servo
        // order's. The run stopped as the cap change ended, which is when the station went back to locked out.
        const servoWaits = /^Respot line is locked out: weld gun servo fault, just now\. Grace Kim has locked it out and starts the repair\.$/;
        await expect(respotLine).toHaveText(servoWaits);

        // Sam's lock off and Grace's still on: the cap order waits for Grace's lock before its test, and Sam is offered no step there.
        await unlock.click();
        await expect(page.getByRole('status').filter({ hasText: 'Sam Ortiz took their lock off Respot line.' })).toBeVisible();
        const waiting = `Repaired; waiting for Grace Kim's lock (${servoId}) to come off before Sam Ortiz tests it.`;
        await expect(caps).toContainText(waiting);
        await expect(stage(caps, 'Tested')).toHaveAttribute('aria-current', 'step');
        await expect(respotLine).toHaveText(servoWaits);
        await expect(nextStep(page).getByRole('button', { name: /Respot line/ })).toHaveCount(0);

        await takeAs(context, /^Repair 16 spot welding robots: a job for Grace Kim/, 'Grace Kim', /^Repair 16 spot welding robots/);
        await expect(caps).toContainText(waiting);
        const graceUnlock = nextStep(page).getByRole('button', { name: 'Take the lock off Respot line' });
        await runUntilShown(page, graceUnlock);
        await expect(servo).toContainText('Repaired; Grace Kim takes their lock off next.');
        // With the servo fault repaired the line names no fault, and both work orders are open, so its sentence names the
        // one it is about.
        await expect(respotLine).toHaveText(/^Respot line is locked out, just now\. /);
        await expect(respotLine).toContainText(`. ${capsId}: ${waiting}`);

        // With the fault's own repair done, the station's repair level is the cap order's: Sam took its lock off, and
        // its test is the step lit, waiting for Grace's lock and offered to nobody.
        await station(page, 'Respot line').click();
        await levels(page).getByRole('button', { name: `Repair ${capsId}` }).click();
        await expect(page.getByRole('region', { name: `Repair ${capsId} at Respot line` }).getByRole('paragraph').first()).toHaveText(waiting);
        const relay = page.getByRole('list', { name: `Who takes each step of ${capsId}` });
        await expect(relay.getByRole('listitem').filter({ hasText: /^Lock off:/ })).toHaveText(/^Lock off: Maintenance technician, done by Sam Ortiz/);
        const lit = relay.getByRole('listitem').filter({ hasText: /^Tested:/ });
        await expect(lit).toHaveText(/^Tested: Maintenance technician, waiting/);
        await expect(lit).toHaveAttribute('aria-current', 'step');
        const tested = page.getByRole('region', { name: 'Steps' }).getByRole('listitem').filter({ hasText: /^\dTested / });
        await expect(tested).toContainText('Waiting, then Sam Ortiz');
        await expect(tested).toContainText(waiting);
        await expect(tested.getByRole('button')).toHaveCount(0);
        await levels(page).getByRole('button', { name: 'Plant' }).click();
        await page.getByRole('tab', { name: 'Work orders' }).click();
        await graceUnlock.click();
        await expect(caps).toContainText('Repaired and unlocked; Sam Ortiz tests it next.');
        await expect(stage(caps, 'Tested')).toHaveAttribute('aria-current', 'step');

        // Each tests their own repair. Sam tests first, and the cap order then waits for Grace's test: nobody is offered
        // the approval until both are tested, and one approval restarts the station and closes both work orders.
        await takeAs(context, /^Test Respot line after the repair: a job for Sam Ortiz/, 'Sam Ortiz', 'Test Respot line after the repair');
        const testWait = `Tested; waiting for Grace Kim to test ${servoId} before the restart is approved.`;
        await expect(caps).toContainText(testWait);
        await expect(stage(caps, 'Restart approved')).toHaveAttribute('aria-current', 'step');
        await expect(guidance(page)).toContainText(testWait);
        await expect(others(page).getByRole('listitem').filter({ hasText: /^Approve the restart of Respot line/ })).toHaveCount(0);
        await takeAs(context, /^Test Respot line after the repair: a job for Grace Kim/, 'Grace Kim', 'Test Respot line after the repair');
        await expect(caps).toContainText('Tested; waiting for a team leader or supervisor to approve the restart.');
        await actAs(page, 'Priya Nair, team leader');
        await nextStep(page).getByRole('button', { name: 'Approve the restart of Respot line' }).first().click();
        await expect(page.getByRole('status').filter({ hasText: 'Priya Nair approved the restart of Respot line.' })).toBeVisible();
        await expect(caps).toContainText('Closed at');
        await expect(servo).toContainText('Closed at');
        await expect(station(page, 'Respot line')).not.toHaveAccessibleName(/stopped|repair|locked|approval|alarm/);
        await page.getByRole('button', { name: 'Simulated crew off' }).click();
      },
    },
    {
      id: 'plant.admin',
      title: 'The administrator sees the floor and who may do what, and has no alarms, priorities, figures or machine controls',
      run: async ({ page, expect }) => {
        await actAs(page, 'Alex Morgan, administrator');
        await expect(page.getByRole('tab')).toHaveText(['Station', 'People']);
        await expect(figures(page)).toHaveCount(0);
        await expect(alarms(page)).toHaveCount(0);
        await expect(page.getByRole('list', { name: 'Alarm priorities' })).toHaveCount(0);
        await expect(floor(page).getByRole('button', { name: /alarm priority/ })).toHaveCount(0);
        await page.getByRole('tab', { name: 'Station' }).click();
        await expect(panel(page).getByRole('group', { name: /^What you can do at/ })).toHaveCount(0);
        await page.getByRole('tab', { name: 'People' }).click();
        const table = panel(page).getByRole('table', { name: 'Who may do what' });
        const approveRestart = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Approve a restart after a repair', exact: true }) });
        await expect(approveRestart.getByRole('cell')).toHaveText('Team leader, Shift supervisor');
        await expect(panel(page)).toContainText('Administrator may do none of these.');
        await expect(panel(page)).toContainText('Alex Morgan (you)');
      },
    },
    {
      id: 'plant.switch-in',
      title: 'With the crew on, a technician who comes to the screen while the crew is about to send one is left the work order, and once they hand back the crew sends someone',
      run: async ({ page, expect }) => {
        // A fresh shift, so a technician is free when the framing station fails, as in the steps at its start.
        await actAs(page, 'Luis Romero, operator');
        const shift = page.getByRole('toolbar', { name: 'Shift' });
        await shift.getByRole('button', { name: 'Restart the shift' }).click();
        await runUntilNeeded(page);
        await expect(shift).toContainText('06:12');
        await expect(headline(page)).toHaveText('Framing station is stopped by a fault: clamp cylinder failure.');

        // The crew sends a technician a minute after the fault; the technician who comes to the screen before then keeps
        // the job for as long as they leave it, as they would had they been at the screen from the start.
        await actAs(page, 'Sam Ortiz, maintenance technician');
        const take = nextStep(page).getByRole('button', { name: 'Take WO-0001 at Framing station yourself' });
        await expect(take).toBeVisible();
        await station(page, 'Framing station').click();
        await page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: '5 min a second' }).click();
        await shift.getByRole('button', { name: 'Play' }).click();
        await expect(panel(page)).toContainText(/Stopped by a fault for ([3-9]|\d\d) min/);
        await shift.getByRole('button', { name: 'Pause' }).click();
        await expect(take).toBeVisible();
        await page.getByRole('tab', { name: 'Work orders' }).click();
        const stage = panel(page).getByRole('list', { name: 'WO-0001 steps' }).locator('[aria-current="step"]');
        await expect(stage).toHaveText('Technician sent');

        await actAs(page, 'Ken Ito, plant engineer');
        await shift.getByRole('button', { name: 'Play' }).click();
        await expect(stage).not.toHaveText('Technician sent');
        await shift.getByRole('button', { name: 'Pause' }).click();
      },
    },
    {
      id: 'plant.next-step-whole',
      title: 'A shift supervisor who acknowledges the framing alarm sees its outcome, every technician to send and the run button whole in the next step, in a 1,440 px and a 1,000 px window',
      run: async ({ page, expect }) => {
        // The supervisor's next step then holds a button per technician, the run button and the outcome at once, the
        // tallest next step of the shift's first fault, with the outcome last.
        await actAs(page, 'Dana Brooks, shift supervisor');
        const shift = page.getByRole('toolbar', { name: 'Shift' });
        await shift.getByRole('button', { name: 'Restart the shift' }).click();
        await runUntilNeeded(page);
        await nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Framing station' }).click();
        const outcome = nextStep(page).getByRole('status');
        await expect(outcome).toHaveText('Dana Brooks acknowledged A-0001: Framing station stopped: Framing gate, clamp cylinder failure.');
        const send = nextStep(page).getByRole('group', { name: 'Send a technician to Framing station (WO-0001)' });
        const whole = [
          ...['Sam Ortiz', 'Grace Kim', 'Ravi Menon', 'Eva Lindqvist'].map(name => send.getByRole('button', { name: `Send ${name}` })),
          nextStep(page).getByRole('button', { name: 'Run until something new needs you' }),
          outcome,
        ];
        // Half of a 1,920 px screen as well, where the narrower part wraps the outcome onto more lines.
        const size = page.viewportSize()!;
        for (const viewport of [size, { width: 1000, height: 800 }]) {
          await page.setViewportSize(viewport);
          for (const part of whole) await expect(part, `${viewport.width} px window`).toBeInViewport({ ratio: 1 });
        }
        await page.setViewportSize(size);
      },
    },
    {
      id: 'plant.next-step-limit',
      title: 'With six stations stopped at once, the shift supervisor\'s next step grows to half the window and no further, its steps scrolling to the last one while its heading, the run button and the map stay in view, in a 1,440 px and a 1,000 px window',
      run: async ({ page, expect }) => {
        // Half the window is the most the next step may take, so the map keeps the rest however many steps wait. Six
        // drills leave the supervisor twelve steps, an acknowledgement and a dispatch each, more than half the window holds.
        const shift = page.getByRole('toolbar', { name: 'Shift' });
        await shift.getByRole('button', { name: 'Restart the shift' }).click();
        await page.getByRole('button', { name: 'Simulated crew on' }).click();
        await actAs(page, 'Ken Ito, plant engineer');
        await page.getByRole('tab', { name: 'Drills' }).click();
        for (const failure of [
          'Press line A: Five-press servo tandem line, main drive bearing failure',
          'Press line B: Four-press servo tandem line, hydraulic overload trip',
          'Hot stamping line: Roller hearth furnace, furnace burner trip',
          'Press line C: Four-press servo tandem line, hydraulic overload trip',
          'Underbody cell: 12 spot welding robots, worn electrode caps',
          'Body side cell: 10 spot welding robots, worn electrode caps',
        ]) {
          await panel(page).getByRole('combobox', { name: 'Failure to drill' }).selectOption({ label: failure });
          await panel(page).getByRole('button', { name: 'Start the drill' }).click();
        }
        await actAs(page, 'Dana Brooks, shift supervisor');
        const heading = nextStep(page).getByRole('heading', { level: 2 });
        await expect(heading).toHaveText('Next step · Shift supervisor · 12 waiting');
        const first = nextStep(page).getByRole('button', { name: 'Acknowledge A-0001 at Press line A' });
        const last = nextStep(page).getByRole('group', { name: 'Send a technician to Body side cell (WO-0006)' }).getByRole('button', { name: 'Send Eva Lindqvist' });
        const size = page.viewportSize()!;
        for (const viewport of [size, { width: 1000, height: 800 }]) {
          await page.setViewportSize(viewport);
          const where = `${viewport.width} px window`;
          expect((await nextStep(page).boundingBox())!.height, where).toBeLessThanOrEqual(viewport.height / 2);
          expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), `page height past the ${where}`).toBe(0);
          await expect(page.getByRole('region', { name: 'Plant floor' }), where).toBeInViewport();
          for (const part of [heading, first, nextStep(page).getByRole('button', { name: 'Run until something new needs someone' })]) {
            await expect(part, where).toBeInViewport({ ratio: 1 });
          }
          await expect(last, where).not.toBeInViewport();
          await last.scrollIntoViewIfNeeded();
          await expect(last, where).toBeInViewport({ ratio: 1 });
          await first.scrollIntoViewIfNeeded();
        }
        await page.setViewportSize(size);
        await page.getByRole('button', { name: 'Simulated crew off' }).click();
      },
    },
    {
      id: 'plant.escaped-cars',
      title: 'At the end of a shift the supervisor reads on the overview how many cars left with a defect no check caught, the cars made split by how they left, and the latest of those cars by name as the shift log has it, and the handover counts them',
      run: async ({ page, expect }) => {
        // A fresh shift played to its end with the crew on: the engineer has no step of their own to stop the run for.
        await actAs(page, 'Ken Ito, plant engineer');
        const shift = page.getByRole('toolbar', { name: 'Shift' });
        await shift.getByRole('button', { name: 'Restart the shift' }).click();
        await runUntilShown(page, shift.getByText('14:00', { exact: true }));
        await expect(shift).toContainText('14:00');

        await actAs(page, 'Dana Brooks, shift supervisor');
        await page.getByRole('radio', { name: 'Overview' }).click();
        const overview = page.getByRole('region', { name: 'Plant overview' });
        const quality = overview.getByRole('region', { name: 'Quality' });
        const hero = (await quality.locator('.plant-card-hero').textContent()) ?? '';
        const gone = Number(/^(\d+) cars? left with a defect no check caught$/.exec(hero)?.[1]);
        expect(gone, hero).toBeGreaterThan(0);
        await expect(overview.getByRole('status')).toContainText(`${gone} car${gone === 1 ? '' : 's'} left the plant with a defect no check caught`);
        const made = Number((await overview.getByRole('region', { name: 'Output against plan' }).locator('.plant-card-hero strong').textContent())?.replace(/,/g, ''));
        const split = (await quality.locator('dl > div > dd').allTextContents()).map(text => Number(/^([\d,]+) /.exec(text)![1].replace(/,/g, '')));
        expect(split).toHaveLength(3);
        expect(split[2]).toBe(gone);
        expect(split[0] + split[1] + split[2]).toBe(made);

        // The card's newest car is the shift log's newest car to leave with a defect, at the same time and with the same defects.
        const newest = (await quality.getByRole('list', { name: 'Left with a defect' }).getByRole('listitem').first().textContent()) ?? '';
        const [, car, at, defects] = /^(Car \d{4}) at (\d\d:\d\d)(.+)$/.exec(newest) ?? [];
        expect(car, newest).toBeTruthy();
        await page.getByRole('tab', { name: 'Shift log', exact: true }).click();
        await page.getByRole('radio', { name: 'Quality' }).click();
        await expect(panel(page).getByRole('list', { name: 'Log entries' }).getByRole('listitem').filter({ hasText: 'left the plant' }).first())
          .toHaveText(`${at}${car} left the plant with ${defects}.`);

        await overview.getByRole('region', { name: 'Handover' }).getByRole('button', { name: 'Hand the shift over' }).click();
        await expect(overview.getByRole('region', { name: 'Handover' }).getByRole('list', { name: 'Latest log entries' }).getByRole('listitem').first())
          .toContainText(`; ${gone} car${gone === 1 ? '' : 's'} left the plant with a defect no check caught; `);
      },
    },
  ],
};
