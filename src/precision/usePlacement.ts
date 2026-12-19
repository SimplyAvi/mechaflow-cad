import { useMemo, useState } from 'react';
import { Box3, Vector3 } from 'three';
import { mountOn } from '../layout/mounts';
import { nodeInstanceId, recordPlacement } from '../library/breakdown';
import type { WithFitNote } from '../library/holeFit';
import { isLibraryPart } from '../library/part';
import { itemFor, sharedView } from '../library/view';
import { identity, resolvePart, type AssemblyDocument } from './documents';
import { addSnapMate, carryGroup, mateRefusal } from './mates';
import type { Vec3 } from './model';
import { partExtent } from './partSolid';
import { footOf, restAt, turned, turnedBox, turnRotation, unturned, type Aim, type Axis, type Turn } from './placement';
import { choicesFor, jointInput } from './pickedJoint';
import { jointMade, snapPlan } from './snapPlan';
import type { PlaceSource } from './placeSources';
import type { Documents } from './useDocuments';

/** How a part got onto the cursor. A drag ends with the button's release; an insert with a click. */
export type PlaceVia = 'insert' | 'drag';

interface Held {
  /** Which copy is in hand, so the bar and the focus know a new one. */
  key: string;
  /** The assembly it is being placed in. */
  owner: string;
  source: PlaceSource;
  via: PlaceVia;
  /** Copies already placed, of `source.count`. */
  done: number;
  turn: Turn;
  positionMm: Vec3;
  snap: Aim['snap'];
  /** The layout joint it stands on, and how that turns it. */
  mount?: Aim['mount'];
  /** The pointer put it where it is, rather than a nudge or a typed position. */
  aimed: boolean;
  /** What was on screen before `owner` was started to take this part, so not inserting it goes back there. */
  back?: string | null;
}

/** What is riding the cursor, for the view and the placement bar. */
export interface Carried {
  key: string;
  instanceId: string;
  name: string;
  via: PlaceVia;
  /** Which copy this is and how many there are. */
  number: number;
  total: number;
  turn: Turn;
  positionMm: Vec3;
  /** What letting go here would mate, or null. */
  snap: Aim['snap'];
  /** The same, said in a line. */
  snapping: string | null;
  /** How it can stand on a layout joint, when the assembly has any: a motor by its shaft, anything else by its middle. */
  mounts?: 'shaft' | 'middle';
  mount?: Aim['mount'];
  /** The pointer put it where it is, rather than a nudge or a typed position. */
  aimed: boolean;
}

interface Host {
  attempt: (step: () => void) => void;
  /** What a new join says, with a word when the two sizes do not suit each other. */
  withFitNote: WithFitNote;
  onPlaced: (instanceId: string) => void;
  /** The assembly `owner` was started for a part that was then not inserted: take it away and show `back`. */
  onAbandon: (owner: string, back: string | null) => void;
  /** A sketch is open, so nothing can be placed. */
  locked: boolean;
}

/** The part with its pose as held, and the box of its solid about its own origin. */
interface Built { assembly: AssemblyDocument; instanceId: string; box: Box3; library: boolean }

function build(target: AssemblyDocument, source: PlaceSource, key: string): Built {
  const made = source.build(target);
  const instance = made.assembly.instances.find(item => item.id === made.instanceId)!;
  // A tree node's component keeps the node's id; any other keeps one id for as long as it is held.
  if (!target.nodes.some(node => nodeInstanceId(node.id) === instance.id)) instance.id = key;
  const part = resolvePart(made.assembly, instance.reference);
  const { min, max } = partExtent(part)!;
  return { assembly: made.assembly, instanceId: instance.id, box: new Box3(new Vector3(...min), new Vector3(...max)), library: isLibraryPart(part) };
}

/** A motor with a shaft stands on a joint by it; the library's motor bodies run back from their mounting face. */
function mountsAs(built: Built): 'shaft' | 'middle' | undefined {
  if (!built.assembly.layout?.points.some(point => point.joint)) return undefined;
  const instance = built.assembly.instances.find(item => item.id === built.instanceId)!;
  const item = itemFor(resolvePart(built.assembly, instance.reference), sharedView);
  return item?.category === 'motor' && item.geometry.kind === 'stack' ? 'shaft' : 'middle';
}
const posed = (built: Built, positionMm: Vec3, turn: Turn): AssemblyDocument => ({
  ...built.assembly,
  instances: built.assembly.instances.map(item => item.id === built.instanceId ? { ...item, positionMm, rotationRad: turnRotation(turn) } : item),
});

/** Where Escape puts it: the part's own origin on the assembly's. A library part's origin is inside it, so it is stood on the floor. */
const atOrigin = (built: Built, turn: Turn): Vec3 => built.library ? [0, 0, -turnedBox(built.box, turn).min.z || 0] : [0, 0, 0];

const layoutName = (assembly: AssemblyDocument, pointId: string) => assembly.layout?.points.find(point => point.id === pointId)?.name ?? 'the joint';

