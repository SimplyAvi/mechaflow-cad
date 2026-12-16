import type { Journey, Step, StepContext } from '../gate/types';
import { openCockpit, selectPart } from './cockpit';
import * as shared from './shared';
import type { JointSpec, LinkSpec, PartSpec } from './shared';

const parts: PartSpec[] = [
  { name: 'Base', shape: 'Base' },
  { name: 'Shoulder', shape: 'Joint' },
  { name: 'Elbow', shape: 'Beam' },
  { name: 'Wrist', shape: 'Joint' },
  { name: 'Gripper', shape: 'Tool' },
  { name: 'Shoulder motor', shape: 'Motor' },
  { name: 'Controller', shape: 'Electronics' },
];

const links: LinkSpec[] = [
  { name: 'Base', size: [80, 80, 20] },
  { name: 'Shoulder', size: [100, 30, 20] },
  { name: 'Elbow', size: [90, 24, 16] },
  { name: 'Gripper', size: [40, 30, 12] },
];
const chain = links.map((link) => link.name);

const joints: JointSpec[] = [
  { child: 'Shoulder', parent: 'Base', type: 'revolute' },
  { child: 'Elbow', parent: 'Shoulder', type: 'revolute' },
  { child: 'Wrist', parent: 'Elbow', type: 'revolute' },
  { child: 'Gripper', parent: 'Wrist', type: 'tool mount' },
  { child: 'Shoulder motor', parent: 'Shoulder', type: 'fixed' },
  { child: 'Controller', parent: 'Base', type: 'fixed' },
];

const sentence = 'Industrial pick and place robot arm, 5 lb payload, 0.5 m reach';
const recorded: shared.Recorded[] = [
  ['Kind', 'Industrial pick-and-place', 'You said'],
  ['Payload', '5 lb', 'You said'],
  ['Reach', '0.5 m', 'You said'],
  ['Cycle time', '5 s', 'Assumed'],
];
const industrial = /industrial/i;

/** A pending step whose whole assertion is that one labeled control or view exists. */
const feature = (
  id: string,
  pending: string,
  title: string,
  check: (context: StepContext) => Promise<void>,
): Step => ({ id: `arm.${id}`, title, pending, run: check });

