/* The hand assist standard, HS-5: one fixed path from a person's hand and forearm to the parts of a hand assist on the
 * back of the hand and forearm, moved by cables and springs, with no motor: the springs hold the fingers open and the
 * wearer grips to close them. Seven steps, in order, each deciding from the measurements and from what the steps before
 * it decided, and each saying what it decided and why.
 *
 * Nothing here is random and nothing reads the clock, so the same inputs always give the same design. The design code
 * is worked out from every decision and from how every part is drawn: two designs with the same code are the same
 * parts. See docs/hand-assist-standard.md. */

import { canonicalJson, newPart, type AssemblyDocument, type CadDocument, type MeasuredReference, type Proposal } from '../../precision/documents';
import { acceptProposals } from '../../precision/proposals';
import { digest } from '../../precision/exports';
import { typedText } from '../../units/typedFigure';
import { itemById } from '../../library/catalog';
import { drawableReadings } from '../armShape';
import {
  CUFF_MATERIALS, CUFF_RECIPE, CUFF_SHELL_MATERIALS, cuffLayout, cuffPart, cuffPlan, cuffRecord, cuffSettingsOf, linerChoiceNames, pendingCuff, placedCuff,
  proposeCuff, settingsProblem as cuffProblem, shellRationale, startingSettings, updateCuff, type CuffLayout, type CuffSettings,
} from '../cuff';
import {
  ASSIST_DEFAULTS, handAssist, mmHg, settingsProblem, SKIN, STARTING_STIFFNESS, WRIST_CLEAR_MM,
  type AssistFigures, type CableTables, type Check, type HandAssistSettings, type SpringOption as SpringFigures,
} from './assist';
import { BRIDGE, CABLE_ITEM_ID, PIECE, PULLEY, SHEAVE, TINE, WRIST_DOWN_DEG, wornCuff, type DeviceLayout, type RingPlace } from './device';
import { digitNames, FINGERS, fingerNames, handModel, handProblem, type Digit, type HandModel } from './handShape';
import {
  HAND_STANDARD_ID, groupOfKey, groupTitles, HAND_RECIPE, handAssistPlan, handAssistSettingsOf, liningGrams, pendingHandAssist, pieceSummary, placedHandAssist, proposeHandAssist, rationale,
  springLabel, updateHandAssist,
  type PieceGroup, type PieceSummary, type PlacedPiece,
} from './parts';

export const STANDARD = { id: HAND_STANDARD_ID, name: 'Hand assist standard', prefix: 'HS5' } as const;

export type StepId = 'measure' | 'cuff' | 'rings' | 'cables' | 'springs' | 'checks' | 'make';
interface StepInfo {
  id: StepId;
  title: string;
  /** What the step is for, in a line. */
  aim: string;
  /** The hand assist's proposals the step makes. */
  groups: readonly PieceGroup[];
}
/** The steps, in the order they are taken. Their order is the standard: each decides from those before it. */
export const STEPS: readonly StepInfo[] = [
  { id: 'measure', title: 'Measure the hand and forearm', aim: 'The two sizes of the hand, the forearm’s readings and the wearer’s own figures. Everything after this is decided from them.', groups: [] },
  { id: 'cuff', title: 'Fit the forearm cuff', aim: 'A padded cuff made to the forearm, open along the palm side. Its shell becomes the forearm piece, with the springs on its back.', groups: [] },
  { id: 'rings', title: 'Size the finger rings and linings', aim: 'Two rings on each finger and one on the thumb, each made round a soft lining that comes out to wash.', groups: ['rings', 'ring-linings'] },
  { id: 'cables', title: 'Route the cables', aim: 'Where each finger’s cable runs: over the back of the finger, the hand and the wrist to its spring, clear of the palm.', groups: ['hand-piece', 'hand-lining'] },
  { id: 'springs', title: 'Choose the springs', aim: 'A constant-force spring on each cable pulls it back to open the finger, on the back of the forearm piece, one print. The standard picks the lightest that opens the hand.', groups: ['springs'] },
  { id: 'checks', title: 'Check the springs, the grip and the skin', aim: 'Every figure against its limit, with a plain pass or fail.', groups: [] },
  { id: 'make', title: 'Try the cup grab and export the parts', aim: 'Watch a simulated person wear it and pick up a cup, then take the print files and the design sheet.', groups: [] },
];
export const stepInfo = (id: StepId): StepInfo => STEPS.find(step => step.id === id)!;
export const stepNumber = (id: StepId): number => STEPS.findIndex(step => step.id === id) + 1;

