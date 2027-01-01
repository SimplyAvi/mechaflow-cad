/* The arm assist standard, AS-1: one fixed path from a person's size to the parts of the cable-tension assistive arm that lifts for
 * them. Nine steps, in order, each deciding from the person and from the steps before it, and each saying what it decided and why:
 * body and size, cuffs, the hand end, the motors and cables, the lift rating, the motor check, the machine's mass, the device
 * out of the wearer's way in everyday activities, and a summary with its design code. It draws nothing of its own physics: every
 * figure is read off the layout, lift, motor, cable and mass code the app already has, and the hand end is the hand assist
 * standard's own design.
 *
 * Nothing here is random and nothing reads the clock, so the same inputs always give the same design. See docs/arm-assist-standard.md. */
import { armSideOf } from '../../body/sides';
import { SEGMENTS, nioshLimitKg, personArm, poundsText, pounds, RATED_BENT_LB, RATED_REACH_LB, NIOSH_FAR_M } from '../../library/lifting';
import { candidateMass, GEAR_RATIOS, type TorqueNeed } from '../../library/motorTorque';
import { itemById } from '../../library/catalog';
import { sharedView, type LibraryView } from '../../library/view';
import { jointLoads, type JointLoad, type LoadContext } from '../../layout/loads';
import { liftReadout, type LiftReadout, type PoseLift } from '../../layout/liftReadout';
import { massBudget, WEARABLE_TARGET_KG, type MassBudget } from '../../layout/massBudget';
import { lightestWall, linkStrength } from '../../layout/linkCheck';
import { layoutOf, standInOf, isLink } from '../../layout/geometry';
import { adviceText, sideAdvice, otherSideOf } from '../../layout/windAdvice';
import { mountOf } from '../../layout/mounts';
import { canonicalJson, isBought, newPart, type AssemblyDocument, type MeasuredReference, type PartDocument, type PersonBrief } from '../../precision/documents';
import { digest } from '../../precision/exports';
import { unitsFor } from '../../units/units';
import { drawableReadings } from '../armShape';
import { CUFF_SHELL_MATERIALS, CUFF_MATERIALS, cuffPart, cuffRecord, linerChoiceNames, type CuffLayout, type CuffSettings } from '../cuff';
import type { HandAssistSettings } from '../hand/assist';
import { handProblem } from '../hand/handShape';
import { standardDesign as handDesign, type StandardDesign as HandDesign, type Value, type Decided, type Table } from '../hand/standard';
import { cuffKg, forearmRaces, forearmRingKg, upperReference, upperSettings, UPPER_ARM_RATIO, UPPER_READINGS_AT } from './cuffs';
import { PULLEYS, DRUM_MM, ELBOW_GUARD, SHEATH, guardOf, sizesOf, type MachineIds, type Sizes } from './machine';
import { LEAST_WALL_MM, lightestMotor, linksOf, proposeMachine } from './machineChoice';
import { activitiesFor, frameAt, FULL_BEND_DEG } from '../../body/activities';
import type { BodySide } from '../../body/lifelike/joints';
import { DOOR_CLEAR_MM, HEAD_RESTRAINT } from '../../body/surroundings';
import { CPR_S, CPR_SOURCE, EAR_DBA, EAR_SOURCE, PADS_SOURCE, poseWords, RELEASE_SOURCE, SKIN_C, SKIN_SOURCE, SLEEVE_EASE_MM } from './everyday';
import { dayChecks, dayLimits, LOAD, LOAD_SOURCES } from './dayToDay';
import { raceClearMm } from './worn';
import { ON_IT_MM } from '../../body/reach';

export type { Value, Decided, Table };

export const ARM_STANDARD = { id: 'AS-1', name: 'Arm assist standard', prefix: 'AS1' } as const;

/** What is at the end of the arm: the hand assist standard's hand (recommended: no motor, springs open the fingers and the wearer grips), or the
 * study's powered grip on the wrist control. */
export type HandEnd = 'hand-standard' | 'powered-grip';
export const handEndNames: Readonly<Record<HandEnd, string>> = { 'hand-standard': 'The hand assist standard: no motor, springs open the fingers and the wearer grips', 'powered-grip': 'The powered grip, worked by the wrist control' };

export type StepId = 'body' | 'cuffs' | 'hand' | 'motors' | 'lift' | 'motor' | 'mass' | 'everyday' | 'summary';
export interface StepInfo { id: StepId; title: string; aim: string }
/** The steps, in the order they are taken. Their order is the standard: each decides from those before it. */
export const STEPS: readonly StepInfo[] = [
  { id: 'body', title: 'Body and size', aim: 'The body outline, the arm from a simulated arm or photos, and the upper arm from standard proportions. Everything after this is decided from them.' },
  { id: 'cuffs', title: 'Forearm and upper-arm cuffs', aim: 'A padded cuff round the forearm and another round the upper arm, made by the forearm cuff tool.' },
  { id: 'hand', title: 'The hand end', aim: 'What is at the end of the arm. Heavy loads hang on a palm hook from the forearm frame, so the wrist stays free to move.' },
  { id: 'motors', title: 'Motors and cables', aim: 'Two motors at the back, from the library, wind the shoulder and elbow cables, laid out from the person’s sizes. Drag any of them to move it.' },
  { id: 'lift', title: 'What the arm can lift', aim: 'The most the hand can lift with the arm stretched out and with the elbow bent, against the rating.' },
  { id: 'motor', title: 'Motor check and cable sides', aim: 'Each joint’s motor at the worst pose, and which side of each pulley a cable passes.' },
  { id: 'mass', title: 'Mass and the lightest walls', aim: 'The whole machine against 5 kg, with every link at the thinnest wall that holds.' },
  { id: 'everyday', title: 'Out of the wearer’s way', aim: 'The arm assist worn through everyday activities, from eating to lying in bed: where a part presses, a cable crosses the skin, the cuffs meet, or the device catches on a chair, a table, a doorway or a bed.' },
  { id: 'summary', title: 'Pass or fail, design code and parts', aim: 'Every check in one list, what would make each failure pass, the design code and the parts to export.' },
];
export const stepInfo = (id: StepId): StepInfo => STEPS.find(step => step.id === id)!;

