/* Whether each placed pin shears, and whether it and its holes agree. The shear is worked out from the pin the
 * standard names: its diameter, its steel and the planes that cut it, against the load stated on the pin or on
 * its hole, else the weight it holds. A change of pin size is one review that moves the holes, the pin and the
 * drawing callouts together. Bending of the pin and crushing of the holes are not checked. See docs/checks.md. */
import { Euler, Vector3 } from 'three';
import type { CheckFigure } from '../checks/types';
import { editDocument } from '../precision/documentFile';
import { identity, referenceTo, resolvePart, type AssemblyChange, type AssemblyDocument, type CadDocument, type PartDocument, type PinGrade, type PinReference, type Proposal } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { Vec3 } from '../precision/model';
import type { Units } from '../units/units';
import { listed, shearSentence } from './bolts';
import { itemById, type LibraryItem } from './catalog';
import { dowelEnd, dowelRuns, holeKey, holeSeat, withHoleDiameter } from './fasteners';
import { closure, repinned, withReference } from './joints';
import { libraryPartDocument } from './part';
import { pinDiameters, pinDims, pinGradeName, pinLengths, pinShearBasis, pinShearMpa, pinShearPerPlaneN, pinTypeName } from './pinStandards';
import { pinHoleCheck, pinJointsOf, pinSpans, type PinJoint, type PinJointHole } from './pinJoints';
import { pinLoading } from './shearPlanes';
import { analyzeFasteners, type FastenerAnalysis } from './sizing';
import { pinItemId } from './standards';
import { sharedView, type LibraryView } from './view';

export const PIN_RECIPE = 'pin-change';
/** How much wider than its pin a clevis hole may be before the joint rattles. */
const CLEVIS_LOOSE_MM = 0.5;
const SAME_MM = 1e-3;

const mm = (value: number) => `${Number(value.toFixed(2))}`;
const article = (word: string) => /^[aeio]/.test(word) ? 'an' : 'a';
const sizeName = (diameterMm: number, type: PinReference['type']) => `Ø${mm(diameterMm)} mm ${pinTypeName(type)}`;

/** Where a pin's shear strength comes from, as a check cites it. */
export const pinShearSource = (grade: PinGrade, strengthMpa?: number): string => strengthMpa !== undefined ? 'Shear strength as you stated it' : grade === 'hardened'
  ? 'ASME B18.8.2 minimum single shear strength of hardened dowel pins'
  : `0.6 × the ${grade === 'St' ? 'ISO 2338 steel' : 'ISO 3506-1 class 50 stainless'} tensile strength, per shear plane, after EN 1993-1-8`;

/** What disagrees between a pin and the holes it goes through, or leaves it unable to do its job. */
export function pinMisfits(joint: PinJoint): string[] {
  const { reference, holes, pin } = joint, { diameterMm, type, grade, lengthMm } = reference;
  const { head } = pinDims(reference);
  const list: string[] = [];
  for (const hole of holes) {
    const wanted = hole.standard;
    if (wanted && wanted.diameterMm === diameterMm && (wanted.type !== type || wanted.grade !== grade)) {
      list.push(`${hole.partName} has a hole made for ${article(pinTypeName(wanted.type))} ${pinTypeName(wanted.type)} of ${pinGradeName(wanted.grade)}, and ${pin.name} is ${article(pinTypeName(type))} ${pinTypeName(type)} of ${pinGradeName(grade)}.`);
    }
    if (hole.diameterMm < diameterMm - SAME_MM) list.push(`${hole.partName} has a Ø${mm(hole.diameterMm)} mm hole, which the Ø${mm(diameterMm)} mm pin will not go through.`);
    else if (hole.diameterMm > diameterMm + (head ? CLEVIS_LOOSE_MM : SAME_MM)) {
      list.push(`${hole.partName} has a Ø${mm(hole.diameterMm)} mm hole, ${head ? `loose on a Ø${mm(diameterMm)} mm pin` : `wider than the Ø${mm(diameterMm)} mm dowel, which therefore does not locate it`}.`);
    }
  }
  const names = (found: PinJointHole[]) => [...new Set(found.map(hole => hole.partName))];
  const aside = names(holes.filter(hole => !hole.aligned)), inLine = holes.filter(hole => hole.aligned);
  if (aside.length) list.push(`${pin.name} is not in line with its hole in ${aside.join(' and ')}.`);
  const beyond = inLine.filter(hole => head ? hole.low < -(lengthMm - head.splitHoleFromEndMm) + head.splitHoleMm / 2 - SAME_MM : false);
  if (beyond.length) list.push(`${pin.name} is too short for its split pin to clear ${names(beyond).join(' and ')}.`);
  const reached = new Set(pinSpans(joint).map(hole => hole.instanceId));
  const unreached = names(inLine.filter(hole => !reached.has(hole.instanceId)));
  if (unreached.length) list.push(`${pin.name} does not reach into ${unreached.join(' or ')}.`);
  return list;
}