/** A figure a step decided. A length is kept in millimetres and shown in the user's units; anything else is words. A
 * figure the wearer typed may carry `shown` words, which the panel shows in place of `text`: the figure to the six figures
 * its field shows, where `text` rounds it as the design code and the design sheet have always read it. */
export type Value =
  | { mm: number; digits?: number }
  | { mmRange: [number, number]; digits?: number }
  | { text: string; shown?: string };
export interface Decided { label: string; value: Value }
export interface Table { caption: string; columns: string[]; rows: { label: string; cells: Value[] }[] }

export interface StepDesign extends StepInfo {
  number: number;
  decided: Decided[];
  tables: Table[];
  why: string[];
}

/** Each spring the library has, against the hand and the limits. */
export interface SpringOption extends SpringFigures {
  /** The most it presses the skin under a middle ring at rest, mmHg, and whether it is the one the design uses. */
  restMmHg: number; used: boolean;
}

export interface StandardInputs {
  reference: MeasuredReference;
  cuff: CuffSettings;
  settings: HandAssistSettings;
}

export interface StandardDesign {
  inputs: StandardInputs;
  /** HS5-XXXX-XXXX: the same for the same inputs, and different when any decision or any part differs. */
  code: string;
  steps: StepDesign[];
  model: HandModel;
  cuffLayout: CuffLayout;
  layout: DeviceLayout;
  tables: CableTables;
  figures: AssistFigures;
  springs: SpringOption[];
  pieces: PieceSummary[];
  /** The cuff's two pieces, by how they are drawn. */
  cuffPieces: { role: 'shell' | 'liner'; name: string; drawn: string }[];
  /** Whether every check passes: a design that does not is not to the standard yet. */
  passes: boolean;
}

/** The cuff the standard makes from settings: open along the palm side, so the back carries the springs. */
const palmSide = (settings: CuffSettings): CuffSettings => ({ ...settings, openOn: 'palm' });

/** Why the standard cannot be worked out from these, in words; null when it can. */
export function inputsProblem({ reference, cuff, settings }: StandardInputs): string | null {
  if (drawableReadings(reference.readings).length < 2) return 'Two complete readings of the forearm are needed: measure it from photos, or type them in.';
  const hand = handProblem(reference.hand);
  if (hand) return hand;
  const cuffWrong = cuffProblem(cuff);
  if (cuffWrong) return cuffWrong;
  try {
    cuffLayout(reference, cuff);
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
  return settingsProblem(settings);
}

/** What the standard starts from in a design: its measured arm, the cuff it has or the one it would get, open along the
 * palm side either way, and the wearer's figures as last entered. */
export function inputsOf(assembly: AssemblyDocument, documents: readonly CadDocument[] = []): StandardInputs | null {
  const reference = assembly.measuredReference;
  if (!reference) return null;
  const placed = placedCuff(assembly, reference.id, documents);
  return {
    reference,
    cuff: palmSide(placed.some(item => item.role === 'shell') ? cuffSettingsOf(assembly, placed) : startingSettings(reference)),
    settings: handAssistSettingsOf(assembly),
  };
}

/* ---- Working it out ---- */

const round = (value: number, digits = 2) => Number(value.toFixed(digits));
/** "Four", so a count does not run into the figure after it. */
const counted = (count: number) => ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][count] ?? String(count);
const n = (value: number, digits = 2) => String(round(value, digits));
const count = (amount: number, one: string, many = `${one}s`) => `${amount} ${amount === 1 ? one : many}`;
const length = (mm: number, digits = 1): Value => ({ mm: round(mm, 2), digits });
const words = (text: string): Value => ({ text });
/** A figure the wearer typed, in `unit`: rounded to `digits` places for the design code, and shown as typed (`typedText`),
 * so one typed in US customary converts back to what was typed. */
const typed = (value: number, digits: number, unit: string): Value => {
  const text = `${n(value, digits)} ${unit}`, shown = `${typedText(value, n(value, digits))} ${unit}`;
  return shown === text ? { text } : { text, shown };
};
const sideName = (reference: MeasuredReference) => reference.arm === 'left' ? 'Left' : reference.arm === 'right' ? 'Right' : 'Not said, so drawn as a right hand';
const ringName = (ring: RingPlace) => ring.role === 'thumb' ? 'Thumb ring' : `${fingerNames[ring.digit as Exclude<Digit, 'thumb'>]}, middle ring`;
/** The lines of a proposal's reasons that are about it alone: not the summary of checks, the power or the clinician. */
const ownLines = (lines: string[]) => lines.filter(line => !/^(All \d+ checks pass|\d+ of \d+ checks fail|Nothing is powered|Not a medical device)/.test(line));

