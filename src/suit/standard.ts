/* The suit standard, SU-1: from the limbs that need help, one suit. The core everyone wears (core.ts), an arm module for
 * each chosen arm, which is the arm assist standard's design with its hand end, and a leg module for each chosen leg, which
 * is the hip assist standard's cord. Its steps run each module's own standard, then check the suit as one thing: standing
 * up and sitting down with every module's mass where it is worn, the total mass, the shoulders and the straps, the modules
 * clear of each other, the hands on the slides and pull-tabs, and a stop within reach for what is worn.
 *
 * Nothing here draws or reads a document: the arms come as the arm standard's inputs and the wearer as one of the hip
 * standard's simulated wearers, so the same inputs give the same suit and code every time. Everything is simulated. See
 * docs/suit-standard.md. */
import { capital, type Side } from '../body/sides';
import { measuredSkeleton, proportionalArm, type MeasuredSkeleton } from '../body/lifelike/measured';
import { reachFor } from '../body/reach';
import { sectionOf } from '../body/lifelike/body';
import { legJoints, poseAtJoints, STANDING, type Vec } from '../body/lifelike/joints';
import { itemById } from '../library/catalog';
import { pounds, RATED_BENT_LB } from '../library/lifting';
import { ARM_CABLE_ITEM } from '../measure/arm/machine';
import { ARM_STANDARD, TARGET_KG, armDesign, type ArmDesign, type ArmInputs } from '../measure/arm/standard';
import type { Decided, Table, Value } from '../measure/hand/standard';
import { BREAK_N, MASS_LIMIT_KG, RISE_TARGET, TRAINING_GAIN, WEARERS, standingBare, type Carried, type SuitLegs, type WearerId } from '../measure/hips/design';
import { standardFor, wearerWith } from '../measure/hips/progress';
import { HIPS_STANDARD, hipsStandard, type HipsStandard } from '../measure/hips/standard';
import { canonicalJson } from '../precision/documents';
import { digest } from '../precision/exports';
import { chinPadTrial, type ChinPadTrial } from './chinPad';
import {
  ALL_DAY_KPA, CORD_FAMILY, CORD_FACTOR, SHOULDERS_N, STRAP_KPA, coreBodyOf, coreDesign, coreParts, docksFor, reaches,
  type CoreCheck, type CoreDesign, type CorePart, type Loads, type ModuleCord, type SuitConfig,
} from './core';

export type { Value, Decided, Table };
export const SUIT_STANDARD = { id: 'SU-1', name: 'Suit standard', prefix: 'SU1' } as const;

/* ---- What is worn, in words ---- */

const limbs = (sides: readonly Side[], limb: 'arm' | 'leg'): string => sides.length === 2 ? `both ${limb}s` : `${sides[0]} ${limb}`;
const sentence = (text: string): string => text[0]!.toUpperCase() + text.slice(1);
/** The suit's name from the limbs picked: "Right arm suit", "Both legs suit", "Whole body suit", "Right arm and both legs
 * suit". Sides are the wearer's own. */
export function suitName(config: SuitConfig): string {
  const { arms, legs } = config;
  if (arms.length === 2 && legs.length === 2) return 'Whole body suit';
  const named = [arms.length ? limbs(arms, 'arm') : '', legs.length ? limbs(legs, 'leg') : ''].filter(Boolean);
  return named.length ? `${sentence(named.join(' and '))} suit` : 'No limb picked';
}
/** Whether any limb is picked: a suit needs one. */
export const hasLimb = (config: SuitConfig): boolean => config.arms.length + config.legs.length > 0;
/** Each arm module has two motors, at the back; legs and hands have none. */
export const motorsOf = (config: SuitConfig): number => 2 * config.arms.length;

/** The five sets the picker offers, and the limbs each picks. One arm and one leg start on the right. */
export const SETS = [
  { id: 'one-arm', label: 'One arm', config: { arms: ['right'], legs: [] } },
  { id: 'two-arms', label: 'Two arms', config: { arms: ['left', 'right'], legs: [] } },
  { id: 'one-leg', label: 'One leg', config: { arms: [], legs: ['right'] } },
  { id: 'two-legs', label: 'Two legs', config: { arms: [], legs: ['left', 'right'] } },
  { id: 'whole-body', label: 'Whole body', config: { arms: ['left', 'right'], legs: ['left', 'right'] } },
] as const satisfies readonly { id: string; label: string; config: SuitConfig }[];
export type SetId = typeof SETS[number]['id'];
/** The set a pick is, with either side for one arm or one leg, or null for a mix. */
export function setOf(config: SuitConfig): SetId | null {
  const a = config.arms.length, l = config.legs.length;
  return a === 1 && l === 0 ? 'one-arm' : a === 2 && l === 0 ? 'two-arms' : a === 0 && l === 1 ? 'one-leg' : a === 0 && l === 2 ? 'two-legs' : a === 2 && l === 2 ? 'whole-body' : null;
}
/** A config with its sides in the order the core reads them, left before right. */
export const inOrder = (config: SuitConfig): SuitConfig => ({ arms: (['left', 'right'] as const).filter(s => config.arms.includes(s)), legs: (['left', 'right'] as const).filter(s => config.legs.includes(s)) });
/** The pick with one limb added, or dropped where it was picked. */
export function toggled(config: SuitConfig, limb: 'arm' | 'leg', side: Side): SuitConfig {
  const flip = (sides: readonly Side[]) => sides.includes(side) ? sides.filter(s => s !== side) : [...sides, side];
  return inOrder(limb === 'arm' ? { ...config, arms: flip(config.arms) } : { ...config, legs: flip(config.legs) });
}

/* ---- The stops for what is worn ---- */