const ownHoles = (joint: PinJoint): PinJointHole[] => joint.holes.filter(hole => !hole.beside);

/** The sizes this kind of pin comes in that the holes of a joint are drilled to, other than its own. None while a
 * hole is out of line, which no size settles. */
export function pinSizesAsked(joint: PinJoint): number[] {
  if (joint.holes.some(hole => !hole.aligned)) return [];
  const sizes = ownHoles(joint).map(hole => hole.diameterMm).filter(size => Math.abs(size - joint.reference.diameterMm) > SAME_MM);
  return [...new Set(sizes)].filter(size => pinDiameters(joint.reference.type).includes(size));
}

export interface PinInput { rebuilt?: Rebuilt; library?: LibraryView; units: Units; safetyFactor: number }
export interface PinResult {
  id: string; title: string;
  state: 'pass' | 'fail' | 'not-checked';
  why: string; caution?: string; fix?: string;
  figures?: { caption: string; rows: CheckFigure[] };
  source: string;
  components: string[];
  /** Pin sizes, in mm, whose review would settle it. */
  remedySizes: number[];
  usesPayload: boolean;
}

/** Every placed pin against the load across it. */
export function judgePins(assembly: AssemblyDocument, { rebuilt, library = sharedView, units, safetyFactor }: PinInput): PinResult[] {
  const joints = pinJointsOf(assembly, library, rebuilt);
  if (!joints.length) return [];
  let analysis: FastenerAnalysis | undefined, unread = '';
  // Worked out only where a pin has no stated load.
  const computed = (id: string) => {
    if (!analysis && !unread) {
      try {
        analysis = analyzeFasteners(assembly, rebuilt, library, 'pin');
      } catch (cause) {
        unread = cause instanceof Error ? cause.message : String(cause);
      }
    }
    const found = analysis?.sized.find(entry => entry.joint.screws.some(screw => screw.instance.id === id));
    if (found) return { shearN: found.load.shearN, load: found.load, carried: found.carried };
    return { reason: unread || analysis?.unsized.find(entry => entry.screws.some(screw => screw.instance.id === id))?.reason || 'what it holds could not be worked out' };
  };

  return joints.map((joint): PinResult => {
    const { pin, reference, holes } = joint, loading = pinLoading(pin, joint);
    const capacity = pinShearPerPlaneN(reference, loading.strengthMpa) * loading.count;
    const factor = Math.max(safetyFactor, pin.demand?.safetyFactor ?? 0);
    const planes = `${loading.count} shear ${loading.count === 1 ? 'plane' : 'planes'}`;
    const base = {
      id: `pin:${joint.id}`, title: `${pin.name} (pin joint)`, source: pinShearSource(reference.grade, loading.strengthMpa),
      components: [joint.id, ...new Set(holes.map(hole => hole.instanceId))], remedySizes: pinSizesAsked(joint), usesPayload: false,
    };
    if (joint.missing.length) {
      return { ...base, state: 'not-checked', why: `The hole ${pin.name} goes through in ${joint.missing.join(' and ')} is not there, or is still being built.`, fix: 'If it was removed, put the hole back, or remove this pin and add fasteners again.' };
    }
    const misfits = pinMisfits(joint);
    const onHole = pinHoleCheck(joint);
    let shearN = pin.demand?.shearN, from = 'The load is the one stated on the pin.', usesPayload = false;
    if (shearN === undefined && onHole?.shearN) {
      shearN = onHole.shearN;
      from = `The load is the one stated on the hole in ${onHole.partName}.`;
    }
    let reason = '', unweighed = '';
    if (shearN === undefined) {
      const worked = computed(joint.id);
      if ('reason' in worked) reason = worked.reason!;
      else {
        shearN = worked.shearN;
        usesPayload = Boolean(worked.load.payload);
        unweighed = listed(worked.load.unweighed);
        from = `The load is worked out from the design: the weight of what ${worked.load.weighed.length > 1 || worked.carried.length > 1 ? 'these pins hold' : 'it holds'}${usesPayload ? ` and the ${worked.load.payload!.text} payload` : ''}, taken all as shear.${unweighed ? ` Left out, mass unknown: ${unweighed}, so the load is only a floor.` : ''} Forces that hold a part against turning, from a link or an actuator, are not counted.`;
      }
    }
    const unjoined = holes.length ? '' : 'No hole of your own parts lies on this pin, so one shear plane is assumed.';
    const figures = shearN === undefined ? undefined : {
      caption: `With the safety factor of ${Number(factor.toPrecision(3))}, what the pin takes against what it can take`,
      rows: [{
        name: 'Pin shear', takes: units.text('force', shearN * factor), limit: units.text('force', capacity), share: shearN * factor / capacity,
        note: units.prose(`${planes}, each: ${pinShearBasis(reference, loading.strengthMpa)}`),
      }] as CheckFigure[],
    };
    const shears = shearN !== undefined && shearN * factor > capacity;
    const sentence = shearN === undefined
      ? units.prose(`Its load is not known: ${reason.replace(/\.$/, '')}. It takes ${units.text('force', capacity)} across ${planes} at ${loading.strengthMpa ?? pinShearMpa(reference.grade)} MPa.`)
      : `${shearSentence(units, shearN, capacity, factor, planes, 'pin') || `A load of ${units.text('force', shearN)} is too small to shear it.`} ${from}`;
    // A larger pin of the same kind that would carry it.
    const bigger = shears && !misfits.length ? pinDiameters(reference.type)
      .find(size => size > reference.diameterMm && pinShearPerPlaneN({ ...reference, diameterMm: size }, loading.strengthMpa) * loading.count >= shearN! * factor) : undefined;
    const why = [...misfits.map(text => units.prose(text)), unjoined, loading.caution, sentence].filter(Boolean).join(' ');
    const state = misfits.length || shears ? 'fail' : shearN === undefined || unweighed ? 'not-checked' : 'pass';
    const fix = misfits.length
      ? holes.some(hole => !hole.aligned) ? 'Move the part or its hole back in line with the pin, or remove this pin and add fasteners again.'
        : base.remedySizes.length ? 'Change the pin to the size its holes are, or open the part and set the hole to the pin. The review changes the pin, the holes and their drawings together.'
        : 'Open the part and set the hole to this pin, or change the pin in the part that names it, then add fasteners again.'
      : shears ? `Use a larger pin or a stronger steel, let it cross more shear planes, or lower the load.`
        : shearN === undefined ? 'State the load across this pin in Standard parts, on the pin, or on its hole.'
          : unweighed ? `Give ${unweighed} a material, or state the load across this pin in Standard parts, so the whole load is known.` : undefined;
    return {
      ...base, state, why, usesPayload, ...loading.caution && { caution: loading.caution }, ...fix && { fix }, ...figures && { figures },
      remedySizes: bigger ? [bigger] : base.remedySizes,
    };
  });
}