/** The checks with the three this step is named for first. */
export function checksInOrder(figures: AssistFigures): Check[] {
  const first = ['springs-open', 'close-effort', 'finger-force'];
  return [...first.map(id => figures.checks.find(check => check.id === id)!), ...figures.checks.filter(check => !first.includes(check.id))];
}

/** Every step's decisions for these inputs. Throws, in words, what stops it. */
export function standardDesign(inputs: StandardInputs): StandardDesign {
  const problem = inputsProblem(inputs);
  if (problem) throw Error(problem);
  const { reference, settings } = inputs;
  const sizes = { lengthMm: reference.hand!.lengthMm!, breadthMm: reference.hand!.breadthMm! };
  const model = handModel(sizes, reference);
  const layoutOfCuff = cuffLayout(reference, inputs.cuff);
  const { layout, tables, figures } = handAssist(model, wornCuff(reference, inputs.cuff), settings);
  const springs = figures.springs.map(option => ({ ...option, restMmHg: mmHg(option.restKPa), used: option.spring.itemId === figures.spring.itemId }));
  const pieces = pieceSummary(layout, figures.spring.itemId);
  const cuffPieces = (['shell', 'liner'] as const).map(role => {
    const part = cuffPart(newPart(), reference.id, role, inputs.cuff, layoutOfCuff);
    return { role, name: part.name, drawn: cuffRecord(part)!.drawn };
  });
  const steps = [
    measureStep(inputs, model),
    cuffStep(inputs, layoutOfCuff),
    ringsStep(layout, figures, settings),
    cablesStep(layout, figures),
    springsStep(layout, figures, settings, springs),
    checksStep(figures),
    exportStep(pieces, cuffPieces, figures),
  ].map((step, index): StepDesign => ({ ...STEPS[index]!, number: index + 1, ...step }));
  const code = designCode(steps, pieces, cuffPieces);
  return {
    inputs, code, steps, model, cuffLayout: layoutOfCuff, layout, tables, figures, springs, pieces, cuffPieces,
    passes: figures.checks.every(check => check.pass),
  };
}

/** The code of a design: what every step decided, rounded to a hundredth, and how every part is drawn. */
function designCode(steps: StepDesign[], pieces: PieceSummary[], cuffPieces: StandardDesign['cuffPieces']): string {
  const value = (item: Value) => 'mm' in item ? round(item.mm) : 'mmRange' in item ? item.mmRange.map(mm => round(mm)) : item.text;
  const hash = digest(canonicalJson({
    standard: STANDARD.id,
    steps: steps.map(step => ({
      id: step.id,
      decided: step.decided.map(item => [item.label, value(item.value)]),
      tables: step.tables.map(table => table.rows.map(row => [row.label, row.cells.map(value)])),
    })),
    pieces: [...cuffPieces.map(item => [item.role, item.drawn]), ...pieces.map(item => [item.key, item.count, item.drawn])],
  })).toUpperCase();
  return `${STANDARD.prefix}-${hash.slice(0, 4)}-${hash.slice(4, 8)}`;
}

type Made = Pick<StepDesign, 'decided' | 'tables' | 'why'>;

