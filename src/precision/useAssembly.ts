import { useEffect, useMemo, useRef, useState } from 'react';
import { Box3, Matrix4, Vector3 } from 'three';
import { editDocument } from './documentFile';
import { nodeInstanceId, templateItemOf } from '../library/breakdown';
import type { LibraryView } from '../library/view';
import { isLibraryPart } from '../library/part';
import { insertPart, referenceTo, sameReference, type AssemblyDocument, type GraspPoint, type Mate, type MateCoupling, type MateDrive, type MateMotion, type PartDocument } from './documents';
import { gripperOf, localPoint, midpoint, setGraspPoint } from './grasp';
import type { DragJoint, FreeDrag } from './jointDrag';
import type { FreeMove } from './SceneController';
import { fitTargets, targetName, type Target } from './snap';
import {
  addMate, addSnapMate, carryGroup, carryRefusal, driveMates, drivenJoint, groupOf, jointFrame, mateRefusal, mateTree, mateValues, movableDofs,
  movedValues, partOf, poseMatrix, removeInstance, removeMate, setGrounded, setMateLimits, type Joint, type JointValues, type MateInput, type SnapMateInput,
} from './mates';
import {
  previewAssembly, previewDuration, previewSlowed, roleNames, setMateCoupling, setMateDrive, setMateMotion, setMotionRole, type MotionRole,
} from './motion';
import type { Subject } from './relations';
import type { Vec3 } from './model';
import { followPart, newerParts } from './nodeParts';
import { baseFeature, solidExtent, solidFeature, type Rebuilt } from './partSolid';
import type { Documents } from './useDocuments';
import { pruneWiring } from './wiring';

/** A component's world bounding box, of its base solid until the kernel has built it. */
export function componentBounds(assembly: AssemblyDocument, instanceId: string, rebuilt?: Rebuilt): Box3 {
  const instance = assembly.instances.find(item => item.id === instanceId)!;
  const part = partOf(assembly, instanceId);
  const { min, max } = solidExtent((solidFeature(part, rebuilt) ?? baseFeature(part))!);
  return new Box3(new Vector3(...min), new Vector3(...max)).applyMatrix4(poseMatrix(instance));
}

/** How far a component's solid reaches along a world direction, low and high, from the eight corners of its box in
 * place. Unlike the world bounding box, it stays exact when the component is turned out of line with the axes. */
export function componentSpanAlong(assembly: AssemblyDocument, instanceId: string, direction: Vector3, rebuilt?: Rebuilt): [number, number] {
  const instance = assembly.instances.find(item => item.id === instanceId)!;
  const part = partOf(assembly, instanceId);
  const { min, max } = solidExtent((solidFeature(part, rebuilt) ?? baseFeature(part))!);
  const pose = poseMatrix(instance);
  const along = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z =>
    new Vector3(x ? max[0] : min[0], y ? max[1] : min[1], z ? max[2] : min[2]).applyMatrix4(pose).dot(direction))));
  return [Math.min(...along), Math.max(...along)];
}

