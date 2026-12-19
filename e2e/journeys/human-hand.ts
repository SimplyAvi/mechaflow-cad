import type { Journey } from '../gate/types';
import * as shared from './shared';
import type { JointSpec, LinkSpec, PartSpec } from './shared';

const parts: PartSpec[] = [
  { name: 'Palm', shape: 'Base' },
  { name: 'Index proximal', shape: 'Beam' },
  { name: 'Index middle', shape: 'Beam' },
  { name: 'Index distal', shape: 'Beam' },
  { name: 'Thumb proximal', shape: 'Beam' },
  { name: 'Thumb distal', shape: 'Beam' },
  { name: 'Finger actuator', shape: 'Motor' },
];

const links: LinkSpec[] = [
  { name: 'Palm', size: [70, 60, 16] },
  { name: 'Index proximal', size: [45, 16, 12] },
  { name: 'Index middle', size: [30, 14, 11] },
  { name: 'Index distal', size: [22, 12, 10] },
];
const chain = links.map((link) => link.name);

const joints: JointSpec[] = [
  { child: 'Index proximal', parent: 'Palm', type: 'revolute' },
  { child: 'Index middle', parent: 'Index proximal', type: 'revolute' },
  { child: 'Index distal', parent: 'Index middle', type: 'revolute' },
  { child: 'Thumb proximal', parent: 'Palm', type: 'revolute' },
  { child: 'Thumb distal', parent: 'Thumb proximal', type: 'revolute' },
  { child: 'Finger actuator', parent: 'Palm', type: 'fixed' },
];

const sentence = 'A human hand with a palm, an index finger and a thumb';
const recorded: shared.Recorded[] = [
  ['Kind', 'Prosthetic or anatomical hand', 'Inferred'],
  ['Fingers', '2', 'Inferred'],
  ['Grip force', '20 N', 'Assumed'],
];
const anatomical = /prosthetic|anatomical/i;

export const humanHand: Journey = {
  id: 'hand',
  title: 'Human hand with jointed fingers',
  steps: [
    // With no payload or reach stated, only the fact that the design was started is recorded today.
    shared.openAndState('hand', sentence, [/human hand/i, /2 fingers/], anatomical, recorded),
    shared.askKind('hand', 'A hand', [anatomical, /robot/i]),
    shared.blankProject('hand'),
    shared.decompose('hand', sentence, anatomical, 'Index finger',
      ['Palm', 'Index proximal', 'Index middle', 'Index distal', 'Thumb proximal', 'Thumb distal']),
    shared.buildParts('hand', parts),
    shared.solidsRender('hand', parts),
    shared.editDimension('hand', 'Index proximal', 0.045),
    shared.workspaceIntent('hand', sentence, anatomical, recorded),
    shared.crossReference('hand', sentence, anatomical, 'Fingers'),
    shared.projectCharter('hand', {
      name: 'Prosthesis',
      purpose: 'A prosthetic hand with 15 N grip force, 3D printed for one wearer',
      suggested: ['Design template: Prosthetic or anatomical hand', 'Grip force: 15 N', 'Process: FDM 3D printing', 'Standard: ISO 22523:2006'],
      sentence: 'A hand',
      kind: anatomical,
      field: ['Grip force', '15'],
    }),
    shared.proposedPlate('hand'),
    shared.workspaceDocument('hand', 'Index proximal'),
    shared.featureHistory('hand', 'Index proximal'),
    shared.sketchConstraints('hand'),
    shared.drawFreely('hand'),
    shared.assemblyInsert('hand', 'Hand linkage', links),
    shared.mateMovesChain('hand', 'Hand linkage', chain, 'Index distal'),
    shared.designTree('hand', 'Hand linkage', chain),
    shared.motionSemantics('hand', 'Hand linkage', 'Palm', 'Index distal', 'Free'),
    shared.modelTreeNode('hand', sentence, anatomical, { name: 'Palm', size: [70, 60, 16] }),
    shared.placeTreeNodes('hand', sentence, anatomical,
      { name: 'Palm', size: [70, 60, 16] }, { name: 'Index proximal', size: [45, 16, 12] }, 'Revolute'),
    shared.joinParts('hand', joints),
    shared.wire('hand', 'Finger actuator', 'Palm'),
    shared.nets('hand', 'Finger actuator', 'Driver board', [/power/i, /signal|sensor/i]),
    shared.saveAndReopen('hand', parts),
    shared.analyzePart('hand', 'Index proximal'),
    shared.keepModeling('hand', parts, { name: 'Fingertip pad', shape: 'Bracket' }),
    shared.faceStudy('hand', 'Index proximal'),
    shared.solveStudy('hand', 'Index proximal'),
    shared.printProcess('hand', 'Index proximal'),
    shared.printFile('hand', 'Index proximal'),
    shared.processChoice('hand'),
    shared.measureArm('hand'),
  ],
};
