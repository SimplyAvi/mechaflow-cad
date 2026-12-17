/* Episode 2, Prove: study the plate, decide how to make it, check and draw it, assemble the arm,
 * pick standard parts. */
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { StepContext } from '../gate/types';
import { assemblySummary, component, documentCommand, featureTree, nodePanel, ribbonTab, saveDocumentNamed, showTab, systemTree, treeNode } from '../journeys/shared';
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

/** Models a plastic bar in an empty node of the tree and comes back to the design. How it is
 * made is left open: it has not been analyzed. */
const modelBar = async (context: StepContext, name: string, [length, width, depth]: [number, number, number]) => {
  const { page } = context;
  await openNode(page, name);
  await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
  await documentCommand(page, 'New sketch').click();
  await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
  for (const [u, v] of [[0, 0], [length, 0], [length, width], [0, width]]) {
    await page.getByRole('textbox', { name: /Point U/ }).fill(String(u));
    await page.getByRole('textbox', { name: /Point V/ }).fill(String(v));
    await page.getByRole('button', { name: 'Add point' }).click();
  }
  await page.getByRole('button', { name: 'Close profile' }).first().click();
  await page.getByRole('button', { name: 'Finish sketch' }).first().click();
  await page.getByRole('button', { name: 'Extrude' }).first().click();
  await page.getByRole('textbox', { name: /Extrusion depth/ }).fill(String(depth));
  await page.getByRole('button', { name: 'Create extrusion' }).click();
  await savedNamed(context, name);
  await backToDesign(page);
};

const place = async (context: StepContext, name: string): Promise<void> => {
  const { page, expect } = context;
  await (await treeNode(page, name)).click();
  await nodePanel(page).getByRole('button', { name: 'Place in assembly' }).click();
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


/** The size a viewport shows a part, and where it can be picked up: the grab point is where the
 * workspace says a selected part can be grabbed, in canvas pixels. */
const viewportOf = (page: Page) => page.getByRole('application', { name: '3D viewport' });

const grabPoint = async (page: Page, name: string): Promise<[number, number]> => {
  const viewport = viewportOf(page);
  await (await component(page, name)).click();
  let last: string | null = null;
  for (let tries = 0; tries < 40; tries++) {
    const now = await viewport.getAttribute('data-grab-point');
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
  const a = { screen: await grabPoint(page, first), world: await centerOf(page, first) };
  const b = { screen: await grabPoint(page, second), world: await centerOf(page, second) };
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
      await place(context, 'Base plate');
      await modelBar(context, 'Upper arm link', [200, 40, 20]);
      await place(context, 'Upper arm link');
      await modelBar(context, 'Forearm link', [160, 30, 16]);
      await place(context, 'Forearm link');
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
      await mate(page, ['Base plate', '+Z face'], ['Upper arm link', '−Z face'], 'Z');
      await beat(page);
      await mate(page, ['Upper arm link', '+X face'], ['Forearm link', '−X face'], 'Y');
      await savedNamed(context, assembly);
    },
    check: async ({ page, expect }) => {
      await expect(await assemblySummary(page)).toContainText('Degrees of freedom2');
    },
  },
  S18: {
    actions: async ({ page }) => {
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
      await beat(page, 1500);
    },
    check: async ({ page, expect }) => {
      await expect((await featureTree(page)).getByRole('button', { name: /^Planar 1\b/ })).toBeVisible();
      await expect(page.getByRole('contentinfo')).toContainText(/Mated .* held where it sits/);
      const [, , z] = await centerOf(page, 'Shoulder motor');
      expect(Math.round(z), 'the motor rests on the plate, whose top is at 8 mm').toBe(8 + 36);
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
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText('4 parts compared');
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
      await expect(panel).toContainText('4 components are in');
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
      const result = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('status', { name: /^Motor torque check/ });
      await expect(result).toContainText('Fail');
      await expect(result).toContainText(/needs \d+(\.\d+)? N·m at its worst pose: .* for the 1 kg payload at 500 mm, the stated reach/);
      await expect(result).toContainText(/against the motor's holding torque of 0\.59 N·m, driven direct: 0\.59 N·m, short by \d+%/);
    },
  },
  M1b: {
    actions: async ({ page }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      const drive = parts.getByRole('region', { name: /^The joint .* drives$/ });
      await beat(page, 800);
      await drive.getByLabel('Gear ratio (:1)').scrollIntoViewIfNeeded();
      await type(drive.getByLabel('Gear ratio (:1)'), '30');
      await said(page, 0.2);
      await drive.getByRole('button', { name: 'Check motor torque' }).click();
    },
    check: async ({ page, expect }) => {
      const drive = page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The joint .* drives$/ });
      const result = drive.getByRole('status', { name: /^Motor torque check/ });
      await expect(result).toContainText('Pass');
      await expect(result).toContainText(/through 30:1 at 90% efficiency: [\d.]+ N·m, \d+% to spare/);
      await result.scrollIntoViewIfNeeded();
      await beat(page, 2500);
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
      await expect(holes.first()).toContainText(/through Ø5\.5 mm hole in Base plate, the standard size for M5\./);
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
      await savedNamed(context, assembly);
    },
  },
  F3: {
    actions: async ({ page }) => {
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Check fit').click();
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await panel.getByRole('button', { name: /^Check fit/ }).click();
      const found = panel.getByRole('list', { name: 'Fit' }).getByRole('listitem').filter({ hasText: /Upper arm link and .* overlap/ }).first();
      await found.waitFor();
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
      await beat(page, 2500);
      await found.getByRole('button', { name: /^Show me/ }).click();
      await beat(page, 3500);
    },
    check: async ({ page, expect }) => {
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      const found = panel.getByRole('list', { name: 'Fit' }).getByRole('listitem').filter({ hasText: /Upper arm link and .* overlap/ }).first();
      await expect(found).toContainText('Fail');
      await expect(found).toContainText(/share .* of material/);
      await expect(viewportOf(page)).toHaveAttribute('data-fit-marks', /\d+/);
    },
  },
  F3b: {
    actions: async (context) => {
      const { page } = context;
      await page.getByRole('region', { name: 'Assembly fit' }).getByRole('button', { name: 'Close assembly fit' }).click();
      await openNode(page, 'Upper arm link');
      // A hole through the link, wider than the screw's head and washer, centred on the pivot.
      await documentCommand(page, 'Hole').click();
      await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
      await type(page.getByRole('textbox', { name: /Center X/ }), '100');
      await type(page.getByRole('textbox', { name: /Center Y/ }), '20');
      await type(page.getByRole('textbox', { name: /Diameter/ }), '14');
      await page.getByRole('button', { name: 'Create hole' }).click();
      await context.expect(page.getByRole('contentinfo')).toContainText('Hole made');
      await beat(page, 1500);
      await savedNamed(context, 'Upper arm link');
      await backToDesign(page);
      const newer = (await featureTree(page)).getByRole('button', { name: /update/i }).first();
      await expect(newer).toBeVisible();
      await newer.click();
      await beat(page, 1500);
      await ribbonTab(page, 'Analyze');
      await documentCommand(page, 'Check fit').click();
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await panel.getByRole('button', { name: /^Check fit/ }).click();
    },
    check: async (context) => {
      const { page, expect } = context;
      const panel = page.getByRole('region', { name: 'Assembly fit' });
      await expect(panel.getByRole('list', { name: 'Fit' })).toContainText(/Parts fit together\s*Pass/);
      await beat(page, 2000);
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
      for (const name of ['Base plate', 'Upper arm link', 'Forearm link', 'Shoulder motor']) await expect(await component(page, name)).toBeVisible();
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
