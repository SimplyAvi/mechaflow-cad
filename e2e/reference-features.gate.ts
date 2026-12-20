import { expect, test, type Page } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';
import { openCoordinates, openExactValues } from './journeys/shared';

const commands = (page: Page) => page.getByRole('toolbar', { name: 'CAD commands' });
const command = (page: Page, name: string) => commands(page).getByRole('button', { name, exact: true }).click();
const tree = (page: Page) => page.getByRole('navigation', { name: 'Feature tree' });
/** The option whose text starts like this, once the kernel has listed it. */
async function choose(page: Page, label: string, text: string) {
  const select = page.getByRole('combobox', { name: label, exact: true });
  const option = select.locator('option', { hasText: text }).first();
  await option.waitFor({ state: 'attached' });
  await select.selectOption((await option.getAttribute('value'))!);
}
async function point(page: Page, u: number, v: number) {
  await openCoordinates(page);
  await page.getByLabel('Point U (mm)').fill(String(u));
  await page.getByLabel('Point V (mm)').fill(String(v));
  await page.getByRole('button', { name: 'Add point' }).click();
}

/**
 * The reference features, in the real app with the real kernel: a plane of the user's own with a polygon drawn on it,
 * a pattern, and a thread, kept through a reload.
 */
test('a plane, a polygon pocket, a pattern and a thread are built, saved and reopened', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New part');
    await command(page, 'Rectangle');
    await page.getByRole('button', { name: 'XY', exact: true }).click();
    await point(page, 0, 0);
    await point(page, 80, 40);
    await command(page, 'Finish sketch');
    await command(page, 'Extrude');
    await page.getByLabel('Extrusion depth (mm)').fill('10');
    await page.getByRole('button', { name: 'Create extrusion' }).click();

    await command(page, 'Hole');
    await choose(page, 'Start face', 'Top face');
    await openExactValues(page);
    await page.getByLabel('Center X (mm)').fill('12');
    await page.getByLabel('Center Y (mm)').fill('12');
    await page.getByRole('textbox', { name: 'Diameter (mm)', exact: true }).fill('4.2');
    await page.getByRole('button', { name: 'Create hole' }).click();
    await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();

    await command(page, 'Linear pattern');
    await page.getByLabel('Spacing (mm)').fill('28');
    await page.getByLabel('Copies in all').fill('3');
    await page.getByRole('button', { name: 'Create pattern' }).click();
    await expect(tree(page).getByRole('button', { name: /Linear pattern 1\s*,\s*3 copies/ })).toBeVisible();

    await command(page, 'Thread');
    await choose(page, 'Hole or shaft', 'Hole 1 wall');
    await expect(page.getByLabel('Thread size')).toHaveValue('M5x0.8');
    await page.getByRole('button', { name: 'Add thread' }).click();
    await expect(tree(page).getByRole('button', { name: /Thread 1\s*,\s*M5x0\.8/ })).toBeVisible();

    await command(page, 'Datum plane');
    await choose(page, 'From', 'Top face');
    await page.getByRole('textbox', { name: 'Offset (mm)', exact: true }).fill('5');
    await page.getByRole('button', { name: 'Create plane' }).click();
    await page.getByRole('button', { name: 'Sketch on this plane' }).click();
    await expect(page.getByRole('heading', { name: 'Sketch on Plane 1' })).toBeVisible();
    await commands(page).getByRole('button', { name: 'Polygon', exact: true }).click();
    await point(page, 40, 28);
    await point(page, 48, 28);
    await command(page, 'Finish sketch');
    await page.getByRole('button', { name: 'Cut…' }).click();
    // The pocket reaches 3 mm into a solid 5 mm below the plane.
    await page.getByRole('radio', { name: 'To a depth' }).check();
    await expect(page.getByRole('checkbox', { name: 'Cut the other way' })).toBeChecked();
    await page.getByRole('textbox', { name: 'Depth (mm)', exact: true }).fill('8');
    await page.getByRole('button', { name: 'Create cut' }).click();
    await expect(tree(page).getByRole('button', { name: /^Cut 1/ })).toBeVisible();

    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Part 1');
    await page.reload();
    await page.getByRole('button', { name: 'Open…' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Part 1/ }).first().click();
    for (const row of [/Linear pattern 1\s*,\s*3 copies/, /Thread 1\s*,\s*M5x0\.8/, /Plane 1\s*,\s*Offset 5 mm/, /^Cut 1/]) {
      await expect(tree(page).getByRole('button', { name: row })).toBeVisible();
    }
    // The document bar keeps one row with a part open, at common desktop widths and either side of its tighter spacing.
    for (const width of [1440, 1366, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const rows = await commands(page).locator('.bar-group').evaluateAll(groups => new Set(groups.map(group => Math.round(group.getBoundingClientRect().top))).size);
      expect(rows, `document bar rows at ${width} px`).toBe(1);
    }
    // Every command of the part fits on one row of the ribbon at the narrowest desktop width.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = await commands(page).locator('.ribbon-group').evaluateAll(groups => new Set(groups.map(group => Math.round(group.getBoundingClientRect().bottom))).size);
    expect(tops).toBe(1);
  } finally {
    await stop();
  }
});

