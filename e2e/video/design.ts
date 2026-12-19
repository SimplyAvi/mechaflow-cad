/* Episode 1, Design: from the first sentence to a modeled base plate. */
import { workspacePath } from '../gate/environment';
import { documentCommand, expectRecorded, featureTree, nodePanel, openCoordinates, openExactValues, saveDocumentNamed, treeNode, viewCommand } from '../journeys/shared';
import { beat, rest, said, scrollAlong, scrollThrough, type, type Actions } from './film';
import { armPlanCounts, armPlanParts, armPlanSize } from './plan';

const purpose = 'An industrial pick-and-place arm with a two-finger gripper for a classroom in Europe, 1 kg payload, 0.5 m reach, budget 300 euros';
const sentence = 'An industrial pick-and-place arm with a two-finger gripper, 1 kg payload, 0.5 m reach';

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
    actions: async ({ page }) => {
      await documentCommand(page, 'New sketch').click();
      await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
      await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
      for (const [u, v] of [[0, 0], [60, 45]]) {
        await openCoordinates(page);
        await type(page.getByRole('textbox', { name: /Point U/ }), String(u));
        await type(page.getByRole('textbox', { name: /Point V/ }), String(v));
        await page.getByRole('button', { name: 'Add point' }).click();
        await beat(page);
      }
      const elements = page.getByRole('navigation', { name: 'Sketch elements' });
      for (const [line, length] of [['Line 1', '100'], ['Line 2', '80']]) {
        await page.getByRole('button', { name: 'Select', exact: true }).click();
        await elements.getByRole('button', { name: new RegExp(`^${line}\\b`) }).click();
        await page.getByRole('button', { name: 'Dimension', exact: true }).click();
        await type(page.getByRole('textbox', { name: /Distance/ }), length!);
        await page.getByRole('button', { name: 'Apply dimension' }).click();
        await beat(page);
      }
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
      await type(page.getByRole('textbox', { name: /Extrusion depth/ }), '8');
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
      await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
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
