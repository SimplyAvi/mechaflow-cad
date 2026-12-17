import { editDocument } from './documentFile';
import type { AssemblyDocument, Mate, MateCoupling, MateDrive, MateMotion } from './documents';
import {
  clampValues, driveMates, isRotation, limitsOf, mateTree, mateValues, movableDofs, setGrounded,
  type Dof, type Joint, type JointValues, type MateTree,
} from './mates';

/*
 * The motion vocabulary. A component is Ground when it is anchored to the world. Otherwise
 * its role is how it moves against the component it hangs from in the mate tree: Static,
 * Driven or Free. Nothing is stored per component but the grounded flag; the rest is the
 * mate's `motion`. With no mate to hang from, a component floats, which is Free.
 */

export type MotionRole = 'ground' | MateMotion;

export const roleNames: Record<MotionRole, string> = { ground: 'Anchor', static: 'Static', driven: 'Driven', free: 'Free' };
/** As the tree says it: the state a component is in. */
export const roleStates: Record<MotionRole, string> = { ...roleNames, ground: 'Anchored' };
export const mateMotions: MateMotion[] = ['static', 'driven', 'free'];

/** How a mate's joint moves, or null for one that constrains nothing. */
export function jointMotion(mate: Mate): MateMotion | null {
  if (mate.kind === 'unspecified') return null;
  return mate.kind === 'fastened' ? 'static' : mate.motion ?? 'free';
}

export interface ComponentMotion {
  /** Null inside a closed loop of mates, which is not solved. */
  role: MotionRole | null;
  /** The joint it hangs from, unless it is anchored or hangs from nothing. */
  joint: Joint | null;
}

function motionIn(assembly: AssemblyDocument, tree: MateTree, instanceId: string): ComponentMotion {
  if (assembly.instances.find(item => item.id === instanceId)?.grounded) return { role: 'ground', joint: null };
  const joint = tree.joints.find(item => item.childId === instanceId) ?? null;
  if (joint) return { role: jointMotion(joint.mate), joint };
  return { role: tree.loops.some(members => members.includes(instanceId)) ? null : 'free', joint: null };
}

export function componentMotions(assembly: AssemblyDocument): Map<string, ComponentMotion> {
  const tree = mateTree(assembly);
  return new Map(assembly.instances.map(instance => [instance.id, motionIn(assembly, tree, instance.id)]));
}

/** What a component's role means, in a sentence. */
export function roleSentence(assembly: AssemblyDocument, instanceId: string): string {
  const { role, joint } = componentMotions(assembly).get(instanceId)!;
  const name = (id: string) => assembly.instances.find(item => item.id === id)!.name;
  if (role === 'ground') return 'Anchored to the world. It does not move.';
  if (role === null) return 'Part of a closed loop of mates, which keeps its saved placement.';
  if (!joint) {
    return mateTree(assembly).groups.get(instanceId)!.length > 1
      ? 'Nothing grounds it, so it floats and its mates move with it.'
      : 'Not held by ground or a mate, so it floats.';
  }
  const parent = name(joint.parentId);
  if (role === 'static') return `Held to ${parent} by ${joint.mate.name}. It goes where ${parent} goes.`;
  return role === 'driven'
    ? `An actuator moves it against ${parent} at ${joint.mate.name}.`
    : `Moves passively against ${parent} at ${joint.mate.name}.`;
}

/** A drive belongs only to a driven joint, so leaving that state drops it. */
function declare(mate: Mate, motion: MateMotion): void {
  mate.motion = motion;
  if (motion !== 'driven') delete mate.drive;
}

function mateById(assembly: AssemblyDocument, mateId: string): Mate {
  const mate = assembly.mates.find(item => item.id === mateId);
  if (!mate) throw Error('That mate is no longer in the assembly.');
  return mate;
}

