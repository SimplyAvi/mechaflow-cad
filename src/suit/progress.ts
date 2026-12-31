/* Where a design stands on the suit standard. standard.ts works the suit out from the limbs, a simulated wearer and each
 * arm's inputs; the document keeps the limbs as the regions and sides of the person it is for, the wearer, and each arm's
 * simulated measurements. Working a suit out takes up to ten seconds for a whole body, so each is kept once worked. See
 * docs/suit-standard.md. */
import { ARM_REGIONS, LEG_REGIONS, armSides, sidesOf, type Side } from '../body/sides';
import { leadsToArmStandard, leadsToHipsStandard, type BodyRegionId } from '../body/regions';
import { personBrief, withPerson } from '../body/person';
import { armView, referenceFor, withArmsChosen, withReferenceFor } from '../measure/arm/arms';
import { inputsOf, simulatedReference } from '../measure/arm/progress';
import { WEARERS, type WearerId } from '../measure/hips/design';
import { nearestWearer, wearerOf as hipsWearerOf, withWearer as withHipsWearer } from '../measure/hips/progress';
import { SAMPLE_ARMS, type SampleArm } from '../measure/sample/arms';
import { editDocument } from '../precision/documentFile';
import { canonicalJson, type AssemblyDocument, type BodySide } from '../precision/documents';
import { digest } from '../precision/exports';
import type { SuitConfig } from './core';
import { STEPS, hasLimb, inOrder, suitDesign, type StepId, type SuitDesign, type SuitInputs } from './standard';

const KEY = 'suitStandard';
interface Saved { wearer?: WearerId }
const savedOf = (assembly: AssemblyDocument): Saved | null => (assembly.metadata[KEY] as Saved | undefined) ?? null;

/** The regions a module is designed for: an arm module from the shoulder to the hand end, a leg module from hip to knee. */
export const ARM_MODULE_REGIONS: readonly BodyRegionId[] = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'];
export const LEG_MODULE_REGIONS: readonly BodyRegionId[] = ['hip', 'thigh', 'knee'];

const choiceOf = (sides: readonly Side[]): BodySide | null => sides.length === 2 ? 'both' : sides[0] ?? null;

/** Whether the design was started as a suit. */
export const isSuit = (assembly: AssemblyDocument): boolean => savedOf(assembly) !== null;

/** The limbs a design for a person gives the suit: each arm its regions take to the arm standard, each leg they take to the
 * hip standard. Null where it names neither. */
export function configOf(assembly: AssemblyDocument): SuitConfig | null {
  const person = assembly.person;
  if (!person) return null;
  const config = inOrder({ arms: leadsToArmStandard(person.regions) ? armSides(person) : [], legs: leadsToHipsStandard(person.regions) ? sidesOf(person.legs) : [] });
  return hasLimb(config) ? config : null;
}

/** The simulated wearer the suit is worked out on: the one chosen for the suit, else the hip standard's, else the nearest
 * in height to the person. */
export const suitWearerOf = (assembly: AssemblyDocument): WearerId =>
  savedOf(assembly)?.wearer ?? hipsWearerOf(assembly) ?? nearestWearer(assembly.person?.heightMm ?? WEARERS[1]!.heightMm);

/** The simulated arm a wearer's arm module is sized on: of that side, the nearest in body mass. */
export function simulatedArmFor(side: Side, wearer: WearerId): SampleArm {
  const massKg = WEARERS.find(item => item.id === wearer)!.massKg;
  return SAMPLE_ARMS.filter(arm => arm.side === side).reduce((best, arm) => Math.abs(arm.bodyMassKg - massKg) < Math.abs(best.bodyMassKg - massKg) ? arm : best);
}

/** A design's regions for these limbs. A limb that is picked keeps the regions the design already names for it and gains
 * its module's where they do not yet lead to its standard; regions that never made a module, such as a forearm and wrist
 * designed on their own, stay when no module is picked; a module's regions go when its limb is dropped. */
