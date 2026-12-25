import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box3, Matrix4, Vector3 } from 'three';
import { editDocument } from './documentFile';
import { layoutOf, pointOf } from '../layout/geometry';
import { mountJoints, mountOf, mountOn, staysPut } from '../layout/mounts';
import type { LibraryView } from '../library/view';
import type { WithFitNote } from '../library/holeFit';
import { referenceTo, resolvePart, sameReference, type AssemblyDocument, type GraspPoint, type Mate, type MateCoupling, type MateDrive, type MateMotion, type PartDocument, type WristControl } from './documents';
import {
  addWristControl, asSaved, jawNow, removeWristControl, setWristControl, stepWrist, wristAsked, wristDrive, wristPose, type WristSim,
} from './wrist';
import { gripperOf, localPoint, midpoint, setGraspPoint } from './grasp';
import type { DragJoint, FreeDrag, Point } from './jointDrag';
import { atStop, fullTurn, ghostsAt, movedBy, nearerStop, rangeDof, rangeJoint, sameStop, withRange, type GhostPose } from './jointRange';
import type { FreeMove } from './SceneController';
import { choiceLabel, choicesFor, jointChoices, jointInput, type JointChoice, type PickedPair } from './pickedJoint';
import { fitTargets, type Target } from './snap';
import { jointMade, jointText, placeName, snapPlan, type SnapPlan } from './snapPlan';
import { savedPartSource, type PlaceSource } from './placeSources';
import {
  addMate, addSnapMate, carryGroup, carryRefusal, driveMates, drivenJoint, groupOf, jointFrame, mateRefusal, mateTree, mateValues, movableDofs,
  movedValues, partOf, poseMatrix, removeInstance, removeMate, setGrounded, setMateLimits, type Dof, type Joint, type JointValues, type MateInput,
} from './mates';
import {
  previewAssembly, previewDuration, previewSlowed, roleNames, setMateCoupling, setMateDrive, setMateMotion, setMotionRole, type MotionRole,
} from './motion';
import type { Subject } from './relations';
import type { Vec3 } from './model';
import { followPart, newerParts } from './nodeParts';
import { partExtent, type Rebuilt } from './partSolid';
import { posedAssembly, simAt, type HandScene } from '../measure/hand/sim';
import type { Documents } from './useDocuments';
import { pruneWiring } from './wiring';

/** A component's world bounding box, of its base solid until the kernel has built it. */
export function componentBounds(assembly: AssemblyDocument, instanceId: string, rebuilt?: Rebuilt): Box3 {
  const instance = assembly.instances.find(item => item.id === instanceId)!;
  const part = partOf(assembly, instanceId);
  const { min, max } = partExtent(part, rebuilt)!;
  return new Box3(new Vector3(...min), new Vector3(...max)).applyMatrix4(poseMatrix(instance));
}

/** How far a component's solid reaches along a world direction, low and high, from the eight corners of its box in
 * place. Unlike the world bounding box, it stays exact when the component is turned out of line with the axes. */
export function componentSpanAlong(assembly: AssemblyDocument, instanceId: string, direction: Vector3, rebuilt?: Rebuilt): [number, number] {
  const instance = assembly.instances.find(item => item.id === instanceId)!;
  const part = partOf(assembly, instanceId);
  const { min, max } = partExtent(part, rebuilt)!;
  const pose = poseMatrix(instance);
  const along = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z =>
    new Vector3(x ? max[0] : min[0], y ? max[1] : min[1], z ? max[2] : min[2]).applyMatrix4(pose).dot(direction))));
  return [Math.min(...along), Math.max(...along)];
}

/** A component's own size in millimetres, the sides of its solid's box. It does not change as the component is turned or carried. */
export function componentSize(assembly: AssemblyDocument, instanceId: string, rebuilt?: Rebuilt): Vec3 {
  const { min, max } = partExtent(partOf(assembly, instanceId), rebuilt)!;
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

/** A joint just made by picking or dropping, while its choice can still be changed. */
interface Joined {
  /** The assembly it was made in and the one it made. Anything else ends the choosing. */
  before: AssemblyDocument;
  after: AssemblyDocument;
  pair: PickedPair;
  choice: JointChoice;
  mateId: string;
  /** Where the pointer was, in canvas pixels, when it is known. */
  at: Point | null;
}

/** A range being set by dragging a joint's part to each end stop, then shown until something else happens. */
interface Ranging { mateId: string; on: AssemblyDocument; stops: number[]; problem?: string; moved?: number }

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
  /** Take a part in hand, to be put where the user points. */
  place: (source: PlaceSource) => void;
  /** Put away a part in hand: another command has taken over the view. */
  cancelPlacement: () => void;
  /** What a new join says, with a word when the two sizes do not suit each other. */
  withFitNote: WithFitNote;
}

