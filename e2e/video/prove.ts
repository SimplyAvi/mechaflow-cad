/* Episode 2, Prove: study the plate, decide how to make it, check and draw it, assemble the arm,
 * pick standard parts. */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { StepContext } from '../gate/types';
import { assemblySummary, component, documentCommand, featureTree, nodePanel, ribbonTab, saveDocumentNamed, systemTree, treeNode } from '../journeys/shared';
import { assembly } from './design';
import { beat, outputDirectory, rest, said, scrollThrough, type, type Actions } from './film';
import { quicken } from './pointer';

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
  await saveDocumentNamed(context, name);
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
      await saveDocumentNamed(context, 'Base plate');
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
      await saveDocumentNamed(context, 'Base plate');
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
      await saveDocumentNamed(context, 'Base plate');
    },
  },
  S14: {
    actions: async ({ page, expect }) => {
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
      await asked.fill('100');
      await study.getByRole('button', { name: 'Set', exact: true }).click();
      await expect(key).toContainText('(100 needed');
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
      await saveDocumentNamed(context, assembly);
    },
    check: async ({ page, expect }) => {
      for (const name of ['Base plate', 'Upper arm link', 'Forearm link']) await expect(await treeNode(page, name)).toContainText('Placed');
      // The total says how much of the plan it stands for.
      await expect(await assemblySummary(page)).toContainText(/Counts 3 of \d+ planned parts/);
    },
  },
  S17: {
    actions: async (context) => {
      const { page } = context;
      await mate(page, ['Base plate', '+Z face'], ['Upper arm link', '−Z face'], 'Z');
      await beat(page);
      await mate(page, ['Upper arm link', '+X face'], ['Forearm link', '−X face'], 'Y');
      await saveDocumentNamed(context, assembly);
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
      for (const [joint, degrees] of [['Revolute 1', '35'], ['Revolute 2', '-40']]) {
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
      await saveDocumentNamed(context, assembly);
    },
  },
  S21: {
    actions: async ({ page }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      if (!await parts.isVisible()) await documentCommand(page, 'Standard parts').click();
      await (await component(page, 'Shoulder motor')).click();
      if (!await parts.isVisible()) await documentCommand(page, 'Standard parts').click();
      await parts.getByRole('button', { name: 'Check', exact: true }).click();
      await type(parts.getByRole('textbox', { name: /^Torque/ }), '5');
      await parts.getByRole('button', { name: 'Check against rating' }).click();
    },
    check: async ({ page, expect }) => {
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await expect(parts.getByRole('region', { name: /^Selection check/ }).getByRole('status')).toContainText('Over rating');
      await beat(page, 3500);
      await parts.getByRole('button', { name: 'Materials' }).click();
      await expect(parts.getByRole('table')).toContainText('NEMA 17');
      await beat(page, 2500);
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
      await saveDocumentNamed(context, 'Base plate');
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
    },
    check: async (context) => {
      const { page, expect } = context;
      await expect(await featureTree(page)).toContainText('M5');
      await saveDocumentNamed(context, assembly);
    },
  },
};