/**
 * Standard screws in the real app: a hole takes its size from a screw and says whether that screw would shear off,
 * a change of size changes both, and a screw is modeled as its own part and kept through a reload.
 */
test('a hole is made for a standard screw, its shear follows the size, and a screw is its own part', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New part');
    await command(page, 'Rectangle');
    await page.getByRole('button', { name: 'XY', exact: true }).click();
    await point(page, 0, 0);
    await point(page, 40, 30);
    await command(page, 'Finish sketch');
    await command(page, 'Extrude');
    await page.getByLabel('Extrusion depth (mm)').fill('10');
    await page.getByRole('button', { name: 'Create extrusion' }).click();

    await command(page, 'Hole');
    await choose(page, 'Start face', 'Top face');
    await openExactValues(page);
    const diameter = page.getByRole('textbox', { name: 'Diameter (mm)', exact: true });
    const size = page.getByRole('combobox', { name: 'Screw size', exact: true });
    await size.selectOption('M5');
    await expect(diameter).toHaveValue('5.5');
    await expect(page.getByRole('combobox', { name: 'Screw', exact: true })).toHaveValue('socket-head');
    await page.getByText('Will the screw shear off?').click();
    await page.getByRole('textbox', { name: 'Load across the screw (N)' }).fill('5000');
    // The planes that cut the screw are the walls the hole drills, so it is not judged until the hole is made.
    await expect(page.getByText(/The planes are counted once the hole is made/)).toBeVisible();
    await page.getByRole('button', { name: 'Create hole' }).click();
    const hole = tree(page).getByRole('button', { name: /^Hole 1/ });
    await hole.dblclick();
    await expect(page.getByRole('combobox', { name: 'Shear planes' }).locator('option').first()).toHaveText('As drawn (1)');
    await expect(page.getByText(/inside the safety factor/)).toBeVisible();
    await size.selectOption('M8');
    await expect(diameter).toHaveValue('9');
    await expect(page.getByText(/The screw will not shear off/)).toBeVisible();
    await page.getByRole('button', { name: 'Apply', exact: true }).click();

    const tab = (name: string) => commands(page).getByRole('tab', { name, exact: true }).click();
    await tab('Analyze');
    const checks = commands(page).getByRole('button', { name: /^Checks/ });
    await checks.click();
    await expect(page.getByRole('region', { name: 'Checks', exact: true })).toContainText('M8 socket head cap screw, class 8.8');
    await checks.click();
    await tab('Features');

    await command(page, 'New screw');
    await page.getByRole('combobox', { name: 'Screw size', exact: true }).selectOption('M6');
    await page.getByRole('combobox', { name: 'Screw length', exact: true }).selectOption('30');
    await page.getByRole('button', { name: 'Apply' }).click();
    const screw = /M6 × 30 socket head cap screw, class 8\.8/;
    await expect(tree(page).getByRole('button', { name: screw })).toBeVisible();
    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved M6 × 30');
    await page.reload();
    await page.getByRole('button', { name: 'Open…' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /M6 × 30/ }).first().click();
    await expect(tree(page).getByRole('button', { name: screw })).toBeVisible();
  } finally {
    await stop();
  }
});