/* Changing the pin */

/** The holes a changed pin is fitted to: all of a clevis pin's, or those of every stack a dowel reaches. */
function seatOf(joint: PinJoint): PinJointHole[] {
  if (pinDims(joint.reference).head) return joint.holes;
  const runs = dowelRuns(joint.holes), reached = pinSpans(joint);
  return reached.length ? runs.filter(run => run.some(hole => reached.includes(hole))).flat() : runs[0] ?? [];
}

/** The length of `type` pins of this diameter that suits the holes of its seat: the pin's own
 * where it still does. A clevis pin has to pass them with its split pin clear; a dowel sits inside them
 * and reaches every part. */
function lengthFor({ reference: { type, lengthMm } }: PinJoint, holes: PinJointHole[], diameterMm: number): number | undefined {
  const { head } = pinDims({ type, diameterMm });
  const lengths = pinLengths(type, diameterMm);
  if (!holes.length) return lengths.includes(lengthMm) ? lengthMm : lengths.find(length => length >= lengthMm) ?? lengths.at(-1);
  const needed = head ? -Math.min(...holes.map(hole => hole.low)) + head.splitHoleFromEndMm + head.splitHoleMm / 2 : 0;
  const suits = (length: number) => head ? length >= needed - 1e-9 : dowelEnd(holes, length) !== undefined;
  return suits(lengthMm) && lengths.includes(lengthMm) ? lengthMm : head ? lengths.find(suits) : lengths.filter(suits).at(-1);
}