function measureStep({ reference, settings }: StandardInputs, model: HandModel): Made {
  const readings = drawableReadings(reference.readings);
  const nearest = readings.reduce((best, item) => item.distanceMm < best.distanceMm ? item : best);
  const fromReading = Math.min(...readings.map(item => item.distanceMm)) <= 40;
  const starting = (Object.keys(ASSIST_DEFAULTS) as (keyof HandAssistSettings)[]).filter(key => key !== 'springItemId').every(key => settings[key] === ASSIST_DEFAULTS[key]);
  const digits: Digit[] = [...FINGERS, 'thumb'];
  return {
    decided: [
      { label: 'Which hand', value: words(sideName(reference)) },
      { label: 'Hand length, wrist crease to middle fingertip', value: length(model.sizes.lengthMm, 0) },
      { label: 'Hand breadth across the knuckles', value: length(model.sizes.breadthMm, 0) },
      { label: 'Forearm readings', value: words(count(readings.length, 'reading')) },
      { label: 'Measured along the forearm, from the wrist crease', value: { mmRange: [Math.min(...readings.map(item => item.distanceMm)), Math.max(...readings.map(item => item.distanceMm))], digits: 0 } },
      { label: 'Around the forearm, nearest the wrist', value: length(nearest.circumferenceMm, 0) },
      { label: 'Wrist, width', value: length(model.wrist.widthMm) },
      { label: 'Wrist, depth', value: length(model.wrist.depthMm) },
      { label: 'Finger stiffness at each knuckle', value: typed(settings.stiffnessNm, 3, 'N·m') },
      { label: 'Wearer’s grip at a middle ring', value: typed(settings.gripN, 2, 'N') },
      { label: 'Wrist raised in use', value: words(`${n(settings.wristRaiseDeg, 1)}°`) },
      { label: 'Grasps a day', value: words(String(settings.graspsPerDay)) },
    ],
    tables: [{
      caption: 'The hand as drawn from its two sizes',
      columns: ['Knuckle to tip', 'Width at the first bone'],
      rows: digits.map(digit => {
        const segments = digit === 'thumb' ? model.thumb.segments : model.fingers[digit].segments;
        return { label: digitNames[digit], cells: [length(segments.reduce((sum, item) => sum + item.lengthMm, 0)), length(segments[0].widthMm)] };
      }),
    }],
    why: [
      'The hand’s bones, how wide each finger is, where the thumb sits and how far a stuck finger curls are worked out from its length and breadth, from average adult proportions. They are not measured.',
      fromReading ? 'The wrist’s width and depth come from the forearm reading nearest the wrist crease.' : 'No forearm reading is near the wrist crease, so the wrist’s width and depth come from the hand’s breadth.',
      'The forearm readings shape the cuff whose shell becomes the forearm piece. Nothing is drawn before the first reading or past the last.',
      starting
        ? 'The stiffness, the grip, the raise and the grasps a day are the standard’s starting values. Measure the wearer’s with a clinician: the stiffness with the wrist level, as the torque that holds the knuckle straight, and the grip with a spring scale hooked under a middle ring.'
        : 'The stiffness, the grip, the raise and the grasps a day are the wearer’s own, as entered.',
      ...settings.stiffnessNm === STARTING_STIFFNESS.nm ? [`The starting stiffness, ${n(STARTING_STIFFNESS.nm, 3)} N·m, is ${STARTING_STIFFNESS.source}.`] : [],
    ],
  };
}

function cuffStep({ reference, cuff }: StandardInputs, layout: CuffLayout): Made {
  const shell = CUFF_SHELL_MATERIALS.find(item => item.materialId === cuff.shellMaterialId)?.name ?? CUFF_MATERIALS.shell.name;
  return {
    decided: [
      { label: 'Covers, from the wrist crease', value: { mmRange: [layout.fromMm, layout.toMm], digits: 0 } },
      { label: 'Shell wall', value: length(cuff.wallMm) },
      { label: 'Shell material', value: words(shell) },
      { label: 'Liner', value: words(linerChoiceNames[cuff.liner]) },
      { label: 'Gap the liner fills', value: length(cuff.gapMm) },
      { label: 'Open along the palm side', value: words(`${cuff.openingPercent}% of the arm’s width`) },
      { label: 'Straps', value: words(count(layout.straps.length, 'strap')) },
      { label: 'Strap width', value: length(cuff.strapWidthMm, 0) },
    ],
    tables: [],
    why: [
      'The forearm piece is made from the cuff’s shell, so the cuff is fitted before the rest of the hand assist. It opens along the palm side, so the back of the forearm is whole and carries the springs.',
      ...shellRationale(cuff, layout).slice(0, 4),
      canonicalJson(cuff) === canonicalJson(palmSide(startingSettings(reference)))
        ? `It is made to the ${count(drawableReadings(reference.readings).length, 'reading')} of the forearm, with the standard’s starting cuff settings.`
        : `It is made to the ${count(drawableReadings(reference.readings).length, 'reading')} of the forearm. The cuff placed in the design is kept with its own settings.`,
    ],
  };
}

