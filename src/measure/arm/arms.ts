/* A design for both arms keeps one measured reference and one arm assist record for each arm, and the arm assist standard is
 * worked on one arm at a time. `armView` is the design as one arm sees it, which is the design the standard has always read:
 * that arm's person, reference and record, and its machine alone in the layout. `armMerge` puts the edited view back. The
 * first arm measured is held in `measuredReference` and `armStandard`, so a design saved with one arm before 2.55 is read as it was.
 * See docs/arm-assist-standard.md, "Both arms". */
import { armSideOf, armSides, type Side } from '../../body/sides';
import { mountOf } from '../../layout/mounts';
import { editDocument } from '../../precision/documentFile';
import type { AssemblyDocument, AssemblyInstance, BodySide, LayoutCable, MeasuredReference, StandIn } from '../../precision/documents';
import type { MachineIds } from './machine';

/** Where an arm's reference and record are held: the first arm measured in the main one, the other arm in the other. */
export type Slot = 'main' | 'other';
/** What the design keeps for one arm in `metadata`: the arm standard's record and the figures of the forearm cuff and of the hand assist,
 * each under its own name for the main arm and under that name and `Other` for the other. */
const RECORDS = ['armStandard', 'forearmCuffSettings', 'handAssistSettings'] as const;
const nameIn = (key: string, slot: Slot) => slot === 'main' ? key : `${key}Other`;
type Metadata = AssemblyDocument['metadata'];
/** The records of one arm, under the names the standard reads them by. */
const recordsOf = (metadata: Metadata, slot: Slot): Metadata => Object.fromEntries(RECORDS.flatMap(key => nameIn(key, slot) in metadata ? [[key, metadata[nameIn(key, slot)]]] : []));
const withoutRecords = (metadata: Metadata): Metadata => Object.fromEntries(Object.entries(metadata).filter(([name]) => !RECORDS.some(key => name === key || name === `${key}Other`)));

/** The arm the main slot holds: the one its reference says, or else the first the person names. */
export const mainSide = (assembly: AssemblyDocument): Side | null => assembly.measuredReference?.arm ?? armSides(assembly.person)[0] ?? null;
/** A design for one arm keeps everything in the main slot, whichever arm its reference says. */
export const armSlot = (assembly: AssemblyDocument, side: Side): Slot => armSides(assembly.person).length < 2 || side === mainSide(assembly) ? 'main' : 'other';

/** The arms the design is for, each with its own reference (null before it is measured). */
export const armsOf = (assembly: AssemblyDocument): { side: Side; slot: Slot; reference: MeasuredReference | null }[] =>
  armSides(assembly.person).map(side => ({ side, slot: armSlot(assembly, side), reference: referenceFor(assembly, side) }));

export const referenceFor = (assembly: AssemblyDocument, side: Side): MeasuredReference | null =>
  (armSlot(assembly, side) === 'main' ? assembly.measuredReference : assembly.otherReference) ?? null;

/** The design with this arm's reference put in, or taken out where it is null. */
export function withReferenceFor(assembly: AssemblyDocument, side: Side, reference: MeasuredReference | null): AssemblyDocument {
  const key = armSlot(assembly, side) === 'main' ? 'measuredReference' : 'otherReference';
  return editDocument(assembly, draft => {
    if (reference) draft[key] = reference;
    else delete draft[key];
  });
}

/** What a drawn machine owns of the layout: its points, the stand-ins and cables on them, and what is mounted on them. */
interface Owned { standIns: StandIn[]; cables: LayoutCable[]; points: string[]; instances: AssemblyInstance[]; mates: AssemblyDocument['mates'] }

const pointsOf = (ids: MachineIds): string[] => [ids.shoulder, ids.elbow, ids.anchor, ids.hook, ids.shoulderDrum, ids.elbowDrum, ids.guide, ids.hinge];

function ownedBy(assembly: AssemblyDocument, slot: Slot): Owned | null {
  const ids = (assembly.metadata[nameIn('armStandard', slot)] as { made?: { ids?: MachineIds } } | undefined)?.made?.ids;
  if (!ids || !assembly.layout) return null;
  const points = new Set(pointsOf(ids));
  const standIns = assembly.layout.standIns.filter(item => item.shape.kind === 'link' ? points.has(item.shape.from) || points.has(item.shape.to) : points.has(item.shape.atId));
  const owned = new Set(standIns.map(item => item.id));
  const instances = assembly.instances.filter(instance => { const mount = mountOf(instance); return mount !== null && (mount.pointId !== undefined ? points.has(mount.pointId) : owned.has(mount.standInId)); });
  const taken = new Set(instances.map(instance => instance.id));
  return {
    standIns, points: [...points], instances,
    cables: assembly.layout.cables.filter(cable => cable.via.some(id => points.has(id))),
    mates: assembly.mates.filter(mate => mate.ends.some(end => taken.has(end.instanceId))),
  };
}