/** One review that changes `jointIds` to pins of `diameterMm`: every hole they go through takes that size, each
 * pin is replaced by the library pin of it, and the drawings, which are made from the parts, follow. */
export function proposePinSize<T extends CadDocument>(document: T, jointIds: string[], diameterMm: number, view: LibraryView = sharedView, rebuilt?: Rebuilt): T {
  if (document.kind !== 'assembly') throw Error('Pins are changed in an assembly.');
  const assembly = document as AssemblyDocument;
  if (assembly.proposals.some(item => item.status === 'pending' && item.source.recipeId === PIN_RECIPE)) {
    throw Error('A pin change is already waiting in the review queue. Accept or reject it first.');
  }
  const all = pinJointsOf(assembly, view, rebuilt).map(joint => ({ ...joint, holes: ownHoles(joint) }));
  const chosen = jointIds.map(id => all.find(joint => joint.id === id));
  if (!chosen.length || chosen.some(joint => !joint)) throw Error('That pin is no longer in the assembly.');
  const joints = closure(assembly, all, chosen as PinJoint[]);
  const absent = joints.find(joint => joint.missing.length);
  if (absent) throw Error(`The hole ${absent.pin.name} goes through in ${absent.missing.join(' and ')} is not there, or is still being built.`);
  const aside = joints.flatMap(joint => joint.holes.filter(hole => !hole.aligned).map(hole => ({ joint, hole })))[0];
  if (aside) throw Error(`${aside.joint.pin.name} is not in line with its hole in ${aside.hole.partName}. Line them up first, or remove the pin and add fasteners again.`);

  const revised = new Map<string, { before: PartDocument; after: PartDocument }>();
  const retarget = (hole: PinJointHole) => {
    const owner = assembly.instances.find(item => item.id === hole.instanceId)!;
    const before = resolvePart(assembly, owner.reference);
    const entry = revised.get(before.versionId) ?? { before, after: before };
    const standard = hole.standard && hole.standard.diameterMm !== diameterMm ? { ...hole.standard, diameterMm, lengthMm: null } : undefined;
    if (!standard && Math.abs(hole.diameterMm - diameterMm) <= SAME_MM) return;
    const { ref } = hole, feature = ref.kind === 'hole' ? before.features.find(item => item.id === ref.featureId) : undefined;
    const seat = feature && holeSeat(feature);
    if (seat) throw Error(`The hole in ${hole.partName} has a ${seat.kind}, which a Ø${mm(diameterMm)} mm pin hole does not keep. Change the hole's type in ${hole.partName} first.`);
    if (standard) entry.after = withReference(entry.after, hole.ref, standard);
    entry.after = withHoleDiameter(entry.after, hole.ref, diameterMm);
    revised.set(before.versionId, entry);
  };
  const seen = new Set<string>();
  for (const hole of joints.flatMap(joint => joint.holes)) {
    const key = `${hole.instanceId}/${holeKey(hole.ref)}`;
    if (!seen.has(key)) retarget(hole);
    seen.add(key);
  }
  for (const entry of revised.values()) entry.after = { ...entry.after, revision: entry.before.revision + 1, versionId: identity() };

  const parts = new Map<string, PartDocument>(), gone = new Map<string, PartDocument>();
  const hardware: AssemblyChange[] = [];
  const sizes: string[] = [];
  for (const joint of joints) {
    const { reference, pin } = joint;
    if (!pinDiameters(reference.type).includes(diameterMm)) throw Error(`There is no ${sizeName(diameterMm, reference.type)}.`);
    const seat = seatOf(joint), lengthMm = lengthFor(joint, seat, diameterMm);
    const item: LibraryItem | undefined = lengthMm === undefined ? undefined : itemById(pinItemId({ ...reference, diameterMm, lengthMm }));
    if (!item) throw Error(`No ${sizeName(diameterMm, reference.type)} is the right length for the joint at ${pin.name}.`);
    sizes.push(`Ø${mm(diameterMm)} × ${lengthMm}`);
    if (item.itemId === joint.item.itemId) continue;
    const next = parts.get(item.itemId) ?? libraryPartDocument(item.itemId);
    parts.set(item.itemId, next);
    gone.set(pin.reference.versionId, resolvePart(assembly, pin.reference));
    // A dowel is seated in its holes again; a clevis pin keeps its head on the face.
    const axis = new Vector3(0, 0, 1).applyEuler(new Euler(...pin.rotationRad, 'XYZ'));
    const shift = pinDims(reference).head ? 0 : seat.length ? dowelEnd(seat, lengthMm!)! : (lengthMm! - reference.lengthMm) / 2;
    const positionMm = new Vector3(...pin.positionMm).addScaledVector(axis, shift).toArray().map(value => Math.round(value * 1000) / 1000 || 0) as unknown as Vec3;
    const name = pin.name.startsWith(joint.item.name) ? `${item.name}${pin.name.slice(joint.item.name.length)}` : pin.name;
    hardware.push({ collection: 'instances', before: pin, after: { ...pin, name, reference: referenceTo(next), positionMm } });
    for (const mate of assembly.mates) {
      if (mate.name === pin.name && mate.ends.some(end => end.instanceId === pin.id)) hardware.push({ collection: 'mates', before: mate, after: { ...mate, name } });
    }
  }

  const changes: AssemblyChange[] = [
    ...[...parts.values()].filter(part => !assembly.parts.some(item => item.versionId === part.versionId)).map((part): AssemblyChange => ({ collection: 'parts', before: null, after: part })),
    ...[...revised.values()].map(({ before, after }): AssemblyChange => ({ collection: 'parts', before, after })),
    ...[...revised.values()].flatMap(({ before, after }) => repinned(assembly, before, after)),
    ...hardware,
    // A pin part nothing places any more goes with the pins that used it.
    ...[...gone.values()].filter(part => assembly.instances.filter(item => item.reference.versionId === part.versionId).every(item => joints.some(joint => joint.id === item.id)))
      .map((part): AssemblyChange => ({ collection: 'parts', before: part, after: null })),
  ];
  if (!revised.size && !hardware.length) throw Error(`Every selected pin and its holes are already Ø${mm(diameterMm)} mm.`);
  const groupId = identity(), count = joints.length;
  const proposal: Proposal<AssemblyChange> = {
    id: `${groupId}:pins`, title: `Change ${count} ${count === 1 ? 'pin' : 'pins'} to ${[...new Set(sizes)].join(', ')}, with their holes and drawings`,
    status: 'pending', requires: [], changes,
    rationale: [
      `Accepting this changes ${revised.size ? `holes in ${revised.size} ${revised.size === 1 ? 'part' : 'parts'}, ` : ''}${count === 1 ? 'the pin' : 'the pins'} and the drawings of the parts, in one step. Each hole keeps its fit.`,
      'Undo takes the whole change back.',
    ],
    source: { recipeId: PIN_RECIPE, recipeVersion: 1, groupId, prompt: null, parameters: [] },
  };
  return editDocument(assembly, draft => { draft.proposals = [...draft.proposals, proposal]; }) as T;
}