export type StopId = 'chin-pad' | 'belt-button' | 'push-arm' | 'app' | 'pull-tabs';
export interface Stop { id: StopId; name: string; who: string; /** Whether it has a place on the body. */ onBody: boolean }
/** How every stop of a powered suit acts. */
export const STOP_RULE = { holdS: 2, lowerDegS: 10, text: 'Every stop holds for 2 s, then lowers at 10° a second or slower. Restart takes two steps: Reset stop, then Restart.' } as const;
/** No hand is free where both arms are in modules, so the wearer's stop is one that needs no hand: the chin pad at the
 * collar. One arm leaves the other hand free for the belt button, with legs worn or not. */
export const noFreeHand = (config: SuitConfig): boolean => config.arms.length === 2;
/** The side of the hand that is free with one arm in a module. */
export const freeHand = (config: SuitConfig): Side | null => config.arms.length === 1 ? (config.arms[0] === 'left' ? 'right' : 'left') : null;

/** The stops of a suit, the wearer's own first. Nothing powered needs no stop button: the pull-tabs let the cords go. */
export function stopsFor(config: SuitConfig): Stop[] {
  const tabs: Stop = { id: 'pull-tabs', name: config.legs.length === 2 ? 'Pull-tabs on the cords' : 'Pull-tab on the cord', who: 'The wearer or a helper: lets a cord go.', onBody: true };
  const legs = config.legs.length ? [tabs] : [];
  if (!config.arms.length) return legs;
  const push: Stop = { id: 'push-arm', name: `Push against an arm for ${STOP_RULE.holdS} s`, who: 'The wearer: the arm stalls and stops.', onBody: true };
  const app: Stop = { id: 'app', name: 'Stop in the app', who: 'A helper nearby, on their phone or tablet.', onBody: false };
  const free = freeHand(config);
  return free
    ? [{ id: 'belt-button', name: 'Belt button, placed toward the free hand', who: `The wearer’s free ${free} hand, or a helper.`, onBody: true }, push, app, ...legs]
    : [{ id: 'chin-pad', name: 'Chin pad at the collar', who: 'The wearer, with no hand: a dip of the chin presses it.', onBody: true },
      { id: 'belt-button', name: 'Belt button', who: 'A helper.', onBody: true }, push, app, ...legs];
}
/** The wearer's own stop in a few words, for a tile. */
export const wearersStop = (config: SuitConfig): string =>
  !config.arms.length ? (config.legs.length === 2 ? 'Pull-tabs' : config.legs.length ? 'Pull-tab' : 'None yet') : noFreeHand(config) ? 'Chin pad' : 'Belt button';
/** Why that stop, in a sentence. */
export function stopReason(config: SuitConfig): string {
  if (!hasLimb(config)) return '';
  if (!config.arms.length) return `No motor anywhere in this suit, so nothing needs a stop button: ${config.legs.length === 2 ? 'the pull-tabs let the cords go' : 'the pull-tab lets the cord go'}.`;
  const free = freeHand(config);
  return free ? `The ${free} hand is free, so the stop is a button on the belt placed toward it.`
    : 'Both arms are in modules, so no hand is free: a dip of the chin presses the pad at the collar.';
}

/* ---- Steps and checks ---- */

export type StepId = 'wearer' | 'limbs' | 'core' | 'arms' | 'legs' | 'together' | 'stops' | 'result';
export interface StepInfo { id: StepId; title: string; aim: string }
export const STEPS: readonly StepInfo[] = [
  { id: 'wearer', title: 'The wearer', aim: 'The lifelike simulated person the suit is worked out on: their height, weight and leg strength.' },
  { id: 'limbs', title: 'The suit for these limbs', aim: 'The core everyone wears, and one module clipped on for each limb that needs help. Each module runs its own standard; step 6 checks them as one suit.' },
  { id: 'core', title: 'The core', aim: 'One harness for every module: its parts weighed, the docks in use and the one cord family.' },
  { id: 'arms', title: 'Arm modules', aim: 'Each arm module is the arm assist standard’s design for that arm, with its hand end, at the lightest machine its own checks allow.' },
  { id: 'legs', title: 'Leg modules', aim: 'Each leg module is one cord of the hip assist standard, with no motor, worked with everything else the wearer carries.' },
  { id: 'together', title: 'Together: the whole suit', aim: 'Seven checks of the suit as one thing, each where it acts on the body.' },
  { id: 'stops', title: 'Stops for this suit', aim: 'Where the wearer’s stop is for what is worn, and every other way the suit is stopped.' },
  { id: 'result', title: 'Pass or fail, suit code and parts', aim: 'Every check in one list, what would make each failure pass, the suit code and one parts list.' },
];
export const stepInfo = (id: StepId): StepInfo => STEPS.find(step => step.id === id)!;

/** A whole-suit check's state. `not-run` is a check nothing can work out yet, and says what is waited for; `not-part` is
 * one the suit as picked has nothing to check. */
export type CheckState = 'pass' | 'fail' | 'not-run' | 'not-part';
export type TogetherId = 'standing' | 'mass' | 'shoulders' | 'straps' | 'clear' | 'reach' | 'stop';
/** Where on the body a check acts, for its numbered mark in the view. */
export type MarkPlace = 'knees' | 'trunk' | 'shoulder' | 'chest' | 'between' | 'handle' | 'chin' | 'belt' | 'pull-tab';
export interface SuitCheck {
  id: TogetherId;
  number: number;
  label: string;
  state: CheckState;
  /** The figure in one line, for the list. */
  value: string;
  /** The whole reading. */
  text: string;
  basis: string;
  /** What would make a failure pass, or null. */
  fix: string | null;
  place: MarkPlace;
}