const views = new WeakMap<AssemblyDocument, Map<Side, AssemblyDocument>>();

/** The design as one of its arms sees it. A design for one arm is its own view. Worked once for a document and an arm, since the
 * standard's design for it takes about half a second and is kept for as long as the view is the same object. */
export function armView(assembly: AssemblyDocument, side: Side): AssemblyDocument {
  if (!assembly.person || armSides(assembly.person).length < 2) return assembly;
  const kept = views.get(assembly)?.get(side);
  if (kept) return kept;
  const slot = armSlot(assembly, side), reference = referenceFor(assembly, side);
  const away = ownedBy(assembly, slot === 'main' ? 'other' : 'main');
  const view = editDocument(assembly, draft => {
    draft.person = { ...assembly.person!, arms: side };
    if (reference) draft.measuredReference = reference;
    else delete draft.measuredReference;
    delete draft.otherReference;
    draft.metadata = { ...withoutRecords(assembly.metadata), ...recordsOf(assembly.metadata, slot) };
    if (away && draft.layout) {
      const points = new Set(away.points), standIns = new Set(away.standIns.map(item => item.id)), cables = new Set(away.cables.map(item => item.id));
      draft.layout.points = draft.layout.points.filter(item => !points.has(item.id));
      draft.layout.standIns = draft.layout.standIns.filter(item => !standIns.has(item.id));
      draft.layout.cables = draft.layout.cables.filter(item => !cables.has(item.id));
      const instances = new Set(away.instances.map(item => item.id)), mates = new Set(away.mates.map(item => item.id));
      draft.instances = draft.instances.filter(item => !instances.has(item.id));
      draft.mates = draft.mates.filter(item => !mates.has(item.id));
    }
  });
  const held = views.get(assembly) ?? new Map<Side, AssemblyDocument>();
  held.set(side, view);
  views.set(assembly, held);
  return view;
}

/** The design with the edited view of one of its arms put back: that arm's reference, record and machine replace what it had, and
 * the other arm's stay as they were. Everything else the edit changed, such as a cuff or a hand assist made on this arm, is kept. */
export function armMerge(assembly: AssemblyDocument, side: Side, edited: AssemblyDocument): AssemblyDocument {
  if (!assembly.person || armSides(assembly.person).length < 2) return edited;
  const slot = armSlot(assembly, side), away = ownedBy(assembly, slot === 'main' ? 'other' : 'main');
  return editDocument(assembly, draft => {
    const own = { ...edited } as Partial<AssemblyDocument>;
    for (const key of ['id', 'revision', 'versionId', 'person', 'measuredReference', 'otherReference', 'metadata', 'layout', 'instances', 'mates'] as const) delete own[key];
    for (const key of Object.keys(draft) as (keyof AssemblyDocument)[]) if (!['id', 'revision', 'versionId', 'person', 'measuredReference', 'otherReference', 'metadata', 'layout', 'instances', 'mates'].includes(key) && !(key in own)) delete draft[key];
    Object.assign(draft, structuredClone(own));
    const reference = edited.measuredReference;
    const referenceKey = slot === 'main' ? 'measuredReference' : 'otherReference';
    if (reference) draft[referenceKey] = reference;
    else delete draft[referenceKey];
    const mine = Object.fromEntries(Object.entries(recordsOf(edited.metadata, 'main')).map(([key, value]) => [nameIn(key, slot), value]));
    const theirs = Object.fromEntries(Object.entries(recordsOf(assembly.metadata, slot === 'main' ? 'other' : 'main')).map(([key, value]) => [nameIn(key, slot === 'main' ? 'other' : 'main'), value]));
    draft.metadata = { ...withoutRecords(edited.metadata), ...theirs, ...mine };
    draft.instances = [...edited.instances, ...(away?.instances ?? [])];
    draft.mates = [...edited.mates, ...(away?.mates ?? [])];
    if (edited.layout || away) {
      const base = edited.layout ?? { points: [], standIns: [], cables: [] };
      const have = new Set(base.points.map(item => item.id));
      draft.layout = { ...base,
        points: [...base.points, ...(assembly.layout?.points ?? []).filter(item => away?.points.includes(item.id) && !have.has(item.id))],
        standIns: [...base.standIns, ...(away?.standIns ?? [])], cables: [...base.cables, ...(away?.cables ?? [])] };
    }
  });
}

