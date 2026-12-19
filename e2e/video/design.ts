/* Episode 1, Design: from the first sentence to a modeled base plate. */
import type { Locator, Page } from '@playwright/test';
import { workspacePath } from '../gate/environment';
import { documentCommand, expectRecorded, featureTree, nodePanel, openExactValues, saveDocumentNamed, treeNode, viewCommand } from '../journeys/shared';
import { beat, rest, said, scrollAlong, scrollThrough, type, type Actions } from './film';
import { armPlanCounts, armPlanParts, armPlanSize } from './plan';

const purpose = 'An industrial pick-and-place arm with a two-finger gripper for a classroom in Europe, 1 kg payload, 0.5 m reach, budget 300 euros';
const sentence = 'An industrial pick-and-place arm with a two-finger gripper, 1 kg payload, 0.5 m reach';

const viewportOf = (page: Page): Locator => page.getByRole('application', { name: '3D viewport' });
const layoutPanel = (page: Page): Locator => page.getByRole('complementary', { name: 'Layout' });
const layoutJoints = (page: Page): Locator => layoutPanel(page).getByRole('region', { name: 'Joints' }).getByRole('listitem');

/** Where the layout's points are on the page, in the order they were drawn. */
const layoutPoints = async (page: Page): Promise<{ x: number; y: number }[]> => {
  const box = (await viewportOf(page).boundingBox())!;
  const drawn = JSON.parse(await viewportOf(page).getAttribute('data-layout-points') ?? '{}') as Record<string, [number, number]>;
  return Object.values(drawn).map(([x, y]) => ({ x: box.x + x, y: box.y + y }));
};

export const project = 'Gripper arm';
export const assembly = 'Pick-and-place arm';

