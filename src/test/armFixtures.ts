/* The arm of the walkthrough as a design with the parts of its electronics chosen, for tests. */
import { askedFields, buildBrief, entryText, findDomain, findKind, readStatement } from '../intent/brief';
import { choosePart } from '../library/breakdown';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { acceptProposals } from '../precision/proposals';
import { acceptableIds, proposeSystemTree } from '../precision/systemTree';

const brief = () => {
  const statement = 'Industrial pick and place robot arm, 5 lb payload, 0.5 m reach';
  const reading = readStatement(statement);
  const entries = Object.fromEntries(askedFields(findKind(findDomain('arm'), 'industrial'), reading).map(field =>
    [field, { text: entryText(reading.values[field]), unit: reading.values[field]?.unit ?? null }]));
  return buildBrief({ statement, domain: { id: 'arm', chosen: false }, kind: { id: 'industrial', chosen: true }, entries });
};
export const tree = (): AssemblyDocument => {
  const proposed = proposeSystemTree({ ...newAssembly('Arm'), brief: brief() });
  return acceptProposals(proposed, acceptableIds(proposed));
};
export const node = (assembly: AssemblyDocument, name: string) => assembly.nodes.find(entry => entry.name === name)!;

/** What fills each node of the film's arm that has wiring. */
export const chosen: Record<string, string> = {
  Controller: 'controller-arduino-uno-r3',
  'Yaw motor driver': 'driver-pololu-a4988',
  'Elbow motor driver': 'driver-pololu-drv8825',
  'Power supply': 'supply-meanwell-lrs-150-24',
  'Servo converter': 'converter-pololu-d36v50f6',
  'Motor rail fuse': 'fuse-eaton-atc-10',
  'Emergency stop': 'estop-maple-pbs113',
  'Motor power relay': 'relay-omron-g2r-1-e-dc24',
  'Yaw end stop': 'limit-switch-omron-ss-5gl-f',
  'Elbow end stop': 'limit-switch-omron-ss-5gl-f',
  'Shoulder motor': 'motor-nema17-17hs19-2004s1',
  'Elbow motor': 'motor-nema17-17hs19-2004s1',
  'Gripper actuator': 'servo-mg996r',
};
export const placedArm = (leave: string[] = []): AssemblyDocument => {
  let assembly = tree();
  for (const [name, itemId] of Object.entries(chosen)) if (!leave.includes(name)) assembly = choosePart(assembly, node(assembly, name).id, itemId);
  return assembly;
};