/** The rating the design is held to, as the 5 kg arm study set it. */
export const RATINGS = { bentLb: RATED_BENT_LB, reachLb: RATED_REACH_LB } as const;
/** The wall the standard keeps the machine under, kg. */
export const TARGET_KG = WEARABLE_TARGET_KG;

export interface StepDesign extends StepInfo { number: number; decided: Decided[]; tables: Table[]; why: string[] }

/** One plain pass or fail, with what would make a failure pass. */
export interface ArmCheck {
  id: string;
  step: StepId;
  label: string;
  pass: boolean;
  /** The figure, its limit and what follows, in a sentence. */
  text: string;
  /** Where the limit comes from. */
  basis: string;
  /** What would make it pass, or null where it does. */
  fix: string | null;
  /** `fix` as the design code reads it, where it gives a typed figure to more places than the code has always read it to. */
  codeFix?: string;
  /** Why it matters to the person wearing it, in a sentence: said with each day-to-day check (dayToDay.ts, everyday.ts). */
  matters?: string;
}

/** A limit the design is held to that it cannot yet be judged against, for want of a maker's figure: what the design must
 * meet, worked out for it, and where the limit comes from. Read beside the result with the day-to-day checks. */
export interface ArmLimit {
  id: string;
  step: StepId;
  label: string;
  /** What the design must meet, in figures, and what is missing to judge it. */
  text: string;
  basis: string;
  matters: string;
}

export interface ArmInputs {
  reference: MeasuredReference;
  person: PersonBrief;
  handEnd: HandEnd;
  /** The forearm cuff's settings, and the wearer's figures for the hand assist. */
  cuff: CuffSettings;
  hand: HandAssistSettings;
  safetyFactor: number;
  /** The machine as it stands in the design, or null where none is drawn yet: the one the standard would draw is used then. */
  machine: AssemblyDocument | null;
  /** The ids of what that machine is drawn from. */
  ids: MachineIds | null;
  library?: LibraryView;
}

/** A printed part of the design, as it is exported, and how many of it are worn. */
export interface ExportPart { name: string; part: PartDocument; count: number }

export interface ArmDesign {
  inputs: ArmInputs;
  /** AS1-XXXX-XXXX: the same for the same inputs, and different when any decision differs. */
  code: string;
  steps: StepDesign[];
  checks: ArmCheck[];
  /** The checks that fail, each with what would make it pass. */
  failures: ArmCheck[];
  /** What a day of wearing it asks, beyond the lift, that the design alone answers (dayToDay.ts): read beside the result, so
   * none of them is in `checks`, `failures`, `passes` or the code. */
  dayToDay: ArmCheck[];
  /** The limits stated beside them (dayToDay.ts), each what the design must meet where no figure yet says whether it does. */
  limits: ArmLimit[];
  passes: boolean;
  sizes: Sizes;
  /** The machine the checks were run on, and whether it is the one in the design, or the one the standard would draw. */
  machine: AssemblyDocument;
  ids: MachineIds;
  source: 'drawn' | 'proposed';
  lift: LiftReadout | null;
  loads: JointLoad[];
  budget: MassBudget;
  hand: HandDesign | null;
  parts: ExportPart[];
  /** What is bought, not printed, and how many of each. */
  bought: { name: string; count: number }[];
  forearmCuff: { settings: CuffSettings; layout: CuffLayout; kg: number };
  upperCuff: { reference: MeasuredReference; settings: CuffSettings; layout: CuffLayout; kg: number };
}

/* ---- Words ---- */

const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const mm = (value: number, digits = 1): Value => ({ mm: round(value, 2), digits });
const words = (text: string): Value => ({ text });
const lb = (kg: number) => poundsText(kg);
const nm = (value: number) => `${round(value, 2)} N·m`;
const g = (kg: number) => `${Math.round(kg * 1000)} g`;
const kgText = (kg: number) => `${round(kg, 2)} kg`;
const sideName = (person: PersonBrief) => armSideOf(person) === 'left' ? 'Left' : 'Right';
const motorName = (itemId: string) => itemById(itemId)?.name ?? itemId;
const list = (names: string[]): string => names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ');

/** Why the standard cannot be worked out from these, in words; null when it can. */
export function inputsProblem(inputs: Pick<ArmInputs, 'reference' | 'handEnd'>): string | null {
  if (drawableReadings(inputs.reference.readings).length < 2) return 'Two complete readings of the forearm are needed: pick a simulated arm, measure it from photos, or type them in.';
  return null;
}

/** What the standard still waits to be told before it has an arm to work out, in the words it throws for it: the forearm's
 * readings, or with the hand assist at its end the hand's two sizes. Null once it has them, and from then on working
 * nothing out is a refusal of the arm measured. */
export function stillToMeasure(inputs: Pick<ArmInputs, 'reference' | 'handEnd'>): string | null {
  return inputsProblem(inputs) ?? (inputs.handEnd === 'hand-standard' ? handProblem(inputs.reference.hand) : null);
}

/** The pose a check is worked in, read off the lift. */
const poseName = (pose: PoseLift['pose']) => pose === 'bent' ? 'with the elbow bent' : 'with the arm straight out';

/** The assembly as the checks read it: its layout and the motors mounted on it, and nothing else placed in the design, so that the
 * cuffs and the hand's pieces, which are weighed as allowances in the layout, are not counted twice. */
export function machineOf(assembly: AssemblyDocument): AssemblyDocument {
  const kept = new Set(assembly.instances.filter(instance => mountOf(instance)).map(instance => instance.id));
  return {
    ...assembly, instances: assembly.instances.filter(instance => kept.has(instance.id)),
    mates: assembly.mates.filter(mate => mate.ends.every(end => kept.has(end.instanceId))), proposals: [], nodes: [],
  };
}

/* ---- The remedies ---- */