export function setMateMotion(assembly: AssemblyDocument, mateId: string, motion: MateMotion): AssemblyDocument {
  return editDocument(assembly, draft => {
    const mate = mateById(draft, mateId);
    if (mate.kind === 'unspecified') throw Error('This connection constrains nothing, so it has no motion to declare.');
    if (mate.kind === 'fastened' && motion !== 'static') throw Error(`${mate.name} is fastened, so it cannot move. A revolute or slider mate can.`);
    declare(mate, motion);
  });
}

/** Ground anchors a component. The other roles release it and declare the joint it hangs from. */
export function setMotionRole(assembly: AssemblyDocument, instanceId: string, role: MotionRole): AssemblyDocument {
  if (role === 'ground') return setGrounded(assembly, instanceId, true);
  const released = setGrounded(assembly, instanceId, false);
  const name = released.instances.find(item => item.id === instanceId)!.name;
  const { joint } = motionIn(released, mateTree(released), instanceId);
  if (joint) return setMateMotion(released, joint.mate.id, role);
  if (role !== 'free') throw Error(`${name} has no mate to move against. Mate it to another component first.`);
  return released;
}

export function setMateDrive(assembly: AssemblyDocument, mateId: string, drive: MateDrive | null): AssemblyDocument {
  return editDocument(assembly, draft => {
    const mate = mateById(draft, mateId);
    if (drive) mate.drive = drive;
    else delete mate.drive;
  });
}

/** Why a slider cannot follow a pinion's turn, or null. */
export function couplingRefusal(assembly: AssemblyDocument, mateId: string, leaderId: string): string | null {
  const mate = assembly.mates.find(item => item.id === mateId), leader = assembly.mates.find(item => item.id === leaderId);
  if (!mate || !leader) return 'That mate is no longer in the assembly.';
  if (mate.kind !== 'slider') return `${mate.name} is not a slider. Only a slider can ride a rack.`;
  if (leader.kind !== 'revolute') return `${leader.name} is not a revolute mate, so it has no turn for a pinion to carry.`;
  if (leader.coupling) return `${leader.name} is itself a rack that follows another turn.`;
  if (assembly.mates.some(item => item.coupling?.mateId === mateId)) return `${mate.name} is the turn of a pinion that other sliders follow.`;
  return null;
}

/** A slider rides a rack turned by a pinion: its travel is the pinion radius times the turn of `coupling.mateId`.
 * It is moved by that turn from then on, so it is Driven and has no drive of its own. Null lets it move on its own again. */
export function setMateCoupling(assembly: AssemblyDocument, mateId: string, coupling: MateCoupling | null): AssemblyDocument {
  return editDocument(assembly, draft => {
    const mate = mateById(draft, mateId);
    if (!coupling) { delete mate.coupling; return; }
    if (!(coupling.pinionRadiusMm > 0) || !Number.isFinite(coupling.pinionRadiusMm)) throw Error('The pinion radius must be a number above zero.');
    const refused = couplingRefusal(draft, mateId, coupling.mateId);
    if (refused) throw Error(refused);
    mate.coupling = { mateId: coupling.mateId, pinionRadiusMm: coupling.pinionRadiusMm, ...coupling.opposite ? { opposite: true } : {} };
    mate.motion = 'driven';
    delete mate.drive;
    // The jaw goes where the pinion's turn puts it, now rather than at the next move.
    const next = driveMates(draft);
    draft.instances = next.instances;
    draft.mates = next.mates;
  });
}

const speedOf = (mate: Mate, dof: Dof) => (isRotation(dof) ? mate.drive?.rotationRadPerS : mate.drive?.translationMmPerS) ?? null;
export const driveRangeOf = (mate: Mate, dof: Dof) => (isRotation(dof) ? mate.drive?.rotationRad : mate.drive?.translationMm) ?? null;