function ringsStep(layout: DeviceLayout, figures: AssistFigures, settings: HandAssistSettings): Made {
  const grams = liningGrams(layout);
  const rings = [...layout.rings].sort((a, b) => (a.digit === 'thumb' ? 1 : 0) - (b.digit === 'thumb' ? 1 : 0));
  return {
    decided: [
      { label: 'Rings', value: words(`${layout.rings.length}: a middle ring on each finger, and a thumb ring`) },
      { label: 'Ring wall', value: length(PIECE.ringWallMm) },
      { label: 'Lining, soft TPU', value: length(PIECE.linerMm) },
      { label: 'Ease for the lining to slide in', value: length(PIECE.easeMm) },
      { label: 'TPU for all the ring linings', value: words(`about ${grams.rings.toFixed(0)} g`) },
    ],
    tables: [{
      caption: 'Each ring, made round its lining',
      columns: ['Bore', 'Outside', 'Length', 'From its joint'],
      rows: rings.map(ring => ({ label: ringName(ring), cells: [length(ring.boreMm), length(ring.outerMm), length(ring.lengthMm), length(ring.fromMm)] })),
    }],
    why: [
      'A ring’s bore is the smallest circle about the bone that holds the lifelike skin where the ring sits, cut across the finger there, plus a lining and its ease on each side. The ring is that bore plus its wall. A finger that is wider than it is deep, or bulges over a joint, sets the bore by its widest.',
      ...ownLines(rationale('rings', layout, figures, settings)).slice(0, 2),
      ...ownLines(rationale('ring-linings', layout, figures, settings)).slice(0, 2),
    ],
  };
}

function cablesStep(layout: DeviceLayout, figures: AssistFigures): Made {
  const cable = itemById(CABLE_ITEM_ID);
  const { bridge } = layout.handPiece;
  const tallest = bridge.standMm >= BRIDGE.mostMm;
  const down = Math.abs(WRIST_DOWN_DEG);
  return {
    decided: [
      { label: 'Bridge at the wrist end of the back-of-hand piece', value: length(bridge.heightMm) },
      { label: 'Back-of-hand piece, long', value: length(layout.handPiece.lengthMm) },
      { label: 'Cable taken up as a finger straightens', value: { mmRange: [Math.min(...figures.fingers.map(item => item.travelMm)), Math.max(...figures.fingers.map(item => item.travelMm))], digits: 1 } },
      { label: 'Tine tip above the middle ring’s tie', value: length(TINE.aboveMm, 0) },
      { label: 'Small pulleys on each cable', value: words(`Two ${SHEAVE.designation} ball bearings: at the tine’s tip and in the bridge`) },
      { label: 'Cable’s lever at a straight knuckle', value: { mmRange: [figures.leverMm.rest, Math.max(...figures.fingers.map(item => item.leverMm.rest))], digits: 0 } },
      { label: 'Cable', value: words(cable?.name ?? CABLE_ITEM_ID) },
      { label: 'Cable diameter', value: length(layout.cableMm, 2) },
    ],
    tables: [{
      caption: 'Each finger’s cable',
      columns: ['Path', 'Cut length', 'Taken up as it straightens', 'Lever over the knuckle, straight', 'Least lever as it closes'],
      rows: figures.fingers.map(item => ({ label: fingerNames[item.finger], cells: [length(item.lengthMm), length(item.cutMm), length(item.travelMm), length(item.leverMm.rest, 0), length(item.leverMm.least, 0)] })),
    }],
    why: [
      `Each cable is tied to the middle ring and rises from it over a small pulley at the tip of a tine on the cover of the back-of-hand piece, ${TINE.aboveMm} mm above the tie and ${Math.round(TINE.share * 100)}% of the way out from the knuckle. It runs back under the tine into the channel under the cover, up through the bridge at its wrist end and under a second pulley there, over the back of the wrist and into its spring’s slot on the back of the forearm piece. Nothing sits in the palm or under the wrist.`,
      `Each small pulley is a ${SHEAVE.designation} ball bearing on a pin through the printed cheeks either side. Where the cable turns most, it rolls round them instead of sliding, so a lighter spring opens the hand and gripping presses the skin less.`,
      'Held up by the tine, the cable pulls the finger straight from well above its knuckle instead of lying on it, so a light spring holds a stiff finger. As the finger closes, the cable lies on the middle ring’s lining over the middle knuckle.',
      'The springs pull the cables back toward the elbow, which straightens the fingers. The wearer closes the hand by gripping against them, and letting go lets them open it again. Bending the wrist only rolls the coils along their slots.',
      tallest
        ? `The cables cross the bridge as high as the standard allows, ${BRIDGE.mostMm} mm. Even so a cable comes near the back of the wrist bent down ${down}°: the checks say what follows.`
        : `The cables cross the bridge at the lowest height, up to ${BRIDGE.mostMm} mm, that holds every cable ${WRIST_CLEAR_MM} mm or more off the back of the wrist bent down ${down}°. Over each cable a fork on the bridge stands taller than that to hold its pulley.`,
      'The back-of-hand piece and its hook-and-loop lining are formed over the skin of the back of the hand as drawn, as wide and deep as it is along the piece, grown by however far a corner of the skin stands past that oval. The cover snaps over the channel after the cables are laid in, so a cable can be replaced. Each cut length adds 40 mm at each end for the splices.',
    ],
  };
}