/** What a motor that holds this joint at this load would be, as a sentence. */
function motorFix(name: string, needs: readonly TorqueNeed[], safetyFactor: number): string {
  const found = lightestMotor(needs, safetyFactor);
  if (!found) return `No library motor holds the ${name} at any of the reductions the app tries, up to ${GEAR_RATIOS.at(-1)}:1. Lighten what the ${name} carries, or lower the load.`;
  const weight = found.massG === null ? '' : `, ${Math.round(found.massG)} g`;
  return `Use ${motorName(found.itemId)} at ${found.ratio}:1 on the ${name}${weight}: it holds the ${name} at the worst pose and with the elbow bent.`;
}

/** A pose's need of each joint at the rated load. */
function needsAt(machine: AssemblyDocument, context: LoadContext, kg: number, bent: boolean, pointId: string): TorqueNeed[] {
  return jointLoads({ ...machine, liftLoadKg: kg }, { ...context, bent }).filter(load => load.pointId === pointId && load.need).map(load => load.need!);
}

/* ---- Working it out ---- */

/** Every step's decisions for these inputs. Throws, in words, what stops it. */
export function armDesign(inputs: ArmInputs): ArmDesign {
  const problem = inputsProblem(inputs);
  if (problem) throw Error(problem);
  const { reference, person, safetyFactor } = inputs;
  const library = inputs.library ?? sharedView;
  const context: LoadContext = { needs: new Map(), rebuilt: () => null, library, safetyFactor };
  const sizes = sizesOf(reference, person);

  const forearm = cuffKg(reference, inputs.cuff);
  // The forearm bar's ring bearing on the forearm as the standard draws it, straight from the wrist crease to the elbow: on
  // one too short for both races clear of the elbow guard the worn drawing has nowhere to put them, so nothing is worked
  // out, before the hand's own problems, which a hand on such a forearm would only add to. The standard draws every
  // machine with the guard; one drawn before it has none.
  const guard = inputs.machine && inputs.ids ? guardOf(inputs.machine, inputs.ids) : ELBOW_GUARD;
  const races = guard ? forearmRaces(forearm.layout, atMm => sizes.foreMm - atMm, raceClearMm(guard)) : null;
  if (races && 'problem' in races) throw Error(`${races.problem} This forearm is ${sizes.foreMm} mm from the wrist crease to the elbow.`);
  const upperRef = upperReference(reference, sizes.upperMm), upperSet = upperSettings(upperRef);
  const upper = cuffKg(upperRef, upperSet);
  const cuffMass = { upper: upper.kg, fore: forearm.kg };

  const hand = inputs.handEnd === 'hand-standard' ? handDesign({ reference, cuff: inputs.cuff, settings: inputs.hand }) : null;

  const proposed = inputs.machine && inputs.ids ? null : proposeMachine({ reference, person, cuffKg: cuffMass, bearingsKg: { forearm: forearmRingKg(forearm.layout, inputs.cuff) }, safetyFactor }, library);
  const drawn = proposed ?? { assembly: inputs.machine!, ids: inputs.ids!, sizes };
  const machine = machineOf(drawn.assembly), ids = drawn.ids;
  const layout = layoutOf(machine);

  const loads = jointLoads(machine, context);
  const lift = liftReadout(machine, context);
  const budget = massBudget(machine, context);
  const advice = sideAdvice(machine, context, loads);
  const units = unitsFor('metric');
  const linkIds = linksOf(ids).filter(id => standInOf(layout, id));
  const strengths = linkIds.map(id => ({ id, found: linkStrength(machine, id, context, units), lightest: lightestWall(machine, id, context, units) }));

  const checks: ArmCheck[] = [];
  const motorOf = (pointId: string) => loads.find(load => load.pointId === pointId);

  // 5. The lift rating.
  const rated = [{ pose: lift?.bent ?? null, id: 'lift-bent', label: 'Lift, elbow bent', lb: RATINGS.bentLb, note: 'forearm level' },
    { pose: lift?.reach ?? null, id: 'lift-reach', label: 'Lift, arm straight out', lb: RATINGS.reachLb, note: 'short holds only' }];
  for (const item of rated) {
    const ratedKg = pounds(item.lb), bent = item.id === 'lift-bent';
    const pose = item.pose, maxKg = pose?.maxKg ?? null;
    const basis = `The 5 kg arm study's rating: ${item.lb} lb ${bent ? 'with the elbow bent' : 'at full reach'} (${item.note}).`;
    if (maxKg === null) {
      checks.push({ id: item.id, step: 'lift', label: item.label, pass: false, text: `Not worked out: ${pose?.why ?? lift?.bentWhy ?? 'the machine is not an arm that lifts.'}`, basis, fix: pose?.why ?? lift?.bentWhy ?? 'Draw the arm again.' });
      continue;
    }
    const pass = maxKg >= ratedKg * (1 - 1e-9);
    const limit = pose!.limit;
    const fixes = limit ? [motorFix(limit.name, needsAt(machine, context, ratedKg, bent, limit.pointId), safetyFactor)] : [];
    checks.push({
      id: item.id, step: 'lift', label: item.label, pass,
      text: `${pose!.capped ? 'At least ' : ''}${lb(maxKg)} ${poseName(pose!.pose)}, held by the ${limit?.name ?? 'weakest joint'} motor, against the ${item.lb} lb rating.`,
      basis, fix: pass ? null : `The ${limit?.name ?? 'weakest'} motor gives out at ${lb(maxKg)}; the rating is ${item.lb} lb. ${fixes.join(' ')}`,
    });
  }

  // 6. The motor check at the worst pose, and the cable sides.
  for (const [name, pointId] of [['Shoulder', ids.shoulder], ['Elbow', ids.elbow]] as const) {
    const load = motorOf(pointId), verdict = load?.verdict;
    const basis = 'The motor check of the layout: the larger of the design’s own load and a person lifting the load in the hand, at the design’s safety factor, at the worst pose the joint reaches.';
    if (!load?.need || !verdict) {
      checks.push({ id: `motor-${name.toLowerCase()}`, step: 'motor', label: `${name} motor`, pass: false, text: load?.why ?? `The ${name.toLowerCase()} has no motor with a torque rating.`, basis, fix: `Mount a library motor that has a torque rating on the ${name.toLowerCase()}.` });
      continue;
    }
    const needs = [load.need, ...needsAt(machine, context, load.need.liftKg, true, pointId)];
    checks.push({
      id: `motor-${name.toLowerCase()}`, step: 'motor', label: `${name} motor`, pass: verdict.passes,
      text: `${load.item?.name ?? 'The motor'} at ${load.gearRatio}:1 gives ${nm(verdict.capacity.outputNm)} against the ${nm(verdict.requiredNm)} needed with a safety factor of ${safetyFactor}${verdict.wrongWay ? '; its cable pulls the way gravity does, so it cannot hold the joint' : ''}${verdict.speed === false ? '; it is too slow for the move' : ''}.`,
      basis, fix: verdict.passes ? null : motorFix(name.toLowerCase(), needs, safetyFactor),
    });
  }
  checks.push({
    id: 'cable-side', step: 'motor', label: 'Cable sides', pass: advice.length === 0,
    text: advice.length ? list(advice.map(item => adviceText(item, units))) : 'Every wound cable passes the side of its pulleys that asks least of the joint.',
    basis: 'The layout’s cable-side warning: each pulley on a joint is tried the other way round, and a side that asks less, or that lets the motor hold the joint at all, is reported.',
    fix: advice.length ? advice.map(item => `Pass ${item.cableName} ${otherSideOf(item) ?? 'the other side'} ${item.pulleyName}.`).join(' ') : null,
  });

  // 7. Mass, and the walls.
  const target = budget.target?.kg ?? TARGET_KG;
  const over = budget.totalKg - target;
  const saved = strengths.reduce((sum, item) => sum + (item.lightest.ok ? Math.max(0, item.lightest.savedKg) : 0), 0);
  const motorsKg = budget.lines.filter(line => line.kind === 'part').reduce((sum, line) => sum + line.kg, 0);
  checks.push({
    id: 'mass', step: 'mass', label: 'Mass of the machine', pass: over <= 1e-9 && !budget.gaps.length && !budget.pending.length,
    text: `${kgText(budget.totalKg)} against ${kgText(target)}${over > 0 ? `, ${kgText(over)} over` : ''}${budget.gaps.length ? `. ${list(budget.gaps.map(gap => gap.name))} ha${budget.gaps.length === 1 ? 's' : 've'} no mass yet` : ''}.`,
    basis: 'The mass budget of the layout, with the 5 kg a wearable arm is held to unless the design sets another.',
    fix: over > 1e-9 ? `Take off ${kgText(over)}. The lightest walls would save ${g(saved)} (the links are drawn at them unless moved); the motors and gearboxes weigh ${kgText(motorsKg)}, so a lighter motor or a larger reduction on a lighter one is the main saving.` : budget.gaps.length ? 'Give each its mass in the layout.' : null,
  });
  for (const item of strengths) {
    const link = standInOf(layout, item.id)!;
    const found = item.found;
    checks.push({
      id: `link-${link.name.toLowerCase().replace(/[^a-z]+/g, '-')}`, step: 'mass', label: `${link.name}, strength`, pass: found.state === 'pass',
      text: found.why, basis: 'The link check of the layout: bending only, at the design’s safety factor, in the material it is made of.',
      fix: found.state === 'pass' ? null : item.lightest.ok ? `Use a wall of ${item.lightest.wallMm} mm, the thinnest that holds.` : found.fix ?? item.lightest.why,
    });
  }

  // The hand end.
  if (hand) {
    const remedy = (text: string) => `${text} Change only what the wearer can really do, measured with a clinician, in the hand end’s figures.`;
    for (const check of hand.figures.checks) {
      checks.push({
        id: `hand-${check.id}`, step: 'hand', label: `Hand: ${check.label}`, pass: check.pass, text: check.text, basis: check.basis,
        fix: check.pass ? null : remedy(check.text), ...!check.pass && check.codeText ? { codeFix: remedy(check.codeText) } : {},
      });
    }
  }
  checks.sort((a, b) => STEPS.findIndex(step => step.id === a.step) - STEPS.findIndex(step => step.id === b.step));

  const cuffs: ExportPart[] = [];
  // The hand assist's forearm piece is the forearm cuff's shell with the springs on its back, so only the liner is made beside it.
  const cuffOf = (name: string, ref: MeasuredReference, settings: CuffSettings, layoutOf_: CuffLayout, roles: readonly ('shell' | 'liner')[] = ['shell', 'liner']) => {
    for (const role of roles) {
      const part = cuffPart(newPart(), ref.id, role, settings, layoutOf_);
      cuffs.push({ name: `${name} ${role === 'shell' ? 'shell' : 'liner'}`, part, count: 1 });
    }
  };
  cuffOf('Forearm cuff', reference, inputs.cuff, forearm.layout, hand ? ['liner'] : ['shell', 'liner']);
  cuffOf('Upper arm cuff', upperRef, upperSet, upper.layout);
  const parts = [...cuffs, ...(hand ? hand.pieces.filter(piece => !isBought(piece.part)).map(piece => ({ name: piece.name, part: piece.part, count: piece.count })) : [])];
  const bought = hand ? hand.pieces.filter(piece => isBought(piece.part)).map(piece => ({ name: piece.name, count: piece.count })) : [];

  const failures = checks.filter(check => !check.pass);
  const day = {
    machine, ids, parts, machineKg: budget.totalKg,
    cuffs: [{ name: 'Forearm cuff', settings: inputs.cuff }, { name: 'Upper arm cuff', settings: upperSet }],
  };
  const dayToDay = dayChecks(day), limits = dayLimits(day);
  const decided = {
    body: bodyStep(inputs, sizes), cuffs: cuffsStep(inputs, forearm, upper, upperRef, upperSet), hand: handStep(inputs, hand),
    motors: motorsStep(machine, ids, loads, sizes, safetyFactor), lift: liftStep(lift), motor: motorStep(loads, ids, advice, safetyFactor),
    mass: massStep(budget, strengths, target, layout), everyday: everydayStep(armSideOf(person) ?? 'left'), summary: summaryStep(checks, parts),
  } satisfies Record<StepId, Made>;
  const steps = STEPS.map((info, index): StepDesign => ({ ...info, number: index + 1, ...decided[info.id] }));
  const code = designCode(steps, checks, parts, hand?.code ?? null);
  return {
    inputs, code, steps, checks, failures, dayToDay, limits, passes: failures.length === 0, sizes, machine, ids, source: proposed ? 'proposed' : 'drawn',
    lift, loads, budget, hand, parts, bought, forearmCuff: { settings: inputs.cuff, layout: forearm.layout, kg: forearm.kg },
    upperCuff: { reference: upperRef, settings: upperSet, layout: upper.layout, kg: upper.kg },
  };
}

