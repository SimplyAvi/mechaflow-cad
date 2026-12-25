/* Episode 2, Prove: study the plate, decide how to make it, check and draw it, assemble the arm,
 * pick standard parts. */
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { StepContext } from '../gate/types';
import { assemblySummary, component, documentCommand, featureTree, nodePanel, openCoordinates, openExactValues, placeInHand, ribbonTab, saveDocumentNamed, showTab, systemTree, treeNode, viewCommand } from '../journeys/shared';
import { assembly } from './design';
import { beat, outputDirectory, recording, rest, said, scrollThrough, type, type Actions } from './film';
import { quicken } from './pointer';
import { armPlanSize } from './plan';

/** Accepts every suggestion waiting in the queue, top one first. */
const acceptAll = async (page: Page): Promise<void> => {
  const waiting = page.getByRole('complementary', { name: 'Proposals' }).getByRole('button', { name: 'Accept', exact: true });
  await waiting.first().waitFor();
  for (let left = 12; left > 0; left--) {
    const open = waiting.and(page.locator(':enabled'));
    if (!await open.count()) return;
    await beat(page, 1200);
    await open.first().click();
    await page.waitForTimeout(300);
  }
};

const openNode = async (page: Page, name: string): Promise<void> => {
  await (await treeNode(page, name)).click();
  await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
  await page.getByRole('region', { name: 'Active document' }).getByText('Isolated part').waitFor();
};

const backToDesign = (page: Page) => page.getByRole('button', { name: 'Back to design', exact: true }).click();

/** Saves, then takes the pointer off the Save button so its tooltip does not stay over the picture. */
const savedNamed = async (context: StepContext, name: string): Promise<void> => {
  await saveDocumentNamed(context, name);
  await rest(context.page);
};

/** A hole through a face of the part on screen, at a point on that face, made once the part's tree lists it. */
const drill = async (page: Page, face: string, x: number, y: number, diameter: number): Promise<void> => {
  // Not the footer's Hole made: after the first hole it already says so while the next is still being checked, and a
  // save meanwhile changes the part, so the app refuses that hole and the part is kept without it.
  const holes = (await featureTree(page)).getByRole('button', { name: /^Hole \d+\b/ });
  const made = await holes.count();
  await documentCommand(page, 'Hole').click();
  await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: face });
  await openExactValues(page);
  await type(page.getByRole('textbox', { name: /Center X/ }), String(x));
  // The second figure is named for the face: up the front of a part it is Z, across its top Y.
  await type(page.getByRole('textbox', { name: /Center [YZ]/ }), String(y));
  await type(page.getByRole('textbox', { name: /Diameter/ }), String(diameter));
  await page.getByRole('button', { name: 'Create hole' }).click();
  await expect(holes).toHaveCount(made + 1);
};

/** Models a plastic bar in an empty node of the tree, with the pivot holes it turns about, and comes back to the design. How it is
 * made is left open: it has not been analyzed. */
const modelBar = async (context: StepContext, name: string, [length, width, depth]: [number, number, number], holes: [string, number, number][] = []) => {
  const { page } = context;
  await openNode(page, name);
  await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
  await documentCommand(page, 'New sketch').click();
  await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
  for (const [u, v] of [[0, 0], [length, 0], [length, width], [0, width]]) {
    await openCoordinates(page);
    await page.getByRole('textbox', { name: /Point U/ }).fill(String(u));
    await page.getByRole('textbox', { name: /Point V/ }).fill(String(v));
    await page.getByRole('button', { name: 'Add point' }).click();
  }
  await page.getByRole('button', { name: 'Close profile' }).first().click();
  await page.getByRole('button', { name: 'Finish sketch' }).first().click();
  await page.getByRole('button', { name: 'Extrude' }).first().click();
  await page.getByRole('textbox', { name: /Extrusion depth/ }).fill(String(depth));
  await page.getByRole('button', { name: 'Create extrusion' }).click();
  // Pivots are the standard clearance hole for an M5 screw, so a screw can be their pin.
  for (const [face, x, y] of holes) await drill(page, face, x, y, 5.5);
  await savedNamed(context, name);
  await backToDesign(page);
};

/** Puts down the part in hand with its origin at this X, so each one the film places stands clear of the others. */
export const putDown = async (page: Page, x: number, y?: number): Promise<void> => {
  await page.getByRole('region', { name: /^Placing / }).waitFor();
  await beat(page, 600);
  await placeInHand(page, x, y);
};

/** Places a modeled part of the plan at this X, in millimeters. */
const place = async (context: StepContext, name: string, x: number): Promise<void> => {
  const { page, expect } = context;
  await (await treeNode(page, name)).click();
  await nodePanel(page).getByRole('button', { name: 'Place in assembly' }).click();
  await putDown(page, x);
  await expect(await component(page, name)).toBeVisible();
  await beat(page);
};

export const mate = async (page: Page, base: [string, string], moving: [string, string], axis: string): Promise<void> => {
  await documentCommand(page, 'Mate').click();
  const form = page.getByRole('region', { name: 'New mate' });
  await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: base[0] });
  await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: base[1] });
  await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: moving[0] });
  await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: moving[1] });
  await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Revolute' });
  await form.getByRole('combobox', { name: 'Axis' }).selectOption({ label: axis });
  await type(form.getByRole('textbox', { name: 'Rotation limit minimum' }), '-90');
  await type(form.getByRole('textbox', { name: 'Rotation limit maximum' }), '90');
  await beat(page);
  await form.getByRole('button', { name: 'Create mate' }).click();
  await form.waitFor({ state: 'hidden' });
};

/** A mate of any kind between two faces, as the Mate form takes it. A turning or sliding joint is driven by an actuator. */
export const joinFaces = async (
  page: Page, base: [string, string], moving: [string, string], kind: 'Fastened' | 'Revolute' | 'Slider',
  more: { axis?: 'X' | 'Y' | 'Z'; limits?: [string, string] } = {},
): Promise<void> => {
  await documentCommand(page, 'Mate').click();
  const form = page.getByRole('region', { name: 'New mate' });
  await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: base[0] });
  await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: base[1] });
  await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: moving[0] });
  await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: moving[1] });
  await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: kind });
  if (more.axis) await form.getByRole('combobox', { name: 'Axis' }).selectOption({ label: more.axis });
  if (kind !== 'Fastened') await form.getByRole('combobox', { name: 'Motion' }).selectOption({ label: 'Driven: an actuator moves it' });
  if (more.limits) {
    const name = kind === 'Revolute' ? 'Rotation limit' : 'Travel limit';
    await type(form.getByRole('textbox', { name: `${name} minimum` }), more.limits[0]);
    await type(form.getByRole('textbox', { name: `${name} maximum` }), more.limits[1]);
  }
  await beat(page, 600);
  await form.getByRole('button', { name: 'Create mate' }).click();
  await form.waitFor({ state: 'hidden' });
};

/** The parts of the gripper the plan lists, modeled as plain printed bars: the end plate that the forearm carries, the
 * body that holds the servo, the pinion the servo turns and the two jaws that ride on it. Millimeters. */
const gripperParts: [string, [number, number, number]][] = [
  ['Tool flange', [4, 40, 30]],
  ['Gripper body', [56, 40, 30]],
  ['Drive pinion', [16, 16, 6]],
  ['Left jaw', [50, 8, 10]],
  ['Right jaw', [50, 8, 10]],
];