export interface StepDesign extends StepInfo { number: number; decided: Decided[]; tables: Table[]; why: string[] }

/** One arm module: the arm standard's design for that arm, at the lightest machine its checks allow. */
export interface ArmModule {
  side: Side;
  /** Null until the arm is sized, or where the standard cannot work it out, with why. */
  design: ArmDesign | null;
  problem: string;
  /** Whether the machine checked is the one in the design or the lighter one the arm standard would draw, and what that saves, kg. */
  source: 'drawn' | 'lightest';
  savedKg: number;
}
/** The leg modules: the hip standard's design with everything else the wearer carries on the body. */
export interface LegModules { sides: Side[]; standard: HipsStandard; /** The same wearer in the leg suit alone. */ alone: HipsStandard; carried: Carried[] }

/** One line of the suit's one parts list. */
export interface SuitPart { module: string; name: string; grams: number | null; basis: string }

export interface SuitInputs {
  config: SuitConfig;
  wearer: WearerId;
  /** The arm standard's inputs for each chosen arm, or null for one not sized yet. */
  arms: Partial<Record<Side, ArmInputs | null>>;
}

export interface SuitDesign {
  inputs: SuitInputs;
  config: SuitConfig;
  name: string;
  /** SU1-XXXX-XXXX: the same for the same inputs, different when any module, check or part differs. */
  code: string;
  steps: StepDesign[];
  core: CoreDesign;
  arms: ArmModule[];
  legs: LegModules | null;
  /** The seven whole-suit checks, in their order. */
  checks: SuitCheck[];
  failures: SuitCheck[];
  /** Checks that are part of the suit and cannot be worked out yet. */
  open: SuitCheck[];
  /** Whether each module's own standard passes. */
  modules: { name: string; standard: string; code: string | null; passes: boolean | null; failing: string[] }[];
  /** To the standard: every whole-suit check that is part of the suit passes and every module passes its own standard. */
  passes: boolean;
  stops: Stop[];
  /** The chin pad tried on this wearer, where both arms are in modules; else null. */
  chinPad: ChinPadTrial | null;
  parts: SuitPart[];
  /** The suit's whole mass, kg, and what of it is worn where. A null mass has a part with none. */
  mass: { totalKg: number; coreKg: number; armsKg: number; legsKg: number; unweighed: string[] };
}

const text = (value: string): Value => ({ text: value });
const kg = (value: number) => `${value.toFixed(2)} kg`;
const share = (value: number) => `${(value * 100).toFixed(1)}%`;
const legsOf = (config: SuitConfig): SuitLegs => config.legs.length === 2 ? 'both' : config.legs[0]!;
const armName = (side: Side) => `${capital(side)} arm module`;
const legName = (side: Side) => `${capital(side)} leg module`;

/** The arm standard's design for an arm at the lightest machine its own checks allow: the machine in the design where it is
 * the lightest that passes, else the one the standard would draw, whose motors are the lightest that hold each joint and
 * whose links are at their thinnest walls. */
function armModule(side: Side, inputs: ArmInputs | null | undefined): ArmModule {
  if (!inputs) return { side, design: null, problem: `The ${side} arm is not sized yet: measure it or try a simulated arm, in the arm standard.`, source: 'drawn', savedKg: 0 };
  try {
    const drawn = armDesign(inputs);
    if (drawn.source === 'proposed') return { side, design: drawn, problem: '', source: 'lightest', savedKg: 0 };
    const lightest = armDesign({ ...inputs, machine: null, ids: null });
    const saved = drawn.budget.totalKg - lightest.budget.totalKg;
    // The lighter machine is taken only where it passes what the drawn one passes: lightening may not cost a check.
    const take = saved > 1e-3 && lightest.failures.every(check => drawn.failures.some(other => other.id === check.id));
    return take ? { side, design: lightest, problem: '', source: 'lightest', savedKg: saved } : { side, design: drawn, problem: '', source: 'drawn', savedKg: 0 };
  } catch (cause) {
    return { side, design: null, problem: cause instanceof Error ? cause.message : String(cause), source: 'drawn', savedKg: 0 };
  }
}

/** The hardest an arm's cables are pulled, N: the most any joint asks of one to hold it, at the pose it is drawn in. */
const armPullN = (design: ArmDesign): number => Math.ceil(Math.max(0, ...design.loads.flatMap(load => load.holds.map(hold => hold.tensionN ?? 0))));

/** The core parts a suit has beyond those of its leg modules alone, as masses on the body. */
function extraCore(full: readonly CorePart[], legsOnly: readonly CorePart[]): Carried[] {
  const had = new Map(legsOnly.map(p => [p.id, p.grams]));
  return full.map(p => ({ grams: p.grams - (had.get(p.id) ?? 0), on: p.on })).filter(c => c.grams > 0);
}

/** Where the belt's stop button is: on the front of the belt, half way from the buckle to the hip of the free hand. */
function stopButtonReach(skeleton: MeasuredSkeleton, free: Side): { reaches: boolean; missMm: number } {
  const posed = poseAtJoints(skeleton, STANDING), hip = legJoints(posed, free).hip, belt = sectionOf(posed.body, 'belt'), o = free === 'left' ? 1 : -1;
  const facing: Vec = [1, 0, 0], at: Vec = [belt.atMm[0] + belt.depthMm / 2 + 12, o * Math.abs(hip[1]) / 2, belt.atMm[2]];
  const found = reachFor(posed, free, { at, facing, base: [at[0] - 6, at[1], at[2]] }, {});
  return { reaches: found.reaches, missMm: found.missMm };
}