/** The code of a design: what every step decided, rounded to a hundredth, every check's verdict, how every part is drawn, and the
 * hand assist's own code. */
function designCode(steps: StepDesign[], checks: ArmCheck[], parts: ExportPart[], handCode: string | null): string {
  const value = (item: Value) => 'mm' in item ? round(item.mm) : 'mmRange' in item ? item.mmRange.map(each => round(each)) : item.text;
  const hash = digest(canonicalJson({
    standard: ARM_STANDARD.id,
    steps: steps.map(step => ({ id: step.id, decided: step.decided.map(item => [item.label, value(item.value)]), tables: step.tables.map(table => table.rows.map(row => [row.label, row.cells.map(value)])) })),
    checks: checks.map(check => [check.id, check.pass]),
    parts: parts.map(item => [item.name, item.count, cuffRecord(item.part)?.drawn ?? item.part.name]),
    hand: handCode,
  })).toUpperCase();
  return `${ARM_STANDARD.prefix}-${hash.slice(0, 4)}-${hash.slice(4, 8)}`;
}

type Made = Pick<StepDesign, 'decided' | 'tables' | 'why'>;

function bodyStep({ reference, person, handEnd }: ArmInputs, sizes: Sizes): Made {
  const readings = drawableReadings(reference.readings);
  const arm = personArm(reference, person.heightMm / 1000);
  const seg = (name: 'upper arm' | 'forearm' | 'hand') => arm.segments.find(item => item.name === name)!;
  const sample = /^Sample arm \d\d/.test(reference.notes);
  return {
    decided: [
      { label: 'Which arm', value: words(`${sideName(person)} arm, shoulder to hand`) },
      { label: 'Standing height', value: mm(person.heightMm, 0) },
      { label: 'Upper arm, shoulder to elbow', value: mm(seg('upper arm').lengthM * 1000, 0) },
      { label: 'Forearm, elbow to wrist', value: mm(seg('forearm').lengthM * 1000, 0) },
      { label: 'Hand, wrist to the palm hook’s centre', value: mm(sizes.handCentreMm, 0) },
      { label: 'Forearm readings', value: words(`${readings.length} reading${readings.length === 1 ? '' : 's'}${sample ? ', from a simulated arm' : ''}`) },
      { label: 'Forearm, round its widest reading', value: mm(Math.max(...readings.map(item => item.circumferenceMm)), 0) },
      { label: 'The person’s own arm weighs', value: words(`${g(seg('upper arm').kg)} upper arm, ${g(seg('forearm').kg)} forearm, ${g(seg('hand').kg)} hand`) },
      { label: 'Shoulder height', value: mm(sizes.shoulderZMm, 0) },
    ],
    tables: [],
    why: [
      'The forearm is measured from photos, or read from a simulated arm; its readings shape the forearm cuff and weigh the forearm the motors have to lift.',
      `The upper arm is taken from standard body proportions (Drillis and Contini, in Winter) at ${(person.heightMm / 10).toFixed(0)} cm tall: ${round(SEGMENTS['upper arm'].length * 100, 1)}% of height. ${reference.forearmLengthMm ? 'The forearm’s length is the simulated arm’s own' : `The forearm is ${round(SEGMENTS.forearm.length * 100, 1)}% of height`}. ${reference.hand?.lengthMm ? 'The hand’s length is the one measured for it' : `The hand is ${round(SEGMENTS.hand.length * 100, 1)}% of height`}. A share of height is an average, not this person’s bones.`,
      'The segment masses are shares of the body’s mass (Dempster), the body’s mass found from the measured forearm’s volume. A clinician replaces them where they have the real figures.',
      handEnd === 'hand-standard' ? 'The hand’s two sizes are taken for the hand assist standard.' : 'The hand end is the powered grip, which needs no hand size beyond the hand’s length, which sets where the palm hook hangs.',
    ],
  };
}

