import { Matrix4, Vector3 } from 'three';
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { staysPut } from '../layout/mounts';
import type { AssemblyDocument, Mate } from './documents';
import type { DragJoint } from './jointDrag';
import {
  carryRefusal, drivenJoint, groupOf, isRotation, jointFrame, limitsOf, mateFrames, mateTree, mateValues, movableDofs,
  type Dof, type Joint, type MateTree,
} from './mates';
import type { Vec3 } from './model';
import { roleSentence } from './motion';

/*
 * How the parts of an assembly relate, said before anyone has to move them: which parts go
 * with one of them, what freedom is left, which mates join them, and the same in words.
 * "Goes with" means what a drag of the part would move; a part a drag cannot move shows the
 * parts held rigidly to it. Nothing here edits the assembly. Lengths are millimetres.
 */

/** What is being looked at: a component, or one mate. */
export type Subject = { kind: 'component' | 'mate'; id: string };

/** One side of a mate, in its component's own coordinates. */
export interface LinkEnd { instanceId: string; atMm: Vec3; axis: Vec3 }
export interface Link { id: string; round: boolean; ends: [LinkEnd, LinkEnd] }

/** The joint a part can still move at, and how far. */
export interface Freedom extends DragJoint {
  /** The part of a full turn the limits leave, and where the joint is in it. Null turns all the way round. */
  turn: { from: number; to: number; at: number } | null;
  /** For each sliding freedom, whether it can go back and whether it can go forward. */
  slides: Partial<Record<Exclude<Dof, 'rz'>, [boolean, boolean]>>;
}

/** What the view draws. */
export interface RelationView {
  /** The components tinted as one group. */
  moves: string[];
  freedom: Freedom | null;
  links: Link[];
}

export interface Relation extends RelationView {
  text: string;
  /** What a drag does, when a drag would do anything. */
  hint: string | null;
}

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 }).format(value);
const shown = (dof: Dof, value: number, units: AuthoringUnit) =>
  Math.round((isRotation(dof) ? value * 180 / Math.PI : lengthFromMm(value, units)) * 1000) / 1000 || 0;

const nameOf = (assembly: AssemblyDocument, id: string) => assembly.instances.find(item => item.id === id)?.name ?? 'component';

/** The joint a mate is in the tree, or which side of it moves against which where the tree has none. */
function sidesOf(tree: MateTree, mate: Mate): { childId: string; parentId: string; joint: Joint | null } {
  const joint = tree.joints.find(item => item.mate.id === mate.id) ?? null;
  return joint ? { childId: joint.childId, parentId: joint.parentId, joint }
    : { childId: mate.ends[1].instanceId, parentId: mate.ends[0].instanceId, joint: null };
}

/** A joint's limits as the child sees them against its parent. A reversed joint runs the other way. */
function childRange(mate: Mate, dof: Dof, reversed: boolean): [number, number] | null {
  const range = limitsOf(mate, dof);
  return range && reversed ? [-range[1], -range[0]] : range;
}

function rangeText(range: [number, number], dof: Dof, units: AuthoringUnit): string {
  const [low, high] = range.map(value => shown(dof, value, units));
  const unit = isRotation(dof) ? '°' : ` ${units}`;
  return high > 0 && Math.abs(low + high) < 1e-6 ? `±${format(high)}${unit}` : `${format(low)} to ${format(high)}${unit}`;
}

/** One mate in words, such as "Upper arm turns on Base plate, ±90°". */
export function jointSentence(assembly: AssemblyDocument, mate: Mate, units: AuthoringUnit, tree = mateTree(assembly)): string {
  const { childId, parentId, joint } = sidesOf(tree, mate);
  const child = nameOf(assembly, childId), parent = nameOf(assembly, parentId);
  if (mate.kind === 'unspecified') return `${child} is connected to ${parent}`;
  const loop = joint ? '' : ', in a closed loop that is not solved';
  const reversed = joint?.reversed ?? false;
  const ranges = (dofs: Dof[]) => dofs.flatMap(dof => {
    const range = childRange(mate, dof, reversed);
    return range ? [rangeText(range, dof, units)] : [];
  }).map(text => `, ${text}`).join('');
  if (mate.coupling) {
    const leader = assembly.mates.find(item => item.id === mate.coupling!.mateId);
    const pinion = leader ? nameOf(assembly, sidesOf(tree, leader).childId) : 'its pinion';
    return `${child} slides on ${parent} as ${pinion} turns${ranges(['tz'])}${loop}`;
  }
  if (!movableDofs(mate).length) return `${child} ${mate.kind === 'planar' ? 'rests on' : 'is fixed to'} ${parent}${loop}`;
  const words = {
    fastened: ['is fixed to', []], revolute: ['turns on', ['rz']], slider: ['slides on', ['tz']],
    cylindrical: ['slides and turns on', ['tz', 'rz']], planar: ['slides and turns on', ['tx', 'rz']],
  } satisfies Record<typeof mate.kind, [string, Dof[]]>;
  const [verb, dofs] = words[mate.kind];
  return `${child} ${verb} ${parent}${ranges([...dofs])}${loop}`;
}

/** A component and everything that hangs from it. */
function below(tree: MateTree, id: string): string[] {
  const found = [id];
  for (let i = 0; i < found.length; i++) {
    for (const joint of tree.joints) if (joint.parentId === found[i] && !found.includes(joint.childId)) found.push(joint.childId);
  }
  return found;
}

/** Everything that moves when a joint does: what hangs from it, and the racks its turn carries. */
function movedBy(tree: MateTree, joint: Joint): string[] {
  const followers = tree.joints.filter(item => item.mate.coupling?.mateId === joint.mate.id);
  return [...new Set([joint, ...followers].flatMap(item => below(tree, item.childId)))];
}