/** Commands on the active assembly, and the live preview of a joint being dragged. */
export function useAssembly(documents: Documents, { attempt, selectSolid, selectMate, rebuilt, library, place, cancelPlacement, withFitNote }: Host) {
  const document = documents.active?.file.document;
  const assembly = document?.kind === 'assembly' ? document : undefined;
  // A preview belongs to the document it was made from, so an edit or Undo under it discards it.
  const [pending, setPending] = useState<{
    base: AssemblyDocument; next: AssemblyDocument; label: string; snap?: SnapPlan; stop?: number;
    /** What letting go does, and what is said once it is done. */
    hint?: string; message?: string;
    /** Letting go here changes nothing. */
    returns?: boolean;
  } | null>(null);
  const preview = pending && pending.base === assembly ? pending : null;
  const [joined, setJoined] = useState<Joined | null>(null);
  if (joined && joined.after !== assembly) setJoined(null);
  const [ranging, setRanging] = useState<Ranging | null>(null);
  if (ranging && ranging.on !== assembly) setRanging(null);
  const range = ranging && ranging.on === assembly ? ranging : null;
  /** The range while its stops are still being dragged. */
  const stopping = range && range.stops.length < 2 ? range : null;
  const [mating, setMating] = useState<{ movingId?: string } | null>(null);
  // The face, hole or edge already clicked while mating, for the assembly it was clicked in.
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
  // After the first stop the part waits there, so the second drag carries on from it.
  const held = useMemo(() => stopping?.stops.length ? atStop(stopping.on, stopping.mateId, stopping.stops[0]) : null, [stopping]);
  const ghosts = useMemo<GhostPose[]>(() => range ? range.stops.flatMap(value => ghostsAt(range.on, range.mateId, value)) : [], [range]);
  // The hand assist's cup grab poses the screen only, as the kinematic preview does, and any change to the assembly ends it.
  const [handRun, setHandRun] = useState<{ base: AssemblyDocument; scene: HandScene; seconds: number; playing: boolean } | null>(null);
  if (handRun && handRun.base !== assembly) setHandRun(null);
  const handRunning = handRun && handRun.base === assembly ? handRun : null;
  const handState = useMemo(() => handRunning && simAt(handRunning.scene, handRunning.seconds), [handRunning]);
  const handPosed = useMemo(() => handRunning && handState ? posedAssembly(handRunning.scene, handRunning.base, handState) : null, [handRunning, handState]);
  const handPlaying = handRunning?.playing ?? false;
  useEffect(() => {
    if (!handPlaying) return;
    let last = performance.now(), frame = requestAnimationFrame(function tick(now) {
      const passed = Math.max(0, now - last) / 1000;
      last = now;
      // It stops at the end, where it can be played again from the start.
      setHandRun(current => current && (current.seconds + passed >= current.scene.durationS
        ? { ...current, seconds: current.scene.durationS, playing: false } : { ...current, seconds: current.seconds + passed }));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [handPlaying]);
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
  // The wrist preview: a wrist angle, what it has asked of the gripper and where the jaws have got to. It poses the
  // screen only, and outlives an edit, so a changed setting is felt at once. Until the wrist has asked for something
  // the gripper is the design's, read afresh from each edit.
  const [wristRun, setWristRun] = useState<{ owner: string; sim: WristSim; asked: boolean; instant: boolean } | null>(null);
  const wristShown = wristRun && wristRun.owner === assembly?.id ? wristRun : null;
  // Whatever starts to edit the assembly ends both previews, so it works on the parts where they really are.
  const stopMotion = () => { setRun(null); setWristRun(null); setHandRun(null); };
  const watching = wristShown !== null, asked = wristShown?.asked ?? false, jaw = wristShown?.sim.jaw ?? 0;
  // `rebuilt` is a new function on every render: the drive is worked out again only when a solid it reads changes, or
  // the posed assembly and the playback's clock would start over each frame.
  const solids = watching && assembly ? assembly.instances.map(instance => rebuilt(resolvePart(assembly, instance.reference))?.revision).join() : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the solids `rebuilt` hands back.
  const drive = useMemo(() => watching && assembly ? wristDrive(assembly, rebuilt, library) : null, [watching, assembly, solids, library]);
  const control = assembly?.wristControl;
  const driven = drive && !('why' in drive) ? drive : null;
  const savedJaw = useMemo(() => assembly && driven ? jawNow(assembly, driven) : 0, [assembly, driven]);
  // A drag in progress is posed too, so the jaws stay where the wrist has them. Only the screen is: what is recorded
  // comes from the preview itself.
  const wristPosed = useMemo(() => assembly && control && driven && asked ? wristPose(preview?.next ?? assembly, driven, jaw) : null, [assembly, preview, control, driven, asked, jaw]);
  const closeWrist = useCallback(() => setWristRun(null), []);
  /** The parts the wrist preview is moving, which the pointer does not take hold of while it does. */
  const wristHolds = (instanceId: string): boolean => Boolean(assembly && driven
    && (driven.gripper.jawIds.includes(instanceId) || drivenJoint(assembly, instanceId)?.mate.id === driven.gripper.pinionMateId));
  /** Whether the wrist preview shows a part somewhere other than where the design has it. */
  const wristMoved = (instanceId: string): boolean => {
    if (!wristPosed || !assembly) return false;
    const [seen, saved] = [wristPosed, assembly].map(of => poseMatrix(of.instances.find(item => item.id === instanceId)!).elements);
    return seen.some((value, at) => Math.abs(value - saved[at]) > 1e-6);
  };
  const ticking = Boolean(control && driven && wristShown);
  useEffect(() => {
    if (!ticking || !control || !driven) return;
    let last = performance.now(), frame = requestAnimationFrame(function tick(now) {
      // A hidden tab hands back one long frame, which must not stand in for a held wrist.
      const passed = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      setWristRun(current => {
        if (!current) return current;
        const from = current.asked ? current.sim : asSaved(current.sim, savedJaw);
        const next = stepWrist(control, from, passed, current.instant ? 0 : driven.travelS);
        if (!current.asked) {
          if (wristAsked(control, next)) return { ...current, sim: next, asked: true };
          return next.raisedS === current.sim.raisedS ? current : { ...current, sim: { ...current.sim, raisedS: next.raisedS } };
        }
        const still = next.jaw === current.sim.jaw && next.hand === current.sim.hand && next.raisedS === current.sim.raisedS;
        return still ? current : { ...current, sim: next };
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [ticking, control, driven, savedJaw]);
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

  /** The joint whose range is being dragged, when this component is one it moves. */
  const rangeDrag = (instanceId: string): { joint: Joint; drag: DragJoint; dof: Dof } | null => {
    if (!stopping) return null;
    const found = rangeJoint(stopping.on, stopping.mateId);
    if (!found || !movedBy(stopping.on, stopping.mateId).has(instanceId)) return null;
    return { ...found, drag: { dofs: [found.dof], ...jointFrame(stopping.on, found.joint) } };
  };

  /** Join what was picked or dropped, with the inferred joint, and offer the others. */
  const join = (on: AssemblyDocument, pair: PickedPair, at: Point | null) => {
    const [choice] = choicesFor(pair.base.kind);
    const next = addSnapMate(on, jointInput(pair, choice));
    const after = documents.apply(next.assembly, `Mate ${placeName(on, pair.moving.instanceId)} to ${placeName(on, pair.base.instanceId)}`, withFitNote(next, jointMade(on, pair, choice)));
    setRanging(null);
    setJoined(after?.kind === 'assembly' ? { before: on, after, pair, choice, mateId: next.mateId, at } : null);
    selectMate(next.mateId);
  };

  const jointOf = (instanceId: string): { joint: Joint; drag: DragJoint } | null => {
    if (!assembly) return null;
    const joint = drivenJoint(assembly, instanceId);
    return joint && { joint, drag: { dofs: movableDofs(joint.mate), ...jointFrame(assembly, joint) } };
  };

  /** The joints of the layout a component can be dragged to: one that stands on a joint, or that nothing holds. */
  const mountsFor = (on: AssemblyDocument, instanceId: string): string[] =>
    mountOf(on.instances.find(item => item.id === instanceId)!) || !(drivenJoint(on, instanceId) || staysPut(on, instanceId)) ? mountJoints(on, instanceId) : [];

  return {
    library,
    assembly,
    /** Components whose part has a newer saved version, by instance id. */
    newer,
    /** What to display: the assembly, a preview of it moving, or the drag in progress, which the wrist preview poses too. */
    shown: handPosed ?? wristPosed ?? preview?.next ?? posed ?? held ?? assembly,
    /** A joint is being dragged and not yet recorded. */
    moving: preview !== null,
    mating, showCenterOfMass, setShowCenterOfMass, rebuilt,
    /** The component or mate whose relationships are to be shown, or null. */
    related: hovered ? { kind: 'component', id: hovered } satisfies Subject : peeked,
    /** The pointer came over a component in the view, or left it. */
    hover: setHovered,
    /** A tree row was pointed at or focused, or (null) let go. */
    peek: setPeeked,
    startMate(movingId?: string) { cancelPlacement(); stopMotion(); setChosen(null); setJoined(null); setRanging(null); setMating({ movingId }); },

    /** The joint just made by picking or dropping, with what else it could be; null once anything else happens. */
    joined: joined && joined.after === assembly && !preview ? {
      at: joined.at, mateId: joined.mateId, choice: joined.choice,
      choices: choicesFor(joined.pair.base.kind).map(choice => ({ choice, label: choiceLabel(choice, joined.pair.base) })),
      text: jointText(joined.before, joined.pair, joined.choice),
      hint: jointChoices[joined.choice].hint,
      canRange: rangeJoint(assembly, joined.mateId) !== null,
    } : null,
    /** Make the joint just made another one of its choices, as the same step. */
    chooseJoint(choice: JointChoice) {
      attempt(() => {
        if (!joined || joined.choice === choice) return;
        const next = addSnapMate(joined.before, { ...jointInput(joined.pair, choice), mateId: joined.mateId });
        const after = documents.amend(joined.after, next.assembly, withFitNote(next, jointMade(joined.before, joined.pair, choice)));
        if (after?.kind === 'assembly') setJoined({ ...joined, after, choice });
      });
    },
    closeJoin() { setJoined(null); },

    /** The range being set by dragging, or just set; null otherwise. */
    ranging: range && (() => {
      const found = rangeJoint(range.on, range.mateId);
      if (!found) return null;
      const { joint, dof } = found, [first, second] = range.stops;
      return {
        mateId: range.mateId, mateName: joint.mate.name, partName: placeName(range.on, joint.childId), childId: joint.childId,
        dof, stops: range.stops, problem: range.problem, free: second !== undefined && fullTurn(dof, first, second), moved: range.moved,
      };
    })(),
    /** Whether a joint's range can be set by dragging: it only turns or slides and does not close a loop. */
    canRange: (mateId: string) => assembly !== undefined && rangeJoint(assembly, mateId) !== null,
    /** Where the dragged end stops put the parts. */
    ghosts,
    startRange(mateId: string) {
      if (!assembly || !rangeJoint(assembly, mateId)) return;
      cancelPlacement();
      stopMotion();
      setMating(null);
      setChosen(null);
      setJoined(null);
      setPending(null);
      setRanging({ mateId, on: assembly, stops: [] });
      selectMate(mateId);
    },
    cancelRange() { setRanging(null); setPending(null); },
    /** Faces, holes and edges are being clicked to mate: the one chosen first, or null before any. Undefined when not mating. */
    matePick: mating ? firstPick : undefined,
    /** What a dragged part would mate to or stand on if it were let go now, said in a line. */
    snapping: preview?.snap?.text ?? preview?.hint ?? null,

    /** The wrist control's preview while its panel is open, or null. */
    wrist: wristShown && drive && { sim: asked ? wristShown.sim : asSaved(wristShown.sim, savedJaw), drive },
    /** Open the wrist preview: the gripper as it is, the wrist level. With `instant` the jaws jump. */
    openWrist(instant: boolean) {
      if (!assembly) return;
      cancelPlacement();
      stopMotion();
      setMating(null);
      setPending(null);
      setJoined(null);
      setRanging(null);
      setWristRun({ owner: assembly.id, sim: asSaved({ raisedS: 0, wristRad: 0 }, 0), asked: false, instant });
    },
    /** Let go of the gripper. */
    closeWrist,
    /** Put the preview's wrist at an angle, by hand. */
    moveWrist(wristRad: number) {
      setWristRun(current => current && { ...current, sim: { ...current.sim, wristRad } });
    },
    addWrist() { edit('Add wrist control', current => addWristControl(current, rebuilt), 'Wrist control added, with a motion sensor for the hand and one for the forearm.'); },
    removeWrist() { edit('Remove wrist control', removeWristControl, 'Wrist control and its sensors removed.'); },
    saveWrist(next: WristControl) { edit('Edit wrist control', current => setWristControl(current, next), 'Wrist control updated.'); },

    /** The kinematic preview in progress, or null. */
    motion: running && {
      seconds: running.seconds, playing: running.playing,
      duration: previewDuration(running.base), slowed: previewSlowed(running.base),
    },
    startMotion(autoplay: boolean) {
      if (!assembly) return;
      cancelPlacement();
      setMating(null);
      setPending(null);
      setJoined(null);
      setRanging(null);
      setRun({ base: assembly, seconds: 0, playing: autoplay });
    },
    playMotion(on: boolean) { setRun(current => current && { ...current, playing: on }); },
    /** The hand assist's cup grab in progress, or null. */
    hand: handRunning && handState && { scene: handRunning.scene, seconds: handRunning.seconds, playing: handRunning.playing, state: handState },
    startHand(scene: HandScene, autoplay: boolean) {
      if (!assembly) return;
      cancelPlacement();
      setMating(null);
      setPending(null);
      setJoined(null);
      setRanging(null);
      setRun(null);
      setWristRun(null);
      setHandRun({ base: assembly, scene, seconds: 0, playing: autoplay });
    },
    /** Play or pause; played at the end, it starts again. */
    playHand(on: boolean) { setHandRun(current => current && { ...current, playing: on, seconds: on && current.seconds >= current.scene.durationS ? 0 : current.seconds }); },
    seekHand(seconds: number) { setHandRun(current => current && { ...current, seconds: Math.min(Math.max(0, seconds), current.scene.durationS), playing: false }); },
    stopHand() { setHandRun(null); },
    seekMotion(seconds: number) { setRun(current => current && { ...current, seconds, playing: false }); },
    stopMotion,
    cancelMate() { setMating(null); setChosen(null); },
    clearPick() { setChosen(null); },
    /** A face, hole or edge was clicked: the first chooses what moves, the second what it joins to. */
    pickMate(target: Target, at: Point | null = null) {
      attempt(() => {
        if (!assembly) return;
        if (!firstPick) { setChosen({ target, base: assembly }); return; }
        if (firstPick.instanceId === target.instanceId) throw Error('Pick a face, hole or edge on a different component.');
        // What is anchored does not move, so the part clicked second comes to it.
        const swap = carryRefusal(assembly, firstPick.instanceId) !== null;
        const [moving, base] = swap ? [target, firstPick] : [firstPick, target];
        const refused = mateRefusal(assembly, base.instanceId, moving.instanceId) ?? carryRefusal(assembly, moving.instanceId);
        if (refused) throw Error(refused);
        const fit = fitTargets(moving, base);
        if (!fit) throw Error('A face joins a face, a hole joins a hole or a shaft, and an edge joins an edge. Pick two of the same kind.');
        join(assembly, { moving, base, fit }, at);
        setChosen(null);
        setMating(null);
      });
    },

    /** Take a saved part in hand, to be put where the user points. */
    insert(part: PartDocument, nodeId?: string) {
      place(savedPartSource(part, nodeId));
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
        documents.apply(next.assembly, 'Add mate', withFitNote(next, 'Mate added.'));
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

    dragStart(instanceId: string, jointsShown = false): DragJoint | FreeDrag | null {
      // While a range is being set, only what that joint moves is dragged.
      if (stopping) return rangeDrag(instanceId)?.drag ?? null;
      if (!assembly || wristHolds(instanceId)) return null;
      const mounts = jointsShown ? mountsFor(assembly, instanceId) : [], more = mounts.length > 0 && { mounts };
      const drag = jointOf(instanceId)?.drag ?? null, staying = !drag && staysPut(assembly, instanceId);
      if (staying && !more) return null;
      // A wrist preview stays: this is also how a part, a sensor among them, is clicked.
      setRun(null);
      carrying.current = null;
      if (drag) return { ...drag, ...more };
      // A part no joint moves and nothing holds is carried, with what is mated to it.
      return { free: true, carried: staying ? assembly.instances.map(item => item.id) : groupOf(assembly, instanceId), ...more };
    },
    /** Whether a drag from this component would move something. Changes nothing. */
    dragHover(instanceId: string, jointsShown = false): boolean {
      if (stopping) return rangeDrag(instanceId) !== null;
      return Boolean(assembly && !wristHolds(instanceId) && (drivenJoint(assembly, instanceId) || !staysPut(assembly, instanceId) || (jointsShown && mountsFor(assembly, instanceId).length)));
    },
    drag(instanceId: string, moved: JointValues) {
      if (stopping) {
        const found = rangeDrag(instanceId);
        if (!found) return;
        const { dof, joint } = found;
        const value = (stopping.stops.at(-1) ?? mateValues(stopping.on, joint.mate)[dof]) + (joint.reversed ? -1 : 1) * moved[dof];
        setPending({ base: stopping.on, next: atStop(stopping.on, stopping.mateId, value), label: 'Set range', stop: value });
        return;
      }
      const found = jointOf(instanceId);
      if (!assembly || !found) return;
      const { mate, reversed } = found.joint;
      show(mate.id, movedValues(mateValues(assembly, mate), moved, reversed));
      selectMate(mate.id);
      carrying.current = null;
    },
    /** A part carried across the view, snapping to the geometry or the layout joint it is dropped onto.
     * Returns whether releasing it there mates it, which is when the view marks the snap. */
    freeDrag(instanceId: string, move: FreeMove): boolean {
      if (!assembly) return false;
      const translate = new Matrix4().makeTranslation(...move.translation);
      // A pair that cannot be mated is not offered, nor a part seen where the design does not have it, so what is
      // shown is what releasing does.
      const snap = move.snap && !wristMoved(move.snap.base.instanceId) && !mateRefusal(assembly, move.snap.base.instanceId, instanceId) ? move.snap : null;
      const moving = placeName(assembly, instanceId);
      const select = () => {
        if (carrying.current === instanceId) return;
        carrying.current = instanceId;
        selectSolid(instanceId);
      };
      const joint = move.mount !== undefined && pointOf(layoutOf(assembly), move.mount);
      if (joint) {
        attempt(() => setPending({
          base: assembly, next: mountOn(assembly, instanceId, joint.id, true, rebuilt), label: `Mount ${moving}`,
          hint: `Release to mount on ${joint.name}.`, message: `Mounted ${moving} on ${joint.name}.`,
        }));
        select();
        return false;
      }
      if (staysPut(assembly, instanceId)) {
        setPending({
          base: assembly, next: assembly, label: '', returns: true,
          hint: `${moving} stays here. Drag it onto another joint to mount it there.`,
        });
        select();
        return false;
      }
      let plan: SnapPlan | undefined;
      if (snap) {
        const pair: PickedPair = { moving: snap.moving, base: snap.base, fit: { transform: snap.fit.transform.clone().multiply(translate), frame: snap.fit.frame } };
        plan = snapPlan(assembly, pair, 'Release to mate.');
      }
      setPending({
        base: assembly,
        next: carryGroup(assembly, instanceId, plan ? plan.pair.fit.transform : translate),
        label: plan ? `Mate ${moving} to ${placeName(assembly, plan.pair.base.instanceId)}` : `Move ${moving}`,
        snap: plan,
      });
      select();
      return plan !== undefined;
    },
    dragEnd(commit: boolean, at: Point | null = null) {
      const current = preview;
      setPending(null);
      carrying.current = null;
      if (!commit || !current || current.returns) return;
      attempt(() => {
        if (current.stop !== undefined && stopping) {
          const { mateId, on, stops } = stopping, mate = on.mates.find(item => item.id === mateId)!;
          // Picking the part up selected it; the joint being set stays the thing shown.
          selectMate(mateId);
          if (!stops.length) { setRanging({ mateId, on, stops: [current.stop] }); return; }
          if (sameStop(rangeDof(mate)!, stops[0], current.stop)) {
            setRanging({ mateId, on, stops, problem: 'Both stops are in the same place. Drag it to the other end.' });
            return;
          }
          const both: [number, number] = [stops[0], current.stop];
          const next = withRange(on, mateId, both), moved = nearerStop(on, next, mateId) ?? undefined;
          const after = documents.apply(next, `Set range of ${mate.name}`,
            fullTurn(rangeDof(mate)!, ...both) ? `${mate.name} turns freely: the stops are a full turn or more apart.`
              : moved === undefined ? `Range of ${mate.name} set.` : `Range of ${mate.name} set; it moved to the nearer stop.`);
          if (after?.kind === 'assembly') setRanging({ mateId, on: after, stops: both, moved });
          return;
        }
        if (!current.snap) { documents.apply(current.next, current.label, current.message); return; }
        join(current.base, current.snap.pair, at);
      });
    },
    /** Show a change being made, such as a layout point being dragged, without recording it; null shows the document again. */
    showChange(next: AssemblyDocument | null) {
      setPending(next && assembly ? { base: assembly, next, label: '' } : null);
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