function cuffsStep(inputs: ArmInputs, forearm: ReturnType<typeof cuffKg>, upper: ReturnType<typeof cuffKg>, upperRef: MeasuredReference, upperSet: CuffSettings): Made {
  const shell = CUFF_SHELL_MATERIALS.find(item => item.materialId === inputs.cuff.shellMaterialId)?.name ?? CUFF_MATERIALS.shell.name;
  const row = (settings: CuffSettings, layout: CuffLayout, kg: number): Value[] => [mm(layout.toMm - layout.fromMm, 0), mm(settings.wallMm), words(linerChoiceNames[settings.liner]), words(String(layout.straps.length)), words(g(kg))];
  return {
    decided: [
      { label: 'Shell material', value: words(shell) },
      { label: 'Liner', value: words(linerChoiceNames[inputs.cuff.liner]) },
      { label: 'Upper arm, round its section', value: mm(upperRef.readings[0]!.circumferenceMm!, 0) },
      { label: 'Upper arm’s section against the forearm’s widest', value: words(`${UPPER_ARM_RATIO} times, an average adult’s`) },
      { label: 'Upper arm’s cuff covers, from the elbow', value: { mmRange: [upper.layout.fromMm, upper.layout.toMm], digits: 0 } },
    ],
    tables: [{
      caption: 'The two cuffs, from the forearm cuff tool',
      columns: ['Long', 'Shell wall', 'Liner', 'Straps', 'Weighs, at most'],
      rows: [{ label: 'Forearm', cells: row(inputs.cuff, forearm.layout, forearm.kg) }, { label: 'Upper arm', cells: row(upperSet, upper.layout, upper.kg) }],
    }],
    why: [
      'Each cuff is the forearm cuff tool’s own: a hard shell over the outer side of the arm with a soft liner against the skin and soft straps round the rest, so a cable can pull without rubbing. The forearm’s is made to the measured forearm.',
      'The upper arm is not measured. Its cuff is made to the forearm’s widest section scaled by an average adult’s ratio and held at that section along its length. A clinician replaces it with the real upper arm before anyone wears it.',
      upper.layout.fromMm >= ELBOW_GUARD.reachMm
        ? `The upper arm’s stand-in readings lie from ${round(UPPER_READINGS_AT[0] * 100)}% to ${round(UPPER_READINGS_AT.at(-1)! * 100)}% of the upper arm from the elbow, and its cuff begins no nearer the elbow than the ${ELBOW_GUARD.reachMm} mm the elbow guard’s plate reaches along the upper bar: the plate stands outside the bar, and a coat sleeve over a cuff under it would have to go round both.`
        : `The upper arm’s stand-in readings lie from ${round(UPPER_READINGS_AT[0] * 100)}% to ${round(UPPER_READINGS_AT.at(-1)! * 100)}% of the upper arm from the elbow, and its cuff begins ${round(upper.layout.fromMm)} mm from the elbow: this upper arm is too short for a cuff that can be made beyond the ${ELBOW_GUARD.reachMm} mm the elbow guard’s plate reaches along the upper bar. The plate stands outside the bar and lies over ${upper.layout.toMm <= ELBOW_GUARD.reachMm ? 'the whole cuff' : `the cuff’s first ${round(ELBOW_GUARD.reachMm - upper.layout.fromMm)} mm`}, so a coat sleeve over the cuff there has to go round both.`,
      'Each cuff’s weight is its shell and liner as solid bands with the opening taken out and the vents left in, and its soft straps: a ceiling, held as an allowance in the machine’s mass.',
    ],
  };
}