/** A component and what no joint lets move against it. */
function rigidWith(assembly: AssemblyDocument, tree: MateTree, id: string): string[] {
  if (tree.loops.some(members => members.includes(id))) return groupOf(assembly, id);
  const rigid = tree.joints.filter(joint => !movableDofs(joint.mate).length && !joint.mate.coupling);
  const found = [id];
  for (let i = 0; i < found.length; i++) {
    for (const { parentId, childId } of rigid) {
      const other = parentId === found[i] ? childId : childId === found[i] ? parentId : null;
      if (other && !found.includes(other)) found.push(other);
    }
  }
  return found;
}

/** Where a joint is, in the world, and what is left of its travel. */
function freedomOf(assembly: AssemblyDocument, joint: Joint): Freedom {
  const { mate, reversed } = joint;
  const values = mateValues(assembly, mate);
  const child = new Matrix4().makeRotationZ(values.rz).setPosition(values.tx, values.ty, values.tz);
  if (reversed) child.invert();
  const at = new Vector3().setFromMatrixPosition(child), angle = Math.atan2(child.elements[1], child.elements[0]);
  const now: Record<Dof, number> = { tx: at.x, ty: at.y, tz: at.z, rz: angle };
  const dofs = movableDofs(mate);
  const slides: Freedom['slides'] = {};
  for (const dof of dofs) {
    if (dof === 'rz') continue;
    const range = childRange(mate, dof, reversed);
    slides[dof] = range ? [now[dof] > range[0] + 1e-6, now[dof] < range[1] - 1e-6] : [true, true];
  }
  const range = dofs.includes('rz') ? childRange(mate, 'rz', reversed) : null;
  let turn: Freedom['turn'] = null;
  if (range && range[1] - range[0] < Math.PI * 2 - 1e-6) {
    // The same angle, written inside the range it is limited to.
    const middle = (range[0] + range[1]) / 2;
    turn = { from: range[0], to: range[1], at: now.rz - Math.PI * 2 * Math.round((now.rz - middle) / (Math.PI * 2)) };
  }
  return { dofs, ...jointFrame(assembly, joint), followPartId: joint.childId, turn, slides };
}

function linkOf(assembly: AssemblyDocument, mate: Mate): Link {
  const frames = mateFrames(assembly, mate);
  return {
    id: mate.id,
    round: mate.kind === 'revolute' || mate.kind === 'cylindrical' || mate.kind === 'slider',
    ends: mate.ends.map((end, i) => ({ instanceId: end.instanceId, atMm: frames[i].originMm, axis: frames[i].zAxis })) as Link['ends'],
  };
}

const UNDO = 'Undo takes it back.';
const counted = (count: number) => `${count} mated ${count === 1 ? 'part' : 'parts'}`;

function ofComponent(assembly: AssemblyDocument, id: string, units: AuthoringUnit): Relation | null {
  if (!assembly.instances.some(item => item.id === id)) return null;
  const tree = mateTree(assembly), name = nameOf(assembly, id);
  const driven = drivenJoint(assembly, id);
  const touching = assembly.mates.filter(mate => mate.id === driven?.mate.id || mate.ends.some(end => end.instanceId === id));
  const links = touching.map(mate => linkOf(assembly, mate));
  if (driven) {
    const sentence = jointSentence(assembly, driven.mate, units, tree);
    return {
      moves: movedBy(tree, driven), freedom: freedomOf(assembly, driven), links,
      text: driven.childId === id ? sentence : `${name} moves with ${nameOf(assembly, driven.childId)}: ${sentence}`,
      hint: `Drag to try it. ${UNDO}`,
    };
  }
  if (!staysPut(assembly, id)) {
    const moves = groupOf(assembly, id);
    return {
      moves, freedom: null, links,
      text: moves.length > 1 ? `${name} moves with ${counted(moves.length - 1)}` : `${name} is not mated to anything`,
      hint: `Drag to move it. ${UNDO}`,
    };
  }
  const own = tree.joints.find(item => item.childId === id);
  const text = assembly.instances.find(item => item.id === id)!.grounded ? `${name} is anchored and stays put`
    : own ? `${jointSentence(assembly, own.mate, units, tree)}. It is held where it is.`
      : carryRefusal(assembly, id) ? roleSentence(assembly, id) : `${name} is held in place by the layout`;
  return { moves: rigidWith(assembly, tree, id), freedom: null, links, text, hint: null };
}

function ofMate(assembly: AssemblyDocument, id: string, units: AuthoringUnit): Relation | null {
  const mate = assembly.mates.find(item => item.id === id);
  if (!mate) return null;
  const tree = mateTree(assembly);
  const { childId, joint } = sidesOf(tree, mate);
  const movable = joint && movableDofs(mate).length ? joint : null;
  return {
    moves: movable ? movedBy(tree, movable)
      : mate.coupling ? below(tree, childId)
        : [...new Set(mate.ends.flatMap(end => rigidWith(assembly, tree, end.instanceId)))],
    freedom: movable ? freedomOf(assembly, movable) : null,
    links: [linkOf(assembly, mate)],
    text: jointSentence(assembly, mate, units, tree),
    hint: movable ? `Drag ${nameOf(assembly, childId)} to try it. ${UNDO}` : null,
  };
}

/** What to show for a component or a mate, or null when the assembly no longer has it. */
export function relationOf(assembly: AssemblyDocument, subject: Subject, units: AuthoringUnit): Relation | null {
  return subject.kind === 'mate' ? ofMate(assembly, subject.id, units) : ofComponent(assembly, subject.id, units);
}
