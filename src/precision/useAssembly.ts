import { useEffect, useMemo, useState } from 'react';
import { Box3, Vector3 } from 'three';
import { editDocument } from './documentFile';
import { nodeInstanceId, templateItemOf } from '../library/breakdown';
import type { LibraryView } from '../library/view';
import { isLibraryPart } from '../library/part';
import { insertPart, referenceTo, sameReference, type AssemblyDocument, type Mate, type MateDrive, type MateMotion, type PartDocument } from './documents';
import type { DragJoint } from './jointDrag';
import {
  addMate, driveMates, drivenJoint, jointFrame, mateTree, mateValues, movableDofs, movedValues, partOf, poseMatrix,
  removeInstance, removeMate, setGrounded, setMateLimits, type Joint, type JointValues, type MateInput,
} from './mates';
import {
  previewAssembly, previewDuration, previewSlowed, roleNames, setMateDrive, setMateMotion, setMotionRole, type MotionRole,
} from './motion';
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

const INSERT_GAP_MM = 20;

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
  const [pending, setPending] = useState<{ base: AssemblyDocument; next: AssemblyDocument; label: string } | null>(null);
  const preview = pending && pending.base === assembly ? pending : null;
  const [mating, setMating] = useState<{ movingId?: string } | null>(null);
  const [showCenterOfMass, setShowCenterOfMass] = useState(false);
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
    startMate(movingId?: string) { stopMotion(); setMating({ movingId }); },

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
    cancelMate() { setMating(null); },

    insert(part: PartDocument, nodeId?: string) {
      attempt(() => {
        if (!assembly) return;
        const next = insertComponent(assembly, part, nodeId);
        documents.apply(next.assembly, `Insert ${part.name}`, `Inserted ${part.name}${assembly.instances.length ? '' : ' and grounded it'}.`);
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
      edit(grounded ? 'Ground component' : 'Unground component', current => setGrounded(current, instanceId, grounded), grounded ? 'Component grounded.' : 'Component ungrounded.');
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

    dragStart(instanceId: string): DragJoint | null {
      const drag = jointOf(instanceId)?.drag ?? null;
      if (drag) stopMotion();
      return drag;
    },
    drag(instanceId: string, moved: JointValues) {
      const found = jointOf(instanceId);
      if (!assembly || !found) return;
      const { mate, reversed } = found.joint;
      show(mate.id, movedValues(mateValues(assembly, mate), moved, reversed));
      selectMate(mate.id);
    },
    dragEnd(commit: boolean) {
      if (commit) commitPreview();
      else setPending(null);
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