test('joined holes made for different screws are noted, and the matching size is one review', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    const title = page.getByRole('textbox', { name: 'Document name' });
    /** A 40 by 30 plate with a hole through its middle for a screw, saved as `name`. */
    const plate = async (name: string, size: string, made: 'holeMm' | 'tapMm') => {
      await command(page, 'New part');
      await title.fill(name);
      await title.press('Enter');
      await command(page, 'Rectangle');
      await page.getByRole('button', { name: 'XY', exact: true }).click();
      await point(page, 0, 0);
      await point(page, 40, 30);
      await command(page, 'Finish sketch');
      await command(page, 'Extrude');
      await page.getByLabel('Extrusion depth (mm)').fill('5');
      await page.getByRole('button', { name: 'Create extrusion' }).click();
      await command(page, 'Hole');
      await choose(page, 'Start face', 'Top face');
      await openExactValues(page);
      await page.getByRole('combobox', { name: 'Screw size', exact: true }).selectOption(size);
      await page.getByRole('combobox', { name: 'Hole type', exact: true }).selectOption(made);
      await page.getByRole('button', { name: 'Create hole' }).click();
      await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();
      await command(page, 'Save');
      await expect(page.getByRole('contentinfo')).toContainText(`Saved ${name}`);
    };
    await plate('Base plate', 'M4', 'tapMm');
    await plate('Top plate', 'M5', 'holeMm');

    await command(page, 'New assembly');
    for (const name of ['Base plate', 'Top plate']) {
      await command(page, 'Insert component');
      await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
    }
    await command(page, 'Mate');
    const mate = page.getByRole('region', { name: 'New mate' });
    await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: 'Base plate' });
    await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
    await mate.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: 'Top plate' });
    await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
    await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
    await mate.getByRole('button', { name: 'Create mate' }).click();

    // Said at the join, and on the mate, and never in the way of anything.
    const mismatch = "M4 threaded hole in Base plate and M5 clearance hole in Top plate: these don't take the same bolt.";
    await expect(page.getByRole('contentinfo')).toContainText(`Mate added. Note: ${mismatch}`);
    const selected = page.getByRole('region', { name: 'Selected mate' });
    await expect(selected).toContainText(mismatch);
    await selected.getByRole('button', { name: 'Review: make the Base plate hole an M5 threaded hole (Ø4.2 mm)' }).click();
    const change = page.getByRole('article', { name: 'Make the Base plate hole an M5 threaded hole (Ø4.2 mm)' });
    await change.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(selected).not.toContainText(mismatch);
  } finally {
    await stop();
  }
});

/**
 * A counterbored plate on a plain one: the panel says what the counterbore measures and where from, Add fasteners sinks
 * the screw with no washer, and Checks passes it. An inch hex bolt brings its own grades.
 */
test('a counterbored hole takes its screw sunk with no washer, and countersunk and inch screws are offered', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    const title = page.getByRole('textbox', { name: 'Document name' });
    const size = page.getByRole('combobox', { name: 'Screw size', exact: true });
    const holeType = page.getByRole('combobox', { name: 'Hole type', exact: true });
    const screw = page.getByRole('combobox', { name: 'Screw', exact: true });
    const plate = async (name: string) => {
      await command(page, 'New part');
      await title.fill(name);
      await title.press('Enter');
      await command(page, 'Rectangle');
      await page.getByRole('button', { name: 'XY', exact: true }).click();
      await point(page, 0, 0);
      await point(page, 40, 30);
      await command(page, 'Finish sketch');
      await command(page, 'Extrude');
      await page.getByLabel('Extrusion depth (mm)').fill('10');
      await page.getByRole('button', { name: 'Create extrusion' }).click();
      await command(page, 'Hole');
      await choose(page, 'Start face', 'Top face');
      await openExactValues(page);
    };
    const made = async (name: string) => {
      await page.getByRole('button', { name: 'Create hole' }).click();
      await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();
      await command(page, 'Save');
      await expect(page.getByRole('contentinfo')).toContainText(`Saved ${name}`);
    };
    await plate('Base plate');
    await size.selectOption('M5');
    await made('Base plate');

    await plate('Top plate');
    // Chosen before any screw: the hole takes the socket head nearest the diameter shown.
    await holeType.selectOption('counterbore');
    await expect(screw).toHaveValue('socket-head');
    await size.selectOption('M5');
    await expect(page.getByText(/Counterbore 10 mm across and 5\.4 mm deep.*DIN 974-1/)).toBeVisible();
    // A countersunk screw brings its countersink, and a plain hole says its head would stand proud.
    await screw.selectOption('countersunk');
    await expect(holeType).toHaveValue('countersink');
    await expect(page.getByText(/Countersink 11\.2 mm across at 90°/)).toBeVisible();
    await holeType.selectOption('holeMm');
    await expect(page.getByText(/the head stands proud/)).toBeVisible();
    await size.selectOption('1/4-20 UNC');
    await screw.selectOption('hex');
    await expect(page.getByRole('combobox', { name: 'Strength grade' }).locator('option')).toHaveText(['Grade 5', 'Grade 2', 'Grade 8', '18-8']);
    await screw.selectOption('socket-head');
    await size.selectOption('M5');
    await holeType.selectOption('counterbore');
    await made('Top plate');

    await command(page, 'New assembly');
    for (const name of ['Base plate', 'Top plate']) {
      await command(page, 'Insert component');
      await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
    }
    await command(page, 'Mate');
    const mate = page.getByRole('region', { name: 'New mate' });
    await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: 'Base plate' });
    await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
    await mate.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: 'Top plate' });
    await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
    await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
    await mate.getByRole('button', { name: 'Create mate' }).click();

    await page.getByRole('button', { name: 'Add fasteners' }).click();
    const screws = page.getByRole('article', { name: /^1 × M5 × \d+ screw$/ });
    await expect(screws).toContainText('Its head sits in the counterbore in Top plate, so there is no washer under it.');
    for (const name of [/^1 × M5 × \d+ screw$/, '1 × M5 nut']) await page.getByRole('article', { name }).getByRole('button', { name: 'Accept', exact: true }).click();
    await commands(page).getByRole('tab', { name: 'Analyze', exact: true }).click();
    await commands(page).getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks).toContainText('the standard size for M5');
    await page.screenshot({ path: testInfo.outputPath('counterbored-joint.png') });
  } finally {
    await stop();
  }
});