function regionsFor(config: SuitConfig, kept: readonly BodyRegionId[] = []): BodyRegionId[] {
  const of = (all: readonly BodyRegionId[], module: readonly BodyRegionId[], leads: (ids: readonly BodyRegionId[]) => boolean, picked: boolean): BodyRegionId[] => {
    const had = kept.filter(id => all.includes(id));
    if (!picked) return leads(had) ? [] : had;
    return leads(had) ? had : [...had, ...module.filter(id => !had.includes(id))];
  };
  return [
    ...kept.filter(id => !ARM_REGIONS.includes(id) && !LEG_REGIONS.includes(id)),
    ...of(ARM_REGIONS, ARM_MODULE_REGIONS, leadsToArmStandard, config.arms.length > 0),
    ...of(LEG_REGIONS, LEG_MODULE_REGIONS, leadsToHipsStandard, config.legs.length > 0),
  ];
}

const isSimulated = (id: string): boolean => id.startsWith('simulated-');
const simulatedFor = (side: Side, wearer: WearerId) => simulatedReference(simulatedArmFor(side, wearer));

/** Each picked arm that has no measurements of its own takes the wearer's simulated arm of that side. Measurements stamped
 * with the other arm are not this arm's. */
function measured(assembly: AssemblyDocument, config: SuitConfig, wearer: WearerId): AssemblyDocument {
  return config.arms.reduce((doc, side) => {
    const held = referenceFor(doc, side);
    return held && (held.arm ?? side) === side ? doc : withReferenceFor(doc, side, simulatedFor(side, wearer));
  }, assembly);
}

/** The wearer kept for the suit, and for the hip standard where the suit has a leg, so both work the same person. The
 * person's height follows, and each arm sized on a simulated arm takes the new wearer's; an arm that was measured keeps
 * its measurements. */
export function withSuitWearer(assembly: AssemblyDocument, wearer: WearerId): AssemblyDocument {
  const config = configOf(assembly), heightMm = WEARERS.find(item => item.id === wearer)!.heightMm;
  const sized = (config?.arms ?? []).reduce((doc, side) => {
    const held = referenceFor(doc, side), next = simulatedFor(side, wearer);
    return held && isSimulated(held.id) && held.id !== next.id ? withReferenceFor(doc, side, next) : doc;
  }, assembly);
  const kept = editDocument(sized, draft => {
    draft.metadata = { ...draft.metadata, [KEY]: { ...savedOf(assembly), wearer } };
    if (draft.person && isSuit(assembly)) draft.person = { ...draft.person, heightMm };
  });
  return config?.legs.length ? withHipsWearer(kept, wearer) : kept;
}

/** A new design for a suit on these limbs, sized on a simulated wearer. */
export function newSuit(blank: AssemblyDocument, config: SuitConfig, wearer: WearerId, name: string): AssemblyDocument {
  const picked = inOrder(config), heightMm = WEARERS.find(item => item.id === wearer)!.heightMm;
  const person = personBrief(regionsFor(picked), { arms: choiceOf(picked.arms), legs: choiceOf(picked.legs) }, heightMm);
  return withSuitWearer(measured(withPerson(blank, person, name), picked, wearer), wearer);
}

/** The design's arm records moved to suit the arms now picked, which arms.ts does between one arm and two. With no arm
 * picked the design still holds the last arm's measurements, stamped with that arm, so the move starts from it. One arm to
 * the other goes by way of both, so the first arm's measurements and records are kept for when it is picked again. */
function towardArms(assembly: AssemblyDocument, arms: BodySide | null, wearer: WearerId): AssemblyDocument {
  const person = assembly.person!;
  const from: BodySide | null = person.arms ?? assembly.measuredReference?.arm ?? null;
  if (arms === null || from === null || from === arms) return assembly;
  // A person with an arm side names an arm region, so the arm's regions come back with it; withSuitConfig sets them after.
  const start = person.arms === null ? editDocument(assembly, draft => { draft.person = personBrief([...person.regions, ...ARM_MODULE_REGIONS.filter(id => !person.regions.includes(id))], { arms: from, legs: person.legs }, person.heightMm); }) : assembly;
  if (from === 'both' || arms === 'both') return withArmsChosen(start, arms);
  return withArmsChosen(measured(withArmsChosen(start, 'both'), { arms: ['left', 'right'], legs: [] }, wearer), arms);
}