function springsStep(layout: DeviceLayout, figures: AssistFigures, settings: HandAssistSettings, options: SpringOption[]): Made {
  const spring = figures.spring;
  const item = itemById(spring.itemId);
  const used = options.find(option => option.used)!;
  const verdict = (option: SpringOption) => option.fits ? 'Yes'
    : `No: ${[!option.opens && 'does not open the hand', !option.gripOk && 'too hard to close', !option.fingerOk && 'pulls a finger too hard', !option.skinOk && 'presses the skin too hard'].filter(Boolean).join(', ')}`;
  return {
    decided: [
      { label: 'Spring on each cable', value: words(springLabel(spring.itemId)) },
      { label: 'Part', value: words(item?.name ?? spring.itemId) },
      { label: 'Chosen by', value: words(figures.chosen ? 'the standard' : 'you') },
      { label: 'Grip to close the hand', value: words(`up to ${n(figures.closeN)} N at a middle ring`) },
      { label: 'Pull on a finger at rest', value: words(`up to ${n(figures.restN)} N`) },
      { label: 'Spring housing starts, from the wrist crease', value: length(layout.housing.fromMm) },
      { label: 'Pulley on each coil', value: words(`${PULLEY.designation} ball bearing: the coil travels half the cable, at about half its pull`) },
      { label: 'Coil travel', value: length(layout.housing.travelMm, 0) },
      { label: 'Lasts', value: words(`${spring.cycles.toLocaleString('en-US')} cycles, about ${figures.springMonths.toFixed(0)} months at ${settings.graspsPerDay} grasps a day`) },
    ],
    tables: [{
      caption: 'The three springs against the hand and the limits',
      columns: ['Grip to close', 'Pull on a finger at rest', 'Skin under a middle ring at rest', 'Within the limits'],
      rows: options.map(option => ({
        label: `${springLabel(option.spring.itemId)}${option.used ? ' (used)' : ''}`,
        cells: [words(`${n(option.closeN)} N`), words(`${n(option.restN)} N`), words(`${option.restMmHg.toFixed(0)} mmHg`), words(verdict(option))],
      })),
    }],
    why: [
      `The limits: a spring opens every finger from the wrist bent down ${Math.abs(WRIST_DOWN_DEG)}° to raised ${n(settings.wristRaiseDeg, 1)}°; the wearer closes the hand against it with no more than their grip, ${typedText(settings.gripN, n(settings.gripN))} N at a middle ring; and at rest it pulls a finger at most ${n(SKIN.fingerN)} N (200 g) and presses the skin under a middle ring at most ${SKIN.longMmHg} mmHg, the limit for all-day wear.`,
      !figures.chosen ? 'You chose this spring. The table shows how it stands against the hand and the limits.'
        : !used.opens ? `None of the three opens this hand, so the standard uses the strongest, the ${springLabel(spring.itemId)}, which comes nearest. The checks say what follows.`
        : used.fits ? 'The standard takes the lightest of the three that opens the hand: it is the easiest to close and the gentlest at rest.'
        : `The lightest that opens the hand, the ${springLabel(spring.itemId)}, is not within every limit. The checks say what follows.`,
      ...ownLines(rationale('springs', layout, figures, settings)).slice(0, 1),
      'A worn spring slides out of its slot from the elbow end and a new one slides in.',
    ],
  };
}

function checksStep(figures: AssistFigures): Made {
  const verdict = (id: string) => figures.checks.find(check => check.id === id)!.pass ? 'pass' : 'fail';
  const failed = figures.checks.filter(check => !check.pass).length;
  return {
    decided: [
      { label: 'Springs open the hand', value: words(`${figures.openSpareN >= 0 ? `${n(figures.openSpareN)} N to spare` : `${n(-figures.openSpareN)} N short`}: ${verdict('springs-open')}`) },
      { label: 'Grip to close the hand', value: words(`${n(figures.closeN)} N: ${verdict('close-effort')}`) },
      { label: 'Pull on a finger at rest', value: words(`${n(figures.restN)} N: ${verdict('finger-force')}`) },
      { label: 'Every check', value: words(failed ? `${failed} of ${figures.checks.length} fail` : `All ${figures.checks.length} pass`) },
    ],
    tables: [],
    why: [
      'Each figure is held to a published limit or to the wearer’s own figure, and says which.',
      'Nothing is powered, and the standard never adds a motor. A hand too stiff for the springs, or a grip too weak to close against them, gets its figures shown plainly, for a clinician to judge what follows.',
    ],
  };
}