export const design: Actions = {
  S01: {
    actions: async ({ page }) => {
      await beat(page, 2500);
      await page.getByRole('textbox', { name: 'What are you building?' }).hover();
    },
    check: async ({ page, expect }) => {
      expect(new URL(page.url()).pathname).toBe(workspacePath);
      for (const name of ['Sketch a part', 'Lay out a machine', 'Use a starter', 'Measure something', 'Sample assembly']) {
        await expect(page.getByRole('button', { name })).toBeVisible();
      }
      await expect(page.getByRole('textbox', { name: 'What are you building?' })).toBeVisible();
    },
  },
  S02: {
    actions: async ({ page, expect }) => {
      await page.getByRole('button', { name: /^Switch project/ }).click();
      await page.getByRole('menuitem', { name: 'New project…' }).click();
      const dialog = page.getByRole('dialog', { name: 'New project' });
      await type(dialog.getByRole('textbox', { name: 'Project name' }), project);
      await type(dialog.getByRole('textbox', { name: 'Project purpose' }), purpose);
      // The box the narration points out is there, and left unticked: nothing is said about how any part is made.
      const printEverything = dialog.getByRole('checkbox', { name: 'I will 3D print every part I make' });
      await printEverything.hover();
      await expect(printEverything).not.toBeChecked();
      await beat(page);
      await dialog.getByRole('button', { name: 'Create project' }).click();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('button', { name: /^Switch project/ })).toContainText(project);
      await expect(page.getByRole('button', { name: /^Project purpose: / })).toContainText('pick-and-place');
    },
  },
  S03: {
    actions: async ({ page }) => {
      const charter = page.getByRole('region', { name: 'Project charter' });
      if (!await charter.isVisible()) await documentCommand(page, 'Proposals').click();
      await beat(page, 1500);
      await scrollThrough(page, charter, 1400, 380);
      const all = charter.getByRole('button', { name: /^Accept all \d+$/ });
      await all.scrollIntoViewIfNeeded();
      await said(page, 0.75);
      await all.click();
    },
    check: async ({ page, expect }) => {
      const charter = page.getByRole('region', { name: 'Project charter' });
      await expect(charter).toContainText('All reviewed');
      await expect(charter.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
    },
  },
  S04: {
    actions: async ({ page }) => {
      await type(page.getByRole('textbox', { name: 'What are you building?' }), sentence);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await beat(page, 1500);
      await page.getByRole('radio', { name: /industrial/i }).check();
      await said(page, 0.95);
      await page.getByRole('button', { name: 'Create blank design' }).click();
    },
    check: async (context) => {
      await context.expect(context.page.getByRole('region', { name: 'Active document' })).toContainText('Assembly');
      await expectRecorded(context, [['Payload', '1 kg', 'You said'], ['Reach', '0.5 m', 'You said']]);
    },
  },
  S05: {
    actions: async ({ page }) => {
      const proposed = page.getByRole('region', { name: /proposed (part|system) tree/i });
      await beat(page, 1500);
      await scrollAlong(page, proposed, 0.1, 0.7);
      const all = proposed.getByRole('button', { name: /^Accept all \d+$/ });
      await all.scrollIntoViewIfNeeded();
      await said(page, 0.85);
      await all.click();
      await beat(page);
      await documentCommand(page, 'Save').click();
    },
    check: async ({ page, expect }) => {
      await expect(await treeNode(page, 'Base plate')).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: `Saved ${assembly}` })).toBeVisible();
    },
  },
  S05b: {
    actions: async ({ page, expect }) => {
      await page.getByRole('tab', { name: 'Plan' }).click();
      const plan = page.getByRole('tabpanel', { name: 'Plan' });
      // The count is said first, while it is at the top of the plan.
      await expect(plan.getByText(/planned parts:/)).toBeInViewport();
      await said(page, 0.22);
      await scrollAlong(page, plan, 0.22, 0.92);
    },
    check: async ({ page, expect }) => {
      const plan = page.getByRole('tabpanel', { name: 'Plan' });
      const { standard, made } = armPlanCounts();
      // The plan has as many parts as the narration says here and the later episodes count against, some to buy and some to make.
      await expect(plan.getByText(/planned parts:/)).toHaveText(`${armPlanSize()} planned parts: ${standard} standard, ${made} to make.`);
      // Each part of the groups the narration names is in the plan, and is marked standard only where it is a part to buy.
      for (const part of armPlanParts().filter((entry) => ['Wrist', 'Gripper', 'Electrical'].includes(entry.group))) {
        const row = await treeNode(page, part.name);
        await expect(row, part.name).toBeVisible();
        if (part.standard) await expect(row, part.name).toContainText('Standard'); else await expect(row, part.name).not.toContainText('Standard');
      }
      // The list ends on screen with the last of the electronics.
      await expect(await treeNode(page, 'Cable harness')).toBeInViewport();
    },
  },
  S05c: {
    actions: async ({ page }) => {
      await documentCommand(page, 'Layout').click();
      const panel = layoutPanel(page);
      const card = panel.getByRole('region', { name: 'Starter layouts' }).getByRole('listitem').filter({ hasText: 'Industrial arm' });
      await card.scrollIntoViewIfNeeded();
      await said(page, 0.3);
      const view = (await viewportOf(page).boundingBox())!;
      await card.dragTo(viewportOf(page), { targetPosition: { x: view.width * 0.4, y: view.height * 0.75 } });
      await beat(page);
      // Seen from the front, with all of it in view.
      await page.getByRole('button', { name: 'Front', exact: true }).click();
      await viewCommand(page, 'Fit').click();
      await layoutJoints(page).first().scrollIntoViewIfNeeded();
      await said(page, 0.8);
    },
    check: async ({ page, expect }) => {
      // The column and three joints, and no motor chosen for anyone.
      await expect(layoutJoints(page)).toHaveCount(4);
      await expect(layoutJoints(page).filter({ hasText: 'No motor' })).toHaveCount(4);
    },
  },
  S05d: {
    actions: async (context) => {
      const { page, expect } = context;
      // A motor goes on the joint it is dropped on.
      await documentCommand(page, 'Standard parts').click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await type(parts.getByRole('searchbox', { name: 'Search parts' }), 'NEMA 17 stepper');
      const elbow = (await layoutPoints(page))[2]!;
      const box = (await viewportOf(page).boundingBox())!;
      await parts.getByRole('option', { name: /NEMA 17/ }).first().dragTo(viewportOf(page), { targetPosition: { x: elbow.x - box.x, y: elbow.y - box.y } });
      await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17/ })).toHaveCount(1);
      await documentCommand(page, 'Layout').click();
      const panel = layoutPanel(page);
      await expect(layoutJoints(page).filter({ hasText: 'No motor' })).toHaveCount(3);
      await said(page, 0.3);
      // A tension wire, clicked from the foot of the column over the elbow to the tool end.
      await panel.getByRole('button', { name: 'Cable', exact: true }).click();
      const points = await layoutPoints(page);
      for (const index of [0, 2, 4]) {
        await page.mouse.click(points[index]!.x, points[index]!.y);
        await beat(page, 500);
      }
      await panel.getByRole('button', { name: 'Finish cable' }).click();
      await said(page, 0.5);
      // One joint fewer.
      await layoutJoints(page).filter({ hasText: 'Wrist' }).getByRole('button', { name: /^Wrist/ }).click();
      await panel.getByRole('button', { name: 'Delete Wrist' }).click();
      await expect(layoutJoints(page)).toHaveCount(3);
      await said(page, 0.68);
    },
    check: async (context) => {
      const { page, expect } = context;
      // Changed our mind: Undo takes back the joint, the wire, the motor and then the starter itself.
      for (let step = 0; step < 4; step += 1) {
        await documentCommand(page, 'Undo').click();
        await beat(page, 700);
      }
      await expect.poll(async () => (await layoutPoints(page)).length).toBe(0);
      await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17/ })).toHaveCount(0);
      await layoutPanel(page).getByRole('button', { name: 'Close layout' }).click();
      await saveDocumentNamed(context, assembly);
      await rest(page);
    },
  },
  S06: {
    actions: async ({ page }) => {
      await (await treeNode(page, 'Base plate')).click();
      await beat(page);
      await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
      await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
      await beat(page);
      await page.getByRole('combobox', { name: 'Manufacturing process' }).hover();
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Isolated part');
      // Nothing has said how it is made, so nothing is assumed.
      await expect(page.getByRole('combobox', { name: 'Manufacturing process' })).toHaveValue('');
      await expect(page.getByRole('button', { name: 'Recommend fabrication' })).toBeDisabled();
    },
  },
  S07: {
    actions: async ({ page, expect }) => {
      await documentCommand(page, 'New sketch').click();
      await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
      await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
      // The view turns to face the plane, and points are read through where it ends up.
      await expect(viewportOf(page)).toHaveAttribute('data-scene-ready', 'true');
      await page.waitForTimeout(700);
      const box = (await viewportOf(page).boundingBox())!;
      const panel = (await page.getByRole('region', { name: 'Sketch', exact: true }).boundingBox())!;
      // The origin is in the middle of the drawing area the sketch panel leaves clear.
      const origin = { x: (box.x + panel.x) / 2, y: box.y + box.height / 2 };
      const at = (right: number, up: number): [number, number] => [origin.x + right, origin.y - up];
      // Drawn by hand, from the origin out to roughly the size wanted.
      await page.mouse.move(...at(0, 0));
      await page.mouse.down();
      await page.mouse.move(...at(170, 110), { steps: 12 });
      await page.mouse.up();
      await expect(page.getByRole('region', { name: 'Sketch', exact: true }).getByRole('status')).toContainText('2 sizes or positions left');
      await said(page, 0.45);
      // The Dimension tool: pick a side, then click where its value goes.
      await page.getByRole('button', { name: 'Dimension', exact: true }).click();
      for (const [side, label, length] of [[at(85, 0), at(85, -55), '100'], [at(0, 55), at(-55, 55), '80']] as const) {
        await page.mouse.click(...side);
        await page.mouse.click(...label);
        await type(page.getByRole('textbox', { name: /^Distance/ }), length);
        await page.getByRole('textbox', { name: /^Distance/ }).press('Enter');
        await beat(page);
      }
      await page.keyboard.press('Escape');
    },
    check: async ({ page, expect }) => {
      await expect(page.getByRole('region', { name: 'Sketch', exact: true }).getByRole('status')).toContainText('Fully defined');
      await viewCommand(page, 'Fit').click();
      await rest(page);
      await beat(page, 1500);
      await page.getByRole('button', { name: 'Finish sketch' }).first().click();
      // The ribbon changes under the pointer and would otherwise open a tooltip there.
      await rest(page);
      await expect(await featureTree(page)).toContainText('fully defined');
    },
  },
  S08: {
    actions: async (context) => {
      const { page } = context;
      await page.getByRole('button', { name: 'Extrude' }).first().click();
      const depth = page.getByRole('textbox', { name: /Extrusion depth/ });
      const before = await depth.inputValue();
      // Framing the preview moves the view once.
      await page.waitForTimeout(700);
      // Pulled on the model, then set to the exact figure.
      const grip = (await page.getByRole('slider', { name: 'Depth handle' }).boundingBox())!;
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - 60, { steps: 12 });
      await page.mouse.up();
      await context.expect(depth).not.toHaveValue(before);
      await said(page, 0.35);
      await type(depth, '8');
      await page.getByRole('button', { name: 'Create extrusion' }).click();
      await beat(page);
      await saveDocumentNamed(context, 'Base plate');
    },
    check: async ({ page, expect }) => {
      const weight = page.getByRole('group', { name: 'Weight', exact: true });
      await expect(weight).toContainText(/81\.\d+ g/);
      await expect(weight).toContainText('Solid');
      await expect(page.getByRole('combobox', { name: 'Manufacturing process' })).toHaveValue('');
    },
  },
  S09: {
    actions: async (context) => {
      const { page } = context;
      await documentCommand(page, 'Hole').click();
      await said(page, 0.15);
      // Clicked onto the top face, then set to the middle exactly.
      const view = (await viewportOf(page).boundingBox())!;
      await page.mouse.click(view.x + view.width / 2, view.y + view.height / 2);
      await context.expect(page.getByRole('combobox', { name: 'Start face' }).locator('option:checked')).toHaveText('Top face');
      await said(page, 0.35);
      await openExactValues(page);
      await type(page.getByRole('textbox', { name: /Center X/ }), '50');
      await type(page.getByRole('textbox', { name: /Center Y/ }), '40');
      await type(page.getByRole('textbox', { name: /Diameter/ }), '5');
      await page.getByRole('button', { name: 'Create hole' }).click();
      await context.expect(page.getByRole('contentinfo')).toContainText('Hole made');
      await beat(page);
      await saveDocumentNamed(context, 'Base plate');
    },
    check: async ({ page, expect }) => {
      await expect(await featureTree(page)).toContainText('Hole 1');
    },
  },
};