export const robotArm: Journey = {
  id: 'arm',
  title: 'Industrial pick-and-place arm',
  steps: [
    // Picking the preselected kind again keeps it inferred; a first answer is the user's.
    shared.openAndState('arm', sentence, [/5 lb payload/, /0\.5 m reach/], industrial,
      [['Kind', 'Industrial pick-and-place', 'Inferred'], ...recorded.slice(1)]),
    shared.askKind('arm', 'A robot arm', [industrial, /human/i]),
    shared.blankProject('arm'),
    shared.buildParts('arm', parts),
    shared.solidsRender('arm', parts),
    shared.editDimension('arm', 'Elbow', 0.3),
    shared.workspaceSolids('arm'),
    shared.decompose('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, 'Shoulder',
      ['Base', 'Shoulder', 'Elbow', 'Wrist', 'Gripper']),
    shared.workspaceIntent('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, recorded),
    shared.crossReference('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, 'Payload'),
    shared.proposedJoint('arm'),
    shared.workspaceDocument('arm', 'Elbow'),
    shared.featureHistory('arm', 'Elbow'),
    shared.sketchConstraints('arm'),
    shared.sketchCircle('arm'),
    shared.keyboardModel('arm'),
    shared.undoRedo('arm'),
    shared.keyboardSelection('arm'),
    shared.kernelFeatures('arm', 'Elbow'),
    shared.assemblyInsert('arm', 'Arm linkage', links),
    shared.mateMovesChain('arm', 'Arm linkage', chain, 'Gripper'),
    shared.modelTreeNode('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, { name: 'Base plate', size: [120, 100, 12] }),
    shared.gripperTree('arm'),
    shared.placeTreeNodes('arm', 'A two-finger robot gripper', /robot hand or gripper/i,
      { name: 'Gripper body', size: [60, 40, 30] }, { name: 'Finger 1 link', size: [50, 10, 8] }, 'Slider'),
    feature('standard-parts', 'F20', 'Insert a standard M5 screw from the parts library by default', async (context) => {
      await selectPart(context, 'Shoulder motor');
      await context.page.getByRole('button', { name: /standard parts library/i }).click();
      await context.page.getByRole('searchbox', { name: /search parts/i }).fill('M5 socket head');
      await context.expect(context.page.getByRole('option', { name: /M5.*socket head/i }).first()).toBeVisible();
    }),
    shared.joinParts('arm', joints),
    shared.motionSemantics('arm', 'Base', 'Shoulder', 'Driven'),
    shared.wire('arm', 'Shoulder motor', 'Controller'),
    shared.nets('arm', 'Shoulder motor', [/power/i, /signal/i]),
    feature('print-process', 'F12', 'Choose FDM 3D printing for a custom part', async (context) => {
      await selectPart(context, 'Elbow');
      await context.expect(context.page.getByRole('combobox', { name: 'Selected part manufacturing process' })
        .getByRole('option', { name: /fdm|3d print/i })).toBeAttached();
    }),
    shared.saveAndReopen('arm', parts),
    shared.analyzePart('arm', 'Shoulder'),
    shared.keepModeling('arm', parts, { name: 'Cable bracket', shape: 'Bracket' }),
    shared.faceStudy('arm', 'Shoulder'),
    feature('fabrication-labels', 'F23', 'Every custom part carries a process-aware fabrication label', async (context) => {
      await openCockpit(context);
      await context.page.getByRole('button', { name: /fabrication lookup/i }).click();
      await context.expect(context.page.getByRole('table', { name: /fabrication/i }).getByRole('row', { name: /Elbow.*(FDM|CNC|CAST)-/ })).toBeVisible();
    }),
    feature('drawings', 'F24', 'Generate a dimensioned 2D drawing of a custom part', async (context) => {
      await selectPart(context, 'Elbow');
      await context.page.getByRole('button', { name: /2D drawing/i }).click();
      await context.expect(context.page.getByRole('img', { name: /drawing.*Elbow/i })).toBeVisible();
    }),
    feature('sourcing', 'F26', 'Rank shops that can make a custom part, separate from standard parts', async (context) => {
      await openCockpit(context);
      await context.page.getByRole('button', { name: /sourcing/i }).click();
      await context.expect(context.page.getByRole('region', { name: /shops for custom parts/i })).toBeVisible();
      await context.expect(context.page.getByRole('region', { name: /standard parts/i })).toBeVisible();
    }),
    feature('rationale-report', 'F18', 'Export a design-rationale report that explains the choices', async (context) => {
      await openCockpit(context);
      await context.page.getByRole('button', { name: /design rationale report/i }).click();
      const report = context.page.getByRole('article', { name: /design rationale/i });
      await context.expect(report).toContainText(/options considered/i);
      await context.expect(report).toContainText('Elbow');
    }),
    shared.projectCharter('arm', {
      name: 'Classroom arm',
      purpose: 'An industrial pick-and-place arm for a classroom in Europe, 3D printed, 2 kg payload',
      suggested: ['Design template: Industrial pick-and-place', 'Payload: 2 kg', 'Process: FDM 3D printing', 'Region: European Union', 'Standard: ISO 10218-1:2025'],
      sentence: 'An arm',
      kind: /industrial/i,
      field: ['Payload', '2'],
    }),
    shared.multiProject('arm', 'Elbow'),
    shared.renameAndDeleteProject('arm'),
    feature('shared-library', 'F29', 'Standard parts come from one library shared by all projects', async (context) => {
      await openCockpit(context);
      await context.page.getByRole('button', { name: /standard parts library/i }).click();
      await context.expect(context.page.getByRole('region', { name: /shared standard library/i })).toBeVisible();
    }),
  ],
};