const workedOut = new Map<string, HipsStandard>();
/** The hip standard for a wearer with what else they carry, worked once for the same wearer, legs and masses. */
function hipsWith(wearer: WearerId, legs: SuitLegs, carried: readonly Carried[]): HipsStandard {
  if (!carried.length) return standardFor(wearer, legs);
  const key = `${wearer} ${legs} ${carried.map(c => `${c.on}:${Math.round(c.grams)}`).join(',')}`;
  let found = workedOut.get(key);
  if (!found) {
    found = hipsStandard({ ...wearerWith(wearer, legs), carried });
    workedOut.set(key, found);
  }
  return found;
}

/** The most of a leg joint's strength standing up, sitting down or going back to the seat asks, and where. */
function hardest(standard: HipsStandard): { share: number; joint: 'knee' | 'hip'; doing: string } {
  const e = standard.design.efforts;
  const all = ([['standing up', e.today], ['sitting down', e.sit], ['going back to the seat', e.keptOn]] as const)
    .flatMap(([doing, effort]) => (['knee', 'hip'] as const).map(joint => ({ share: effort[joint], joint, doing })));
  return all.reduce((a, b) => b.share > a.share ? b : a);
}

/** The suit for these inputs: every module's own standard, the core, the seven whole-suit checks, the code and the parts.
 * Whole body it takes several seconds: the hip standard is worked twice, with the suit's mass and without. */