/** A component's own size in millimetres, the sides of its solid's box. It does not change as the component is turned or carried. */
export function componentSize(assembly: AssemblyDocument, instanceId: string, rebuilt?: Rebuilt): Vec3 {
  const { min, max } = solidExtent((solidFeature(partOf(assembly, instanceId), rebuilt) ?? baseFeature(partOf(assembly, instanceId)))!);
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

const INSERT_GAP_MM = 20;

/** A part carried to where it would mate: what the mate is, and what it is called. */
interface SnapPlan extends SnapMateInput { text: string; message: string }

const placeName = (assembly: AssemblyDocument, id: string) => assembly.instances.find(instance => instance.id === id)?.name ?? 'component';

/** The mate that carrying `moving` to `base` makes, and how it reads. */
function snapPlan(assembly: AssemblyDocument, moving: Target, base: Target, { transform, frame }: Pick<SnapMateInput, 'transform' | 'frame'>): SnapPlan {
  const kind = moving.kind === 'face' ? 'planar' : 'cylindrical';
  const [from, to] = [placeName(assembly, moving.instanceId), placeName(assembly, base.instanceId)];
  const pair = `${targetName(moving)} of ${from} to ${targetName(base)} of ${to}`;
  return {
    baseId: base.instanceId, movingId: moving.instanceId, kind, transform, frame,
    text: `${pair[0].toUpperCase()}${pair.slice(1)}. Release to mate.`,
    message: `Mated ${pair}. It is held where it sits; set Motion on the mate to Free to let it ${kind === 'planar' ? 'slide and turn on the face' : 'slide and turn on the axis'}.`,
  };
}

/** Insert beside what is already there. The first component is grounded. `nodeId` is the
 * tree node being placed, when the request came from one. */
export function insertComponent(assembly: AssemblyDocument, part: PartDocument, nodeId?: string): { assembly: AssemblyDocument; instanceId: string } {
  const extent = solidExtent(baseFeature(part)!);
  const occupied = assembly.instances.reduce((box, instance) => box.union(componentBounds(assembly, instance.id)), new Box3());
  const position: Vec3 = occupied.isEmpty() ? [0, 0, 0] : [Math.round((occupied.max.x + INSERT_GAP_MM - extent.min[0]) * 1000) / 1000, 0, 0];
  // A standard node's component takes the node's id, so choosing a library part later swaps it.
  // A library part only fills the node that asks for it.
  const node = assembly.nodes.find(item => (nodeId ? item.id === nodeId : !isLibraryPart(part))
    && item.part?.documentId === part.id && templateItemOf(item) !== null
    && !assembly.instances.some(instance => instance.id === nodeInstanceId(item.id)));
  const names = new Set(assembly.instances.map(instance => instance.name));
  const base = node?.name ?? part.name;
  let name = base;
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
  const inserted = insertPart(assembly, part, position);
  const instance = inserted.instances[inserted.instances.length - 1];
  instance.name = name;
  if (node) instance.id = nodeInstanceId(node.id);
  instance.grounded = assembly.instances.length === 0;
  // A tree node whose part this is now stands for the version just placed.
  followPart(inserted, part, node => node.part!.documentId === part.id);
  // Saving advances the revision, once, like any other edit.
  return { assembly: { ...inserted, revision: assembly.revision, versionId: assembly.versionId }, instanceId: instance.id };
}

/** Move every component pinned to this one's part version onto another saved version of it. */
export function updateComponent(assembly: AssemblyDocument, instanceId: string, part: PartDocument): AssemblyDocument {
  return editDocument(assembly, draft => {
    const pinned = draft.instances.find(instance => instance.id === instanceId)!.reference;
    draft.instances = draft.instances.map(item => sameReference(item.reference, pinned) ? { ...item, reference: referenceTo(part) } : item);
    followPart(draft, part, node => sameReference(node.part!, pinned));
    // The new revision may no longer have a connector or pin that was wired.
    pruneWiring(draft);
  });
}

interface Host {
  /** Run an authoring step; a refused one says why and changes nothing. */
  attempt: (step: () => void) => void;
  selectSolid: (id: string | null) => void;
  selectMate: (id: string | null) => void;
  /** The kernel's solids for parts with cuts, holes or blends. */
  rebuilt: Rebuilt;
  /** The library versions the project pins. */
  library: LibraryView;
}

/** Commands on the active assembly, and the live preview of a joint being dragged. */
export function useAssembly(documents: Documents, { attempt, selectSolid, selectMate, rebuilt, library }: Host) {
  const document = documents.active?.file.document;
  const assembly = document?.kind === 'assembly' ? document : undefined;
  // A preview belongs to the document it was made from, so an edit or Undo under it discards it.
  const [pending, setPending] = useState<{ base: AssemblyDocument; next: AssemblyDocument; label: string; snap?: SnapPlan } | null>(null);
  const preview = pending && pending.base === assembly ? pending : null;
  const [mating, setMating] = useState<{ movingId?: string } | null>(null);
  // The face or hole already clicked while mating, for the assembly it was clicked in.
  const [chosen, setChosen] = useState<{ target: Target; base: AssemblyDocument } | null>(null);
  const firstPick = chosen && chosen.base === assembly && mating ? chosen.target : null;
  const carrying = useRef<string | null>(null);
  const [showCenterOfMass, setShowCenterOfMass] = useState(false);
  // What the relationship overlay is about: the part under the pointer, else the row looked at in the tree.
  const [hovered, setHovered] = useState<string | null>(null);
  const [peeked, setPeeked] = useState<Subject | null>(null);
  // The kinematic preview only poses what is on screen. Any change to the assembly ends it.
  const [run, setRun] = useState<{ base: AssemblyDocument; seconds: number; playing: boolean } | null>(null);
  if (run && run.base !== assembly) setRun(null);
  const running = run && run.base === assembly ? run : null;
  const posed = useMemo(() => running && previewAssembly(running.base, running.seconds), [running]);
  const playing = running?.playing ?? false;
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(), frame = requestAnimationFrame(function tick(now) {
      const passed = Math.max(0, now - last) / 1000;
      last = now;
      setRun(current => current && { ...current, seconds: current.seconds + passed });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  const stopMotion = () => setRun(null);
  const newer = useMemo(() => assembly ? newerParts(assembly, documents.savedDocuments.map(item => item.file.document)) : new Map<string, PartDocument>(),
    [assembly, documents.savedDocuments]);
  const [owner, setOwner] = useState(document?.id);
  if (owner !== document?.id) {
    setOwner(document?.id);
    setPending(null);
    setMating(null);
    setChosen(null);
    setHovered(null);
    setPeeked(null);
  }

  /** One undoable step named `label`. */
  const edit = (label: string, change: (current: AssemblyDocument) => AssemblyDocument, message: string | (() => string) = '') => attempt(() => {
    if (!assembly) return;
    const next = change(assembly);
    documents.apply(next, label, typeof message === 'function' ? message() : message);
  });
  const mateName = (mateId: string) => assembly!.mates.find(mate => mate.id === mateId)!.name;
  /** Show a joint moving without recording a step until it is committed. */
  const show = (mateId: string, values: Partial<JointValues>) => {
    stopMotion();
    if (assembly) setPending({ base: assembly, next: driveMates(assembly, { [mateId]: values }), label: `Move ${mateName(mateId)}` });
  };
  /** Record the joint shown by `show` as one step. */
  const commitPreview = () => {
    if (preview) attempt(() => documents.apply(preview.next, preview.label));
    setPending(null);
  };

  const jointOf = (instanceId: string): { joint: Joint; drag: DragJoint } | null => {
    if (!assembly) return null;
    const joint = drivenJoint(assembly, instanceId);
    return joint && { joint, drag: { dofs: movableDofs(joint.mate), ...jointFrame(assembly, joint) } };
  };

  return {
    library,
    assembly,
    /** Components whose part has a newer saved version, by instance id. */
    newer,
    /** What to display: the assembly, or the drag in progress. */
    shown: preview?.next ?? posed ?? assembly,
    /** A joint is being dragged and not yet recorded. */
    moving: preview !== null,
    mating, showCenterOfMass, setShowCenterOfMass, rebuilt,
    /** The component or mate whose relationships are to be shown, or null. */
    related: hovered ? { kind: 'component', id: hovered } satisfies Subject : peeked,
    /** The pointer came over a component in the view, or left it. */
    hover: setHovered,
    /** A tree row was pointed at or focused, or (null) let go. */
    peek: setPeeked,
    startMate(movingId?: string) { stopMotion(); setChosen(null); setMating({ movingId }); },
    /** Faces and holes are being clicked to mate: the one chosen first, or null before any. Undefined when not mating. */
    matePick: mating ? firstPick : undefined,
    /** Where a dragged part would mate if it were let go now, said in a line. */
    snapping: preview?.snap?.text ?? null,

    /** The kinematic preview in progress, or null. */
    motion: running && {
      seconds: running.seconds, playing: running.playing,
      duration: previewDuration(running.base), slowed: previewSlowed(running.base),
    },
    startMotion(autoplay: boolean) {
      if (!assembly) return;
      setMating(null);
      setPending(null);
      setRun({ base: assembly, seconds: 0, playing: autoplay });
    },
    playMotion(on: boolean) { setRun(current => current && { ...current, playing: on }); },
    seekMotion(seconds: number) { setRun(current => current && { ...current, seconds, playing: false }); },
    stopMotion,
    cancelMate() { setMating(null); setChosen(null); },
    clearPick() { setChosen(null); },
    /** A face or hole was clicked: the first chooses what moves, the second what it mates to. */
    pickMate(target: Target) {
      attempt(() => {
        if (!assembly) return;
        if (!firstPick) { setChosen({ target, base: assembly }); return; }
        if (firstPick.instanceId === target.instanceId) throw Error('Pick a face or hole on a different component.');
        // What is anchored does not move, so the part clicked second comes to it.
        const swap = carryRefusal(assembly, firstPick.instanceId) !== null;
        const [moving, base] = swap ? [target, firstPick] : [firstPick, target];
        const refused = mateRefusal(assembly, base.instanceId, moving.instanceId) ?? carryRefusal(assembly, moving.instanceId);
        if (refused) throw Error(refused);
        const fit = fitTargets(moving, base);
        if (!fit) throw Error('A face mates to a face and a hole to a hole. Pick two of the same kind.');
        const plan = snapPlan(assembly, moving, base, fit);
        const next = addSnapMate(assembly, plan);
        documents.apply(next.assembly, `Mate ${placeName(assembly, moving.instanceId)} to ${placeName(assembly, base.instanceId)}`, plan.message);
        setChosen(null);
        setMating(null);
        selectMate(next.mateId);
      });
    },

    insert(part: PartDocument, nodeId?: string) {
      attempt(() => {
        if (!assembly) return;
        const next = insertComponent(assembly, part, nodeId);
        documents.apply(next.assembly, `Insert ${part.name}`, `Inserted ${part.name}${assembly.instances.length ? '' : ' and anchored it'}.`);
        selectSolid(next.instanceId);
      });
    },
    setRole(instanceId: string, role: MotionRole) {
      const name = assembly!.instances.find(item => item.id === instanceId)!.name;
      edit(`Set ${name} to ${roleNames[role]}`, current => setMotionRole(current, instanceId, role), `${name} is ${role === 'ground' ? 'grounded' : role}.`);
    },
    setMotion(mateId: string, motion: MateMotion) {
      edit(`Set ${mateName(mateId)} to ${roleNames[motion]}`, current => setMateMotion(current, mateId, motion), `${mateName(mateId)} is ${motion}.`);
    },
    setDrive(mateId: string, drive: MateDrive | null) {
      edit(`Edit drive`, current => setMateDrive(current, mateId, drive), 'Drive updated.');
    },
    /** A slider rides a rack turned by a pinion, or (null) moves on its own again. */
    setCoupling(mateId: string, coupling: MateCoupling | null) {
      edit(coupling ? `Make ${mateName(mateId)} follow a pinion` : `Release ${mateName(mateId)} from its pinion`,
        current => setMateCoupling(current, mateId, coupling),
        coupling ? `${mateName(mateId)} follows ${mateName(coupling.mateId)}.` : `${mateName(mateId)} moves on its own.`);
    },
    /** Where the gripper holds a part, given in the assembly's coordinates and kept on the component that holds it. */
    setGrasp(instanceId: string, worldMm: Vec3, basis: GraspPoint['basis']) {
      edit('Set grasp point', current => setGraspPoint(current, { instanceId, atMm: localPoint(current, instanceId, worldMm), basis }), 'Grasp point set.');
    },
    /** The middle between the jaws, where the pads meet the part. */
    graspBetweenJaws() {
      if (!assembly) return;
      const gripper = gripperOf(assembly);
      if (!gripper || gripper.jawIds.length < 2) { attempt(() => { throw Error('Two jaws that follow a pinion are needed to find the middle between them.'); }); return; }
      const centers = gripper.jawIds.map(id => componentBounds(assembly, id, rebuilt).getCenter(new Vector3()).toArray() as Vec3);
      edit('Set grasp point', current => setGraspPoint(current, { instanceId: gripper.bodyId, atMm: localPoint(current, gripper.bodyId, midpoint(centers)), basis: 'between-jaws' }), 'Grasp point set between the jaws.');
    },
    clearGrasp() { edit('Clear grasp point', current => setGraspPoint(current, null), 'Grasp point cleared.'); },
    createMate(input: MateInput) {
      attempt(() => {
        if (!assembly) return;
        const next = addMate(assembly, input, rebuilt);
        documents.apply(next.assembly, 'Add mate', 'Mate added.');
        setMating(null);
        selectMate(next.mateId);
      });
    },
    drive(mateId: string, values: Partial<JointValues>) { edit(`Move ${mateName(mateId)}`, current => driveMates(current, { [mateId]: values })); },
    preview: show,
    commitPreview,
    setLimits(mateId: string, limits: Mate['limits']) { edit('Edit limits', current => setMateLimits(current, mateId, limits), 'Limits updated.'); },
    deleteMate(mateId: string) {
      edit(`Delete ${mateName(mateId)}`, current => removeMate(current, mateId), 'Mate deleted.');
      selectMate(null);
    },
    remove(instanceId: string) {
      edit('Remove component', current => removeInstance(current, instanceId), 'Component removed.');
      // A half-filled mate may name the component that just left.
      setMating(null);
      selectSolid(null);
    },
    ground(instanceId: string, grounded: boolean) {
      const name = placeName(assembly!, instanceId);
      edit(`${grounded ? 'Anchor' : 'Unanchor'} ${name}`, current => setGrounded(current, instanceId, grounded), grounded ? `${name} is anchored. It stays put while other parts are dragged to it.` : `${name} is no longer anchored.`);
    },
    update(instanceId: string, part: PartDocument) {
      let dropped = 0;
      edit('Update component', current => {
        const next = updateComponent(current, instanceId, part);
        const pins = (of: AssemblyDocument) => of.nets.reduce((sum, net) => sum + net.pins.length, 0);
        dropped = pins(current) - pins(next);
        return next;
      }, () => dropped ? `Updated to revision ${part.revision}. Disconnected ${dropped} ${dropped === 1 ? 'pin' : 'pins'} it no longer has.` : `Updated to revision ${part.revision}.`);
    },

    dragStart(instanceId: string): DragJoint | FreeDrag | null {
      const drag = jointOf(instanceId)?.drag ?? null;
      if (drag) { stopMotion(); return drag; }
      // A part no joint moves and nothing anchors is carried, with what is mated to it.
      if (!assembly || carryRefusal(assembly, instanceId)) return null;
      stopMotion();
      carrying.current = null;
      return { free: true, carried: groupOf(assembly, instanceId) };
    },
    /** Whether a drag from this component would move something. Changes nothing. */
    dragHover(instanceId: string): boolean {
      return Boolean(assembly && (drivenJoint(assembly, instanceId) || !carryRefusal(assembly, instanceId)));
    },
    drag(instanceId: string, moved: JointValues) {
      const found = jointOf(instanceId);
      if (!assembly || !found) return;
      const { mate, reversed } = found.joint;
      show(mate.id, movedValues(mateValues(assembly, mate), moved, reversed));
      selectMate(mate.id);
    },
    /** A part carried across the view, snapping to the face or hole it comes to. */
    freeDrag(instanceId: string, move: FreeMove) {
      if (!assembly) return;
      const translate = new Matrix4().makeTranslation(...move.translation);
      // A pair that cannot be mated is not offered, so what is shown is what releasing does.
      const snap = move.snap && !mateRefusal(assembly, move.snap.base.instanceId, instanceId) ? move.snap : null;
      const moving = placeName(assembly, instanceId);
      const plan = snap && snapPlan(assembly, snap.moving, snap.base, { transform: snap.fit.transform.clone().multiply(translate), frame: snap.fit.frame });
      setPending({
        base: assembly,
        next: carryGroup(assembly, instanceId, plan ? plan.transform : translate),
        label: plan ? `Mate ${moving} to ${placeName(assembly, plan.baseId)}` : `Move ${moving}`,
        snap: plan ?? undefined,
      });
      if (carrying.current !== instanceId) {
        carrying.current = instanceId;
        selectSolid(instanceId);
      }
    },
    dragEnd(commit: boolean) {
      const current = preview;
      setPending(null);
      carrying.current = null;
      if (!commit || !current) return;
      attempt(() => {
        if (!current.snap) { documents.apply(current.next, current.label); return; }
        const next = addSnapMate(current.base, current.snap);
        documents.apply(next.assembly, current.label, current.snap.message);
        selectMate(next.mateId);
      });
    },
    /** The joint to draw for a selected mate, or for the one a selected component would drag. */
    marker(selection: { kind: string; id: string } | null): DragJoint | null {
      const current = preview?.next ?? posed ?? assembly;
      if (!current || !selection) return null;
      const { joints } = mateTree(current);
      const joint = selection.kind === 'mate' ? joints.find(item => item.mate.id === selection.id)
        : selection.kind === 'solid' ? drivenJoint(current, selection.id) : null;
      return joint ? { dofs: movableDofs(joint.mate), followPartId: joint.childId, ...jointFrame(current, joint) } : null;
    },
  };
}
export type Assembling = ReturnType<typeof useAssembly>;