/** Chooses a library part for a node of the plan from what a person would type to find it. */
export const chooseStandardPart = async (
  page: Page, node: string, search: string, option: RegExp,
  button: 'Choose a standard part' | 'Change standard part' = 'Choose a standard part',
): Promise<void> => {
  await (await treeNode(page, node)).click();
  await beat(page);
  await nodePanel(page).getByRole('button', { name: button, exact: true }).click();
  const parts = page.getByRole('complementary', { name: 'Standard parts' });
  await type(parts.getByRole('searchbox', { name: 'Search parts' }), search);
  const found = parts.getByRole('option', { name: option }).first();
  await expect(found.locator('svg.part-picture')).toBeVisible();
  await found.click();
};

/** Opens the Check page of the standard parts, on the named part of the assembly. */
const checkStandardPart = async (page: Page, part: RegExp) => {
  await ribbonTab(page, 'Assembly');
  const parts = page.getByRole('complementary', { name: 'Standard parts' });
  if (!await parts.isVisible()) await documentCommand(page, 'Standard parts').click();
  await parts.getByRole('button', { name: 'Check', exact: true }).click();
  await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: part }).first().click();
  return parts;
};

/** The size a viewport shows a part, and where it can be picked up: the grab point is where the
 * workspace says a selected part can be grabbed, in canvas pixels. */
const viewportOf = (page: Page) => page.getByRole('application', { name: '3D viewport' });

const grabPoint = async (page: Page, name: string, which: 'data-grab-point' | 'data-center-point' = 'data-grab-point'): Promise<[number, number]> => {
  const viewport = viewportOf(page);
  await (await component(page, name)).click();
  let last: string | null = null;
  for (let tries = 0; tries < 40; tries++) {
    const now = await viewport.getAttribute(which);
    if (now !== null && now === last) break;
    last = now;
    await page.waitForTimeout(200);
  }
  if (last === null) throw new Error(`${name} cannot be picked up where it is.`);
  const box = (await viewport.boundingBox())!;
  const [x, y] = last.split(',').map(Number) as [number, number];
  return [box.x + x, box.y + y];
};

/** Where the middle of the selected part is in the world, in millimetres, as its panel says. */
const centerOf = async (page: Page, name: string): Promise<[number, number, number]> => {
  await (await component(page, name)).click();
  const text = await page.getByRole('region', { name: 'Selected solid' }).getByText('Center X, Y, Z').locator('xpath=following-sibling::dd').innerText();
  const unit = /mm\s*$/.test(text) ? 1 : /\bm\s*$/.test(text) ? 1000 : 25.4;
  const [x, y, z] = text.split(',').map((part) => parseFloat(part) * unit);
  return [x!, y!, z!];
};

/** Looking straight down, a plan position in millimetres is a place on the screen. */
const planView = async (page: Page, known: [string, string]) => {
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await expect(viewportOf(page)).toHaveAttribute('data-scene-ready', 'true');
  const [first, second] = known;
  await page.waitForTimeout(700);
  const a = { screen: await grabPoint(page, first, 'data-center-point'), world: await centerOf(page, first) };
  const b = { screen: await grabPoint(page, second, 'data-center-point'), world: await centerOf(page, second) };
  const scale = (b.screen[0] - a.screen[0]) / (b.world[0] - a.world[0]);
  return {
    scale,
    at: (x: number, y: number): [number, number] => [a.screen[0] + (x - a.world[0]) * scale, a.screen[1] - (y - a.world[1]) * scale],
  };
};

/** A pointer drag a person can follow, in steps. */
const drag = async (page: Page, from: [number, number], to: [number, number]): Promise<void> => {
  await page.mouse.move(...from);
  await page.mouse.down();
  const steps = recording ? 30 : 6;
  for (let step = 1; step <= steps; step++) {
    await page.mouse.move(from[0] + (to[0] - from[0]) * step / steps, from[1] + (to[1] - from[1]) * step / steps);
    if (recording) await page.waitForTimeout(25);
  }
  if (recording) await page.waitForTimeout(500);
  await page.mouse.up();
};

/** Looking along an axis, where a world position falls on the screen: from the top, X across and Y up; from the front, X across and Z up. */
export const flatView = async (page: Page, view: 'Top' | 'Front', known: [string, string]) => {
  await page.getByRole('button', { name: view, exact: true }).click();
  await expect(viewportOf(page)).toHaveAttribute('data-scene-ready', 'true');
  await page.waitForTimeout(700);
  const up = view === 'Top' ? 1 : 2;
  const [first, second] = known;
  const a = { screen: await grabPoint(page, first, 'data-center-point'), world: await centerOf(page, first) };
  const b = { screen: await grabPoint(page, second, 'data-center-point'), world: await centerOf(page, second) };
  const scale = (b.screen[0] - a.screen[0]) / (b.world[0] - a.world[0]);
  return {
    scale,
    center: (name: string) => centerOf(page, name),
    /** Drags a part by the pointer so that it moves this far across and up the view, in millimetres. */
    move: async (name: string, across: number, upward: number): Promise<void> => {
      const from = await grabPoint(page, name);
      await drag(page, from, [from[0] + across * scale, from[1] - upward * scale]);
    },
    /** Drags a part until its middle stands at this position of the view. */
    put: async (name: string, x: number, y: number): Promise<void> => {
      const center = await centerOf(page, name);
      const from = await grabPoint(page, name);
      await drag(page, from, [from[0] + (x - center[0]) * scale, from[1] - (y - center[up]) * scale]);
    },
  };
};

/** The joint offered where a drag was let go, as its chip says it, with the other choice taken when one is named. */
export const joinedBy = async (page: Page, says: RegExp | string, choice?: string): Promise<void> => {
  const chip = page.getByRole('group', { name: 'Joint' });
  await expect(chip.getByRole('status')).toContainText(says);
  await beat(page, 1500);
  if (choice) await chip.getByRole('radio', { name: choice }).click();
  await beat(page, 1200);
  await chip.getByRole('button', { name: 'Done' }).click();
};

/** Says how far a joint just made may turn, either way, on the panel of the mate picked in the tree. */
const turnsBy = async (page: Page, mateName: RegExp, degrees: number): Promise<void> => {
  await (await featureTree(page)).getByRole('button', { name: mateName }).click();
  await page.getByText('Limits', { exact: true }).click();
  await type(page.getByRole('textbox', { name: 'Rotation limit minimum' }), String(-degrees));
  await type(page.getByRole('textbox', { name: 'Rotation limit maximum' }), String(degrees));
  await page.getByRole('button', { name: 'Apply limits' }).click();
};