/** The design with its limbs changed: the person's regions and sides follow, an arm that is new takes a simulated arm, and
 * an arm or a leg that is dropped keeps what was measured of it for when it is picked again. */
export function withSuitConfig(assembly: AssemblyDocument, config: SuitConfig): AssemblyDocument {
  const person = assembly.person, picked = inOrder(config);
  if (!person || !hasLimb(picked)) return assembly;
  const wearer = suitWearerOf(assembly), arms = choiceOf(picked.arms);
  const moved = towardArms(assembly, arms, wearer);
  const ids = regionsFor(picked, person.regions);
  // A side stays with regions kept for a limb that has no module.
  const sides = {
    arms: arms ?? (ids.some(id => ARM_REGIONS.includes(id)) ? person.arms : null),
    legs: choiceOf(picked.legs) ?? (ids.some(id => LEG_REGIONS.includes(id)) ? person.legs : null),
  };
  const regions = personBrief(ids, sides, person.heightMm);
  return withSuitWearer(measured(editDocument(moved, draft => { draft.person = regions; }), picked, wearer), wearer);
}

/** What the standard works the suit out from. Null where the design names no limb the suit has a module for. */
export function suitInputsOf(assembly: AssemblyDocument, safetyFactor: number): SuitInputs | null {
  const config = configOf(assembly);
  if (!config) return null;
  return { config, wearer: suitWearerOf(assembly), arms: Object.fromEntries(config.arms.map(side => [side, inputsOf(armView(assembly, side), safetyFactor)])) };
}

/** The suits kept: enough to go back and forth between the sets on one wearer without working one twice. */
const KEPT = 16;
const worked = new Map<string, SuitDesign>();
export const keyOf = (inputs: SuitInputs): string => digest(canonicalJson(inputs));
/** The standard's suit for these inputs, worked once. `key` is `keyOf(inputs)`, where the caller already has it. */
export function suitFor(inputs: SuitInputs, key = keyOf(inputs)): SuitDesign {
  let design = worked.get(key);
  if (!design) {
    design = suitDesign(inputs);
    worked.set(key, design);
    if (worked.size > KEPT) worked.delete(worked.keys().next().value!);
  }
  return design;
}
export const isSuitWorked = (key: string): boolean => worked.has(key);

export type StepState = 'done' | 'pass' | 'fail' | 'later';
/** Each step's state: the modules' steps by their own standards, step 6 by the whole-suit checks, the result by both. A step
 * with a check that cannot be run yet is not yet passed. */
export function suitProgress(design: SuitDesign | null): Record<StepId, StepState> {
  return Object.fromEntries(STEPS.map(step => {
    if (!design) return [step.id, 'later'];
    const of = (standard: string) => design.modules.filter(module => module.standard === standard);
    const verdict = (modules: SuitDesign['modules']): StepState => !modules.length ? 'done' : modules.some(m => m.passes === false) ? 'fail' : modules.some(m => m.passes === null) ? 'later' : 'pass';
    const together: StepState = design.failures.length ? 'fail' : design.open.length ? 'later' : 'pass';
    const stop = design.checks.find(check => check.id === 'stop')!;
    switch (step.id) {
      case 'core': return [step.id, design.core.checks.every(check => check.pass) ? 'pass' : 'fail'];
      case 'arms': return [step.id, verdict(of('AS-1'))];
      case 'legs': return [step.id, verdict(of('HU-2'))];
      case 'together': return [step.id, together];
      case 'stops': return [step.id, stop.state === 'fail' ? 'fail' : stop.state === 'not-run' ? 'later' : 'pass'];
      case 'result': return [step.id, design.passes ? 'pass' : design.failures.length || design.modules.some(m => m.passes === false) ? 'fail' : 'later'];
      default: return [step.id, 'done'];
    }
  })) as Record<StepId, StepState>;
}