function handStep(inputs: ArmInputs, hand: HandDesign | null): Made {
  const hook = 'The palm hook is a hook in the palm of the hand end, held by the forearm frame: a heavy load hangs on it and the forearm frame carries it, so the wrist stays free to move. The lift is worked with the load there.';
  if (!hand) {
    return {
      decided: [
        { label: 'Hand end', value: words(handEndNames['powered-grip']) },
        { label: 'Heavy loads hang from', value: words('the palm hook on the forearm frame') },
        { label: 'Hand end, weighed as', value: words('an allowance of 135 g, the study’s figure') },
      ],
      tables: [],
      why: ['The powered grip is the study’s: the wrist’s own motion, read by the wrist control, drives a gripper. It is powered and is its own design in Wrist control.', hook],
    };
  }
  const passing = hand.figures.checks.filter(check => check.pass).length;
  return {
    decided: [
      { label: 'Hand end', value: words(handEndNames['hand-standard']) },
      { label: 'Hand assist design code', value: words(hand.code) },
      { label: 'Hand assist checks', value: words(`${passing} of ${hand.figures.checks.length} pass`) },
      { label: 'Printed parts of the hand', value: words(String(hand.pieces.filter(piece => !isBought(piece.part)).reduce((sum, piece) => sum + piece.count, 0))) },
      { label: 'Heavy loads hang from', value: words('the palm hook on the forearm frame') },
    ],
    tables: [],
    why: [
      'The hand assist standard makes the hand’s rings, linings, cables and springs from the hand’s two sizes and the wearer’s figures. Nothing in it is powered: springs on the forearm piece open the fingers and the wearer grips to close them.',
      hook,
      'Its own checks join this standard’s: a failing one says what would make it pass.',
    ],
  };
}

const place = (sizes: Sizes, at: readonly number[], origin: readonly number[]) => `${Math.round(at[0]! - origin[0]!)} mm along, ${Math.round(at[2]! - origin[2]!)} mm up`;