export function suitDesign(inputs: SuitInputs): SuitDesign {
  const config = inOrder(inputs.config);
  if (!hasLimb(config)) throw Error('Pick at least one arm or one leg: a suit is the core and a module for each limb picked.');
  const wearer = WEARERS.find(item => item.id === inputs.wearer);
  if (!wearer) throw Error('Choose a simulated wearer first.');
  const skeleton = measuredSkeleton({ heightMm: wearer.heightMm, arm: proportionalArm(wearer.heightMm) });
  const body = coreBodyOf(skeleton);

  const arms = config.arms.map(side => armModule(side, inputs.arms[side]));
  const sized = arms.every(arm => arm.design);
  const armsKg = arms.reduce((sum, arm) => sum + (arm.design?.budget.totalKg ?? 0), 0);

  // The leg modules carry everything else the suit puts on the body: the arm machines, part on the arms and part at the
  // back, and the core parts the arms bring. With an arm not sized yet its mass is unknown, so the legs are worked alone
  // and the checks that need the whole mass say they are not run.
  const legsOnly: SuitConfig = { arms: [], legs: config.legs };
  const fullParts = coreParts(config, body), aloneParts = coreParts(legsOnly, body);
  const carried: Carried[] = config.arms.length && sized ? [
    ...extraCore(fullParts, config.legs.length ? aloneParts : []),
    ...arms.flatMap(arm => [{ grams: arm.design!.budget.armKg * 1000, on: 'arms' as const }, { grams: arm.design!.budget.backKg * 1000, on: 'trunk' as const }]),
  ] : [];
  const carriedKg = carried.reduce((sum, c) => sum + c.grams, 0) / 1000;
  const legs: LegModules | null = config.legs.length
    ? { sides: [...config.legs], standard: hipsWith(inputs.wearer, legsOf(config), carried), alone: standardFor(inputs.wearer, legsOf(config)), carried }
    : null;

  // The core for every module together: the leg cords' pull from the hip standard, the arms' weight and rated load.
  const belt = legs?.standard.design.fitting.find(piece => piece.id === 'hip-belt');
  const loads: Loads = {
    armsKg: arms.map(arm => (arm.design?.budget.totalKg ?? 0) + pounds(RATED_BENT_LB)),
    legBreakN: legs ? BREAK_N : 0, legSeatedN: legs?.standard.design.pulls.seated ?? 0,
    beltArcN: belt?.forceN ?? 0, beltArcSeatedN: belt?.seatedN ?? 0,
  };
  const armCable = itemById(ARM_CABLE_ITEM) ?? null;
  const cords: ModuleCord[] = [
    ...(legs ? [{ module: 'Leg cords', workingN: BREAK_N, rope: legs.standard.design.rope.item }] : []),
    ...arms.filter(arm => arm.design).map(arm => ({ module: `${capital(arm.side)} arm cables`, workingN: armPullN(arm.design!), rope: armCable })),
  ];
  const core = coreDesign(skeleton, config, loads, cords);
  const coreCheck = (id: string): CoreCheck => core.checks.find(check => check.id === id)!;

  /* ---- The seven checks ---- */
  const checks: SuitCheck[] = [];
  const add = (id: TogetherId, label: string, place: MarkPlace, found: Pick<SuitCheck, 'state' | 'value' | 'text' | 'basis' | 'fix'>) =>
    checks.push({ id, number: checks.length + 1, label, place, ...found });
  const waits = arms.filter(arm => !arm.design).map(arm => arm.problem).join(' ');
  const fromCore = (check: CoreCheck, value: string): Pick<SuitCheck, 'state' | 'value' | 'text' | 'basis' | 'fix'> =>
    ({ state: check.pass ? 'pass' : 'fail', value, text: check.text, basis: check.basis, fix: null });

  // 1. Standing up and sitting down.
  const standingBasis = `Within the wearer’s own strength today, standing up, sitting down and going back to the seat part way up, with every module’s mass where it is worn: the arm modules’ on the arms and at the back, the battery, controller and frame on the back, the stop button and belt docks on the belt. The side view lumps the arms with the trunk, so what rides on the arms is taken at the elbows’ height (an estimate).`;
  if (!sized) add('standing', 'Standing up and sitting down', 'knees', { state: 'not-run', value: 'Not run yet: an arm is not sized', text: `Standing up needs every module’s mass. ${waits}`, basis: standingBasis, fix: null });
  else if (legs) {
    const now = hardest(legs.standard), alone = hardest(legs.alone), pass = now.share <= 1;
    const d = legs.standard.design, trained = Math.max(d.efforts.trained.knee / RISE_TARGET.knee, d.efforts.trained.hip / RISE_TARGET.hip);
    let fix: string | null = null;
    if (!pass) {
      // Between the leg suit alone and this suit the share climbs a little faster than in a straight line, so a straight
      // line between the two worked points puts the limit a little low: the figure errs to the safe side.
      const room = alone.share < 1 && now.share > alone.share ? Math.floor(carriedKg * (1 - alone.share) / (now.share - alone.share) * 10) / 10 : 0;
      const needs = Math.ceil(wearer.strength * now.share * 100);
      const lighter = room > 0
        ? `about ${room.toFixed(1)} kg or less added to the leg suit; this suit adds ${carriedKg.toFixed(1)} kg, ${armsKg.toFixed(1)} kg of it the arm modules at their lightest and ${(carriedKg - armsKg).toFixed(1)} kg the battery, controller, frame, docks and stop`
        : `the leg suit alone already takes ${share(alone.share)}, so no added mass passes`;
      fix = `${lighter}; or legs at ${needs}% of a healthy older adult’s strength, not ${Math.round(wearer.strength * 100)}%${trained <= 1 ? `. After the training the hip standard plans (${Math.round(TRAINING_GAIN.knee * 100)}% more at the knee, ${Math.round(TRAINING_GAIN.hip * 100)}% at the hip) the same wearer stands up in this suit within a healthy older adult’s share` : ''}.${arms.length ? ` The arm modules are already at the lightest machines their own checks allow${arms.some(arm => arm.source === 'drawn') ? ', or as drawn where a lighter one would cost a check' : ''}, so this suit` : ' This suit'} is too heavy for this wearer to stand up in today.`;
    }
    add('standing', 'Standing up and sitting down', 'knees', {
      state: pass ? 'pass' : 'fail', value: `${share(now.share)} of the wearer’s ${now.joint} strength, ${now.doing}`,
      text: `${sentence(now.doing)} in the whole suit takes ${share(now.share)} of the wearer’s ${now.joint} strength at its most${carriedKg ? `, from ${share(alone.share)} in the leg suit alone: the suit puts ${carriedKg.toFixed(1)} kg more on the body` : ''}.`,
      basis: standingBasis, fix,
    });
  } else {
    const bare = standingBare(wearer, carried), pass = bare.knee <= 1 && bare.hip <= 1;
    add('standing', 'Standing up and sitting down', 'knees', {
      state: pass ? 'pass' : 'fail', value: `${share(bare.knee)} at the knee, ${share(bare.hip)} at the hip, of a healthy older adult’s strength`,
      text: `With no leg module the wearer stands up on their own legs, taken as a healthy older adult’s: carrying the suit’s ${carriedKg.toFixed(1)} kg takes ${share(bare.knee)} of their knee strength and ${share(bare.hip)} of their hip strength, from ${share(RISE_TARGET.knee)} and ${share(RISE_TARGET.hip)} with nothing worn.`,
      basis: `${standingBasis} A healthy older adult uses ${share(RISE_TARGET.knee)} of their knee strength and ${share(RISE_TARGET.hip)} of their hip strength to stand up (Samuel et al. 2013).`,
      fix: pass ? null : 'a leg module on each leg, or a lighter suit.',
    });
  }

  // 2. Total mass, every part weighed.
  const legParts = legs ? legs.standard.design.parts.filter(part => !core.parts.some(c => c.id === part.id) && !aloneParts.some(c => c.id === part.id)) : [];
  const legsKg = legParts.reduce((sum, part) => sum + part.grams, 0) / 1000;
  const unweighed = arms.flatMap(arm => arm.design ? [...arm.design.budget.gaps.map(gap => `${gap.name} (${arm.side} arm)`), ...arm.design.budget.pending.map(name => `${name} (${arm.side} arm)`)] : []);
  const totalKg = core.massKg + armsKg + legsKg;
  const over = [
    ...arms.filter(arm => arm.design && arm.design.budget.totalKg > TARGET_KG).map(arm => `the ${arm.side} arm module weighs ${kg(arm.design!.budget.totalKg)}, over the ${TARGET_KG} kg the arm standard holds a machine to`),
    ...(legs && legs.standard.design.massKg > MASS_LIMIT_KG ? [`the leg suit weighs ${kg(legs.standard.design.massKg)}, over the ${MASS_LIMIT_KG} kg the hip standard holds it to`] : []),
  ];
  const massBasis = `Every part of the core has a mass (src/suit/core.ts), the back unit included: the back panel, frame, controller, battery, stop button and straps. Each arm machine is held to ${TARGET_KG} kg by the arm standard and the leg suit to ${MASS_LIMIT_KG} kg by the hip standard; what the whole suit may weigh is what the wearer stands up in, check 1.`;
  if (!sized) add('mass', 'Total mass', 'trunk', { state: 'not-run', value: 'Not run yet: an arm is not sized', text: waits, basis: massBasis, fix: null });
  else add('mass', 'Total mass', 'trunk', {
    state: unweighed.length || over.length ? 'fail' : 'pass',
    value: `${totalKg.toFixed(1)} kg${unweighed.length ? `; ${unweighed.length} part${unweighed.length === 1 ? '' : 's'} with no mass yet` : ', every part weighed'}`,
    text: `${kg(totalKg)} in all: the core ${kg(core.massKg)}${config.arms.length ? ` with its back unit, the arm module${arms.length === 1 ? '' : 's'} ${kg(armsKg)}` : ''}${legs ? `, the leg module${config.legs.length === 1 ? '' : 's'} ${kg(legsKg)}` : ''}.${over.length ? ` ${sentence(over.join('; '))}.` : ''}`,
    basis: massBasis,
    fix: unweighed.length ? `a mass for ${unweighed.join(', ')}.` : over.length ? 'each module within its own standard’s mass.' : null,
  });

  // 3 to 6. The core's own checks, for every module together.
  const shoulders = coreCheck('core-shoulders'), onShoulders = config.legs.length * loads.legBreakN;
  add('shoulders', `Shoulders at or under ${SHOULDERS_N} N`, 'shoulder', fromCore(shoulders, `${onShoulders} N of ${SHOULDERS_N} N${config.arms.length ? ', the arms carried on the belt' : ''}`));
  const straps = coreCheck('core-straps');
  add('straps', `Straps at or under ${STRAP_KPA} kPa, ${ALL_DAY_KPA} kPa seated`, 'chest', !sized
    ? { state: 'not-run', value: 'Not run yet: an arm is not sized', text: `The belt is checked under the arms’ weight. ${waits}`, basis: straps.basis, fix: null }
    : { ...fromCore(straps, straps.pass ? `Shoulder straps ${core.strapWidthMm} mm wide; every strap within both limits` : 'A strap presses past its limit'), fix: straps.pass ? null : 'a wider strap or belt.' });
  const pair = config.arms.length + config.legs.length > 1, clear = coreCheck('core-clear');
  add('clear', 'Modules clear of each other', 'between', pair
    ? { ...fromCore(clear, clear.pass ? 'Clear in the everyday activities and in standing up and sitting down' : 'Two modules meet'), fix: clear.pass ? null : 'the module moved off the other’s path, as the reading names them.' }
    : { state: 'not-part', value: 'One module is worn, so no module meets another', text: clear.text, basis: clear.basis, fix: null });
  const reach = coreCheck('core-reach');
  add('reach', 'Hands reach the slides and pull-tabs', 'handle', config.legs.length
    ? { ...fromCore(reach, reach.pass ? `${config.legs.length === 2 ? 'Both slides and both pull-tabs' : 'The slide and the pull-tab'} reached standing` : 'A slide or pull-tab is out of reach'), fix: reach.pass ? null : 'the slide and pull-tab moved forward on the belt, toward the hand.' }
    : { state: 'not-part', value: 'No leg module, so no slide or pull-tab', text: reach.text, basis: reach.basis, fix: null });

  // 7. A stop within reach, for what is worn.
  const stops = stopsFor(config), free = freeHand(config);
  const chinPad = noFreeHand(config) ? chinPadTrial(skeleton, config) : null;
  const stopBasis = 'Nothing powered: the pull-tabs let the cords go and no stop button is needed. One arm: a button on the belt reached by the free hand. Both arms: a stop that needs no hand, the chin pad at the collar, beside the belt button for a helper.';
  if (!config.arms.length) {
    const tabs = reaches(skeleton, config).filter(handle => handle.name.endsWith('pull-tab')), missed = tabs.filter(handle => !handle.hand);
    add('stop', 'A stop within reach', 'pull-tab', {
      state: missed.length ? 'fail' : 'pass', value: missed.length ? 'A pull-tab is out of reach' : `The pull-tab${tabs.length === 1 ? '' : 's'}: no motor, so no stop button`,
      text: missed.length ? `Out of reach: ${missed.map(handle => `the ${handle.name}, ${handle.missMm.toFixed(0)} mm short`).join('; ')}.` : `${sentence(tabs.map(handle => `the ${handle.name} is reached by the ${handle.hand} hand`).join('; '))}: pulling a tab lets its cord go. Nothing in this suit is powered.`,
      basis: stopBasis, fix: missed.length ? 'the pull-tab moved forward on the belt, toward the hand.' : null,
    });
  } else if (free) {
    const found = stopButtonReach(skeleton, free);
    add('stop', 'A stop within reach', 'belt', {
      state: found.reaches ? 'pass' : 'fail', value: found.reaches ? `Belt button, by the free ${free} hand` : `The belt button is ${found.missMm.toFixed(0)} mm out of the free hand’s reach`,
      text: `The stop button sits on the front of the belt, half way from the buckle to the ${free} hip. The free ${free} hand ${found.reaches ? 'reaches it standing' : `falls ${found.missMm.toFixed(0)} mm short of it standing`}.`,
      basis: stopBasis, fix: found.reaches ? null : 'the button moved along the belt toward the free hand.',
    });
  } else {
    const failed = [...chinPad!.reachFails, ...chinPad!.accidentFails], tried = chinPad!.rows.length;
    add('stop', 'A stop within reach', 'chin', {
      state: chinPad!.passes ? 'pass' : 'fail',
      value: chinPad!.passes ? `Chin pad, by a ${chinPad!.pressDeg}° dip of the chin; not pressed by accident in ${tried} trials`
        : `Chin pad: ${chinPad!.reachFails.length ? 'out of reach' : `reached by a ${chinPad!.pressDeg}° dip of the chin`}, but ${chinPad!.accidentFails.length} of ${tried} trials ${chinPad!.accidentFails.length === 1 ? 'presses' : 'press'} it by accident`,
      text: `Both arms are in modules, so the wearer’s stop is the chin pad at the collar, tried on the simulated body standing, seated, in a car seat and lying, and in the fifteen everyday activities. ${chinPad!.reachFails.length ? 'It is out of reach' : `The chin reaches it in all four postures with a ${chinPad!.pressDeg}° dip, and no hand, forearm or arm module comes onto it in any activity`}.${failed.length ? ` What fails: ${failed.map(row => `${row.label.toLowerCase()} (${row.value.toLowerCase()})`).join('; ')}.` : ''}`,
      basis: `${stopBasis} ${chinPad!.basis}`, fix: chinPad!.fix,
    });
  }

  /* ---- Modules, parts, steps and the code ---- */
  const coreFails = core.checks.filter(check => !check.pass).map(check => check.label);
  const modules: SuitDesign['modules'] = [
    ...arms.map(arm => ({ name: armName(arm.side), standard: ARM_STANDARD.id, code: arm.design?.code ?? null, passes: arm.design ? arm.design.passes : null, failing: arm.design?.failures.map(check => check.label) ?? [] })),
    ...(legs ? [{ name: config.legs.length === 2 ? 'Leg modules, left and right' : legName(config.legs[0]!), standard: HIPS_STANDARD.id, code: legs.standard.code, passes: legs.standard.passes, failing: legs.standard.failures.map(check => check.label) }] : []),
    // The core is listed with the modules only where a check of its own fails: the one cord family is not among the seven
    // whole-suit checks, and a suit with a rope under its factor is not to the standard.
    ...(coreFails.length ? [{ name: 'Core', standard: 'Suit core', code: null, passes: false, failing: coreFails }] : []),
  ];
  const parts: SuitPart[] = [
    ...core.parts.map(part => ({ module: 'Core', name: part.name, grams: part.grams, basis: part.basis })),
    ...arms.flatMap(arm => arm.design ? arm.design.budget.lines.map(line => ({ module: armName(arm.side), name: line.name, grams: Math.round(line.kg * 1000), basis: line.basis })) : []),
    ...arms.flatMap(arm => arm.design ? [...arm.design.budget.gaps.map(gap => gap.name), ...arm.design.budget.pending].map(name => ({ module: armName(arm.side), name, grams: null, basis: 'No mass yet.' })) : []),
    ...legParts.map(part => ({ module: config.legs.length === 2 ? 'Leg modules' : legName(config.legs[0]!), name: part.name, grams: part.grams, basis: part.basis })),
  ];
  const failures = checks.filter(check => check.state === 'fail'), open = checks.filter(check => check.state === 'not-run');
  const passes = failures.length === 0 && open.length === 0 && modules.every(module => module.passes === true);
  const mass = { totalKg, coreKg: core.massKg, armsKg, legsKg, unweighed };
  const name = suitName(config);

  const made: Record<StepId, Pick<StepDesign, 'decided' | 'tables' | 'why'>> = {
    wearer: {
      decided: [
        { label: 'Wearer', value: text(`${wearer.name}: ${wearer.heightMm} mm, ${wearer.massKg} kg, a simulated person, not a real one`) },
        { label: 'Leg strength', value: text(config.legs.length ? `${Math.round(wearer.strength * 100)}% of a healthy older adult’s${config.legs.length === 1 ? ` in the ${config.legs[0]} leg; the other leg has its own` : ''}` : 'A healthy older adult’s: no leg needs help') },
      ],
      tables: [],
      why: ['Every module is worked out on the same lifelike simulated body, at this height and weight, so the modules fit each other and the checks of the whole suit are of one person.'],
    },
    limbs: {
      decided: [
        { label: 'Suit', value: text(name) },
        { label: 'Wearer’s stop', value: text(free ? `Belt button, by the free ${free} hand` : wearersStop(config)) },
        { label: 'Cord family', value: text(`HMPE rope, ${CORD_FACTOR}x its working pull`) },
        { label: 'Docks in use', value: text(`${docksFor(config).length} of 4`) },
        { label: 'Motors', value: text(String(motorsOf(config))) },
      ],
      tables: [],
      why: [
        'A suit is one core everyone wears and one module for each limb picked; any mix is allowed. An arm module is the arm assist standard’s design for that arm with the hand assist as its hand end. A leg module is one cord of the hip assist standard with its hip frame, knee frame and two cuffs.',
        'Legs and hands work with no power. Only an arm module has motors, and they sit on the back panel’s arm mount with the battery and controller low on the panel.',
      ],
    },
    core: {
      decided: [
        { label: 'Core mass', value: text(kg(core.massKg)) },
        { label: 'Shoulder straps', value: { mm: core.strapWidthMm } },
        { label: 'Back unit', value: text(config.arms.length ? 'Battery, controller, frame and stop button, for the arm modules' : 'None: no battery, controller or stop button without an arm module') },
      ],
      tables: [
        { caption: 'The docks in use', columns: ['Takes', 'Where'], rows: docksFor(config).map(dock => ({ label: `${capital(dock.side)} ${dock.takes === 'arm' ? 'shoulder' : 'belt'} dock`, cells: [text(`The ${dock.side} ${dock.takes} module`), text(dock.where)] })) },
        { caption: 'The core’s parts, each weighed', columns: ['Mass', 'From'], rows: core.parts.map(part => ({ label: part.name, cells: [text(`${part.grams} g`), text(part.basis)] })) },
        { caption: 'One cord family', columns: ['Rule'], rows: [['Rope', `HMPE rated at ${CORD_FACTOR} times its working pull`], ['End links', CORD_FAMILY.endLinks], ['Sheath', CORD_FAMILY.sheath], ['Spares', CORD_FAMILY.spares], ['Inspection', CORD_FAMILY.inspection]].map(([label, rule]) => ({ label: label!, cells: [text(rule!)] })) },
        { caption: 'The cord family, checked', columns: ['Result', 'Reading'], rows: [coreCheck('core-cords')].map(check => ({ label: check.label, cells: [text(check.pass ? 'Pass' : 'Fail'), text(check.text)] })) },
      ],
      why: ['One pair of shoulder straps, one chest band with the one monitor, one hip belt and one back panel. A design fits only the docks its modules use.'],
    },
    arms: {
      decided: arms.map(arm => ({ label: armName(arm.side), value: text(arm.design ? `${arm.design.code}, ${kg(arm.design.budget.totalKg)}: ${kg(arm.design.budget.armKg)} on the arm, ${kg(arm.design.budget.backKg)} at the back` : arm.problem) })),
      tables: arms.some(arm => arm.design) ? [{
        caption: 'Each arm module against the arm assist standard, at its lightest machine',
        columns: ['Arm standard', 'Machine', 'Mass', 'Lightened'],
        rows: arms.filter(arm => arm.design).map(arm => ({ label: armName(arm.side), cells: [
          text(arm.design!.passes ? 'Passes' : `${arm.design!.failures.length} of ${arm.design!.checks.length} checks fail`),
          text(arm.source === 'lightest' ? 'The lightest the arm standard draws' : 'As drawn in the design'),
          text(kg(arm.design!.budget.totalKg)),
          text(arm.savedKg > 0 ? `${Math.round(arm.savedKg * 1000)} g lighter than the machine drawn in the design` : 'Already the lightest its checks allow'),
        ] })),
      }] : [],
      why: config.arms.length ? [
        'Each arm module runs the arm assist standard with that arm’s own measurements, and its hand end is the hand assist standard’s: springs open the fingers and the wearer’s own grip closes them, with no motor.',
        'The suit takes each arm at the lightest machine its own checks allow: at each joint the lightest motor and smallest reduction in the library that holds the rated lift at the design’s safety factor, and every link at the thinnest wall that holds. A machine drawn heavier in the design is weighed at that lightest machine, where it passes all the drawn one does.',
      ] : ['No arm module is worn: nothing in this suit has a motor.'],
    },
    legs: {
      decided: legs ? [
        { label: 'Leg modules', value: text(`${legs.standard.code}, ${kg(legsKg)}, ${config.legs.length === 2 ? 'a cord on each leg' : `one cord, on the ${config.legs[0]} leg`}`) },
        { label: 'Carried beside the leg suit', value: text(carriedKg ? `${carriedKg.toFixed(1)} kg: the arm modules and the core parts they bring` : 'Nothing: the leg suit is the whole suit') },
        { label: 'Hip standard', value: text(legs.standard.passes ? `All ${legs.standard.checks.length} checks pass` : `${legs.standard.failures.length} of ${legs.standard.checks.length} checks fail`) },
      ] : [],
      tables: legs && legs.standard.failures.length ? [{ caption: 'The hip standard’s checks that fail in this suit', columns: ['Reading', 'To pass'], rows: legs.standard.failures.map(check => ({ label: check.label, cells: [text(check.text), text(check.fix ?? '')] })) }] : [],
      why: legs ? [
        'Each leg module is an elastic cord from the harness round the hip frame and the knee frame to the shank cuff, with a Rise–Steady slide and a pull-tab on the belt. It has no motor and works with no power.',
        ...(carriedKg ? [`The hip standard is run with the ${carriedKg.toFixed(1)} kg the rest of the suit puts on the body, where it is worn, so its technique, bands and checks are for this suit and its code differs from the leg suit worn alone.`] : []),
      ] : ['No leg module is worn.'],
    },
    together: { decided: [], tables: [], why: [] },
    stops: {
      decided: [{ label: 'Wearer’s stop', value: text(free ? `Belt button, by the free ${free} hand` : wearersStop(config)) }],
      tables: [
        { caption: 'Where the stops are', columns: ['Who'], rows: stops.map((stop, i) => ({ label: `${i + 1}. ${stop.name}`, cells: [text(stop.who)] })) },
        { caption: 'By what is worn', columns: ['Wearer’s stop'], rows: [
          { label: 'Nothing powered: legs or hands only', cells: [text('The pull-tabs let the cords go; no stop button is needed')] },
          { label: 'One arm', cells: [text('The belt button, by the free hand')] },
          { label: 'Two arms or the whole body', cells: [text('The chin pad at the collar, beside the belt button, the helper’s Stop in the app and pushing against an arm')] },
        ] },
        ...(chinPad ? [
          { caption: 'The chin pad, tried on the simulated body', columns: ['Result', 'Reading'], rows: chinPad.rows.map(row => ({ label: row.label, cells: [text(row.pass ? 'Pass' : 'Fail'), text(row.value)] })) },
          { caption: 'Not tried: the simulated body cannot show these', columns: ['Why'], rows: chinPad.notTried.map(line => { const [what, why] = line.split(': '); return { label: what!, cells: [text(why ?? '')] }; }) },
        ] : []),
      ],
      why: [stopReason(config), ...(config.arms.length ? [STOP_RULE.text] : []), ...(chinPad?.fix ? [`The chin pad as tried does not pass. ${chinPad.fix}`] : [])],
    },
    result: { decided: [{ label: 'Suit mass', value: text(sized ? kg(totalKg) : 'Not known until every arm is sized') }], tables: [], why: [] },
  };
  const steps = STEPS.map((info, i) => ({ ...info, number: i + 1, ...made[info.id] }));

  const hash = digest(canonicalJson({
    standard: SUIT_STANDARD.id, config, wearer: inputs.wearer,
    modules: modules.map(module => [module.name, module.code, module.passes]),
    checks: checks.map(check => [check.id, check.state, check.value]),
    parts: parts.map(part => [part.module, part.name, part.grams]),
  })).toUpperCase();
  const code = `${SUIT_STANDARD.prefix}-${hash.slice(0, 4)}-${hash.slice(4, 8)}`;

  return { inputs, config, name, code, steps, core, arms, legs, checks, failures, open, modules, passes, stops, chinPad, parts, mass };
}
