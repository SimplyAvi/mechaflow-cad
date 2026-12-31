import { readFileSync, writeFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { Step, StepContext } from '../gate/types';
import { armPlanSize } from '../video/plan';
import { PAGES } from '../../src/measure/photo/layout';
import { aroundOval, dotPlaces, edgePlaces, FOREARM, onSheet, render, seenAt, shots, sizeAt } from '../../src/measure/photo/scene';
import { SIDE_ASKED } from '../../src/measure/photo/viewpoint';
import { SAMPLE_ARMS, sampleObject, sampleShots, trueSize } from '../../src/measure/sample/arms';
import { toPng } from '../gate/png';
import { cockpitPath, workspacePath } from '../gate/environment';
import {
  addPart, canvas, labelSelectedPart, openAssembly, openAuthoringTools, openCockpit, openMode,
  openProjectBrowser, selectPart, startNewSession, type Shape,
} from './cockpit';

export interface PartSpec {
  name: string;
  shape: Shape;
}

export interface JointSpec {
  child: string;
  parent: string;
  type: 'fixed' | 'revolute' | 'prismatic' | 'tool mount';
}

/** A requirement the app must record: its label, value and where it says the value came from. */
export type Recorded = [label: string, value: string, source: 'You said' | 'Inferred' | 'Assumed'];

export const stateSentence = async (scope: Locator, sentence: string, submit: string): Promise<void> => {
  await scope.getByRole('textbox', { name: 'What are you building?' }).fill(sentence);
  await scope.getByRole('button', { name: submit, exact: true }).click();
};

export const expectRecorded = async ({ page, expect }: StepContext, recorded: Recorded[]): Promise<void> => {
  const list = await requirementList(page);
  for (const [label, value, source] of recorded) {
    const row = list.getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });
    await expect(row).toContainText(value);
    await expect(row).toContainText(source);
  }
};

export const openAndState = (id: string, sentence: string, summary: RegExp[], kind: RegExp, recorded: Recorded[]): Step => ({
  id: `${id}.intent`,
  title: 'State what you are building and start a design that records it',
  run: async (context) => {
    const { page, expect } = context;
    await openCockpit(context);
    await stateSentence(page.locator('body'), sentence, 'Start design');
    await page.getByRole('radio', { name: kind }).check();
    await page.getByRole('button', { name: 'Create blank design' }).click();
    const task = page.getByLabel('Active task');
    for (const fact of summary) await expect(task).toContainText(fact);
    await expectRecorded(context, recorded);
  },
});

export const askKind = (id: string, vague: string, kinds: RegExp[]): Step => ({
  id: `${id}.asks-kind`,
  title: 'The app asks which kind you mean before designing',
  run: async (context) => {
    const { page, expect } = context;
    await openCockpit(context);
    const task = page.getByLabel('Active task');
    const before = await task.innerText();
    await stateSentence(page.locator('body'), vague, 'Start design');
    const question = page.getByRole('group', { name: /what kind|which kind/i });
    for (const kind of kinds) {
      await expect(question.getByRole('radio', { name: kind })).toBeVisible();
      await expect(question.getByRole('radio', { name: kind })).not.toBeChecked();
    }
    // Asking changes nothing until the question is answered.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(question).toHaveCount(0);
    await expect(task).toHaveText(before, { useInnerText: true });
  },
});

export const blankProject = (id: string): Step => ({
  id: `${id}.blank-project`,
  title: 'A new design starts empty instead of copying the demo arm',
  run: async (context) => {
    const { page, expect } = context;
    await openCockpit(context);
    await expect(page.getByLabel('Active task')).not.toContainText(/preserved task/i);
    await expect(page.getByRole('button', { name: /Select .* geometry/ })).toHaveCount(0);
  },
});

export const workspaceIntent = (id: string, sentence: string, kind: RegExp, recorded: Recorded[]): Step => ({
  id: `${id}.workspace-intent`,
  title: 'Start a blank design in the 3D workspace; its requirements survive a reload',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(dialog, sentence, 'Continue');
    await dialog.getByRole('radio', { name: kind }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Assembly');
    await expectRecorded(context, recorded);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

    await page.reload();
    await expectRecorded(context, recorded);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const crossReference = (id: string, sentence: string, kind: RegExp, requirement: string): Step => ({
  id: `${id}.cross-reference`,
  title: `Cross-reference the ${requirement.toLowerCase()} requirement and record a reasoned judgement that survives a reload`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(dialog, sentence, 'Continue');
    await dialog.getByRole('radio', { name: kind }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();

    const requirements = await requirementList(page);
    await requirements.getByRole('button', { name: `Link a reference to ${requirement}` }).click();
    const panel = page.getByRole('complementary', { name: 'References' });
    await panel.getByRole('searchbox', { name: 'Search references' }).fill('safety factor');
    const rule = 'Prompt for an explicit safety factor target';
    await panel.getByRole('button', { name: `Link ${rule}` }).click();
    await panel.getByRole('combobox', { name: `Compliance with ${rule}` }).selectOption('does-not-meet');
    await panel.getByRole('textbox', { name: `Reason for ${rule}` }).fill('No safety factor target is set yet.');
    await panel.getByRole('button', { name: 'Record' }).click();
    const recorded = requirements.getByRole('button', { name: `${rule}: Does not meet` });
    await expect(recorded).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

    await page.reload();
    // A reloaded design opens on its tree.
    await showTab(page, 'Requirements');
    await recorded.click();
    await expect(panel.getByRole('textbox', { name: `Reason for ${rule}` })).toHaveValue('No safety factor target is set yet.');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const buildParts = (id: string, parts: PartSpec[]): Step => ({
  id: `${id}.parts`,
  title: 'Build the labeled parts in their own assembly and find them in the model tree',
  run: async (context) => {
    const { page, expect, memory } = context;
    await openAuthoringTools(context);
    await page.getByRole('region', { name: 'Create parts and equipment' })
      .getByRole('button', { name: 'New assembly' }).click();
    const [first, ...rest] = parts;
    await labelSelectedPart(context, first!.name);
    for (const part of rest) await addPart(context, part.shape, part.name);

    const browser = await openProjectBrowser(context);
    // A blank design has one assembly, so there is no assembly selector to read it from.
    memory.assembly = await page.getByRole('region', { name: 'Interactive visual CAD authoring workspace' })
      .getByRole('heading', { level: 2 }).innerText();
    for (const part of parts) {
      await expect(browser.getByRole('button').filter({ has: page.getByText(part.name, { exact: true }) })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /Select .* geometry/ })).toHaveCount(parts.length);
  },
});

export const solidsRender = (id: string, parts: PartSpec[]): Step => ({
  id: `${id}.solids-render`,
  title: 'Every part renders a solid with area in the 3D view',
  run: async (context) => {
    const { page, expect } = context;
    await openAssembly(context);
    for (const part of parts) {
      const solid = page.getByRole('button', { name: `Select ${part.name} geometry`, exact: true });
      await expect(solid).toBeVisible();
      // Faces, not the text label, must cover real screen area.
      await expect.poll(() => solid.evaluate((element) => Array.from(element.querySelectorAll('polygon, ellipse'))
        .filter((face) => {
          const box = face.getBoundingClientRect();
          return box.width > 4 && box.height > 4;
        }).length)).toBeGreaterThanOrEqual(2);
    }
  },
});

export const editDimension = (id: string, part: string, metres: number): Step => ({
  id: `${id}.dimension`,
  title: `Dimension a part exactly (${part})`,
  run: async (context) => {
    const { page, expect } = context;
    await selectPart(context, part);
    await page.getByRole('combobox', { name: 'Project authoring units' }).selectOption('mm');
    const millimetres = String(metres * 1000);
    await page.getByRole('spinbutton', { name: 'length in mm' }).fill(millimetres);
    await expect(canvas(page).locator('xpath=..')).toContainText(`L ${millimetres} mm`);
  },
});

export const joinParts = (id: string, joints: JointSpec[]): Step => ({
  id: `${id}.joints`,
  title: 'Assemble the parts into a chain with named joint types',
  run: async (context) => {
    const { page, expect } = context;
    const parent = page.getByRole('combobox', { name: 'Selected part parent' });
    const type = page.getByRole('combobox', { name: 'Selected part joint type' });
    // Clear the links added automatically at creation so no temporary cycle blocks the chain.
    for (const joint of joints) {
      await selectPart(context, joint.child);
      await parent.selectOption('');
    }
    for (const joint of joints) {
      await selectPart(context, joint.child);
      await parent.selectOption({ label: joint.parent });
      await type.selectOption({ label: joint.type });
    }
    for (const joint of joints) {
      await selectPart(context, joint.child);
      await expect(parent.locator('option:checked')).toHaveText(joint.parent);
      await expect(type.locator('option:checked')).toHaveText(joint.type);
    }
  },
});

export const wire = (id: string, from: string, to: string): Step => ({
  id: `${id}.wiring`,
  title: `Route a visible wire from ${from} to ${to}`,
  run: async (context) => {
    const { page, expect } = context;
    await selectPart(context, from);
    await page.getByRole('combobox', { name: 'Wire route target part' }).selectOption({ label: to });
    await page.getByRole('button', { name: 'Route visible wire' }).click();
    await expect(page.getByRole('list', { name: 'Visible wire routes' })).toContainText(`${from} to ${to} wire route`);
  },
});

/** Gives the open part a connector on its top face, from one of the panel's kinds. */
export const addConnector = async (context: StepContext, part: string, kind: string): Promise<void> => {
  const { page, expect } = context;
  await documentCommand(page, 'Connector').click();
  const form = page.getByRole('region', { name: 'New connector' });
  await form.getByRole('combobox', { name: /^Kind/ }).selectOption({ label: kind });
  await form.getByRole('combobox', { name: /^Face/ }).selectOption({ label: 'Top face' });
  await form.getByRole('button', { name: 'Add connector' }).click();
  await expect(page.getByRole('region', { name: 'Selected connector' })).toBeVisible();
  await saveDocumentNamed(context, part);
};

const openWiring = async ({ page, expect }: StepContext): Promise<Locator> => {
  await documentCommand(page, 'Wiring').click();
  const panel = page.getByRole('complementary', { name: 'Wiring' });
  await expect(panel).toBeVisible();
  return panel;
};

export const nets = (id: string, from: string, to: string, expected: RegExp[]): Step => ({
  id: `${id}.nets`,
  title: `Wiring names the ports and nets ${from} actually needs`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await modelLink(context, { name: to, size: [60, 40, 12] });
    await addConnector(context, to, 'Controller motor output');
    await modelLink(context, { name: from, size: [42, 42, 30] });
    await addConnector(context, from, 'Servo or motor with driver');

    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, `${from} harness`);
    await insertSaved(page, aluminumPart(to));
    // Clear of the first, 60 mm long, along X.
    await insertSaved(page, aluminumPart(from), 80);

    const panel = await openWiring(context);
    // Pins with the same label are already paired.
    await panel.getByRole('button', { name: 'Connect 3 pins' }).click();
    const list = panel.getByRole('table', { name: /nets/i });
    for (const net of expected) await expect(list.getByRole('row', { name: net })).toBeVisible();

    await saveDocumentNamed(context, `${from} harness`);
    await page.reload();
    await openWiring(context);
    for (const net of expected) await expect(list.getByRole('row', { name: net })).toBeVisible();
    await leaveWorkspace(context);
  },
});

export const harness = (id: string, from: string, to: string): Step => ({
  id: `${id}.harness`,
  title: 'The cable is routed, checked over the joint travel, and exported as a parts list and WireViz file',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    await openWorkspace(context);
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(`${from} harness`);
    await documentCommand(page, 'Mate').click();
    const form = page.getByRole('region', { name: 'New mate' });
    await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: to });
    await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+X face' });
    await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: from });
    await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−X face' });
    await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Slider' });
    await form.getByRole('combobox', { name: 'Axis' }).selectOption({ label: 'X' });
    await form.getByRole('textbox', { name: 'Travel limit minimum' }).fill('0');
    await form.getByRole('textbox', { name: 'Travel limit maximum' }).fill('80');
    await form.getByRole('button', { name: 'Create mate' }).click();
    await expect(form).toBeHidden();

    const panel = await openWiring(context);
    const runs = panel.getByRole('list', { name: 'Cable runs' });
    await runs.getByRole('button', { name: new RegExp(from) }).click();
    // Moving the joint pulls on the wire, so the route must be longer than it is at rest.
    const millimetres = async (term: string | RegExp) => Number.parseFloat(await runs.getByRole('term').filter({ hasText: term })
      .locator('xpath=following-sibling::dd').innerText());
    await expect(runs.getByRole('term').filter({ hasText: 'Longest over Slider 1' })).toBeVisible();
    expect(await millimetres('Longest over')).toBeGreaterThan(await millimetres('Path now'));

    const route = runs.getByRole('form', { name: /^Route from/ });
    const cut = route.getByRole('textbox', { name: 'Cut length (mm)' });
    await cut.fill('10');
    await route.getByRole('button', { name: 'Apply route' }).click();
    await expect(runs).toContainText('Too short');
    await cut.fill('');
    await route.getByRole('button', { name: 'Apply route' }).click();
    await expect(runs).not.toContainText('Too short');

    const exported = async (button: string, file: string): Promise<string> => {
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: button }).click();
      await (await download).saveAs(outputPath(file));
      return readFileSync(outputPath(file), 'utf8');
    };
    await expect(panel.getByRole('table', { name: /bill of materials/i }).getByRole('row', { name: /AWG.*wire/ }).first()).toBeVisible();
    const yaml = await exported('Download WireViz', `${id}.harness.yml`);
    for (const section of ['connectors:', 'cables:', 'connections:', 'pinlabels:']) expect(yaml).toContain(section);
    expect(await exported('Download CSV', `${id}.harness-bom.csv`)).toContain('Cut length (mm)');

    await saveDocumentNamed(context, `${from} harness`);
    await leaveWorkspace(context);
  },
});

/** A cable is drawn as thick as its wires make it and judged against the exact solid of every part: clear of
 * them it passes, and put through a part with no opening it fails, with Show me, in the panel and in Checks. */
export const wireSolids = (id: string, from: string): Step => ({
  id: `${id}.wire-solids`,
  title: 'A cable through a part with no opening fails with Show me, and passes when it goes clear of the parts',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(`${from} harness`);
    const panel = await openWiring(context);
    const runs = panel.getByRole('list', { name: 'Cable runs' });
    // Worked out as soon as Wiring is open, with no button to find: the harness of the last step goes clear of both parts.
    await expect(runs).toContainText('meets no part along its route');
    await expect(runs.getByText('Pass', { exact: true })).toBeVisible();
    await expect(panel).not.toContainText('Collisions with solids');

    // A waypoint inside the motor puts the cable through it, and the motor has no opening.
    await runs.getByRole('button', { name: new RegExp(from) }).click();
    const route = runs.getByRole('form', { name: /^Route from/ });
    await route.getByRole('button', { name: 'Add waypoint' }).click();
    await route.getByRole('combobox', { name: 'Waypoint 1 component' }).selectOption({ label: from });
    for (const [axis, value] of [['X', '21'], ['Y', '21'], ['Z', '15']]) await route.getByRole('textbox', { name: `Waypoint 1 ${axis} (mm)` }).fill(value);
    await route.getByRole('button', { name: 'Apply route' }).click();
    // In and out of the motor are two places the cable meets it.
    await expect(runs.getByText(new RegExp(`cable runs through .* of ${from}`)).first()).toBeVisible();
    await expect(runs).toContainText(`${from} has no opening there`);
    await expect(runs).toContainText(/Move a waypoint so the cable goes round/);
    await runs.getByRole('button', { name: new RegExp(`^Show me: .*goes through ${from}`) }).first().click();
    await expect(page.getByRole('application', { name: '3D viewport' })).toHaveAttribute('data-fit-marks', /^[1-9]/);

    // The same finding is in the Checks panel, and the part is marked in the tree.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const row = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: `goes through ${from}` }).first();
    await expect(row).toContainText('Fail');
    await expect(row).toContainText(/Suggested fix/);
    await expect((await featureTree(page)).getByRole('button', { name: new RegExp(`^${from}`) })).toHaveAccessibleDescription(/Fail/);

    // Taking the waypoint back is one Undo, and the cable is clear again.
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Undo').click();
    await documentCommand(page, 'Wiring').click();
    await expect(page.getByRole('complementary', { name: 'Wiring' }).getByRole('list', { name: 'Cable runs' })).toContainText('meets no part along its route');
    await leaveWorkspace(context);
  },
});

/** A cable meets a part with no opening: pin a point on the part in the view, review what is proposed (a groove for a cable
 * that lies along a surface, a hole for one that goes through a wall), accept it, and the cable passes; the part's drawing
 * carries the callout, and one Undo takes an acceptance back. */
export const wirePassage = (id: string, controller: string, part: string): Step => ({
  id: `${id}.wire-passage`,
  title: 'Pin a point on a part a cable meets, review the groove or hole proposed for it, and see the cable pass and the drawing follow',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    // A controller, the part, and a second controller: the cable runs from one to the other over the part.
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, 'Cable passage');
    // In a row along X, 20 mm apart, so the cable between the two controllers runs over the part.
    for (const [name, x] of [[controller, 0], [part, 80], [controller, 142]] as const) await insertSaved(page, aluminumPart(name), x);

    const panel = await openWiring(context);
    await panel.getByRole('combobox', { name: 'From' }).selectOption({ index: 1 });
    await panel.getByRole('combobox', { name: 'To' }).selectOption({ index: 2 });
    await panel.getByRole('button', { name: 'Connect 3 pins' }).click();
    const runs = panel.getByRole('list', { name: 'Cable runs' });
    // The cable runs straight over the part and sinks into its top a little.
    await expect(runs).toContainText(`${part} has no opening there`);
    const openings = panel.getByRole('region', { name: 'Openings for cables' });
    const viewport = page.getByRole('application', { name: '3D viewport' });
    const queue = page.getByRole('complementary', { name: 'Proposals' });

    /** Pin the part where it is in the view: its own inspector is put away first so it is not in the way of the click. */
    const pinPart = async () => {
      await (await featureTree(page)).getByRole('button', { name: new RegExp(`^${part}`) }).click();
      await expect(viewport).toHaveAttribute('data-grab-point', /,/);
      const [x, y] = (await viewport.getAttribute('data-grab-point'))!.split(',').map(Number) as [number, number];
      await page.getByRole('region', { name: 'Selected solid' }).getByRole('button', { name: 'Clear selection' }).click();
      await openings.getByRole('button', { name: /^(Pin a point on a part|Pin another point)$/ }).click();
      await expect(openings.getByRole('button', { name: 'Stop pinning' })).toHaveAttribute('aria-pressed', 'true');
      const box = (await viewport.boundingBox())!;
      await page.mouse.click(box.x + x, box.y + y);
      await expect(viewport).toHaveAttribute('data-pinned', 'true');
      return openings.getByRole('group', { name: `Where cables cross ${part}` });
    };

    // Lying along a surface, it is offered a groove, not a hole, and nothing is changed until the review is accepted.
    const along = await pinPart();
    await expect(along).toContainText('with no opening');
    await expect(along).toContainText('lies along the surface');
    await expect(along.getByRole('button', { name: /^Review a [\d.]+ mm hole$/ })).toHaveCount(0);
    await along.getByRole('button', { name: /^Review a [\d.]+ mm groove$/ }).click();
    const groove = queue.getByRole('article', { name: new RegExp(`Cut a groove for the .* cable in ${part}`) });
    await expect(groove).toContainText(/wide groove, straight along X/);
    await expect(groove).toContainText('Wire heat is not looked at');
    await groove.getByRole('button', { name: 'Accept', exact: true }).click();
    await openWiring(context);
    await expect(runs).toContainText('meets no part along its route');
    await expect(runs).not.toContainText(`${part} has no opening there`);

    // Taken through the part, it is offered a hole through the wall, drilled where the cable goes through.
    await runs.getByRole('button', { name: /Controller/ }).first().click();
    const route = runs.getByRole('form', { name: /^Route from/ });
    for (const [n, point] of [[1, ['-10', '21', '15']], [2, ['52', '21', '15']]] as const) {
      await route.getByRole('button', { name: 'Add waypoint' }).click();
      await route.getByRole('combobox', { name: `Waypoint ${n} component` }).selectOption({ label: part });
      for (const [k, axis] of ['X', 'Y', 'Z'].entries()) await route.getByRole('textbox', { name: `Waypoint ${n} ${axis} (mm)` }).fill(point[k]!);
    }
    await route.getByRole('button', { name: 'Apply route' }).click();
    await expect(runs).toContainText(`${part} has no opening there`);
    const through = await pinPart();
    await expect(through).toContainText('with no opening');
    await through.getByRole('button', { name: /^Review a [\d.]+ mm hole$/ }).click();
    const hole = queue.getByRole('article', { name: new RegExp(`Drill a hole for the .* cable in ${part}`) });
    await expect(hole).toContainText(/Ø[\d.]+ mm hole takes the bundle with 0\.2 mm to spare/);
    await expect(hole).toContainText('so the hole callout appears with no edit');
    await hole.getByRole('button', { name: 'Accept', exact: true }).click();
    await openWiring(context);
    await expect(runs).toContainText(new RegExp(`goes through the [\\d.]+ mm hole in ${part}`));
    await expect(runs).not.toContainText(`${part} has no opening there`);
    await expect(openings.getByRole('group', { name: `Where cables cross ${part}` })).toContainText('Nothing to add');

    // The part's drawing carries the callout, with no edit.
    await (await featureTree(page)).getByRole('button', { name: new RegExp(`^${part}`) }).click();
    await page.getByRole('region', { name: 'Selected solid' }).getByRole('button', { name: 'Open part', exact: true }).click();
    await documentCommand(page, '2D drawing').click();
    await expect(page.getByRole('region', { name: `2D drawing ${part}` }).getByRole('img', { name: `2D drawing of ${part}` })).toContainText(/Ø[\d.]+ THRU/);
    await page.getByRole('button', { name: 'Close drawing' }).click();
    await page.getByRole('button', { name: /^Cable passage/ }).click();

    // One Undo takes the hole back, and the cable is blocked again.
    await documentCommand(page, 'Undo').click();
    if (!await panel.isVisible()) await openWiring(context);
    await expect(runs).toContainText(`${part} has no opening there`);
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Proposals/ }).click();
    await expect(hole).toContainText('To review');
    await leaveWorkspace(context);
  },
});

/** A wire's heat is estimated from the current entered for it, against the part it goes through: with no current
 * the cable reads Not checked, and a warm wire through PETG is given a larger opening or a sleeve, with its working. */
export const wireHeat = (id: string, to: string, from: string): Step => ({
  id: `${id}.wire-heat`,
  title: 'A warm wire through PETG gets a larger opening or a sleeve with its working, and with no current the heat reads Not checked',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await modelLink(context, { name: to, size: [60, 40, 12] });
    await addConnector(context, to, 'Controller motor output');
    await documentCommand(page, 'New part').click();
    await nameDocument(context, from);
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await extrudeBlock(context, [42, 42, 30]);
    await saveDocumentNamed(context, from);
    await addConnector(context, from, 'Servo or motor with driver');

    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, `${from} heat harness`);
    await insertSaved(page, aluminumPart(to));
    await insertSaved(page, new RegExp(`^${from}\\s*Generic PETG printed polymer`), 80);
    const panel = await openWiring(context);
    await panel.getByRole('button', { name: 'Connect 3 pins' }).click();
    const runs = panel.getByRole('list', { name: 'Cable runs' });

    // No current is entered for any wire, so the heat is not checked, however clear of the parts the cable goes.
    await expect(runs).toContainText('No current is entered for');
    await expect(runs).toContainText('A cable is not passed while one of its wires has not been looked at');
    await expect(runs.getByText('Not checked', { exact: true }).first()).toBeVisible();

    // Each wire says what it carries. The two that carry the power are warm 20 AWG wires; the signal wire hardly carries any.
    const currents = panel.getByRole('textbox', { name: /^Current of / });
    await expect(currents).toHaveCount(3);
    for (const [index, amps] of ['10', '10', '50 mA'].entries()) {
      await currents.nth(index).fill(amps);
      await currents.nth(index).press('Enter');
    }
    await expect(runs).toContainText(/warmest wire, .*, is estimated at 78\.5 °C/);
    await expect(runs).toContainText('It meets no part');

    // A waypoint inside the PETG part puts the cable through it: too warm for the plastic, which is given a way through.
    await runs.getByRole('button', { name: new RegExp(from) }).click();
    const route = runs.getByRole('form', { name: /^Route from/ });
    await route.getByRole('button', { name: 'Add waypoint' }).click();
    await route.getByRole('combobox', { name: 'Waypoint 1 component' }).selectOption({ label: from });
    for (const [axis, value] of [['X', '21'], ['Y', '21'], ['Z', '15']]) await route.getByRole('textbox', { name: `Waypoint 1 ${axis} (mm)` }).fill(value);
    await route.getByRole('button', { name: 'Apply route' }).click();
    await expect(runs).toContainText(/Generic PETG printed polymer, whose heat deflection temperature is 70 °C/);
    await expect(runs).toContainText(/kept 10 °C under that: 60 °C/);
    await expect(runs).toContainText(/an opening at least \d+(\.\d+)? mm across where it goes through .*, or a sleeve or grommet rated for at least 79 °C/);
    await expect(runs).toContainText(/estimate/);
    // The working is one click away, with where it comes from.
    const working = runs.locator('.run-parts.is-fail').filter({ hasText: 'heat deflection' }).locator('details.figure-working');
    await working.locator('summary').click();
    await expect(working).toContainText('Allied Wire & Cable');
    await expect(working).toContainText(/\(65 °C\) × \(10 A ÷ 13 A\)²/);
    await expect(working).toContainText('Not a thermal simulation');

    // The same finding is in the Checks panel.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const row = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'cable heat' }).first();
    await expect(row).toContainText('Fail');
    await expect(row).toContainText(/Suggested fix/);

    // Less current, and the plastic has nothing to fear.
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Wiring').click();
    for (const index of [0, 1]) {
      await currents.nth(index).fill('3');
      await currents.nth(index).press('Enter');
    }
    await expect(runs).not.toContainText('rated for at least');
    await expect(runs).toContainText(/stays 10 °C under its heat limit/);
    await leaveWorkspace(context);
  },
});

const saveThenReopen = async (context: StepContext, fileName: string, parts: PartSpec[]): Promise<void> => {
  const { page, expect, memory, outputPath } = context;
  await openAuthoringTools(context);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export .mfcad' }).click();
  memory.projectFile = outputPath(fileName);
  await (await download).saveAs(memory.projectFile);

  await startNewSession(context);
  const browser = await openProjectBrowser(context);
  await browser.getByLabel('Open existing MechaFlow project file').setInputFiles(memory.projectFile);
  await expect(browser.getByText(/^Opened .* from /)).toBeVisible();
  await expect(page.getByLabel('Active task')).toContainText('backend');
  await openAssembly(context);
  for (const part of parts) {
    await expect(page.getByRole('button', { name: `Select ${part.name} geometry`, exact: true })).toBeVisible();
  }
};

export const saveAndReopen = (id: string, parts: PartSpec[]): Step => ({
  id: `${id}.save-reopen`,
  title: 'Save the project, start a fresh session, and reopen it with the backend',
  run: (context) => saveThenReopen(context, `${id}.mfcad.json`, parts),
});

export const keepModeling = (id: string, parts: PartSpec[], added: PartSpec): Step => ({
  id: `${id}.keep-modeling`,
  title: `Keep modeling the reopened project (add ${added.name}), save it, and reopen it again`,
  run: async (context) => {
    await openAuthoringTools(context);
    await addPart(context, added.shape, added.name);
    await saveThenReopen(context, `${id}-continued.mfcad.json`, [...parts, added]);
  },
});

/** Needs `gmsh` and `ccx` on PATH: the backend meshes and solves for real. */
export const solveStudy = (id: string, part: string): Step => ({
  id: `${id}.solve-study`,
  title: `Solve ${part}’s study with CalculiX and see the result on the part, labeled with its inputs`,
  run: async (context) => {
    const { page, expect, outputPath } = context;
    await openWorkspace(context);
    const tree = await featureTree(page);
    await tree.getByRole('button', { name: `Study of ${part}: Not solved` }).click();
    const study = page.getByRole('region', { name: new RegExp(`study.*${part}`, 'i') });
    const state = study.getByRole('status');
    await expect(state).toContainText('Defined, not solved.');
    await study.getByRole('button', { name: 'Solve', exact: true }).click();
    await expect(state).toContainText('Solved.', { timeout: 90_000 });

    const result = study.getByRole('article', { name: 'Solver result' });
    await expect(result).toContainText(/CalculiX \d+\.\d+/);
    await expect(result.getByRole('definition').nth(0)).toHaveText(/^[\d.,]+ MPa$/);
    await expect(result.getByRole('definition').nth(1)).toHaveText(/^[\d.,E-]+ mm$/);
    await expect(result.getByRole('definition').nth(2)).toHaveText(/^(over 100|[\d.,]+)$/);
    // The estimated and assumed inputs behind a real solve are named.
    await expect(result).toContainText('Some inputs are not your own figures');
    await result.getByText('Solver inputs and versions').click();
    await expect(result).toContainText(/Gmsh \d+\.\d+/);
    await expect(result).toContainText(/[\d,]+ elements/);
    await expect(result).toContainText('Force on Top face: (0, 0, -12) N, spread over the top face (you said)');
    await expect(result).toContainText('whole face is held still');
    // A kept file is fetched by the window and saved as a download, with the solver's own input deck in it.
    const deck = page.waitForEvent('download');
    await result.getByRole('button', { name: 'Save study.inp' }).click();
    const download = await deck;
    expect(download.suggestedFilename()).toBe('study.inp');
    await download.saveAs(outputPath(`${id}.study.inp`));
    expect(readFileSync(outputPath(`${id}.study.inp`), 'utf8')).toMatch(/^\*NODE/im);

    // Safety factor is what the part is first shown in: it says whether the part holds.
    const key = page.getByRole('region', { name: 'Color key: Safety factor' });
    await expect(key).toContainText(`Solver result · ${part}`);
    await expect(key).toContainText(/^.*(Holds|Does not hold)\. Lowest safety factor (over 100|[\d.,]+) \([\d.]+ needed/s);
    // The key names the material and what holds and loads the part, as drawn on it.
    await expect(key).toContainText('Material');
    await expect(key.getByRole('list', { name: 'Held and loaded' })).toContainText('Force 12 N, Down (−Z) on the top face');
    await expect(key).toContainText('Below 1: ');
    await expect(tree.getByRole('button', { name: `Study of ${part}: Solved` })).toBeVisible();
    // The project asks for one safety factor, 2 unless changed, and the verdict is judged against it.
    await expect(study.getByRole('textbox', { name: /^Required safety factor/ })).toHaveValue('2');
    await expect(key).toContainText('(2 needed');
    await result.getByRole('radio', { name: 'Von Mises stress' }).check();
    await expect(page.getByRole('region', { name: 'Color key: Von Mises stress' })).toContainText(`Solver result · ${part}`);
    await result.getByRole('radio', { name: 'Safety factor' }).check();
    await expect(key).toContainText('Below 1: ');
    await result.getByRole('checkbox', { name: 'Color the part by result' }).uncheck();
    await expect(page.getByRole('region', { name: /^Color key/ })).toBeHidden();
    await result.getByRole('checkbox', { name: 'Color the part by result' }).check();

    // The design-rationale report carries the same result, labeled with its run.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Report').click();
    const report = page.getByRole('article', { name: /design rationale/i });
    await expect(report.getByRole('table', { name: /^Solver results of/ })).toContainText(/Result: CalculiX \d+\.\d+/);
    await expect(report).not.toContainText('No solver has run');
    await page.getByRole('button', { name: 'Close report' }).click();

    // A change to the study makes the result out of date; it is never shown as current.
    await study.getByRole('button', { name: 'Edit Force on Top face' }).click();
    await study.getByRole('textbox', { name: 'Size (N)' }).fill('40');
    await study.getByRole('button', { name: 'Update load' }).click();
    await expect(state).toContainText('Defined, not solved.');
    await expect(study.getByRole('article', { name: 'Out of date solver result' })).toBeVisible();
    await expect(page.getByRole('region', { name: /^Color key/ })).toBeHidden();
    await expect(tree.getByRole('button', { name: `Study of ${part}: Not solved` })).toBeVisible();
    await study.getByRole('button', { name: 'Solve again' }).click();
    await expect(state).toContainText('Solved.', { timeout: 90_000 });
    await expect(page.getByRole('region', { name: /^Color key/ })).toBeVisible();
  },
});

const savedPartId = (context: StepContext, name: string): string => {
  const file = JSON.parse(readFileSync(context.memory.projectFile!, 'utf8')) as {
    project: { assemblies: Array<{ name: string; parts: Array<{ id: string; name: string }> }> };
  };
  const part = file.project.assemblies.find((assembly) => assembly.name === context.memory.assembly)
    ?.parts.find((candidate) => candidate.name === name);
  if (!part) throw new Error(`${name} is not in the saved project file`);
  return part.id;
};

export const analyzePart = (id: string, part: string): Step => ({
  id: `${id}.analysis`,
  title: `Run an analysis job bound to the part you modeled (${part})`,
  run: async (context) => {
    const { page, expect } = context;
    const partId = savedPartId(context, part);
    await selectPart(context, part);
    await openMode(context, 'Analysis');
    await page.getByRole('button', { name: `Run pre-solver screening for ${part}` }).click();
    await expect(page.getByText('Local pre-solver job completed.')).toBeVisible();
    await expect(page.getByText(`local-pre-solver-runner for ${partId}`, { exact: true })).toBeVisible();
    await openMode(context, 'Design');
  },
});

export const openWorkspace = async ({ page, expect }: StepContext): Promise<void> => {
  await page.goto(workspacePath);
  await expect(page.getByRole('main', { name: /3D workspace|Document modeling workspace/i })).toBeVisible();
};

export const intentCardFits = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.intent-card-fits`,
  title: 'The start card shows all its questions without scrolling, at 1440x900 and 1280x800',
  run: async (context) => {
    const { page, expect } = context;
    const full = page.viewportSize()!;
    try {
      for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
        await page.setViewportSize(size);
        await openWorkspace(context);
        const card = page.getByRole('region', { name: 'Start a design' });
        // Before anything is said, the whole first screen is in view: who it is for, and the sentence.
        for (const control of [
          card.getByRole('button', { name: 'Design for a person' }),
          card.getByRole('button', { name: 'Standard robotics' }),
          card.getByRole('textbox', { name: 'What are you building?' }),
        ]) await expect(control).toBeInViewport({ ratio: 1 });
        // Standard robotics opens the four starts, with the sentence still below them.
        await standardRobotics(card);
        for (const control of [
          card.getByRole('button', { name: 'Sketch a part' }),
          card.getByRole('button', { name: 'Lay out a machine' }),
          card.getByRole('button', { name: 'Use a starter' }),
          card.getByRole('button', { name: 'Measure something' }),
          card.getByRole('textbox', { name: 'What are you building?' }),
        ]) await expect(control).toBeInViewport({ ratio: 1 });
        await expect.poll(() => card.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
        await stateSentence(card, sentence, 'Continue');
        await card.getByRole('radio', { name: kind }).check();
        for (const control of [
          card.getByRole('textbox', { name: 'What are you building?' }),
          card.getByRole('button', { name: 'Create blank design' }),
        ]) await expect(control).toBeInViewport({ ratio: 1 });
        await expect.poll(() => card.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
      }
    } finally {
      await page.setViewportSize(full);
    }
  },
});

/** Standard robotics, the answer to who it is for that opens the four starts of a machine. */
export const standardRobotics = async (scope: Locator): Promise<void> => {
  await scope.getByRole('button', { name: 'Standard robotics' }).click();
};

/** New design, from the ribbon: who it is for, and the optional sentence. */
export const newDesign = async ({ page }: StepContext): Promise<Locator> => {
  await page.getByRole('button', { name: 'New design…' }).click();
  return page.getByRole('dialog', { name: 'New design' });
};

export const threeStarts = (id: string): Step => ({
  id: `${id}.three-starts`,
  title: 'A design starts by sketching a part, laying out a machine, using a starter or measuring something, and none asks a question first',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    let dialog = await newDesign(context);
    await standardRobotics(dialog);
    const ways = dialog.getByRole('list', { name: 'Ways to start' }).getByRole('button');
    await expect(ways).toHaveCount(4);
    const widths = await ways.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
    expect(new Set(widths).size).toBe(1);

    // Sketching needs only the keyboard: the dialog opens on it, and the new part waits for a plane.
    await expect(ways.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' })).toBeFocused();
    await page.getByRole('button', { name: 'Cancel sketch' }).click();

    dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Lay out a machine' }).click();
    const layout = page.getByRole('complementary', { name: 'Layout' });
    await expect(layout.getByRole('button', { name: 'Link', exact: true })).toHaveAttribute('aria-pressed', 'true');

    dialog = await newDesign(context);
    await standardRobotics(dialog);
    const starter = dialog.getByRole('button', { name: 'Use a starter' });
    await starter.click();
    const starters = dialog.getByRole('group', { name: 'Choose a starter' });
    await expect(starters.getByRole('button').first()).toBeFocused();
    // Escape goes back to the four starts and leaves the dialog open.
    await page.keyboard.press('Escape');
    await expect(starter).toBeFocused();
    await starter.click();
    await starters.getByRole('button', { name: 'Robot hand or gripper' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('region', { name: /proposed (part|system) tree/i })).toBeVisible();
    await expectRecorded(context, [['Fingers', '3', 'Assumed']]);

    await leaveForCockpit(context);
  },
});

export const measureArm = (id: string): Step => ({
  id: `${id}.measure-arm`,
  title: 'An arm typed in from a tape measure is drawn between its readings, gets test rings that export only once ticked for a clinician, reopens, and leaves the project only when included',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Measure something' }).click();
    const panel = page.getByRole('complementary', { name: 'Measure' });
    const viewport = page.getByRole('application', { name: '3D viewport' });
    const field = (name: string) => panel.getByRole('textbox', { name, exact: true });
    await panel.getByRole('radio', { name: 'Right' }).check();
    for (const [index, [from, around, width]] of [['15', '165', '58'], ['105', '215', '74'], ['195', '262', '93']].entries()) {
      await field(`Reading ${index + 1}, distance from wrist`).fill(from);
      await field(`Reading ${index + 1}, around`).fill(around);
      await field(`Reading ${index + 1}, width`).fill(width);
    }
    await expect(viewport).toHaveAttribute('data-measured-sections', '3');
    await expect(panel.getByRole('status')).toContainText('Drawn only from 15 mm to 195 mm');

    await panel.getByRole('button', { name: 'Make 3 test rings' }).click();
    const rings = panel.getByRole('list', { name: 'Test rings made' });
    await expect(rings.getByRole('listitem')).toHaveCount(3);
    await expect(panel.getByRole('button', { name: 'Update test rings' })).toBeDisabled();
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');

    const name = await page.getByRole('textbox', { name: 'Document name' }).inputValue();
    await saveDocumentNamed(context, name);

    /** The copy a download gives, with the box as it is or ticked. */
    const downloaded = async (include: boolean): Promise<string> => {
      await documentCommand(page, 'Download').click();
      const question = page.getByRole('dialog', { name: `Download ${name}` });
      const box = question.getByRole('checkbox', { name: 'Include body measurements' });
      await expect(box).not.toBeChecked();
      if (include) await box.check();
      const download = page.waitForEvent('download');
      await question.getByRole('button', { name: 'Download' }).click();
      return readFileSync(await (await download).path(), 'utf8');
    };
    const shared = await downloaded(false);
    expect(shared).toContain('Test ring at 15 mm');
    expect(shared).not.toContain('measuredReference');
    expect(await downloaded(true)).toContain('measuredReference');

    await page.reload();
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Measure arm').click();
    await expect(field('Reading 2, around')).toHaveValue('215');
    await expect(rings.getByRole('listitem')).toHaveCount(3);

    // A ring is worn, so no file of it is made before the clinician tick, which its design keeps.
    const ring = 'Test ring at 15 mm';
    await rings.getByRole('button', { name: `Open ${ring}` }).click();
    const printFile = page.getByRole('region', { name: `Print file of ${ring}` });
    const tick = printFile.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' });
    const stl = printFile.getByRole('button', { name: 'Download STL' });
    await page.getByRole('button', { name: 'Export STL or 3MF' }).click();
    await expect(printFile).toContainText('A clinician must check fit');
    await expect(stl).toBeDisabled();
    await tick.check();
    const download = page.waitForEvent('download');
    await stl.click();
    expect(readFileSync(await (await download).path()).subarray(0, 80).toString()).toContain('clinician must check before wear');
    await saveDocumentNamed(context, ring);
    await page.reload();
    await ribbonTab(page, 'Features');
    await page.getByRole('button', { name: 'Export STL or 3MF' }).click();
    await expect(tick).toBeChecked();
  },
});

export const forearmCuff = (id: string): Step => ({
  id: `${id}.cuff`,
  title: 'A forearm cuff proposed after the health questions is drawn before it is accepted, becomes editable parts remade from its numbers, keeps a part edited by hand until told otherwise, and is not saved as a print file before the clinician tick',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Measure something' }).click();
    const panel = page.getByRole('complementary', { name: 'Measure' });
    // A short stretch of arm, so the cuff has few vents to cut and builds quickly.
    for (const [index, [from, around, width]] of [['15', '165', '58'], ['80', '200', '70']].entries()) {
      for (const [name, value] of [['distance from wrist', from], ['around', around], ['width', width]]) {
        await panel.getByRole('textbox', { name: `Reading ${index + 1}, ${name}`, exact: true }).fill(value);
      }
    }
    await expect(panel).toContainText('Skin pressure: not checked.');
    await panel.getByRole('button', { name: 'Propose forearm cuff' }).click();
    // Any yes holds the cuff back until a clinician has looked.
    const propose = panel.getByRole('button', { name: 'Propose cuff' });
    for (const concern of ['Numb areas', 'Swelling', 'Sores', 'Stiff joints']) {
      await panel.getByRole('group', { name: concern }).getByRole('radio', { name: concern === 'Numb areas' ? 'Yes' : 'No' }).check();
    }
    await expect(propose).toBeDisabled();
    await panel.getByRole('checkbox', { name: 'A clinician has reviewed this and said to go ahead' }).check();
    await propose.click();

    const queue = page.getByRole('complementary', { name: 'Proposals' });
    await expect(page.getByText('Dashed blue is proposed, not built')).toBeVisible();
    for (const title of ['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU']) {
      await queue.getByRole('article', { name: title }).getByRole('button', { name: 'Accept' }).click();
    }
    const name = await page.getByRole('textbox', { name: 'Document name' }).inputValue();
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Measure arm').click();
    const parts = panel.getByRole('list', { name: 'Cuff parts' });
    await expect(parts.getByRole('listitem')).toHaveCount(2);
    const update = panel.getByRole('button', { name: 'Update cuff' });
    const wall = panel.getByRole('textbox', { name: 'Shell wall', exact: true });
    await expect(update).toBeDisabled();

    const shell = 'Forearm cuff shell';
    await parts.getByRole('button', { name: `Open ${shell}` }).click();
    await page.getByRole('button', { name: 'Export STL or 3MF' }).click();
    const printFile = page.getByRole('region', { name: `Print file of ${shell}` });
    const stl = printFile.getByRole('button', { name: 'Download STL' });
    await expect(printFile).toContainText('not a medical device');
    await expect(stl).toBeDisabled();
    await printFile.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }).check();
    const download = page.waitForEvent('download');
    await stl.click();
    expect(readFileSync(await (await download).path()).subarray(0, 80).toString()).toContain('not a medical device: clinician must check before wear');

    // Renamed in its own document, it is a part edited by hand.
    const title = page.getByRole('textbox', { name: 'Document name' });
    await title.fill('My cuff shell');
    await title.press('Enter');
    await saveDocumentNamed(context, 'My cuff shell');
    await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Measure arm').click();
    await expect(parts).toContainText('edited by hand');
    await wall.fill('3');
    await update.click();
    const question = panel.getByRole('group', { name: /^Edited by hand/ });
    await question.getByRole('button', { name: 'Keep my edits' }).click();
    await expect(parts).toContainText('edited by hand');
    await update.click();
    await question.getByRole('button', { name: 'Replace them too' }).click();
    await expect(parts).not.toContainText('edited by hand');
    await expect(wall).toHaveValue('3');
    await expect(update).toBeDisabled();
  },
});

export const sampleArm = (id: string): Step => ({
  id: `${id}.sample-arm`,
  title: 'A sample arm chosen from the start questions draws its own three photos, has them taken again by a simulated phone that does what the live guidance asks, reads them against its true sizes, fills the table and points on to the forearm cuff',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await dialog.getByRole('button', { name: 'Try with a sample arm' }).click();
    await page.getByRole('dialog', { name: 'Try with a sample arm' }).getByRole('button', { name: 'Start with an average man’s arm' }).click();
    const photos = page.getByRole('dialog', { name: 'Measure from photos' });
    await expect(photos).toContainText('drawn by computer, not taken of a person');
    // Three photos are drawn one after another in the browser, which on a slow runner takes longer than one wait.
    await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 60_000 });
    await expect(photos.locator('input[type="file"]'), 'a photo of another arm cannot be put beside these sizes').toHaveCount(0);
    const next = photos.getByRole('button', { name: 'Next' });
    await expect(next).toBeEnabled();

    await photos.getByRole('button', { name: 'Start the simulated camera' }).click();
    const says = (photo: string, text: string) => expect(photos.getByRole('region', { name: photo }).getByText(text, { exact: true })).toBeVisible({ timeout: 30_000 });
    await says('Photo 1 of 3: From above', 'Move over the arm');
    await page.screenshot({ path: context.outputPath('sample-live-aiming.png') });
    await says('Photo 2 of 3: From one side', 'Move toward the wrist');
    await page.screenshot({ path: context.outputPath('sample-live-side.png') });
    await says('Photo 3 of 3: From the other side', 'Go to the other side');
    await says('Photo 3 of 3: From the other side', 'Hold still');
    await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3, { timeout: 30_000 });
    await next.click();
    await expect(photos.getByRole('group', { name: /with its marks/ }).first()).toBeVisible();
    await next.click();
    await expect(photos).toContainText('This sample arm’s true sizes are known');
    await expect(photos.getByRole('columnheader', { name: 'True: around' })).toBeVisible();
    await photos.getByRole('button', { name: 'Fill the table' }).click();
    const panel = page.getByRole('complementary', { name: 'Measure' });
    await expect(panel.getByRole('textbox', { name: 'Reading 5, around', exact: true })).toHaveValue(/^\d+$/);
    await panel.getByRole('button', { name: 'Go to the forearm cuff' }).click();
    await expect(panel.getByRole('button', { name: 'Propose forearm cuff' })).toBeFocused();
  },
});

export const layoutMachine = (id: string): Step => ({
  id: `${id}.layout`,
  title: 'A machine is drawn as links and joints, dragged into shape, given a motor and turned into a part that keeps its link’s length',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Lay out a machine' }).click();
    const panel = page.getByRole('complementary', { name: 'Layout' });
    await expect(panel.getByRole('button', { name: 'Link', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    /** Where the layout's points are on the page, in the order they were drawn. */
    const points = async (): Promise<{ x: number; y: number }[]> => {
      const box = (await viewport.boundingBox())!;
      const drawn = JSON.parse(await viewport.getAttribute('data-layout-points') ?? '{}') as Record<string, [number, number]>;
      return Object.values(drawn).map(([x, y]) => ({ x: box.x + x, y: box.y + y }));
    };

    // Two links drawn by clicking: up from the ground, then out.
    const view = (await viewport.boundingBox())!;
    const spot = (x: number, y: number) => ({ x: view.width * x, y: view.height * y });
    for (const position of [spot(0.3, 0.7), spot(0.3, 0.45), spot(0.55, 0.45)]) await viewport.click({ position });
    await page.keyboard.press('Escape');
    const joints = panel.getByRole('region', { name: 'Joints' }).getByRole('listitem');
    await expect(joints).toHaveCount(2);
    await expect(joints.first()).toContainText('No motor');

    // Dragging the far end reshapes the machine, and the base joint's torque follows.
    const before = await joints.first().textContent();
    await expect.poll(async () => (await points()).length).toBe(3);
    const tip = (await points())[2]!;
    await page.mouse.move(tip.x, tip.y);
    await page.mouse.down();
    await page.mouse.move(tip.x + view.width * 0.15, tip.y, { steps: 8 });
    await page.mouse.up();
    await expect(joints.first()).not.toHaveText(before!);

    // A motor dragged from Standard parts mounts on the joint it is dropped on.
    await documentCommand(page, 'Standard parts').click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('NEMA 17 stepper');
    const base = (await points())[0]!;
    const now = (await viewport.boundingBox())!;
    await parts.getByRole('option', { name: /NEMA 17/ }).first().dragTo(viewport, { targetPosition: { x: base.x - now.x, y: base.y - now.y } });
    await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17/ })).toHaveCount(1);
    await documentCommand(page, 'Layout').click();
    await expect(joints.first()).toContainText(/Motor (holds|short)/);

    // A link becomes a part, which keeps the link's length when the link is changed.
    const standIns = panel.getByRole('region', { name: 'Stand-ins' });
    await standIns.getByRole('button', { name: /^Link 2/ }).click();
    await panel.getByRole('button', { name: 'Turn into part' }).click();
    const tabs = page.getByRole('navigation', { name: 'Open documents' });
    await expect(tabs.getByRole('button', { name: /^Link 2/ })).toBeVisible();
    await tabs.getByRole('button', { name: /^Assembly/ }).last().click();
    await standIns.getByRole('button', { name: /^Link 2/ }).click();
    await expect(panel.getByRole('button', { name: 'Open part' })).toBeVisible();
    const weight = (await assemblySummary(page)).getByText('Weight', { exact: true }).locator('xpath=following-sibling::dd').first();
    const light = await weight.textContent();
    const length = panel.getByRole('textbox', { name: /^Length/ });
    await length.fill('300');
    await length.press('Enter');
    await expect(standIns.getByRole('button', { name: /^Link 2/ })).toContainText('300');
    await expect(weight).not.toHaveText(light!);
    await panel.getByRole('button', { name: 'Close layout' }).click();
    await leaveForCockpit(context);
  },
});

export const starterLayout = (id: string): Step => ({
  id: `${id}.starter-layout`,
  title: 'The arm starter is dragged into a layout where it is dropped, then changed: a joint taken out, a point dragged, a motor mounted, all taken back',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    let dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Lay out a machine' }).click();
    const panel = page.getByRole('complementary', { name: 'Layout' });
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await expect(panel.getByRole('button', { name: 'Link', exact: true })).toHaveAttribute('aria-pressed', 'true');
    /** Where the layout's points are on the page, in the order they were drawn. */
    const points = async (): Promise<{ x: number; y: number }[]> => {
      const box = (await viewport.boundingBox())!;
      const drawn = JSON.parse(await viewport.getAttribute('data-layout-points') ?? '{}') as Record<string, [number, number]>;
      return Object.values(drawn).map(([x, y]) => ({ x: box.x + x, y: box.y + y }));
    };
    const joints = panel.getByRole('region', { name: 'Joints' }).getByRole('listitem');

    // Dragged from its card, the arm stands where it is dropped.
    const card = panel.getByRole('region', { name: 'Starter layouts' }).getByRole('listitem').filter({ hasText: 'Industrial arm' });
    const view = (await viewport.boundingBox())!;
    const dropped = { x: view.width * 0.4, y: view.height * 0.75 };
    await card.dragTo(viewport, { targetPosition: dropped });
    await expect(joints).toHaveCount(4);
    await expect(joints.filter({ hasText: 'No motor' })).toHaveCount(4);
    await expect.poll(async () => (await points()).length).toBe(6);
    // The waist is on the floor, under the pointer to the nearest 10 mm.
    await expect.poll(async () => Math.abs((await points())[0]!.x - (view.x + dropped.x))).toBeLessThan(8);

    // It is the user's to change: take the wrist joint out, and put it back.
    await joints.filter({ hasText: 'Wrist' }).getByRole('button', { name: /^Wrist/ }).click();
    await panel.getByRole('button', { name: 'Delete Wrist' }).click();
    await expect(joints).toHaveCount(3);
    await documentCommand(page, 'Undo').click();
    await expect(joints).toHaveCount(4);
    // The panel follows at once, the view a frame later: the points are read once it shows all six again.
    await expect.poll(async () => (await points()).length).toBe(6);

    // Dragging a point reshapes it, and the shoulder's torque follows.
    const shoulder = joints.filter({ hasText: 'Shoulder' }).first();
    const before = await shoulder.textContent();
    const tool = (await points())[4]!;
    await page.mouse.move(tool.x, tool.y);
    await page.mouse.down();
    await page.mouse.move(tool.x + view.width * 0.1, tool.y, { steps: 8 });
    await page.mouse.up();
    await expect(shoulder).not.toHaveText(before!);

    // A motor goes on whichever joint it is dropped on: none was chosen for the user.
    await documentCommand(page, 'Standard parts').click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('NEMA 17 stepper');
    const elbow = (await points())[2]!;
    const now = (await viewport.boundingBox())!;
    await parts.getByRole('option', { name: /NEMA 17/ }).first().dragTo(viewport, { targetPosition: { x: elbow.x - now.x, y: elbow.y - now.y } });
    await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17/ })).toHaveCount(1);
    await documentCommand(page, 'Layout').click();
    await expect(joints.filter({ hasText: 'No motor' })).toHaveCount(3);

    // By keyboard: Add takes it in hand, the arrows move it, Enter puts it down, beside what is there.
    await panel.getByRole('button', { name: 'Add the Industrial arm starter' }).focus();
    await page.keyboard.press('Enter');
    const bar = page.getByRole('region', { name: 'Placing the Industrial arm starter' });
    await expect(bar).toBeVisible();
    await expect(viewport).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(bar).toBeHidden();
    await expect(joints).toHaveCount(8);
    await documentCommand(page, 'Undo').click();
    await expect(joints).toHaveCount(4);

    // Taken as a starter from the start screen, it comes drawn, with its plan waiting for review.
    dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Use a starter' }).click();
    await dialog.getByRole('button', { name: 'Industrial pick-and-place' }).click();
    await expect(page.getByRole('region', { name: /proposed (part|system) tree/i })).toBeVisible();
    await expect.poll(async () => (await points()).length).toBe(6);
    await documentCommand(page, 'Layout').click();
    await expect(joints).toHaveCount(4);
    await leaveForCockpit(context);
  },
});

export const tendonCable = (id: string): Step => ({
  id: `${id}.tendon-cable`,
  title: 'A tension cable is drawn in the layout, made of a cable from Standard parts, tensioned to hold its joint and judged in Checks',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Lay out a machine' }).click();
    const panel = page.getByRole('complementary', { name: 'Layout' });
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    const type = async (name: string, value: string) => {
      const field = panel.getByRole('textbox', { name, exact: true });
      await field.fill(value);
      await field.press('Enter');
    };

    // A 1 kg link on a shoulder, and an anchor above the shoulder.
    await panel.getByRole('button', { name: 'Add a first link' }).click();
    await type('Mass (kg)', '1');
    await panel.getByRole('button', { name: 'Add anchor point' }).click();
    await type('Z (mm)', '400');

    // The cable is clicked from the anchor to the end of the link.
    await panel.getByRole('button', { name: 'Cable', exact: true }).click();
    const points = async (): Promise<[number, number][]> => Object.values(JSON.parse(await viewport.getAttribute('data-layout-points') ?? '{}') as Record<string, [number, number]>);
    await expect.poll(async () => (await points()).length).toBe(3);
    const [, tip, anchor] = await points();
    for (const [x, y] of [anchor!, tip!]) await viewport.click({ position: { x, y } });
    await panel.getByRole('button', { name: 'Finish cable' }).click();
    const strength = panel.getByRole('status', { name: 'Cable 1 strength' });
    await expect(strength).toContainText('No breaking strength is known');

    // What it is made of is picked in Standard parts.
    await documentCommand(page, 'Standard parts').click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('tension wire 7×19');
    await parts.getByRole('option', { name: /3\/32 in\) stainless wire rope, 7×19/ }).click();
    await parts.getByRole('button', { name: 'Use this cable' }).click();
    await documentCommand(page, 'Layout').click();
    await panel.getByRole('region', { name: 'Cables' }).getByRole('button', { name: /^Cable 1 / }).click();
    await expect(strength).toContainText('Pass');
    await expect(panel.getByRole('textbox', { name: 'Diameter (mm)' })).toHaveValue('2.38');

    // The tension that holds the joint as drawn with no motor is offered, and takes its weight.
    const joint = panel.getByRole('region', { name: 'Joints', exact: true }).getByRole('listitem').first();
    const loaded = await joint.textContent();
    const use = panel.getByRole('region', { name: 'Joints Cable 1 crosses' }).getByRole('button', { name: /^Set Cable 1 to .* to hold Joint 1 as drawn with 25 lb in the hand and the person's arm$/ });
    // Its label is on one line, and the figure on it is the one set.
    expect((await use.boundingBox())!.height).toBeLessThan(40);
    const offered = (await use.textContent())!.replace(/^Use | N$/g, '');
    await use.click();
    await expect(panel.getByRole('textbox', { name: 'Tension (N)' })).toHaveValue(offered);
    await expect(joint).not.toHaveText(loaded!);

    // Pulled far past what it holds, Checks fails it, and Show me comes back to the cable.
    await type('Tension (N)', '5000');
    await expect(strength).toContainText('Fail');
    await panel.getByRole('button', { name: 'Close layout' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const row = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'Cable 1: tension cable strength' });
    await expect(row).toContainText('Fail');
    await expect(row).toContainText('5,000 N × 5');
    await row.getByRole('button', { name: 'Show me: Cable 1: tension cable strength' }).click();
    await expect(strength).toContainText('Fail');
    await type('Tension (N)', '20');
    await expect(strength).toContainText('Pass');
    await panel.getByRole('button', { name: 'Close layout' }).click();
    await leaveForCockpit(context);
  },
});

export const ownDesign = (id: string): Step => ({
  id: `${id}.own-design`,
  title: 'A design of your own: no kind is forced, no part plan is offered, and requirements added by hand survive a reload',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await stateSentence(dialog, 'A cable-driven tentacle arm that sorts socks', 'Continue');
    await dialog.getByRole('group', { name: 'What kind of arm?' }).getByRole('radio', { name: 'Something else' }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();
    const empty = page.getByRole('region', { name: 'Blank design' });
    await expect(empty).toBeVisible();
    await expect(empty.getByRole('button', { name: /part tree/i })).toHaveCount(0);
    await expect(page.getByRole('region', { name: /proposed (part|system) tree/i })).toHaveCount(0);

    const list = await requirementList(page);
    await list.getByRole('button', { name: 'Add a requirement' }).click();
    const form = page.getByRole('form', { name: 'Add a requirement' });
    await form.getByRole('combobox', { name: 'Name' }).fill('Waterproof depth');
    await form.getByRole('textbox', { name: 'Value' }).fill('2');
    await form.getByRole('textbox', { name: 'Unit (optional)' }).fill('m');
    await form.getByRole('textbox', { name: 'Unit (optional)' }).press('Enter');
    const added: Recorded[] = [['Waterproof depth', '2 m', 'You said']];
    await expectRecorded(context, added);
    await saveAndReload(context);
    await expectRecorded(context, added);

    await leaveForCockpit(context);
  },
});

export const optionalPurpose = (id: string): Step => ({
  id: `${id}.optional-purpose`,
  title: 'A project starts with a name alone; a purpose added later is read into suggestions then',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const trigger = page.getByRole('button', { name: /^Switch project/ });
    const menu = page.getByRole('menu', { name: 'Projects' });
    await expect(trigger).not.toHaveAccessibleName(/Opening/);
    const first = (await trigger.getAttribute('aria-label'))!.replace('Switch project, ', '');

    await trigger.click();
    await menu.getByRole('menuitem', { name: 'New project…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByRole('textbox', { name: 'Project name' }).fill('Name only');
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toContainText('Name only');

    await page.getByRole('button', { name: 'Add a purpose for this project' }).click();
    const about = page.getByRole('dialog', { name: 'What is Name only for?' });
    await about.getByRole('textbox', { name: 'Project purpose' }).fill('A delivery car, 3D printed, 300 kg payload');
    await about.getByRole('button', { name: 'Save purpose' }).click();
    await expect(page.getByRole('button', { name: /^Project purpose: A delivery car/ })).toBeVisible();
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Proposals/ }).click();
    const queue = page.getByRole('region', { name: 'Project charter' });
    for (const name of ['Payload: 300 kg', 'Process: FDM 3D printing']) {
      await expect(queue.getByRole('article', { name, exact: true }).getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
    }

    await trigger.click();
    await menu.getByRole('menuitem', { name: first }).click();
    await expect(trigger).toContainText(first);
    await leaveForCockpit(context);
  },
});

export const decompose = (id: string, sentence: string, kind: RegExp, root: string, labels: string[]): Step => ({
  id: `${id}.decomposes`,
  title: 'The app proposes a labeled part tree, applied only when accepted, with a fidelity target per node',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(dialog, sentence, 'Continue');
    await dialog.getByRole('radio', { name: kind }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();

    const proposed = page.getByRole('region', { name: /proposed (part|system) tree/i });
    for (const label of labels) await expect(proposed.getByRole('treeitem', { name: label, exact: true })).toBeVisible();
    const model = await featureTree(page);
    await expect(model).toContainText('No components in this assembly');
    await expect(model.getByRole('treeitem')).toHaveCount(0);

    // Each node says which template and requirement produced it.
    await proposed.getByRole('treeitem', { name: root, exact: true }).press('Enter');
    const reviewed = proposed.getByRole('article', { name: root, exact: true });
    await expect(reviewed).toContainText(/Where it came from.*template.*version \d/is);
    await expect(reviewed).toContainText(/Kind: /);

    await proposed.getByRole('button', { name: /^Accept all \d+$/ }).click();
    const built = await systemTree(page);
    for (const label of labels) await expect(built.getByRole('treeitem', { name: label, exact: true })).toBeVisible();

    const target = built.getByRole('treeitem', { name: labels.at(-1)!, exact: true });
    await target.press('Enter');
    const node = page.getByRole('region', { name: 'Selected node' });
    await node.getByRole('combobox', { name: 'Fidelity target' }).selectOption('detailed');
    await saveAndReload(context);
    // A reloaded design opens on its tree.
    await showTab(page, 'Plan');
    await expect(built.getByRole('treeitem')).not.toHaveCount(0);
    await target.press('Enter');
    await expect(node.getByRole('combobox', { name: 'Fidelity target' })).toHaveValue('detailed');

    await leaveForCockpit(context);
  },
});

/** An empty assembly and the library opened from it. Nothing is saved. */
export const openLibrary = async (context: StepContext): Promise<Locator> => {
  const { page, expect } = context;
  await openWorkspace(context);
  await page.getByRole('button', { name: 'New assembly' }).first().click();
  // The empty assembly offers a standard part first.
  await page.getByRole('button', { name: 'Insert a standard part' }).click();
  const parts = page.getByRole('complementary', { name: 'Standard parts' });
  await expect(parts.getByRole('searchbox', { name: 'Search parts' })).toBeFocused();
  return parts;
};

const insertFromLibrary = async (parts: Locator, query: string, option: RegExp, x?: number): Promise<void> => {
  await parts.getByRole('searchbox', { name: 'Search parts' }).fill(query);
  await parts.getByRole('option', { name: option }).first().click();
  await parts.getByRole('button', { name: 'Insert', exact: true }).click();
  await placeInHand(parts.page(), x);
};

export const standardParts = (id: string): Step => ({
  id: `${id}.standard-parts`,
  title: 'Insert a standard M5 screw from the parts library by default',
  run: async (context) => {
    const { page, expect } = context;
    const parts = await openLibrary(context);
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('M5 socket head');
    const options = parts.getByRole('listbox', { name: 'Parts' }).getByRole('option');
    await expect(options.first()).toHaveAccessibleName(/M5.*socket head/i);
    await expect(options.filter({ hasNotText: /M5.*socket head/i })).toHaveCount(0);

    // Ratings and where they come from are shown before anything is inserted.
    await parts.getByRole('option', { name: /M5 × 16 socket head/ }).click();
    const detail = parts.getByRole('group', { name: /^Details of M5 × 16/ });
    await expect(detail).toContainText('Proof load (tension)');
    await expect(detail).toContainText('8,230 N');
    await expect(detail.getByRole('link', { name: /Optimas/ }).first()).toHaveAttribute('href', /^https:/);
    await parts.getByRole('button', { name: 'Insert', exact: true }).click();
    await placeInHand(page);

    const tree = await featureTree(page);
    await expect(tree).toContainText('M5 × 16 socket head cap screw');
    await expect(tree).toContainText('standard');
    await expect(page.getByRole('region', { name: 'Selected solid' })).toBeVisible();

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const partPictures = (id: string): Step => ({
  id: `${id}.part-pictures`,
  title: 'Every standard part has a picture, and everyday words, sizes and needs find the right ones',
  run: async (context) => {
    const { page, expect } = context;
    const parts = await openLibrary(context);
    const search = parts.getByRole('searchbox', { name: 'Search parts' });
    const options = parts.getByRole('listbox', { name: 'Parts' }).getByRole('option');

    // Browsing is by picture: each option shows its part, and a list is one press away.
    await expect(parts.getByRole('button', { name: 'Pictures' })).toHaveAttribute('aria-pressed', 'true');
    // The catalog's part count, typed: the gate's Node cannot import src/library/catalog.ts, whose JSON import has no type attribute.
    await expect(options).toHaveCount(144);
    await expect(options.filter({ has: page.locator('svg.part-picture') })).toHaveCount(144);

    // Words people use find parts the catalog names differently.
    for (const [words, name] of [
      ['bolt', /socket head cap screw/], ['allen screw', /socket head cap screw/], ['wheel bearing', /deep groove ball bearing/],
    ] as const) {
      await search.fill(words);
      await expect(options.first()).toHaveAccessibleName(name);
      await expect(options.filter({ hasNotText: name })).toHaveCount(0);
    }
    await search.fill('shaft');
    await expect(options.filter({ hasText: /bearing/ }).first()).toBeVisible();
    await expect(options.filter({ hasText: /NEMA 17/ })).toHaveCount(1);

    // Measurements and need narrow the list.
    await search.fill('');
    await parts.getByText('Filter by size or need').click();
    // Whatever has an 8 mm hole: the nut and washer, the bearing, and an insert, springs and couplings.
    await parts.getByLabel(/^Hole diameter/).fill('8');
    await expect(options).toHaveCount(9);
    await expect(options.filter({ hasText: /608ZZ/ })).toHaveCount(1);
    await expect(options.filter({ hasText: /Jaw coupling/ })).toHaveCount(2);
    await parts.getByRole('button', { name: 'Clear filters' }).click();
    // The motor and the five joint modules that give the torque, and the couplings rated to carry it.
    await parts.getByLabel(/^Torque needed/).fill('1');
    await expect(options).toHaveCount(10);
    await expect(options.filter({ hasText: /NEMA 23/ })).toHaveCount(1);
    await expect(options.filter({ hasText: / actuator, / })).toHaveCount(5);
    await expect(options.filter({ hasText: /Jaw coupling/ })).toHaveCount(4);

    // The chosen part is drawn with its sizes.
    await parts.getByRole('button', { name: 'Clear filters' }).click();
    await search.fill('M5 x 16');
    await options.first().click();
    const drawing = parts.getByRole('img', { name: /Simplified outline of M5 × 16 socket head cap screw/ });
    await expect(drawing).toBeVisible();
    // The head's width is written on the side and on the end.
    await expect(drawing.locator('text', { hasText: 'Ø8.5' })).toHaveCount(2);
    await expect(drawing.locator('text', { hasText: '21 overall' })).toBeVisible();

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** A motor or servo's voltage, current and power are numbers with their source, shown in V, A and W,
 * under Rated limits and not as something a design states. */
export const electricalRatings = (id: string): Step => ({
  id: `${id}.electrical-ratings`,
  title: 'A motor or servo shows its voltage range, current and power in V, A and W with their source, and Check does not ask for them',
  run: async (context) => {
    const { page, expect } = context;
    const parts = await openLibrary(context);
    const search = parts.getByRole('searchbox', { name: 'Search parts' });
    const rated = (detail: Locator, label: string) => detail.getByRole('listitem').filter({ hasText: label });

    await search.fill('MG996R');
    await parts.getByRole('option', { name: /MG996R/ }).first().click();
    const servo = parts.getByRole('group', { name: /^Details of MG996R/ });
    await expect(servo).toContainText('Version 4');
    await expect(rated(servo, 'Operating voltage')).toContainText('4.8 to 7.2 V');
    await expect(rated(servo, 'Running current at 6 V')).toContainText('0.9 A');
    await expect(rated(servo, 'Stall current at 6 V')).toContainText('2.5 A');
    await expect(rated(servo, 'Stall current at 6 V')).toContainText('stall');
    await expect(rated(servo, 'Stall power at 6 V')).toContainText('15 W');
    await expect(rated(servo, 'Stall power at 6 V')).toContainText('estimate');
    await expect(rated(servo, 'Stall current at 6 V').getByRole('link').first()).toHaveAttribute('href', /^https:/);

    await search.fill('NEMA 17');
    await parts.getByRole('option', { name: /NEMA 17/ }).first().click();
    const stepper = parts.getByRole('group', { name: /^Details of NEMA 17/ });
    await expect(rated(stepper, 'Rated current per phase')).toContainText('2 A');

    // They are ratings to read, not loads to state: Check keeps its fields for loads, speed and temperature.
    await parts.getByRole('button', { name: 'Insert', exact: true }).click();
    await placeInHand(page);
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(parts.getByRole('textbox', { name: /^Torque/ })).toBeVisible();
    for (const name of [/^Voltage/, /^Current/, /^Power/]) await expect(parts.getByRole('textbox', { name })).toHaveCount(0);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** The electronics an arm runs on are in the library with sources, pictures and pins, found by what people call them,
 * and each says plainly what it does not know: no price, or no pin names. */
export const electronicsLibrary = (id: string): Step => ({
  id: `${id}.electronics-library`,
  title: 'Drivers, a power supply, an emergency stop, limit switches and a fuse are in the library with sources, pictures and pins, found by everyday words',
  run: async (context) => {
    const { page, expect } = context;
    const parts = await openLibrary(context);
    const search = parts.getByRole('searchbox', { name: 'Search parts' });
    const options = parts.getByRole('listbox', { name: 'Parts' }).getByRole('option');
    const details = (name: RegExp) => parts.getByRole('group', { name });

    // Typing what a person would says finds them, each with its picture.
    await search.fill('driver');
    await expect(options).toHaveCount(2);
    await expect(options.filter({ has: page.locator('svg.part-picture') })).toHaveCount(2);
    await expect(options.first()).toHaveAccessibleName(/A4988/);
    await search.fill('power supply');
    await expect(options).toHaveCount(1);
    await expect(options.first()).toHaveAccessibleName(/Mean Well LRS-150-24/);
    await search.fill('emergency stop');
    await expect(options).toHaveCount(1);
    await search.fill('limit switch');
    await expect(options).toHaveCount(2);
    await search.fill('fuse');
    await expect(options).toHaveCount(1);
    await search.fill('e-stop');
    await expect(options.first()).toHaveAccessibleName(/PBS113/);

    // A driver: the maker's page as its source, its pins from the maker, a price with its day, and a height said to be chosen here.
    await search.fill('driver');
    await parts.getByRole('option', { name: /A4988/ }).click();
    const driver = details(/^Details of A4988/);
    await expect(driver).toContainText('Wire connections');
    await expect(driver).toContainText('VMOT, GND-1, 2B, 2A, 1A, 1B, VDD, GND-2');
    await expect(driver).toContainText('Pinout from the maker’s listing');
    await expect(driver).toContainText('Continuous current per phase, no heat sink');
    await expect(driver).toContainText('Envelope basis');
    await expect(driver).toContainText('not a published figure');
    await expect(driver).toContainText('$8.95');
    await expect(driver).toContainText('Seen 2026-12-17');
    await expect(driver.getByRole('link', { name: /Pololu/ }).first()).toHaveAttribute('href', /^https:\/\/www\.pololu\.com\//);

    // A supply with no price recorded says so, and gives the terminals the maker names.
    await search.fill('power supply');
    await parts.getByRole('option', { name: /LRS-150-24/ }).click();
    const supply = details(/^Details of 24 V 6\.5 A switching power supply/);
    await expect(supply).toContainText('No price recorded');
    await expect(supply).toContainText('AC/L, AC/N, FG, -V, +V');
    await expect(supply).toContainText('Rated output current');

    // An emergency stop whose terminals the maker does not name says its pinout is generic and what it leaves out.
    await search.fill('emergency stop');
    await parts.getByRole('option', { name: /PBS113/ }).click();
    const stop = details(/^Details of 22 mm latching emergency stop/);
    await expect(stop).toContainText('Generic pinout');
    await expect(stop).toContainText('None is given at 24 V DC');
    await expect(stop).toContainText('No published mass');

    // Part type narrows to one kind, and a search for motors does not bring them in.
    await search.fill('');
    await parts.getByRole('combobox', { name: 'Part type' }).selectOption({ label: 'Fuses' });
    await expect(options).toHaveCount(1);
    await parts.getByRole('combobox', { name: 'Part type' }).selectOption({ label: 'Motors' });
    await search.fill('motor');
    await expect(options.filter({ hasText: /relay|fuse|driver|supply/i })).toHaveCount(0);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const selectionCheck = (id: string): Step => ({
  id: `${id}.selection-check`,
  title: 'A standard part is checked against its rating, with the margin, and priced in the bill of materials',
  run: async (context) => {
    const { page, expect } = context;
    const parts = await openLibrary(context);
    await insertFromLibrary(parts, '608', /608ZZ/);

    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    const load = parts.getByRole('textbox', { name: 'Radial load (N)' });
    const run = parts.getByRole('button', { name: 'Check against rating' });
    const result = parts.getByRole('region', { name: /^Selection check/ }).getByRole('status');
    await expect(result).toContainText('Not checked');
    await load.fill('200');
    await run.click();
    // 200 N × 1.5 against the 1,370 N static rating.
    await expect(result).toContainText('Within rating');
    await expect(result).toContainText('margin 357%');
    await load.fill('2000');
    await run.click();
    await expect(result).toContainText('Over rating');
    await expect(result).toContainText('short by');

    await parts.getByRole('button', { name: 'Materials' }).click();
    const bill = parts.getByRole('table');
    await expect(bill.getByRole('row', { name: /608ZZ/ })).toContainText('$1.74');
    await expect(bill.getByRole('row', { name: /608ZZ/ })).toContainText('Over rating');
    await expect(bill.getByRole('row', { name: /Priced total/ })).toContainText('$1.74');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** One Checks panel: a motor asked for more than it is rated for reads Fail, with its numbers, a
 * suggested fix and a mark on its tree row, and a need that nothing checks never reads Pass. */
export const checksPanel = (id: string): Step => ({
  id: `${id}.checks-panel`,
  title: 'Every check reads Pass, Fail, Not checked or Out of date in one panel, with why, a suggested fix and a mark on the part',
  run: async (context) => {
    const { page, expect } = context;
    const parts = await openLibrary(context);
    await insertFromLibrary(parts, 'NEMA 17', /NEMA 17/);
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    await parts.getByRole('textbox', { name: /^Torque/ }).fill('5');
    await parts.getByRole('button', { name: 'Check against rating' }).click();
    await parts.getByRole('button', { name: 'Close standard parts' }).click();

    await ribbonTab(page, 'Analyze');
    await expect(page.getByRole('button', { name: /^Checks/ })).toHaveAccessibleName(/1 to fix/);
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks).toContainText('1 to fix');
    const motor = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'against its ratings' });
    await expect(motor).toContainText('Fail');
    await expect(motor).toContainText(/torque 5 N·m × safety factor 2 = 10 N·m, against holding torque .*short by/);
    await expect(motor).toContainText('Suggested fix');
    // The safety factor is held to what the project requires, and fails with the motor.
    await expect(checks.getByRole('list', { name: 'Needs' }).getByRole('listitem').filter({ hasText: 'Required safety factor' })).toContainText('Fail');
    await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17 stepper motor/ })).toHaveAccessibleDescription(/Fail/);

    await motor.getByRole('button', { name: /^Show me/ }).click();
    await expect(page.getByRole('region', { name: 'Selected solid' })).toBeVisible();
    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const standardFasteners = (id: string): Step => ({
  id: `${id}.standard-fasteners`,
  title: 'Standard screws for the holes of a design are proposed, and added only when accepted',
  run: async (context) => {
    const { page, expect } = context;
    const queue = await propose(context, 'A joint with a NEMA 17 motor mount');
    for (const title of ['Motor mount plate', 'Output link']) await proposal(queue, title).press('Accept');
    for (const title of [/motor from the library/, /motor screws with washers/]) await queue.getByRole('article', { name: title }).getByRole('button', { name: 'Reject' }).click();
    const tree = await featureTree(page);
    await expect(tree).not.toContainText('washer');

    await page.getByRole('button', { name: 'Add fasteners' }).click();
    const screws = queue.getByRole('article', { name: /^4 × M3 × \d+ screws with washers$/ });
    await expect(screws).toContainText('ISO 4762');
    await expect(tree).not.toContainText('washer');
    await screws.getByRole('button', { name: 'Accept' }).click();
    await expect(tree).toContainText('M3 plain washer');
    await expect(tree).toContainText('socket head cap screw');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** A screw and the holes it fills are judged against each other, and changing the screw is one review
 * of the holes, the hardware and the drawing callouts that accepts and undoes as one. */
export const screwHoles = (id: string): Step => ({
  id: `${id}.screw-holes`,
  title: 'A screw is checked against the holes it fills, and changing its size is one review of the holes, hardware and drawings',
  run: async (context) => {
    const { page, expect } = context;
    const queue = await propose(context, 'A joint with a NEMA 17 motor mount');
    for (const title of ['Motor mount plate', 'Output link']) await proposal(queue, title).press('Accept');
    for (const title of [/motor from the library/, /motor screws with washers/]) await queue.getByRole('article', { name: title }).getByRole('button', { name: 'Reject' }).click();
    await page.getByRole('button', { name: 'Add fasteners' }).click();
    await queue.getByRole('article', { name: /^4 × M3 × \d+ screws with washers$/ }).getByRole('button', { name: 'Accept' }).click();

    // Each screw is checked against its holes in the one Checks panel.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const joints = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'and its holes' });
    await expect(joints).toHaveCount(4);
    await expect(joints.first()).toContainText('Pass');
    await expect(joints.first()).toContainText(/through Ø3\.4 mm hole in Motor mount plate, the standard size for M3\./);

    // Another size is asked for on the screw, and proposed as one review.
    await ribbonTab(page, 'Assembly');
    await page.getByRole('button', { name: 'Standard parts', exact: true }).click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /socket head cap screw/ }).first().click();
    const joint = parts.getByRole('region', { name: 'Joint' });
    await joint.getByRole('combobox', { name: 'Screw size' }).selectOption('M4');
    await joint.getByRole('checkbox', { name: /All 4 M3 screws/ }).check();
    await joint.getByRole('button', { name: 'Review the change' }).click();

    const review = queue.getByRole('article', { name: /^Change 4 screws from M3 to M4 × \d+, with their holes and drawings$/ });
    await expect(review).toBeVisible();
    const changes = review.getByRole('list', { name: 'Changes' });
    // Every hole, hardware and drawing callout change, and nothing is applied yet.
    await expect(changes).toContainText('4 holes: Ø3.4 becomes Ø4.5 mm');
    await expect(changes).toContainText('Its drawing: hole callout 4× Ø3.4 THRU becomes 4× Ø4.5 THRU');
    await expect(changes).toContainText(/4 × “M3 plain washer”: ISO 7089 M3 becomes ISO 7089 M4/);
    await expect(changes).toContainText(/4 × “M3 × \d+ socket head cap screw.*”: ISO 4762 M3 × \d+ 8\.8 becomes ISO 4762 M4 × \d+ 8\.8/);
    await expect(review).toContainText('Undo takes the whole change back');
    await expect(joints.first()).toBeHidden();
    const tree = await featureTree(page);
    await expect(tree).not.toContainText('M4');

    await review.getByRole('button', { name: 'Accept' }).click();
    await expect(tree).toContainText('M4 plain washer');
    await expect(tree).not.toContainText('M3 plain washer');
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(joints).toHaveCount(4);
    await expect(joints.first()).toContainText('Pass');
    await expect(joints.first()).toContainText(/through Ø4\.5 mm hole in Motor mount plate, the standard size for M4\./);

    // One undo takes the holes, the hardware and the callouts back together.
    await page.getByRole('button', { name: /^Proposals/ }).click();
    await review.getByRole('button', { name: 'Undo accept' }).click();
    await expect(tree).toContainText('M3 plain washer');
    await expect(tree).not.toContainText('M4');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** A hole widened after its screw was chosen no longer matches it: the Checks panel says Fail and offers
 * the fix as a review. */
export const screwHoleMismatch = (id: string): Step => ({
  id: `${id}.screw-hole-mismatch`,
  title: 'A hole changed to a size its screw does not fit reads Fail in Checks, and the fix is one review',
  run: async (context) => {
    const { page, expect } = context;
    const queue = await propose(context, 'A mounting plate 40 x 30 mm with M4 holes, 3 mm thick');
    await proposal(queue, 'Mounting plate with M4 holes').press('Accept');
    await saveDocumentNamed(context, 'Mounting plate');

    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, 'Bracket');
    await insertSaved(page, /^Mounting plate/);
    await page.getByRole('button', { name: 'Add fasteners' }).click();
    const assemblyQueue = page.getByRole('complementary', { name: 'Proposals' });
    await assemblyQueue.getByRole('article', { name: /^4 × M4 × \d+ screws with washers$/ }).getByRole('button', { name: 'Accept' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const joints = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'and its holes' });
    await expect(joints).toHaveCount(4);
    await expect(joints.first()).toContainText('Pass');

    // The plate's holes are made M5 clearance holes, and the assembly takes the new revision.
    await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /^Mounting plate/ }).click();
    await page.getByRole('button', { name: /^Proposals/ }).click();
    await proposal(queue, 'Mounting plate with M4 holes').press('Undo accept');
    await proposal(queue, 'Mounting plate with M4 holes').press('Edit');
    await queue.getByRole('combobox', { name: 'Screw' }).selectOption('M5');
    await proposal(queue, 'Mounting plate with M4 holes').press('Update proposal');
    await queue.getByRole('article').first().getByRole('button', { name: 'Accept' }).click();
    await saveDocumentNamed(context, 'Mounting plate');
    await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /^Bracket/ }).click();
    await page.getByRole('button', { name: /^Update to revision \d+ for Mounting plate/ }).click();

    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(joints.first()).toContainText('Fail');
    await expect(joints.first()).toContainText('Mounting plate 1 has a Ø5.5 mm hole where M4 needs a Ø4.3 to 4.8 mm clearance hole, ISO 273 medium Ø4.5 mm.');
    await expect(joints.first()).toContainText('Suggested fix');
    await expect(checks).toContainText(/\d+ to fix/);
    await joints.first().getByRole('button', { name: /^Review: change the screw to M5/ }).click();
    const review = page.getByRole('complementary', { name: 'Proposals' }).getByRole('article', { name: /^Change 4 screws from M4 to M5/ });
    await expect(review).toBeVisible();
    await review.getByRole('button', { name: 'Accept' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(joints.first()).toContainText('Pass');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const jointSizing = (id: string): Step => ({
  id: `${id}.joint-sizing`,
  title: 'Standard parts are weighed and priced, and a screwed joint is sized against its screws’ ratings in the review queue',
  run: async (context) => {
    const { page, expect } = context;
    const queue = await propose(context, 'A joint with a NEMA 17 motor mount');
    for (const title of ['Motor mount plate', 'NEMA 17 motor from the library']) await proposal(queue, title).press('Accept');
    await queue.getByRole('article', { name: /motor screws with washers/ }).getByRole('button', { name: 'Accept' }).click();
    for (const title of ['Output link', 'Revolute joint at the motor shaft']) await proposal(queue, title).press('Accept');

    // The motor, screws and washers count at their published masses; the made plates have no material yet.
    const summary = await assemblySummary(page);
    await expect(summary).toContainText('Standard parts count their published mass');
    await expect(summary).toContainText(/Weight39\d(\.\d+)? g/);
    await expect(summary).toContainText('Totals leave out 2 of');

    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: 'Size fasteners' }).click();
    const joint = queue.getByRole('article', { name: /Motor mount plate – NEMA 17.*4 × M3 within rating/ });
    // What is still to review is in view, under the decided ones.
    await expect(joint).toBeFocused();
    await expect(joint.getByRole('heading', { level: 3 })).toBeInViewport();
    await expect(queue).toContainText('Fastener sizing is a static load estimate');
    await expect(joint).toContainText(/Carried: NEMA 17.*390 g/);
    await expect(joint).toContainText(/Tension, each screw: .* against 2,920 N.*margin [\d,]+%/);
    await expect(joint).toContainText(/Left out of the load, mass unknown: Output link/);

    // Nothing is recorded on a screw until the proposal is accepted.
    await ribbonTab(page, 'Assembly');
    await page.getByRole('button', { name: 'Standard parts' }).click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('button', { name: 'Materials' }).click();
    const screws = parts.getByRole('row', { name: /socket head cap screw/ });
    await expect(screws).toContainText('Not checked');
    await expect(screws).toContainText(/\$0\.0\d+ each/);
    await expect(parts.getByRole('row', { name: /M3 plain washer/ })).toContainText('$0.0025 each');
    // The queue and the parts panel share the side of the workspace.
    await page.getByRole('button', { name: /^Proposals/ }).click();
    await joint.getByRole('button', { name: 'Accept' }).click();
    await page.getByRole('button', { name: 'Standard parts' }).click();
    await expect(screws).toContainText('Within rating');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** The torque a joint needs, worked out from what hangs beyond it and the payload at its reach, and a motor that says which joint it drives judged through a gear ratio. */
export const motorCheck = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.motor-check`,
  title: 'A motor says which joint it drives, and its torque is worked out from the payload at its reach and judged through a gear ratio, in the Checks panel',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(dialog, sentence, 'Continue');
    await dialog.getByRole('radio', { name: kind }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();
    await expect(dialog).toBeHidden();

    // A motor and a bearing it turns, mated by a revolute joint.
    await ribbonTab(page, 'Assembly');
    await page.getByRole('button', { name: 'Standard parts' }).click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await insertFromLibrary(parts, 'NEMA 17', /NEMA 17/);
    await insertFromLibrary(parts, '608', /608/, 47.15);
    await parts.getByRole('button', { name: 'Close standard parts' }).click();
    await documentCommand(page, 'Mate').click();
    const form = page.getByRole('region', { name: 'New mate' });
    // The motor is the base; the bearing, the part just placed, is already the one that moves.
    await form.getByRole('combobox', { name: 'Base component' }).selectOption({ index: 1 });
    await expect(form.getByRole('combobox', { name: 'Moving component' }).locator('option:checked')).toContainText('608ZZ');
    await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
    await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
    await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Revolute' });
    await form.getByRole('combobox', { name: 'Axis' }).selectOption({ label: 'Y' });
    await form.getByRole('button', { name: 'Create mate' }).click();
    await expect(form).toBeHidden();

    // Nothing says what the motor drives yet, and the Checks panel says so.
    await page.getByRole('button', { name: 'Standard parts' }).click();
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /^NEMA 17 stepper motor/ }).click();
    const drive = parts.getByRole('region', { name: /^The joint .* drives$/ });
    await expect(drive).toContainText('Leave Torque above empty');
    await drive.getByRole('combobox', { name: 'Joint it drives' }).selectOption({ index: 1 });
    await drive.getByRole('button', { name: 'Check motor torque' }).click();

    // Direct drive: the NEMA 17 holds 0.59 N·m. 5 lb at 0.5 m alone needs about 11 N·m, and an arm is held to lifting 25 lb.
    const result = drive.getByRole('status', { name: /^Motor torque check/ });
    await expect(result).toContainText('Fail');
    await expect(result).toContainText(/needs \d+(\.\d+)? N·m at its worst pose: .* for the 2\.27 kg payload at 500 mm, the stated reach/);
    await expect(result).toContainText(/against the motor's holding torque of 0\.59 N·m, driven direct: 0\.59 N·m, short by [\d,]+%/);
    await expect(result).toContainText(/Load in the hand: 25 lb \(11\.3 kg\) at 500 mm from Revolute 1 = 55\.6 N·m\./);
    await expect(result).toContainText('No measured arm, so a 70 kg, 1.7 m adult is assumed.');
    await expect(result).toContainText(/Use a reduction of at least 2\d\d:1, or choose one of the \d+ library motors? that carry it\./);

    // Through a reduction it holds.
    await drive.getByLabel('Gear ratio (:1)').fill('300');
    await drive.getByRole('button', { name: 'Check motor torque' }).click();
    await expect(result).toContainText('Pass');
    await expect(result).toContainText(/through 300:1 at 90% efficiency: 159 N·m, \d+% to spare/);
    await parts.getByRole('button', { name: 'Close standard parts' }).click();

    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const motor = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'torque for the joint it drives' });
    await expect(motor).toContainText('Pass');
    const needs = checks.getByRole('list', { name: 'Needs' }).getByRole('listitem');
    await expect(needs.filter({ hasText: 'Cycle time' })).toContainText('Pass');

    // The joint is asked to turn further: what was worked out no longer holds, and says so.
    await ribbonTab(page, 'Assembly');
    await (await featureTree(page)).getByRole('button', { name: /^Revolute 1\b/ }).click();
    await page.getByRole('radio', { name: 'Driven' }).check();
    await page.getByRole('textbox', { name: 'Angle range minimum' }).fill('0');
    await page.getByRole('textbox', { name: 'Angle range maximum' }).fill('180');
    await page.getByRole('button', { name: 'Apply drive' }).click();
    await expect(motor).toContainText('Out of date');
    await expect(motor).toContainText(/It was worked out when the joint needed \d+(\.\d+)? N·m\./);
    await expect(checks).toContainText('1 to fix');
    await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17 stepper motor/ })).toHaveAccessibleDescription(/Out of date/);

    await motor.getByRole('button', { name: /^Show me/ }).click();
    await expect(page.getByRole('complementary', { name: 'Standard parts' }).getByRole('region', { name: /^The joint .* drives$/ })).toBeVisible();
    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** Every screwed joint is judged in Checks with no button to press: the tension and shear on its screws and the printed
 * material under the washer, at the required safety factor. It follows the mass of a part, and an overload fails and says
 * which larger screw or how many more would carry it. */
export const boltCheck = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.bolt-check`,
  title: 'Every screwed joint reads Pass or Fail in Checks with its numbers, follows the mass of its parts, and an overload fails with the size or count that would carry it',
  run: async (context) => {
    const { page, expect } = context;
    // A printed plate that takes M4 screws.
    const queue = await propose(context, 'A mounting plate 40 x 30 mm with M4 holes, 3 mm thick');
    await proposal(queue, 'Mounting plate with M4 holes').press('Accept');
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'FDM 3D printing' });
    await nameDocument(context, 'Bolt plate');
    await saveDocumentNamed(context, 'Bolt plate');

    // Placed in a design that states a payload, and screwed down.
    await page.getByRole('button', { name: 'New design…' }).click();
    const design = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(design, sentence, 'Continue');
    await design.getByRole('radio', { name: kind }).check();
    await design.getByRole('button', { name: 'Create blank design' }).click();
    await expect(design).toBeHidden();
    await insertSaved(page, /^Bolt plate/);
    await page.getByRole('button', { name: 'Add fasteners' }).click();
    const assemblyQueue = page.getByRole('complementary', { name: 'Proposals' });
    await assemblyQueue.getByRole('article', { name: /^4 × M4 × \d+ screws with washers$/ }).getByRole('button', { name: 'Accept' }).click();

    // Nothing is run: the joint is already judged, with its numbers, the payload at the worst pose and the plastic labelled rough.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const joint = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'bolted joint' });
    await expect(joint).toHaveCount(1);
    await expect(joint).toContainText('Pass');
    await expect(joint).toContainText(/Holds\. The weakest link is the .* at \d+% of what it can take/);
    await expect(joint).toContainText(/Each screw takes [\d.]+ N of tension and [\d.]+ N of shear at the worst pose, from .* plus the 2\.27 kg payload of the brief/);
    await expect(joint).toContainText('rough estimate from assumed strengths');
    const figures = joint.getByRole('table', { name: /^Figures:/ });
    await expect(figures).toContainText('With the safety factor of 2');
    await expect(figures.getByRole('row', { name: /^Screw tension/ })).toContainText('5,100 N');
    await expect(figures).toContainText('Material under the screws: a rough estimate');
    await expect(figures.getByRole('row', { name: /under the washer: crushing/ })).toContainText('Generic PETG printed polymer, FDM printed at 20% infill, 3 mm thick, Ø9 mm washer on a Ø4.5 mm hole');
    await expect(checks.getByRole('list', { name: 'Needs' }).getByRole('listitem').filter({ hasText: 'Payload' })).toContainText('Pass');
    const tension = async () => Number((await joint.textContent())!.match(/takes ([\d,.]+) N of tension/)![1].replace(',', ''));
    const light = await tension();

    // The plate is weighed at far more than it is, and the joint is judged again: the printed plastic gives way before the screws do.
    await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /^Bolt plate/ }).click();
    const measured = page.getByRole('group', { name: 'Weight', exact: true }).getByRole('textbox', { name: 'Measured weight (g)' });
    await measured.fill('220000');
    await measured.press('Enter');
    await saveDocumentNamed(context, 'Bolt plate');
    await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /, Assembly/ }).click();
    await page.getByRole('button', { name: /^Update to revision \d+ for Bolt plate/ }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(joint).toContainText('Fail');
    await expect(joint).toContainText(/Over what it can take: the .* is at \d{3,}%/);
    await expect(figures.getByRole('row', { name: /under the washer: pull-through/ })).toContainText('over');
    expect(await tension()).toBeGreaterThan(light * 10);
    await expect(joint).toContainText(/Suggested fix\s*(Use |Any of these would carry it: )M\d screws, the same 4 \(uses \d+%/);
    await expect(checks).toContainText(/\d+ to fix/);

    // The fix is one review, and once it is accepted the joint is judged again with the new screws.
    await joint.getByRole('button', { name: /^Review: change the screw to M\d/ }).first().click();
    await assemblyQueue.getByRole('article', { name: /^Change 4 screws from M4 to M\d/ }).getByRole('button', { name: 'Accept' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(joint).toContainText('Pass');
    await expect(joint).toContainText(/4 × M\d/);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** What a decision rests on. A choice that links no analysis reads Chosen by you, not analyzed; linking the bolted joint, which
 * passes, makes it Backed by analysis; and when the joint fails it reads Contradicted, in the panel and in the report. */
export const decisionEvidence = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.decision-evidence`,
  title: 'A decision lists the analysis it rests on: Chosen by you, not analyzed until a linked check passes, then Backed by analysis, then Contradicted when it fails, and the report has an Evidence column',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    await openWorkspace(context);
    const queue = await propose(context, 'A mounting plate 40 x 30 mm with M4 holes, 3 mm thick');
    await proposal(queue, 'Mounting plate with M4 holes').press('Accept');
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'FDM 3D printing' });
    await nameDocument(context, 'Evidence plate');
    await saveDocumentNamed(context, 'Evidence plate');

    await page.getByRole('button', { name: 'New design…' }).click();
    const design = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(design, sentence, 'Continue');
    await design.getByRole('radio', { name: kind }).check();
    await design.getByRole('button', { name: 'Create blank design' }).click();
    await expect(design).toBeHidden();
    await nameDocument(context, 'Evidence rig');
    await insertSaved(page, /^Evidence plate/);
    await page.getByRole('button', { name: 'Add fasteners' }).click();
    const assemblyQueue = page.getByRole('complementary', { name: 'Proposals' });
    await assemblyQueue.getByRole('article', { name: /^4 × M4 × \d+ screws with washers$/ }).getByRole('button', { name: 'Accept' }).click();

    // A choice that only has the user's word behind it says so, and never says approved.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Decisions').click();
    const panel = page.getByRole('region', { name: 'Decisions for Evidence plate' });
    await panel.getByRole('button', { name: 'Record another choice' }).click();
    await panel.getByRole('textbox', { name: 'Question' }).fill('Is M4 big enough for the plate?');
    const names = panel.getByRole('textbox', { name: 'Option name' });
    await names.nth(0).fill('M4 screws');
    await names.nth(1).fill('M3 screws');
    await panel.getByRole('group', { name: /^M4 screws/ }).getByRole('radio', { name: 'Choose this' }).check();
    await panel.getByRole('textbox', { name: 'Why this choice' }).fill('The holes are already M4.');
    await panel.getByRole('textbox', { name: /^Why not M3 screws/ }).fill('Too small for the payload.');
    await panel.getByRole('button', { name: 'Record decision' }).click();
    const records = panel.getByRole('list', { name: 'Recorded decisions' });
    await expect(records).toContainText('Chosen by you, not analyzed');
    await expect(records).toContainText('Your word');
    await expect(records).not.toContainText(/approved/i);

    // Working shown step by step is listed as what it is, and does not back the choice by itself.
    await records.getByRole('button', { name: /^Revise Is M4 big enough/ }).click();
    await panel.getByRole('textbox', { name: 'What it works out' }).fill('Tension on one screw');
    await panel.getByRole('textbox', { name: 'Steps, one per line' }).fill('Payload 22 N over 4 screws\n5.5 N each, against 5100 N');
    await panel.getByRole('button', { name: 'Add this working' }).click();
    await panel.getByRole('button', { name: 'Update decision' }).click();
    await expect(records).toContainText('Hand calculation');
    await expect(records).toContainText('5.5 N each, against 5100 N');
    await expect(records).toContainText('Chosen by you, not analyzed');

    // Linking the bolted joint, which passes, backs it with the figure from Checks.
    await records.getByRole('button', { name: /^Revise Is M4 big enough/ }).click();
    await panel.getByRole('checkbox', { name: /bolted joint/ }).check();
    await panel.getByRole('button', { name: 'Update decision' }).click();
    await expect(records).toContainText('Backed by analysis');
    await expect(records).toContainText('Approved for this use');
    await expect(records).toContainText('Analysis result');
    await expect(records).toContainText(/Pass.*Holds\./);
    await saveDocumentNamed(context, 'Evidence rig');
    await page.reload();
    await (await component(page, 'Evidence plate')).click();
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Decisions').click();
    await expect(records).toContainText('Backed by analysis');

    // The plate is weighed at far more than it is: the joint fails, and the decision that leaned on it is contradicted.
    await page.getByRole('button', { name: 'Open part', exact: true }).click();
    const measured = page.getByRole('group', { name: 'Weight', exact: true }).getByRole('textbox', { name: 'Measured weight (g)' });
    await measured.fill('220000');
    await measured.press('Enter');
    await saveDocumentNamed(context, 'Evidence plate');
    await page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: /^Evidence rig/ }).click();
    await page.getByRole('button', { name: /^Update to revision \d+ for Evidence plate/ }).click();
    await (await component(page, 'Evidence plate')).click();
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Decisions').click();
    await expect(records).toContainText('Contradicted');
    await expect(records).not.toContainText(/approved/i);
    await expect(records).toContainText('Fail');

    // The report says the same, in an Evidence column, in its open items and in its Markdown.
    await documentCommand(page, 'Report').click();
    const report = page.getByRole('article', { name: /design rationale/i });
    const evidence = report.getByRole('table', { name: 'Decisions and the evidence each rests on' });
    await expect(evidence.getByRole('columnheader', { name: 'Evidence' })).toBeVisible();
    await expect(evidence.getByRole('row').filter({ hasText: 'Is M4 big enough' })).toContainText('Contradicted');
    await expect(evidence.getByRole('row').filter({ hasText: 'Is M4 big enough' })).toContainText(/Analysis result: .*bolted joint\), Fail/);
    await expect(evidence.getByRole('row').filter({ hasText: 'Is M4 big enough' })).toContainText('Hand calculation: Tension on one screw');
    await expect(report).toContainText('Step 2: 5.5 N each, against 5100 N');
    await expect(report).toContainText(/is contradicted: .*bolted joint\) fails/);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Markdown' }).click();
    const file = outputPath(`${id}-design-rationale.md`);
    await (await download).saveAs(file);
    const markdown = readFileSync(file, 'utf8');
    expect(markdown).toContain('| No. | Decision | Chosen | Standing | Evidence |');
    expect(markdown).not.toMatch(/approved/i);
    await page.getByRole('button', { name: 'Close report' }).click();

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** What the assembly says about a part is on the part's own page: a decision recorded about a component in the assembly, with what it
 * rests on, the need it serves and the assembly that holds it, listed under "How the design uses this part". Reading it changes
 * neither the part nor its revision. */
export const partRollup = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.part-rollup`,
  title: 'A part\'s page lists what the assembly says about it: the decision about it with its state, the need it serves and the assembly, without changing the part; a bought part\'s page is read beside the assembly',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const queue = await propose(context, 'A mounting plate 40 x 30 mm with M4 holes, 3 mm thick');
    await proposal(queue, 'Mounting plate with M4 holes').press('Accept');
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'FDM 3D printing' });
    await nameDocument(context, 'Rollup plate');
    await saveDocumentNamed(context, 'Rollup plate');

    await page.getByRole('button', { name: 'New design…' }).click();
    const design = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(design, sentence, 'Continue');
    await design.getByRole('radio', { name: kind }).check();
    await design.getByRole('button', { name: 'Create blank design' }).click();
    await expect(design).toBeHidden();
    await nameDocument(context, 'Rollup rig');
    await insertSaved(page, /^Rollup plate/);

    // The choice is recorded in the assembly, about the plate's component, and the form says where it will show.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Decisions').click();
    const panel = page.getByRole('region', { name: 'Decisions for Rollup plate' });
    await panel.getByRole('button', { name: 'Compare materials' }).click();
    await panel.getByRole('checkbox', { name: /Aluminum 6061-T6\s*CNC/ }).check();
    await panel.getByRole('checkbox', { name: /PETG.*\s*FDM/ }).check();
    await panel.getByRole('group', { name: /^Generic PETG.*, FDM/ }).getByRole('radio', { name: 'Choose this' }).check();
    await panel.getByRole('textbox', { name: 'Why this choice' }).fill('Printable in a classroom and light enough for the motor.');
    await panel.getByRole('textbox', { name: /^Why not Aluminum 6061-T6/ }).fill('Needs a machine shop.');
    await panel.getByRole('checkbox', { name: /^Payload:.*Rollup rig/ }).check();
    await expect(panel).toContainText('shows on the part\'s page, under How the design uses this part');
    await expect(panel).toContainText('It does not change the part\'s material or process');
    await panel.getByRole('button', { name: 'Record decision' }).click();
    await expect(panel.getByRole('list', { name: 'Recorded decisions' })).toContainText('Which material and process for Rollup plate?');
    await saveDocumentNamed(context, 'Rollup rig');

    // The part's own page says so, though nothing was recorded on the part.
    await page.getByRole('button', { name: 'Open part', exact: true }).click();
    const card = page.getByRole('region', { name: 'Active document' });
    const revision = await card.getByText(/^Isolated part · revision \d+$/).textContent();
    await card.getByRole('button', { name: 'How the design uses this part' }).click();
    const rollup = page.getByRole('region', { name: 'How the design uses Rollup plate' });
    const held = rollup.getByRole('region', { name: 'In Rollup rig' });
    await expect(held.getByRole('heading', { name: 'Which material and process for Rollup plate?' })).toBeVisible();
    await expect(held).toContainText('Chose Generic PETG printed polymer, FDM 3D printing of 2 considered');
    await expect(held).toContainText('Chosen by you, not analyzed.');
    await expect(held).toContainText('Printable in a classroom and light enough for the motor.');
    await expect(held.getByRole('list', { name: /^Needs this part serves/ })).toContainText('Payload:');
    await expect(held.getByRole('button', { name: 'Open Rollup rig' })).toBeVisible();
    await expect(held).not.toContainText(/approved/i);
    // Viewing it did not change the part: same revision, still saved.
    await expect(card.getByText(/^Isolated part · revision \d+$/)).toHaveText(revision!);
    await expect(card.getByText('Saved', { exact: true })).toBeVisible();

    // It leads back to the assembly where the decision is.
    await held.getByRole('button', { name: 'Open Rollup rig' }).click();
    await expect(page.getByRole('region', { name: 'Active document' }).getByRole('textbox', { name: 'Document name' })).toHaveValue('Rollup rig');

    // A bought part has no document to open, so its page is read beside the assembly, from its component, and changes nothing.
    await documentCommand(page, 'Standard parts').click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await insertFromLibrary(library, '608', /608ZZ/);
    await library.getByRole('button', { name: 'Close standard parts' }).click();
    await (await featureTree(page)).getByRole('button', { name: /^608/ }).first().click();
    const bought = page.getByRole('region', { name: 'Selected solid' });
    await expect(bought.getByRole('button', { name: 'Open part', exact: true })).toHaveCount(0);
    await bought.getByRole('button', { name: 'How the design uses this part' }).click();
    const boughtPage = page.getByRole('region', { name: /^How the design uses 608/ });
    await expect(boughtPage.getByRole('region', { name: 'In Rollup rig' })).toContainText(/Used as 608/);
    await expect(boughtPage.getByRole('region', { name: 'In Rollup rig' })).toContainText('No decision about this part is recorded in Rollup rig.');
    await expect(boughtPage.getByRole('button', { name: 'Open Rollup rig' })).toHaveCount(0);
    await boughtPage.getByRole('button', { name: 'Close how the design uses this part' }).click();
    await expect(boughtPage).toHaveCount(0);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const standardNode = (id: string, sentence: string, kind: RegExp, node: string): Step => ({
  id: `${id}.standard-node`,
  title: 'A standard part in the part tree is filled from the parts library',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(dialog, sentence, 'Continue');
    await dialog.getByRole('radio', { name: kind }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();
    await page.getByRole('region', { name: /proposed (part|system) tree/i }).getByRole('button', { name: /^Accept all \d+$/ }).click();

    await (await treeNode(page, node)).press('Enter');
    const selected = page.getByRole('region', { name: 'Selected node' });
    await expect(selected).toContainText('Standard part: Joint motor');
    await selected.getByRole('button', { name: 'Choose a standard part' }).click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await expect(parts).toContainText(`Choosing the part for ${node}`);
    await parts.getByRole('option', { name: /NEMA 17/ }).click();
    await parts.getByRole('button', { name: 'Use this part' }).click();
    await placeInHand(page);
    await expect(selected).toContainText(/Standard part: NEMA 17/);
    await expect(await featureTree(page)).toContainText(node);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const workspaceSolids = (id: string): Step => ({
  id: `${id}.workspace-solids`,
  title: 'The new 3D workspace renders a sample assembly and measures the solid you select',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'Sample assembly' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);

    const components = (await featureTree(page)).getByRole('listitem').getByRole('button');
    await expect.poll(() => components.count()).toBeGreaterThan(1);
    await components.first().click();
    await expect(components.first()).toHaveAttribute('aria-current', 'true');
    const selection = page.getByRole('region', { name: 'Selected solid' });
    await expect(selection).toContainText(/Volume[\d.,\s]+mm³/);

    // Exploding must change the drawn pixels, so a blank or frozen viewport fails.
    const viewport = page.getByRole('application', { name: '3D viewport' });
    const assembled = await viewport.screenshot();
    await page.getByRole('button', { name: 'Explode' }).click();
    await expect.poll(async () => assembled.equals(await viewport.screenshot())).toBe(false);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const workspaceDocument = (id: string, name: string): Step => ({
  id: `${id}.workspace-document`,
  title: `Keep ${name} as its own part document that survives a reload in the new workspace`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New part' }).first().click();
    const title = page.getByRole('textbox', { name: 'Document name' });
    await title.fill(name);
    await title.press('Enter');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: `Saved ${name}` })).toBeVisible();

    await page.reload();
    await expect(title).toHaveValue(name);
    await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Isolated part');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const autosave = (id: string): Step => ({
  id: `${id}.autosave`,
  title: 'Unsaved work is copied without making a revision, offered back after a reload, and Save makes the next revision',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    // Earlier steps may have left unsaved work that is offered back; this step is about its own.
    await expect(page.getByRole('switch', { name: 'Autosave' })).toBeVisible();
    const offered = page.getByRole('region', { name: 'Recovered unsaved changes' });
    if (await offered.count()) {
      await offered.getByRole('button', { name: 'Discard' }).click();
      await expect(offered).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'New part' }).first().click();
    const title = page.getByRole('textbox', { name: 'Document name' });
    const document = page.getByRole('region', { name: 'Active document' });
    await title.fill('Autosave bracket');
    await title.press('Enter');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(document).toContainText('revision 1');
    await expect(document).toContainText('Saved');

    await title.fill('Autosave bracket B');
    await title.press('Enter');
    await expect(document).toContainText('Unsaved changes');
    await expect(page.getByText(/^Autosaved \d\d:\d\d$/)).toBeVisible();
    await expect(document).toContainText('revision 1');
    await expect(page.getByRole('switch', { name: 'Autosave' })).toBeChecked();

    // The page is lost without saving: the old name is what was saved, and the new one is offered back.
    await page.reload();
    const recovered = page.getByRole('region', { name: 'Recovered unsaved changes' });
    await expect(recovered).toContainText(/Recovered unsaved changes from \d\d:\d\d/);
    await expect(recovered).toContainText('Autosave bracket B');
    await expect(recovered).toContainText('Undo history is not restored.');
    await expect(title).toHaveValue('Autosave bracket');
    await recovered.getByRole('button', { name: 'Restore' }).click();
    await expect(title).toHaveValue('Autosave bracket B');
    await expect(document).toContainText('Unsaved changes');
    await expect(document).toContainText('revision 1');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(document).toContainText('revision 2');
    await page.reload();
    await expect(title).toHaveValue('Autosave bracket B');
    await expect(page.getByRole('region', { name: 'Recovered unsaved changes' })).toHaveCount(0);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** Ask the workspace for proposals. The request starts its own blank document. */
const propose = async (context: StepContext, request: string): Promise<Locator> => {
  const { page, expect } = context;
  await openWorkspace(context);
  await page.getByRole('button', { name: 'Propose…' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Propose a part or joint' });
  await dialog.getByRole('textbox', { name: 'Describe a part or joint' }).fill(request);
  await dialog.getByRole('button', { name: 'Propose', exact: true }).click();
  await expect(dialog).toBeHidden();
  return page.getByRole('complementary', { name: 'Proposals' });
};

/** One proposal in the queue, and the decision on it. */
const proposal = (queue: Locator, title: string) => {
  const card = queue.getByRole('article', { name: title });
  return { card, press: (name: string) => card.getByRole('button', { name, exact: true }).click() };
};

export const saveAndReload = async ({ page, expect }: StepContext): Promise<void> => {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.reload();
};

export const proposedJoint = (id: string): Step => ({
  id: `${id}.proposals`,
  title: 'A joint with a motor mount is proposed, reviewed, and applied only when accepted',
  run: async (context) => {
    const { page, expect } = context;
    const queue = await propose(context, 'A joint with a NEMA 17 motor mount');
    const mount = proposal(queue, 'Motor mount plate');
    const link = proposal(queue, 'Output link');
    const joint = proposal(queue, 'Revolute joint at the motor shaft');
    const tree = await featureTree(page);

    // Proposed with its diff, reason and inputs, and nothing applied.
    await expect(mount.card.getByRole('list', { name: 'Changes' })).toContainText('Mount outline');
    await expect(mount.card).toContainText('NEMA 17');
    await expect(mount.card).toContainText('You said');
    await expect(queue).toContainText('No load, strength or fit has been analyzed');
    await expect(tree).toContainText('No components in this assembly');

    // What a rejected proposal would have added cannot be built on.
    await link.press('Reject');
    await expect(joint.card.getByRole('button', { name: 'Accept' })).toHaveAttribute('aria-disabled', 'true');
    await link.press('Undo reject');

    for (const item of [mount, link, joint]) await item.press('Accept');
    const joints = page.getByRole('list', { name: 'Mates' });
    await expect(joints).toContainText('Motor joint');
    await (await component(page, 'Motor mount plate')).click();
    await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*12,5\d\d mm³/);
    await joint.press('Undo accept');
    await expect(joints).toHaveCount(0);

    // The queue and its decisions are part of the document.
    await saveAndReload(context);
    await expect(joint.card).toContainText('To review');
    await expect(mount.card).toContainText('Accepted');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export const proposedPlate = (id: string): Step => ({
  id: `${id}.proposals`,
  title: 'A mounting plate with standard holes can be edited, its thickness typed in millimetres shown again in centimetres when the display units change with the form open, accepted and undone',
  run: async (context) => {
    const { page, expect } = context;
    const queue = await propose(context, 'A mounting plate 40 x 30 mm with M3 holes, 3 mm thick');
    const plate = proposal(queue, 'Mounting plate with M3 holes');
    const tree = await featureTree(page);
    await expect(plate.card).toContainText('holes 4 × Ø3.4 mm');

    await plate.press('Edit');
    await plate.card.getByRole('textbox', { name: 'Thickness (mm)' }).fill('4');
    // The field once kept the 4 under a label in centimetres, and Update took it as 4 cm. 4 mm is 0.4 cm.
    const display = page.getByRole('combobox', { name: 'Display units' });
    await display.selectOption({ label: 'Centimeters' });
    await expect(plate.card.getByRole('textbox', { name: 'Thickness (cm)' })).toHaveValue('0.4');
    await plate.press('Update proposal');
    await expect(plate.card).toContainText('You set');
    await display.selectOption({ label: 'Millimeters' });
    await expect(tree).toContainText('No features yet');

    await plate.press('Accept');
    await tree.getByRole('button', { name: /^Extrude/ }).click();
    // (40 × 30 − 4 holes of 3.4 mm) × 4 mm: the holes are real geometry.
    await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*4,65\d(\.\d+)? mm³/);
    // The decision is an ordinary step: the workspace Undo and Redo take it back and forth.
    const commands = page.getByRole('toolbar', { name: 'CAD commands' });
    await commands.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(tree).toContainText('No features yet');
    await commands.getByRole('button', { name: 'Redo', exact: true }).click();
    await plate.press('Undo accept');
    await expect(tree).toContainText('No features yet');

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** A part for the assembly: a rectangle of `size` [length, width] extruded `size[2]`. */
export interface LinkSpec {
  name: string;
  size: [number, number, number];
}

export const documentCommand = (page: StepContext['page'], name: string) =>
  page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name, exact: true });

/** A command of the bar over the view: the standard views, Fit, Tree and References. */
export const viewCommand = (page: StepContext['page'], name: string) =>
  page.getByRole('toolbar', { name: 'View' }).getByRole('button', { name, exact: true });

/** Puts down the part in hand through the placement bar: at the origin, or with its origin at this X in millimeters. */
export const placeInHand = async (page: StepContext['page'], x?: number, y?: number): Promise<void> => {
  const bar = page.getByRole('region', { name: /^Placing / });
  // The unit is typed, since an assembly may be showing meters.
  if (x !== undefined) await bar.getByRole('textbox', { name: 'X' }).fill(`${x} mm`);
  if (y !== undefined) await bar.getByRole('textbox', { name: 'Y' }).fill(`${y} mm`);
  await bar.getByRole('button', { name: 'Place', exact: true }).click();
};

/** Inserts a saved part from the Insert dialog and places it. */
export const insertSaved = async (page: StepContext['page'], option: RegExp, x?: number): Promise<void> => {
  await documentCommand(page, 'Insert component').click();
  await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: option }).click();
  await placeInHand(page, x);
};

/** A saved aluminum part's button in the Insert dialog: the whole name, so "Elbow plate" is not taken for "Elbow". */
export const aluminumPart = (name: string): RegExp => new RegExp(`^${name}\\s*Aluminum 6061-T6`);

/** Opens a tab of the command ribbon, as a user does before using a command on it.
 * Its accessible name can carry a count after it. */
export const ribbonTab = async (page: StepContext['page'], name: 'Features' | 'Sketch' | 'Assembly' | 'Analyze') => {
  // Wait for the document first: one still reopening after a reload brings its own tab with it.
  await page.getByRole('navigation', { name: 'Open documents' }).getByRole('listitem').first().waitFor();
  await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('tab', { name: new RegExp(`^${name}`) }).click();
};

export const saveDocumentNamed = async ({ page, expect }: StepContext, name: string): Promise<void> => {
  await documentCommand(page, 'Save').click();
  await expect(page.getByRole('status').filter({ hasText: `Saved ${name}` })).toBeVisible();
};

export const nameDocument = async ({ page }: StepContext, name: string): Promise<void> => {
  const title = page.getByRole('textbox', { name: 'Document name' });
  await title.fill(name);
  await title.press('Enter');
};

const leaveWorkspace = async (context: StepContext): Promise<void> => {
  await context.page.getByRole('link', { name: 'Classic cockpit' }).click();
  await openCockpit(context);
};

export const modelLink = async (context: StepContext, { name, size: [length, width, depth] }: LinkSpec): Promise<void> => {
  const { page } = context;
  await documentCommand(page, 'New part').click();
  await nameDocument(context, name);
  await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Aluminum 6061-T6' });
  await extrudeBlock(context, [length, width, depth]);
  await saveDocumentNamed(context, name);
};

/** The U/V form is the exact path, folded away until it is asked for. */
export const openCoordinates = async (page: StepContext['page']): Promise<void> => {
  const toggle = page.getByRole('button', { name: 'Enter coordinates' });
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
};

/** A new hole's position and size fields are folded away under Exact values. */
export const openExactValues = async (page: StepContext['page']): Promise<void> => {
  await page.getByText('Exact values', { exact: true }).click();
};

/** Sketch a rectangle on XY in the open part and extrude it. */
export const extrudeBlock = async ({ page }: StepContext, [length, width, depth]: LinkSpec['size']): Promise<void> => {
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
};

/** Brings a tab of the design tree forward. A document with only the tree has no tabs. */
export const showTab = async (page: StepContext['page'], name: 'Tree' | 'Plan' | 'Requirements'): Promise<void> => {
  const tab = page.getByRole('tab', { name, exact: true });
  if (name === 'Tree' && !await tab.count()) return;
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
};
/** What the open document is made of: a part's features, an assembly's components, fasteners and mates. */
export const featureTree = async (page: StepContext['page']) => {
  await showTab(page, 'Tree');
  return page.getByRole('navigation', { name: 'Feature tree' });
};
/** The assembly's degrees of freedom, mass and center of mass, at the end of the tree. */
export const assemblySummary = async (page: StepContext['page']) => {
  await showTab(page, 'Tree');
  return page.getByRole('region', { name: 'Assembly properties' });
};
/** The design broken down into parts. */
export const systemTree = async (page: StepContext['page']) => {
  await showTab(page, 'Plan');
  return page.getByRole('tree', { name: 'System tree' });
};
/** What the design has to meet. */
export const requirementList = async (page: StepContext['page']) => {
  const list = page.getByRole('region', { name: 'Requirements' });
  // The classic cockpit lists them without tabs.
  if (!await list.count()) await showTab(page, 'Requirements');
  return list;
};

export const component = async (page: StepContext['page'], name: string) =>
  (await featureTree(page)).getByRole('button', { name: new RegExp(`^${name}(\\s*,\\s*(Anchored|Static|Driven|Free)( · standard)?)?$`) });

export const assemblyInsert = (id: string, assembly: string, parts: LinkSpec[]): Step => ({
  id: `${id}.assembly-insert`,
  title: 'Insert saved parts into an assembly as components, the first one grounded, and total their mass',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    for (const part of parts) await modelLink(context, part);

    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, assembly);
    // Set out in a row along X, 20 mm apart.
    let x = 0;
    for (const part of parts) {
      await insertSaved(page, aluminumPart(part.name), x);
      x += part.size[0] + 20;
    }

    for (const part of parts) await expect(await component(page, part.name)).toBeVisible();
    await expect(await component(page, parts[0]!.name)).toHaveText(/Anchored/);
    const summary = await assemblySummary(page);
    await expect(summary).toContainText(`Degrees of freedom${(parts.length - 1) * 6}`);
    const grams = parts.reduce((sum, { size }) => sum + size[0] * size[1] * size[2] * 0.0027, 0);
    await expect(summary).toContainText(`Weight${Number(grams.toPrecision(4))} g`);
    await saveDocumentNamed(context, assembly);
    await leaveWorkspace(context);
  },
});

/** Mates the inserted parts end to end, then moves the first joint by value and by dragging. */
/** Every component and mate of the open assembly can be reached under one Design tree heading. */
export const designTree = (id: string, assembly: string, chain: string[]): Step => ({
  id: `${id}.design-tree`,
  title: 'All components and mates of an assembly are reachable under one Design tree heading',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(assembly);

    // The strip of open documents is named, so it is not taken for the tree.
    await expect(page.getByRole('navigation', { name: 'Open documents' })).toContainText('Open');
    await expect(page.getByRole('heading', { name: 'Design tree' })).toHaveCount(1);
    const tree = await featureTree(page);
    await expect(tree.getByRole('heading', { name: 'Components' })).toBeVisible();
    await expect(tree.getByRole('heading', { name: 'Mates' })).toBeVisible();
    // Reachable on a laptop screen: each is scrolled to inside the panel and ends up on screen.
    for (const name of chain) {
      const row = await component(page, name);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport();
    }
    const mate = tree.getByRole('button', { name: /^Revolute 1\b/ });
    await mate.scrollIntoViewIfNeeded();
    await expect(mate).toBeInViewport();
    await mate.click();
    await expect(mate).toHaveAttribute('aria-current', 'true');

    // A component opens to its features from the keyboard.
    const first = await component(page, chain[0]!);
    await first.focus();
    await first.press('ArrowRight');
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(tree.getByRole('list', { name: `Features of ${chain[0]}` })).toBeVisible();
    await first.press('ArrowLeft');
    await expect(first).toHaveAttribute('aria-expanded', 'false');
    await leaveForCockpit(context);
  },
});

export const mateMovesChain = (id: string, assembly: string, chain: string[], tip: string): Step => ({
  id: `${id}.mate-moves-chain`,
  title: `A joint constrains motion: moving ${chain[1]} carries ${tip} with it, within limits`,
  run: async (context) => {
    const { page, expect } = context;
    const [ground, root] = chain as [string, string];
    await openWorkspace(context);
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(assembly);

    const form = page.getByRole('region', { name: 'New mate' });
    for (let index = 1; index < chain.length; index++) {
      await documentCommand(page, 'Mate').click();
      await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: chain[index - 1]! });
      await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: index === 1 ? '+Z face' : '+X face' });
      await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: chain[index]! });
      await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−X face' });
      await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Revolute' });
      await form.getByRole('combobox', { name: 'Axis' }).selectOption({ label: index === 1 ? 'Z' : 'Y' });
      if (index === 1) {
        await form.getByRole('textbox', { name: 'Rotation limit minimum' }).fill('-60');
        await form.getByRole('textbox', { name: 'Rotation limit maximum' }).fill('60');
      }
      await form.getByRole('button', { name: 'Create mate' }).click();
      await expect(form).toBeHidden();
    }
    await expect(await assemblySummary(page)).toContainText(`Degrees of freedom${chain.length - 1}`);

    const centerOf = async (name: string): Promise<string> => {
      await (await component(page, name)).click();
      const panel = page.getByRole('region', { name: 'Selected solid' });
      await expect(panel.getByRole('heading', { name })).toBeVisible();
      return panel.getByText('Center X, Y, Z').locator('xpath=following-sibling::dd').innerText();
    };
    const tipBefore = await centerOf(tip);
    const groundBefore = await centerOf(ground);

    const tree = await featureTree(page);
    const rotation = page.getByRole('textbox', { name: 'Rotation (°)' });
    const turnTo = async (degrees: string) => {
      await tree.getByRole('button', { name: /^Revolute 1\b/ }).click();
      await rotation.fill(degrees);
      await rotation.press('Enter');
    };
    await turnTo('45');
    await expect(rotation).toHaveValue('45');
    expect(await centerOf(tip), `${tip} follows the joint`).not.toBe(tipBefore);
    expect(await centerOf(ground), `${ground} is grounded`).toBe(groundBefore);
    await turnTo('400');
    await expect(rotation).toHaveValue('60');
    await turnTo('0');
    expect(await centerOf(tip)).toBe(tipBefore);
    // The tree says the joint in words.
    const sentence = `${root} turns on ${ground}, ±60°`;
    await expect(tree.getByRole('button', { name: /^Revolute 1\b/ })).toContainText(sentence);

    // Drag the part itself in the viewport, looking down the joint axis.
    await page.getByRole('button', { name: 'Top', exact: true }).click();
    await (await component(page, root)).click();
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await expect(viewport).toHaveAttribute('data-grab-point', /,/);
    const [x, y] = (await viewport.getAttribute('data-grab-point'))!.split(',').map(Number) as [number, number];
    const box = (await viewport.boundingBox())!;
    await page.mouse.move(box.x + x, box.y + y);
    // Under the pointer, before anything moves: what goes with it, the turn it has left and the mates on it.
    await expect(page.getByRole('status', { name: 'Relationship' })).toContainText(sentence);
    await expect(viewport).toHaveAttribute('data-relation-parts', String(chain.length - 1));
    await expect(viewport).toHaveAttribute('data-relation-freedom', 'rz');
    await expect(viewport).toHaveAttribute('data-relation-links', String(Math.min(2, chain.length - 1)));
    await page.mouse.down();
    await page.mouse.move(box.x + x, box.y + y - 30, { steps: 5 });
    await expect.poll(async () => Number(await rotation.inputValue())).toBeGreaterThan(0);
    // Far past the limit: the joint stops there.
    await page.mouse.move(box.x + x - 300, box.y + y - 200, { steps: 10 });
    await page.mouse.up();
    await expect(rotation).toHaveValue('60');
    expect(await centerOf(tip)).not.toBe(tipBefore);
    expect(await centerOf(ground)).toBe(groundBefore);
    // The drag was a test of the joint: Undo takes it back.
    await documentCommand(page, 'Undo').click();
    expect(await centerOf(tip), 'Undo takes the drag back').toBe(tipBefore);
    await documentCommand(page, 'Redo').click();
    expect(await centerOf(tip)).not.toBe(tipBefore);

    await saveDocumentNamed(context, assembly);
    await leaveWorkspace(context);
  },
});

export const motionSemantics = (id: string, assembly: string, anchored: string, moving: string, motion: 'Driven' | 'Free'): Step => ({
  id: `${id}.motion-semantics`,
  title: `Declare ${anchored} anchored and ${moving} ${motion.toLowerCase()}, see it marked, and preview only what may move`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(assembly);

    const role = page.getByRole('combobox', { name: /motion role/i });
    await (await component(page, anchored)).click();
    await role.selectOption({ label: 'Anchor' });
    await (await component(page, moving)).click();
    await role.selectOption({ label: motion });
    await expect(page.getByRole('img', { name: `${anchored}: Anchored`, exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: `${moving}: ${motion}`, exact: true })).toBeVisible();

    const centerOf = async (name: string): Promise<string> => {
      await (await component(page, name)).click();
      const panel = page.getByRole('region', { name: 'Selected solid' });
      await expect(panel.getByRole('heading', { name })).toBeVisible();
      return panel.getByText('Center X, Y, Z').locator('xpath=following-sibling::dd').innerText();
    };
    const anchoredAt = await centerOf(anchored);
    const movingAt = await centerOf(moving);
    const start = page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: 'Preview motion' });
    const preview = page.getByRole('region', { name: 'Motion preview' });
    await start.click();
    // Scrub rather than wait for playback, which reduced motion does not start.
    await preview.getByRole('slider', { name: 'Preview time' }).fill('1');
    expect(await centerOf(moving), `${moving} moves in the preview`).not.toBe(movingAt);
    expect(await centerOf(anchored), `${anchored} is anchored`).toBe(anchoredAt);
    await preview.getByRole('button', { name: 'Stop preview' }).click();
    expect(await centerOf(moving), 'the preview changes nothing').toBe(movingAt);

    await saveAndReload(context);
    await (await component(page, moving)).click();
    await expect(role.locator('option:checked')).toHaveText(motion);
    await expect(page.getByRole('img', { name: `${moving}: ${motion}`, exact: true })).toBeVisible();
    await leaveForCockpit(context);
  },
});

/** The centre of a component in the world, as the properties panel reads it. */
const worldCenter = async ({ page, expect }: StepContext, name: string): Promise<string> => {
  await (await component(page, name)).click();
  const panel = page.getByRole('region', { name: 'Selected solid' });
  await expect(panel.getByRole('heading', { name })).toBeVisible();
  return panel.getByText('Center X, Y, Z').locator('xpath=following-sibling::dd').innerText();
};

/** Parts are picked up and dropped, not only mated by form: dragging moves the part and not the
 * camera, an anchored part stays put and is marked, a part dragged to another snaps and mates, and two
 * clicked faces or edges mate and turn the part to fit. The joint is offered at the pointer in words,
 * and its range is set by dragging it to each end stop. Each mate is one step to Undo. */
export const dragMates = (id: string, assembly: string, [anchored, moving]: [LinkSpec, LinkSpec]): Step => ({
  id: `${id}.drag-mates`,
  title: `Drag ${moving.name} and it moves, not the camera; anchor ${anchored.name}; drop, or click faces or edges, and they join in one Undo; drag the joint to its end stops`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, assembly);
    await insertSaved(page, aluminumPart(anchored.name));
    await insertSaved(page, aluminumPart(moving.name), anchored.size[0] + 20);
    // Looking straight down, the view is the plan and a drag in the view is a drag across the plan.
    await page.getByRole('button', { name: 'Top', exact: true }).click();
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    const box = (await viewport.boundingBox())!;
    const screenAt = async (name: string): Promise<[number, number]> => {
      await (await component(page, name)).click();
      await expect(page.getByRole('region', { name: 'Selected solid' }).getByRole('heading', { name })).toBeVisible();
      // The point follows the selection a frame later, so wait for it to hold still.
      await expect.poll(async () => {
        const first = await viewport.getAttribute('data-grab-point');
        await page.waitForTimeout(200);
        return first !== null && first === await viewport.getAttribute('data-grab-point');
      }).toBe(true);
      const [x, y] = (await viewport.getAttribute('data-grab-point'))!.split(',').map(Number) as [number, number];
      return [box.x + x, box.y + y];
    };
    const drag = async (from: [number, number], by: [number, number]) => {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(from[0] + by[0] / 2, from[1] + by[1] / 2, { steps: 4 });
      await page.mouse.move(from[0] + by[0], from[1] + by[1], { steps: 4 });
      await page.mouse.up();
    };
    const anchoredFirst = await screenAt(anchored.name), movingFirst = await screenAt(moving.name);
    const anchoredBefore = await worldCenter(context, anchored.name), movingBefore = await worldCenter(context, moving.name);
    // The anchored part is marked, and says so on its own menu.
    await expect(page.getByRole('img', { name: `${anchored.name}: Anchored`, exact: true })).toBeVisible();

    // Dragging a part that nothing anchors moves it, and the camera stays where it was.
    await drag(movingFirst, [0, 70]);
    expect(await worldCenter(context, moving.name), `${moving.name} moved`).not.toBe(movingBefore);
    expect(await screenAt(anchored.name), 'the camera did not turn').toEqual(anchoredFirst);
    expect(await worldCenter(context, anchored.name)).toBe(anchoredBefore);
    await documentCommand(page, 'Undo').click();
    expect(await worldCenter(context, moving.name), 'Undo puts it back').toBe(movingBefore);

    // Anchor it from its own menu: it no longer moves under the pointer, and the menu offers to let it go.
    await page.mouse.click(...movingFirst, { button: 'right' });
    const menu = page.getByRole('menu', { name: moving.name });
    await expect(menu.getByRole('menuitem', { name: /^Anchor/ })).toBeFocused();
    await menu.getByRole('menuitem', { name: /^Anchor/ }).click();
    await expect(page.getByRole('img', { name: `${moving.name}: Anchored`, exact: true })).toBeVisible();
    await drag(movingFirst, [0, 70]);
    expect(await worldCenter(context, moving.name), `${moving.name} is anchored`).toBe(movingBefore);
    // That drag turned the view, so look down again.
    await page.getByRole('button', { name: 'Top', exact: true }).click();
    await expect.poll(() => screenAt(moving.name)).toEqual(movingFirst);
    await page.mouse.click(...movingFirst, { button: 'right' });
    await page.getByRole('menu', { name: moving.name }).getByRole('menuitem', { name: /^Unanchor/ }).click();
    await expect(page.getByRole('img', { name: `${moving.name}: Anchored`, exact: true })).toBeHidden();

    // Drag it toward the anchored part, side to side with a gap between them: the faces snap, and releasing mates them.
    const pixelsPerMm = (movingFirst[0] - anchoredFirst[0]) / ((anchored.size[0] + moving.size[0]) / 2 + 20);
    await drag(movingFirst, [-20 * pixelsPerMm, 0]);
    await expect((await featureTree(page)).getByRole('button', { name: /^Planar 1\b/ })).toBeVisible();
    // What was made is said where the part was let go, with the other thing it could be.
    const chip = page.getByRole('group', { name: 'Joint' });
    await expect(chip.getByRole('status')).toHaveText(`${moving.name} rests on ${anchored.name}`);
    await expect(chip.getByRole('radio', { name: 'Rests on' })).toBeFocused();
    const made = (await featureTree(page)).getByRole('button', { name: /^Planar 1\b/ });
    await expect(made).toContainText(`${moving.name} slides and turns on ${anchored.name}`);
    // The row, by keyboard, shows the pair in the view.
    await made.focus();
    const caption = page.getByRole('status', { name: 'Relationship' });
    await expect(caption.locator('strong')).toHaveText(`${moving.name} slides and turns on ${anchored.name}`);
    await expect(caption.locator('span')).toHaveText(`Drag ${moving.name} to try it. Undo takes it back.`);
    // Resting on the face it can still move, so only the dropped part is tinted, with what is left free.
    await expect(viewport).toHaveAttribute('data-relation-parts', '1');
    await expect(viewport).toHaveAttribute('data-relation-freedom', 'tx ty rz');
    await expect(viewport).toHaveAttribute('data-relation-links', '1');
    await chip.getByRole('radio', { name: 'Rests on' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(chip.getByRole('status')).toHaveText(`${moving.name} is fixed to ${anchored.name}`);
    await expect((await featureTree(page)).getByRole('button', { name: /^Fastened 1\b/ })).toBeVisible();
    const snapped = await worldCenter(context, moving.name);
    expect(snapped, `${moving.name} sits against ${anchored.name}`).not.toBe(movingBefore);
    expect(await worldCenter(context, anchored.name)).toBe(anchoredBefore);
    await documentCommand(page, 'Undo').click();
    await expect((await featureTree(page)).getByRole('button', { name: /^(Planar|Fastened) 1\b/ })).toBeHidden();
    await expect(chip).toBeHidden();
    expect(await worldCenter(context, moving.name), 'one Undo takes the mate and the move back').toBe(movingBefore);

    // Click a face on each part: the part turns to fit.
    await documentCommand(page, 'Mate').click();
    const form = page.getByRole('region', { name: 'New mate' });
    await expect(form.getByRole('combobox', { name: 'Base component' })).toHaveValue('');
    await page.mouse.click(...movingFirst);
    await expect(form).toContainText('is chosen');
    await page.mouse.click(...anchoredFirst);
    await expect((await featureTree(page)).getByRole('button', { name: /^Planar 1\b/ })).toBeVisible();
    expect(await worldCenter(context, moving.name), `${moving.name} turned and moved to fit`).not.toBe(movingBefore);
    await documentCommand(page, 'Undo').click();
    expect(await worldCenter(context, moving.name)).toBe(movingBefore);

    // Click the edges that face each other: the part slides along them, with no axis to choose from a list.
    await documentCommand(page, 'Mate').click();
    await page.mouse.click(movingFirst[0] - (moving.size[0] / 2) * pixelsPerMm, movingFirst[1]);
    await expect(form).toContainText('An edge');
    await page.mouse.click(anchoredFirst[0] + (anchored.size[0] / 2) * pixelsPerMm, anchoredFirst[1]);
    await expect(chip.getByRole('status')).toHaveText(`${moving.name} slides along the edge of ${anchored.name}`);
    await expect((await featureTree(page)).getByRole('button', { name: /^Slider 1\b/ })).toBeVisible();

    // Its range is set by dragging it to one end and then the other, and both are drawn.
    await chip.getByRole('button', { name: 'Set range by dragging' }).click();
    const range = page.getByRole('group', { name: 'Joint range' });
    await expect(range.getByRole('status')).toHaveText(`Drag ${moving.name} to one end stop and let go.`);
    const joinedAt = await screenAt(moving.name);
    await drag(joinedAt, [0, -25 * pixelsPerMm]);
    await expect(range.getByRole('status')).toContainText('Now drag');
    await expect(viewport).toHaveAttribute('data-ghosts', '1');
    await drag(await screenAt(moving.name), [0, 45 * pixelsPerMm]);
    await expect(range.getByRole('status')).toContainText(/^Slider 1 goes from -?[\d.]+ mm to -?[\d.]+ mm\.$/);
    await expect(viewport).toHaveAttribute('data-ghosts', '2');
    const travel = page.getByRole('slider', { name: 'Travel slider' });
    const [low, high] = [Number(await travel.getAttribute('min')), Number(await travel.getAttribute('max'))];
    expect(Math.abs(high - low - 45), 'the stops are 45 mm apart').toBeLessThan(2);
    await range.getByRole('button', { name: 'Done' }).click();
    await expect(viewport).not.toHaveAttribute('data-ghosts');
    // The range is one step, and the joint another.
    await documentCommand(page, 'Undo').click();
    await documentCommand(page, 'Undo').click();
    await expect((await featureTree(page)).getByRole('button', { name: /^Slider 1\b/ })).toBeHidden();
    expect(await worldCenter(context, moving.name)).toBe(movingBefore);

    await saveDocumentNamed(context, assembly);
    await leaveWorkspace(context);
  },
});

/** A part is put where the user points: an inserted part rides the cursor and lands where it is clicked, a face under
 * it previews the mate that clicking makes, a standard part is dragged from its panel into the view, and Escape puts
 * a part at the origin. */
export const placeByHand = (id: string, assembly: string, [first, second]: [LinkSpec, LinkSpec]): Step => ({
  id: `${id}.place-by-hand`,
  title: `Place ${first.name} with a click, mate ${second.name} to it as it is placed, drag a bearing in from the parts panel, and drop one at the origin`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, assembly);
    const viewport = page.getByRole('application', { name: '3D viewport' });
    const bar = page.getByRole('region', { name: /^Placing / });
    const take = async (part: LinkSpec) => {
      await documentCommand(page, 'Insert component').click();
      await page.getByRole('dialog', { name: 'Insert a component' }).getByRole('button', { name: aluminumPart(part.name) }).click();
      await expect(bar).toContainText(part.name);
      await expect(viewport).toBeFocused();
    };
    const tree = await featureTree(page);

    // With nothing placed yet a card covers the view; a part released over it still lands. The mouse
    // is moved as a user moves it, since the card only gives way once the drag is over the view.
    await documentCommand(page, 'Standard parts').click();
    const shelf = page.getByRole('complementary', { name: 'Standard parts' });
    await shelf.getByRole('searchbox', { name: 'Search parts' }).fill('608');
    const card = (await page.getByRole('heading', { name: 'This assembly is empty' }).boundingBox())!;
    await shelf.getByRole('option', { name: /608ZZ/ }).hover();
    await page.mouse.down();
    await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(tree.getByRole('button', { name: /^608ZZ/ })).toHaveCount(1);
    await documentCommand(page, 'Undo').click();
    await expect(tree.getByRole('button', { name: /^608ZZ/ })).toHaveCount(0);
    await shelf.getByRole('button', { name: 'Close standard parts' }).click();

    // In hand it is not yet a component; it becomes one where the view is clicked.
    await take(first);
    await expect(tree.getByRole('button', { name: new RegExp(`^${first.name}`) })).toHaveCount(0);
    const box = (await viewport.boundingBox())!;
    const spot: [number, number] = [box.x + box.width * 0.4, box.y + box.height * 0.45];
    await page.mouse.move(...spot);
    const pointed = await bar.getByRole('textbox', { name: 'X' }).inputValue();
    expect(Number(pointed), 'the part follows the pointer').not.toBe(0);
    await page.mouse.click(...spot);
    await expect(bar).toHaveCount(0);
    await expect(tree.getByRole('button', { name: new RegExp(`^${first.name}\\s*,\\s*Anchored$`) })).toBeVisible();
    const origin = await worldCenter(context, first.name);

    // Over a face of the first, the second shows the mate it would make, and the click makes both in one step.
    await page.getByRole('button', { name: 'Top', exact: true }).click();
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await (await component(page, first.name)).click();
    await expect.poll(async () => {
      const at = await viewport.getAttribute('data-grab-point');
      await page.waitForTimeout(200);
      return at !== null && at === await viewport.getAttribute('data-grab-point');
    }).toBe(true);
    const [x, y] = (await viewport.getAttribute('data-grab-point'))!.split(',').map(Number) as [number, number];
    const top = (await viewport.boundingBox())!;
    await take(second);
    await page.mouse.move(top.x + x, top.y + y);
    const preview = page.getByRole('status', { name: 'Mate preview' });
    await expect(preview).toContainText(`${second.name} rests on ${first.name}`);
    await expect(preview).toContainText('Click to mate.');
    await page.screenshot({ path: context.outputPath('place-snap.png') });
    await page.mouse.click(top.x + x, top.y + y);
    await expect(tree.getByRole('button', { name: /^Planar 1\b/ })).toBeVisible();
    await expect(preview).toBeHidden();
    await documentCommand(page, 'Undo').click();
    await expect(tree.getByRole('button', { name: /^Planar 1\b/ })).toHaveCount(0);
    await expect(tree.getByRole('button', { name: new RegExp(`^${second.name}`) })).toHaveCount(0);
    expect(await worldCenter(context, first.name), 'one Undo takes only the second part back').toBe(origin);

    // A standard part is dragged from its panel to where it goes.
    await documentCommand(page, 'Standard parts').click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('608');
    const view = (await viewport.boundingBox())!;
    // Bare floor, clear of the first part and of the card about it.
    await parts.getByRole('option', { name: /608ZZ/ }).dragTo(viewport, { targetPosition: { x: view.width * 0.12, y: view.height * 0.7 } });
    await expect(tree.getByRole('button', { name: /^608ZZ/ })).toHaveCount(1);
    await expect(bar).toHaveCount(0);

    // Escape puts the part in hand at the origin.
    await parts.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(bar).toContainText('608ZZ');
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    await expect(tree.getByRole('button', { name: /^608ZZ/ })).toHaveCount(2);
    await (await tree.getByRole('button', { name: /^608ZZ/ }).last()).click();
    const selected = page.getByRole('region', { name: 'Selected solid' });
    await expect(selected.getByText('Center X, Y, Z').locator('xpath=following-sibling::dd')).toHaveText(/^0, 0, [\d.]+ /);
    await page.screenshot({ path: context.outputPath('place-by-hand.png') });

    await saveDocumentNamed(context, assembly);
    await leaveWorkspace(context);
  },
});

/** Two components of a new assembly, side by side with a gap, for the fit and export steps. */
const insertTwo = async (context: StepContext, assembly: string, parts: [LinkSpec, LinkSpec]): Promise<void> => {
  const { page } = context;
  await openWorkspace(context);
  await documentCommand(page, 'New assembly').click();
  await nameDocument(context, assembly);
  await insertSaved(page, aluminumPart(parts[0].name));
  await insertSaved(page, aluminumPart(parts[1].name), parts[0].size[0] + 20);
};
/** Put the middle of the second component on the middle of the first, so they share the same place. */
const centerOn = async ({ page }: StepContext, [base, moving]: [LinkSpec, LinkSpec]): Promise<void> => {
  await ribbonTab(page, 'Assembly');
  await documentCommand(page, 'Mate').click();
  const form = page.getByRole('region', { name: 'New mate' });
  await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: base.name });
  await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: 'Center' });
  await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: moving.name });
  await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: 'Center' });
  await form.getByRole('button', { name: 'Create mate' }).click();
};

/** Parts that are not clear of each other are flagged before anything is made from them: a clean
 * assembly passes, a mate that puts one part inside another makes the result Out of date, checking
 * again fails it with both parts named, and Show me marks it in the assembly. */
export const assemblyFit = (id: string, assembly: string, parts: [LinkSpec, LinkSpec]): Step => ({
  id: `${id}.assembly-fit`,
  title: 'Parts that overlap are flagged with Show me, a clean assembly passes, and the result goes Out of date when a mate changes',
  run: async (context) => {
    const { page, expect } = context;
    const [first, second] = parts;
    await insertTwo(context, assembly, parts);
    await ribbonTab(page, 'Analyze');
    // Before anyone asks, the Checks panel says it has not been looked at.
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'Parts fit together' })).toContainText('Not checked');

    await documentCommand(page, 'Check fit').click();
    const panel = page.getByRole('region', { name: 'Assembly fit' });
    const list = panel.getByRole('list', { name: 'Fit' });
    await expect(list).toContainText(/Parts fit together\s*Pass/);
    await expect(list).toContainText('2 parts compared');
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).not.toHaveAttribute('data-fit-marks', /.+/);

    // A mate that puts one on the other changes the assembly, so the answer no longer stands.
    await centerOn(context, parts);
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const row = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'Parts fit together' });
    await expect(row).toContainText('Out of date');

    await documentCommand(page, 'Check fit').click();
    const found = page.getByRole('region', { name: 'Assembly fit' }).getByRole('list', { name: 'Fit' }).getByRole('listitem').filter({ hasText: `${first.name} and ${second.name} overlap` });
    await expect(found).toContainText('Fail');
    await expect(found).toContainText(/share .* of material/);
    await expect(found).toContainText('Suggested fix');
    await found.getByRole('button', { name: /^Show me/ }).click();
    await expect(found.getByRole('button', { name: /^Show me/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(viewport).toHaveAttribute('data-fit-marks', '1');
    // The same finding is in the Checks panel, on the parts' rows of the tree.
    await expect((await featureTree(page)).getByRole('button', { name: new RegExp(`^${second.name}`) })).toHaveAccessibleDescription(/Fail/);
    await documentCommand(page, 'Undo').click();
    await saveDocumentNamed(context, assembly);
    await leaveWorkspace(context);
  },
});

/** The assembly leaves as one STEP file with every part named and in place, beside the part mesh.
 * Its panel says what is unchecked or failing, and the file is made all the same. */
export const assemblyExport = (id: string, assembly: string, parts: [LinkSpec, LinkSpec]): Step => ({
  id: `${id}.assembly-export`,
  title: 'The whole assembly exports as a STEP file with its parts named and in place, and the export warns without blocking',
  run: async (context) => {
    const { page, expect } = context;
    await insertTwo(context, assembly, parts);
    await centerOn(context, parts);
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Check fit').click();
    const panel = page.getByRole('region', { name: 'Assembly fit' });
    await expect(panel.getByRole('list', { name: 'Fit' })).toContainText('Fail');

    const notes = panel.getByRole('status').filter({ hasText: 'Before you send this on' });
    await expect(notes).toContainText(/1 check fails: .* overlap/);
    const save = panel.getByRole('button', { name: /STEP$/ });
    await expect(save).toBeEnabled();
    const download = page.waitForEvent('download');
    await save.click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe(`${assembly}.step`);
    const step = readFileSync((await saved.path())!, 'utf8');
    expect(step.startsWith('ISO-10303-21;')).toBe(true);
    for (const part of parts) expect(step, `${part.name} is in the file`).toContain(`'${part.name}'`);
    await expect(panel).toContainText('2 components are in');
    await leaveWorkspace(context);
  },
});

export const featureHistory = (id: string, part: string): Step => ({
  id: `${id}.feature-history`,
  title: `Model ${part} as a sketch and extrude in the new workspace`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await page.getByRole('button', { name: 'New part' }).first().click();
    await page.getByRole('button', { name: 'New sketch' }).first().click();
    await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
    const points: Array<[number, number]> = [[0, 0], [80, 0], [80, 30], [0, 30]];
    for (const [u, v] of points) {
      await openCoordinates(page);
      await page.getByRole('textbox', { name: /Point U/ }).fill(String(u));
      await page.getByRole('textbox', { name: /Point V/ }).fill(String(v));
      await page.getByRole('button', { name: 'Add point' }).click();
    }
    await page.getByRole('button', { name: 'Close profile' }).first().click();
    await page.getByRole('button', { name: 'Finish sketch' }).first().click();
    await page.getByRole('button', { name: 'Extrude' }).first().click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('10');
    await page.getByRole('button', { name: 'Create extrusion' }).click();
    const tree = await featureTree(page);
    await expect(tree).toContainText('Sketch');
    await expect(tree).toContainText('Extrude');
    await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*24,000 mm³/);

    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

/** Draw with the pointer and no numbers, dimension with the tool, drag what is left free, pull the depth. */
export const drawFreely = (id: string): Step => ({
  id: `${id}.draw-freely`,
  title: 'Draw by dragging with no number fields, dimension with a tool, drag free geometry and pull the depth on the model',
  run: async (context) => {
    const { page, expect } = context;
    const sketch = await beginSketch(context, 'Rectangle');
    const viewport = page.getByRole('application', { name: '3D viewport' });
    // The view turns to face the plane, and points are read through where it ends up.
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await page.waitForTimeout(600);
    const box = (await viewport.boundingBox())!;
    const at = (x: number, y: number): [number, number] => [box.x + box.width * x, box.y + box.height * y];
    const drag = async (from: [number, number], to: [number, number]) => {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 8 });
      await page.mouse.up();
    };
    await drag(at(0.32, 0.25), at(0.56, 0.55));
    await expect(page.getByRole('textbox', { name: /Point U/ })).toHaveCount(0);
    await expect(sketch.state).toContainText('Under-defined · 4 sizes or positions left');
    await expect(sketch.elements.getByRole('button', { name: /^Remove Horizontal/ })).toHaveCount(2);

    await page.getByRole('button', { name: 'Dimension', exact: true }).click();
    await expect(page.getByText('Dimension: Esc to stop')).toBeVisible();
    await page.mouse.click(...at(0.44, 0.55));
    await page.mouse.click(...at(0.44, 0.66));
    const value = page.getByRole('textbox', { name: /^Distance/ });
    await expect(value).toBeFocused();
    const drawn = await value.inputValue();
    await value.press('Enter');
    const held = sketch.elements.getByRole('button', { name: new RegExp(`^Remove Distance ${drawn} mm`) });
    await expect(held).toBeVisible();
    await expect(sketch.state).toContainText('Under-defined · 3 sizes or positions left');

    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await drag(at(0.56, 0.25), at(0.62, 0.18));
    await expect(page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: 'Undo' })).toHaveAccessibleDescription(/Undo Drag/);
    // The dimension held while the rest of the shape moved.
    await expect(held).toBeVisible();

    await page.getByRole('button', { name: 'Finish sketch' }).first().click();
    await page.getByRole('button', { name: 'Extrude' }).first().click();
    const depth = page.getByRole('textbox', { name: /Extrusion depth/ });
    const before = await depth.inputValue();
    const handle = page.getByRole('slider', { name: 'Depth handle' });
    // Framing the preview moves the view once.
    await page.waitForTimeout(600);
    const grip = (await handle.boundingBox())!;
    const middle: [number, number] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
    await drag(middle, [middle[0], middle[1] - 60]);
    await expect(depth).not.toHaveValue(before);
    await page.getByRole('button', { name: 'Create extrusion' }).click();
    await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*[\d,.]+ mm³/);

    await leaveForCockpit(context);
  },
});

/** Ask what is still free in a drawn sketch, take some suggestions, leave one, and carry on. */
export const fullyDefine = (id: string): Step => ({
  id: `${id}.fully-define`,
  title: 'Ask to fully define a drawn sketch: keep, type and skip suggested values on the drawing, then finish with one left free',
  run: async (context) => {
    const { page, expect } = context;
    const sketch = await beginSketch(context, 'Rectangle');
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await page.waitForTimeout(600);
    const box = (await viewport.boundingBox())!;
    const at = (x: number, y: number): [number, number] => [box.x + box.width * x, box.y + box.height * y];
    await page.mouse.move(...at(0.32, 0.25));
    await page.mouse.down();
    await page.mouse.move(...at(0.58, 0.58), { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Circle', exact: true }).click();
    await page.mouse.click(...at(0.41, 0.38));
    await page.mouse.click(...at(0.44, 0.38));
    await expect(sketch.state).toContainText('Under-defined · 7 sizes or positions left');

    // Nothing is asked of the user until they ask for it.
    const panel = page.getByRole('region', { name: 'Fully define' });
    const suggested = page.locator('.sketch-label.is-ghost');
    await expect(panel).toHaveCount(0);
    await expect(suggested).toHaveCount(0);
    await page.getByRole('button', { name: 'Fully define', exact: true }).click();
    const rows = panel.getByRole('listitem');
    await expect(rows).toHaveCount(7);
    await expect(suggested).toHaveCount(7);

    // A value on the drawing finds its row, and typing into it moves the sketch.
    await suggested.filter({ hasText: 'Ø' }).click();
    const size = panel.getByRole('button', { name: /^Keep as drawn: Circle 1, Size/ });
    await expect(size).toBeFocused();
    await panel.getByRole('button', { name: /^Type value: Circle 1, Size/ }).click();
    const value = page.getByRole('textbox', { name: /^Diameter/ });
    await expect(value).toBeFocused();
    await value.fill('10');
    await value.press('Enter');
    await expect(sketch.elements.getByRole('button', { name: /^Remove Diameter 10 mm/ })).toBeVisible();
    await expect(rows).toHaveCount(6);

    await panel.getByRole('button', { name: /^Keep as drawn: .*Length/ }).first().click();
    await expect(rows).toHaveCount(5);
    await panel.getByRole('button', { name: /^Skip: Circle 1, Position up/ }).click();
    await expect(panel.getByText('Left free')).toBeVisible();
    await panel.getByRole('button', { name: 'Keep all as drawn' }).click();
    await expect(rows).toHaveCount(1);
    await expect(panel.getByRole('status').first()).toContainText('Under-defined · 1 size or position left');

    // Closing it leaves that one free, and nothing waits for it.
    await panel.getByRole('button', { name: 'Close Fully define' }).click();
    await expect(panel).toHaveCount(0);
    await expect(sketch.state).toContainText('Under-defined · 1 size or position left');
    await page.getByRole('button', { name: 'Finish sketch' }).first().click();
    await expect(page.getByRole('region', { name: 'Next step' })).toBeVisible();

    await leaveForCockpit(context);
  },
});

/** Hold a hole off two edges and size a plate between its sides, then drive it all by those values. */
export const lineDimensions = (id: string): Step => ({
  id: `${id}.line-dimensions`,
  title: 'Dimension a point off a line and the distance between parallel lines, and drive the solid by them',
  run: async (context) => {
    const { page, expect } = context;
    const sketch = await beginSketch(context, 'Rectangle');
    const viewport = page.getByRole('application', { name: '3D viewport' });
    await expect(viewport).toHaveAttribute('data-scene-ready', 'true');
    await page.waitForTimeout(600);
    const box = (await viewport.boundingBox())!;
    const at = (x: number, y: number): [number, number] => [box.x + box.width * x, box.y + box.height * y];
    await page.mouse.move(...at(0.32, 0.25));
    await page.mouse.down();
    await page.mouse.move(...at(0.58, 0.58), { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Circle', exact: true }).click();
    await page.mouse.click(...at(0.41, 0.38));
    await page.mouse.click(...at(0.44, 0.38));
    await expect(sketch.state).toContainText('Under-defined · 7 sizes or positions left');

    await page.getByRole('button', { name: 'Dimension', exact: true }).click();
    const value = page.getByRole('textbox', { name: /^Distance/ });
    const center: [number, number] = [0.41, 0.38], left: [number, number] = [0.32, 0.48], right: [number, number] = [0.58, 0.48];
    const bottom: [number, number] = [0.5, 0.58], top: [number, number] = [0.5, 0.25];
    // Each is picked and put down, and Enter keeps it as drawn.
    for (const [first, second, spot] of [[center, left, [0.36, 0.17]], [center, bottom, [0.68, 0.48]], [left, right, [0.45, 0.7]], [bottom, top, [0.76, 0.4]]] as const) {
      await page.mouse.click(...at(...first));
      await page.mouse.click(...at(...second));
      await page.mouse.click(...at(spot[0], spot[1]));
      await expect(value).toBeFocused();
      await value.press('Enter');
      await expect(value).toHaveCount(0);
    }
    await expect(sketch.state).toContainText('Under-defined · 3 sizes or positions left');

    // What is left is offered, and keeping it all over-defines nothing.
    await page.getByRole('button', { name: 'Fully define', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Fully define' });
    await expect(panel.getByRole('listitem')).toHaveCount(3);
    await panel.getByRole('button', { name: 'Keep all as drawn' }).click();
    await expect(panel.getByRole('status').first()).toContainText('Fully defined');
    await panel.getByRole('button', { name: 'Close Fully define' }).click();

    // Each value drives the shape, chosen from the list by what it lies between.
    const set = async (row: RegExp, field: RegExp, next: number) => {
      await sketch.elements.getByRole('button', { name: row }).click();
      await page.getByRole('textbox', { name: field }).fill(String(next));
      await page.getByRole('textbox', { name: field }).press('Enter');
    };
    const between = (subjects: string) => new RegExp(`^Distance [\\d.]+ mm · ${subjects}$`);
    await set(between('Line 4, Line 2'), /^Distance/, 60);
    await set(between('Line [13], Line [13]'), /^Distance/, 40);
    await set(between('Center of Circle 1, Line 4'), /^Distance/, 12);
    await set(between('Center of Circle 1, Line [13]'), /^Distance/, 8);
    await set(/^Diameter /, /^Diameter/, 10);
    await expect(sketch.state).toContainText('Fully defined');

    await page.getByRole('button', { name: 'Finish sketch' }).first().click();
    await page.getByRole('button', { name: 'Extrude' }).first().click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('10');
    await page.getByRole('button', { name: 'Create extrusion' }).click();
    // 60 × 40 × 10 less a 10 mm hole.
    await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*23,214\.6 mm³/);

    await leaveForCockpit(context);
  },
});

/** A new sketch on XY in the new workspace, with one drawing tool chosen. */
const beginSketch = async (context: StepContext, tool: 'Rectangle' | 'Circle') => {
  const { page, expect } = context;
  await openWorkspace(context);
  await page.getByRole('button', { name: 'New part' }).first().click();
  await page.getByRole('button', { name: 'New sketch' }).first().click();
  await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
  await page.getByRole('button', { name: tool, exact: true }).click();

  const elements = page.getByRole('navigation', { name: 'Sketch elements' });
  return {
    elements,
    /** The sketch's definition state, as the sketch panel announces it. */
    state: page.getByRole('region', { name: 'Sketch', exact: true }).getByRole('status'),
    entity: (name: string, definition: string) => expect(elements.getByRole('button', { name: new RegExp(`^${name} ?, ?${definition}$`) })).toBeVisible(),
    addPoint: async (u: number, v: number) => {
      await openCoordinates(page);
      await page.getByRole('textbox', { name: /Point U/ }).fill(String(u));
      await page.getByRole('textbox', { name: /Point V/ }).fill(String(v));
      await page.getByRole('button', { name: 'Add point' }).click();
    },
    dimension: async (element: string, field: RegExp, value: number) => {
      await page.getByRole('button', { name: 'Select', exact: true }).click();
      await elements.getByRole('button', { name: new RegExp(`^${element}\\b`) }).click();
      await page.getByRole('button', { name: 'Dimension', exact: true }).click();
      await page.getByRole('textbox', { name: field }).fill(String(value));
      await page.getByRole('button', { name: 'Apply dimension' }).click();
    },
  };
};

export const leaveForCockpit = async (context: StepContext) => {
  await context.page.getByRole('link', { name: 'Classic cockpit' }).click();
  await openCockpit(context);
};

export const sketchConstraints = (id: string): Step => ({
  id: `${id}.sketch-constraints`,
  title: 'Constrain a sketch until it is fully defined, seeing under, fully and over-defined states',
  run: async (context) => {
    const { page, expect } = context;
    const sketch = await beginSketch(context, 'Rectangle');
    await sketch.addPoint(0, 0);
    await sketch.addPoint(60, 20);
    await expect(sketch.state).toContainText('Under-defined · 2 sizes or positions left');

    await sketch.dimension('Line 1', /Distance/, 80);
    await expect(sketch.state).toContainText('Under-defined · 1 size or position left');
    await sketch.entity('Line 1', 'fully defined');
    await sketch.entity('Line 2', 'under-defined');
    await sketch.dimension('Line 2', /Distance/, 30);
    await expect(sketch.state).toContainText('Fully defined');
    await sketch.entity('Line 2', 'fully defined');

    await sketch.dimension('Line 3', /Distance/, 50);
    await expect(sketch.state).toContainText('Over-defined · conflicting constraints');
    await sketch.entity('Line 3', 'over-defined');
    await sketch.elements.getByRole('button', { name: /^Remove Distance 50 mm/ }).click();
    await expect(sketch.state).toContainText('Fully defined');

    await page.getByRole('button', { name: 'Finish sketch' }).first().click();
    await expect(await featureTree(page)).toContainText('fully defined');
    await page.getByRole('button', { name: 'Extrude' }).first().click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('10');
    await page.getByRole('button', { name: 'Create extrusion' }).click();
    // The dimensions, not the clicked corners, decide the solid.
    await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*24,000 mm³/);

    await leaveForCockpit(context);
  },
});

export const sketchCircle = (id: string): Step => ({
  id: `${id}.sketch-circle`,
  title: 'Draw a circle and define it with a diameter',
  run: async (context) => {
    const { page, expect } = context;
    const sketch = await beginSketch(context, 'Circle');
    // A center on the origin is held there, so only the radius is left free.
    await sketch.addPoint(0, 0);
    await sketch.addPoint(10, 0);
    await expect(sketch.state).toContainText('Under-defined · 1 size or position left');
    await sketch.entity('Circle 1', 'under-defined');
    await sketch.dimension('Circle 1', /Diameter/, 25);
    await expect(sketch.state).toContainText('Fully defined');
    await sketch.entity('Circle 1', 'fully defined');
    await page.getByRole('button', { name: 'Finish sketch' }).first().click();
    await expect(await featureTree(page)).toContainText('fully defined');

    await leaveForCockpit(context);
  },
});

/** A 40 x 20 x 12 mm block in a new part, built without touching the pointer. */
const blockByKeyboard = async (context: StepContext): Promise<void> => {
  const { page, expect } = context;
  await openWorkspace(context);
  await expect(page.getByRole('button', { name: 'New part' }).first()).toBeEnabled();
  // The header's six controls (project, purpose, fabrication lookup, help, plant simulation, cockpit), then
  // the whole ribbon as one stop, walked with arrows.
  for (let stop = 0; stop < 7; stop++) await page.keyboard.press('Tab');
  const ribbon = page.getByRole('toolbar', { name: 'CAD commands' });
  await expect(ribbon.getByRole('button', { name: 'New design…' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(ribbon.getByRole('button', { name: 'New part' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'This part has no solid yet' })).toBeVisible();

  await page.keyboard.press('s');
  const planes = page.getByRole('group', { name: 'Sketch plane' });
  await expect(planes.getByRole('button', { name: 'XY' })).toBeFocused();
  await page.keyboard.press('Enter');

  const u = page.getByRole('textbox', { name: /Point U/ });
  await page.keyboard.press('u');
  await expect(u).toBeFocused();
  for (const [first, second] of [[0, 0], [40, 0], [40, 20], [0, 20]]) {
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(String(first));
    await page.keyboard.press('Tab');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(String(second));
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
  }
  // Out of the fields, the letter is a tool again.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+C');
  const viewport = page.getByRole('application', { name: '3D viewport' });
  await expect(page.getByText('Loop closed. Finish the sketch.')).toBeVisible();
  await viewport.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Next step' })).toBeVisible();

  await page.keyboard.press('e');
  await expect(page.getByRole('textbox', { name: /Extrusion depth/ })).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(/Volume\s*9,600 mm³/);
  await expect(viewport).toBeFocused();
};

export const keyboardModel = (id: string): Step => ({
  id: `${id}.keyboard-model`,
  title: 'Sketch and extrude a part with the keyboard alone, with hotkeys named in tooltips',
  run: async (context) => {
    const { page, expect } = context;
    await blockByKeyboard(context);
    const edit = page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: 'Edit depth' });
    await expect(edit).toHaveAccessibleDescription(/Edit depth E$/);
    await edit.hover();
    await expect(page.getByRole('tooltip').filter({ hasText: 'Edit depth' })).toBeVisible();
    await leaveForCockpit(context);
  },
});

export const undoRedo = (id: string): Step => ({
  id: `${id}.undo-redo`,
  title: 'Undo and redo document edits, sketch geometry and constraints with Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z',
  run: async (context) => {
    const { page, expect } = context;
    await blockByKeyboard(context);
    const tree = await featureTree(page);
    const extrude = tree.getByRole('button', { name: /^Extrude/ });
    await page.keyboard.press('ControlOrMeta+z');
    await expect(extrude).toHaveCount(0);
    await expect(tree.getByRole('button', { name: /^Sketch/ })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(tree).toContainText('No features yet. Start with a sketch.');
    await page.keyboard.press('Shift+ControlOrMeta+z');
    await page.keyboard.press('Shift+ControlOrMeta+z');
    await expect(extrude).toContainText('12 mm');

    // Inside a sketch the same keys walk its own edits, not the document.
    await page.keyboard.press('s');
    const panel = page.getByRole('region', { name: 'Sketch', exact: true });
    const elements = page.getByRole('navigation', { name: 'Sketch elements' });
    const lines = elements.getByRole('button', { name: /^Line \d/ });
    await expect(lines).toHaveCount(4);

    // A dimension is one step.
    const distance = elements.getByRole('button', { name: /^Distance 60 mm/ });
    await elements.getByRole('button', { name: /^Line 1\b/ }).press('Enter');
    await page.keyboard.press('d');
    await page.getByRole('textbox', { name: /Distance/ }).fill('60');
    await page.keyboard.press('Enter');
    await expect(distance).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(distance).toHaveCount(0);
    await page.keyboard.press('Shift+ControlOrMeta+z');
    await expect(distance).toBeVisible();

    // So is deleting geometry: a point takes its two lines and the dimension with it.
    await elements.getByRole('button', { name: /^Point 2\b/ }).press('Enter');
    await page.keyboard.press('Delete');
    await expect(lines).toHaveCount(2);
    await expect(distance).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(lines).toHaveCount(4);
    await expect(distance).toBeVisible();

    // And a shape drawn with a tool, one placed point at a time.
    await page.keyboard.press('r');
    for (const [first, second] of [[50, 30], [70, 40]]) {
      await openCoordinates(page);
      await page.getByRole('textbox', { name: /Point U/ }).fill(String(first));
      await page.getByRole('textbox', { name: /Point V/ }).fill(String(second));
      await page.getByRole('button', { name: 'Add point' }).press('Enter');
    }
    await expect(lines).toHaveCount(8);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(lines).toHaveCount(4);
    await expect(panel).toContainText('Place the opposite corner.');
    await page.keyboard.press('Shift+ControlOrMeta+z');
    await expect(lines).toHaveCount(8);

    // Escape steps back to Select and keeps the drawing.
    await page.keyboard.press('Escape');
    await expect(panel).toContainText('Click geometry to select it');
    await panel.getByRole('button', { name: 'Cancel sketch' }).press('Enter');
    await expect(extrude).toContainText('12 mm');
    await leaveForCockpit(context);
  },
});

export const keyboardSelection = (id: string): Step => ({
  id: `${id}.keyboard-selection`,
  title: 'Walk the feature tree with arrows and pick faces and edges through the selection filter',
  run: async (context) => {
    const { page, expect } = context;
    await blockByKeyboard(context);
    const tree = await featureTree(page);
    await tree.getByRole('button', { name: /^Extrude/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tree.getByRole('button', { name: 'Hide solid' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(tree.getByRole('button', { name: /^Sketch/ })).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await expect(tree.getByRole('button', { name: 'XY plane' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tree.getByRole('button', { name: 'XY plane' })).toHaveAttribute('aria-current', 'true');

    const viewport = page.getByRole('application', { name: '3D viewport' });
    const filter = page.getByRole('toolbar', { name: 'Selection filter' });
    await page.keyboard.press('Shift+F');
    await expect(filter.getByRole('button', { name: 'Faces' })).toHaveAttribute('aria-pressed', 'true');
    await viewport.focus();
    await page.keyboard.press(']');
    const face = page.getByRole('region', { name: 'Selected face' });
    await expect(face).toContainText(/Area[\d,.\s]+mm²/);
    await page.keyboard.press('Escape');
    await expect(face).toHaveCount(0);
    // A real pick in the middle of the framed block lands on one of its faces.
    await page.keyboard.press('7');
    await viewport.click();
    await expect(face).toContainText('Extruded face');
    await expect(face).toContainText('800 mm²');

    await page.keyboard.press('Shift+E');
    await page.keyboard.press(']');
    await expect(page.getByRole('region', { name: 'Selected edge' })).toContainText(/Length\s*40 mm/);
    await page.keyboard.press('Shift+B');
    await leaveForCockpit(context);
  },
});

export const renameAndDeleteProject = (id: string): Step => ({
  id: `${id}.rename-delete-project`,
  title: 'Rename a project with its files, delete it only after confirming, and restore it',
  run: async (context) => {
    const { page, expect } = context;
    const trigger = page.getByRole('button', { name: /switch project/i });
    const menu = page.getByRole('menu', { name: /projects/i });
    const title = page.getByRole('textbox', { name: 'Document name' });
    const choose = async (item: string) => {
      await trigger.click();
      await menu.getByRole('menuitem', { name: item }).click();
    };
    const nameIn = async (dialog: string, name: string, submit: string, purpose?: string) => {
      const form = page.getByRole('dialog', { name: dialog });
      await form.getByRole('textbox', { name: 'Project name' }).fill(name);
      if (purpose) await form.getByRole('textbox', { name: 'Project purpose' }).fill(purpose);
      await form.getByRole('button', { name: submit }).click();
      await expect(trigger).toContainText(name);
    };

    await openWorkspace(context);
    const first = await trigger.locator('.project-current').innerText();
    await choose('New project…');
    await nameIn('New project', 'Scratch project', 'Create project', 'A scratch project to rename and delete');
    await page.getByRole('button', { name: 'New part' }).first().click();
    await title.fill('Scratch part');
    await title.press('Enter');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved Scratch part' })).toBeVisible();

    await choose('Rename Scratch project…');
    await nameIn('Rename Scratch project', 'Renamed project', 'Rename project');
    await expect(title).toHaveValue('Scratch part');
    await page.reload();
    await expect(trigger).toContainText('Renamed project');
    await expect(title).toHaveValue('Scratch part');

    await choose('Delete Renamed project…');
    const confirm = page.getByRole('dialog', { name: 'Delete Renamed project?' });
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(trigger).toContainText('Renamed project');
    await choose('Delete Renamed project…');
    await confirm.getByRole('button', { name: 'Delete Renamed project' }).click();
    await expect(trigger).not.toContainText('Renamed project');

    // Deleted is recoverable, also after the page is left.
    await page.reload();
    await choose('Restore Renamed project');
    await expect(trigger).toContainText('Renamed project');
    await expect(title).toHaveValue('Scratch part');

    await choose('Delete Renamed project…');
    await confirm.getByRole('button', { name: 'Delete Renamed project' }).click();
    await expect(trigger).not.toContainText('Renamed project');
    await choose(first);
    await expect(trigger).toContainText(first);
  },
});

export const faceStudy = (id: string, part: string): Step => ({
  id: `${id}.face-study`,
  title: `Create a study on ${part} with a load and fixture bound to its geometry, never shown as solved`,
  run: async (context) => {
    const { page, expect } = context;
    const assembly = `${part} study rig`, mount = `${part} mount`;
    await openWorkspace(context);
    await modelLink(context, { name: mount, size: [60, 60, 20] });
    await modelLink(context, { name: part, size: [100, 30, 20] });
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, assembly);
    await insertSaved(page, aluminumPart(mount));
    await insertSaved(page, aluminumPart(part), 80);
    await documentCommand(page, 'Mate').click();
    const mate = page.getByRole('region', { name: 'New mate' });
    await mate.getByRole('combobox', { name: 'Base component' }).selectOption({ label: mount });
    await mate.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+X face' });
    await mate.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: part });
    await mate.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−X face' });
    await mate.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Revolute' });
    await mate.getByRole('combobox', { name: 'Axis' }).selectOption({ label: 'Y' });
    await mate.getByRole('button', { name: 'Create mate' }).click();

    // The tree says each part's study status, and the study is made from the part.
    const tree = await featureTree(page);
    await expect(tree.getByRole('button', { name: `Study of ${part}: No study` })).toBeVisible();
    await (await component(page, part)).click();
    await page.getByRole('button', { name: `New study for ${part}` }).click();
    const study = page.getByRole('region', { name: new RegExp(`study.*${part}`, 'i') });
    const state = study.getByRole('status');
    await expect(state).toContainText('Unresolved');
    await expect(study.getByRole('combobox', { name: /load face/i })).toBeVisible();
    await expect(study.getByRole('combobox', { name: /fixture face/i })).toBeVisible();

    // Automation only proposes: each suggestion says where it came from and why.
    await study.getByRole('button', { name: 'Propose loads and fixtures' }).click();
    const queue = page.getByRole('complementary', { name: 'Proposals' });
    const fixture = queue.getByRole('article', { name: /Fixture: mate/ });
    // The suggestions just asked for are where review starts.
    await expect(fixture).toBeFocused();
    await expect(fixture).toContainText('Inferred');
    await expect(fixture).toContainText(/Why.*grounded/is);
    const gravity = queue.getByRole('article', { name: 'Load: gravity on the part' });
    await expect(gravity).toContainText('Assumed');
    await fixture.getByRole('button', { name: 'Accept' }).click();
    await gravity.getByRole('button', { name: 'Accept' }).click();

    // A load of the user's own on a named face of the real geometry.
    await tree.getByRole('button', { name: `Study of ${part}: Not solved` }).click();
    await study.getByRole('combobox', { name: /load face/i }).selectOption({ label: 'Top face' });
    await study.getByRole('textbox', { name: 'Size (N)' }).fill('12');
    await study.getByRole('button', { name: 'Add load' }).click();
    const added = study.getByRole('listitem').filter({ hasText: 'Force on Top face' });
    await expect(added).toContainText('12 N, Down (−Z) · Top face');
    await expect(added).toContainText('You said');
    await expect(state).toContainText('Defined, not solved.');
    // Editing by keyboard goes to the value and comes back to the load.
    const editLoad = study.getByRole('button', { name: 'Edit Force on Top face' });
    await editLoad.press('Enter');
    const loadSize = study.getByRole('textbox', { name: 'Size (N)' });
    await expect(loadSize).toBeFocused();
    await loadSize.press('Enter');
    await expect(editLoad).toBeFocused();
    await expect(study).not.toContainText(/ready for solve|pre-solver ready|safety factor/i);

    await documentCommand(page, 'Save').click();
    await expect(page.getByRole('status').filter({ hasText: `Saved ${assembly}` })).toBeVisible();
    await page.reload();
    await tree.getByRole('button', { name: `Study of ${part}: Not solved` }).click();
    await expect(added).toContainText('Top face');
    await expect(state).toContainText('Defined, not solved.');
    await leaveWorkspace(context);
  },
});

/** A part's weight in its left panel, with the basis it rests on: solid until the process is decided,
 * a shell-and-infill estimate with the solid figure beside it once it is 3D printed, and the mass
 * you weighed, labelled, instead of either. The basis and the figure follow the unit system. */
/** E2: the decision table weighs a part as its panel does, every figure shows its working and what kind of source it is,
 * and the Learning switch takes away the prompts for analysis without taking away a label or any working. */
export const learningMode = (id: string, part: string): Step => ({
  id: `${id}.learning-mode`,
  title: `A decision weighs ${part} as the part panel does, each figure shows its working and its source, and Learning removes the prompts for analysis but not the "not analyzed" label`,
  run: async (context) => {
    const { page, expect } = context;
    const name = `${part} learning`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [100, 80, 20]);
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'FDM 3D printing' });

    // The part panel weighs it as printed, with the solid figure beside it, and shows how.
    const weight = page.getByRole('group', { name: 'Weight', exact: true });
    await expect(weight).toContainText('Printed estimate');
    await expect(weight).toContainText('203.2 g if solid');
    const shown = (await weight.innerText()).match(/(\d+(?:\.\d+)?) g\s*Printed estimate/)![1];
    await weight.getByText('How it was worked out').click();
    await expect(weight).toContainText('Hand calculation');
    await expect(weight).toContainText('If it were solid it would weigh 203.2 g.');

    // The decision table says the same number, and each figure opens onto its working and its source.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Decisions').click();
    const panel = page.getByRole('region', { name: `Decisions for ${name}` });
    await panel.getByRole('button', { name: 'Compare materials' }).click();
    await panel.getByRole('checkbox', { name: /Aluminum 6061-T6\s*CNC/ }).check();
    await panel.getByRole('checkbox', { name: /PETG.*\s*FDM/ }).check();
    const petg = panel.getByRole('group', { name: /^Generic PETG.*, FDM/ });
    await expect(petg).toContainText(new RegExp(`Mass\\s*${shown} g\\s*Estimate`));
    await petg.getByText('How it was worked out').first().click();
    await expect(petg).toContainText('Hand calculation');
    await expect(petg).toContainText('the printed estimate');
    await expect(petg).toContainText('If it were solid it would weigh 203.2 g.');
    await petg.getByText('How it was worked out').nth(1).click();
    await expect(petg).toContainText('Rule of thumb');
    await expect(panel.getByRole('group', { name: /^Aluminum 6061-T6, CNC/ })).toContainText(/Mass\s*\d+(\.\d+)? g\s*Estimate/);

    // Without Learning the panel still points at analysis; with it, nothing does, and nothing else changes.
    await expect(panel).toContainText('Analysis it rests on');
    await expect(panel).toContainText('With a study that fixes one end');
    const learning = page.getByRole('button', { name: 'Learning', exact: true });
    await expect(learning).toHaveAttribute('aria-pressed', 'false');
    await learning.click();
    await expect(learning).toHaveAttribute('aria-pressed', 'true');
    await expect(panel).not.toContainText('With a study that fixes one end');
    await expect(panel).not.toContainText('Analysis it rests on');
    await expect(panel.getByText('Link analysis (optional)')).toBeVisible();
    await expect(petg).toContainText(`${shown} g`);

    await petg.getByRole('radio', { name: 'Choose this' }).check();
    await panel.getByRole('textbox', { name: 'Why this choice' }).fill('Printable in a classroom.');
    await panel.getByRole('textbox', { name: /^Why not Aluminum 6061-T6/ }).fill('Needs a machine shop.');
    await panel.getByRole('button', { name: 'Record decision' }).click();
    const records = panel.getByRole('list', { name: 'Recorded decisions' });
    await expect(records).toContainText('Chosen by you, not analyzed');
    await expect(records).toContainText('Analysis is not needed here');
    await expect(records).not.toContainText(/approved/i);

    // The report keeps the label, the figure and its working, and says it is a learner's.
    await documentCommand(page, 'Report').click();
    const report = page.getByRole('article', { name: /design rationale/i });
    await expect(report).toContainText('Learning is on');
    await expect(report).toContainText('Chosen by you, not analyzed');
    await expect(report).toContainText(`${shown} g (Estimate)`);
    await expect(report).toContainText('How each figure was worked out, and what kind of source it is');
    await expect(report).toContainText('hand calculation. Step 1: Volume of the modeled solid');
    await page.getByRole('button', { name: 'Close report' }).click();

    await learning.click();
    await expect(learning).toHaveAttribute('aria-pressed', 'false');
    await leaveWorkspace(context);
  },
});

export const partWeights = (id: string, part: string): Step => ({
  id: `${id}.part-weights`,
  title: `Weigh ${part} solid, as a printed estimate with the solid figure beside it, and as a mass you measured`,
  run: async (context) => {
    const { page, expect } = context;
    const name = `${part} weight`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [100, 80, 8]);
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });

    // How it is made is not decided, so it is counted solid and says so.
    const weight = page.getByRole('group', { name: 'Weight', exact: true });
    await expect(weight).toContainText(/81\.2\d* g/);
    await expect(weight).toContainText('Solid');
    await expect(weight).toContainText('Counted solid until you say how it is made');

    // Once it is printed, the shell and 20% infill are what weighs, and the solid figure stays beside it.
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'FDM 3D printing' });
    await expect(weight).toContainText('Printed estimate');
    await expect(weight).toContainText(/39\.\d+ g/);
    await expect(weight).toContainText(/81\.2\d* g if solid/);
    await expect(weight).toContainText('20% infill');

    // A mass you read off a scale replaces the estimate, is labelled, and keeps the calculation beside it.
    const measured = weight.getByRole('textbox', { name: 'Measured weight (g)' });
    await measured.fill('83');
    await measured.press('Enter');
    await expect(weight).toContainText(/83 g\s*Measured/);
    await expect(weight).toContainText(/calculates 39\.\d+ g \(printed estimate\)/);
    await measured.fill('eighty');
    await measured.press('Enter');
    await expect(weight.getByRole('alert')).toBeVisible();
    await expect(weight).toContainText(/83 g\s*Measured/);

    await saveDocumentNamed(context, name);
    await page.reload();
    await expect(page.getByRole('group', { name: 'Weight', exact: true })).toContainText(/83 g\s*Measured/);

    // In US customary the same part reads in ounces, and the figure typed in either system is read as typed.
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'US customary' });
    await expect(weight).toContainText(/2\.92\d* oz\s*Measured/);
    // The field shows the stored mass in the shown unit, not the digits typed before.
    await expect(weight.getByRole('textbox', { name: 'Measured weight (oz)' })).toHaveValue(/^2\.927/);
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'Metric' });

    // Clearing it goes back to the estimate.
    await weight.getByRole('textbox', { name: 'Measured weight (g)' }).fill('');
    await weight.getByRole('textbox', { name: 'Measured weight (g)' }).press('Enter');
    await expect(weight).toContainText('Printed estimate');
    await expect(weight).not.toContainText(/g\s*Measured/);
    await leaveWorkspace(context);
  },
});

/** Choose US customary for the project: every figure on the study changes, "5 lbf" is read as typed,
 * the stored value stays metric, and the choice is still there after a reload. */
export const unitSystem = (id: string, part: string): Step => ({
  id: `${id}.unit-system`,
  title: `Show ${part}'s study in US customary, take a load typed as 5 lbf, and keep the stored value metric`,
  run: async (context) => {
    const { page, expect } = context;
    const name = `${part} units`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [60, 20, 8]);
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });

    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Study').click();
    const study = page.getByRole('region', { name: `Study of ${name}` });
    await study.getByRole('combobox', { name: /load face/i }).selectOption({ label: 'Right face' });
    await study.getByRole('textbox', { name: 'Size (N)' }).fill('20');
    await study.getByRole('button', { name: 'Add load' }).click();
    const load = study.getByRole('listitem').filter({ hasText: 'Force on Right face' });
    await expect(load).toContainText('20 N');

    // One project setting, in the ribbon, changes the figure and the label of the field.
    const system = page.getByRole('combobox', { name: 'Unit system' });
    await system.selectOption({ label: 'US customary' });
    await expect(load).toContainText('4.496 lbf');
    await expect(load).not.toContainText(/\d N\b/);
    await expect(study.getByRole('textbox', { name: 'Size (lbf)' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Display units' })).toHaveValue('in');

    // A unit typed in the other system is read as it is, and stored in metric.
    await study.getByRole('combobox', { name: /load face/i }).selectOption({ label: 'Right face' });
    await study.getByRole('textbox', { name: 'Size (lbf)' }).fill('5 lbf');
    await study.getByRole('button', { name: 'Add load' }).click();
    await expect(study.getByRole('listitem').filter({ hasText: 'Force on Right face' }).nth(1)).toContainText('5 lbf');
    await system.selectOption({ label: 'Metric' });
    await expect(study.getByRole('listitem').filter({ hasText: 'Force on Right face' }).nth(1)).toContainText(/22\.2\d* N/);

    // The choice belongs to the project, so it is there after a reload.
    await system.selectOption({ label: 'US customary' });
    await saveDocumentNamed(context, name);
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Unit system' })).toHaveValue('us');
    // The rest of the journey reads in metric, so the project goes back to it.
    await backToMetric(context);
    await leaveWorkspace(context);
  },
});

/** 3D print a custom part: the process and way up are the part's, the estimate is a range with
 * its assumptions, and the study takes strength that differs across the layers. */
export const printProcess = (id: string, part: string): Step => ({
  id: `${id}.print-process`,
  title: `Choose FDM 3D printing for ${part}, check it can be printed, and carry its layered strength into its study`,
  run: async (context) => {
    const { page, expect } = context;
    const name = `${part} print`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [60, 20, 0.5]);
    // Nothing has said how it is made, so nothing is assumed, and nothing recommended before analysis.
    const process = page.getByRole('combobox', { name: 'Manufacturing process' });
    await expect(process).toHaveValue('');
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await expect(process).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Recommend fabrication' })).toBeDisabled();
    await process.selectOption({ label: 'FDM 3D printing' });
    await page.getByRole('button', { name: 'Print setup and checks' }).click();

    const print = page.getByRole('region', { name: `3D print of ${name}` });
    const checks = print.getByRole('list', { name: 'Printability checks' }).getByRole('listitem');
    // A sheet thinner than two filament lines is measured on the solid and reported.
    await expect(checks.filter({ hasText: 'Wall thickness' })).toContainText(/Check.*About 0\.5 mm/s);
    await documentCommand(page, 'Edit depth').click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('8');
    await page.getByRole('button', { name: 'Apply depth' }).click();
    await expect(checks.filter({ hasText: 'Wall thickness' })).toContainText('OK');
    await expect(checks.filter({ hasText: 'Overhangs' })).toContainText('OK');

    const estimate = print.getByRole('region', { name: 'Print estimate' });
    await expect(estimate.getByRole('heading', { name: 'Estimate, not a quote' })).toBeVisible();
    await expect(estimate).toContainText(/Print time\s*[\d.]+ (min|h) to [\d.]+ (min|h)/);
    await expect(estimate).toContainText(/\$[\d.]+ to \$[\d.]+/);
    await expect(estimate).toContainText(/Assumes.*40 layers of 0\.2 mm.*20% infill.*Leaves out labor/s);

    // Which way up is the part's own choice, and changes what follows from it.
    await print.getByRole('combobox', { name: 'Build direction' }).selectOption({ label: '+X up' });
    await expect(estimate).toContainText('300 layers');

    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Study').click();
    const study = page.getByRole('region', { name: `Study of ${name}` });
    const strength = study.getByRole('table', { name: 'Strength by direction' });
    await expect(strength).toContainText('Layers stack toward +X');
    await expect(strength.getByRole('row', { name: /Strength/ })).toContainText(/50 MPa\s*30 MPa/);
    await study.getByRole('combobox', { name: /load face/i }).selectOption({ label: 'Right face' });
    await study.getByRole('textbox', { name: 'Size (N)' }).fill('5');
    await study.getByRole('combobox', { name: 'Direction' }).selectOption({ label: '+X' });
    await study.getByRole('button', { name: 'Add load' }).click();
    await expect(study.getByRole('listitem').filter({ hasText: 'Force on Right face' })).toContainText(/across the printed layers/);

    await saveDocumentNamed(context, name);
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Manufacturing process' })).toHaveValue('fdm');
    await page.getByRole('button', { name: 'Print setup and checks' }).click();
    await expect(print.getByRole('combobox', { name: 'Build direction' }).locator('option:checked')).toHaveText('+X up');
    await leaveWorkspace(context);
  },
});

/** From the model to a printer: stand the part a better way up, check its mesh, take away a
 * 3MF and an STL that measure what was modeled, and hear from the slicer service. */
export const printFile = (id: string, part: string): Step => ({
  id: `${id}.print-file`,
  title: `Turn ${part} the better way up and export it as a checked 3MF and STL, with the slicer said to be there or not`,
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const name = `${part} export`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [60, 8, 40]);
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'FDM 3D printing' });

    await page.getByRole('button', { name: 'Print setup and checks' }).click();
    const setup = page.getByRole('region', { name: `3D print of ${name}` });
    await expect(setup).toContainText(/Try [+−]Y up/);
    await setup.getByRole('button', { name: 'Print +Y up', exact: true }).click();
    await expect(setup).toContainText('+Y up is as good as any way up checked.');
    await setup.getByRole('button', { name: 'Export and slice' }).click();

    const file = page.getByRole('region', { name: `Print file of ${name}` });
    await expect(file).toContainText('Watertight and manifold');
    await expect(file).toContainText(/\+Y up:\s*60 × 40 × 8 mm/);
    const take = async (button: string) => {
      const download = page.waitForEvent('download');
      await file.getByRole('button', { name: button }).click();
      const started = await download;
      const saved = outputPath(`${id}-${started.suggestedFilename()}`);
      await started.saveAs(saved);
      return { name: started.suggestedFilename(), bytes: readFileSync(saved) };
    };
    const model = await take('Download 3MF');
    expect(model.name).toBe(`${name}.3mf`);
    // Stored entries, so the model part reads as it is written.
    expect(model.bytes.toString('utf8')).toContain('<model unit="millimeter"');
    const stl = await take('Download STL');
    expect(stl.name).toBe(`${name}.stl`);
    // Twelve triangles, measuring the block as it stands on the bed.
    expect(stl.bytes.readUInt32LE(80)).toBe(12);
    const size = [0, 1, 2].map(axis => {
      const values = Array.from({ length: 36 }, (_, i) => stl.bytes.readFloatLE(84 + 50 * Math.floor(i / 3) + 12 + 12 * (i % 3) + 4 * axis));
      return Math.round((Math.max(...values) - Math.min(...values)) * 1000) / 1000;
    });
    expect(size).toEqual([60, 40, 8]);
    // The running service answers, whether or not this machine has the slicer.
    await expect(file).toContainText(/PrusaSlicer is not installed\.|PrusaSlicer [\d.]* on this computer/);
    await leaveWorkspace(context);
  },
});

/** The limits of a printer, a mill and a mold, each finding with the value measured, the
 * limit and where the limit is from, and a printer of the user's own in place of the generic one. */
export const processLimits = (id: string, part: string): Step => ({
  id: `${id}.process-limits`,
  title: `Check ${part} against a printer of your own, a mill and a mold, with each limit and its source shown`,
  run: async (context) => {
    const { page, expect } = context;
    const name = `${part} limits`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [60, 20, 0.5]);
    const process = page.getByRole('combobox', { name: 'Manufacturing process' });
    await process.selectOption({ label: 'FDM 3D printing' });

    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const problems = page.getByRole('region', { name: 'Checks', exact: true });
    const toCheck = problems.getByRole('list', { name: `To check in ${name}` }).getByRole('listitem');
    const wall = toCheck.filter({ hasText: 'Wall thickness' });
    await expect(wall).toContainText(/Measured\s*0\.5 mm/);
    await expect(wall).toContainText(/Limit\s*at least 0\.8 mm/);
    await expect(wall.getByRole('link', { name: /Protolabs Network/ })).toHaveAttribute('href', /^https:/);

    // A printer of the user's own states its own wall, and the finding says whose it is.
    await problems.getByRole('button', { name: `Set up ${name}` }).click();
    const setup = page.getByRole('region', { name: `3D print of ${name}` });
    await setup.getByRole('button', { name: 'Printer and machine profiles' }).click();
    const editor = page.getByRole('dialog', { name: 'Printer and machine profiles' });
    await expect(editor.getByRole('row', { name: /Build volume/ })).toContainText('220 × 220 × 250 mm');
    await editor.getByRole('button', { name: 'Duplicate' }).click();
    await editor.getByRole('textbox', { name: 'Name' }).fill('Fine nozzle printer');
    await editor.getByRole('textbox', { name: 'Minimum wall', exact: true }).fill('0.4');
    await editor.getByRole('button', { name: 'Save profile' }).click();
    await expect(editor.getByRole('status')).toHaveText('Saved.');
    await editor.getByRole('button', { name: 'Close' }).click();
    await setup.getByRole('combobox', { name: 'Printer' }).selectOption({ label: 'Fine nozzle printer' });
    const printed = setup.getByRole('list', { name: 'Printability checks' }).getByRole('listitem').filter({ hasText: 'Wall thickness' });
    await expect(printed).toContainText(/OK.*Limit\s*at least 0\.4 mm\s*Source\s*Entered by you/s);

    await saveDocumentNamed(context, name);
    await page.reload();
    await page.getByRole('button', { name: 'Print setup and checks' }).click();
    await expect(setup.getByRole('combobox', { name: 'Printer' }).locator('option:checked')).toHaveText('Fine nozzle printer');
    await expect(printed).toContainText('Entered by you');

    // The same sheet, held against a mill and then a mold.
    // The open setup follows the process.
    await process.selectOption({ label: 'CNC milling' });
    const milled = page.getByRole('region', { name: `Machining of ${name}` }).getByRole('list', { name: 'Process checks' }).getByRole('listitem');
    await expect(milled.filter({ hasText: 'Wall thickness' })).toContainText(/Check.*Limit\s*at least 1\.5 mm/s);
    await process.selectOption({ label: 'Injection molding' });
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(toCheck.filter({ hasText: 'Draft' })).toContainText(/Measured\s*0°\s*Limit\s*at least 0\.5°/);
    await expect(toCheck.filter({ hasText: 'Draft' }).getByRole('link', { name: /Protolabs/ })).toBeVisible();
    await leaveWorkspace(context);
  },
});

/** Only the user's own word sets a process: a purpose that says the thing is 3D printed, or
 * the choice to print every part. Either is shown with where it came from. */
export const processChoice = (id: string): Step => ({
  id: `${id}.process-choice`,
  title: 'A part’s process is not decided unless the user says it will be 3D printed, and says where that came from',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const trigger = page.getByRole('button', { name: /^Switch project/ });
    await expect(trigger).not.toHaveAccessibleName(/Opening/);
    const first = (await trigger.getAttribute('aria-label'))!.replace('Switch project, ', '');
    const menu = page.getByRole('menu', { name: 'Projects' });
    const process = page.getByRole('combobox', { name: 'Manufacturing process' });
    const card = page.getByRole('region', { name: 'Active document' });
    const newProject = async (name: string, purpose: string, printEverything = false) => {
      await trigger.click();
      await menu.getByRole('menuitem', { name: 'New project…' }).click();
      const dialog = page.getByRole('dialog', { name: 'New project' });
      await dialog.getByRole('textbox', { name: 'Project name' }).fill(name);
      await dialog.getByRole('textbox', { name: 'Project purpose' }).fill(purpose);
      if (printEverything) await dialog.getByRole('checkbox', { name: 'I will 3D print every part I make' }).check();
      await dialog.getByRole('button', { name: 'Create project' }).click();
      await expect(trigger).toContainText(name);
      await documentCommand(page, 'New part').click();
      await nameDocument(context, `${name} bracket`);
    };

    await newProject(`${id} undecided`, 'A desk fixture that holds a 1 kg payload');
    await expect(process).toHaveValue('');
    await saveDocumentNamed(context, `${id} undecided bracket`);

    await newProject(`${id} printed`, 'A desk fixture, 3D printed, that holds a 1 kg payload');
    await expect(process).toHaveValue('fdm');
    await expect(card).toContainText('Your choice, from the project purpose: “3D printed”.');
    // Undecided again is the user's word too, and is not overruled.
    await process.selectOption({ label: 'Not decided' });
    await saveDocumentNamed(context, `${id} printed bracket`);
    await page.reload();
    await expect(process).toHaveValue('');

    await newProject(`${id} all printed`, 'A desk fixture that holds a 1 kg payload', true);
    await expect(process).toHaveValue('fdm');
    await expect(card).toContainText('Your choice, from your project setting “3D print every part”.');
    await saveDocumentNamed(context, `${id} all printed bracket`);

    await trigger.click();
    await menu.getByRole('menuitem', { name: first }).click();
    await expect(trigger).toContainText(first);
    await leaveWorkspace(context);
  },
});

export const multiProject = (id: string, part: string): Step => ({
  id: `${id}.multi-project`,
  title: 'Switch between several open projects, each with its own designs and documents',
  run: async (context) => {
    const { page, expect } = context;
    const trigger = page.getByRole('button', { name: /switch project/i });
    const menu = page.getByRole('menu', { name: /projects/i });
    const solid = page.getByRole('button', { name: `Select ${part} geometry`, exact: true });
    const title = page.getByRole('textbox', { name: 'Document name' });
    const tabs = page.getByRole('navigation', { name: 'Open documents' });
    const switchTo = async (project: string) => {
      await trigger.click();
      await menu.getByRole('menuitem', { name: project }).click();
      await expect(trigger).toContainText(project);
    };
    const saveNewPart = async (name: string) => {
      await page.getByRole('button', { name: 'New part' }).first().click();
      await title.fill(name);
      await title.press('Enter');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: `Saved ${name}` })).toBeVisible();
    };

    // The first project holds the journey's cockpit design and now a part document.
    await openAssembly(context);
    await expect(solid).toBeVisible();
    const first = await trigger.locator('.project-current').innerText();
    await page.getByRole('link', { name: /3D workspace/ }).click();
    await saveNewPart('First project part');

    await trigger.click();
    await menu.getByRole('menuitem', { name: 'New project…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByRole('textbox', { name: 'Project name' }).fill('Second project');
    await dialog.getByRole('textbox', { name: 'Project purpose' }).fill('A second project to keep apart from the first');
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(trigger).toContainText('Second project');
    await expect(tabs).toContainText('No document open');
    await saveNewPart('Second project part');

    await trigger.click();
    await expect(menu.getByRole('menuitem').nth(1)).toBeVisible();
    await page.keyboard.press('Escape');
    await switchTo(first);
    await expect(title).toHaveValue('First project part');
    await expect(tabs.getByText('Second project part')).toHaveCount(0);

    // The cockpit follows the same project, and each has its own design.
    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openAssembly(context);
    await expect(solid).toBeVisible();
    await switchTo('Second project');
    await openCockpit(context);
    await expect(solid).toHaveCount(0);
    await switchTo(first);
    await openAssembly(context);
    await expect(solid).toBeVisible();

    // Both projects are still apart after a reload.
    await page.reload();
    await openAssembly(context);
    await expect(solid).toBeVisible();
    await page.getByRole('link', { name: /3D workspace/ }).click();
    await expect(title).toHaveValue('First project part');
    await switchTo('Second project');
    await expect(title).toHaveValue('Second project part');
    await switchTo(first);
    await page.getByRole('link', { name: 'Classic cockpit' }).click();
    await openCockpit(context);
  },
});

export interface CharterSpec {
  name: string;
  purpose: string;
  /** Suggestions the purpose must produce, by card name. The first two are accepted. */
  suggested: [string, string, ...string[]];
  /** A sentence that leaves the kind and a requirement for the charter to supply. */
  sentence: string;
  kind: RegExp;
  field: [label: string, value: string];
}

export const projectCharter = (id: string, spec: CharterSpec): Step => ({
  id: `${id}.project-charter`,
  title: 'A project’s purpose is optional, and what it says is read into suggestions that apply only when accepted',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const trigger = page.getByRole('button', { name: /^Switch project/ });
    const menu = page.getByRole('menu', { name: 'Projects' });
    await expect(trigger).not.toHaveAccessibleName(/Opening/);
    const first = (await trigger.getAttribute('aria-label'))!.replace('Switch project, ', '');
    const chip = page.getByRole('button', { name: /^Project purpose: / });
    const queue = page.getByRole('region', { name: 'Project charter' });
    const card = (name: string) => queue.getByRole('article', { name, exact: true });
    const review = page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Proposals/ });
    const undo = page.getByRole('button', { name: 'Undo', exact: true });

    await trigger.click();
    await menu.getByRole('menuitem', { name: 'New project…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    const purpose = dialog.getByRole('textbox', { name: 'Project purpose' });
    const create = dialog.getByRole('button', { name: 'Create project' });
    await expect(purpose).not.toHaveAttribute('required');
    await expect(purpose).toHaveAttribute('maxlength', '300');
    await dialog.getByRole('textbox', { name: 'Project name' }).fill(spec.name);
    await purpose.fill(spec.purpose);
    await create.click();
    await expect(trigger).toContainText(spec.name);
    await expect(chip).toContainText(spec.purpose);

    // Everything read from the sentence waits for a decision.
    for (const name of spec.suggested) await expect(card(name).getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
    await chip.click();
    const about = page.getByRole('dialog', { name: `What is ${spec.name} for?` });
    await expect(about.getByRole('textbox', { name: 'Project purpose' })).toHaveValue(spec.purpose);
    await expect(about).not.toContainText('Accepted for this project');
    await about.getByRole('button', { name: 'Cancel' }).click();

    const [kind, requirement] = spec.suggested;
    // An accepted card folds up and moves the ones under it, so each lands before the next click.
    // "Accept" is exact, or it would also match the "Undo accept" of a card not yet undone.
    for (const name of [kind, requirement]) {
      await card(name).getByRole('button', { name: 'Accept', exact: true }).click();
      await expect(card(name).getByRole('button', { name: 'Undo accept' })).toBeVisible();
    }
    await undo.click();
    await expect(card(requirement).getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
    await card(requirement).getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(card(requirement).getByRole('button', { name: 'Undo accept' })).toBeVisible();

    await page.reload();
    await expect(trigger).toContainText(spec.name);
    await review.click();
    for (const name of [kind, requirement]) await expect(card(name).getByRole('button', { name: 'Undo accept' })).toBeVisible();

    // The intent box works inside this project, with what was accepted.
    const intent = page.getByRole('textbox', { name: 'What are you building?' });
    await expect(intent).toHaveAccessibleDescription(new RegExp(`For ${spec.name}`));
    await intent.fill(spec.sentence);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('radio', { name: spec.kind })).toBeChecked();
    await expect(page.getByRole('textbox', { name: spec.field[0] })).toHaveValue(spec.field[1]);

    // The sentence can be edited, and the edit taken back.
    await chip.click();
    await about.getByRole('textbox', { name: 'Project purpose' }).fill('Something else entirely for now');
    await about.getByRole('button', { name: 'Save purpose' }).click();
    await expect(chip).toContainText('Something else entirely');
    await undo.click();
    await expect(chip).toContainText(spec.purpose);

    await trigger.click();
    await expect(menu.getByRole('menuitem', { name: spec.name, exact: true })).toHaveAccessibleDescription(spec.purpose);
    await menu.getByRole('menuitem', { name: first }).click();
    await expect(trigger).toContainText(first);
    await leaveForCockpit(context);
  },
});

/** An 80 x 30 x 10 plate, then every modifier on it. Volumes are exact, so a face or edge that moved would show. */
export const kernelFeatures = (id: string, part: string): Step => ({
  id: `${id}.kernel-features`,
  title: `Cut, drill, fillet and chamfer ${part}, and keep them through a reload and a depth edit`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
    const point = async (u: number, v: number) => {
      await openCoordinates(page);
      await page.getByRole('textbox', { name: /Point U/ }).fill(String(u));
      await page.getByRole('textbox', { name: /Point V/ }).fill(String(v));
      await button('Add point').click();
    };
    const rectangle = async (corners: Array<[number, number]>) => {
      await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
      for (const [u, v] of corners) await point(u, v);
      await button('Close profile').click();
      await button('Finish sketch').click();
    };
    const tree = await featureTree(page);
    const status = (text: string) => expect(page.getByRole('contentinfo')).toContainText(text);
    const volume = async (expected: RegExp) => {
      await tree.getByRole('button', { name: /^Extrude/ }).click();
      await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(expected);
    };

    await button('New part').click();
    const title = page.getByRole('textbox', { name: 'Document name' });
    await title.fill(`${part} plate`);
    await title.press('Enter');
    await button('New sketch').click();
    await rectangle([[0, 0], [80, 0], [80, 30], [0, 30]]);
    await button('Extrude').click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('10');
    await button('Create extrusion').click();

    await button('Cut').click();
    await rectangle([[10, 10], [30, 10], [30, 20], [10, 20]]);
    await button('Create cut').click();
    await status('Cut made');
    await volume(/Volume\s*22,000 mm³/);

    await button('Hole').click();
    await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
    await openExactValues(page);
    await page.getByRole('textbox', { name: /Center X/ }).fill('60');
    await page.getByRole('textbox', { name: /Center Y/ }).fill('15');
    await page.getByRole('textbox', { name: /Diameter/ }).fill('10');
    await button('Create hole').click();
    await status('Hole made');
    await volume(/Volume\s*21,214\.6 mm³/);

    await button('Fillet').click();
    await page.getByRole('checkbox', { name: 'Top / Front, 80 mm' }).check();
    await page.getByRole('textbox', { name: /Radius/ }).fill('3');
    await button('Create fillet').click();
    await status('Edges filleted');
    await volume(/Volume\s*21,060\.1 mm³/);

    await button('Chamfer').click();
    await page.getByRole('checkbox', { name: 'Bottom / Back, 80 mm' }).check();
    await page.getByRole('textbox', { name: /Distance/ }).fill('2');
    await button('Create chamfer').click();
    await status('Edges chamfered');
    await volume(/Volume\s*20,900\.1 mm³/);

    await button('Save').click();
    await expect(page.getByRole('status').filter({ hasText: `Saved ${part} plate` })).toBeVisible();
    await page.reload();
    await volume(/Volume\s*20,900\.1 mm³/);

    // The hole stays on the top face and both blends on their edges.
    await button('Edit depth').click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('12');
    await button('Apply depth').click();
    await volume(/Volume\s*25,143 mm³/);
    for (const name of ['Cut 1', 'Hole 1', 'Fillet 1', 'Chamfer 1']) await expect(tree).toContainText(name);
    await expect(tree).not.toContainText('Failed');

    await leaveForCockpit(context);
  },
});

/** A plate, then a boss sketched on its top face and a half-turned lug beside it. Volumes are
 * exact, so a sketch that landed anywhere else, or a boss that did not join, would show. */
export const bossAndRevolve = (id: string, part: string): Step => ({
  id: `${id}.boss-revolve`,
  title: `Sketch on a face of ${part}, add a second boss and a revolve, and have both follow a depth edit`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
    const point = async (u: number, v: number) => {
      await openCoordinates(page);
      await page.getByRole('textbox', { name: /Point U/ }).fill(String(u));
      await page.getByRole('textbox', { name: /Point V/ }).fill(String(v));
      await button('Add point').click();
    };
    const tree = await featureTree(page);
    const status = (text: string) => expect(page.getByRole('contentinfo')).toContainText(text);
    const volume = async (expected: RegExp) => {
      await tree.getByRole('button', { name: /^Extrude(?! 2)/ }).click();
      await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(expected);
    };
    const sketchOnTop = async () => {
      await page.getByRole('tab', { name: 'Sketch' }).click();
      await button('New sketch').click();
      await page.getByRole('combobox', { name: 'Or a flat face' }).selectOption({ label: 'Top face' });
      await button('Sketch on face').click();
      await expect(page.getByRole('heading', { name: 'Sketch on Top face' })).toBeVisible();
    };

    await button('New part').click();
    const title = page.getByRole('textbox', { name: 'Document name' });
    await title.fill(`${part} boss`);
    await title.press('Enter');
    await button('New sketch').click();
    await page.getByRole('group', { name: 'Sketch plane' }).getByRole('button', { name: 'XY' }).click();
    for (const [u, v] of [[0, 0], [40, 0], [40, 30], [0, 30]] as const) await point(u, v);
    await button('Close profile').click();
    await button('Finish sketch').click();
    await button('Extrude').click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('10');
    await button('Create extrusion').click();

    // A second boss, drawn on the top face.
    await sketchOnTop();
    await button('Circle').click();
    await point(10, 15);
    await point(15, 15);
    await button('Finish sketch').click();
    await button('Extrude…').click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('8');
    await button('Create extrusion').click();
    await expect(tree).toContainText('Extrude 2');
    await volume(/Volume\s*12,628\.3 mm³/);

    // A lug turned half way about a centerline on the same face; the angle is set on its handle.
    await sketchOnTop();
    await button('Rectangle').click();
    await point(30, 10);
    await point(34, 14);
    await button('Centerline').click();
    await point(28, 10);
    await point(36, 10);
    await button('Finish sketch').click();
    await button('Revolve…').click();
    await expect(page.getByRole('combobox', { name: 'Axis' }).locator('option:checked')).toHaveText('Centerline 1');
    const handle = page.getByRole('slider', { name: 'Revolve angle' });
    await expect(handle).toHaveAttribute('aria-valuenow', '360');
    await handle.focus();
    for (let turn = 0; turn < 12; turn++) await page.keyboard.press('PageDown');
    await expect(page.getByRole('textbox', { name: /Angle/ })).toHaveValue('180');
    await button('Create revolve').click();
    await status('Revolved');
    await volume(/Volume\s*12,728\.8 mm³/);

    await button('Save').click();
    await expect(page.getByRole('status').filter({ hasText: `Saved ${part} boss` })).toBeVisible();
    await page.reload();
    await volume(/Volume\s*12,728\.8 mm³/);

    // Both bosses ride on the face they were drawn on.
    await button('Edit depth').click();
    await page.getByRole('textbox', { name: /Extrusion depth/ }).fill('12');
    await button('Apply depth').click();
    await volume(/Volume\s*15,128\.8 mm³/);
    for (const name of ['Extrude 2', 'Revolve 1']) await expect(tree).toContainText(name);
    await expect(tree).not.toContainText('Failed');

    await leaveForCockpit(context);
  },
});

/** A square duct that narrows from 40 mm to 20 mm, lofted and then drilled. The volumes are exact,
 * so a profile that was skipped, or a hole that did not follow the loft's end, would show. */
export const loft = (id: string, part: string): Step => ({
  id: `${id}.loft`,
  title: `Loft ${part} through profiles on two planes, drill it, and have the hole follow a plane that moves`,
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
    const tree = await featureTree(page);
    const status = (text: string) => expect(page.getByRole('contentinfo')).toContainText(text);
    const volume = async (expected: RegExp) => {
      await tree.getByRole('button', { name: /^Loft 1\b/ }).click();
      await expect(page.getByRole('region', { name: 'Selected solid' })).toContainText(expected);
    };
    const square = async (plane: string, half: number) => {
      await page.getByRole('tab', { name: 'Sketch' }).click();
      await button('New sketch').click();
      await page.getByRole('region', { name: 'Sketch' }).getByRole('button', { name: plane, exact: true }).click();
      await button('Rectangle').click();
      for (const corner of [-half, half]) {
        await openCoordinates(page);
        await page.getByRole('textbox', { name: /Point U/ }).fill(String(corner));
        await page.getByRole('textbox', { name: /Point V/ }).fill(String(corner));
        await button('Add point').click();
      }
      await button('Finish sketch').click();
    };

    await button('New part').click();
    const title = page.getByRole('textbox', { name: 'Document name' });
    await title.fill(`${part} loft`);
    await title.press('Enter');
    await square('XY', 20);
    await page.getByRole('tab', { name: 'Features' }).click();
    await button('Datum plane').click();
    await page.getByRole('textbox', { name: /Offset/ }).fill('30');
    await button('Create plane').click();
    await expect(tree.getByRole('button', { name: /^Plane 1\b/ })).toBeVisible();
    await square('Plane 1', 10);

    // The waiting profiles are taken in the order their planes stack.
    await button('Loft…').click();
    await button('Create loft').click();
    await status('Lofted');
    await expect(tree.getByRole('button', { name: /^Loft 1 ?, 2 profiles/ })).toBeVisible();
    await volume(/Volume\s*28,000 mm³/);

    await page.getByRole('tab', { name: 'Features' }).click();
    await button('Hole').click();
    await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
    await openExactValues(page);
    await page.getByRole('textbox', { name: /Diameter/ }).fill('6');
    await button('Create hole').click();
    await status('Hole made');
    await volume(/Volume\s*27,151\.8 mm³/);

    await button('Save').click();
    await expect(page.getByRole('status').filter({ hasText: `Saved ${part} loft` })).toBeVisible();
    await page.reload();
    await volume(/Volume\s*27,151\.8 mm³/);

    await tree.getByRole('button', { name: /^Plane 1\b/ }).dblclick();
    await page.getByRole('textbox', { name: /Offset/ }).fill('45');
    await button('Apply').click();
    await volume(/Volume\s*40,727\.7 mm³/);
    await expect(tree).toContainText('Hole 1');
    await expect(tree).not.toContainText('Failed');

    await leaveForCockpit(context);
  },
});

/** Start a design, accept its whole part tree and save it. Returns the design's name. */
const breakDown = async (context: StepContext, sentence: string, kind: RegExp): Promise<string> => {
  const { page } = context;
  await openWorkspace(context);
  await page.getByRole('button', { name: 'New design…' }).click();
  const dialog = page.getByRole('dialog', { name: 'New design' });
  await stateSentence(dialog, sentence, 'Continue');
  await dialog.getByRole('radio', { name: kind }).check();
  await dialog.getByRole('button', { name: 'Create blank design' }).click();
  await page.getByRole('button', { name: /^Accept all \d+$/ }).click();
  const name = await page.getByRole('textbox', { name: 'Document name' }).inputValue();
  await saveDocumentNamed(context, name);
  return name;
};

export const treeNode = async (page: StepContext['page'], name: string) =>
  (await systemTree(page)).getByRole('treeitem', { name, exact: true });
export const nodePanel = (page: StepContext['page']) => page.getByRole('region', { name: 'Selected node' });

/** From a node of the design, open its empty part, model it, save it and come back. */
const modelNode = async (context: StepContext, name: string, size: LinkSpec['size'], material?: string, more?: () => Promise<void>): Promise<void> => {
  const { page, expect } = context;
  await (await treeNode(page, name)).press('Enter');
  await expect(nodePanel(page)).toContainText('No geometry yet');
  await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(name);
  await expect(page.getByRole('region', { name: 'Active document' })).toContainText('Isolated part');
  await extrudeBlock(context, size);
  await more?.();
  if (material) await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: material });
  await saveDocumentNamed(context, name);
  await page.getByRole('button', { name: 'Back to design', exact: true }).click();
  await expect(nodePanel(page)).toContainText('Modeled');
};

export const modelTreeNode = (id: string, sentence: string, kind: RegExp, node: LinkSpec): Step => ({
  id: `${id}.node-modeled`,
  title: `Open the accepted ${node.name} node and model it as its own part, kept through a reload`,
  run: async (context) => {
    const { page, expect } = context;
    const design = await breakDown(context, sentence, kind);
    await modelNode(context, node.name, node.size);

    await page.reload();
    const active = page.getByRole('region', { name: 'Active document' });
    await expect(active).toContainText(`Part of ${design}`);
    await active.getByRole('button', { name: 'Back to design', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(design);
    await expect(nodePanel(page)).toContainText(/Modeled, revision \d/);
    await expect(await treeNode(page, node.name)).toContainText('Modeled');
    await leaveWorkspace(context);
  },
});

export const placeTreeNodes = (
  id: string, sentence: string, kind: RegExp, fixed: LinkSpec, moving: LinkSpec, mate: 'Revolute' | 'Slider',
): Step => ({
  id: `${id}.node-placed`,
  title: `Place the modeled ${fixed.name} and ${moving.name} nodes into the assembly and mate them so ${moving.name} moves`,
  run: async (context) => {
    const { page, expect } = context;
    const design = await breakDown(context, sentence, kind);
    for (const node of [fixed, moving]) {
      await modelNode(context, node.name, node.size, 'Aluminum 6061-T6');
      await nodePanel(page).getByRole('button', { name: 'Place in assembly' }).click();
      await placeInHand(page);
      await expect(await component(page, node.name)).toBeVisible();
      await expect(await treeNode(page, node.name)).toContainText('Placed');
    }

    await documentCommand(page, 'Mate').click();
    const form = page.getByRole('region', { name: 'New mate' });
    await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: fixed.name });
    await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+X face' });
    await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: moving.name });
    await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−X face' });
    await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: mate });
    await form.getByRole('button', { name: 'Create mate' }).click();
    await expect(form).toBeHidden();
    const properties = await assemblySummary(page);
    await expect(properties).toContainText('Degrees of freedom1');
    // The weight counts the two placed parts and says how many of the planned ones that leaves out.
    await expect(properties).toContainText(/Counts 2 of \d+ planned parts/);
    await properties.getByText('Which parts').click();
    await expect(properties.getByRole('list')).not.toContainText(fixed.name);

    const center = async (name: string): Promise<string> => {
      await (await component(page, name)).click();
      const panel = page.getByRole('region', { name: 'Selected solid' });
      await expect(panel.getByRole('heading', { name })).toBeVisible();
      return panel.getByText('Center X, Y, Z').locator('xpath=following-sibling::dd').innerText();
    };
    const movingBefore = await center(moving.name), fixedBefore = await center(fixed.name);
    const mateRow = (await featureTree(page)).getByRole('button', { name: new RegExp(`^${mate} 1\\b`) });
    await mateRow.click();
    const value = page.getByRole('textbox', { name: mate === 'Revolute' ? 'Rotation (°)' : /^Travel \(/ });
    await value.fill('15');
    await value.press('Enter');
    expect(await center(moving.name), `${moving.name} follows the joint`).not.toBe(movingBefore);
    expect(await center(fixed.name), `${fixed.name} is grounded`).toBe(fixedBefore);

    await saveDocumentNamed(context, design);
    await page.reload();
    await expect(mateRow).toBeVisible();
    for (const node of [fixed, moving]) await expect(await treeNode(page, node.name)).toContainText('Placed');
    await leaveWorkspace(context);
  },
});

export const gripperTree = (id: string): Step => ({
  id: `${id}.gripper-tree`,
  title: 'A robot gripper is broken down around its drive, with the number of fingers asked for',
  run: async (context) => {
    const { page, expect } = context;
    await breakDown(context, 'A two-finger robot gripper', /robot hand or gripper/i);
    for (const name of ['Mounting flange', 'Gripper body', 'Finger drive', 'Gripper actuator', 'Finger 1', 'Finger 2', 'Finger 2 pad']) {
      await expect(await treeNode(page, name)).toBeVisible();
    }
    await expect(await treeNode(page, 'Finger 3')).toHaveCount(0);
    await (await treeNode(page, 'Gripper actuator')).press('Enter');
    await expect(nodePanel(page)).toContainText('Standard part: Servo actuator');
    await leaveWorkspace(context);
  },
});

/** A mate between two placed components, made in the Mate form as a user would. */
const mateParts = async (
  { page, expect }: StepContext, base: [string, string], moving: [string, string], kind: 'Fastened' | 'Revolute' | 'Slider',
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
    await form.getByRole('textbox', { name: `${name} minimum` }).fill(more.limits[0]);
    await form.getByRole('textbox', { name: `${name} maximum` }).fill(more.limits[1]);
  }
  await form.getByRole('button', { name: 'Create mate' }).click();
  await expect(form).toBeHidden();
};

/** A clearance hole through the open part, from its top face. */
const drillHole = async ({ page, expect }: StepContext, [x, y]: [number, number], diameter: number, nth: number): Promise<void> => {
  await documentCommand(page, 'Hole').click();
  await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
  await openExactValues(page);
  await page.getByRole('textbox', { name: /Center X/ }).fill(String(x));
  await page.getByRole('textbox', { name: /Center Y/ }).fill(String(y));
  await page.getByRole('textbox', { name: /Diameter/ }).fill(String(diameter));
  await page.getByRole('button', { name: 'Create hole' }).click();
  // The status line still says so from the hole before, so the part's own tree is what shows this one is in.
  await expect(page.getByRole('navigation', { name: 'Feature tree' })).toContainText(`Hole ${nth}`);
};

/** The parts of the gripper in the arm's hand, modeled from the plan, placed and mated: a printed tool flange screwed to
 * the end of the forearm, a body with a servo and a pinion, and two jaws that ride the pinion's racks. With `arm` the
 * forearm also hangs from an upper arm, which stands on a base plate that is the anchor; the joints between them are
 * the caller's to make, after these, so the pinion stays Revolute 1. */
const buildGripperInHand = async (context: StepContext, sentence: string, kind: RegExp, arm = false) => {
  const { page, expect } = context;
  await breakDown(context, sentence, kind);
  const bolts: [number, number][] = [[6, 10], [6, 50]];
  const holes = async () => { for (const [n, at] of bolts.entries()) await drillHole(context, at, 4.5, n + 1); };
  const place = async (name: string) => {
    await (await treeNode(page, name)).press('Enter');
    await nodePanel(page).getByRole('button', { name: 'Place in assembly' }).click();
    await placeInHand(page);
    await expect(await component(page, name)).toBeVisible();
  };
  const aluminum = 'Aluminum 6061-T6';
  // Without an arm the forearm is the anchor, and carries the flange; the rest is the gripper's own group of the plan.
  if (arm) {
    await modelNode(context, 'Base plate', [60, 60, 10], aluminum);
    await place('Base plate');
    await modelNode(context, 'Upper arm link', [120, 60, 16], aluminum);
    await place('Upper arm link');
  }
  await modelNode(context, 'Forearm link', [80, 60, 16], aluminum, holes);
  await place('Forearm link');
  await modelNode(context, 'Tool flange', [80, 60, 3], aluminum, holes);
  await place('Tool flange');
  for (const [name, size] of [['Gripper body', [56, 40, 30]], ['Drive pinion', [16, 16, 6]], ['Left jaw', [50, 8, 10]], ['Right jaw', [50, 8, 10]]] as [string, LinkSpec['size']][]) {
    await modelNode(context, name, size, aluminum);
    await place(name);
  }
  // The servo is a library part, chosen for the actuator node of the gripper's drive.
  await (await treeNode(page, 'Gripper actuator')).press('Enter');
  await nodePanel(page).getByRole('button', { name: 'Choose a standard part' }).click();
  const parts = page.getByRole('complementary', { name: 'Standard parts' });
  await parts.getByRole('option', { name: /SG92R/ }).click();
  await parts.getByRole('button', { name: 'Use this part' }).click();
  await placeInHand(page);
  await expect(await treeNode(page, 'Gripper actuator')).toContainText('Placed');

  // The parts are millimeters long, and the assembly opens in meters.
  await page.getByRole('combobox', { name: 'Display units' }).selectOption({ label: 'Millimeters' });
  await mateParts(context, ['Forearm link', '+Z face'], ['Tool flange', '\u2212Z face'], 'Fastened');
  await mateParts(context, ['Tool flange', '+Z face'], ['Gripper body', '\u2212Z face'], 'Fastened');
  await mateParts(context, ['Gripper body', '+X face'], ['Gripper actuator', '\u2212X face'], 'Fastened');
  await mateParts(context, ['Gripper body', '+Z face'], ['Drive pinion', '\u2212Z face'], 'Revolute', { axis: 'Z', limits: ['0', '90'] });
  await mateParts(context, ['Gripper body', '+Y face'], ['Left jaw', '\u2212Y face'], 'Slider', { axis: 'Y', limits: ['0', '20'] });
  await mateParts(context, ['Gripper body', '\u2212Y face'], ['Right jaw', '+Y face'], 'Slider', { axis: 'Y', limits: ['-20', '0'] });
  const mates = await featureTree(page);
  const rack = page.getByRole('form', { name: 'Rack and pinion' });
  // Each jaw rides the one pinion, the right one the other way, so a single turn opens both.
  await mates.getByRole('button', { name: /^Slider 1\b/ }).click();
  await rack.getByRole('textbox', { name: 'Pinion radius' }).fill('8');
  await rack.getByRole('button', { name: 'Follow the pinion' }).click();
  await expect(rack).toContainText('Moved by the turn of Revolute 1');
  await expect(rack).toContainText(/Its stroke over the pinion.s limits: 0 to 12\.57 mm\./);
  await expect(page.getByRole('textbox', { name: 'Travel (mm)' })).toHaveAttribute('readonly', '');
  await mates.getByRole('button', { name: /^Slider 2\b/ }).click();
  await rack.getByRole('textbox', { name: 'Pinion radius' }).fill('8');
  await rack.getByRole('checkbox', { name: 'Slides the other way' }).check();
  await rack.getByRole('button', { name: 'Follow the pinion' }).click();
  await expect(rack).toContainText(/Its stroke over the pinion.s limits: -12\.57 to 0 mm\./);
  await page.screenshot({ path: context.outputPath('gripper-rack.png') });
  return { mates, parts };
};

/** The gripper in the arm's hand: a printed tool flange screwed to the end of the forearm, a body with a servo and
 * a pinion, and two jaws that ride the pinion's racks, so one turn opens and closes both. */
export const gripperInHand = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.gripper-in-hand`,
  title: 'A gripper in the arm\u2019s hand: flange screwed to the forearm, body, servo and two jaws on one pinion open and close in the motion preview, and the grasp point is set',
  run: async (context) => {
    const { page, expect } = context;
    const { mates } = await buildGripperInHand(context, sentence, kind);
    // The body is held by the forearm: the pinion's turn is the one freedom the gripper has.
    await expect(await assemblySummary(page)).toContainText('Degrees of freedom1');

    // One turn of the pinion moves both jaws, the same distance each way, and nothing else of the gripper.
    const centerOf = async (name: string): Promise<[number, number, number]> => {
      await (await component(page, name)).click();
      const text = await page.getByRole('region', { name: 'Selected solid' }).getByText('Center X, Y, Z').locator('xpath=following-sibling::dd').innerText();
      return text.replace(/\s*mm\s*$/, '').split(',').map(Number) as [number, number, number];
    };
    const closed = { left: await centerOf('Left jaw'), right: await centerOf('Right jaw'), body: await centerOf('Gripper body') };
    await mates.getByRole('button', { name: /^Revolute 1\b/ }).click();
    const rotation = page.getByRole('textbox', { name: 'Rotation (\u00b0)' });
    await rotation.fill('45');
    await rotation.press('Enter');
    const opened = { left: await centerOf('Left jaw'), right: await centerOf('Right jaw'), body: await centerOf('Gripper body') };
    expect(opened.left[1] - closed.left[1], 'the left jaw opens by the pinion radius times the turn').toBeCloseTo(8 * Math.PI / 4, 1);
    expect(opened.right[1] - closed.right[1], 'the right jaw opens the same way round').toBeCloseTo(-8 * Math.PI / 4, 1);
    expect(opened.body, 'the body stays where the forearm holds it').toEqual(closed.body);
    await mates.getByRole('button', { name: /^Revolute 1\b/ }).click();
    await rotation.fill('0');
    await rotation.press('Enter');
    expect(await centerOf('Left jaw')).toEqual(closed.left);

    // The motion preview opens and closes the jaws from the one control.
    await documentCommand(page, 'Preview motion').click();
    const strip = page.getByRole('region', { name: 'Motion preview' });
    await expect(strip).toContainText('Kinematic only');
    const travel = async () => (await strip.locator('.motion-gripper').innerText()).match(/Gripper: ([\d.]+) mm and ([\d.]+) mm/)!.slice(1).map(Number) as [number, number];
    await strip.getByRole('slider', { name: 'Preview time' }).fill('0');
    const start = await travel();
    await strip.getByRole('slider', { name: 'Preview time' }).fill('1');
    const later = await travel();
    expect(later[0], 'the jaws move in the preview').not.toBe(start[0]);
    expect(later[0], 'both jaws travel the same distance').toBeCloseTo(later[1], 1);
    await strip.getByRole('button', { name: 'Stop preview' }).click();
    await expect(strip).toBeHidden();
    expect(await centerOf('Left jaw'), 'the preview saves nothing').toEqual(closed.left);

    // The grasp point is set between the jaws, on the body, and drawn in the view.
    await (await component(page, 'Gripper body')).click();
    const grasp = page.getByRole('region', { name: 'Grasp point' });
    await expect(grasp).toContainText('Not set yet.');
    await grasp.getByRole('button', { name: 'Set between the jaws' }).click();
    await expect(grasp).toContainText(/Set between the jaws, at /);
    await expect(page.getByRole('application', { name: '3D viewport' })).toHaveAttribute('data-grasp-point', /^-?[\d.]+,-?[\d.]+,-?[\d.]+$/);
    // The motion labels would cover the ring where the point is drawn.
    await page.getByRole('checkbox', { name: 'Show motion labels' }).uncheck();
    await page.screenshot({ path: context.outputPath('gripper-coupled.png') });
    // The wrist screws are proposed for the holes the flange shares with the forearm, and added when accepted.
    await documentCommand(page, 'Add fasteners').click();
    const queue = page.getByRole('complementary', { name: 'Proposals' });
    const screws = queue.getByRole('article', { name: /^2 × M4 × \d+ screws with washers$/ });
    await expect(screws).toContainText('ISO 4762');
    await screws.getByRole('button', { name: 'Accept' }).click();
    await queue.getByRole('article', { name: '2 × M4 nuts' }).getByRole('button', { name: 'Accept' }).click();
    await expect(mates).toContainText('M4 plain washer');

    // The fit check passes with the screws in their holes, and counts every part placed so far.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Check fit').click();
    const fit = page.getByRole('region', { name: 'Assembly fit' }).getByRole('list', { name: 'Fit' });
    await expect(fit).toContainText(/Parts fit together\s*Pass/);
    await expect(fit).toContainText(/\d+ parts compared/);
    const compared = Number(/(\d+) parts compared/.exec(await fit.innerText())![1]);
    // Forearm, flange, body, pinion, two jaws and the servo, with a washer, screw and nut at each of the two holes.
    expect(compared, 'the new parts are among those compared').toBe(7 + 3 * 2);

    // The bolt check lists the wrist screws: each against its holes, and the joint they make against the payload.
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const rows = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem');
    await expect(rows.filter({ hasText: 'and its holes' })).toHaveCount(2);
    await expect(rows.filter({ hasText: 'and its holes' }).first()).toContainText('Pass');
    const joint = rows.filter({ hasText: 'bolted joint' });
    await expect(joint).toHaveCount(1);
    await expect(joint).toContainText('Forearm link \u2013 Tool flange: 2 \u00d7 M4 (bolted joint)');
    await expect(joint).toContainText(/Each screw takes [\d.]+ N of tension and [\d.]+ N of shear at the worst pose, from .*Gripper body.*plus the 2\.27 kg payload of the brief/);

    // The plan counts the seven placed parts out of the plan.
    await expect(await assemblySummary(page)).toContainText(`Counts 7 of ${armPlanSize()} planned parts`);
    await page.screenshot({ path: context.outputPath('gripper-in-hand.png') });
    await saveDocumentNamed(context, 'Pick-and-place arm');
    await leaveWorkspace(context);
  },
});

/** Where each electronics part sits on the plate, from the plate's center in millimeters, and what fills its node. */
const electronicsLayout: { node: string; kind: string; option: RegExp; at: [number, number]; mass: RegExp | null }[] = [
  { node: 'Power supply', kind: 'Power supply', option: /LRS-150-24/, at: [-48, -20], mass: /420 g/ },
  { node: 'Controller', kind: 'Motor controller board', option: /Arduino Uno/, at: [75, -40], mass: /25 g/ },
  { node: 'Yaw motor driver', kind: 'Stepper motor driver', option: /A4988/, at: [60, 20], mass: /1\.3 g/ },
  { node: 'Elbow motor driver', kind: 'Stepper motor driver', option: /DRV8825/, at: [85, 20], mass: /1\.6 g/ },
  { node: 'Servo converter', kind: 'DC-DC converter', option: /D36V50F6/, at: [110, 20], mass: /7 g/ },
  { node: 'Motor power relay', kind: 'Motor power relay', option: /G2R-1-E/, at: [-70, 55], mass: /17 g/ },
  { node: 'Motor rail fuse', kind: 'Fuse', option: /ATC-10/, at: [-30, 55], mass: null },
  { node: 'Yaw end stop', kind: 'Limit switch', option: /SS-5GL-F/, at: [10, 55], mass: /1\.6 g/ },
  { node: 'Elbow end stop', kind: 'Limit switch', option: /SS-5GL-F/, at: [40, 55], mass: /1\.6 g/ },
  { node: 'Emergency stop', kind: 'Emergency stop', option: /PBS113/, at: [110, 55], mass: null },
];

/** The arm's electronics are in its plan, each a standard part to buy or a part to make; the library parts are chosen
 * and placed with their picture and mass, each fastened to a printed plate by a mate. The plate's own corner holes take M3 screws,
 * washers and nuts that the review queue says join nothing else in the model. */
export const electronicsPlate = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.electronics-plate`,
  title: 'The arm\'s electronics are planned as standard or made parts, placed from the library with picture and mass, and each fastened to a printed plate by a mate',
  run: async (context) => {
    const { page, expect } = context;
    const design = await breakDown(context, sentence, kind);

    // The plan lists the electrical group, each part marked standard or made, and says how many parts it has.
    const names = ['Electronics plate', 'Controller', 'Yaw motor driver', 'Elbow motor driver', 'Power supply', 'Servo converter', 'Motor rail fuse',
      'Emergency stop', 'Motor power relay', 'Yaw end stop', 'Elbow end stop', 'Cable harness'];
    for (const name of names) await expect(await treeNode(page, name)).toBeVisible();
    await expect(page.getByRole('tabpanel', { name: 'Plan' })).toContainText(/\d+ planned parts: 20 standard, 16 to make\./);
    for (const { node, kind: standard } of electronicsLayout) {
      await (await treeNode(page, node)).press('Enter');
      await expect(nodePanel(page)).toContainText(`Standard part: ${standard}`);
    }
    for (const made of ['Electronics plate', 'Cable harness']) {
      await (await treeNode(page, made)).press('Enter');
      await expect(nodePanel(page)).toContainText('Custom part');
    }

    // The plate is modeled, with four M3 holes, and placed.
    await (await treeNode(page, 'Electronics plate')).press('Enter');
    await nodePanel(page).getByRole('button', { name: 'Open part', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue('Electronics plate');
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Generic PETG printed polymer' });
    await extrudeBlock(context, [260, 150, 6]);
    for (const [made, [x, y]] of [[10, 10], [250, 10], [10, 140], [250, 140]].entries()) {
      await documentCommand(page, 'Hole').click();
      await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
      await openExactValues(page);
      await page.getByRole('textbox', { name: /Center X/ }).fill(String(x));
      await page.getByRole('textbox', { name: /Center Y/ }).fill(String(y));
      await page.getByRole('textbox', { name: /Diameter/ }).fill('3.4');
      await page.getByRole('button', { name: 'Create hole' }).click();
      await expect(page.getByRole('contentinfo')).toContainText('Hole made');
      // The status line still says it from the hole before, so wait for this one in the feature tree.
      await expect(await featureTree(page)).toContainText(`Hole ${made + 1}`);
    }
    await saveDocumentNamed(context, 'Electronics plate');
    await page.getByRole('button', { name: 'Back to design', exact: true }).click();
    await nodePanel(page).getByRole('button', { name: 'Place in assembly' }).click();
    await placeInHand(page);
    await expect(await component(page, 'Electronics plate')).toBeVisible();

    // Each library part is chosen for its node: its picture is in the list, and its mass is its published one, or says none is.
    for (const { node, option, mass } of electronicsLayout) {
      await (await treeNode(page, node)).press('Enter');
      await nodePanel(page).getByRole('button', { name: 'Choose a standard part' }).click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await expect(parts).toContainText(`Choosing the part for ${node}`);
      const chosen = parts.getByRole('option', { name: option }).first();
      await expect(chosen.locator('svg.part-picture')).toBeVisible();
      await chosen.click();
      await parts.getByRole('button', { name: 'Use this part' }).click();
      await placeInHand(page);
      await expect(nodePanel(page)).toContainText(/Standard part: (?!Stepper motor driver|Limit switch|Fuse|Emergency stop|Power supply|DC-DC)/);
      await expect(await treeNode(page, node)).toContainText('Placed');
      const weight = nodePanel(page).getByRole('group', { name: `Weight of ${node}` });
      if (mass) await expect(weight).toContainText(mass);
      else await expect(weight).toContainText(/no weight|Not counted|left out|not known|No published mass/i);
    }

    // Each is fastened to the plate where it sits, so the plate carries it.
    for (const { node, at: [x, y] } of electronicsLayout) {
      await documentCommand(page, 'Mate').click();
      const form = page.getByRole('region', { name: 'New mate' });
      await form.getByRole('combobox', { name: 'Base component' }).selectOption({ label: 'Electronics plate' });
      await form.getByRole('combobox', { name: 'Base point' }).selectOption({ label: '+Z face' });
      await form.getByRole('combobox', { name: 'Moving component' }).selectOption({ label: node });
      await form.getByRole('combobox', { name: 'Moving point' }).selectOption({ label: '−Z face' });
      await form.getByRole('combobox', { name: 'Mate type' }).selectOption({ label: 'Fastened' });
      // The workspace shows meters until told otherwise.
      await form.getByRole('textbox', { name: 'Offset X' }).fill(String(x / 1000));
      await form.getByRole('textbox', { name: 'Offset Y' }).fill(String(y / 1000));
      await form.getByRole('button', { name: 'Create mate' }).click();
      await expect(form).toBeHidden();
    }
    const properties = await assemblySummary(page);
    await expect(properties).toContainText('Degrees of freedom0');
    // The plate and eight parts with a published mass are counted; the stop and the fuse are named as left out.
    await expect(properties).toContainText(new RegExp(`Counts 9 of ${armPlanSize()} planned parts`));
    await properties.getByText('Which parts').click();
    await expect(properties.getByRole('list')).toContainText('Emergency stop');
    await expect(properties.getByRole('list')).toContainText('Motor rail fuse');
    await expect(properties.getByRole('list')).not.toContainText('Controller');

    // Screws go through the plate's four holes, which join nothing else, and are proposed for review, not added; the proposal says so.
    await expect(page.getByText('Building the solid…')).toBeHidden();
    const queue = page.getByRole('complementary', { name: 'Proposals' });
    await page.getByRole('button', { name: 'Add fasteners' }).click();
    const screws = queue.getByRole('article', { name: /^4 × M3 × \d+ screws with washers$/ });
    await expect(screws).toContainText('join nothing in the model');
    await screws.getByRole('button', { name: 'Accept' }).click();
    await queue.getByRole('article', { name: /^4 × M3 nuts$/ }).getByRole('button', { name: 'Accept' }).click();
    await expect(await featureTree(page)).toContainText('socket head cap screw');

    await saveDocumentNamed(context, design);
    await page.reload();
    for (const { node } of electronicsLayout) await expect(await treeNode(page, node)).toContainText('Placed');
    await expect(await featureTree(page)).toContainText('Fastened 10');
    // The plate with what it carries, once the kernel has built it, as the gate sees it at 1440 by 900.
    await expect(page.getByText('Building the solid…')).toBeHidden();
    await page.waitForTimeout(500);
    await page.screenshot({ path: context.outputPath('electronics-plate.png') });
    await leaveWorkspace(context);
  },
});

/** The gripper's servo against the payload: the force each jaw needs by friction and the force the servo gives through the
 * pinion, judged in Checks as the grip force need, with the working, the servos that would carry it and the jaws' travel
 * against the width of the part. A hand calculation, an estimate. Continues in the gripper `gripperInHand` left open. */
export const gripCheck = (id: string): Step => ({
  id: `${id}.grip-check`,
  title: 'The gripper\u2019s servo is judged against the payload: the force each jaw needs against what the servo gives through the pinion, with its working, the servos that carry it and the jaw travel against the part, as the grip force need',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Standard parts').click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /^Gripper actuator/ }).click();
    const grip = parts.getByRole('region', { name: /^The grip of Gripper actuator/ });
    await expect(grip).toContainText('stall rating, which a servo cannot hold');
    await expect(grip.getByRole('textbox', { name: 'Share of a stall torque to count (%)' })).toHaveValue('50');

    // Nothing is assumed for the pads: without a friction there is nothing to check.
    await grip.getByRole('button', { name: 'Check the grip' }).click();
    await expect(grip.getByRole('alert')).toContainText('The pad friction is a number above 0');
    await expect(grip.getByRole('combobox', { name: 'Pad friction (\u03bc)' })).toBeFocused();

    // Plain plastic pads on the 5 lb payload: 2 \u00d7 2.27 kg \u00d7 9.81 m/s\u00b2 \u00f7 (2 \u00d7 0.3) = 74.1 N on each jaw, against the 5.36 N the SG92R's stall torque gives.
    await grip.getByRole('combobox', { name: 'Pad friction (\u03bc)' }).fill('0.3');
    await grip.getByRole('textbox', { name: /^Width of the part/ }).fill('50');
    await grip.getByRole('button', { name: 'Check the grip' }).click();
    const force = grip.getByRole('status', { name: /^Grip force for Gripper actuator/ });
    await expect(force).toContainText('Fail');
    await expect(force).toContainText(/Each jaw has to press with 74\.1 N: 2\.27 kg .* \u00f7 \(2 jaws \u00d7 friction 0\.3\) \u00d7 safety factor 2 = 74\.1 N/);
    await expect(force).toContainText(/a stall rating that cannot be held, so 50% of it counts: 0\.123 N\u00b7m/);
    await expect(force).toContainText(/Through a pinion of 8 mm radius at 70% efficiency that is 5\.36 N on each jaw: short by 93%/);
    await expect(force).toContainText('No library servo carries it at a pinion radius of 8 mm. MG996R');
    await expect(force).toContainText('a hand calculation');
    const working = force.locator('details.figure-working');
    await working.locator('summary').click();
    await expect(working).toContainText('parker.com/parkerimages/automation/cat/English/1835cint.pdf');
    await expect(working).toContainText('assumptions, not measurements');

    // The jaws open to 65.1 mm and close to 40 mm, around a 50 mm part.
    const travel = grip.getByRole('status', { name: /^Jaw travel for Gripper actuator/ });
    await expect(travel).toContainText('Pass');
    await expect(travel).toContainText(/open to 65\.1 mm and close to 40 mm, around the 50 mm part/);
    await page.screenshot({ path: context.outputPath('grip-check.png') });
    await grip.getByRole('heading', { name: 'What it has to hold' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: context.outputPath('grip-check-form.png') });
    await parts.getByRole('button', { name: 'Close standard parts' }).click();

    // The Checks panel judges the same, and grip force is a need judged by it.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const rows = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem');
    const row = rows.filter({ hasText: 'grip force against the payload' });
    await expect(row).toContainText('Fail');
    await expect(row).toContainText('short by 93%');
    await expect(rows.filter({ hasText: 'jaw travel against the part width' })).toContainText('Pass');
    const needs = checks.getByRole('list', { name: 'Needs' }).getByRole('listitem');
    const need = needs.filter({ has: page.getByRole('heading', { name: 'Grip force', exact: true }) });
    await expect(need).toContainText('Fail');
    await expect(need).toContainText('enough to hold the payload by friction');

    // Show me opens the servo's own check.
    await row.getByRole('button', { name: /^Show me/ }).click();
    await expect(parts.getByRole('region', { name: /^The grip of Gripper actuator/ })).toBeVisible();
    await parts.getByRole('button', { name: 'Close standard parts' }).click();

    // A smaller pinion on both jaws changes what the grip was worked out from, and the row says so.
    await ribbonTab(page, 'Assembly');
    const mates = await featureTree(page);
    const rack = page.getByRole('form', { name: 'Rack and pinion' });
    for (const slider of [/^Slider 1\b/, /^Slider 2\b/]) {
      await mates.getByRole('button', { name: slider }).click();
      await rack.getByRole('textbox', { name: 'Pinion radius' }).fill('4');
      await rack.getByRole('button', { name: 'Update rack and pinion' }).click();
      await expect(rack).toContainText('Moved by the turn of Revolute 1');
    }
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    await expect(row).toContainText('Out of date');
    await expect(row).toContainText(/It was worked out when each jaw had to press with 74\.1 N/);
    await expect(checks).toContainText(/\d+ to fix/);
    await expect(needs.filter({ has: page.getByRole('heading', { name: 'Grip force', exact: true }) })).toContainText('Out of date');

    // A rubber pad and the smaller pinion: the SG92R still falls short, and the library servo that carries it is named.
    await row.getByRole('button', { name: /^Show me/ }).click();
    await grip.getByRole('combobox', { name: 'Pad friction (\u03bc)' }).fill('0.6');
    await grip.getByRole('button', { name: 'Check the grip' }).click();
    await expect(force).toContainText('Fail');
    await expect(force).toContainText(/Each jaw has to press with 37\.1 N/);
    await expect(force).toContainText(/that is 10\.7 N on each jaw: short by 71%/);
    const carriers = grip.getByRole('list', { name: 'Library servos that carry the grip' });
    await expect(carriers.getByRole('listitem')).toHaveCount(1);
    await expect(carriers).toContainText(/MG996R.*40\.3 N per jaw/);

    // With the stronger servo in its place, the same grip holds.
    await parts.getByRole('button', { name: 'Remove from assembly' }).click();
    await parts.getByRole('button', { name: 'Library', exact: true }).click();
    await insertFromLibrary(parts, 'MG996R', /MG996R/);
    await parts.getByRole('button', { name: 'Close standard parts' }).click();
    await ribbonTab(page, 'Assembly');
    await mateParts(context, ['Gripper body', '+X face'], ['MG996R metal gear servo (TowerPro)', '\u2212X face'], 'Fastened');
    await documentCommand(page, 'Standard parts').click();
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    await parts.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /^MG996R/ }).click();
    const strong = parts.getByRole('region', { name: /^The grip of MG996R/ });
    await strong.getByRole('combobox', { name: 'Pad friction (\u03bc)' }).fill('0.6');
    await strong.getByRole('button', { name: 'Check the grip' }).click();
    const holds = strong.getByRole('status', { name: /^Grip force for MG996R/ });
    await expect(holds).toContainText('Pass');
    await expect(holds).toContainText(/that is 40\.3 N on each jaw: 9% to spare/);
    await page.screenshot({ path: context.outputPath('grip-check-pass.png') });
    await parts.getByRole('button', { name: 'Close standard parts' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    await expect(rows.filter({ hasText: 'grip force against the payload' })).toContainText('Pass');
    await expect(needs.filter({ has: page.getByRole('heading', { name: 'Grip force', exact: true }) })).toContainText('Pass');
    await leaveWorkspace(context);
  },
});

/** The wearer's wrist drives the gripper: two motion sensors are added and wired, and the jaws follow the wrist through
 * the dead band and the hold. Continues in the arm `gripperInHand` saved. */
export const wristControl = (id: string): Step => ({
  id: `${id}.wrist-control`,
  title: 'A wrist control adds two motion sensors that Wire the arm joins to the controller, and raising the wrist opens the jaws while lowering it closes them',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Wrist control').click();
    const panel = page.getByRole('complementary', { name: 'Wrist control' });
    await panel.getByRole('button', { name: 'Add wrist control' }).click();
    await expect(panel).toContainText('Wrist up 20\u00b0 or more, held 0.5 s');
    await expect(panel).toContainText('Wrist down 20\u00b0 or more');
    await expect(panel.getByRole('button', { name: 'Gripper actuator', exact: true })).toBeVisible();
    await expect(panel).toContainText('Not wired yet.');

    // A raised wrist opens the hand once it has stayed up, a level one leaves it open, and a lowered one closes it.
    const hand = panel.getByRole('status'), gap = panel.getByText(/^Jaws .* apart\.$/);
    const wrist = panel.getByRole('slider', { name: /^Wrist angle/ });
    await expect(hand).toHaveText('Hand closed');
    const shut = await gap.innerText();
    await wrist.fill('35');
    await expect(hand).toHaveText('Hand open');
    await expect(gap).not.toHaveText(shut);
    await page.screenshot({ path: context.outputPath('wrist-control.png') });
    await wrist.fill('0');
    await expect(panel).toContainText('In between: the hand stays open.');
    await wrist.fill('-35');
    await expect(hand).toHaveText('Hand closed');
    await expect(gap).toHaveText(shut);

    // Something has to read the sensors: the arm gets its controller before it is wired.
    await chooseForNode(context, 'Controller', /Arduino Uno/);
    await documentCommand(page, 'Wrist control').click();
    await panel.getByRole('button', { name: 'Open Wiring' }).click();
    const section = page.getByRole('complementary', { name: 'Wiring' }).getByRole('region', { name: /The arm.s wiring/ });
    await section.getByRole('button', { name: 'Wire the arm' }).click();
    await expect(section.getByRole('status')).toHaveText('Every pin that matters is connected or marked unused.');
    await documentCommand(page, 'Wrist control').click();
    await expect(panel).toContainText('Both sensors are wired.');
    await panel.getByRole('button', { name: 'Close wrist control' }).click();
    await leaveWorkspace(context);
  },
});

/** The motor check with the gripper and the payload: a shoulder and an elbow joint, each with its own motor, the gripper
 * fastened to the forearm and its grasp point set. The shoulder holds the payload at the longer of the stated reach and the
 * grasp point's distance, the elbow at its own distance to the grasp point, the shoulder carries the elbow motor and the
 * gripper, and both motors have a row in Checks. */
export const motorWithGripper = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.motor-gripper`,
  title: 'The motor check counts the gripper and reads the payload at the longer of the stated reach and the grasp point at the base: a shoulder motor and an elbow motor each have their own row in Checks',
  run: async (context) => {
    const { page, expect } = context;
    await buildGripperInHand(context, sentence, kind, true);
    const place = async (node: string) => {
      await (await treeNode(page, node)).press('Enter');
      await nodePanel(page).getByRole('button', { name: 'Choose a standard part' }).click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await parts.getByRole('option', { name: /NEMA 17/ }).click();
      await parts.getByRole('button', { name: 'Use this part' }).click();
      await placeInHand(page);
      await expect(await treeNode(page, node)).toContainText('Placed');
    };
    await place('Shoulder motor');
    await place('Elbow motor');

    // Joints made after the gripper's, so the pinion stays Revolute 1: the shoulder is Revolute 2 and the elbow Revolute 3.
    await mateParts(context, ['Base plate', '+X face'], ['Upper arm link', '\u2212X face'], 'Revolute', { axis: 'Y', limits: ['-90', '90'] });
    await mateParts(context, ['Upper arm link', '+X face'], ['Forearm link', '\u2212X face'], 'Revolute', { axis: 'Y', limits: ['0', '135'] });
    // The shoulder motor stands on the base plate and the elbow motor on the upper arm, behind their joints.
    await mateParts(context, ['Base plate', '+Z face'], ['Shoulder motor', '\u2212Z face'], 'Fastened');
    await mateParts(context, ['Upper arm link', '+Z face'], ['Elbow motor', '\u2212Z face'], 'Fastened');

    // The grasp point is set between the jaws, which is where the payload hangs.
    await (await component(page, 'Gripper body')).click();
    await page.getByRole('region', { name: 'Grasp point' }).getByRole('button', { name: 'Set between the jaws' }).click();
    await expect(page.getByRole('application', { name: '3D viewport' })).toHaveAttribute('data-grasp-point', /^-?[\d.]+,-?[\d.]+,-?[\d.]+$/);

    // Each motor says which joint it drives, through a reduction, and is checked.
    await page.getByRole('button', { name: 'Standard parts' }).click();
    const parts = page.getByRole('complementary', { name: 'Standard parts' });
    await parts.getByRole('button', { name: 'Check', exact: true }).click();
    const list = parts.getByRole('list', { name: 'Standard parts in this assembly' });
    const drive = async (motor: string, joint: RegExp) => {
      await list.getByRole('button', { name: new RegExp(`^${motor}`) }).click();
      const form = parts.getByRole('region', { name: new RegExp(`^The joint ${motor} drives$`) });
      await form.getByRole('combobox', { name: 'Joint it drives' }).selectOption({ label: await form.locator('option').filter({ hasText: joint }).first().innerText() });
      await form.getByLabel('Gear ratio (:1)').fill('300');
      await form.getByRole('button', { name: 'Check motor torque' }).click();
      const result = form.getByRole('status', { name: /^Motor torque check/ });
      await expect(result).toContainText(/payload at [\d.,]+ mm, (read from the grasp point|the stated reach, longer than the [\d.,]+ mm to the grasp point) on Gripper body/);
      // Neither motor is added to the joint it drives, and the page says so.
      await expect(result).toContainText('The motor\u2019s own weight is not added to the joint it drives');
      return result;
    };
    const levers: number[] = [];
    // The distance to the grasp point, which each row names: the one it was read from, or the one the stated reach is longer than.
    const leverOf = async (result: Locator) => Number(/(?:payload at|longer than the) ([\d.,]+) mm(?:, read from| to) the grasp point/.exec(await result.innerText())![1].replace(/,/g, ''));
    const shoulder = await drive('Shoulder motor', /^Revolute 2\b/);
    // The shoulder carries the elbow motor, which hangs beyond it, and the gripper's servo; its own motor is on the base.
    await expect(shoulder).toContainText(/counting the weight of [^.]*Elbow motor/);
    await expect(shoulder).not.toContainText(/counting the weight of [^.]*Shoulder motor/);
    levers.push(await leverOf(shoulder));
    // The brief asks for 0.5 m, longer than the arm is modeled to reach, so the shoulder holds the payload at that and says so.
    await expect(shoulder).toContainText('for the 2.27 kg payload at 500 mm, the stated reach, longer than the');
    const elbow = await drive('Elbow motor', /^Revolute 3\b/);
    // The elbow carries the gripper's servo, and neither of the arm's motors.
    await expect(elbow).toContainText(/counting the weight of Gripper actuator,/);
    await expect(elbow).not.toContainText(/counting the weight of [^.]*(Shoulder|Elbow) motor/);
    levers.push(await leverOf(elbow));
    // The library motors that would lift 25 lb there, each at its smallest ratio, with the speed it gives.
    const candidates = elbow.getByRole('list', { name: /Library motors with the smallest gear ratio/ });
    await expect(candidates.getByRole('listitem').filter({ hasText: 'NEMA 17 stepper motor' })).toContainText(/\d+:1 · [\d.]+ N·m · speed not published/);
    await expect(candidates.getByRole('listitem').filter({ hasText: 'Teknic' })).toContainText(/\d+:1 · [\d.]+ N·m · [\d.]+ rpm/);
    // The elbow is the upper arm's length nearer the point than the shoulder: each joint has its own distance to it.
    expect(levers[0]! - levers[1]!, 'the shoulder is farther from the grasp point by about the upper arm').toBeGreaterThan(100);
    expect(levers[0]! - levers[1]!).toBeLessThanOrEqual(120.5);
    await page.getByRole('button', { name: 'Close standard parts' }).click();

    // Both joints have a row in Checks, each from its own figures.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('button', { name: /^Checks/ }).click();
    const rows = page.getByRole('region', { name: 'Checks', exact: true }).getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ hasText: 'torque for the joint it drives' });
    // The gripper's servo has a row too, and nothing says which joint it drives.
    await expect(rows).toHaveCount(3);
    const rowOf = (motor: string) => rows.filter({ has: page.getByRole('heading', { name: `${motor}: torque for the joint it drives` }) });
    await expect(rowOf('Gripper actuator')).toContainText('Not checked');
    await expect(rowOf('Shoulder motor')).toContainText('Pass');
    await expect(rowOf('Elbow motor')).toContainText('Pass');
    await expect(rowOf('Shoulder motor')).toContainText(/counting the weight of [^.]*Elbow motor/);
    await expect(rowOf('Shoulder motor')).toContainText(/payload at 500 mm, the stated reach, longer than the [\d.,]+ mm to the grasp point on Gripper body/);
    await expect(rowOf('Elbow motor')).toContainText(/payload at [\d.,]+ mm, read from the grasp point on Gripper body/);
    // The payload bears on both, and each joint's row is among the checks that judge it.
    const payload = page.getByRole('list', { name: 'Needs' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Payload', exact: true }) });
    await expect(payload).toContainText('Shoulder motor: torque for the joint it drives');
    await expect(payload).toContainText('Elbow motor: torque for the joint it drives');
    await rowOf('Shoulder motor').evaluate(row => row.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: context.outputPath('motor-gripper.png') });
    await saveDocumentNamed(context, 'Pick-and-place arm');
    await leaveWorkspace(context);
  },
});

/** A machinist's drawing of a drilled part: dimensioned from datums, checked, toleranced,
 * exported, and kept with the part. */
export const partDrawing = (id: string, part: string): Step => ({
  id: `${id}.drawings`,
  title: `Generate a dimensioned 2D drawing of ${part}, toleranced and exported as PDF, DXF and SVG`,
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const name = `${part} bracket`;
    await openWorkspace(context);
    await documentCommand(page, 'New part').click();
    await nameDocument(context, name);
    await extrudeBlock(context, [90, 24, 16]);
    await page.getByRole('combobox', { name: 'Material' }).selectOption({ label: 'Aluminum 6061-T6' });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'CNC milling' });
    await documentCommand(page, 'Hole').click();
    await page.getByRole('combobox', { name: 'Start face' }).selectOption({ label: 'Top face' });
    await openExactValues(page);
    await page.getByRole('textbox', { name: /Center X/ }).fill('20');
    await page.getByRole('textbox', { name: /Center Y/ }).fill('12');
    await page.getByRole('textbox', { name: /Diameter/ }).fill('8');
    await page.getByRole('button', { name: 'Create hole' }).click();
    await expect(page.getByRole('contentinfo')).toContainText('Hole made');

    const open = documentCommand(page, '2D drawing');
    await open.click();
    const drawing = page.getByRole('region', { name: `2D drawing ${name}` });
    const sheet = drawing.getByRole('img', { name: `2D drawing of ${name}` });
    // The hole is located from two datum faces, and sized once.
    for (const text of ['Ø8 THRU', 'SECTION A-A', 'Aluminum 6061-T6', 'CNC milling', 'ISO 2768-m']) await expect(sheet).toContainText(text);
    for (const dimension of ['X 20', 'X 90', 'Y 12', 'Y 24', 'Z 16']) await expect(drawing.getByRole('checkbox', { name: new RegExp(`^${dimension}\\b`) })).toBeChecked();
    const checks = drawing.getByRole('region', { name: 'Checks' });
    await expect(checks).toContainText('Every position and size is given once.');

    const position = drawing.getByRole('checkbox', { name: /^X 20\b/ });
    await position.uncheck();
    await expect(checks).toContainText('Along X, the hole center at 20 mm has no dimension.');
    await position.check();
    await drawing.getByRole('textbox', { name: 'Tolerance for Ø8 THRU' }).fill('H9');
    await drawing.getByRole('textbox', { name: 'Finish', exact: true }).fill('Clear anodize');
    await drawing.getByRole('textbox', { name: 'Finish', exact: true }).press('Enter');
    await expect(sheet).toContainText('Ø8 THRU H9');
    await expect(sheet).toContainText('Clear anodize');

    for (const [format, start] of [['PDF', '%PDF-1.4'], ['DXF', '0\nSECTION'], ['SVG', '<?xml']] as const) {
      const download = page.waitForEvent('download');
      await drawing.getByRole('button', { name: `Download ${format}` }).click();
      const file = outputPath(`${id}-drawing.${format.toLowerCase()}`);
      await (await download).saveAs(file);
      expect(readFileSync(file, 'utf8').startsWith(start)).toBe(true);
    }

    await drawing.getByRole('button', { name: 'Close drawing' }).click();
    await expect(open).toBeFocused();
    await saveDocumentNamed(context, name);
    await page.reload();
    await open.click();
    await expect(sheet).toContainText('Ø8 THRU H9');
    await expect(sheet).toContainText('Clear anodize');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  },
});

/** Every custom part has a process label in the lookup. Recommendations are reviewed one by one,
 * and what was accepted reads back with its reasons and sources after a reload. */
export const fabricationLabels = (id: string, part: string): Step => ({
  id: `${id}.fabrication-labels`,
  title: 'Every custom part carries a process-aware fabrication label',
  run: async (context) => {
    const { page, expect } = context;
    const made = `${part} bar`;
    const lookup = page.getByRole('dialog', { name: 'Fabrication lookup' });
    const table = lookup.getByRole('table', { name: /fabrication/i });
    const opener = page.getByRole('banner').getByRole('button', { name: 'Fabrication lookup' });
    const openLookup = async () => {
      await opener.click();
      await expect(table).toBeVisible();
    };
    const search = lookup.getByRole('searchbox', { name: 'Search parts or a label' });
    await openWorkspace(context);
    await modelLink(context, { name: made, size: [90, 24, 16] });
    await openLookup();

    // Before analysis no process is suggested: every code but the material's is X.
    await search.fill(made);
    await expect(table.getByRole('row', { name: new RegExp(`^${made} X-AL6061-X-X-X.*Needs analysis`) })).toBeVisible();
    await table.getByRole('button', { name: made }).click();
    await expect(lookup.getByRole('button', { name: 'Recommend fabrication' })).toBeDisabled();
    await expect(lookup).toContainText('A process is recommended after analysis');
    await lookup.getByRole('button', { name: 'Close lookup' }).click();

    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Study').click();
    const study = page.getByRole('region', { name: `Study of ${made}` });
    await study.getByRole('combobox', { name: /fixture face/i }).selectOption({ label: 'Left face' });
    await study.getByRole('button', { name: 'Add fixture' }).click();
    await study.getByRole('combobox', { name: /load face/i }).selectOption({ label: 'Right face' });
    await study.getByRole('textbox', { name: 'Size (N)' }).fill('12');
    await study.getByRole('button', { name: 'Add load' }).click();
    await study.getByRole('button', { name: 'Solve', exact: true }).click();
    await expect(study.getByRole('status')).toContainText('Solved.', { timeout: 90_000 });
    // Once it is analyzed, the study asks how it should be made.
    await expect(study.getByRole('region', { name: 'How should it be made?' })).toContainText('The process is not decided.');
    await openLookup();
    await search.fill('');

    // Every listed part has all five codes, X where nothing is known.
    await expect(table.getByRole('row', { name: new RegExp(`${part}.*(FDM|CNC|CAST)-`) }).first()).toBeVisible();
    const labels = await table.locator('tbody code').allTextContents();
    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) expect(label).toMatch(/^[A-Z0-9]+(-[A-Z0-9]+){4}$/);

    // A typed label reads back in words, and an unaccepted part is not called decided.
    await search.fill('CNC-AL6061-0-AN2-LM');
    await expect(lookup.getByRole('region', { name: 'Meaning of CNC-AL6061-0-AN2-LM' })).toContainText(/Anodize, Type II.*Laser mark/s);
    await expect(table.getByRole('row', { name: new RegExp(`^${made} CNC-AL6061-0-AN2-LM.*Suggested only`) })).toBeVisible();

    await table.getByRole('button', { name: made }).click();
    await lookup.getByRole('button', { name: 'Recommend fabrication' }).click();
    const queue = page.getByRole('complementary', { name: 'Proposals' });
    const accept = (title: string) => queue.getByRole('article', { name: title }).getByRole('button', { name: 'Accept', exact: true });
    // The finish follows from the process, so it waits for it.
    await expect(queue.getByRole('article', { name: 'Finish: Anodize, Type II' })).toContainText('Accept “Process: CNC milling” first.');
    await expect(queue.getByRole('article', { name: 'Finish: Anodize, Type II' })).toContainText(/MIL-A-8625.*Rule of thumb/s);
    for (const title of ['Process: CNC milling', 'No heat treatment', 'Finish: Anodize, Type II', 'Marking: Laser mark']) {
      await accept(title).click();
      await expect(queue.getByRole('article', { name: title })).toContainText('Accepted');
    }
    // What was decided stays without the study, which goes so that the report step, later in
    // this project, still reads designs with no solver results.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Study').click();
    await study.getByRole('button', { name: 'Delete study' }).click();
    await saveDocumentNamed(context, made);
    await page.reload();

    await openLookup();
    await search.fill(made);
    await expect(table.getByRole('row', { name: new RegExp(`^${made} CNC-AL6061-0-AN2-LM.*Decided`) })).toBeVisible();
    await table.getByRole('button', { name: made }).click();
    await expect(lookup).toContainText('Anodizing protects the aluminum from corrosion and scratches.');
    await expect(lookup.getByRole('link', { name: /MIL-A-8625/ })).toHaveAttribute('href', /^https:\/\//);
    await lookup.getByRole('button', { name: 'Close lookup' }).click();
    await expect(lookup).toHaveCount(0);
    await expect(opener).toBeFocused();

    // The accepted choices are decision records, and the report tells them.
    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Report').click();
    const report = page.getByRole('article', { name: /design rationale/i });
    await expect(report.getByRole('table', { name: 'Process labels of custom parts' })
      .getByRole('row', { name: new RegExp(`${made} CNC-AL6061-0-AN2-LM`) })).toContainText(/D\d/);
    await expect(report).toContainText('Recommended by MechaFlow and accepted by you');
    await page.getByRole('button', { name: 'Close report' }).click();

    // A drawing of the part carries the label in its title block.
    await documentCommand(page, '2D drawing').click();
    await expect(page.getByRole('img', { name: `2D drawing of ${made}` })).toContainText('CNC-AL6061-0-AN2-LM');
    for (const text of ['Anodize, Type II', 'No heat treatment']) await expect(page.getByRole('img', { name: `2D drawing of ${made}` })).toContainText(text);
    await page.getByRole('button', { name: 'Close drawing' }).click();
    await leaveWorkspace(context);
  },
});

/** Made-up shops: no business in the file exists. */
const syntheticShops = 'tests/fixtures/shops/synthetic-shops.json';

/** In the sourcing view, bring the made-up shops into the directory through its own dialog. */
export const importShops = async ({ page, expect }: StepContext): Promise<void> => {
  await page.getByRole('region', { name: 'Sourcing', exact: true }).getByRole('button', { name: 'Shop directory…' }).click();
  const directory = page.getByRole('dialog', { name: 'Shop directory' });
  await directory.getByLabel('Shop pack or CSV to import').setInputFiles(syntheticShops);
  // An earlier step of this session may have brought them in already.
  const replace = directory.getByRole('button', { name: 'Replace with the file’s' });
  const imported = directory.getByRole('status').filter({ hasText: /from synthetic-shops\.json/ });
  await expect(replace.or(imported)).toBeVisible();
  if (await replace.isVisible()) await replace.click();
  await expect(imported).toBeVisible();
  await directory.getByRole('button', { name: 'Close shop directory' }).click();
  await expect(directory).toHaveCount(0);
};

export const sourcing = (id: string, part: string): Step => ({
  id: `${id}.sourcing`,
  title: `Rank the shops that can make ${part}, apart from the standard parts to buy, and save a quote packet`,
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const name = `${part} plate`;
    await openWorkspace(context);
    await modelLink(context, { name, size: [90, 24, 16] });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'CNC milling' });
    await saveDocumentNamed(context, name);
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, `${part} sourcing`);
    await insertSaved(page, aluminumPart(name));
    await documentCommand(page, 'Standard parts').click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await insertFromLibrary(library, '608', /608ZZ/);
    await library.getByRole('button', { name: 'Close standard parts' }).click();
    await saveDocumentNamed(context, `${part} sourcing`);

    const open = documentCommand(page, 'Sourcing');
    await open.click();
    const view = page.getByRole('region', { name: 'Sourcing', exact: true });
    await importShops(context);
    const custom = view.getByRole('region', { name: /shops for custom parts/i });
    const standard = view.getByRole('region', { name: /standard parts/i });
    await expect(standard.getByRole('row', { name: /608ZZ/ })).toContainText('$');
    await expect(custom).not.toContainText('608ZZ');

    // Only the mill lists a milling machine; the print shops are set apart with why.
    const shops = custom.getByRole('list', { name: `Shops for ${name}` });
    await expect(shops.getByRole('listitem').first()).toContainText('Synthetic Mill Room');
    await expect(shops).not.toContainText('Synthetic Print Bench');
    await expect(custom).toContainText('2 shops cannot make it');
    await custom.getByRole('textbox', { name: 'Hours each, from' }).fill('0.5');
    await custom.getByRole('textbox', { name: 'Hours each, from' }).press('Enter');
    await expect(shops.getByRole('listitem').first()).toContainText(/about \$[\d,.]+ to \$[\d,.]+/);
    await expect(shops.getByRole('listitem').first()).toContainText('Dated 2026-06-01');
    await shops.getByRole('button', { name: `Choose Synthetic Mill Room (test data) for ${name}` }).click();
    await expect(shops.getByRole('button', { name: /^Chosen/ })).toHaveAttribute('aria-pressed', 'true');

    const download = page.waitForEvent('download');
    await custom.getByRole('button', { name: `Quote packet for ${name}` }).click();
    const file = outputPath(`${id}-quote.zip`);
    await (await download).saveAs(file);
    const packet = readFileSync(file);
    expect(packet.subarray(0, 4).toString('latin1')).toBe('PK\u0003\u0004');
    // Stored uncompressed, so the names and the request read straight from the file.
    for (const entry of ['README.txt', 'parts.csv', 'request.json', '-drawing.pdf', '-drawing.dxf', '.step']) expect(packet.toString('latin1')).toContain(entry);
    expect(packet.toString('latin1')).not.toContain('Synthetic Mill Room');

    // A lead time the mill cannot meet rules it out, and says so.
    const needed = view.getByRole('textbox', { name: 'Needed within, days' });
    await needed.fill('3');
    await needed.press('Enter');
    await expect(custom).toContainText('None of your shops can make 1 piece as asked.');
    await needed.fill('');
    await needed.press('Enter');
    await expect(shops.getByRole('listitem').first()).toContainText('Synthetic Mill Room');

    await view.getByRole('button', { name: 'Close sourcing' }).click();
    await expect(open).toBeFocused();
    await page.reload();
    await open.click();
    await expect(shops.getByRole('button', { name: /^Chosen/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(custom.getByRole('textbox', { name: 'Hours each, from' })).toHaveValue('0.5');
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await leaveWorkspace(context);
  },
});

/** Puts the project back to metric for the steps after it, and waits until that is what the project has kept:
 * leaving at once can take the page away before the choice is written, and the journey then reads in US units. */
const backToMetric = async ({ page, expect }: StepContext): Promise<void> => {
  const system = page.getByRole('combobox', { name: 'Unit system' });
  await system.selectOption({ label: 'Metric' });
  await expect(system).toHaveValue('metric');
  await page.reload();
  await expect(system).toHaveValue('metric');
};

const syntheticHardware = 'tests/fixtures/shops/synthetic-hardware-store.json';

/** The shop directory's own dialog, opened from the sourcing view, bringing in a made-up shop pack. */
const importShopPack = async ({ page, expect }: StepContext, file: string, from: string): Promise<void> => {
  await page.getByRole('region', { name: 'Sourcing', exact: true }).getByRole('button', { name: 'Shop directory…' }).click();
  const directory = page.getByRole('dialog', { name: 'Shop directory' });
  await directory.getByLabel('Shop pack or CSV to import').setInputFiles(file);
  const replace = directory.getByRole('button', { name: 'Replace with the file’s' });
  const imported = directory.getByRole('status').filter({ hasText: new RegExp(`from ${from}`) });
  await expect(replace.or(imported)).toBeVisible();
  if (await replace.isVisible()) await replace.click();
  await expect(imported).toBeVisible();
  await directory.getByRole('button', { name: 'Close shop directory' }).click();
  await expect(directory).toHaveCount(0);
};

export const shopMap = (id: string, part: string): Step => ({
  id: `${id}.shop-map`,
  title: `Find the nearest shop for ${part} on an offline map, with phone and email in view, pick up or deliver, and distances in miles under US units`,
  run: async (context) => {
    const { page, expect } = context;
    // Everything the page asks for from outside this computer while it finds shops.
    const outside: string[] = [];
    const watch = (request: { url: () => string }) => {
      const { protocol, hostname } = new URL(request.url());
      if (/^https?:$/.test(protocol) && !['127.0.0.1', 'localhost'].includes(hostname)) outside.push(request.url());
    };
    page.on('request', watch);
    // The browser's own permission, given for this test only: the device is asked once, on a click.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write', 'geolocation']);
    await page.context().setGeolocation({ latitude: 40.0151, longitude: -105.2699 });

    const name = `${part} bracket`;
    await openWorkspace(context);
    await modelLink(context, { name, size: [60, 20, 10] });
    await saveDocumentNamed(context, name);
    const open = documentCommand(page, 'Sourcing');
    await open.click();
    const view = page.getByRole('region', { name: 'Sourcing', exact: true });
    await importShops(context);
    await importShopPack(context, syntheticHardware, 'synthetic-hardware-store\\.json');

    // Nothing is placed until the user says where they are.
    await expect(view.getByText('Set your location to see shops by distance and direction.')).toBeVisible();
    await view.getByRole('button', { name: 'Use my location' }).click();
    await expect(view.getByRole('textbox', { name: 'Your location' })).toHaveValue('40.015, -105.27');
    await expect(view.getByText(/kept in your workspace folder and in no export/)).toBeVisible();
    const key = view.getByRole('list', { name: 'Shops on the map' });
    await expect(key.getByRole('listitem')).toHaveCount(3);
    await expect(key.getByRole('listitem').first()).toContainText('Synthetic Hardware Counter');
    await expect(key.getByRole('listitem').nth(1)).toContainText(/Print Bench.*23 km E/);
    await expect(view.getByRole('img', { name: /Map of 3 shops by distance and direction from you, north up/ })).toBeVisible();
    // The shop with no place listed is set apart, not pinned.
    const apart = view.getByRole('heading', { name: 'Not on the map: no place listed' }).locator('..');
    await expect(apart).toContainText('Synthetic Unstated Works');

    // Phone and email are on the card, not in a fold, and can be called, written to and copied.
    const ranked = view.getByRole('list', { name: /shops ranked/i });
    const print = ranked.getByRole('listitem').filter({ hasText: 'Synthetic Print Bench' });
    await expect(print.getByRole('link', { name: 'Call +1 555 0100' })).toHaveAttribute('href', 'tel:+15550100');
    await expect(print.getByRole('link', { name: 'Email quotes@print.example.invalid' })).toHaveAttribute('href', 'mailto:quotes@print.example.invalid');
    await print.getByRole('button', { name: /Copy phone number of/ }).click();
    await expect(print.getByRole('status')).toContainText('Copied phone number of Synthetic Print Bench');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('+1 555 0100');

    // A hardware store and a fabrication shop are told apart and filtered.
    await expect(ranked.getByRole('listitem').filter({ hasText: 'Synthetic Hardware Counter' })).toContainText('Hardware store');
    await view.getByRole('radio', { name: 'Hardware stores' }).check();
    await expect(ranked.getByRole('listitem')).toHaveCount(1);
    await expect(key.getByRole('listitem')).toHaveCount(1);
    await view.getByRole('radio', { name: 'All' }).check();

    // Picking up leaves out the delivery charge and the days in transit, and marks a shop that will not hand it over.
    await expect(print).toContainText('Lead time, delivered');
    await view.getByRole('radio', { name: 'Pick up' }).check();
    await expect(print).toContainText('Lead time, picked up');
    await expect(print.getByText('yes, Weekdays 9 to 17')).toBeVisible();
    await expect(ranked.getByRole('listitem').filter({ hasText: 'Synthetic Mill Room' })).toContainText('No pickup');
    await view.getByRole('radio', { name: 'Deliver' }).check();

    // Under US customary the same distances read in miles.
    await view.getByRole('button', { name: 'Close sourcing' }).click();
    await page.getByRole('combobox', { name: 'Unit system' }).selectOption({ label: 'US customary' });
    await open.click();
    await expect(key.getByRole('listitem').nth(1)).toContainText(/Print Bench.*14 mi E/);
    await expect(key).not.toContainText(/\bkm\b/);
    await expect(view.getByRole('radio', { name: 'Deliver' })).toBeChecked();

    expect(outside, 'finding shops must not reach outside this computer').toEqual([]);
    page.off('request', watch);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await backToMetric(context);
    await leaveWorkspace(context);
  },
});

/** What the network stub for the store lookup answers: made-up stores, nothing real. */
const nearbyAnswers: Record<string, unknown[]> = {
  '[shop=hardware]': [
    { osm_type: 'node', osm_id: 9100001, category: 'shop', type: 'hardware', lat: '40.0153', lon: '-105.2701', name: 'Stubbed Hardware Counter (test data)', address: { house_number: '1', road: 'Test Street', city: 'Testville' }, extratags: { phone: '+1 555 0177', opening_hours: 'Mo-Fr 08:00-17:00' } },
    { osm_type: 'way', osm_id: 9100002, category: 'shop', type: 'hardware', lat: '40.0600', lon: '-105.3000', name: 'Stubbed Far Hardware (test data)', address: { city: 'Testville' }, extratags: null },
  ],
  '[shop=doityourself]': [],
  '[shop=trade]': [
    { osm_type: 'node', osm_id: 9100003, category: 'shop', type: 'trade', lat: '40.0200', lon: '-105.2800', name: 'Stubbed Bearing Supply (test data)', address: {}, extratags: { phone: '+1 555 0178', email: 'sales@stub.example.invalid' } },
  ],
  '[shop=electronics]': [
    { osm_type: 'node', osm_id: 9100004, category: 'shop', type: 'electronics', lat: '40.0180', lon: '-105.2750', name: 'Stubbed Electronics Supply (test data)', address: { road: 'Test Avenue', city: 'Testville' }, extratags: { phone: '+1 555 0179', opening_hours: 'Mo-Sa 10:00-18:00' } },
  ],
  '[shop=electrical]': [
    { osm_type: 'node', osm_id: 9100005, category: 'shop', type: 'electrical', lat: '40.0250', lon: '-105.2900', name: 'Stubbed Electrical Counter (test data)', address: {}, extratags: { phone: '+1 555 0180' } },
  ],
};

export const nearbyStores = (id: string, part: string): Step => ({
  id: `${id}.nearby-stores`,
  title: `Find nearby stores for ${part}'s bearing: off until turned on, it sends only a rounded location, and what it finds is marked unverified`,
  run: async (context) => {
    const { page, expect, outputPath } = context;
    // The service is stubbed: this proves what the page sends, and never contacts it.
    const asked: { url: string; method: string; headers: Record<string, string> }[] = [];
    const preflights: string[] = [];
    await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
      const request = route.request();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'user-agent', 'access-control-allow-methods': 'GET,OPTIONS' };
      if (request.method() === 'OPTIONS') { preflights.push(request.url()); await route.fulfill({ status: 204, headers: cors }); return; }
      asked.push({ url: request.url(), method: request.method(), headers: request.headers() });
      const tag = decodeURIComponent(new URL(request.url()).searchParams.get('q') ?? '');
      await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(nearbyAnswers[tag] ?? []) });
    });
    const name = `${part} bearing rig`;
    await openWorkspace(context);
    await modelLink(context, { name: `${part} bearing plate`, size: [60, 20, 10] });
    await saveDocumentNamed(context, `${part} bearing plate`);
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, name);
    await documentCommand(page, 'Standard parts').click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await insertFromLibrary(library, '608', /608ZZ/);
    await library.getByRole('button', { name: 'Close standard parts' }).click();
    await saveDocumentNamed(context, name);

    const open = documentCommand(page, 'Sourcing');
    await open.click();
    const view = page.getByRole('region', { name: 'Sourcing', exact: true });
    await view.getByRole('textbox', { name: 'Your location' }).fill('40.0151, -105.2699');
    await view.getByRole('button', { name: 'Set' }).click();

    // Off by default: it says so, the button is dead, and nothing has been asked.
    const panel = view.getByRole('region', { name: 'Find nearby stores online' });
    const toggle = panel.getByRole('switch', { name: 'Allow looking up stores online' });
    await expect(toggle).not.toBeChecked();
    await expect(panel).toContainText('Off. Nothing is sent');
    await expect(panel.getByRole('button', { name: 'Find nearby stores' })).toBeDisabled();
    expect(asked, 'nothing is asked while the lookup is off').toEqual([]);

    // Before it is turned on, it says what is sent and to whom, and shows the rounded location.
    const sends = panel.getByRole('group', { name: 'What is sent' });
    await expect(sends).toContainText('nominatim.openstreetmap.org, run by the OpenStreetMap Foundation');
    await expect(sends).toContainText('Your exact location, your designs and parts, your shops, your name or any account');
    await expect(panel).toContainText('Your location is sent as 40.0, -105.3, not as 40.0151, -105.2699');
    await panel.getByText('The requests, exactly').click();
    await expect(panel.getByLabel('The requests that would be made')).toContainText('shop%3Dhardware');

    // The standard part says where it may be bought, never what is in stock.
    const buy = view.getByRole('region', { name: 'Where to buy', exact: true });
    const bearings = buy.getByRole('article', { name: 'Where to buy bearings' });
    await expect(bearings).toContainText('May be sold at trade suppliers and hardware stores.');
    // Earlier steps may have left their made-up stores here; none of them came from the service.
    await expect(bearings).not.toContainText('Stubbed');
    await expect(bearings).not.toContainText('Unverified');

    // The choice is written to the workspace folder before the switch shows it.
    await toggle.click();
    await expect(toggle).toBeChecked();
    expect(asked, 'turning it on asks nothing').toEqual([]);
    await panel.getByRole('button', { name: 'Find nearby stores' }).click();
    await expect(panel.getByRole('status').filter({ hasText: 'Added 5 stores' })).toContainText('They are marked unverified');

    // Five searches, one place only: the rounded point, as plain requests with no cookie, account or body.
    expect(asked).toHaveLength(5);
    expect(preflights, 'a plain request needs no permission asked first').toEqual([]);
    for (const request of asked) {
      expect(request.method).toBe('GET');
      expect(Object.keys(request.headers).filter(name => /^(cookie|authorization|x-)/i.test(name))).toEqual([]);
      expect(decodeURIComponent(request.url)).not.toMatch(/40\.0151|105\.2699|40\.015\b|105\.27\b/);
      expect(new URL(request.url).searchParams.get('viewbox')).toMatch(/^-105\.4\d*,40\.15,-105\.1\d*,39\.85$/);
    }

    // The nearest store is listed first for the bearing, unverified, with its source and day, and its phone to call.
    const stores = bearings.getByRole('list', { name: 'Nearest stores for bearings' });
    await expect(stores.getByRole('listitem').first()).toContainText('Stubbed Hardware Counter (test data)');
    await expect(stores.getByRole('listitem').first()).toContainText('Unverified');
    await expect(stores.getByRole('listitem').first()).toContainText('Call to confirm it exists, its hours and what it stocks.');
    await expect(stores.getByRole('listitem').first().getByRole('link', { name: 'Call +1 555 0177' })).toHaveAttribute('href', 'tel:+15550177');
    await expect(stores.getByRole('listitem').filter({ hasText: 'Stubbed Bearing Supply' })).toContainText('Trade supplier');
    // The two new kinds of store are searched for too, and what they find is kept as that kind, unverified. No real request was made.
    expect(asked.map(request => decodeURIComponent(new URL(request.url).searchParams.get('q') ?? '')).sort())
      .toEqual(['[shop=doityourself]', '[shop=electrical]', '[shop=electronics]', '[shop=hardware]', '[shop=trade]']);
    await expect(buy).not.toContainText(/in stock\b(?! or)|available now/i);

    // Asking again the same day asks nothing more.
    await panel.getByRole('button', { name: 'Find nearby stores' }).click();
    await expect(panel).toContainText('You already searched this area');
    expect(asked).toHaveLength(5);

    // They are kept in the workspace folder, so they and the choice are there after a reload.
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await page.reload();
    await open.click();
    await expect(panel.getByRole('switch', { name: 'Allow looking up stores online' })).toBeChecked();
    await expect(bearings.getByRole('list', { name: 'Nearest stores for bearings' }).getByRole('listitem').first()).toContainText('Stubbed Hardware Counter (test data)');

    // A shop pack carries each source and the licence, and still not the user's location.
    await view.getByRole('button', { name: 'Shop directory…' }).click();
    const directory = page.getByRole('dialog', { name: 'Shop directory' });
    await expect(directory.getByRole('list', { name: 'Shops' })).toContainText('Unverified, from OpenStreetMap');
    const download = page.waitForEvent('download');
    await directory.getByRole('button', { name: 'Export JSON' }).click();
    const file = outputPath(`${id}-shop-pack.json`);
    await (await download).saveAs(file);
    const pack = readFileSync(file, 'utf8');
    expect(pack).toContain('© OpenStreetMap contributors');
    expect(pack).toContain('"reference": "node/9100001"');
    expect(pack).toContain('"kind": "electronics"');
    expect(pack).toContain('"tag": "shop=electrical"');
    expect(pack).not.toMatch(/40\.0151|105\.2699/);
    await directory.getByRole('button', { name: 'Close shop directory' }).click();
    await expect(directory).toHaveCount(0);

    // Put it back as found: the stores nobody checked go, and the lookup is off again.
    await panel.getByRole('button', { name: /Remove 5 unverified stores/ }).click();
    await panel.getByRole('button', { name: 'Remove 5 unverified stores' }).click();
    await expect(panel).toContainText('Removed 5 unverified stores.');
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(panel.getByRole('button', { name: 'Find nearby stores' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await page.unroute('https://nominatim.openstreetmap.org/**');
    await leaveWorkspace(context);
  },
});

const syntheticElectronics = 'tests/fixtures/shops/synthetic-electronics-suppliers.json';

/** Where to buy electronics: the controller, the drivers, the supply and the wire and connectors of the wiring name the stores that may sell them,
 * and the made-up electronics and electrical suppliers show with contacts and how an order reaches you. Nothing leaves this computer. */
export const electronicsShops = (id: string): Step => ({
  id: `${id}.electronics-shops`,
  title: 'Where to buy names electronics and electrical suppliers for the controller, drivers, supply, wire and connectors, with their contacts and pick up or delivery; Materials lists the wire and connectors',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const outside: string[] = [];
    const watch = (request: { url: () => string }) => {
      const { protocol, hostname } = new URL(request.url());
      if (/^https?:$/.test(protocol) && !['127.0.0.1', 'localhost'].includes(hostname)) outside.push(request.url());
    };
    page.on('request', watch);
    const board = `${id} buy board`, drive = `${id} buy drive`, name = `${id} buy electronics`;
    await openWorkspace(context);
    await modelLink(context, { name: board, size: [60, 40, 12] });
    await addConnector(context, board, 'Controller motor output');
    await modelLink(context, { name: drive, size: [42, 42, 30] });
    await addConnector(context, drive, 'Servo or motor with driver');
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, name);
    await insertSaved(page, aluminumPart(board));
    await insertSaved(page, aluminumPart(drive), 80);
    const wiring = await openWiring(context);
    await wiring.getByRole('button', { name: 'Connect 3 pins' }).click();
    await expect(wiring.getByRole('table', { name: /nets/i }).getByRole('row', { name: /power/i })).toBeVisible();
    await wiring.getByRole('button', { name: 'Close wiring' }).click();

    // Electronics from the library join the design: a controller, a driver and a supply.
    await documentCommand(page, 'Standard parts').click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    // On past the two saved parts along X, each clear of the last.
    await insertFromLibrary(library, 'arduino', /Arduino Uno/, 171.3);
    await insertFromLibrary(library, 'driver', /A4988/, 228.2);
    await insertFromLibrary(library, 'power supply', /LRS-150-24/, 330.3);

    // Materials lists them, then the wire by gauge and colour with its cut length, and the connectors, from the wiring.
    await library.getByRole('button', { name: 'Materials', exact: true }).click();
    const bill = library.getByRole('table', { name: new RegExp(`Bill of materials of ${name}`) });
    await expect(bill).toContainText('Arduino Uno');
    await expect(bill).toContainText('A4988');
    await expect(bill).toContainText('Wire and connectors');
    await expect(bill.getByRole('row').filter({ hasText: /\d+ AWG \w+ wire/ }).first()).toContainText(/cut length/);
    // The wire's quantity is a length with its unit as visible text, so it is never read as a count of pieces.
    await expect(bill.getByRole('row').filter({ hasText: /\d+ AWG \w+ wire/ }).first().getByRole('cell').first()).toHaveText(/^[\d.,]+ ?(mm|cm|m|in|ft|″|′)/);
    await expect(bill.getByRole('row').filter({ hasText: /, 3 pins/ }).first()).toContainText('Not priced');
    await expect(library).toContainText('Wire is by cut length: buy a little more.');
    const csv = page.waitForEvent('download');
    await library.getByRole('button', { name: 'Download CSV' }).click();
    const file = outputPath(`${id}-materials.csv`);
    await (await csv).saveAs(file);
    const sheet = readFileSync(file, 'utf8');
    expect(sheet).toMatch(/,Harness connector,harness,/);
    expect(sheet).toMatch(/^Quantity,Unit,Name,/);
    expect(sheet).toMatch(/,m,[^,\r\n]*wire,"Harness wire, cut length",harness,/m);
    expect(sheet).toMatch(/,pcs,[^\r\n]*,Harness connector,harness,/);
    await library.getByRole('button', { name: 'Close standard parts' }).click();
    await saveDocumentNamed(context, name);

    const open = documentCommand(page, 'Sourcing');
    await open.click();
    const view = page.getByRole('region', { name: 'Sourcing', exact: true });
    await importShopPack(context, syntheticElectronics, 'synthetic-electronics-suppliers\\.json');
    // An earlier step may have said where you are already: it is kept in the workspace folder.
    const where = view.getByRole('textbox', { name: 'Your location' });
    if (!(await where.inputValue())) {
      await where.fill('40.0151, -105.2699');
      await view.getByRole('button', { name: 'Set' }).click();
    }
    await expect(view.getByRole('list', { name: 'Shops on the map' }).getByRole('listitem').first()).toContainText('Synthetic Board and Driver Supply');

    // The kinds of store, from the parts and the wiring, and the stores of those kinds you keep.
    const buy = view.getByRole('region', { name: 'Where to buy', exact: true });
    const group = (label: string) => buy.getByRole('article', { name: `Where to buy ${label}` });
    await expect(group('controller boards')).toContainText('May be sold at electronics suppliers.');
    await expect(group('stepper drivers')).toContainText('May be sold at electronics suppliers.');
    await expect(group('power supplies')).toContainText('May be sold at electronics suppliers and electrical suppliers.');
    await expect(group('wire')).toContainText('May be sold at electronics suppliers, electrical suppliers and hardware stores.');
    await expect(group('wire')).toContainText(/cut length/);
    await expect(group('wire').getByRole('list', { name: 'Wire to buy' }).getByRole('listitem').first()).toContainText(/\d+ AWG \w+ wire: /);
    await expect(group('connectors').getByRole('list', { name: 'Connectors to buy' })).toContainText(/, 3 pins: 2 pieces/);
    const supply = group('power supplies').getByRole('list', { name: 'Nearest stores for power supplies' });
    await expect(supply.getByRole('listitem').first()).toContainText('Synthetic Board and Driver Supply (test data)');
    await expect(supply.getByRole('listitem').first()).toContainText('Electronics supplier');
    await expect(supply.getByRole('listitem').first().getByRole('link', { name: 'Call +1 555 0103' })).toHaveAttribute('href', 'tel:+15550103');
    await expect(supply.getByRole('listitem').nth(1)).toContainText('Synthetic Switch and Fuse Counter (test data)');
    await expect(buy).not.toContainText(/in stock\b(?! or)|available now/i);

    // Ranked with how an order reaches you: the electronics supplier offers pickup and delivery, the electrical one only delivery.
    const ranked = view.getByRole('list', { name: /shops ranked/i });
    const electronics = ranked.getByRole('listitem').filter({ hasText: 'Synthetic Board and Driver Supply' });
    await expect(electronics).toContainText('Electronics supplier');
    await expect(electronics.getByRole('link', { name: 'Email orders@boards.example.invalid' })).toHaveAttribute('href', 'mailto:orders@boards.example.invalid');
    await expect(electronics.getByText('yes, Weekdays 10 to 17')).toBeVisible();
    await expect(electronics).toContainText('Sold over the counter, not matched to your custom parts');
    await expect(ranked.getByRole('listitem').filter({ hasText: 'Synthetic Switch and Fuse Counter' })).toContainText('Electrical supplier');
    await view.getByRole('radio', { name: 'Electronics suppliers' }).check();
    await expect(ranked.getByRole('listitem')).toHaveCount(1);
    await view.getByRole('radio', { name: 'All' }).check();

    expect(outside, 'finding where to buy must not reach outside this computer').toEqual([]);
    page.off('request', watch);
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await leaveWorkspace(context);
  },
});

/** The budget is Not checked until a rate is entered for its currency, then Pass or Fail from the list prices, labelled. */
export const budgetRate = (id: string): Step => ({
  id: `${id}.budget`,
  title: 'A budget in euros reads Not checked until a rate is entered once for the project, then Pass or Fail from the list prices, labelled as an estimate',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const trigger = page.getByRole('button', { name: /^Switch project/ });
    const menu = page.getByRole('menu', { name: 'Projects' });
    const first = (await trigger.getAttribute('aria-label'))!.replace('Switch project, ', '');
    await trigger.click();
    await menu.getByRole('menuitem', { name: 'New project…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByRole('textbox', { name: 'Project name' }).fill(`${id} budget`);
    await dialog.getByRole('textbox', { name: 'Project purpose' }).fill('A bearing rig for a classroom with a budget of 5 EUR');
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(trigger).toContainText(`${id} budget`);
    const queue = page.getByRole('region', { name: 'Project charter' });
    await queue.getByRole('article', { name: 'Budget: 5 EUR', exact: true }).getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(page.getByText('Accepted Budget: 5 EUR.').first()).toBeVisible();

    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, `${id} budget rig`);
    await documentCommand(page, 'Standard parts').click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await insertFromLibrary(library, '608', /608ZZ/);
    await library.getByRole('button', { name: 'Close standard parts' }).click();
    await saveDocumentNamed(context, `${id} budget rig`);

    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const row = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Parts at list prices against the budget' }) });
    const need = checks.getByRole('list', { name: 'Needs' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Budget', exact: true }) });
    const form = checks.getByRole('form', { name: 'Budget rate' });

    // No rate: not checked, never Pass, and it says where to enter one.
    await expect(row).toContainText('Not checked');
    await expect(row).toContainText('Nothing converts between them until you say what 1 EUR is in dollars');
    await expect(need).toContainText('Not checked');
    await expect(form).toContainText('There is no built-in rate');
    const field = form.getByRole('textbox', { name: '1 EUR is how many US dollars' });
    await field.fill('0');
    await form.getByRole('button', { name: 'Set' }).click();
    await expect(form.getByRole('alert')).toContainText('Enter what 1 EUR is in US dollars');
    await expect(row).toContainText('Not checked');

    // A rate of 1 makes the budget $5.00 and it passes; 0.25 makes it $1.25, under the $1.74 bearing, and it fails. The figures say what they rest on.
    await field.fill('1');
    await form.getByRole('button', { name: 'Set' }).click();
    await expect(row).toContainText('Pass');
    await expect(row).toContainText('$1.74 at list prices, within the budget of $5.00 (5 EUR)');
    // The rig has no plan, and its one bearing is priced, so nothing placed or planned is missing from the total; the row says what is still left out.
    await expect(row).toContainText('every placed standard part is placed and priced');
    await expect(row).toContainText(/Not in it:.*shipping and tax/);
    await expect(row).not.toContainText(/a floor/);
    await expect(need).toContainText('Pass');
    await row.getByText('How it was worked out').click();
    await expect(row).toContainText('1 EUR = 1 US dollars');
    await expect(row).toContainText('an estimate from list prices, not a quote');
    await field.fill('0.25');
    await form.getByRole('button', { name: 'Set' }).click();
    await expect(row).toContainText('Fail');
    await expect(row).toContainText('already over the budget of $1.25 (5 EUR)');
    await expect(need).toContainText('Fail');

    // The rate is kept in the project.
    await page.reload();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(checks.getByRole('form', { name: 'Budget rate' }).getByRole('textbox')).toHaveValue('0.25');
    await checks.getByRole('form', { name: 'Budget rate' }).getByRole('button', { name: 'Clear' }).click();
    await expect(row).toContainText('Not checked');

    await trigger.click();
    await menu.getByRole('menuitem', { name: first }).click();
    await expect(trigger).toContainText(first);
    await leaveWorkspace(context);
  },
});

export const rationaleReport = (id: string, part: string): Step => ({
  id: `${id}.rationale-report`,
  title: `Record why ${part}'s material was chosen and export the design-rationale report`,
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const blank = `${part} spar`;
    await openWorkspace(context);
    await modelLink(context, { name: blank, size: [200, 24, 16] });
    await page.getByRole('button', { name: 'New design…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New design' });
    await stateSentence(dialog, 'A robot arm, 5 lb payload, 0.5 m reach', 'Continue');
    await dialog.getByRole('radio', { name: /industrial/i }).check();
    await dialog.getByRole('button', { name: 'Create blank design' }).click();
    const rig = `${part} decision rig`;
    await nameDocument(context, rig);
    await insertSaved(page, aluminumPart(blank));
    await (await component(page, blank)).click();

    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Decisions').click();
    const panel = page.getByRole('region', { name: `Decisions for ${blank}` });
    await panel.getByRole('button', { name: 'Compare materials' }).click();
    await panel.getByRole('checkbox', { name: /Aluminum 6061-T6\s*CNC/ }).check();
    await panel.getByRole('checkbox', { name: /PETG.*\s*FDM/ }).check();
    const aluminum = panel.getByRole('group', { name: /^Aluminum 6061-T6, CNC/ });
    const petg = panel.getByRole('group', { name: /^Generic PETG.*, FDM/ });
    // Each figure says it is an estimate: nothing has been solved.
    await expect(aluminum).toContainText(/Mass\s*[\d.]+ g\s*Estimate/);
    await expect(petg).toContainText(/Mass\s*[\d.]+ g\s*Estimate/);
    await aluminum.getByRole('radio', { name: 'Choose this' }).check();
    await panel.getByRole('textbox', { name: 'Why this choice' }).fill('Stiff enough at this reach.');
    // A rejected option needs its reason before anything is recorded.
    await panel.getByRole('button', { name: 'Record decision' }).click();
    await expect(panel.getByRole('alert')).toContainText('Say why not Generic PETG');
    await panel.getByRole('textbox', { name: /^Why not Generic PETG/ }).fill('Too flexible for the payload.');
    await panel.getByRole('checkbox', { name: new RegExp(`^Payload: 5 lb\\s*${rig}`) }).check();
    await panel.getByRole('button', { name: 'Record decision' }).click();
    await expect(panel.getByRole('list', { name: 'Recorded decisions' })).toContainText('Aluminum 6061-T6, CNC machining');
    await documentCommand(page, 'Save').click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await page.reload();

    await ribbonTab(page, 'Analyze');
    await documentCommand(page, 'Report').click();
    const report = page.getByRole('article', { name: /design rationale/i });
    await expect(report).toContainText(/options considered/i);
    await expect(report).toContainText(part);
    await expect(report).toContainText('Rejected: Too flexible for the payload.');
    await expect(report).toContainText('No solver has run');
    await expect(report.getByRole('table', { name: 'Requirements and what addresses them' })
      .getByRole('row').filter({ hasText: 'Payload' }).filter({ hasText: 'Decision recorded' })).not.toHaveCount(0);
    await expect(report.getByRole('heading', { name: 'Standards compliance matrix' })).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Markdown' }).click();
    const file = outputPath(`${id}-design-rationale.md`);
    await (await download).saveAs(file);
    expect(readFileSync(file, 'utf8')).toContain('## Standards compliance matrix');
    await page.getByRole('button', { name: 'Close report' }).click();
    await expect(report).toHaveCount(0);
    await expect(documentCommand(page, 'Report')).toBeFocused();
    await leaveWorkspace(context);
  },
});

export const sharedLibrary = (id: string): Step => ({
  id: `${id}.shared-library`,
  title: 'Standard parts come from one library shared by all projects',
  run: async (context) => {
    const { page, expect } = context;
    await page.goto(cockpitPath);
    await expect(canvas(page)).toBeVisible();
    const open = async () => {
      await page.getByRole('button', { name: /standard parts library/i }).click();
      const library = page.getByRole('region', { name: /shared standard library/i });
      await expect(library).toBeVisible();
      return library;
    };
    const first = await open();
    await expect(first).toContainText(/read-only/i);
    await first.getByRole('searchbox', { name: 'Search the shared library' }).fill('M5 × 16 socket');
    await expect(first.getByRole('list', { name: 'Standard parts' })).toContainText('M5 × 16 socket head cap screw');
    const total = await first.getByText(/read-only copy of \d+ parts/).innerText();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    // Another project draws from the same library, not a copy of its own.
    const switcher = page.getByRole('button', { name: /^Switch project, / });
    const before = (await switcher.getAttribute('aria-label'))!.replace('Switch project, ', '');
    await switcher.click();
    await page.getByRole('menuitem', { name: 'New project…' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByRole('textbox', { name: 'Project name' }).fill('Library check');
    await dialog.getByRole('textbox', { name: 'Project purpose' }).fill('A second project that uses the shared library');
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('button', { name: 'Switch project, Library check' })).toBeVisible();
    const second = await open();
    await expect(second.getByText(/read-only copy of \d+ parts/)).toHaveText(total);
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await page.getByRole('button', { name: 'Switch project, Library check' }).click();
    await page.getByRole('menuitem', { name: before, exact: true }).click();
    await expect(page.getByRole('button', { name: `Switch project, ${before}` })).toBeVisible();
  },
});

/** A stepper driver, the motor wired to its coil pins and the supply wired to its motor supply pin: the motor's current per phase is held against what the
 * driver gives bare and with the cooling the user says it has, and the supply's voltage against the driver's range. */
export const driverCheck = (id: string): Step => ({
  id: `${id}.driver-check`,
  title: 'A driver wired to a 2 A motor and a 24 V supply fails as needing cooling, passes once a heat sink is said to be fitted, and a supply outside its range fails, each with its working and sources',
  run: async (context) => {
    const { page, expect } = context;
    const name = `${id} driver rig`;
    await openWorkspace(context);
    await documentCommand(page, 'New assembly').click();
    await nameDocument(context, name);
    await documentCommand(page, 'Standard parts').click();
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await insertFromLibrary(library, 'DRV8825', /DRV8825/);
    await insertFromLibrary(library, 'NEMA 17', /NEMA 17/, 43.75);
    await insertFromLibrary(library, 'power supply', /LRS-150-24/, 159.4);
    await insertFromLibrary(library, 'step-down', /D36V50F6/, 266.6);
    await library.getByRole('button', { name: 'Close standard parts' }).click();
    await ribbonTab(page, 'Assembly');

    const driver = 'DRV8825 stepper driver carrier (Pololu 2133) · Motor and supply side';
    const wiring = await openWiring(context);
    const connect = wiring.getByRole('form', { name: 'Connect pins' });
    // The motor's four leads to the driver's four coil pins.
    await connect.getByRole('combobox', { name: 'From' }).selectOption({ label: driver });
    await connect.getByRole('combobox', { name: 'To' }).selectOption({ label: 'NEMA 17 stepper motor, 0.59 N·m (17HS19-2004S1) · Motor leads' });
    for (const [pin, lead] of [['A1', 'A+'], ['A2', 'A-'], ['B1', 'B+'], ['B2', 'B-']]) await connect.getByRole('combobox', { name: `Pin for ${pin}` }).selectOption(lead);
    await connect.getByRole('button', { name: 'Connect 4 pins' }).click();
    // The motor supply pin to the supply's +V.
    await connect.getByRole('combobox', { name: 'To' }).selectOption({ label: '24 V 6.5 A switching power supply (Mean Well LRS-150-24) · Terminal strip' });
    await connect.getByRole('combobox', { name: 'Pin for VMOT' }).selectOption('+V');
    await connect.getByRole('button', { name: 'Connect 1 pin' }).click();
    await wiring.getByRole('button', { name: 'Close wiring' }).click();
    await saveDocumentNamed(context, name);

    // The Check view of the driver: nothing is stated about cooling, so it is the bare board, and 2 A is over the 1.5 A it gives.
    await documentCommand(page, 'Standard parts').click();
    await library.getByRole('button', { name: 'Check', exact: true }).click();
    await library.getByRole('list', { name: 'Standard parts in this assembly' }).getByRole('button', { name: /^DRV8825/ }).click();
    const section = library.getByRole('region', { name: /^What cools DRV8825/ });
    const result = section.getByRole('status', { name: /^Driver check for/ });
    const cooling = section.getByRole('combobox', { name: 'Cooling' });
    await expect(cooling).toHaveValue('');
    await expect(result).toContainText('Fail');
    await expect(result).toContainText('rated 2 A per phase and DRV8825 stepper driver carrier (Pololu 2133) gives 1.5 A on the bare board: it needs cooling');
    await expect(result).toContainText('With a heat sink or fan the maker gives up to 2.2 A');
    await expect(result).toContainText('Fit a heat sink or fan');
    // It is reachable by keyboard and changes at once.
    await cooling.focus();
    await cooling.selectOption('extra');
    await expect(result).toContainText('Pass');
    await expect(result).toContainText('with the cooling you stated');
    await library.getByRole('button', { name: 'Close standard parts' }).click();

    // The Checks panel says the same, with the working and where each figure comes from.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const row = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: /motor current and supply voltage/ }) });
    await expect(row).toContainText('Pass');
    await row.getByText('How it was worked out').click();
    await expect(row).toContainText('does not check that a heat sink or fan is big enough');
    await expect(row).toContainText('Source:');
    await expect(row.getByText(/pololu\.com\/product\/2133\/specs/).first()).toBeVisible();
    await expect(row).toContainText('not a thermal or electrical simulation');

    // A supply the driver cannot take fails, whatever the cooling: the converter gives 6 V and the driver's motor supply starts at 8.2 V.
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Wiring').click();
    const again = page.getByRole('complementary', { name: 'Wiring' });
    const nets = again.getByRole('table', { name: /nets/i });
    await nets.getByRole('button', { name: /^Remove net VMOT/ }).click();
    const form = again.getByRole('form', { name: 'Connect pins' });
    await form.getByRole('combobox', { name: 'From' }).selectOption({ label: driver });
    await form.getByRole('combobox', { name: 'To' }).selectOption({ label: '6 V 5.5 A step-down DC-DC converter (Pololu D36V50F6) · Input, output and control pads' });
    await form.getByRole('combobox', { name: 'Pin for VMOT' }).selectOption('VOUT');
    await form.getByRole('button', { name: 'Connect 1 pin' }).click();
    await again.getByRole('button', { name: 'Close wiring' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(row).toContainText('Fail');
    await expect(row).toContainText("gives 6 V and DRV8825 stepper driver carrier (Pololu 2133)'s motor supply takes 8.2 V to 45 V: too low for the board to run");
    await saveDocumentNamed(context, name);
    await leaveWorkspace(context);
  },
});

/** The stop check is advisory: an arm wired with no stop reads "No stop in the power path" and its Show me opens the Emergency stops;
 * the same arm with a normally closed stop in series with the relay reads present; neither says safe or certified. */
export const stopCheck = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.stop-check`,
  title: 'An arm wired with no stop reads "No stop in the power path" and shows the emergency stops to add, a normally closed stop in series with the relay reads present, and neither says safe or certified',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const design = await breakDown(context, sentence, kind);
    for (const { node, option } of [...electronicsLayout.filter(item => item.node !== 'Emergency stop'), ...armMoving]) await chooseForNode(context, node, option);

    const wireTheArm = async () => {
      await ribbonTab(page, 'Assembly');
      const panel = await openWiring(context);
      await panel.getByRole('region', { name: /The arm.s wiring/ }).getByRole('button', { name: 'Wire the arm' }).click();
      await panel.getByRole('button', { name: 'Close wiring' }).click();
    };
    const stopRow = async () => {
      await ribbonTab(page, 'Analyze');
      await page.getByRole('button', { name: /^Checks/ }).click();
      const checks = page.getByRole('region', { name: 'Checks', exact: true });
      return { checks, row: checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Stop in the motor power path (advisory)' }) }) };
    };
    /** The row says nothing is safe or certified: only the standards' own titles and "does not certify" use those words. */
    const neverClaims = async (text: string) => {
      expect(text.replaceAll('Safety of machinery', '').replaceAll('does not certify', '')).not.toMatch(/\bsafe|certif|complian|approved|guarantee/i);
    };

    // Wired with no stop in the design: absent, said plainly, with what to add.
    await wireTheArm();
    const first = await stopRow();
    await expect(first.row).toContainText('Fail');
    await expect(first.row).toContainText('No stop in the power path');
    await expect(first.row).toContainText('This is advisory');
    await expect(first.row).toContainText('Add a latching emergency stop with a normally closed contact');
    await first.row.getByText('How it was worked out').click();
    await expect(first.row).toContainText('ISO 13850');
    await expect(first.row).toContainText('IEC 60204-1');
    await expect(first.row).toContainText('named here and not reproduced');
    await neverClaims(await first.row.innerText());
    await page.screenshot({ path: outputPath('stop-check-absent.png') });

    // Show me, by keyboard, opens the Standard parts on the emergency stops.
    const showMe = first.row.getByRole('button', { name: 'Show me: Stop in the motor power path (advisory)' });
    await showMe.focus();
    await page.keyboard.press('Enter');
    const library = page.getByRole('complementary', { name: 'Standard parts' });
    await expect(library.getByRole('combobox', { name: 'Part type' })).toHaveValue('estop');
    await expect(library.getByRole('status').filter({ hasText: /parts?$/ })).toHaveText('1 part');
    await expect(library.getByRole('option', { name: /PBS113/ })).toBeVisible();
    await library.getByRole('button', { name: 'Close standard parts' }).click();

    // Place the stop and wire the arm again: a normally closed stop in series with the relay coil reads present.
    await chooseForNode(context, 'Emergency stop', /PBS113/);
    await wireTheArm();
    const second = await stopRow();
    await expect(second.row.locator('.check-state')).toHaveText('Pass - read first');
    // The row is not a bare Pass: it says first that releasing the stop can bring motor power back, before it says a stop is present.
    const spoken = await second.row.innerText();
    expect(spoken.indexOf('Releasing the stop can bring motor power back on its own')).toBeGreaterThan(-1);
    expect(spoken.indexOf('Releasing the stop can bring motor power back on its own')).toBeLessThan(spoken.indexOf('A stop is present'));
    await expect(second.row).toContainText('this check does not look for a reset, and the arm\u2019s wiring plan has none');
    await expect(second.row).toContainText('A stop is present');
    await expect(second.row).toContainText('in series with the coil of Motor power relay, whose normally open contact is the motor supply');
    await expect(second.row).toContainText('It does not certify that the arm stops');
    await second.row.getByText('How it was worked out').click();
    await expect(second.row).toContainText('releasing the stop restarts motion on its own');
    await neverClaims(await second.row.innerText());
    await second.row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: outputPath('stop-check-present.png') });

    await saveDocumentNamed(context, design);
    await leaveWorkspace(context);
  },
});

/** The motors and servo of the arm, each for its node, beside the electronics of `electronicsLayout`. */
const armMoving: { node: string; option: RegExp }[] = [
  { node: 'Shoulder motor', option: /17HS19/ },
  { node: 'Elbow motor', option: /17HS19/ },
  { node: 'Gripper actuator', option: /MG996R/ },
];

/** Choose a library part for a node of the design, and wait until the node says it is placed. */
const chooseForNode = async ({ page, expect }: StepContext, node: string, option: RegExp): Promise<void> => {
  await (await treeNode(page, node)).press('Enter');
  await nodePanel(page).getByRole('button', { name: 'Choose a standard part' }).click();
  const parts = page.getByRole('complementary', { name: 'Standard parts' });
  await expect(parts).toContainText(`Choosing the part for ${node}`);
  await parts.getByRole('option', { name: option }).first().click();
  await parts.getByRole('button', { name: 'Use this part' }).click();
  await placeInHand(page);
  await expect(await treeNode(page, node)).toContainText('Placed');
};

/** The whole arm is wired from the parts its design chose: one step joins the supply, fuse, stop, relay, drivers, motors, servo
 * and end stops, every pin that matters is wired or left alone with a reason, and the bill and WireViz file list the lot. */
/** A design made from no template: the electronics of a one-motor turntable taken straight from the library, told what each part does, and
 * wired by that. */
export const wiringByRole = (id: string): Step => ({
  id: `${id}.wiring-by-role`,
  title: 'A design made from no template is wired: each part is given its role from the keyboard, the same plan joins their pins, and a role taken from another part says whose it was',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const library = await openLibrary(context);
    for (const [query, option] of [
      ['Arduino Uno', /Arduino Uno/], ['LRS-150-24', /LRS-150-24/], ['ATC-10', /ATC-10/], ['PBS113', /PBS113/],
      ['G2R-1-E DC24', /G2R-1-E DC24/], ['A4988', /A4988/], ['17HS19-2004S1', /17HS19-2004S1/],
    ] as const) await insertFromLibrary(library, query, option);
    await library.getByRole('button', { name: 'Close standard parts' }).click();

    await ribbonTab(page, 'Assembly');
    const panel = await openWiring(context);
    const section = panel.getByRole('region', { name: 'Wiring by role' });
    const roles = section.getByRole('list', { name: 'Wiring roles' });
    await expect(section).toContainText('0 of 7 with a role');
    await expect(section.getByRole('button', { name: 'Wire these parts' })).toHaveCount(0);
    const give = async (part: RegExp, role: string): Promise<void> => {
      const select = roles.getByRole('combobox', { name: part });
      await select.focus();
      await select.selectOption({ value: role });
    };
    await give(/Arduino Uno/, 'controller');
    await give(/LRS-150-24/, 'supply');
    await give(/ATC-10/, 'fuse');
    await give(/PBS113/, 'stop');
    await give(/G2R-1-E/, 'relay');
    await give(/A4988/, 'yaw-driver');
    // The role the supply has, given to the fuse for a moment, says whose it was; Undo gives it back.
    await expect(roles.getByRole('combobox', { name: /ATC-10/ }).locator('option[value="supply"]')).toHaveText(/^Power supply \(now .*LRS-150-24\)\)?$/);
    await give(/ATC-10/, 'supply');
    await expect(section).toContainText('5 of 7 with a role');
    await documentCommand(page, 'Undo').click();
    await expect(section).toContainText('6 of 7 with a role');
    await give(/17HS19-2004S1/, 'yaw-motor');
    await expect(section).toContainText('7 of 7 with a role');

    await section.getByRole('button', { name: 'Wire these parts' }).focus();
    await page.keyboard.press('Enter');
    await expect(section.getByRole('button', { name: 'These parts are wired' })).toBeDisabled();
    await expect(section.getByRole('status')).toHaveText('Every pin that matters is connected or marked unused.');
    await expect(section).toContainText('No placed part has these roles: Motor 2 driver');
    await section.getByText(/^Review the \d+ wires$/).click();
    const wires = section.getByRole('table', { name: 'Wires these parts call for' });
    for (const name of ['24 V supply', '24 V fused', 'Stop to relay coil', 'Motor 1 A+', 'Motor 1 step']) {
      await expect(wires.getByRole('row', { name: new RegExp(`^${name.replace(/[()+]/g, '\\$&')}, Wired$`) })).toBeVisible();
    }
    await roles.scrollIntoViewIfNeeded();
    await page.screenshot({ path: outputPath('wiring-by-role.png') });

    await leaveWorkspace(context);
  },
});

export const armWiring = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.arm-wiring`,
  title: 'The whole arm is wired in one step, every pin that matters is connected or left unused with a reason, and the harness bill and WireViz list every wire and connector',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const design = await breakDown(context, sentence, kind);
    for (const { node, option } of [...electronicsLayout, ...armMoving]) await chooseForNode(context, node, option);

    await ribbonTab(page, 'Assembly');
    const panel = await openWiring(context);
    const section = panel.getByRole('region', { name: /The arm.s wiring/ });
    // Before it is wired, the pins that matter are open and say so, and the check is not passed.
    await expect(section).toContainText(/0 left alone · \d+ open/);
    await expect(section.getByRole('list', { name: 'Open pins' })).toBeVisible();
    await section.getByRole('button', { name: 'Wire the arm' }).focus();
    await page.keyboard.press('Enter');
    await expect(section.getByRole('button', { name: 'The arm is wired' })).toBeDisabled();
    await expect(section.getByRole('status')).toHaveText('Every pin that matters is connected or marked unused.');
    await expect(section).toContainText(/ 0 open/);

    // The wires, each with its pins, gauge and what its current rests on.
    await section.getByText(/^Review the \d+ wires$/).click();
    const wires = section.getByRole('table', { name: 'Wires the arm calls for' });
    for (const name of ['24 V supply', '24 V fused', 'Stop to relay coil', '24 V switched', 'Ground (0 V)', 'Servo 6 V', 'Servo signal', 'Yaw A+', 'Elbow B-', 'Yaw step', 'Driver enable', 'Yaw end stop signal', 'Elbow end stop signal']) {
      await expect(wires.getByRole('row', { name: new RegExp(`^${name.replace(/[()+]/g, '\\$&')}, Wired$`) })).toBeVisible();
    }
    await expect(wires).toContainText('Stop to relay coil');
    await expect(wires).toContainText(/Rated current of the supply|rated/i);

    // Each pin left alone says why, and can be asked about again; a reason is needed to leave it alone again.
    await section.getByText(/pins? left alone on purpose$/).click();
    const unused = section.getByRole('list', { name: 'Unused pins' });
    await expect(unused).toContainText(/mains/i);
    const first = unused.getByRole('listitem').first();
    const label = (await first.locator('strong').innerText()).trim();
    await first.getByRole('button', { name: `Ask about ${label} again` }).click();
    const open = section.getByRole('list', { name: 'Open pins' });
    await expect(open).toContainText(label);
    const leave = open.getByRole('form', { name: `Leave ${label} unconnected` });
    await expect(leave.getByRole('button', { name: 'Mark unused' })).toBeDisabled();
    await leave.getByRole('textbox', { name: `Why ${label} is unconnected` }).fill('Mains side is not in the harness');
    await leave.getByRole('button', { name: 'Mark unused' }).click();
    await expect(section.getByRole('status')).toContainText('Every pin that matters is connected or marked unused.');

    // The section as the gate sees it at 1440 by 900.
    await section.getByText(/^Review the \d+ wires$/).click();
    await section.getByText(/pins? left alone on purpose$/).click();
    await section.getByRole('heading', { name: /^The arm.s wiring/ }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: outputPath('arm-wiring.png') });

    // The bill lists wire and connectors, and the files hold every connector of the arm.
    await expect(panel.getByRole('table', { name: /bill of materials/i }).getByRole('row', { name: /AWG.*wire/ }).first()).toBeVisible();
    const exported = async (button: string, file: string): Promise<string> => {
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: button }).click();
      await (await download).saveAs(outputPath(file));
      return readFileSync(outputPath(file), 'utf8');
    };
    const yaml = await exported('Download WireViz', `${id}.arm-wiring.yml`);
    for (const section of ['connectors:', 'cables:', 'connections:', 'pinlabels:']) expect(yaml).toContain(section);
    for (const part of ['Power supply', 'Motor rail fuse', 'Emergency stop', 'Motor power relay', 'Yaw motor driver', 'Elbow motor driver', 'Servo converter', 'Controller', 'Shoulder motor', 'Elbow motor', 'Gripper actuator', 'Yaw end stop', 'Elbow end stop']) {
      expect(yaml, part).toContain(part);
    }
    const csv = await exported('Download CSV', `${id}.arm-wiring-bom.csv`);
    expect(csv).toContain('Cut length (mm)');

    // Checks says the same: every pin is accounted for, and what that does not mean.
    await panel.getByRole('button', { name: 'Close wiring' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const row = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Pins that matter are wired or left alone on purpose' }) });
    await expect(row).toContainText('Pass');
    await expect(row).toContainText('Whether the wiring is right is not judged here');

    await saveDocumentNamed(context, design);
    await leaveWorkspace(context);
  },
});

/** The voltage and pin rules of the wired arm: not checked until asked, Pass once checked, the servo moved onto the 24 V net Fails
 * naming the net, the pin and its range, a changed net reads Out of date, and undoing the changes reads Pass again. */
export const pinRules = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.pin-rules`,
  title: 'Voltage and pin rules: Not checked until asked, Pass for the wired arm, the MG996R on a 24 V net fails with the net, the pin and its range, a changed net is Out of date, and correcting it passes',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const design = await breakDown(context, sentence, kind);
    for (const { node, option } of [...electronicsLayout, ...armMoving]) await chooseForNode(context, node, option);

    await ribbonTab(page, 'Assembly');
    const panel = await openWiring(context);
    const arm = panel.getByRole('region', { name: /The arm.s wiring/ });
    await arm.getByRole('button', { name: 'Wire the arm' }).click();
    await expect(arm.getByRole('button', { name: 'The arm is wired' })).toBeDisabled();

    // Wired is not checked: the rules are only worked out when asked for.
    const rules = panel.getByRole('region', { name: /^Voltage and pin rules/ });
    await expect(rules).toContainText('Not checked');
    await expect(rules.getByRole('status')).toContainText('have not been checked yet');
    await rules.getByRole('button', { name: 'Check the rules' }).focus();
    await page.keyboard.press('Enter');
    await expect(rules).toContainText('Pass');
    await expect(rules.getByRole('status')).toContainText('inside the range the part takes');
    await expect(rules.getByRole('button', { name: 'The rules are checked' })).toBeDisabled();
    await rules.getByText('How it was worked out').click();
    await expect(rules).toContainText('does not simulate voltage drop');
    await rules.getByText('How it was worked out').click();

    // The servo off its own 6 V net and onto the 24 V the relay switches: the net changed, so the answer is out of date.
    await panel.getByRole('button', { name: 'Remove net Servo 6 V' }).click();
    await expect(rules).toContainText('Out of date');
    await expect(rules.getByRole('button', { name: 'Check the rules again' })).toBeEnabled();
    const connect = panel.getByRole('form', { name: 'Connect pins' });
    const pick = async (end: 'From' | 'To', part: RegExp): Promise<void> => {
      const select = connect.getByRole('combobox', { name: end });
      await select.selectOption(await select.locator('option').filter({ hasText: part }).first().getAttribute('value') ?? '');
    };
    await pick('From', /^Gripper actuator/);
    await pick('To', /^Motor power relay .*Contacts/);
    for (const pin of ['SIGNAL', 'GND']) await connect.getByRole('combobox', { name: `Pin for ${pin}` }).selectOption('');
    await connect.getByRole('combobox', { name: 'Pin for V+' }).selectOption('NO');
    await connect.getByRole('button', { name: /^Connect 1 pin$/ }).click();
    await rules.getByRole('button', { name: 'Check the rules again' }).click();
    await expect(rules).toContainText('Fail');
    const finding = rules.getByRole('list', { name: 'Voltage and pin findings' }).getByRole('listitem').first();
    await expect(finding).toContainText('Gripper actuator V+');
    await expect(finding).toContainText('\u201c24 V switched\u201d');
    await expect(finding).toContainText('4.8 V to 7.2 V');
    await expect(finding).toContainText('DC-DC converter');
    await rules.getByRole('heading', { name: /^Voltage and pin rules/ }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: outputPath('pin-rules.png') });

    // The Checks panel says the same, and a Fail is counted for the ribbon.
    await panel.getByRole('button', { name: 'Close wiring' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const row = checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Voltage and pin rules' }) });
    await expect(row).toContainText('Fail');
    await expect(row).toContainText('4.8 V to 7.2 V');

    // Undo takes back the check, the wire and the removed net: the arm is wired as it was and the check stands.
    for (let step = 0; step < 3; step += 1) await documentCommand(page, 'Undo').click();
    await expect(row).toContainText('Pass');
    await expect(row).toContainText('inside the range the part takes');

    await saveDocumentNamed(context, design);
    await leaveWorkspace(context);
  },
});

/** The arm's rails and its fuse are judged from what is wired: the 24 V supply and the 6 V converter each against the loads on them, a stepper driver
 * counted from the power its windings take and a servo at stall, and the fuse against the thinnest wire behind it. */
export const powerBudget = (id: string, sentence: string, kind: RegExp): Step => ({
  id: `${id}.power-budget`,
  title: 'Each rail of the wired arm is held against its supply or converter with its loads, currents and margin, and the fuse against the thinnest wire behind it, each with its method, working and sources',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    const design = await breakDown(context, sentence, kind);
    for (const { node, option } of [...electronicsLayout, ...armMoving]) await chooseForNode(context, node, option);
    await ribbonTab(page, 'Assembly');
    const panel = await openWiring(context);
    await panel.getByRole('region', { name: /The arm.s wiring/ }).getByRole('button', { name: 'Wire the arm' }).click();
    await expect(panel.getByRole('region', { name: /The arm.s wiring/ }).getByRole('button', { name: 'The arm is wired' })).toBeDisabled();
    await panel.getByRole('button', { name: 'Close wiring' }).click();
    await nodePanel(page).getByRole('button', { name: 'Clear selection' }).click();
    await expect(nodePanel(page)).toHaveCount(0);

    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    const rowOf = (title: RegExp) => checks.getByRole('list', { name: 'Checks' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });

    // The 24 V rail: its loads at their worst, with the margin, and the method that is not a sum of rated currents.
    const supply = rowOf(/^Power supply: 24 V power budget$/);
    await expect(supply).toContainText('Pass');
    await expect(supply).toContainText('2.94 A at worst, of 6.5 A rated, which keeps 55 % free (this check asks for 20 %)');
    const table = supply.getByRole('table', { name: /^Figures: Power supply/ });
    for (const load of ['Yaw motor driver', 'Elbow motor driver', 'Servo converter', 'Motor power relay', 'All together']) await expect(table).toContainText(load);
    await expect(table).toContainText('adding the phase currents would count 4 A');
    // The panel as the gate sees it at 1440 by 900, with the working still folded away.
    await supply.evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: outputPath('power-budget.png') });
    await supply.getByText('How it was worked out').click();
    await expect(supply).toContainText('not at the current of its own parts');
    await expect(supply).toContainText('Two windings at 3.2 V and 2 A make 12.8 W');
    await expect(supply).toContainText('Source:');
    await expect(supply.getByText(/meanwell\.com/).first()).toBeVisible();
    await expect(supply).toContainText('It is an estimate, not a simulation');

    // The 6 V rail: the servo is counted at stall.
    const converter = rowOf(/^Servo converter: 6 V power budget$/);
    await expect(converter).toContainText('Pass');
    await expect(converter.getByRole('table', { name: /^Figures: Servo converter/ })).toContainText('stall current; 0.9 A running');

    // The fuse against the thinnest wire behind it.
    const fuse = rowOf(/^Motor rail fuse: fuse against the wire it protects$/);
    await expect(fuse).toContainText('Pass');
    await expect(fuse).toContainText('the thinnest wire behind it, Stop to relay coil at 20 AWG, may carry 13 A');
    await fuse.getByText('How it was worked out').click();
    await expect(fuse).toContainText('Allied Wire & Cable');
    await expect(fuse).toContainText('time-current curve is not recorded');

    // A thinner wire than the fuse protects fails the fuse, naming the wire and what to use.
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Wiring').click();
    const again = page.getByRole('complementary', { name: 'Wiring' });
    const gauge = again.getByRole('combobox', { name: 'Wire gauge of Stop to relay coil' });
    await gauge.focus();
    await gauge.selectOption('22');
    await again.getByRole('button', { name: 'Close wiring' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(fuse).toContainText('Fail');
    await expect(fuse).toContainText('Stop to relay coil is 22 AWG, and the table allows it 9 A, while Motor rail fuse is rated 10 A');
    await expect(fuse).toContainText('Use a fuse rated at most 9 A, or a thicker wire (20 AWG or thicker for Stop to relay coil)');
    await fuse.evaluate(element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: outputPath('power-budget-fuse-fail.png') });

    // And the row passes again with the wire the fuse can protect.
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Wiring').click();
    await gauge.selectOption('20');
    await again.getByRole('button', { name: 'Close wiring' }).click();
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    await expect(fuse).toContainText('Pass');
    await saveDocumentNamed(context, design);
    await leaveWorkspace(context);
  },
});

/** Every address outside this computer that the page asks for from now on. */
function requestsElsewhere(page: StepContext['page']): string[] {
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname)) elsewhere.push(url.href);
  });
  return elsewhere;
}

/** Downloads the open design with its body measurements and gives what the file holds. */
async function downloadMeasured(page: StepContext['page'], name: string): Promise<string> {
  await documentCommand(page, 'Download').click();
  const question = page.getByRole('dialog', { name: `Download ${name}` });
  await question.getByRole('checkbox', { name: 'Include body measurements' }).check();
  const download = page.waitForEvent('download');
  await question.getByRole('button', { name: 'Download' }).click();
  return readFileSync(await (await download).path(), 'utf8');
}

export const measurePhotos = (id: string): Step => ({
  id: `${id}.measure-photos`,
  title: 'An arm measured from three photos of it on the printed sheet fills the table beside the tape, asks again where the two disagree, and keeps the numbers and nothing of the photos',
  run: async (context) => {
    const { page, expect } = context;
    // Pictures of an arm of known size, each carrying the words a phone would put in: where it was.
    const place = 'taken at 51.5007 N 0.1246 W';
    // Side photos at the angle asked for, on the large sheet, on a table of some colour.
    const plan = shots(1, SIDE_ASKED);
    const files = plan.map((shot, index) => {
      const path = context.outputPath(`arm-photo-${index + 1}.png`);
      const picture = render(FOREARM, shot, { seed: 7 + index, page: PAGES.a3 });
      // In the photo from above, something the colour of skin lies against the arm, hiding one edge of the last line.
      if (index === 0) {
        const corners = [[180, -35], [210, -120]].map(([x, y]) => seenAt(shot, onSheet(FOREARM, [x!, y!, 30])));
        const [us, vs] = [0, 1].map((axis) => corners.map((corner) => Math.round(corner[axis]!)).sort((a, b) => a - b)) as [number[], number[]];
        for (let v = vs[0]!; v <= vs[1]!; v++) for (let u = us[0]!; u <= us[1]!; u++) picture.data.set(FOREARM.skin, (v * shot.width + u) * 4);
      }
      writeFileSync(path, toPng(picture, place));
      return path;
    });
    const truth = (atMm: number) => {
      const { halfWidth, halfDepth } = sizeAt(FOREARM, atMm);
      return { width: 2 * halfWidth, around: aroundOval(halfWidth, halfDepth) };
    };
    const elsewhere = requestsElsewhere(page);

    await openWorkspace(context);
    const dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Measure something' }).click();
    const panel = page.getByRole('complementary', { name: 'Measure' });
    const field = (name: string) => panel.getByRole('textbox', { name, exact: true });
    // One tape reading that is right, and one that is 3 cm out.
    await field('Reading 1, around').fill(String(Math.round(truth(15).around)));
    await field('Reading 3, around').fill(String(Math.round(truth(105).around) + 30));

    // A press straight after typing, which the row's note appearing must not move from under the pointer.
    await panel.getByRole('button', { name: 'Measure from photos…' }).click();
    const photos = page.getByRole('dialog', { name: 'Measure from photos' });
    const steps = await photos.getByRole('list', { name: 'Steps' }).getByRole('listitem').all();
    expect(new Set(await Promise.all(steps.map(async (item) => (await item.boundingBox())!.y))).size, 'heights the steps sit at').toBe(1);
    const sheet = page.waitForEvent('download');
    await photos.getByRole('button', { name: 'Marker sheet, A3' }).click();
    expect(readFileSync(await (await sheet).path(), 'latin1').startsWith('%PDF-')).toBe(true);
    const next = photos.getByRole('button', { name: 'Next' });
    await expect(next).toBeDisabled();
    await photos.getByRole('textbox').fill('100');
    await next.click();
    for (const [index, slot] of ['from above', 'from one side', 'from the other side'].entries()) {
      await photos.getByLabel(`Photo ${slot}`, { exact: true }).setInputFiles(files[index]!);
    }
    await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3);
    await next.click();

    const frame = photos.getByRole('group', { name: /with its marks/ });
    /** Where a pixel of the photo is on the screen. */
    const onScreen = async ([u, v]: readonly [number, number]) => {
      const [left, top, width, height] = (await frame.locator('svg').getAttribute('viewBox'))!.split(' ').map(Number) as [number, number, number, number];
      const box = (await frame.boundingBox())!;
      return { x: box.x + (u - left) / width * box.width, y: box.y + (v - top) / height * box.height };
    };
    /** Drags a mark a little at a time, as a hand does. The photo must stay still and the mark under the pointer. */
    const dragMark = async (name: string, place: readonly [number, number], midway?: () => Promise<void>) => {
      const mark = photos.getByRole('button', { name });
      const middle = async () => { const box = (await mark.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
      // Letting go of a mark frames the photo afresh, by the next time it is drawn.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const from = await middle(), to = await onScreen(place);
      const still = await frame.boundingBox();
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      const moves = 16;
      for (let i = 1; i <= moves; i++) {
        const x = from.x + (to.x - from.x) * i / moves, y = from.y + (to.y - from.y) * i / moves;
        await page.mouse.move(x, y);
        expect(await frame.boundingBox(), `the photo while "${name}" is dragged`).toEqual(still);
        const at = await middle();
        expect(Math.hypot(at.x - x, at.y - y), `"${name}" from the pointer`).toBeLessThan(1.5);
      }
      await midway?.();
      await page.mouse.up();
    };
    for (const shot of plan) {
      for (const dot of dotPlaces(FOREARM)) {
        const { x, y } = await onScreen(seenAt(shot, dot));
        await page.mouse.click(x, y);
      }
    }
    await photos.getByRole('button', { name: /^Above/ }).click();
    // A dot dragged off its place raises a warning, and dragged back takes it away.
    const apart = photos.getByText('The dots do not meet');
    const dotAt = seenAt(plan[0]!, dotPlaces(FOREARM)[1]!);
    await dragMark('Elbow-end dot', [dotAt[0], dotAt[1] - 60], () => expect(apart).toBeVisible());
    await dragMark('Elbow-end dot', dotAt, () => expect(apart).toBeHidden());
    // The hidden edge is asked for, and put where it is.
    const hidden = edgePlaces(FOREARM, plan[0]!, 195)[0];
    const asked = photos.getByText('Edges not found at 195 mm');
    await expect(asked).toBeVisible();
    await dragMark('Line at 195 mm, first edge', seenAt(plan[0]!, hidden), () => expect(asked).toBeHidden());
    const edge = photos.getByRole('button', { name: 'Line at 105 mm, first edge' });
    await edge.focus();
    const before = Number(await edge.getAttribute('data-v'));
    await page.keyboard.press('ArrowDown');
    await expect(edge).toHaveAttribute('data-v', String(before + 1));
    await page.keyboard.press('ArrowUp');
    await next.click();

    await expect(photos.getByText('Movement check passed')).toBeVisible();
    await expect(photos.getByRole('row', { name: /^105 mm/ })).toContainText('Take this reading again');
    await expect(photos.getByRole('row', { name: /^15 mm/ })).toContainText('Agrees with the tape');
    await photos.getByRole('button', { name: 'Fill the table' }).click();
    await expect(photos).toBeHidden();

    for (const [index, atMm] of [15, 60, 105, 150, 195].entries()) {
      await expect(field(`Reading ${index + 1}, distance from wrist`)).toHaveValue(String(atMm));
      expect(Math.abs(Number(await field(`Reading ${index + 1}, width`).inputValue()) - truth(atMm).width)).toBeLessThanOrEqual(2);
    }
    expect(Math.abs(Number(await field('Reading 2, around').inputValue()) - truth(60).around)).toBeLessThanOrEqual(4);
    await expect(panel.locator('[data-from="photo"]')).toHaveCount(8);
    await expect(panel.locator('[data-from="tape"]')).toHaveCount(2);
    await expect(panel.getByText('Take this reading again.')).toHaveCount(1);
    await expect(page.getByRole('application', { name: '3D viewport' })).toHaveAttribute('data-measured-sections', '5');

    const name = await page.getByRole('textbox', { name: 'Document name' }).inputValue();
    await saveDocumentNamed(context, name);
    await page.reload();
    await ribbonTab(page, 'Assembly');
    await documentCommand(page, 'Measure arm').click();
    await expect(panel.locator('[data-from="photo"]')).toHaveCount(8);

    const kept = await downloadMeasured(page, name);
    expect(kept).toContain('"used"');
    expect(kept).not.toContain('51.5007');
    expect(kept).not.toContain('arm-photo');
    expect(kept.length).toBeLessThan(20_000);
    expect(elsewhere).toEqual([]);
  },
});

/** What a test says to the simulated phone in the page. */
type SimulatedPhone = { point: (picture: string) => Promise<void> };

export const measureLive = (id: string): Step => ({
  id: `${id}.measure-live`,
  title: 'With the computer\u2019s camera the app says which way to move the phone, takes each of the three photos itself once it is well placed and still, fills the table from them, and keeps nothing of the picture',
  run: async (context) => {
    const { page, expect } = context;
    // The camera is a canvas showing rendered pictures of a sample arm, as a media stream.
    await page.addInitScript(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1200;
      let shown: HTMLImageElement | null = null;
      const draw = () => { if (shown) canvas.getContext('2d')!.drawImage(shown, 0, 0, canvas.width, canvas.height); };
      setInterval(draw, 66);
      const phone: SimulatedPhone = { point: async (picture) => { const image = new Image(); image.src = picture; await image.decode(); shown = image; draw(); } };
      const tracks: MediaStreamTrack[] = [];
      Object.assign(window, { simulatedPhone: phone, simulatedTracks: tracks });
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(15);
        tracks.push(...stream.getTracks());
        return stream;
      };
      navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'simulated', label: 'Simulated phone', groupId: '' } as MediaDeviceInfo];
    });
    const arm = SAMPLE_ARMS.find(({ id: armId }) => armId === 'arm-12')!, object = sampleObject(arm);
    const [above, one, other] = sampleShots(arm).map((shot) => ({ ...shot, width: 1600, height: 1200, focalPx: shot.focalPx * 1600 / shot.width }));
    // The first side is first seen from too high and toward the elbow end.
    const plan = { above: above!, high: { ...one!, elevation: 55 }, endOn: { ...one!, azimuth: -55 }, one: one!, other: other! };
    const pictures = Object.fromEntries(Object.entries(plan).map(([name, shot], index) => [
      name, `data:image/png;base64,${toPng(render(object, shot, { seed: 11 + index, page: PAGES[arm.photo.paper], samples: 1 }), '').toString('base64')}`,
    ]));
    const point = (name: keyof typeof plan) => page.evaluate((picture) => (window as unknown as { simulatedPhone: SimulatedPhone }).simulatedPhone.point(picture), pictures[name]!);
    const cameraOff = () => page.evaluate(() => (window as unknown as { simulatedTracks: MediaStreamTrack[] }).simulatedTracks.every((track) => track.readyState === 'ended'));
    const elsewhere = requestsElsewhere(page);

    await openWorkspace(context);
    const dialog = await newDesign(context);
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Measure something' }).click();
    const panel = page.getByRole('complementary', { name: 'Measure' });
    await panel.getByRole('button', { name: 'Measure from photos\u2026' }).click();
    const photos = page.getByRole('dialog', { name: 'Measure from photos' });
    await photos.getByRole('textbox').fill('100');
    const next = photos.getByRole('button', { name: 'Next' });
    await next.click();
    await page.screenshot({ path: context.outputPath('live-offer.png') });

    await photos.getByRole('button', { name: 'Start the camera' }).click();
    await point('endOn');
    const instruction = (text: string) => expect(photos.getByRole('region', { name: /^Photo \d of 3/ }).getByText(text, { exact: true })).toBeVisible();
    await instruction('Move over the arm');
    await expect(photos.getByTestId('sheet-outline')).toBeAttached();
    await page.screenshot({ path: context.outputPath('live-above-aiming.png') });
    await point('above');
    await expect(photos.getByRole('heading', { name: 'Photo 2 of 3: From one side' })).toBeVisible();
    await point('high');
    await instruction('Lower the phone');
    await page.screenshot({ path: context.outputPath('live-side-lower.png') });
    await point('endOn');
    await instruction('Move toward the wrist');
    await page.screenshot({ path: context.outputPath('live-side-wrist.png') });
    await point('one');
    await instruction('Hold still');
    await page.screenshot({ path: context.outputPath('live-side-still.png') });
    await expect(photos.getByRole('heading', { name: 'Photo 3 of 3: From the other side' })).toBeVisible();
    await instruction('Go to the other side');
    await page.screenshot({ path: context.outputPath('live-side-across.png') });
    await point('other');

    await expect(photos.getByText(/of 10 squares read/)).toHaveCount(3);
    await expect(next).toBeEnabled();
    expect(await cameraOff(), 'the camera is let go once the photos are taken').toBe(true);
    await page.screenshot({ path: context.outputPath('live-taken.png') });
    await next.click();

    const frame = photos.getByRole('group', { name: /with its marks/ });
    for (const shot of [above!, one!, other!]) {
      for (const dot of dotPlaces(object, shot.slid)) {
        const [u, v] = seenAt(shot, dot);
        const [left, top, width, height] = (await frame.locator('svg').getAttribute('viewBox'))!.split(' ').map(Number) as [number, number, number, number];
        const box = (await frame.boundingBox())!;
        await page.mouse.click(box.x + (u - left) / width * box.width, box.y + (v - top) / height * box.height);
      }
    }
    await next.click();
    await expect(photos.getByText('Movement check passed')).toBeVisible();
    await photos.getByRole('button', { name: 'Fill the table' }).click();
    const field = (name: string) => panel.getByRole('textbox', { name, exact: true });
    for (const [index, atMm] of [15, 60, 105, 150].entries()) {
      const truth = trueSize(arm, atMm);
      await expect(field(`Reading ${index + 1}, width`)).not.toHaveValue('');
      expect(Math.abs(Number(await field(`Reading ${index + 1}, width`).inputValue()) - truth.widthMm)).toBeLessThanOrEqual(2);
      expect(Math.abs(Number(await field(`Reading ${index + 1}, around`).inputValue()) - truth.circumferenceMm)).toBeLessThanOrEqual(4);
    }

    const name = await page.getByRole('textbox', { name: 'Document name' }).inputValue();
    await saveDocumentNamed(context, name);
    const kept = await downloadMeasured(page, name);
    expect(kept).toContain('"used"');
    expect(kept).not.toContain('data:image');
    expect(kept.length).toBeLessThan(20_000);
    expect(elsewhere).toEqual([]);
  },
});

/** Who a new design is for, picked first: a person, from the body outline, or standard robotics. */
export const personStart = (id: string): Step => ({
  id: `${id}.person-start`,
  title: 'A design for a person starts from the body outline: the forearm is picked on the figure, the wrap adds the wrist and fingers, a simulated right arm is chosen, the design is named for all three, with no motor, Wrist control or motor in Standard parts, and the upper arm, which keeps them, is sized from standard proportions with the Checks panel narrowed to its part of the body',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    // The first screen asks who it is for, with the sentence still below, in view without scrolling.
    const card = page.getByRole('region', { name: 'Start a design' });
    await expect(card.getByRole('button', { name: 'Design for a person' })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole('button', { name: 'Standard robotics' })).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole('textbox', { name: 'What are you building?' })).toBeInViewport({ ratio: 1 });

    let dialog = await newDesign(context);
    await dialog.getByRole('button', { name: 'Design for a person' }).click();
    const outline = dialog.getByRole('img', { name: /standing human figure/ });
    await expect(outline).toBeVisible();
    const regions = dialog.getByRole('list', { name: 'Parts of the body' }).getByRole('button');
    await expect(regions).toHaveCount(13);
    await expect(regions.first()).toBeFocused();
    // Pointing at a name lights that part of the figure, on both sides of the body.
    await dialog.getByRole('button', { name: 'Forearm', exact: true }).hover();
    await expect(outline.locator('[data-region="forearm"][data-lit]')).toHaveCount(2);
    await page.screenshot({ path: context.outputPath('body-outline.png') });

    // Clicking the figure's forearm on the left of the picture, which is the person's right, picks the right forearm.
    const go = dialog.getByRole('button', { name: 'Continue' });
    await expect(go).toBeDisabled();
    await outline.locator('.body-part[data-region="forearm"][data-side="right"]').click();
    await expect(dialog.getByRole('button', { name: 'Forearm', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // The wrap round the forearm, wrist and fingers adds the other two in one click, and the figure lights all three on the right.
    await dialog.getByRole('button', { name: /^Forearm, wrist and fingers/ }).click();
    for (const region of ['forearm', 'wrist', 'hand']) {
      await expect(outline.locator(`.body-part[data-region="${region}"][data-side="right"][data-selected]`), region).toHaveCount(1);
      await expect(outline.locator(`.body-part[data-region="${region}"][data-side="left"][data-selected]`), region).toHaveCount(0);
    }
    await page.screenshot({ path: context.outputPath('body-wrap.png') });
    await go.click();
    await expect(dialog.getByRole('group', { name: 'Right forearm, wrist and hand and fingers' })).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Right' })).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Measure their arm' })).toBeFocused();
    await page.screenshot({ path: context.outputPath('body-forearm.png') });
    await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
    const sample = page.getByRole('dialog', { name: 'Try with a sample arm' });
    await expect(sample.getByRole('listitem'), 'only arms of the side picked are offered').toHaveCount(12);
    await expect(sample).toContainText('12 right forearms');
    // No right arm is a man's of average length and girth, so the arm offered first is named for what it is.
    await sample.getByRole('button', { name: 'Start with the nearest to an average man’s arm: Man’s right arm, average length, very slim' }).click();
    const photos = page.getByRole('dialog', { name: 'Measure from photos' });
    await expect(photos).toContainText('drawn by computer, not taken of a person');
    await page.keyboard.press('Escape');
    await expect(photos).toBeHidden();

    // The design is named for the regions, keeps the arm's side, and says who it is for.
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(/^Right forearm, wrist and hand and fingers, sample arm \d+$/);
    const measure = page.getByRole('complementary', { name: 'Measure' });
    await expect(measure.getByRole('radio', { name: 'Right' })).toBeChecked();
    await measure.getByRole('button', { name: 'Close measurements' }).click();
    await page.getByRole('button', { name: /^Designing for a person: Right forearm, wrist and hand and fingers/ }).click();
    const person = page.getByRole('complementary', { name: 'Designing for a person' });
    await expect(person).toContainText('Right forearm, wrist and hand and fingers');
    await expect(person).toContainText('Only the checks that matter on the forearm, wrist and hand and fingers are listed');
    await person.getByRole('button', { name: 'Close the person panel' }).click();

    // A design for the forearm, wrist and hand shows the body and what it wears: the arm Layout is not offered.
    await ribbonTab(page, 'Assembly');
    const armLayout = page.getByRole('button', { name: 'Layout', exact: true });
    await expect(armLayout).toHaveAttribute('aria-disabled', 'true');
    // Playwright refuses to click what is marked unavailable; the press itself is what must do nothing.
    await armLayout.click({ force: true });
    await expect(page.getByRole('complementary', { name: 'Layout' })).toHaveCount(0);
    // It is moved by its tension cables, with no motor: Wrist control, which drives a gripper's servo, is not on the
    // ribbon, and Standard parts lists no motor or motor driver.
    await expect(documentCommand(page, 'Wrist control')).toHaveCount(0);
    await documentCommand(page, 'Standard parts').click();
    let parts = page.getByRole('complementary', { name: 'Standard parts' });
    await expect(parts.getByRole('combobox', { name: 'Part type' }).getByRole('option', { name: 'Motors' })).toHaveCount(0);
    await expect(parts.getByRole('combobox', { name: 'Part type' }).getByRole('option', { name: 'Tension cables' })).toHaveCount(1);
    await parts.getByRole('searchbox', { name: 'Search parts' }).fill('stepper');
    await expect(parts.getByRole('option', { name: /NEMA|stepper/i })).toHaveCount(0);
    await documentCommand(page, 'Standard parts').click();

    // The upper arm has no photo measuring: it is sized from the standard proportions, scaled to a height.
    dialog = await newDesign(context);
    await dialog.getByRole('button', { name: 'Design for a person' }).click();
    await dialog.getByRole('button', { name: 'Upper arm', exact: true }).click();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByRole('group', { name: /upper arm/ })).toBeVisible();
    await expect(dialog.getByRole('list', { name: /Sizes of the upper arm/ })).toContainText('32.6 cm');
    await dialog.getByRole('button', { name: 'Start designing for the upper arm' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue('Right upper arm');
    const panel = page.getByRole('complementary', { name: 'Designing for a person' });
    await expect(panel.getByRole('list', { name: /Sizes of the upper arm/ })).toContainText('32.6 cm');
    await panel.getByRole('spinbutton', { name: /^Standing height/ }).fill('180');
    await panel.getByRole('spinbutton', { name: /^Standing height/ }).press('Enter');
    await expect(panel.getByRole('list', { name: /Sizes of the upper arm/ })).toContainText('33.5 cm');
    await page.screenshot({ path: context.outputPath('body-upper-arm.png') });
    // The upper arm keeps the Layout, Wrist control and the motors in Standard parts.
    await ribbonTab(page, 'Assembly');
    await expect(page.getByRole('button', { name: 'Layout', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
    await expect(documentCommand(page, 'Wrist control')).not.toHaveAttribute('aria-disabled', 'true');
    await documentCommand(page, 'Standard parts').click();
    parts = page.getByRole('complementary', { name: 'Standard parts' });
    await expect(parts.getByRole('combobox', { name: 'Part type' }).getByRole('option', { name: 'Motors' })).toHaveCount(1);
    await documentCommand(page, 'Standard parts').click();

    // Its Checks panel says which checks it lists, and lists them all on request.
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks).toContainText('Only the checks that matter on the upper arm are listed');
    await checks.getByRole('button', { name: 'Show every check' }).click();
    await expect(checks).toContainText('Every check is listed.');
    await leaveForCockpit(context);
  },
});

/** What is worn on the legs is a passive suit, with no motor: the same motor that has a row in a design for the upper arm has none in a design for the legs. */
export const legChecks = (id: string): Step => ({
  id: `${id}.leg-checks`,
  title: 'A design for the legs lists a passive suit’s checks: the same motor that has a torque row in the Checks panel of a design for the upper arm has none in one for the hip, thigh and knee, where it is counted among the checks left out and listed again when every check is asked for',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    /** A design for these parts of the body with one stepper motor placed, and its Checks panel. */
    const withMotor = async (regions: string[], named: string): Promise<Locator> => {
      const dialog = await newDesign(context);
      await dialog.getByRole('button', { name: 'Design for a person' }).click();
      for (const region of regions) await dialog.getByRole('button', { name: region, exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue' }).click();
      await dialog.getByRole('button', { name: /^Start designing for the/ }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('textbox', { name: 'Document name' })).toHaveValue(named);
      await page.getByRole('complementary', { name: 'Designing for a person' }).getByRole('button', { name: 'Close the person panel' }).click();
      await ribbonTab(page, 'Assembly');
      await documentCommand(page, 'Standard parts').click();
      const parts = page.getByRole('complementary', { name: 'Standard parts' });
      await insertFromLibrary(parts, 'NEMA 17', /NEMA 17/);
      await expect((await featureTree(page)).getByRole('button', { name: /^NEMA 17/ })).toHaveCount(1);
      await parts.getByRole('button', { name: 'Close standard parts' }).click();
      await ribbonTab(page, 'Analyze');
      await page.getByRole('button', { name: /^Checks/ }).click();
      return page.getByRole('region', { name: 'Checks', exact: true });
    };
    // A row's working is a list of its own, so the rows are the list's own items.
    const rows = (checks: Locator) => checks.getByRole('list', { name: 'Checks' }).locator(':scope > li');
    const motorRow = (checks: Locator) => rows(checks).filter({ hasText: 'torque for the joint it drives' });

    // Show every check stays on from one design to the next, so the upper arm, which is not asked for it, goes first.
    let checks = await withMotor(['Upper arm'], 'Right upper arm');
    await expect(checks).toContainText('Only the checks that matter on the upper arm are listed');
    await expect(motorRow(checks)).toHaveCount(1);
    await expect(motorRow(checks)).toContainText('Not checked');
    await motorRow(checks).scrollIntoViewIfNeeded();
    await page.screenshot({ path: context.outputPath('checks-upper-arm-motor.png') });
    await checks.getByRole('button', { name: 'Close checks' }).click();

    checks = await withMotor(['Hip', 'Thigh', 'Knee'], 'Both-side hip, thigh and knee');
    await expect(checks).toContainText('Only the checks that matter on the hip, thigh and knee are listed');
    await page.screenshot({ path: context.outputPath('checks-legs-motor.png') });
    await expect(motorRow(checks)).toHaveCount(0);
    const leftOut = Number((await checks.getByText(/that do(es)? not apply (is|are) left out/).textContent())!.match(/(\d+) that do/)![1]);
    expect(leftOut).toBeGreaterThan(0);
    const listed = await rows(checks).count();

    await checks.getByRole('button', { name: 'Show every check' }).click();
    await expect(checks).toContainText('Every check is listed.');
    await expect(motorRow(checks)).toHaveCount(1);
    await expect(motorRow(checks)).toContainText('Not checked');
    await expect(rows(checks)).toHaveCount(listed + leftOut);
    await motorRow(checks).scrollIntoViewIfNeeded();
    await page.screenshot({ path: context.outputPath('checks-legs-every.png') });
    await leaveForCockpit(context);
  },
});

/** The other answer to who it is for keeps today's workflow: the four starts, and checks of every kind. */
export const roboticsStart = (id: string): Step => ({
  id: `${id}.robotics-start`,
  title: 'Standard robotics keeps the four starts of a machine, and a machine laid out from it has no person and every check',
  run: async (context) => {
    const { page, expect } = context;
    await openWorkspace(context);
    const dialog = await newDesign(context);
    await expect(dialog.getByRole('list', { name: 'Ways to start' })).toHaveCount(0);
    await standardRobotics(dialog);
    const ways = dialog.getByRole('list', { name: 'Ways to start' }).getByRole('button');
    await expect(ways).toHaveCount(4);
    await expect(ways.first()).toBeFocused();
    // Back asks who it is for again, and focus returns to the answer.
    await dialog.getByRole('button', { name: 'Back' }).click();
    await expect(dialog.getByRole('button', { name: 'Standard robotics' })).toBeFocused();
    await standardRobotics(dialog);
    await dialog.getByRole('button', { name: 'Lay out a machine' }).click();
    const layout = page.getByRole('complementary', { name: 'Layout' });
    await expect(layout.getByRole('button', { name: 'Link', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /^Designing for a person/ })).toHaveCount(0);
    await ribbonTab(page, 'Analyze');
    await page.getByRole('button', { name: /^Checks/ }).click();
    const checks = page.getByRole('region', { name: 'Checks', exact: true });
    await expect(checks).toBeVisible();
    await expect(checks).not.toContainText('that matter on');
    await expect(checks.getByRole('button', { name: 'Show every check' })).toHaveCount(0);
    await leaveForCockpit(context);
  },
});

/** The files in a ZIP the app wrote, each stored as it is. */
export function unzip(bytes: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const size = bytes.readUInt32LE(at + 18), nameLength = bytes.readUInt16LE(at + 26), extra = bytes.readUInt16LE(at + 28);
    const start = at + 30 + nameLength + extra;
    files.set(bytes.subarray(at + 30, at + 30 + nameLength).toString(), bytes.subarray(start, start + size));
    at = start + size;
  }
  return files;
}
