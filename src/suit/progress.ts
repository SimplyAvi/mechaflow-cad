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

const regionsFor = (config: SuitConfig, kept: readonly BodyRegionId[] = []): BodyRegionId[] => [
  ...kept.filter(id => !ARM_REGIONS.includes(id) && !LEG_REGIONS.includes(id)),
  ...(config.arms.length ? ARM_MODULE_REGIONS : []), ...(config.legs.length ? LEG_MODULE_REGIONS : []),
];

/** Each picked arm that has no measurements yet takes the wearer's simulated arm of that side. */
function measured(assembly: AssemblyDocument, config: SuitConfig, wearer: WearerId): AssemblyDocument {
  return config.arms.reduce((doc, side) => referenceFor(doc, side) ? doc : withReferenceFor(doc, side, simulatedReference(simulatedArmFor(side, wearer))), assembly);
}

/** The wearer kept for the suit, and for the hip standard where the suit has a leg, so both work the same person. */
export function withSuitWearer(assembly: AssemblyDocument, wearer: WearerId): AssemblyDocument {
  const kept = editDocument(assembly, draft => { draft.metadata = { ...draft.metadata, [KEY]: { ...savedOf(assembly), wearer } }; });
  return configOf(kept)?.legs.length ? withHipsWearer(kept, wearer) : kept;
}

/** A new design for a suit on these limbs, sized on a simulated wearer. */
export function newSuit(blank: AssemblyDocument, config: SuitConfig, wearer: WearerId, name: string): AssemblyDocument {
  const picked = inOrder(config), heightMm = WEARERS.find(item => item.id === wearer)!.heightMm;
  const person = personBrief(regionsFor(picked), { arms: choiceOf(picked.arms), legs: choiceOf(picked.legs) }, heightMm);
  return withSuitWearer(measured(withPerson(blank, person, name), picked, wearer), wearer);
}

/** The design with its limbs changed: the person's regions and sides follow, an arm that is new takes a simulated arm, and
 * an arm or a leg that is dropped keeps what was measured of it for when it is picked again. */
export function withSuitConfig(assembly: AssemblyDocument, config: SuitConfig): AssemblyDocument {
  const person = assembly.person, picked = inOrder(config);
  if (!person || !hasLimb(picked)) return assembly;
  const wearer = suitWearerOf(assembly), arms = choiceOf(picked.arms);
  // Going between one arm and two moves an arm's records between the design's two slots, which arms.ts does.
  const moved = person.arms !== null && arms !== null && person.arms !== arms ? withArmsChosen(assembly, arms) : assembly;
  const regions = personBrief(regionsFor(picked, person.regions), { arms, legs: choiceOf(picked.legs) }, person.heightMm);
  return withSuitWearer(measured(editDocument(moved, draft => { draft.person = regions; }), picked, wearer), wearer);
}

/** What the standard works the suit out from. Null where the design names no limb the suit has a module for. */
export function suitInputsOf(assembly: AssemblyDocument, safetyFactor: number): SuitInputs | null {
  const config = configOf(assembly);
  if (!config) return null;
  return { config, wearer: suitWearerOf(assembly), arms: Object.fromEntries(config.arms.map(side => [side, inputsOf(armView(assembly, side), safetyFactor)])) };
}

const worked = new Map<string, SuitDesign>();
export const keyOf = (inputs: SuitInputs): string => digest(canonicalJson(inputs));
/** The standard's suit for these inputs, worked once. */
export function suitFor(inputs: SuitInputs): SuitDesign {
  const key = keyOf(inputs);
  let design = worked.get(key);
  if (!design) {
    design = suitDesign(inputs);
    worked.set(key, design);
  }
  return design;
}
export const isSuitWorked = (inputs: SuitInputs): boolean => worked.has(keyOf(inputs));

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