export const prove: Actions = {
  S10: {
    actions: async ({ page }) => {
      await page.getByRole('button', { name: 'Print setup and checks' }).click();
      const print = page.getByRole('region', { name: '3D print of Base plate' });
      await beat(page, 4500);
      await scrollThrough(page, print, 960, 420);
    },
    check: async ({ page, expect }) => {
      const print = page.getByRole('region', { name: '3D print of Base plate' });
      // No printer of the user's own is filmed, so the size is read against the generic one, and says so.
      await expect(print.getByRole('region', { name: 'Printer size' })).toContainText(/Fits.*assumed common size/s);
      await expect(print.getByRole('list', { name: 'Printability checks' }).getByRole('listitem').first()).toBeVisible();
      await expect(print.getByRole('region', { name: 'Print estimate' })).toContainText('Estimate, not a quote');
      await ribbonTab(page, 'Analyze');
      await page.getByRole('button', { name: /^Checks/ }).click();
      await expect(page.getByRole('region', { name: 'Checks', exact: true })).toContainText(/nothing to fix/i);
      await beat(page, 2000);
      await page.getByRole('button', { name: 'Print setup and checks' }).click();
    },
  },
  S11: {
    actions: async ({ page, expect }) => {
      await page.getByRole('button', { name: 'Export STL or 3MF' }).click();
      const file = page.getByRole('region', { name: 'Print file of Base plate' });
      await expect(file).toContainText('Watertight and manifold');
      await beat(page, 1500);
      const download = page.waitForEvent('download');
      await file.getByRole('button', { name: 'Download 3MF' }).click();
      await (await download).saveAs(join(outputDirectory, 'exports', 'base-plate.3mf'));
      await beat(page);
      await file.getByRole('button', { name: 'Slice', exact: true }).click();
      const sliced = file.getByRole('heading', { name: /^Sliced by PrusaSlicer/ });
      await expect(sliced).toBeVisible({ timeout: 180_000 });
      await sliced.scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Print file of Base plate' }).getByRole('heading', { name: /^Sliced by PrusaSlicer/ })).toBeVisible();
    },
  },
  S12: {
    actions: async (context) => {
      const { page } = context;
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      const ask = study.getByRole('button', { name: 'Recommend fabrication' });
      await ask.scrollIntoViewIfNeeded();
      await beat(page, 2000);
      await ask.click();
      await beat(page, 2500);
      await acceptAll(page);
      await savedNamed(context, 'Base plate');
    },
    check: async ({ page, expect }) => {
      await expect(page.getByText('FDM-PETG-0-0-MI').first()).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Manufacturing process' })).toHaveValue('fdm');
      // Printed at 20% infill it weighs about half of the solid 81 g it was counted at before.
      const weight = page.getByRole('group', { name: 'Weight', exact: true });
      await expect(weight).toContainText('Printed estimate');
      await expect(weight).toContainText(/[34]\d\.\d+ g/);
      await expect(weight).toContainText(/8\d\.\d+ g if solid/);
    },
  },
  S15c: {
    actions: async ({ page }) => {
      await openNode(page, 'Base plate');
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      if (!await study.isVisible()) {
        await ribbonTab(page, 'Analyze');
        await documentCommand(page, 'Study').click();
      }
      await study.getByRole('button', { name: 'Solve again' }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      await expect(study.getByRole('status')).toContainText('Solved.', { timeout: 180_000 });
      await expect(study.getByRole('table', { name: 'Strength by direction' })).toBeVisible();
      await savedNamed(context, 'Base plate');
    },
  },
  S13: {
    actions: async ({ page }) => {
      await documentCommand(page, '2D drawing').click();
      const drawing = page.getByRole('region', { name: '2D drawing Base plate' });
      await beat(page, 2500);
      const tolerances = drawing.getByRole('combobox', { name: 'General tolerances' });
      await tolerances.selectOption({ index: 2 });
      await beat(page, 2000);
      const zoom = drawing.getByRole('group', { name: 'Zoom' });
      await zoom.getByRole('button', { name: 'Zoom in' }).click();
      await zoom.getByRole('button', { name: 'Zoom in' }).click();
      await drawing.getByRole('img', { name: '2D drawing of Base plate' }).hover();
      await page.mouse.wheel(4000, 4000);
      await beat(page, 3500);
      await zoom.getByRole('button', { name: 'Fit' }).click();
      const download = page.waitForEvent('download');
      await drawing.getByRole('button', { name: 'Download PDF' }).click();
      await (await download).saveAs(join(outputDirectory, 'exports', 'base-plate-drawing.pdf'));
    },
    check: async (context) => {
      const { page, expect } = context;
      const sheet = page.getByRole('img', { name: '2D drawing of Base plate' });
      await expect(sheet).toContainText('ISO 2768');
      // The accepted choices reach the title block.
      await expect(sheet).toContainText('As made');
      await expect(sheet).toContainText('No heat treatment');
      await beat(page, 2500);
      await page.getByRole('button', { name: 'Close drawing' }).click();
      await savedNamed(context, 'Base plate');
    },
  },
  S14: {
    actions: async ({ page, expect }) => {
      await page.getByRole('region', { name: 'Assembly fit' }).getByRole('button', { name: 'Close assembly fit' }).click();
      await openNode(page, 'Base plate');
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Study').click();
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      await study.getByRole('button', { name: 'Propose loads and fixtures' }).click();
      await acceptAll(page);
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Study').click();
      if (!await study.isVisible()) await documentCommand(page, 'Study').click();
      await expect(study).toBeVisible();
      await rest(page);
      await study.getByRole('combobox', { name: /load face/i }).selectOption({ label: 'Right face' });
      await type(study.getByRole('textbox', { name: 'Size (N)' }), '20');
      await study.getByRole('button', { name: 'Add load' }).click();
    },
    check: async ({ page, expect }) => {
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      await expect(study.getByRole('listitem').filter({ hasText: 'Force on Right face' })).toContainText('20 N');
      // Each load is an arrow on the plate with its value and direction, gravity included, and the held face is marked.
      const marks = page.locator('.study-marks');
      await expect(marks.getByText('20 N, Down (−Z)', { exact: true })).toBeVisible();
      await expect(marks.getByText('Gravity 9.807 m/s², Down (−Z)', { exact: true })).toBeVisible();
      await expect(marks.getByText('Held: Hole 1 wall', { exact: true })).toBeVisible();
      // Reviewing suggestions must not push the workspace's headers out of view.
      expect(await page.getByRole('main', { name: '3D workspace' }).evaluate((stage) => stage.scrollTop)).toBe(0);
      await expect(page.getByRole('button', { name: 'Files', exact: true })).toBeInViewport({ ratio: 1 });
    },
  },
  S15: {
    actions: async ({ page }) => {
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      await study.getByRole('combobox', { name: 'Mesh' }).selectOption({ label: 'Medium' });
      await study.getByRole('button', { name: /^Solve/ }).click();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Study of Base plate' })).toContainText('Max von Mises stress', { timeout: 180_000 });
    },
  },
  S15b: {
    actions: async ({ page }) => {
      await page.getByRole('region', { name: 'Study of Base plate' }).getByText('Max von Mises stress').scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const study = page.getByRole('region', { name: 'Study of Base plate' });
      await expect(study).toContainText('Min safety factor');
      // Safety factor is shown first, with one line on whether the plate holds, and the key names what it is made of and what loads it.
      const key = page.getByRole('region', { name: 'Color key: Safety factor' });
      await expect(key).toContainText(/Holds\. Lowest safety factor [\d.,]+ \(2 needed/);
      await expect(key).toContainText('Material Generic PETG printed polymer');
      await expect(key.getByRole('list', { name: 'Held and loaded' })).toContainText('Force 20 N, Down (−Z) on the right face');
      // The material stays in view however far the panel is scrolled.
      await expect(study.getByText('Generic PETG printed polymer').first()).toBeInViewport({ ratio: 1 });
      // The project asks for one safety factor, 2 unless changed; the verdict follows it.
      const asked = study.getByRole('textbox', { name: /^Required safety factor/ });
      await expect(asked).toHaveValue('2');
      // Asking for a hundred, where the words say so, turns the same plate from holding to not holding.
      await said(page, 0.6);
      await asked.fill('100');
      await study.getByRole('button', { name: 'Set', exact: true }).click();
      await expect(key).toContainText('(100 needed');
      await expect(key).toContainText('Does not hold');
      await beat(page, 3500);
      await asked.fill('2');
      await study.getByRole('button', { name: 'Set', exact: true }).click();
      await expect(key).toContainText('(2 needed');
      // One hole wall is one held face, so the note must not speak of different sides.
      await expect(study).not.toContainText('different sides of the part');
    },
  },
  S16: {
    actions: async (context) => {
      const { page } = context;
      await backToDesign(page);
      quicken(true);
      await place(context, 'Base plate', 0);
      // A pivot hole up through the middle for the shoulder, and one through the side near the far end for the elbow.
      await modelBar(context, 'Upper arm link', [200, 40, 20], [['Top face', 100, 20], ['Front face', 190, 10]]);
      await place(context, 'Upper arm link', 120);
      await modelBar(context, 'Forearm link', [160, 30, 16], [['Front face', 10, 8]]);
      await place(context, 'Forearm link', 340);
      quicken(false);
      await savedNamed(context, assembly);
    },
    check: async ({ page, expect }) => {
      for (const name of ['Base plate', 'Upper arm link', 'Forearm link']) await expect(await treeNode(page, name)).toContainText('Placed');
      // The total says how much of the plan it stands for.
      await expect(await assemblySummary(page)).toContainText(`Counts 3 of ${armPlanSize()} planned parts`);
    },
  },
  S16b: {
    actions: async ({ page }) => {
      // The left panel is the design tree: what is in the design, what was planned, and what it has to meet.
      await showTab(page, 'Tree');
      await said(page, 0.37);
      await page.getByRole('tab', { name: 'Plan', exact: true }).click();
      await said(page, 0.62);
      await page.getByRole('tab', { name: 'Requirements', exact: true }).click();
      await said(page, 0.77);
      await page.getByRole('tab', { name: 'Tree', exact: true }).click();
      await beat(page, 800);
      // The assembly opens in meters, and these parts are drawn in millimeters.
      await page.getByRole('combobox', { name: 'Display units' }).selectOption({ label: 'Millimeters' });
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('heading', { name: 'Design tree' })).toHaveCount(1);
      for (const tab of ['Tree', 'Plan', 'Requirements']) await expect(page.getByRole('tab', { name: tab, exact: true })).toBeVisible();
      const tree = await featureTree(page);
      await expect(tree.getByRole('heading', { name: 'Components' })).toBeVisible();
      await expect(tree.getByRole('heading', { name: 'Mates' })).toBeVisible();
      for (const name of ['Base plate', 'Upper arm link', 'Forearm link']) await expect(await component(page, name)).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Display units' })).toHaveValue('mm');
    },
  },
  S16c: {
    actions: async ({ page }) => {
      const plan = await planView(page, ['Upper arm link', 'Forearm link']);
      // The first part is anchored. Its menu offers to let it go, and the other parts are not held.
      const [plateX, plateY] = plan.at(80, 30);
      await said(page, 0.3);
      await page.mouse.move(plateX, plateY);
      await page.mouse.click(plateX, plateY, { button: 'right' });
      await expect(page.getByRole('menu', { name: 'Base plate' }).getByRole('menuitem', { name: /^Unanchor/ })).toBeVisible();
      await said(page, 0.56);
      await page.keyboard.press('Escape');
      // Dragging a part nothing holds moves it, and the view stays where it is.
      const forearm = await grabPoint(page, 'Forearm link');
      await said(page, 0.68);
      await drag(page, forearm, [forearm[0] - 60 * plan.scale, forearm[1] + 60 * plan.scale]);
    },
    check: async ({ page, expect }) => {
      const before = await centerOf(page, 'Forearm link');
      expect(before[1], 'the forearm moved down the plan').toBeLessThan(-20);
      await expect(page.getByRole('img', { name: 'Base plate: Anchored', exact: true })).toBeVisible();
      await expect(page.getByRole('img', { name: 'Forearm link: Free', exact: true })).toBeVisible();
    },
  },
  S17: {
    actions: async (context) => {
      const { page } = context;
      // The shoulder: the upper arm is carried until its pivot hole is over the plate's hole, and they join on that axis.
      const top = await flatView(page, 'Top', ['Base plate', 'Upper arm link']);
      await top.put('Upper arm link', 50, 40);
      await joinedBy(page, /Upper arm link turns about/i);
      await turnsBy(page, /^Revolute 1\b/, 90);
      // The joint notes that its two holes do not take the same screw; the base plate's is widened later.
      await expect(page.getByText(/Ø5 mm hole in Base plate and M5 clearance hole in Upper arm link/)).toBeVisible();
      await beat(page, 2500);
      // The elbow: seen from the front, the forearm's side hole goes onto the upper arm's, which puts one bar beside the other.
      const front = await flatView(page, 'Front', ['Base plate', 'Forearm link']);
      const [x, , z] = await centerOf(page, 'Forearm link');
      await front.move('Forearm link', 140 - (x - 70), 18 - z);
      await joinedBy(page, /Forearm link turns about/i);
      await turnsBy(page, /^Revolute 2\b/, 90);
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
      await savedNamed(context, assembly);
    },
    check: async ({ page, expect }) => {
      await expect(await assemblySummary(page)).toContainText('Degrees of freedom2');
    },
  },
  S18: {
    actions: async ({ page }) => {
      // The labels were put away to see the grasp point, and the motion roles are read from them.
      await (await assemblySummary(page)).getByRole('checkbox', { name: 'Show motion labels' }).check();
      await (await component(page, 'Upper arm link')).click();
      await page.getByRole('combobox', { name: /motion role/i }).selectOption({ label: 'Driven' });
      await beat(page, 1500);
      const tree = await featureTree(page);
      for (const [joint, degrees] of [['Revolute 1', '35']]) {
        await tree.getByRole('button', { name: new RegExp(`^${joint}\\b`) }).click();
        const rotation = page.getByRole('textbox', { name: 'Rotation (°)' });
        await type(rotation, degrees!);
        await rotation.press('Enter');
        await beat(page, 1500);
      }
      await documentCommand(page, 'Preview motion').click();
      await beat(page, 4000);
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Motion preview' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'Upper arm link: Driven', exact: true })).toBeVisible();
      await expect(page.getByRole('img', { name: 'Base plate: Anchored', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Stop preview' }).click();
    },
  },
  S19: {
    actions: async ({ page }) => {
      await documentCommand(page, 'Explode').click();
      await rest(page);
      await beat(page, 3500);
    },
    check: async ({ page, expect }) => {
      const explode = documentCommand(page, 'Explode');
      await expect(explode).toHaveAttribute('aria-pressed', 'true');
      await explode.click();
      await expect(explode).toHaveAttribute('aria-pressed', 'false');
    },
  },
  S20: {
    actions: async (context) => {
      const { page, expect } = context;
      await (await treeNode(page, 'Shoulder motor')).click();
      await beat(page);
      await nodePanel(page).getByRole('button', { name: 'Choose a standard part' }).click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await type(parts.getByRole('searchbox', { name: 'Search parts' }), 'stepper');
      const found = parts.getByRole('option', { name: /NEMA 17/ }).first();
      await expect(found.locator('svg.part-picture')).toBeVisible();
      await found.click();
      await said(page, 0.85);
      await parts.getByRole('button', { name: 'Use this part' }).click();
      await putDown(page, 310);
    },
    check: async (context) => {
      await context.expect(await treeNode(context.page, 'Shoulder motor')).toContainText('Placed');
      await savedNamed(context, assembly);
    },
  },
  S20b: {
    actions: async ({ page }) => {
      const plan = await planView(page, ['Upper arm link', 'Forearm link']);
      const motor = await grabPoint(page, 'Shoulder motor');
      await beat(page, 1500);
      // The motor is carried onto the plate, over a corner the arm will not sweep: its flat underside meets the plate's top face.
      await drag(page, motor, plan.at(5, 75));
      // The joint is offered where the motor was let go; resting on the plate could still slide, so fix it there.
      const chip = page.getByRole('group', { name: 'Joint' });
      await expect(chip.getByRole('status')).toHaveText('Shoulder motor rests on Base plate');
      await beat(page, 1500);
      await chip.getByRole('radio', { name: 'Fixed' }).click();
      await beat(page, 1500);
      await chip.getByRole('button', { name: 'Done' }).click();
    },
    check: async ({ page, expect }) => {
      await expect((await featureTree(page)).getByRole('button', { name: /^Fastened 1\b/ })).toBeVisible();
      await expect(page.getByRole('contentinfo')).toContainText('Shoulder motor is fixed to Base plate.');
      const [, , z] = await centerOf(page, 'Shoulder motor');
      expect(Math.round(z), 'the motor rests on the plate, whose top is at 8 mm').toBe(8 + 36);
    },
  },
  S20c: {
    actions: async ({ page }) => {
      // The elbow has a motor of its own, chosen the same way as the shoulder's, and it stands on the upper arm.
      await chooseStandardPart(page, 'Elbow motor', 'stepper', /NEMA 17/);
      await said(page, 0.4);
      await page.getByRole('complementary', { name: 'Standard parts' }).getByRole('button', { name: 'Use this part' }).click();
      await putDown(page, 310);
      await beat(page);
      // Dragged onto the upper arm toward the elbow, clear of the shoulder pivot, where it rests until it is fixed.
      const top = await flatView(page, 'Top', ['Base plate', 'Forearm link']);
      await top.put('Elbow motor', 110, 40);
      await joinedBy(page, 'Elbow motor rests on Upper arm link', 'Fixed');
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(await treeNode(page, 'Elbow motor')).toContainText('Placed');
      await expect((await featureTree(page)).getByRole('button', { name: /^Fastened 2\b/ })).toBeVisible();
      await savedNamed(context, assembly);
    },
  },
  G1: {
    actions: async (context) => {
      quicken(true);
      for (const [index, [name, size]] of gripperParts.entries()) {
        await modelBar(context, name, size);
        await place(context, name, 400 + index * 80);
      }
      quicken(false);
      await savedNamed(context, assembly);
    },
    check: async ({ page, expect }) => {
      for (const [name] of gripperParts) await expect(await treeNode(page, name)).toContainText('Placed');
      await expect(await assemblySummary(page)).toContainText(`Counts 10 of ${armPlanSize()} planned parts`);
    },
  },
  G2: {
    actions: async ({ page }) => {
      await chooseStandardPart(page, 'Gripper actuator', 'servo', /SG92R/);
      await said(page, 0.6);
      await page.getByRole('complementary', { name: 'Standard parts' }).getByRole('button', { name: 'Use this part' }).click();
      await putDown(page, 800);
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(await treeNode(page, 'Gripper actuator')).toContainText('Placed');
      await expect(await assemblySummary(context.page)).toContainText(`Counts 11 of ${armPlanSize()} planned parts`);
      await savedNamed(context, assembly);
    },
  },
  G3: {
    actions: async (context) => {
      const { page } = context;
      // The flange is fastened to the end of the forearm, the body to the flange and the servo to the body.
      await joinFaces(page, ['Forearm link', '+X face'], ['Tool flange', '\u2212X face'], 'Fastened');
      await joinFaces(page, ['Tool flange', '+X face'], ['Gripper body', '\u2212X face'], 'Fastened');
      await joinFaces(page, ['Gripper body', '+X face'], ['Gripper actuator', '\u2212X face'], 'Fastened');
      // The pinion turns on the top of the body, and each jaw slides across it, one to each side, with its own travel.
      await joinFaces(page, ['Gripper body', '+Z face'], ['Drive pinion', '\u2212Z face'], 'Revolute', { axis: 'Z', limits: ['0', '90'] });
      await joinFaces(page, ['Gripper body', '+Y face'], ['Left jaw', '\u2212Y face'], 'Slider', { axis: 'Y', limits: ['0', '20'] });
      await joinFaces(page, ['Gripper body', '\u2212Y face'], ['Right jaw', '+Y face'], 'Slider', { axis: 'Y', limits: ['-20', '0'] });
      await beat(page, 1000);
      // Each jaw follows the one pinion, 8 millimeters in radius, the right one the other way round.
      const mates = await featureTree(page);
      const rack = page.getByRole('form', { name: 'Rack and pinion' });
      for (const [slider, other] of [[/^Slider 1\b/, false], [/^Slider 2\b/, true]] as const) {
        await mates.getByRole('button', { name: slider }).click();
        await rack.getByRole('combobox', { name: 'Pinion joint' }).selectOption({ label: 'Revolute 3' });
        await type(rack.getByRole('textbox', { name: 'Pinion radius' }), '8');
        if (other) await rack.getByRole('checkbox', { name: 'Slides the other way' }).check();
        await beat(page, 600);
        await rack.getByRole('button', { name: 'Follow the pinion' }).click();
        await beat(page, 1000);
      }
    },
    check: async (context) => {
      const { page, expect } = context;
      const rack = page.getByRole('form', { name: 'Rack and pinion' });
      await expect(rack).toContainText('Moved by the turn of Revolute 3');
      await expect(rack).toContainText(/Its stroke over the pinion.s limits: -12\.57 to 0 mm\./);
      // The arm's two joints and the pinion are free; the jaws follow it and the rest is held.
      await expect(await assemblySummary(page)).toContainText('Degrees of freedom3');
      await savedNamed(context, assembly);
    },
  },
  G4: {
    actions: async ({ page }) => {
      // One turn of the pinion opens and closes both jaws.
      const mates = await featureTree(page);
      await mates.getByRole('button', { name: /^Revolute 3\b/ }).click();
      const rotation = page.getByRole('textbox', { name: 'Rotation (\u00b0)' });
      await type(rotation, '60');
      await rotation.press('Enter');
      await said(page, 0.45);
      await type(rotation, '0');
      await rotation.press('Enter');
      await documentCommand(page, 'Preview motion').click();
      // The preview opens and closes the jaws, the same distance each, and says so.
      await expect(page.getByRole('region', { name: 'Motion preview' }).locator('.motion-gripper')).toContainText(/Gripper: [\d.]+ mm and [\d.]+ mm of travel on its jaws from closed/);
      await beat(page, 3500);
      await page.getByRole('button', { name: 'Stop preview' }).click();
      // The grasp point is where the part is held, between the jaws.
      await (await component(page, 'Gripper body')).click();
      const grasp = page.getByRole('region', { name: 'Grasp point' });
      await grasp.scrollIntoViewIfNeeded();
      await said(page, 0.75);
      await grasp.getByRole('button', { name: 'Set between the jaws' }).click();
      await (await assemblySummary(page)).getByRole('checkbox', { name: 'Show motion labels' }).uncheck();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Grasp point' })).toContainText(/Set between the jaws, at /);
      await expect(viewportOf(page)).toHaveAttribute('data-grasp-point', /^-?[\d.]+,-?[\d.]+,-?[\d.]+$/);
      await beat(page, 1500);
    },
  },
  F1: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await beat(page, 1500);
      await documentCommand(page, 'Check fit').click();
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await panel.getByRole('button', { name: /^Check fit/ }).click();
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText(/Parts fit together\s*(Pass|Fail)/);
    },
    check: async ({ page, expect }) => {
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText(/Parts fit together\s*Pass/);
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText('11 parts compared');
    },
  },
  F2: {
    actions: async ({ page }) => {
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await panel.getByRole('heading', { name: 'Export the assembly' }).scrollIntoViewIfNeeded();
      await beat(page, 3500);
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: /STEP$/ }).click();
      await (await download).saveAs(join(outputDirectory, 'exports', 'pick-and-place-arm.step'));
    },
    check: async ({ page, expect }) => {
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await expect(panel).toContainText('11 components are in');
      // It says what has not been shown yet, and the file is made all the same.
      await expect(panel.getByRole('status').filter({ hasText: 'Before you send this on' })).toContainText(/\d+ checks? (has|have) not been made/);
    },
  },
  M1: {
    actions: async ({ page }) => {
      await backToDesign(page);
      // The plate was changed since it was placed, and the design says so without being asked.
      const newer = (await featureTree(page)).getByRole('button', { name: /update/i }).first();
      if (await newer.count()) await newer.click();
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Standard parts').click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await parts.getByRole('button', { name: 'Check', exact: true }).click();
      await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /Shoulder motor|NEMA 17/ }).first().click();
      const drive = parts.getByRole('region', { name: /^The joint .* drives$/ });
      await drive.scrollIntoViewIfNeeded();
      await beat(page, 2500);
      await drive.getByRole('combobox', { name: 'Joint it drives' }).selectOption({ label: 'Revolute 1: Base plate to Upper arm link' });
      await beat(page, 1000);
      await said(page, 0.3);
      await drive.getByRole('button', { name: 'Check motor torque' }).click();
      await drive.getByRole('status', { name: /^Motor torque check/ }).scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const drive = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The joint .* drives$/ });
      const result = drive.getByRole('status', { name: /^Motor torque check/ });
      await expect(result).toContainText('Fail');
      // The payload is held at the 500 mm the brief asks for, longer than the 285 mm to the grasp point between the jaws, and says so; the arm's own weight beyond the joint now includes the elbow motor and the gripper's servo.
      await expect(result).toContainText('Revolute 1 needs 6.3 N·m at its worst pose');
      await expect(result).toContainText('0.855 N·m for the 847 g beyond it, counting the weight of Elbow motor, Gripper actuator,');
      await expect(result).toContainText('4.9 N·m for the 1 kg payload at 500 mm, the stated reach, longer than the 285 mm to the grasp point on Gripper body, 0.541 N·m to speed it up');
      // An arm is held to lifting 25 lb with the person's own arm, which asks far more than its payload.
      await expect(result).toContainText('Lifting 25 lb takes 67.5 N·m at Revolute 1');
      await expect(result).toContainText("67.5 N·m × safety factor 2 = 135 N·m, against the motor's holding torque of 0.59 N·m, driven direct: 0.59 N·m, short by");
      await expect(result).toContainText('The motor\u2019s own weight is not added to the joint it drives');
      await expect(drive).toContainText(/Use a reduction of at least 25\d:1, or choose one of the \d+ library motors? that carry it/);
    },
  },
  M1b: {
    actions: async ({ page }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      const drive = parts.getByRole('region', { name: /^The joint .* drives$/ });
      await beat(page, 800);
      await drive.getByLabel('Gear ratio (:1)').scrollIntoViewIfNeeded();
      await type(drive.getByLabel('Gear ratio (:1)'), '300');
      await said(page, 0.2);
      await drive.getByRole('button', { name: 'Check motor torque' }).click();
    },
    check: async ({ page, expect }) => {
      const drive = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The joint .* drives$/ });
      const result = drive.getByRole('status', { name: /^Motor torque check/ });
      await expect(result).toContainText('Pass');
      await expect(result).toContainText('through 300:1 at 90% efficiency: 159 N·m, 18% to spare');
      await result.scrollIntoViewIfNeeded();
      await beat(page, 2500);
    },
  },
  M2: {
    actions: async ({ page }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await beat(page, 800);
      await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /^Elbow motor/ }).click();
      const drive = parts.getByRole('region', { name: /^The joint Elbow motor drives$/ });
      await drive.scrollIntoViewIfNeeded();
      await said(page, 0.15);
      await drive.getByRole('combobox', { name: 'Joint it drives' }).selectOption({ label: 'Revolute 2: Upper arm link to Forearm link' });
      await type(drive.getByLabel('Gear ratio (:1)'), '100');
      await said(page, 0.4);
      await drive.getByRole('button', { name: 'Check motor torque' }).click();
      await drive.getByRole('status', { name: /^Motor torque check/ }).scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const drive = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The joint Elbow motor drives$/ });
      const result = drive.getByRole('status', { name: /^Motor torque check/ });
      await expect(result).toContainText('Pass');
      await expect(result).toContainText('Revolute 2 needs 2.24 N·m at its worst pose: 0.374 N·m for the 255 g beyond it');
      await expect(result).toContainText('1.78 N·m for the 1 kg payload at 182 mm, read from the grasp point on Gripper body, 0.0802 N·m to speed it up');
      await expect(result).toContainText(/Lifting 25 lb takes 22\.\d N·m at Revolute 2/);
      await expect(result).toContainText(/against the motor's holding torque of 0\.59 N·m, through 100:1 at 90% efficiency: 53\.1 N·m, (19|20)% to spare/);
      // The elbow is nearer the grasp point than the shoulder, carries no motor, and so needs a smaller reduction.
      await expect(result).toContainText(/counting the weight of Gripper actuator, /);
      await expect(result).not.toContainText('Elbow motor,');
      await expect(result).toContainText('for the 1 kg payload at 182 mm, read from the grasp point on Gripper body');
    },
  },
  GC1: {
    actions: async ({ page }) => {
      const parts = await checkStandardPart(page, /^Gripper actuator/);
      const grip = parts.getByRole('region', { name: /^The grip of Gripper actuator/ });
      await grip.scrollIntoViewIfNeeded();
      await beat(page, 2500);
      await type(grip.getByRole('combobox', { name: 'Pad friction (\u03bc)' }), '0.3');
      await type(grip.getByRole('textbox', { name: /^Width of the part/ }), '50');
      await said(page, 0.5);
      await grip.getByRole('button', { name: 'Check the grip' }).click();
      await grip.getByRole('status', { name: /^Grip force for Gripper actuator/ }).scrollIntoViewIfNeeded();
    },
    check: async ({ page, expect }) => {
      const grip = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The grip of Gripper actuator/ });
      const force = grip.getByRole('status', { name: /^Grip force for Gripper actuator/ });
      await expect(force).toContainText('Fail');
      await expect(force).toContainText(/Each jaw has to press with 36 N: 1 kg × \(9\.81 m\/s² gravity \+ 1\.01 m\/s² acceleration\) ÷ \(2 jaws × friction 0\.3\) × safety factor 2 = 36 N/);
      await expect(force).toContainText(/a stall rating that cannot be held, so 50% of it counts: 0\.123 N·m/);
      await expect(force).toContainText(/Through a pinion of 8 mm radius at 70% efficiency that is 5\.36 N on each jaw: short by 85%/);
      await expect(force).toContainText('No library servo carries it');
      await expect(force).toContainText('a hand calculation');
      // The jaws open to 65 mm and close to 40, around a 50 mm part.
      const travel = grip.getByRole('status', { name: /^Jaw travel for Gripper actuator/ });
      await expect(travel).toContainText('Pass');
      await expect(travel).toContainText(/open to 65\.1 mm and close to 40 mm, around the 50 mm part/);
    },
  },
  GC2: {
    actions: async (context) => {
      const { page } = context;
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      const grip = parts.getByRole('region', { name: /^The grip of Gripper actuator/ });
      await beat(page, 1500);
      await type(grip.getByRole('combobox', { name: 'Pad friction (\u03bc)' }), '0.6');
      await grip.getByRole('button', { name: 'Check the grip' }).click();
      await grip.getByRole('list', { name: 'Library servos that carry the grip' }).scrollIntoViewIfNeeded();
      await said(page, 0.35);
      const short = grip.getByRole('status', { name: /^Grip force for Gripper actuator/ });
      await expect(short).toContainText('Fail');
      await expect(short).toContainText(/Each jaw has to press with 18 N/);
      await expect(short).toContainText(/that is 5\.36 N on each jaw: short by 70%/);
      await expect(grip.getByRole('list', { name: 'Library servos that carry the grip' })).toContainText(/MG996R.*20\.2 N per jaw/);
      // The stronger servo takes the place of the small one, in the same place of the plan, so the plan still names it.
      await parts.getByRole('button', { name: 'Remove from assembly' }).click();
      await parts.getByRole('button', { name: 'Close standard parts' }).click();
      // A node that has had a part chosen and then taken out offers to change it.
      await chooseStandardPart(page, 'Gripper actuator', 'MG996R', /MG996R/, 'Change standard part');
      await parts.getByRole('button', { name: 'Use this part' }).click();
      await putDown(page, 800);
      await expect(await treeNode(page, 'Gripper actuator')).toContainText('Placed');
      await joinFaces(page, ['Gripper body', '+X face'], ['Gripper actuator', '\u2212X face'], 'Fastened');
      const strong = await checkStandardPart(page, /^Gripper actuator/);
      const holds = strong.getByRole('region', { name: /^The grip of Gripper actuator/ });
      await holds.scrollIntoViewIfNeeded();
      await said(page, 0.7);
      await type(holds.getByRole('combobox', { name: 'Pad friction (\u03bc)' }), '0.6');
      await type(holds.getByRole('textbox', { name: /^Width of the part/ }), '50');
      await holds.getByRole('button', { name: 'Check the grip' }).click();
      await holds.getByRole('status', { name: /^Grip force for Gripper actuator/ }).scrollIntoViewIfNeeded();
    },
    check: async (context) => {
      const { page, expect } = context;
      const holds = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The grip of Gripper actuator/ });
      const force = holds.getByRole('status', { name: /^Grip force for Gripper actuator/ });
      await expect(force).toContainText('Pass');
      await expect(force).toContainText(/Each jaw has to press with 18 N/);
      await expect(force).toContainText(/that is 20\.2 N on each jaw: 12% to spare/);
      await expect(holds.getByRole('status', { name: /^Jaw travel for Gripper actuator/ })).toContainText('Pass');
      await beat(page, 2500);
      await page.getByRole('complementary', { name: 'Standard parts' }).getByRole('button', { name: 'Close standard parts' }).click();
      await savedNamed(context, assembly);
    },
  },
  S21: {
    actions: async ({ page }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await parts.getByRole('button', { name: 'Materials' }).click();
    },
    check: async ({ page, expect }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await expect(parts.getByRole('table')).toContainText('NEMA 17');
      await beat(page, 3500);
      const download = page.waitForEvent('download');
      await parts.getByRole('button', { name: 'Download CSV' }).click();
      await (await download).saveAs(join(outputDirectory, 'exports', 'bill-of-materials.csv'));
      await parts.getByRole('button', { name: 'Close standard parts' }).click();
    },
  },
  S22: {
    actions: async (context) => {
      const { page } = context;
      await openNode(page, 'Base plate');
      await (await featureTree(page)).getByRole('button', { name: /^Hole 1/ }).click();
      await page.getByRole('region', { name: 'Selected feature' }).getByRole('button', { name: 'Edit', exact: true }).click();
      await type(page.getByRole('textbox', { name: /Diameter/ }), '5.5');
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      await beat(page, 1500);
      await savedNamed(context, 'Base plate');
      await rest(page);
    },
    check: async ({ page, expect }) => {
      await expect(await featureTree(page)).toContainText('5.5 mm');
    },
  },
  S22b: {
    actions: async (context) => {
      const { page, expect } = context;
      await backToDesign(page);
      // The design still holds the older plate, and says so without being asked.
      const newer = (await systemTree(page)).getByRole('button', { name: /update/i }).first();
      await expect(newer).toBeVisible();
      await newer.hover();
      await beat(page, 2500);
      await newer.click();
      await beat(page, 1500);
      await documentCommand(page, 'Add fasteners').click();
      await acceptAll(page);
      // The motion chips of five parts now pile up over the plate, so they are switched off.
      await (await assemblySummary(page)).getByRole('checkbox', { name: 'Show motion labels' }).uncheck();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(await featureTree(page)).toContainText('M5');
      await savedNamed(context, assembly);
    },
  },
  B1: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await page.getByRole('button', { name: /^Checks/ }).click();
      await rest(page);
      const checks = page.getByRole('region', { name: 'Checks', exact: true });
      const list = checks.getByRole('list', { name: 'Checks' });
      await beat(page, 1500);
      // Adding the screws changed the assembly after the fit was checked, and the list says so.
      await list.getByRole('listitem').filter({ hasText: 'Parts fit together' }).first().scrollIntoViewIfNeeded();
      await said(page, 0.27);
      await list.getByRole('listitem').filter({ hasText: 'bolted joint' }).first().scrollIntoViewIfNeeded();
      await said(page, 0.74);
      await list.getByRole('listitem').filter({ hasText: 'and its holes' }).first().scrollIntoViewIfNeeded();
      await beat(page, 3000);
    },
    check: async ({ page, expect }) => {
      const list = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' });
      await expect(list.getByRole('listitem').filter({ hasText: 'Parts fit together' }).first()).toContainText('Out of date');
      const holes = list.getByRole('listitem').filter({ hasText: 'and its holes' });
      await expect(holes.first()).toContainText('Pass');
      await expect(holes.first()).toContainText(/through Ø5\.5 mm holes in Base plate and Upper arm link, the standard size for M5\./);
      const bolt = list.getByRole('listitem').filter({ hasText: 'bolted joint' });
      // One screw cannot be called safe against bending and twisting, so the joint is not given a Pass, and says why.
      await expect(bolt).toContainText(/Holds for what is known, the weakest link being the Base plate under the nut \(crushing\) at \d+%, but it is not called Pass/);
      await expect(bolt).toContainText(/Each screw takes [\d.]+ N of tension and [\d.]+ N of shear at the worst pose, from .* plus the 1 kg payload of the brief/);
      await expect(bolt).toContainText('rough estimate from assumed strengths');
    },
  },
  B2: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Standard parts').click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await parts.getByRole('button', { name: 'Check', exact: true }).click();
      await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /socket head cap screw/ }).first().click();
      const joint = parts.getByRole('region', { name: 'Joint' });
      await joint.scrollIntoViewIfNeeded();
      await said(page, 0.08);
      await joint.getByRole('combobox', { name: 'Screw size' }).selectOption('M6');
      await said(page, 0.2);
      await joint.getByRole('button', { name: 'Review the change' }).click();
      const review = page.getByRole('complementary', { name: 'Proposals' }).getByRole('article', { name: /^Change \d+ screws? from M5 to M6/ });
      await review.waitFor();
      await review.scrollIntoViewIfNeeded();
      await said(page, 0.8);
      await review.getByRole('button', { name: 'Accept' }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(await featureTree(page)).toContainText('M6');
      await expect(await featureTree(page)).not.toContainText('M5');
      // The one change rewrote the holes of both parts the screw passes through: each is saved with the assembly.
      const open = page.getByRole('navigation', { name: 'Open documents' });
      quicken(true);
      for (const name of ['Base plate', 'Upper arm link']) {
        await open.getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
        await savedNamed(context, name);
      }
      await open.getByRole('button', { name: new RegExp(`^${assembly}`) }).first().click();
      quicken(false);
      await savedNamed(context, assembly);
    },
  },
  F3: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Check fit').click();
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await panel.getByRole('button', { name: /^Check fit/ }).click();
    },
    check: async ({ page, expect }) => {
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      // The one change widened the holes in both parts the bigger screw passes through, so nothing collides.
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText(/Parts fit together\s*Pass/);
      await expect(await featureTree(page)).toContainText('M6');
      await beat(page, 1500);
    },
  },
  F3b: {
    actions: async (context) => {
      const { page } = context;
      await page.getByRole('region', { name: 'Assembly fit' }).getByRole('button', { name: 'Close assembly fit' }).click();
      // The shoulder turned the other way, still inside the range it was given.
      await (await featureTree(page)).getByRole('button', { name: /^Revolute 1\b/ }).click();
      const rotation = page.getByRole('textbox', { name: 'Rotation (\u00b0)' });
      await type(rotation, '-40');
      await rotation.press('Enter');
      await beat(page, 1500);
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Check fit').click();
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await panel.getByRole('button', { name: /^Check fit/ }).click();
      const found = panel.getByRole('list', { name: 'Fit' }).getByRole('listitem').filter({ hasText: /overlap/ }).first();
      await found.waitFor();
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
      await beat(page, 1500);
      await found.getByRole('button', { name: /^Show me/ }).click();
      await said(page, 0.7);
    },
    check: async (context) => {
      const { page, expect } = context;
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      const found = panel.getByRole('list', { name: 'Fit' }).getByRole('listitem').filter({ hasText: /overlap/ }).first();
      await expect(found).toContainText('Fail');
      await expect(found).toContainText(/Upper arm link and Shoulder motor overlap/);
      await expect(found).toContainText(/share .* of material/);
      await expect(viewportOf(page)).toHaveAttribute('data-fit-marks', /\d+/);
      await beat(page, 2500);
      // Changed our mind: one Undo turns it back, and it fits again.
      await documentCommand(page, 'Undo').click();
      await panel.getByRole('button', { name: /^Check fit/ }).click();
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText(/Parts fit together\s*Pass/);
      await viewCommand(page, 'Fit').click();
      await beat(page, 1500);
      await savedNamed(context, assembly);
    },
  },
  C1: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await page.getByRole('button', { name: /^Checks/ }).click();
      await rest(page);
      const checks = page.getByRole('region', { name: 'Checks', exact: true });
      await checks.scrollIntoViewIfNeeded();
      await said(page, 0.22);
      await scrollThrough(page, checks, 360, 600);
      await said(page, 0.6);
      await scrollThrough(page, checks, 900, 600);
    },
    check: async ({ page, expect }) => {
      const checks = page.getByRole('region', { name: 'Checks', exact: true });
      await expect(checks.getByRole('list', { name: 'Needs' })).toBeVisible();
      // The payload rests on the torque of both motors and on the grip, and grip force is a need of its own.
      const needs = checks.getByRole('list', { name: 'Needs' }).getByRole('listitem');
      const payload = needs.filter({ has: page.getByRole('heading', { name: 'Payload', exact: true }) });
      await expect(payload).toContainText(/All 3 checks that bear on it pass: Shoulder motor: torque for the joint it drives, Elbow motor: torque for the joint it drives, Gripper actuator: grip force against the payload/);
      await expect(needs.filter({ has: page.getByRole('heading', { name: 'Grip force', exact: true }) })).toContainText('Pass');
      await expect(checks.getByRole('list', { name: 'Checks' })).toContainText(/bolted joint[\s\S]*Not checked/);
    },
  },
  R1: {
    actions: async (context) => {
      const { page } = context;
      await savedNamed(context, 'Base plate');
      await backToDesign(page);
      // Saving the plate again made a newer revision of it, and the assembly says so.
      const newer = page.getByRole('button', { name: /^Update to revision \d+$/ }).first();
      await expect(newer).toBeVisible();
      await beat(page, 2500);
      await newer.click();
      await expect(page.getByRole('button', { name: /^Update to revision \d+$/ })).toHaveCount(0);
      // The project reopens on the document saved last, so the next episode starts from the assembly.
      await savedNamed(context, assembly);
      await beat(page, 3000);
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Assembly');
      for (const name of ['Base plate', 'Upper arm link', 'Forearm link', 'Shoulder motor', 'Elbow motor', 'Tool flange', 'Gripper body', 'Left jaw', 'Right jaw']) await expect(await component(page, name)).toBeVisible();
    },
  },
  U1: {
    actions: async ({ page }) => {
      const system = page.getByRole('combobox', { name: 'Unit system' });
      await beat(page, 2000);
      await system.selectOption({ label: 'US customary' });
      await expect(page.getByRole('contentinfo')).toContainText('Showing US customary units.');
      await beat(page, 4500);
      await system.selectOption({ label: 'Metric' });
      await expect(page.getByRole('contentinfo')).toContainText('Showing metric units.');
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('combobox', { name: 'Unit system' })).toHaveValue('metric');
      await beat(page, 1500);
    },
  },
};
