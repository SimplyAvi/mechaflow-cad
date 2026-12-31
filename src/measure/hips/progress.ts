/* Where a design stands on the hip assist standard. The design is worked out by standard.ts for a simulated wearer; the
 * document keeps which wearer it is for and the design code a clinician was told to check. Working a design out takes
 * about a second, so each wearer's is kept once worked. See docs/hips-assist-standard.md. */
import { editDocument } from '../../precision/documentFile';
import type { AssemblyDocument } from '../../precision/documents';
import { WEARERS, type SuitLegs, type Wearer, type WearerId } from './design';
import { hipsStandard, STEPS, type HipsStandard, type StepId } from './standard';

const KEY = 'hipsStandard';
interface Saved { wearer?: WearerId; /** The design code a clinician was told to check. */ cleared?: string }
export const savedOf = (assembly: AssemblyDocument): Saved => (assembly.metadata[KEY] as Saved | undefined) ?? {};
const keep = (assembly: AssemblyDocument, saved: Saved): AssemblyDocument => editDocument(assembly, draft => { draft.metadata = { ...draft.metadata, [KEY]: saved }; });

export const wearerOf = (assembly: AssemblyDocument): WearerId | null => savedOf(assembly).wearer ?? null;
export const withWearer = (assembly: AssemblyDocument, wearer: WearerId): AssemblyDocument => keep(assembly, { ...savedOf(assembly), wearer });
export const withCleared = (assembly: AssemblyDocument, code: string | null): AssemblyDocument => {
  const saved = { ...savedOf(assembly) };
  if (code) saved.cleared = code;
  else delete saved.cleared;
  return keep(assembly, saved);
};

/** The simulated wearer nearest a standing height. */
export const nearestWearer = (heightMm: number): WearerId =>
  WEARERS.reduce((best, wearer) => Math.abs(wearer.heightMm - heightMm) < Math.abs(best.heightMm - heightMm) ? wearer : best).id;

/** The leg with no cord of a simulated wearer who has a suit on one leg has a healthy older adult's strength: the suit is for
 * the leg that is weak, and the other leg carries its own share. */
export const OTHER_LEG_SHARE = 1;

/** The simulated wearer with a cord on these legs: on one leg, that leg has the wearer's strength and the other its own. */
export function wearerWith(id: WearerId, legs: SuitLegs): Wearer {
  const wearer = WEARERS.find(item => item.id === id)!;
  return legs === 'both' ? wearer : { ...wearer, legs, legStrength: legs === 'left' ? [wearer.strength, OTHER_LEG_SHARE] : [OTHER_LEG_SHARE, wearer.strength] };
}

const worked = new Map<string, HipsStandard>();
const keyOf = (id: WearerId, legs: SuitLegs) => `${id} ${legs}`;
/** The standard's design for a simulated wearer with a cord on these legs, worked once. */
export function standardFor(id: WearerId, legs: SuitLegs = 'both'): HipsStandard {
  let standard = worked.get(keyOf(id, legs));
  if (!standard) {
    standard = hipsStandard(wearerWith(id, legs));
    worked.set(keyOf(id, legs), standard);
  }
  return standard;
}
export const isWorked = (id: WearerId, legs: SuitLegs = 'both'): boolean => worked.has(keyOf(id, legs));

export type StepState = 'next' | 'later' | 'done' | 'pass' | 'fail';
/** Each step's state: to do until a wearer is chosen, then whether its checks pass. */
export function hipsProgress(standard: HipsStandard | null): Record<StepId, StepState> {
  return Object.fromEntries(STEPS.map(step => {
    if (!standard) return [step.id, step.id === 'body' ? 'next' : 'later'];
    const checks = step.id === 'summary' ? standard.checks : standard.checks.filter(check => check.step === step.id);
    return [step.id, !checks.length ? 'done' : checks.every(check => check.pass) ? 'pass' : 'fail'];
  })) as Record<StepId, StepState>;
}