/** Whether a drive asks to go where the joint's limits do not let it. */
export function drivePastLimits(mate: Mate): boolean {
  return movableDofs(mate).some(dof => {
    const asked = driveRangeOf(mate, dof), limit = limitsOf(mate, dof);
    return asked !== null && limit !== null && (asked[0] < limit[0] - 1e-9 || asked[1] > limit[1] + 1e-9);
  });
}

/* The kinematic preview. It only reads the assembly: every moving joint sweeps the range it
 * is allowed, the solver places the components, and nothing is saved. No forces, gravity or
 * collisions. */

/** Without a declared speed, and the fastest a declared one is shown: faster only aliases. */
const PREVIEW_SPEED = { rotation: Math.PI / 4, translation: 30 };
export const PREVIEW_SPEED_CAP = { rotation: Math.PI, translation: 200 };
/** How far an unlimited slide is shown each way. */
const OPEN_TRAVEL_MM = 25;

export const movingJoints = (assembly: AssemblyDocument): Joint[] => mateTree(assembly).joints.filter(joint => movableDofs(joint.mate).length);

/** The range a joint sweeps in the preview, or null to keep turning. */
function sweepRange(mate: Mate, dof: Dof, current: number): [number, number] | null {
  const limit = limitsOf(mate, dof), asked = driveRangeOf(mate, dof);
  if (asked) {
    if (!limit) return asked;
    const low = Math.max(asked[0], limit[0]), high = Math.min(asked[1], limit[1]);
    return low <= high ? [low, high] : limit;
  }
  if (limit) return limit;
  return isRotation(dof) ? null : [current - OPEN_TRAVEL_MM, current + OPEN_TRAVEL_MM];
}

function previewSpeed(mate: Mate, dof: Dof): number {
  const sort = isRotation(dof) ? 'rotation' : 'translation';
  return Math.min(speedOf(mate, dof) ?? PREVIEW_SPEED[sort], PREVIEW_SPEED_CAP[sort]);
}

/** Where one freedom is `seconds` in: there and back across its range, starting where it is. */
function swept(mate: Mate, dof: Dof, current: number, seconds: number): number {
  const range = sweepRange(mate, dof, current), travelled = previewSpeed(mate, dof) * seconds;
  if (!range) return current + travelled;
  const [low, high] = range, span = high - low;
  if (span <= 0) return low;
  const at = (Math.min(high, Math.max(low, current)) - low + travelled) % (span * 2);
  return at <= span ? low + at : high - (at - span);
}

/** Every moving joint's values `seconds` into the preview. */
export function previewValues(assembly: AssemblyDocument, seconds: number): Record<string, Partial<JointValues>> {
  return Object.fromEntries(movingJoints(assembly).map(({ mate }) => {
    const now = clampValues(mate, mateValues(assembly, mate));
    return [mate.id, Object.fromEntries(movableDofs(mate).map(dof => [dof, swept(mate, dof, now[dof], seconds)]))];
  }));
}

/** The assembly as the preview shows it. A view, never to be saved. */
export function previewAssembly(assembly: AssemblyDocument, seconds: number): AssemblyDocument {
  return driveMates(assembly, previewValues(assembly, seconds));
}

/** Seconds until the slowest joint is back where it began: the length of the scrubber. */
export function previewDuration(assembly: AssemblyDocument): number {
  const periods = movingJoints(assembly).flatMap(({ mate }) => {
    const now = mateValues(assembly, mate);
    return movableDofs(mate).map(dof => {
      const range = sweepRange(mate, dof, now[dof]);
      return (range ? (range[1] - range[0]) * 2 : Math.PI * 2) / previewSpeed(mate, dof);
    });
  });
  return Math.min(60, Math.max(1, ...periods));
}

/** True when a declared speed is too fast to show as it is. */
export function previewSlowed(assembly: AssemblyDocument): boolean {
  return movingJoints(assembly).some(({ mate }) => movableDofs(mate).some(dof =>
    (speedOf(mate, dof) ?? 0) > PREVIEW_SPEED_CAP[isRotation(dof) ? 'rotation' : 'translation']));
}