/**
 * A shaft in the real app: a standard key and a standard retaining ring are sized by the shaft's diameter, each says
 * whether it takes its load, both follow a change of diameter, and they are kept through a reload.
 */
test('a shaft takes a standard keyway and ring groove, checked and kept through a reload', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New shaft');
    await expect(tree(page).getByRole('button', { name: /^Extrude/ })).toBeVisible();

    await command(page, 'Keyway');
    await choose(page, 'Shaft or bore', 'Shaft ⌀ 20 mm');
    const length = page.getByRole('combobox', { name: 'Key length (mm)', exact: true });
    await expect(length).toHaveValue('28');
    await expect(page.getByText(/6 × 6 × 28 parallel key, DIN 6885 form A/)).toBeVisible();
    await page.getByText('Will the key shear?').click();
    await page.getByRole('textbox', { name: 'Torque through the key (N·m)' }).fill('300');
    await expect(page.getByRole('status').filter({ hasText: /^Fail\. The key fails/ })).toBeVisible();
    await page.getByRole('textbox', { name: 'Torque through the key (N·m)' }).fill('40');
    await expect(page.getByRole('status').filter({ hasText: /^Pass\. The key holds.*The hub is not checked/ })).toBeVisible();
    await page.getByRole('button', { name: 'Cut keyway' }).click();
    await expect(tree(page).getByRole('button', { name: /^Keyway 1/ })).toBeVisible();

    await command(page, 'Ring groove');
    await choose(page, 'Shaft or bore', 'Shaft ⌀ 20 mm');
    await expect(page.getByText(/DIN 471 - 20 × 1\.2 retaining ring: groove ⌀ 19 mm, 1\.3 mm wide/)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'From the end (mm)' })).toHaveValue('1.5');
    await page.getByRole('checkbox', { name: 'Start from the other end' }).check();
    await page.getByText('Will the ring hold?').click();
    await page.getByRole('textbox', { name: 'Axial load on the ring (N)' }).fill('2000');
    await expect(page.getByRole('status').filter({ hasText: /^Pass\. The ring holds/ })).toBeVisible();
    await page.getByRole('button', { name: 'Cut groove' }).click();
    await expect(tree(page).getByRole('button', { name: /^Ring groove 1/ })).toBeVisible();

    // The tab's name carries the count of what is to fix.
    const tab = (name: string) => commands(page).getByRole('tab', { name: new RegExp(`^${name}`) }).click();
    const checks = commands(page).getByRole('button', { name: /^Checks/ });
    const panel = page.getByRole('region', { name: 'Checks', exact: true });
    await tab('Analyze');
    await checks.click();
    await expect(panel).toContainText('6 × 6 × 28 parallel key, DIN 6885 form A');
    await expect(panel).toContainText('DIN 471 - 20 × 1.2 retaining ring');
    await checks.click();
    await tab('Features');

    // A wider shaft has no key or ring of the old sizes: both follow it.
    await tree(page).getByRole('button', { name: /^Sketch/ }).dblclick();
    await page.getByRole('button', { name: 'Diameter 20 mm · Circle 1', exact: true }).click();
    await page.getByRole('textbox', { name: /^Diameter/ }).fill('30');
    await page.getByRole('button', { name: 'Apply dimension' }).click();
    await command(page, 'Finish sketch');
    await tab('Analyze');
    await checks.click();
    await expect(panel).toContainText('8 × 7 × 28 parallel key, DIN 6885 form A');
    await expect(panel).toContainText('DIN 471 - 30 × 1.5 retaining ring');
    // The margin that suited the 20 mm ring is too small for the 30 mm one.
    await expect(panel).toContainText('The groove is 1.5 mm from the end: DIN 471 asks for at least 2.1 mm.');
    await checks.click();

    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Shaft 1');
    await page.reload();
    await page.getByRole('button', { name: 'Open…' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Shaft 1/ }).first().click();
    for (const row of [/^Keyway 1/, /^Ring groove 1/]) await expect(tree(page).getByRole('button', { name: row })).toBeVisible();
    // The ribbon still fits on one row at the narrowest desktop width.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = await commands(page).locator('.ribbon-group').evaluateAll(groups => new Set(groups.map(group => Math.round(group.getBoundingClientRect().bottom))).size);
    expect(tops).toBe(1);
  } finally {
    await stop();
  }
});