function exportStep(pieces: PieceSummary[], cuffPieces: StandardDesign['cuffPieces'], figures: AssistFigures): Made {
  // The forearm piece takes the cuff shell's place: of the cuff, only its liner is made as it is.
  const liner = cuffPieces.filter(item => item.role === 'liner');
  const bought = (item: PieceSummary) => item.part.source.kind === 'library';
  const printed = pieces.filter(item => !bought(item));
  const worn = printed.reduce((sum, item) => sum + item.count, 0) + liner.length;
  const [springs, pulleys, sheaves, pins] = (['spring', 'pulley', 'sheave', 'sheave-pin'] as const).map(kind => pieces.find(item => item.kind === kind)!);
  const cable = figures.fingers.reduce((sum, item) => sum + item.cutMm, 0);
  return {
    decided: [
      { label: 'Printed parts', value: words(`${printed.length + liner.length} parts, ${worn} pieces worn`) },
      { label: 'Bought', value: words(`${counted(springs.count)} ${springLabel(figures.spring.itemId).replace(/spring$/, 'springs')}, ${counted(pulleys.count).toLowerCase()} ${PULLEY.designation} ball bearings for the pulleys, ${counted(sheaves.count).toLowerCase()} ${SHEAVE.designation} ball bearings for the small pulleys on the hand, ${counted(pins.count).toLowerCase()} ${pins.name}s for them to turn on, and HMPE cable`) },
      { label: 'Cable to cut, all four', value: length(cable, 0) },
      { label: 'Print files', value: words('STL in millimetres, each with the clinician note in its header') },
    ],
    tables: [{
      caption: 'What is made',
      columns: ['How many', 'Made by'],
      rows: [
        ...liner.map(item => ({ label: item.name, cells: [words('1'), words('Printing')] })),
        ...pieces.map(item => ({ label: item.name, cells: [words(String(item.count)), words(bought(item) ? 'Bought' : 'Printing')] })),
      ],
    }],
    why: [
      'The cup grab plays a simulated person wearing it on their forearm and hand: the springs hold the hand open as the arm reaches the cup, the wearer closes it round the cup and lifts it, lets go and the springs open it again, and the linings come out and go back in.',
      'The parts leave as one ZIP: a print file for each printed part as the design holds it, the forearm piece one file of its own, and a design sheet with every decision, its reason, every check and the design code.',
      'Not a medical device. A clinician must check fit, skin and joint movement before anyone wears it.',
    ],
  };
}

/* ---- Where a design stands on the way ---- */

export type StepState = 'done' | 'next' | 'later' | 'update' | 'pass' | 'fail';

export interface StandardProgress {
  states: Record<StepId, StepState>;
  /** The first step not done, or the last. */
  current: StepId;
  /** The hand assist's pieces in the design, and which groups are placed or wait for review. */
  placed: PlacedPiece[];
  placedGroups: ReadonlySet<PieceGroup>;
  pendingAssist: boolean;
  cuffPlaced: boolean;
  pendingCuff: boolean;
  /** Pieces whose part or place differs from what these inputs draw: the cuff's and the hand assist's. */
  staleCuff: number;
  staleAssist: number;
  /** Of those, the ones edited by hand. */
  edited: string[];
}