function motorsStep(machine: AssemblyDocument, ids: MachineIds, loads: JointLoad[], sizes: Sizes, safetyFactor: number): Made {
  const layout = layoutOf(machine);
  const at = (id: string) => layout.points.find(point => point.id === id)!.atMm;
  const shoulderAt = at(ids.shoulder);
  const winds = (pointId: string) => loads.find(load => load.pointId === pointId);
  const rows = [['Shoulder', ids.shoulder, ids.shoulderCable, ids.shoulderDrum], ['Elbow', ids.elbow, ids.elbowCable, ids.elbowDrum]] as const;
  return {
    decided: [
      { label: 'Cable', value: words(itemById('cable-amsteel-blue-1-8')?.name ?? 'HMPE cord') },
      { label: 'Drum each motor winds on', value: mm(DRUM_MM, 0) },
      { label: 'Sectors at the shoulder and the elbow', value: words(`${PULLEYS.shoulderMm} mm, ${PULLEYS.elbowMm} mm`) },
      { label: 'Elbow cable’s sheath, stops before the elbow', value: mm(SHEATH.stopBeforeElbowMm, 0) },
      { label: 'Forearm cuff, along the forearm from the elbow', value: mm(sizes.anchorMm, 0) },
      { label: 'Palm hook, along from the forearm cuff', value: mm(sizes.hookMm, 0) },
      { label: 'Shoulder drum, from the shoulder', value: words(place(sizes, at(ids.shoulderDrum), shoulderAt)) },
      { label: 'Elbow drum, from the shoulder', value: words(place(sizes, at(ids.elbowDrum), shoulderAt)) },
      { label: 'Guide pulley, from the shoulder', value: words(place(sizes, at(ids.guide), shoulderAt)) },
      { label: 'Sheath’s end on the back, from the shoulder', value: words(place(sizes, at(ids.hinge), shoulderAt)) },
    ],
    tables: [{
      caption: 'The two motors at the back',
      columns: ['Motor', 'Reduction', 'Output', 'Weighs'],
      rows: rows.map(([name, pointId]) => {
        const load = winds(pointId), item = load?.item;
        const output = load?.verdict?.capacity.outputNm;
        return { label: name, cells: [words(item?.name ?? 'none'), words(`${load?.gearRatio ?? 1}:1`), words(output === undefined ? '—' : nm(output)), words(item ? (candidateMass(item, load!.gearRatio).massG === null ? 'not published' : `${Math.round(candidateMass(item, load!.gearRatio).massG!)} g`) : '—')] };
      }),
    }],
    why: [
      'Each motor sits at the back and winds one cable on its drum: the shoulder cable runs over a guide pulley onto the sector at the shoulder, where it is tied; the elbow cable runs in a sheath from the back frame across the shoulder and along the upper arm, then onto the sector at the elbow, which turns with the forearm, where it is tied. In its sheath the elbow cable turns nothing it crosses, and loses a little of its pull at each bend. The arm is drawn level at the shoulder’s height, as the 5 kg arm study draws it, with the lengths of the person’s own arm.',
      `Each motor is the lightest in the library, with the smallest reduction, that holds its joint at the worst pose and with the elbow bent, at a safety factor of ${safetyFactor}. The elbow motor stands at the elbow in the drawing and counts as the cable’s drum.`,
      'Every point of the back frame, the drums and the pulleys, is yours to move: drag it in the layout and every check after this step is worked again from where it now stands. A layout moved by hand is kept as it is.',
    ],
  };
}

function liftStep(lift: LiftReadout | null): Made {
  const show = (pose: PoseLift | null | undefined, why: string | null) => words(pose?.maxKg != null ? `${pose.capped ? 'at least ' : ''}${lb(pose.maxKg)}${pose.limit ? `, held by the ${pose.limit.name} motor` : ''}` : `not worked out: ${pose?.why ?? why ?? 'no elbow to bend'}`);
  const reachM = lift?.reach.handM;
  return {
    decided: [
      { label: 'Rated, elbow bent', value: words(`${RATINGS.bentLb} lb`) },
      { label: 'Rated, arm straight out', value: words(`${RATINGS.reachLb} lb, short holds only`) },
      { label: 'Lifts, elbow bent', value: show(lift?.bent, lift?.bentWhy ?? null) },
      { label: 'Lifts, arm straight out', value: show(lift?.reach, null) },
      { label: 'The hand’s reach, arm straight out', value: words(reachM == null ? '—' : `${round(reachM * 1000, 0)} mm from the shoulder`) },
      { label: 'Motors checked at a load of', value: words(lift ? lb(lift.loadKg) : lb(pounds(25))) },
    ],
    tables: [],
    why: [
      'The most the hand can lift is found by running the motor check backwards: the load at which the weakest joint’s motor just holds, at the design’s safety factor, with the person’s own arm and the machine’s weight on it and the cables counted.',
      `Bent means the upper arm hanging and the forearm level in front, the pose the 25 lb rating is for; straight out is the 20 lb rating, for short holds because the wearer’s back, not the motors, limits it.${reachM != null && reachM > NIOSH_FAR_M ? ` The hand is ${round(reachM * 100, 0)} cm out, past the ${round(NIOSH_FAR_M * 100, 0)} cm at which NIOSH recommends no lift at all; that is a warning and not an approval.` : reachM != null ? ` At ${round(reachM * 100, 0)} cm out NIOSH’s horizontal factor alone would allow ${lb(nioshLimitKg(reachM))}, for a two-handed lift in front of the body.` : ''}`,
      'The rating is the 5 kg arm study’s: what that study recommended.',
    ],
  };
}

function motorStep(loads: JointLoad[], ids: MachineIds, advice: ReturnType<typeof sideAdvice>, safetyFactor: number): Made {
  const rows = [['Shoulder', ids.shoulder], ['Elbow', ids.elbow]] as const;
  return {
    decided: [
      { label: 'Safety factor', value: words(String(safetyFactor)) },
      { label: 'Cable-side warnings', value: words(advice.length ? String(advice.length) : 'none') },
    ],
    tables: [{
      caption: 'Each joint at the worst pose it reaches',
      columns: ['Needs, with the factor', 'Motor gives', 'Holds'],
      rows: rows.map(([name, pointId]) => {
        const load = loads.find(item => item.pointId === pointId);
        return { label: name, cells: [words(load?.verdict ? nm(load.verdict.requiredNm) : '—'), words(load?.verdict ? nm(load.verdict.capacity.outputNm) : '—'), words(load?.verdict ? (load.verdict.passes ? 'Yes' : 'No') : '—')] };
      }),
    }],
    why: [
      'Each joint’s motor is judged as the app judges any motor: the torque of everything beyond the joint, the person lifting the load in the hand, the cables’ pull and the move’s speed, at the worst pose the joint reaches, times the safety factor, against what the motor and its reduction give.',
      'Which side of a pulley a cable passes decides whether it lifts a joint or loads it. Each pulley on a joint is tried the other way round, and the standard draws the side that asks less. A warning remains only where the layout was moved by hand to a worse one.',
    ],
  };
}