/**
 * Standard pins in the real app: two plates holed for a clevis pin, the pin placed through them and judged for shear,
 * its size changed in one review, and a dowel pin modeled as its own part and kept through a reload.
 */
test('a clevis pin joins two plates, says whether it shears, changes size in one review, and a pin is its own part', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    const title = page.getByRole('textbox', { name: 'Document name' });
    /** A 40 by 30 plate, 5 thick, with a hole through its middle for a 6 mm clevis pin. */
    const plate = async (name: string) => {
      await command(page, 'New part');
      await title.fill(name);
      await title.press('Enter');
      await command(page, 'Rectangle');
      await page.getByRole('button', { name: 'XY', exact: true }).click();
      await point(page, 0, 0);
      await point(page, 40, 30);
      await command(page, 'Finish sketch');
      await command(page, 'Extrude');
      await page.getByLabel('Extrusion depth (mm)').fill('5');
      await page.getByRole('button', { name: 'Create extrusion' }).click();
      await command(page, 'Hole');
      await choose(page, 'Start face', 'Top face');
      await openExactValues(page);
      await page.getByRole('combobox', { name: 'Hole type', exact: true }).selectOption('pin');
      await page.getByRole('combobox', { name: 'Pin', exact: true }).selectOption('clevis');
      await page.getByRole('combobox', { name: 'Pin size', exact: true }).selectOption('6');
      await expect(page.getByRole('textbox', { name: 'Diameter (mm)', exact: true })).toHaveValue('6');
      await page.getByRole('button', { name: 'Create hole' }).click();
      await expect(tree(page).getByRole('button', { name: /^Hole 1/ })).toBeVisible();
      await command(page, 'Save');
      await expect(page.getByRole('contentinfo')).toContainText(`Saved ${name}`);
    };
    await plate('Base plate');
    await plate('Top plate');

    await command(page, 'New assembly');
    for (const name of ['Base plate', 'Top plate']) {
      await command(page, 'Insert component');
      await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
    }
    await command(page, 'Mate');
    const mate = page.getByRole('region', { name: 'New mate' });
    await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: 'Base plate' });
    await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
    await mate.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: 'Top plate' });
    await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
    await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
    await mate.getByRole('button', { name: 'Create mate' }).click();

    await command(page, 'Add fasteners');
    const placing = page.getByRole('article', { name: /clevis pin/ });
    await placing.getByRole('button', { name: 'Accept', exact: true }).click();
    const pin = /Ø6 × \d+ clevis pin, unhardened steel/;
    await expect(tree(page).getByRole('button', { name: pin }).first()).toBeVisible();

    await tree(page).getByRole('button', { name: pin }).first().click();
    await command(page, 'Standard parts');
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await library.getByRole('button', { name: 'Check', exact: true }).click();
    const load = page.getByRole('textbox', { name: /Shear load/ });
    await load.fill('8000');
    await load.press('Enter');
    // The pin's own figures sit under the one load form.
    await expect(library).toContainText('short by 43%');
    await expect(load).toHaveCount(1);
    await page.getByRole('combobox', { name: 'Planes cutting the pin' }).selectOption('2');
    await expect(library).toContainText('uses 88%');
    await expect(library).toContainText('Set to 2 shear planes; the joint shows 1.');
    await expect(load).toHaveCount(1);
    await page.getByRole('combobox', { name: 'Planes cutting the pin' }).selectOption('');
    await page.getByRole('combobox', { name: 'Pin size', exact: true }).selectOption('8');
    await page.getByRole('button', { name: 'Review the change' }).click();
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(tree(page).getByRole('button', { name: /Ø8 × \d+ clevis pin/ }).first()).toBeVisible();
    await commands(page).getByRole('tab', { name: /^Analyze/ }).click();
    await commands(page).getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks).toContainText('Ø8 × 16 clevis pin, unhardened steel (pin joint)');
    await commands(page).getByRole('button', { name: /^Checks/ }).click();

    await command(page, 'New pin');
    await page.getByRole('combobox', { name: 'Pin size', exact: true }).selectOption('8');
    await page.getByRole('combobox', { name: 'Pin length', exact: true }).selectOption('30');
    await page.getByRole('button', { name: 'Apply' }).click();
    const made = /Ø8 × 30 hardened dowel pin/;
    await expect(tree(page).getByRole('button', { name: made })).toBeVisible();
    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Ø8 × 30');
    // Hold the kernel back, so the reopened pin is seen while it is still being built: building, not hidden.
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*.wasm', async route => { await held; await route.continue(); });
    await page.reload();
    await page.getByRole('button', { name: 'Open…' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Ø8 × 30/ }).first().click();
    await expect(tree(page).getByRole('button', { name: made })).toBeVisible();
    await expect(page.getByText('Building the solid…')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Everything is hidden' })).toHaveCount(0);
    release();
    await expect(page.getByText('Building the solid…')).toHaveCount(0);
  } finally {
    await stop();
  }
});

