import type { Journey } from '../gate/types';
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

/** The first part of the arm: stating it, modeling and joining its parts, the library and the checks on them, and the study. */
export const robotArm: Journey = {
  id: 'arm',
  title: 'Industrial pick-and-place arm: model, join and check',
  steps: [
    // Picking the preselected kind again keeps it inferred; a first answer is the user's.
    shared.openAndState('arm', sentence, [/5 lb payload/, /0\.5 m reach/], industrial,
      [['Kind', 'Industrial pick-and-place', 'Inferred'], ...recorded.slice(1)]),
    shared.askKind('arm', 'A robot arm', [industrial, /human/i]),
    shared.blankProject('arm'),
    shared.buildParts('arm', parts),
    shared.solidsRender('arm', parts),
    shared.editDimension('arm', 'Elbow', 0.3),
    // Before any workspace document exists, so the start card is showing.
    shared.intentCardFits('arm', 'A robot arm, 5 lb payload, 0.5 m reach, 2 fingers, 20 N grip force', industrial),
    shared.workspaceSolids('arm'),
    shared.decompose('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, 'Shoulder',
      ['Base', 'Shoulder', 'Elbow', 'Wrist', 'Gripper']),
    shared.workspaceIntent('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, recorded),
    shared.crossReference('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, 'Payload'),
    shared.proposedJoint('arm'),
    shared.workspaceDocument('arm', 'Elbow'),
    shared.autosave('arm'),
    shared.featureHistory('arm', 'Elbow'),
    shared.sketchConstraints('arm'),
    shared.sketchCircle('arm'),
    shared.keyboardModel('arm'),
    shared.undoRedo('arm'),
    shared.keyboardSelection('arm'),
    shared.kernelFeatures('arm', 'Elbow'),
    shared.bossAndRevolve('arm', 'Elbow'),
    shared.assemblyInsert('arm', 'Arm linkage', links),
    shared.mateMovesChain('arm', 'Arm linkage', chain, 'Gripper'),
    shared.designTree('arm', 'Arm linkage', chain),
    shared.motionSemantics('arm', 'Arm linkage', 'Base', 'Shoulder', 'Driven'),
    shared.dragMates('arm', 'Drag and snap', [links[0]!, links[1]!]),
    shared.placeByHand('arm', 'Place by hand', [links[0]!, links[1]!]),
    shared.assemblyFit('arm', 'Fit check', [links[0]!, links[1]!]),
    shared.assemblyExport('arm', 'Fit export', [links[0]!, links[1]!]),
    shared.modelTreeNode('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, { name: 'Base plate', size: [120, 100, 12] }),
    shared.gripperTree('arm'),
    shared.tendonCable('arm'),
    shared.starterLayout('arm'),
    shared.placeTreeNodes('arm', 'A two-finger robot gripper', /robot hand or gripper/i,
      { name: 'Gripper body', size: [60, 40, 30] }, { name: 'Finger 1 link', size: [50, 10, 8] }, 'Slider'),
    shared.standardNode('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial, 'Shoulder motor'),
    shared.joinParts('arm', joints),
    shared.wire('arm', 'Shoulder motor', 'Controller'),
    shared.nets('arm', 'Shoulder motor', 'Controller', [/power/i, /signal/i]),
    shared.harness('arm', 'Shoulder motor', 'Controller'),
    shared.wireSolids('arm', 'Shoulder motor'),
    shared.wirePassage('arm', 'Controller', 'Shoulder motor'),
    shared.saveAndReopen('arm', parts),
    shared.analyzePart('arm', 'Shoulder'),
    shared.keepModeling('arm', parts, { name: 'Cable bracket', shape: 'Bracket' }),
    // These look for the parts this journey modeled, in the project it reopened.
    shared.multiProject('arm', 'Elbow'),
    shared.renameAndDeleteProject('arm'),
    shared.sharedLibrary('arm'),
    shared.processChoice('arm'),
    shared.faceStudy('arm', 'Shoulder'),
    shared.solveStudy('arm', 'Shoulder'),
  ],
};

/**
 * The electronics and the checks on the arm's parts, each step starting its own design or the library, so the job runs
 * on its own clock: the electronics plan and its plate, the standard parts, the screw holes and the joint sizing, the
 * motor, bolt and decision checks, and the part roll-up. `arm` keeps the standard node step before its joints, since
 * the joints work in the design that step opens. It moved out of `arm`, which took 508 s on CI.
 */
export const robotArmCheck: Journey = {
  id: 'arm-check',
  title: 'Industrial pick-and-place arm: electronics plan, standard parts and checks',
  steps: [
    shared.electronicsPlate('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial),
    shared.standardParts('arm'),
    shared.partPictures('arm'),
    shared.electricalRatings('arm'),
    shared.electronicsLibrary('arm'),
    shared.selectionCheck('arm'),
    shared.checksPanel('arm'),
    shared.standardFasteners('arm'),
    shared.screwHoles('arm'),
    shared.screwHoleMismatch('arm'),
    shared.jointSizing('arm'),
    shared.motorCheck('arm', sentence, industrial),
    shared.boltCheck('arm', sentence, industrial),
    shared.decisionEvidence('arm', sentence, industrial),
    shared.partRollup('arm', sentence, industrial),
  ],
};

/**
 * The second part of the arm, which CI runs as a job of its own: its electronics wired and checked, then the
 * printed parts. Every step here starts its own design, so none needs what another journey left behind.
 */
export const robotArmWire: Journey = {
  id: 'arm-wire',
  title: 'Industrial pick-and-place arm: wire and print',
  steps: [
    shared.armWiring('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial),
    shared.wiringByRole('arm'),
    shared.pinRules('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial),
    shared.wireHeat('arm', 'Heat controller', 'Heat motor'),
    shared.driverCheck('arm'),
    shared.stopCheck('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial),
    shared.powerBudget('arm', 'A robot arm, 5 lb payload, 0.5 m reach', industrial),
    shared.printProcess('arm', 'Elbow'),
    shared.printFile('arm', 'Elbow'),
    shared.unitSystem('arm', 'Wrist'),
    shared.partWeights('arm', 'Cover'),
    shared.learningMode('arm', 'Link'),
    shared.processLimits('arm', 'Elbow'),
  ],
};

/**
 * The last part of the arm, also a job of its own: the gripper in the hand and its wrist control, then labels, drawings,
 * where to buy, the report and the project charter. It needs nothing from the other two; the grip check and the wrist
 * control read the gripper built before them.
 */
export const robotArmMake: Journey = {
  id: 'arm-make',
  title: 'Industrial pick-and-place arm: grip and source',
  steps: [
    shared.gripperInHand('arm', sentence, industrial),
    shared.gripCheck('arm'),
    shared.wristControl('arm'),
    shared.motorWithGripper('arm', sentence, industrial),
    shared.fabricationLabels('arm', 'Elbow'),
    shared.partDrawing('arm', 'Elbow'),
    shared.sourcing('arm', 'Elbow'),
    shared.shopMap('arm', 'Elbow'),
    shared.nearbyStores('arm', 'Elbow'),
    shared.electronicsShops('arm'),
    shared.budgetRate('arm'),
    shared.rationaleReport('arm', 'Elbow'),
    shared.projectCharter('arm', {
      name: 'Classroom arm',
      purpose: 'An industrial pick-and-place arm for a classroom in Europe, 3D printed, 2 kg payload',
      suggested: ['Design template: Industrial pick-and-place', 'Payload: 2 kg', 'Process: FDM 3D printing', 'Region: European Union', 'Standard: ISO 10218-1:2025'],
      sentence: 'An arm',
      kind: /industrial/i,
      field: ['Payload', '2'],
    }),
  ],
};