function massStep(budget: MassBudget, strengths: { id: string; found: ReturnType<typeof linkStrength>; lightest: ReturnType<typeof lightestWall> }[], target: number, layout: ReturnType<typeof layoutOf>): Made {
  return {
    decided: [
      { label: 'Target', value: words(kgText(target)) },
      { label: 'The machine weighs', value: words(kgText(budget.totalKg)) },
      { label: 'Of it, on the arm', value: words(kgText(budget.armKg)) },
      { label: 'Of it, at the back', value: words(kgText(budget.backKg)) },
      { label: 'Of it, placed parts and stated masses', value: words(kgText(budget.byKind.part + budget.byKind.stated)) },
      { label: 'Of it, allowances and estimates', value: words(kgText(budget.byKind.allowance + budget.byKind.estimate)) },
      { label: 'Left to spare', value: words(kgText(target - budget.totalKg)) },
    ],
    tables: [{
      caption: 'The links at their lightest walls',
      columns: ['Tube across', 'Wall now', 'Thinnest that holds', 'Weighs'],
      rows: strengths.map(item => {
        const link = standInOf(layout, item.id)!;
        const hollow = isLink(link) ? link.shape.hollow : undefined;
        return {
          label: link.name,
          cells: [mm(hollow?.outerMm ?? 0), mm(hollow?.wallMm ?? 0), item.lightest.ok ? mm(Math.max(item.lightest.wallMm, LEAST_WALL_MM)) : words('none holds'), words(item.lightest.ok ? g(item.lightest.wasKg) : '—')],
        };
      }),
    }],
    why: [
      'Everything drawn and placed is added up by the layout’s mass budget: the motors and their gearboxes from the library, the links as tubes in aluminium from their size, the cables from their mass for each metre, and the cuffs, the forearm ring bearing’s races, the elbow’s hardware and its guard, and the hand end as allowances.',
      'Each link is a round tube whose wall is the thinnest, in tenths of a millimetre and never under 1 mm, that holds the bending moment at the design’s safety factor. Bending only: torsion, buckling and the fittings at the ends are not checked.',
      'The 5 kg is what a wearable arm is held to, the machine and its tools for one arm.',
    ],
  };
}

/** What the everyday step holds the worn device to. Its checks are worked on the worn body once its skin is loaded (everyday.ts),
 * so they are not among this design's own: see docs/arm-assist-standard.md, "Out of the wearer's way". */
function everydayStep(side: BodySide): Made {
  const activities = activitiesFor(side);
  return {
    decided: [
      { label: 'Activities', value: words(`${activities.length}, from the arm at rest to the assisted lift`) },
      { label: 'Pressing into the skin', value: words('none by a hard part, but where it is worn') },
      { label: 'Cables kept off', value: words('the inside of the elbow, the armpit, the neck and the face') },
      { label: 'Full elbow bend', value: words(`${FULL_BEND_DEG}°`) },
      { label: 'Doorway clear width', value: mm(DOOR_CLEAR_MM) },
      { label: 'Coat sleeve ease', value: mm(SLEEVE_EASE_MM) },
      { label: 'Car seat', value: words(`a head restraint ${HEAD_RESTRAINT.behindHeadMm} mm behind the head and ${HEAD_RESTRAINT.widthMm} mm wide; nothing above the top of the head`) },
      { label: 'Motors off the skin', value: words(`${SKIN_C} °C the most skin may touch all day`) },
      { label: 'Buckles and straps', value: words(`within ${ON_IT_MM} mm of the other hand, sitting`) },
      { label: 'Shoulder strap pressure', value: words(`${LOAD.strapKpa} kPa at most, ${Math.round(LOAD.shoulderShare * 100)}% of the weight on the shoulders`) },
      { label: 'Taken off for CPR', value: words(`${CPR_S} s`) },
      { label: 'Motors at the ear', value: words(`${EAR_DBA} dBA at most, stated`) },
      { label: 'Verdict', value: words('beside the standard’s own, not yet part of its pass or fail') },
    ],
    tables: [{
      caption: 'The everyday activities',
      columns: ['Posture', 'The worn arm at the study’s furthest'],
      rows: activities.map(activity => ({ label: activity.label, cells: [words(activity.posture), words(poseWords(frameAt(activity, activity.looks.at(-1)!).arm))] })),
    }],
    why: [
      'Each activity is a motion of the lifelike body wearing the device, its joint angles from published studies of the arm in daily living; the device goes with the piece of the person it is strapped to, and each cable runs straight between its pulleys.',
      'This is a step of its own because it needs the worn body and the activities’ motions, which no earlier step has. Its checks are read in the app on the worn body once the body is loaded, and are not yet part of the design’s pass or fail or its code.',
      'The palm hook is left where it is and is not judged.',
      'A day’s wear asks more of the device than the activities: getting into a car seat, the motors’ heat on the skin and their noise at the ear, the other hand alone working every buckle and strap, the straps’ pressure all day, and a helper taking it off the trunk for CPR. Each is read on the worn body with the activities; the noise is a limit stated, as no maker of the motors gives a sound level.',
      `Skin against the motors: ${SKIN_SOURCE}`,
      `The straps’ load and pressure: ${LOAD_SOURCES.share} ${LOAD_SOURCES.limits}`,
      `Taking it off for CPR: ${CPR_SOURCE} ${PADS_SOURCE} ${RELEASE_SOURCE}`,
      `At the ear: ${EAR_SOURCE}`,
      ...activities.map(activity => `${activity.label}: ${activity.source}`),
    ],
  };
}

function summaryStep(checks: ArmCheck[], parts: ExportPart[]): Made {
  const failed = checks.filter(check => !check.pass);
  return {
    decided: [
      { label: 'Checks', value: words(`${checks.length - failed.length} of ${checks.length} pass`) },
      { label: 'Result', value: words(failed.length ? 'Fails: not to the standard yet' : 'Passes: to the standard') },
      { label: 'Printed parts', value: words(String(parts.reduce((sum, item) => sum + item.count, 0))) },
      ...failed.map(check => ({ label: `To pass: ${check.label}`, value: check.codeFix ? { text: check.codeFix, shown: check.fix! } : words(check.fix ?? check.text) })),
    ],
    tables: [],
    why: [
      'Every check of every step is listed once. For each failure, what would make it pass is said beside it.',
      'The design code is a digest of everything the steps decided, every check’s verdict and every part as drawn: two designs with the same code are the same design.',
      'Only a design whose checks all pass is exported, and only after a clinician has been told to check it. It is a design draft, not a medical device.',
    ],
  };
}
