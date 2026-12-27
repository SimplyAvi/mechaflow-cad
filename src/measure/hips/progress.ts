/* Where a design stands on the hip assist standard. The design is worked out by standard.ts for a simulated wearer; the
 * document keeps which wearer it is for and the design code a clinician was told to check. Working a design out takes
 * about a second, so each wearer's is kept once worked. See docs/hips-assist-standard.md. */
import { editDocument } from '../../precision/documentFile';
import type { AssemblyDocument } from '../../precision/documents';
import { WEARERS, type WearerId } from './design';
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

const worked = new Map<WearerId, HipsStandard>();
/** The standard's design for a simulated wearer, worked once. */
export function standardFor(id: WearerId): HipsStandard {
  let standard = worked.get(id);
  if (!standard) {
    standard = hipsStandard(WEARERS.find(wearer => wearer.id === id)!);
    worked.set(id, standard);
  }
  return standard;
}
export const isWorked = (id: WearerId): boolean => worked.has(id);

export type StepState = 'next' | 'later' | 'done' | 'pass' | 'fail';
/** Each step's state: to do until a wearer is chosen, then whether its checks pass. */
export function hipsProgress(standard: HipsStandard | null): Record<StepId, StepState> {
  return Object.fromEntries(STEPS.map(step => {
    if (!standard) return [step.id, step.id === 'body' ? 'next' : 'later'];
    const checks = step.id === 'summary' ? standard.checks : standard.checks.filter(check => check.step === step.id);
    return [step.id, !checks.length ? 'done' : checks.every(check => check.pass) ? 'pass' : 'fail'];
  })) as Record<StepId, StepState>;
}