/** A part held on the cursor until it is put down. Nothing is recorded before then. */
export function usePlacement(documents: Documents, { attempt, withFitNote, onPlaced, onAbandon, locked }: Host) {
  const document = documents.active?.file.document;
  const assembly = document?.kind === 'assembly' ? document : undefined;
  const [state, setState] = useState<Held | null>(null);
  // Switching documents or starting a sketch puts it away.
  if (state && (locked || document?.id !== state.owner)) setState(null);
  const held = state && !locked && document?.id === state.owner ? state : null;

  const source = held?.source, key = held?.key;
  const built = useMemo(() => {
    if (!assembly || !source || !key) return null;
    try { return build(assembly, source, key); } catch { return null; }
  }, [assembly, source, key]);
  // What it was built from has gone, such as the tree node it was chosen for.
  if (held && assembly && !built) setState(null);

  const snap = held?.snap && built && !mateRefusal(built.assembly, held.snap.base.instanceId, built.instanceId) ? held.snap : null;
  const shown = useMemo(() => {
    if (!held || !built) return null;
    const pose = posed(built, held.positionMm, held.mount?.turn ?? held.turn);
    return snap ? carryGroup(pose, built.instanceId, snap.fit.transform) : pose;
  }, [built, held, snap]);

  const carried: Carried | null = held && built && shown ? {
    key: held.key, instanceId: built.instanceId, name: held.source.name, via: held.via, number: held.done + 1, total: held.source.count,
    turn: held.turn, positionMm: shown.instances.find(item => item.id === built.instanceId)!.positionMm,
    aimed: held.aimed, snap, mounts: mountsAs(built), mount: held.mount,
    snapping: snap ? snapPlan(shown, snap, held.via === 'drag' ? 'Drop to mate.' : 'Click to mate.').text
      : held.mount ? `${held.via === 'drag' ? 'Drop' : 'Click'} to mount on ${layoutName(built.assembly, held.mount.pointId)}.` : null,
  } : null;

  /** Record it where `aim` says, as one step, and pick up the next copy if there are more. */
  const put = (aim: Aim, last: boolean) => attempt(() => {
    if (!held || !built || !assembly) return;
    const pose = posed(built, aim.positionMm, aim.mount?.turn ?? held.turn);
    const { instanceId } = built;
    const mated = aim.snap && !mateRefusal(pose, aim.snap.base.instanceId, instanceId) ? aim.snap : null;
    const choice = mated && choicesFor(mated.base.kind)[0];
    const snapped = mated && choice ? addSnapMate(pose, jointInput(mated, choice)) : null;
    const placed = recordPlacement(snapped?.assembly ?? pose, instanceId, snapped?.mateId);
    const next = aim.mount ? mountOn(placed, instanceId, aim.mount.pointId) : placed;
    const where = aim.mount ? ` Mounted on ${layoutName(placed, aim.mount.pointId)}.` : '';
    const { count, label, message } = held.source;
    const which = count > 1 ? ` ${held.done + 1} of ${count} placed.` : '';
    const left = count - held.done - 1;
    const rest = !left ? '' : last ? ` The other ${left} ${left === 1 ? 'was' : 'were'} not inserted.` : ' Click to place the next one.';
    documents.apply(next, label, `${message(assembly)}${mated && choice && snapped ? ` ${withFitNote(snapped, jointMade(pose, mated, choice))}` : ''}${where}${which}${rest}`);
    if (!held.source.keepsSelection) onPlaced(instanceId);
    setState(left && !last ? { ...held, key: identity(), done: held.done + 1, positionMm: aim.positionMm, snap: null, mount: undefined } : null);
  });

  return {
    carried,
    /** The assembly with the held part in it, to draw, or null. */
    assembly: shown,
    /** Take a part in hand. Without an assembly on screen, one is started to take it, unless the part cannot be built. */
    start(next: PlaceSource, via: PlaceVia) {
      if (locked) return;
      attempt(() => {
        let target = assembly;
        const back = !target ? document?.id ?? null : held?.done ? undefined : held?.back;
        let made: Built | undefined;
        if (!target) documents.startAssembly(blank => {
          made = build(blank, next, identity());
          target = blank;
          return blank;
        },
          'Start assembly', 'Started an assembly. Click in the view to place the part.');
        const placed = made ?? build(target!, next, identity());
        setState({ key: identity(), owner: target!.id, source: next, via, done: 0, turn: unturned, positionMm: atOrigin(placed, unturned), snap: null, aimed: false, ...back !== undefined && { back } });
      });
    },
    aim(aim: Aim) { setState(current => current && { ...current, positionMm: aim.positionMm, snap: aim.snap, mount: aim.mount, aimed: true }); },
    /** Put it down where the pointer says, or where it is now. */
    drop(aim?: Aim) {
      if (held) put(aim ?? { positionMm: held.positionMm, snap: held.snap, mount: held.mount }, false);
    },
    /** Put it at the origin and take nothing further in hand. */
    dropAtOrigin() {
      if (held && built) put({ positionMm: atOrigin(built, held.turn), snap: null }, true);
    },
    cancel() { setState(null); },
    /** Not insert it after all. An assembly started only to take it is taken away again. */
    abandon() {
      if (held && held.back !== undefined && !held.done) onAbandon(held.owner, held.back);
      setState(null);
    },
    /** A quarter turn about the part's middle, keeping it standing on the same spot. */
    turn(axis: Axis, quarters: 1 | -1) {
      if (!held || !built || !carried) return;
      const turn = turned(held.turn, axis, quarters);
      setState({ ...held, turn, positionMm: restAt(built.box, turn, footOf(built.box, held.turn, carried.positionMm)), snap: null, mount: undefined });
    },
    /** Set the origin exactly, which leaves any snap. */
    moveTo(positionMm: Vec3) {
      if (held) setState({ ...held, positionMm, snap: null, mount: undefined, aimed: false });
    },
    nudge(by: Vec3) {
      if (!held || !carried) return;
      const [x, y, z] = carried.positionMm.map((value, i) => Math.round((value + by[i]) * 1000) / 1000);
      setState({ ...held, positionMm: [x, y, z], snap: null, mount: undefined, aimed: false });
    },
  };
}
export type Placement = ReturnType<typeof usePlacement>;