/** Which steps a design has taken, for these inputs and their design, or null for a design that cannot be worked out. */
export function standardProgress(assembly: AssemblyDocument, documents: readonly CadDocument[], design: StandardDesign | null): StandardProgress {
  const reference = assembly.measuredReference;
  const cuff = reference ? placedCuff(assembly, reference.id, documents) : [];
  const placed = reference ? placedHandAssist(assembly, reference.id, documents) : [];
  const placedGroups = new Set(placed.map(item => groupOfKey(item.place.key)));
  const cuffPlaced = cuff.some(item => item.role === 'shell') && cuff.some(item => item.role === 'liner');
  let staleCuff = 0, staleAssist = 0;
  const edited: string[] = [];
  const staleGroups = new Set<PieceGroup>();
  if (design && reference) {
    if (cuff.length) {
      const plan = cuffPlan(assembly, reference, documents, design.inputs.cuff);
      staleCuff = plan.stale.length;
      edited.push(...plan.edited.map(item => item.instance.name));
    }
    if (placed.length && cuffPlaced) {
      try {
        const plan = handAssistPlan(assembly, documents, design.inputs.settings);
        staleAssist = plan.stale.length + plan.moved.length + plan.added.length;
        for (const item of [...plan.stale, ...plan.moved]) staleGroups.add(groupOfKey(item.place.key));
        for (const kind of plan.added) staleGroups.add(groupOfKey(kind));
        // Only what is made: a shell edited by hand stands for the forearm piece before the springs are made, and their
        // step replaces it with the forearm piece, so it is not kept as it is.
        edited.push(...plan.edited.filter(item => placedGroups.has(groupOfKey(item.place.key))).map(item => item.instance.name));
      } catch {
        staleAssist = placed.length;
      }
    }
  }
  const measured = design !== null;
  const states = {} as Record<StepId, StepState>;
  states.measure = measured ? 'done' : 'next';
  states.cuff = !measured ? 'later' : cuffPlaced ? (staleCuff ? 'update' : 'done') : 'next';
  // In order: each piece waits for the one before it, as the standard is one way through, not a menu.
  let before: StepState = states.cuff;
  for (const id of ['rings', 'cables', 'springs'] as const) {
    const groups = stepInfo(id).groups;
    const all = groups.every(group => placedGroups.has(group));
    states[id] = all ? (staleCuff || groups.some(group => staleGroups.has(group)) ? 'update' : 'done') : before === 'done' || before === 'update' ? 'next' : 'later';
    before = states[id];
  }
  // The checks are of the design, and say so on their step at once; they pass or fail it once its parts are made.
  const built = (['cuff', 'rings', 'cables', 'springs'] as const).every(id => states[id] === 'done');
  states.checks = !built ? 'later' : design!.passes ? 'pass' : 'fail';
  states.make = built && design?.passes ? 'next' : 'later';
  const order = STEPS.map(step => step.id);
  const current = order.find(id => states[id] === 'next' || states[id] === 'update' || states[id] === 'fail') ?? 'make';
  return {
    states, current, placed, placedGroups, pendingAssist: pendingHandAssist(assembly), cuffPlaced, pendingCuff: pendingCuff(assembly),
    staleCuff, staleAssist, edited,
  };
}

/** The groups' titles, for saying what a step makes. */
export const stepMakes = (id: StepId): string[] => stepInfo(id).groups.map(group => groupTitles[group]);

/** A recipe's proposals in a design, still waiting. */
const waiting = (assembly: AssemblyDocument, recipeId: string) =>
  (assembly.proposals as Proposal[]).filter(item => item.status === 'pending' && item.source.recipeId === recipeId);

/** The design with a recipe's proposals in `groups` accepted, and the rest of what it proposed taken away again: a step
 * adds its own pieces and leaves nothing waiting. */
function acceptOnly(assembly: AssemblyDocument, recipeId: string, groups?: readonly string[]): AssemblyDocument {
  const proposed = waiting(assembly, recipeId);
  const ids = proposed.filter(item => !groups || groups.some(group => item.id.endsWith(`:${group}`))).map(item => item.id);
  const accepted = acceptProposals(assembly, ids);
  const dropped = new Set(proposed.map(item => item.id).filter(id => !ids.includes(id)));
  return dropped.size ? { ...accepted, proposals: (accepted.proposals as Proposal[]).filter(item => !dropped.has(item.id)) as AssemblyDocument['proposals'] } : accepted;
}

/** Step 2: the forearm cuff, made to the measured forearm, open along the palm side, and put in the design. */
export function fitCuff(assembly: AssemblyDocument): AssemblyDocument {
  return acceptOnly(proposeCuff(assembly, { openOn: 'palm' }), CUFF_RECIPE);
}

/** Steps 3 to 5: the pieces a step makes, made to the measurements and the wearer's figures and put in the design. */
export function makeStep(assembly: AssemblyDocument, step: 'rings' | 'cables' | 'springs'): AssemblyDocument {
  return acceptOnly(proposeHandAssist(assembly, handAssistSettingsOf(assembly)), HAND_RECIPE, stepInfo(step).groups);
}

/** The cuff and every piece in the design made again to the measurements and figures as they are now, the cuff open
 * along the palm side. Pieces edited by hand are kept as they are. */
export function updateToStandard(assembly: AssemblyDocument, documents: readonly CadDocument[]): AssemblyDocument {
  const reference = assembly.measuredReference;
  if (!reference) return assembly;
  let next = assembly;
  const cuff = placedCuff(next, reference.id, documents);
  if (cuff.length) next = updateCuff(next, reference, documents, palmSide(cuffSettingsOf(next, cuff)));
  if (placedHandAssist(next, reference.id, documents).length) next = updateHandAssist(next, documents, handAssistSettingsOf(next));
  return next;
}