/**
 * Bearing seats in the real app: a journal on a shaft with its load check, a bore in a housing, both sized by the
 * bearing they name, and the offer that makes the seat follow when a different bearing is joined to it.
 */
test('a bearing seat is sized by its bearing and follows the bearing joined to it', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(20_000);
    await page.goto(workspacePath);
    await command(page, 'New shaft');
    await expect(tree(page).getByRole('button', { name: /^Extrude/ })).toBeVisible();
    await command(page, 'Bearing seat');
    const bearing = page.getByRole('combobox', { name: 'Bearing', exact: true });
    await expect(bearing).toHaveValue('608');
    await choose(page, 'Where it goes', 'Shaft ⌀ 20 mm');
    await expect(page.getByText(/Journal ⌀ 8 mm js5 \(±3 µm\), 7 mm long, stopped by a shoulder up to ⌀ 10\.5 mm/)).toBeVisible();
    await page.getByText('Will it hold?').click();
    await page.getByRole('textbox', { name: 'Radial load (N)' }).fill('400');
    await page.getByRole('textbox', { name: 'Axial load on the shoulder (N)' }).fill('600');
    await expect(page.getByRole('status').filter({ hasText: /^Fail\. The bearing or its seat fails: bearing axial load/ })).toBeVisible();
    await page.getByRole('textbox', { name: 'Axial load on the shoulder (N)' }).fill('150');
    await expect(page.getByRole('status').filter({ hasText: /^Pass\. The bearing and its seat hold.*one way only/ })).toBeVisible();
    await page.getByRole('button', { name: 'Cut seat' }).click();
    const seat = tree(page).getByRole('button', { name: /^Bearing seat 1/ });
    await expect(seat).toHaveAccessibleName(/608/);
    // A different bearing is one change of the seat.
    await seat.dblclick();
    await bearing.selectOption('6000');
    await expect(page.getByText(/Journal ⌀ 10 mm js5/)).toBeVisible();
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(seat).toHaveAccessibleName(/6000/);
    // The ribbon still fits on one row at the narrowest desktop width.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = await commands(page).locator('.ribbon-group').evaluateAll(groups => new Set(groups.map(group => Math.round(group.getBoundingClientRect().bottom))).size);
    expect(tops).toBe(1);
    await page.setViewportSize({ width: 1440, height: 900 });

    const title = page.getByRole('textbox', { name: 'Document name' });
    await command(page, 'New part');
    await title.fill('Housing');
    await title.press('Enter');
    await command(page, 'Rectangle');
    await page.getByRole('button', { name: 'XY', exact: true }).click();
    await point(page, 0, 0);
    await point(page, 40, 40);
    await command(page, 'Finish sketch');
    await command(page, 'Extrude');
    await page.getByLabel('Extrusion depth (mm)').fill('12');
    await page.getByRole('button', { name: 'Create extrusion' }).click();
    await command(page, 'Bearing seat');
    await choose(page, 'Where it goes', 'Top face');
    await expect(page.getByText(/Bore ⌀ 22 mm H7 \(\+21 \/ 0 µm\), 7 mm deep, on a shoulder with a ⌀ 20 mm bore/)).toBeVisible();
    // One press opens the load, even in a short window where the buttons lie over most of the question.
    await page.setViewportSize({ width: 1440, height: 700 });
    const peek = await page.getByText('Will it hold?').evaluate(node => {
      const form = node.closest('form')!, foot = form.querySelector('.panel-actions')!, shown = 10;
      form.parentElement!.scrollTop += node.getBoundingClientRect().top + shown - foot.getBoundingClientRect().top;
      const { left, top } = node.getBoundingClientRect();
      return { x: left + 20, y: top + shown / 2, shown: foot.getBoundingClientRect().top - top };
    });
    expect(Math.abs(peek.shown - 10)).toBeLessThan(2);
    await page.mouse.move(peek.x, peek.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByRole('textbox', { name: 'Radial load (N)' })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    // The verdict is read where it appears: nothing lies over it, nor over the load being typed.
    await page.getByRole('textbox', { name: 'Radial load (N)' }).fill('400');
    const axial = page.getByRole('textbox', { name: 'Axial load on the shoulder (N)' });
    await axial.fill('150');
    // A new part has no material yet, which the verdict says.
    const verdict = page.getByRole('status').filter({ hasText: /^Not checked\. This part has no yield strength/ });
    for (const shown of [verdict, axial]) {
      await expect(shown).toBeInViewport({ ratio: 1 });
      // Asked again if need be: the verdict goes for a moment while the kernel builds the load just typed.
      await expect.poll(() => shown.evaluate(node => {
        const box = node.getBoundingClientRect();
        return [box.top + 2, box.bottom - 2].every(y => node.contains(document.elementFromPoint(box.left + box.width / 2, y)));
      })).toBe(true);
    }
    await page.screenshot({ path: testInfo.outputPath('bearing-seat-panel.png') });
    await page.getByRole('button', { name: 'Cut seat' }).click();
    await expect(tree(page).getByRole('button', { name: /^Bearing seat 1/ })).toBeVisible();
    await command(page, 'Save');
    await expect(page.getByRole('contentinfo')).toContainText('Saved Housing');

    // A bigger bearing joined to the seat is noted, and the seat follows it in one review.
    await command(page, 'New assembly');
    await command(page, 'Insert component');
    await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: /^Housing/ }).click();
    await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
    await page.getByRole('button', { name: 'Standard parts', exact: true }).click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('6000');
    await parts.getByRole('option', { name: /6000ZZ/ }).first().click();
    await parts.getByRole('button', { name: 'Insert', exact: true }).click();
    await page.getByRole('region', { name: /^Placing / }).getByRole('button', { name: 'Place', exact: true }).click();
    await parts.getByRole('button', { name: 'Close standard parts' }).click();
    await command(page, 'Mate');
    const mate = page.getByRole('region', { name: 'New mate' });
    await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: 'Housing' });
    await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
    await expect(mate.getByRole('combobox', { name: 'Moving component' }).locator('option:checked')).toContainText('6000ZZ');
    await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
    await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
    await mate.getByRole('button', { name: 'Create mate' }).click();
    const mismatch = 'Housing has a 608 seat (8 × 22 × 7 mm) and is joined to a 6000ZZ bearing (10 × 26 × 8 mm).';
    const selected = page.getByRole('region', { name: 'Selected mate' });
    await expect(selected).toContainText(mismatch);
    await selected.getByRole('button', { name: 'Review: make the Housing seat for the 6000 bearing' }).click();
    const change = page.getByRole('article', { name: 'Make the Housing seat for the 6000 bearing' });
    await change.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(selected).not.toContainText(mismatch);
  } finally {
    await stop();
  }
});