/** The arm the standard is being worked on, among the design's arms: the one asked for where the design is for it, else its first. */
export const workedArm = (assembly: AssemblyDocument, asked: Side | null): Side | null => {
  const sides = armSides(assembly.person);
  return asked && sides.includes(asked) ? asked : sides[0] ?? armSideOf(assembly.person ?? { arms: null });
};

/** The design for these arms. A reference taken with no arm named is stamped with the arm the design was for, so that it stays with that arm
 * whichever arms are chosen next. Going to one arm keeps that arm as the design's own (the standard reads a design for one arm as it always
 * has), taking its measurements from the other slot where they were kept, and takes the other arm's machine out of the layout; that arm's
 * reference and records are kept, so that choosing it again finds its measurements, though its machine is to be drawn again. */
export function withArmsChosen(assembly: AssemblyDocument, arms: BodySide | null): AssemblyDocument {
  const person = assembly.person;
  if (!person) return assembly;
  const before = armSides(person), after = armSides({ arms });
  const held = assembly.measuredReference;
  const stamped = held && held.arm === null && before.length ? editDocument(assembly, draft => { draft.measuredReference = { ...held, arm: before[0]! }; }) : assembly;
  if (after.length !== 1) return editDocument(stamped, draft => { draft.person = { ...person, arms }; });
  const stays = after[0]!;
  const inOther = mainSide(stamped) !== stays && (before.length >= 2 || stamped.otherReference?.arm === stays);
  const leaves = inOther ? 'main' : 'other';
  const gone = ownedBy(stamped, leaves);
  return editDocument(stamped, draft => {
    draft.person = { ...person, arms };
    if (inOther) {
      // The arm that stays was the other: it becomes the main one, and the arm that goes is kept in the other slot.
      const [main, other] = [stamped.measuredReference, stamped.otherReference];
      if (other) draft.measuredReference = other; else delete draft.measuredReference;
      if (main) draft.otherReference = main; else delete draft.otherReference;
      const swapped: Metadata = withoutRecords(stamped.metadata);
      for (const key of RECORDS) {
        if (stamped.metadata[`${key}Other`] !== undefined) swapped[key] = stamped.metadata[`${key}Other`];
        if (stamped.metadata[key] !== undefined) swapped[`${key}Other`] = stamped.metadata[key];
      }
      draft.metadata = swapped;
    }
    if (gone && draft.layout) {
      const points = new Set(gone.points), standIns = new Set(gone.standIns.map(item => item.id)), cables = new Set(gone.cables.map(item => item.id));
      draft.layout.points = draft.layout.points.filter(item => !points.has(item.id));
      draft.layout.standIns = draft.layout.standIns.filter(item => !standIns.has(item.id));
      draft.layout.cables = draft.layout.cables.filter(item => !cables.has(item.id));
      const instances = new Set(gone.instances.map(item => item.id)), mates = new Set(gone.mates.map(item => item.id));
      draft.instances = draft.instances.filter(item => !instances.has(item.id));
      draft.mates = draft.mates.filter(item => !mates.has(item.id));
    }
  });
}

/** The design with one arm's measurements taken off, its records kept. Taking the first arm's off a design for both swaps the slots, so the
 * other arm's reference and records are the main ones and the first arm's records are in the other slot. */
export function withoutReferenceFor(assembly: AssemblyDocument, side: Side): AssemblyDocument {
  if (armSlot(assembly, side) === 'other') return withReferenceFor(assembly, side, null);
  const other = assembly.otherReference;
  if (!other || armSides(assembly.person).length < 2) return withReferenceFor(assembly, side, null);
  return editDocument(assembly, draft => {
    draft.measuredReference = other;
    delete draft.otherReference;
    const moved: Metadata = withoutRecords(assembly.metadata);
    // The removed arm keeps its records, now in the other slot, so its design code and its drawn machine stay owned by it.
    for (const key of RECORDS) {
      if (assembly.metadata[`${key}Other`] !== undefined) moved[key] = assembly.metadata[`${key}Other`];
      if (assembly.metadata[key] !== undefined) moved[`${key}Other`] = assembly.metadata[key];
    }
    draft.metadata = moved;
  });
}
