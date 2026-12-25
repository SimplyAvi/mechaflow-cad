/* The hip assist standard, step by step: for one simulated wearer, what each step decided, why, and every check with the
 * limit it is held to and what would make a failure pass. The design itself is worked out by design.ts; this only reads it.
 * See docs/hips-assist-standard.md. */
import { canonicalJson } from '../../precision/documents';
import { digest } from '../../precision/exports';
import type { Decided, Table, Value } from '../hand/standard';
import { ARM_LEAN, CATCH_LOST, CONFIRM_S, LAW_FROM, LAW_FULL, LEAN_FULL, LIFT_LEAN, LIFT_RATE, MODE_NAMES, SIT_LEAN } from './control';
import {
  CABLE_FACTOR, DRUM_RATIO, HOURS_WORN, KNEE_LEVER_MAX_MM, MASS_LIMIT_KG, PRESSURE_KPA, RISE_TARGET,
  SEAT_CLEARANCE_MM, STANDS_A_DAY, SUIT_SIZES, hipsDesign, type HipsDesign, type Wearer,
} from './design';
import { DROP_BEND, GIVE_WAY_S } from './sim';

export type { Value, Decided, Table };
export const HIPS_STANDARD = { id: 'HU-1', name: 'Hip assist standard', prefix: 'HU1' } as const;

export type StepId = 'body' | 'fitting' | 'cables' | 'rise' | 'stability' | 'drive' | 'controls' | 'donning' | 'summary';
export interface StepInfo { id: StepId; title: string; aim: string }
export const STEPS: readonly StepInfo[] = [
  { id: 'body', title: 'Body and size', aim: 'The wearer as a lifelike simulated body at their height and weight, their strength, and the suit size that fits.' },
  { id: 'fitting', title: 'The fitting', aim: 'The chest band, back panel, hip belt, frames and cuffs, each wide enough that its pull is comfortable on the skin.' },
  { id: 'cables', title: 'Cables and levers', aim: 'Where each cord runs, how far behind the hip and in front of the knee, and the cord strong enough for it.' },
  { id: 'rise', title: 'Standing up with the chest lift', aim: 'Lean forward and lift the chest: the pull that brings standing up, and sitting down, within the wearer’s strength.' },
  { id: 'stability', title: 'Leg stability and falls', aim: 'Catching a knee that gives way, balance standing, a stop part way up, and letting go in a fall.' },
  { id: 'drive', title: 'Drive and battery', aim: 'The drives, drums and battery from the parts library, and the suit’s mass.' },
  { id: 'controls', title: 'Controls, stops and repairs', aim: 'Who sees and does what, each fault drilled through the controller, and how each is put right.' },
  { id: 'donning', title: 'Putting it on', aim: 'Putting the suit on and taking it off seated, and the self-test before each use.' },
  { id: 'summary', title: 'Pass or fail and design code', aim: 'Every check in one list, what would make each failure pass, and the design code.' },
];
export const stepInfo = (id: StepId): StepInfo => STEPS.find(step => step.id === id)!;

export interface StepDesign extends StepInfo { number: number; decided: Decided[]; tables: Table[]; why: string[] }
export interface HipsCheck { id: string; step: StepId; label: string; pass: boolean; text: string; basis: string; fix: string | null }

export interface HipsStandard {
  design: HipsDesign;
  code: string;
  steps: StepDesign[];
  checks: HipsCheck[];
  failures: HipsCheck[];
  passes: boolean;
}

const DEG = 180 / Math.PI;
const text = (value: string): Value => ({ text: value });
const mm = (value: number): Value => ({ mm: value });
const n = (value: number) => `${Math.round(value)} N`;
const nm = (value: number) => `${value.toFixed(1)} N·m`;
const pct = (value: number) => `${Math.round(value * 100)}%`;
const deg = (value: number) => `${Math.round(value * DEG)}°`;
const kg = (value: number) => `${value.toFixed(2)} kg`;

/** The roles that use the suit, and what each may see and do. */
export const ROLES = [
  { role: 'Wearer', sees: 'The chest unit’s light and buzzer: ready, helping, fault.', may: 'Stand up, sit down, press Stop, hold Resume after a stop.', not: 'Change any pull or limit; clear a fault.' },
  { role: 'Overseer', sees: 'The tablet: the mode, each cord’s pull, battery, warnings and the log, live.', may: 'Stop, Power off, Resume after a stop; call for help.', not: 'Change any pull or limit; clear a fault.' },
  { role: 'Clinician', sees: 'All the overseer sees, the wearer’s strength tests and each day’s summary.', may: 'Set the wearer’s strength and the most pull, up to the design’s; turn modes on or off; fit the suit.', not: 'Raise any pull past the design’s; clear a fault.' },
  { role: 'Technician', sees: 'The log, the self-test, each part’s hours and faults.', may: 'Repair and replace parts, run the self-test, clear a fault once it passes.', not: 'Change the clinician’s settings.' },
] as const;

/** What each fault looks like to the overseer, who puts it right, and how it is signed off. */
export const REPAIRS: Readonly<Record<string, { shows: string; who: string; repair: string }>> = {
  'cable-slack': { shows: 'Fault light, buzzer; the tablet names the slack cord.', who: 'Technician', repair: 'Seat the cord back on its arcs or replace it at the shank quick-release; self-test pulls each cord to 50 N.' },
  'over-tension': { shows: 'Power cut, fault light; the tablet names the cord and the pull it reached.', who: 'Technician', repair: 'Free or replace the jammed drum or clutch; self-test; the clinician checks the skin under the cuffs.' },
  'sensor-disagree': { shows: 'Fault light; the tablet names the knee unit.', who: 'Technician', repair: 'Re-seat or replace the knee unit; zero it seated and standing; self-test.' },
  'motor-hot': { shows: 'Warning at 70 °C, then no rises at 80 °C.', who: 'Wearer', repair: 'Rest seated until the drive reads under 60 °C; the suit carries on by itself.' },
  'battery-low': { shows: 'Warning at 20%, then no rises at 5%: the rest is kept for one sit-down.', who: 'Wearer or overseer', repair: 'Charge, or swap the battery seated.' },
  'strap-slip': { shows: 'Fault light; the tablet shows how far the cord’s standing length moved.', who: 'Overseer', repair: 'Refit the slipped strap to its marks; the suit zeroes the cords standing.' },
  'link-lost': { shows: 'A warning on the chest unit; the tablet shows when it last heard.', who: 'Overseer', repair: 'Bring the tablet in range. The suit keeps working, with the chest unit’s Stop.' },
  'fall': { shows: 'Cords let go; the tablet calls the overseer at once.', who: 'Overseer, then technician', repair: 'See to the wearer first. A technician inspects the frames and cords before the next use.' },
};

/** Putting it on and taking it off, seated in a chair with arms or on the edge of a bed. Minutes are estimates. */
export const DONNING = [
  { step: 'Sit on the front of the chair, feet flat.', who: 'Wearer', seated: true, minutes: 0.2 },
  { step: 'Put the hip belt round the hips, drives at the back; close its buckle in front.', who: 'Wearer or overseer', seated: true, minutes: 0.8 },
  { step: 'Close the chest band; the back panel clips to the belt.', who: 'Wearer or overseer', seated: true, minutes: 0.6 },
  { step: 'Line each knee frame’s hinge up with the knee’s crease; close the thigh and shank cuffs.', who: 'Overseer', seated: true, minutes: 1.4 },
  { step: 'Clip each cord into its shank quick-release.', who: 'Overseer', seated: true, minutes: 0.4 },
  { step: 'Power on: the self-test runs seated.', who: 'Wearer', seated: true, minutes: 0.5 },
  { step: 'Taking it off: power off, unclip the cords, then the reverse order.', who: 'Wearer or overseer', seated: true, minutes: 2 },
] as const;

/** What the suit checks each time it is powered on, seated, before it helps. */
export const SELF_TEST = [
  'Each drive pulls its cord to 50 N for a second: the load cell and the drive’s current agree.',
  'The cord moves under 5 mm at that pull: it is clipped in and on its arcs.',
  'The chest, thigh and shank units read gravity the same way to within 3°.',
  'The knee’s bend by its units and by its cord agree to within 15°.',
  'The Stop button is pressed and released once.',
  'The battery has more than its reserve; each drive is under 70 °C.',
];

export function hipsStandard(wearer: Wearer): HipsStandard {
  const design = hipsDesign(wearer);
  const checks = checksOf(design);
  const steps = STEPS.map((info, i) => ({ ...info, number: i + 1, ...madeFor(info.id, design) }));
  const failures = checks.filter(check => !check.pass);
  return { design, code: designCode(steps, checks), steps, checks, failures, passes: failures.length === 0 };
}

function designCode(steps: StepDesign[], checks: HipsCheck[]): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const value = (item: Value) => 'mm' in item ? round(item.mm) : 'mmRange' in item ? item.mmRange.map(round) : item.text;
  const hash = digest(canonicalJson({
    standard: HIPS_STANDARD.id,
    steps: steps.map(step => ({ id: step.id, decided: step.decided.map(item => [item.label, value(item.value)]), tables: step.tables.map(table => table.rows.map(row => [row.label, row.cells.map(value)])) })),
    checks: checks.map(check => [check.id, check.pass]),
  })).toUpperCase();
  return `${HIPS_STANDARD.prefix}-${hash.slice(0, 4)}-${hash.slice(4, 8)}`;
}

type Made = Pick<StepDesign, 'decided' | 'tables' | 'why'>;

function madeFor(id: StepId, d: HipsDesign): Made {
  const { wearer, levers, settings, efforts } = d;
  switch (id) {
    case 'body': return {
      decided: [
        { label: 'Wearer', value: text(`${wearer.heightMm} mm, ${wearer.massKg} kg: a simulated person, not a real one`) },
        { label: 'Leg strength', value: text(`${pct(wearer.strength)} of a healthy older adult’s: ${nm(d.strength.knee)} at each knee, ${nm(d.strength.hip)} at each hip`) },
        { label: 'Suit size', value: text(d.size ?? 'None fits') },
        { label: 'Seat', value: mm(d.plan.seat * 1000) },
      ],
      tables: [{
        caption: 'The side view the moments are worked on, with the suit on',
        columns: ['Mass', 'Length'],
        rows: (['shank', 'thigh', 'pelvis', 'trunk'] as const).map(name => ({ label: { shank: 'Both shanks', thigh: 'Both thighs', pelvis: 'Pelvis', trunk: 'Trunk, head and arms' }[name], cells: [text(kg(d.worn.segments[name].massKg)), mm(d.worn.segments[name].length * 1000)] })),
      }],
      why: [
        'The body is the lifelike simulated body fitted to the wearer’s height and weight: its skin, joints and each part’s share of the mass come from the same model the view draws.',
        `Standing up unhelped would take ${pct(efforts.rise.kneeWithout)} of the wearer’s knee strength and ${pct(efforts.rise.hipWithout)} of their hip strength: more than they have, which is what the suit is for.`,
      ],
    };
    case 'fitting': return {
      decided: d.fitting.filter(p => p.widthMm).map(p => ({ label: `${p.name} width`, value: mm(p.widthMm!) })),
      tables: [{
        caption: 'What each piece carries with the cords at their cut-off pull',
        columns: ['Round the body', 'Force', 'Pressure'],
        rows: d.fitting.filter(p => p.girthMm).map(p => ({ label: p.name, cells: [mm(p.girthMm!), text(n(p.forceN!)), text(`${p.pressureKPa!.toFixed(1)} kPa`)] })),
      }],
      why: d.fitting.map(p => `${p.name}: ${p.role}`),
    };
    case 'cables': return {
      decided: [
        { label: 'Lever behind the hip', value: mm(levers.hip * 1000) },
        { label: 'Lever in front of the knee', value: mm(levers.knee * 1000) },
        { label: 'Cord', value: text(d.cable.item.name) },
        { label: 'Cord travel, seated to standing', value: mm(d.cable.travelMm) },
        { label: 'Cord length, drum to shank', value: mm(d.cable.lengthMm) },
      ],
      tables: [],
      why: [
        'Each cord runs from its drive on the back of the belt, round the hip frame’s arc behind the hip, down the outside of the thigh, round the knee frame’s arc in front of the knee, to the shank cuff. Pulling it straightens the hip and the knee together.',
        `Seated, the hip arc passes under the hip: it is as long as clears the seat by ${SEAT_CLEARANCE_MM} mm.`,
        `The knee arc is 100 mm, as the Myosuit’s, and longer only where the comfort limit on the pull would leave standing up out of reach, to at most ${KNEE_LEVER_MAX_MM} mm.`,
      ],
    };
    case 'rise': return {
      decided: [
        { label: 'Most pull standing up', value: text(n(settings.maxN)) },
        { label: 'Readies at a lean of', value: text(`${deg(ARM_LEAN)}, the pull growing with the lean to ${deg(LEAN_FULL)}`) },
        { label: 'Chest lift', value: text(`After a lean of ${deg(LIFT_LEAN)}, the chest coming back at ${deg(LIFT_RATE)} a second`) },
        { label: 'Pull follows the knee', value: text(`None at ${deg(LAW_FROM)}, the whole of it from ${deg(LAW_FULL)}`) },
        { label: 'Sitting down cue', value: text(`Lean the chest ${deg(SIT_LEAN)} forward, knees straight`) },
        { label: 'Back panel', value: text(`${nm(d.back.panelNm)} of the low back’s ${nm(d.back.peakNm)}`) },
      ],
      tables: [{
        caption: 'The most of their own strength the wearer uses',
        columns: ['Knee', 'Hip'],
        rows: [
          { label: 'Standing up, without the suit', cells: [text(pct(efforts.rise.kneeWithout)), text(pct(efforts.rise.hipWithout))] },
          { label: 'Standing up, with it', cells: [text(pct(efforts.rise.knee)), text(pct(efforts.rise.hip))] },
          { label: 'Sitting down, without the suit', cells: [text(pct(efforts.sit.kneeWithout)), text(pct(efforts.sit.hipWithout))] },
          { label: 'Sitting down, with it', cells: [text(pct(efforts.sit.knee)), text(pct(efforts.sit.hip))] },
        ],
      }],
      why: [
        'The wearer leans forward and lifts the chest. The lean readies the pull, which grows with it, since the hips work hardest braking and lifting the leaning trunk; the chest lift, the trunk turning back up, says the rise is on.',
        `If the hips stay on the seat ${CONFIRM_S} s after a chest lift, it was a stretch: the pull eases off with the lean and it stands down.`,
        'The cords straighten the hips and knees; the low back and the core still hold the trunk to the pelvis. The back panel only keeps the spine from slumping: lifting the chest stays the wearer’s own work, which keeps the core in use.',
        `The pull is the least, in 10 N steps, that brings the wearer’s effort to what healthy older adults use: ${pct(RISE_TARGET.knee)} at the knee and ${pct(RISE_TARGET.hip)} at the hip.`,
      ],
    };
    case 'stability': return {
      decided: [
        { label: 'Catch pull', value: text(n(settings.catchN)) },
        { label: 'Cut-off pull', value: text(n(settings.cutN)) },
        { label: 'Knee giving way, deepest bend with the suit', value: text(deg(d.buckle.suit.deepest)) },
        { label: 'Without it', value: text(d.buckle.none.dropped ? `Past ${deg(DROP_BEND)}: the wearer drops` : deg(d.buckle.none.deepest)) },
      ],
      tables: [{
        caption: 'Stopping part way up: the most of their strength the wearer uses going back down',
        columns: ['Knee', 'Hip'],
        rows: [
          { label: 'Stop: the suit lowers the wearer', cells: [text(pct(efforts.lowering.knee)), text(pct(efforts.lowering.hip))] },
          { label: 'Power off: the wearer on their own', cells: [text(pct(efforts.lowering.kneeUnpowered)), text(pct(efforts.lowering.hipUnpowered))] },
        ],
      }],
      why: [
        `A knee giving way is simulated as the knee’s muscles giving nothing for ${GIVE_WAY_S} s while standing. The suit sees the knee bend fast with the chest upright and pulls up to the catch pull at once.`,
        `A catch that cannot hold by ${deg(CATCH_LOST)} lowers the wearer to the seat instead.`,
        'Stop part way up lowers the wearer to the seat. Power off leaves them on their own strength, which this wearer does not have: the overseer’s Power off is for a suit that is doing harm, and the tablet says so.',
        'In a fall the suit lets go at once and calls the overseer: holding a falling person to a frame does more harm than letting them fall free.',
      ],
    };
    case 'drive': {
      const drive = d.drive;
      return {
        decided: drive ? [
          { label: 'Drives', value: text(`Two ${drive.motor.name}`) },
          { label: 'Drum radius', value: mm(drive.drumMm) },
          { label: 'Battery', value: text(drive.pack.name) },
          { label: 'Stand-ups a charge', value: text(`${d.energy.standUps}, with ${HOURS_WORN} hours worn`) },
          { label: 'Suit mass', value: text(kg(d.massKg)) },
        ] : [{ label: 'Drives', value: text('No drive in the library pulls, peaks and keeps up with the cord') }],
        tables: [
          ...drive ? [{
            caption: 'What each drum needs and what its drive gives',
            columns: ['Needs', 'Gives'],
            rows: [
              { label: 'Torque standing up', cells: [text(nm(drive.needNm)), text(nm(drive.haveNm))] },
              { label: 'Torque at the cut-off pull', cells: [text(nm(drive.needPeakNm)), text(nm(drive.havePeakNm))] },
              { label: 'Cord speed', cells: [text(`${drive.needMps.toFixed(2)} m/s`), text(`${drive.haveMps.toFixed(2)} m/s`)] },
            ],
          }] : [],
          { caption: 'The suit’s mass', columns: ['Mass'], rows: d.parts.map(p => ({ label: p.name, cells: [text(`${p.grams} g`)] })) },
        ],
        why: [
          'Each drive is a joint module from the library, its gearbox and driver inside it, winding the cord on a drum; a clutch lets the cord run free when the power is off.',
          'The drum is as big as keeps up with the cord at the battery’s voltage and as small as keeps the pull within the drive’s rating, the middle way between.',
          `The battery is the lightest pack of the library’s cells that runs the drives and lasts a day of ${STANDS_A_DAY} stand-ups and sit-downs and ${HOURS_WORN} hours worn, using no more than four fifths of it.`,
          `In a catch the drive lets the cord out at up to ${d.cable.payoutMps.toFixed(2)} m/s while braking: faster than it winds, which a drive does as a generator. That is not modelled here.`,
        ],
      };
    }
    case 'controls': return {
      decided: [{ label: 'Modes', value: text(Object.values(MODE_NAMES).join(', ')) }],
      tables: [
        { caption: 'Who sees and does what', columns: ['Sees', 'May', 'May not'], rows: ROLES.map(r => ({ label: r.role, cells: [text(r.sees), text(r.may), text(r.not)] })) },
        { caption: 'Each fault, drilled through the controller', columns: ['Put wrong', 'It did', 'Repair'], rows: d.drills.map(x => ({ label: x.label, cells: [text(x.injected), text(`${MODE_NAMES[x.mode]}${x.fault ? `, ${x.fault}` : ''}${x.respondedS !== null ? ` in ${Math.round(x.respondedS * 1000)} ms` : ''}`), text(REPAIRS[x.fault ?? x.id]?.repair ?? 'Resume when ready.')] })) },
      ],
      why: [
        'Stop is on the chest unit and on the overseer’s tablet. Part way up it lowers the wearer to the seat; seated or standing it brings the pull down and turns the drives off.',
        'After a Stop, holding Resume starts it again. After a fault or a fall only a technician’s sign-off does, once the self-test passes.',
        'The controller watches every cord’s pull, the knee units against the cords, the drives’ heat, the battery, the straps and the tablet’s link all the time, and names what it saw.',
      ],
    };
    case 'donning': return {
      decided: [{ label: 'Time to put on', value: text(`About ${Math.round(DONNING.slice(0, -1).reduce((s, x) => s + x.minutes, 0))} minutes, seated`) }],
      tables: [
        { caption: 'Putting it on and taking it off', columns: ['Who', 'Seated', 'Minutes'], rows: DONNING.map(x => ({ label: x.step, cells: [text(x.who), text(x.seated ? 'Yes' : 'No'), text(x.minutes.toFixed(1))] })) },
        { caption: 'The self-test at power on', columns: ['Checks'], rows: SELF_TEST.map((x, i) => ({ label: `${i + 1}`, cells: [text(x)] })) },
      ],
      why: ['Everything is done seated and in front of the body: the belt’s buckle is in front and the drives ride at the back, so no one reaches behind them. The suit is sized by height (S, M, L), and every strap closes over its own range of girth.'],
    };
    case 'summary': return { decided: [], tables: [], why: [] };
  }
}

function checksOf(d: HipsDesign): HipsCheck[] {
  const out: HipsCheck[] = [];
  const add = (step: StepId, id: string, label: string, pass: boolean, textValue: string, basis: string, fix: string) => out.push({ id, step, label, pass, text: textValue, basis, fix: pass ? null : fix });
  const { efforts, settings, levers } = d;

  add('body', 'size', 'A suit size fits', d.size !== null, d.size ? `Size ${d.size} fits ${d.wearer.heightMm} mm.` : `No size fits ${d.wearer.heightMm} mm.`,
    `The sizes are by height: ${SUIT_SIZES.map(s => `${s.name} ${s.heightMm[0]} to ${s.heightMm[1]} mm`).join(', ')}.`, 'A frame made to the wearer’s own hip-to-knee length.');

  for (const p of d.fitting.filter(x => x.pressureKPa !== null)) add('fitting', `pressure-${p.id}`, `${p.name}: pressure`, p.pressureKPa! <= PRESSURE_KPA,
    `${p.pressureKPa!.toFixed(1)} kPa at ${n(p.forceN!)}, ${p.widthMm} mm wide.`, `Discomfort starts from about ${PRESSURE_KPA} kPa on the limbs (Kermavnar et al. 2018). The force is taken over half the girth.`, 'A wider strap.');
  for (const p of d.fitting.filter(x => x.comfortN !== null)) add('fitting', `comfort-${p.id}`, `${p.name}: pull`, p.forceN! <= p.comfortN!,
    `${n(p.forceN!)} at most, against ${n(p.comfortN!)}.`, 'The pull people tolerated there, the mean less one standard deviation (Yandell et al. 2020). The power is cut at it.', 'A lower cut-off pull.');
  for (const p of d.fitting.filter(x => x.roomMm !== null)) add('fitting', `room-${p.id}`, `${p.name}: room`, p.widthMm! <= p.roomMm!,
    `${p.widthMm} mm wide where ${Math.round(p.roomMm!)} mm is free.`, 'A cuff may take at most 45% of its segment’s length, leaving room for the frame’s hinge and the shoe.', 'A lower pull, so the cuff can be narrower.');

  add('cables', 'hip-clears-seat', 'The hip arc clears the seat', levers.hip <= d.hipLeverLimit + 1e-9, `${Math.round(levers.hip * 1000)} mm, where ${Math.round(d.hipLeverLimit * 1000)} mm clears.`,
    `Seated, the arc passes under the hip joint, which is ${Math.round(d.body.seatedHipAbove * 1000)} mm above the seat; it must clear it by ${SEAT_CLEARANCE_MM} mm.`, 'A shorter hip arc.');
  add('cables', 'knee-clears', 'The knee arc clears the knee', levers.knee >= d.kneeLeverLeast - 1e-9, `${Math.round(levers.knee * 1000)} mm, where the knee’s front needs ${Math.round(d.kneeLeverLeast * 1000)} mm.`,
    'The arc stands at least 10 mm off the front of the knee, so the cord never rubs it.', 'A longer knee arc.');
  add('cables', 'cord-strength', 'The cord is strong enough', d.cable.factor >= CABLE_FACTOR, `${d.cable.item.designation}: ${n(d.cable.item.ratings[0]!.limit)}, ${d.cable.factor.toFixed(1)} times the cut-off pull.`,
    `At least ${CABLE_FACTOR} times: twice the 5 ASME B30.9 asks of synthetic rope slings.`, 'A thicker cord.');

  add('rise', 'rise-knee', 'Standing up: the knee', efforts.rise.knee <= RISE_TARGET.knee, `${pct(efforts.rise.knee)} of the wearer’s knee strength, from ${pct(efforts.rise.kneeWithout)} without the suit.`,
    `At most ${pct(RISE_TARGET.knee)}, what healthy older adults use (Samuel et al. 2013).`, 'More pull, a longer knee arc, or a higher seat.');
  add('rise', 'rise-hip', 'Standing up: the hip', efforts.rise.hip <= RISE_TARGET.hip, `${pct(efforts.rise.hip)} of the wearer’s hip strength, from ${pct(efforts.rise.hipWithout)} without the suit.`,
    `At most ${pct(RISE_TARGET.hip)}, what healthy older adults use (Samuel et al. 2013).`, 'More pull or a longer hip arc.');
  add('rise', 'sit-knee', 'Sitting down: the knee', efforts.sit.knee <= RISE_TARGET.knee, `${pct(efforts.sit.knee)}, from ${pct(efforts.sit.kneeWithout)} without the suit.`,
    `At most ${pct(RISE_TARGET.knee)}: sitting is modelled as the rise run backwards and held to the rising figure.`, 'More pull sitting down.');
  add('rise', 'sit-hip', 'Sitting down: the hip', efforts.sit.hip <= RISE_TARGET.hip, `${pct(efforts.sit.hip)}, from ${pct(efforts.sit.hipWithout)} without the suit.`,
    `At most ${pct(RISE_TARGET.hip)}, as standing up.`, 'More pull sitting down.');
  const lift = d.runs.rise.log.find(e => e.mode === 'rising'), off = d.plan.seatOff * d.plan.duration;
  add('rise', 'chest-lift', 'The chest lift starts the rise', Boolean(lift) && lift!.t - off <= 0.3 && d.runs.rise.frames.at(-1)!.mode === 'standing',
    lift ? `It saw the chest lift ${Math.round((lift.t - off) * 1000)} ms after the hips left the seat, and the wearer ends standing.` : 'It never saw the chest lift.',
    'Within 0.3 s of the hips leaving the seat, when the knees work hardest.', 'A lower chest-lift rate.');
  const stretchEnd = d.runs.stretch.frames.at(-1)!;
  add('rise', 'stretch', 'A stretch is not a rise', stretchEnd.mode === 'seated' && stretchEnd.command[0] < settings.maxN * 0.1, `Leaning forward and sitting back, it ends ${MODE_NAMES[stretchEnd.mode].toLowerCase()} pulling ${n(stretchEnd.command[0])}.`,
    `If the hips stay seated ${CONFIRM_S} s after a chest lift it stands down.`, 'A shorter wait before standing down.');

  add('stability', 'catch', 'A knee giving way is caught', !d.buckle.suit.dropped && d.buckle.suit.recovered && d.buckle.suit.deepest < CATCH_LOST,
    `It bends to ${deg(d.buckle.suit.deepest)} and straightens again; without the suit ${d.buckle.none.dropped ? 'the wearer drops' : `it bends to ${deg(d.buckle.none.deepest)}`}.`,
    `A give-way of ${GIVE_WAY_S} s with no knee muscle at all, worked forward from the forces. Caught means held under ${deg(CATCH_LOST)} and straight again.`, 'A faster catch or more catch pull.');
  const footLength = d.standing.toe - d.standing.heel, margin = 0.2 * footLength;
  add('stability', 'balance', 'Standing balance with the suit on', d.standing.com >= d.standing.heel + margin && d.standing.com <= d.standing.toe - margin,
    `The centre of mass stands ${Math.round((d.standing.com - d.standing.heel) * 1000)} mm in front of the heel, of a ${Math.round(footLength * 1000)} mm foot.`,
    'Over the middle three fifths of the foot, so the suit’s weight at the back does not tip the wearer.', 'Move the battery to the front of the belt.');
  add('stability', 'stop-lowers', 'Stop part way up lowers to the seat', d.runs.stop.frames.at(-1)!.mode === 'stopped' && efforts.lowering.knee <= 1 && efforts.lowering.hip <= 1,
    `It lowers the wearer using ${pct(efforts.lowering.knee)} of the knee and ${pct(efforts.lowering.hip)} of the hip, then turns off; with the power cut it would take ${pct(efforts.lowering.kneeUnpowered)}.`,
    'Within the wearer’s strength, so they are lowered, not dropped.', 'More pull lowering.');
  for (const [key, label] of [['fallBack', 'backward'], ['fallForward', 'forward']] as const) {
    const run = d.runs[key], at = run.log.find(e => e.mode === 'fall'), free = at && run.frames.find(f => f.t >= at.t && f.command[0] === 0);
    add('stability', `fall-${label}`, `A fall ${label}: it lets go`, Boolean(at && free && free.t - at.t <= 0.1),
      at && free ? `It saw the fall ${Math.round((at.t - 1) * 1000)} ms after it began and let the cords go ${Math.round((free.t - at.t) * 1000)} ms later.` : 'It never let go.',
      'Within 0.1 s of seeing it, so the suit never holds a falling wearer to its frame.', 'A faster let-go.');
  }

  const drive = d.drive;
  add('drive', 'drive', 'A drive from the library fits', Boolean(drive), drive ? `Two ${drive.motor.designation} on ${drive.drumMm} mm drums, from a ${drive.pack.designation} pack.` : 'None pulls, peaks and keeps up with the cord.',
    `A joint module whose rated torque carries the most pull standing up, whose peak carries the cut-off pull, and whose speed keeps up with the cord, on a drum no smaller than ${DRUM_RATIO} times the cord across and no bigger than 75 mm.`, 'Less pull, a slower rise, or a stronger drive.');
  if (drive) {
    add('drive', 'battery', 'The battery lasts a day', d.energy.usableWh >= d.energy.dayWh, `${d.energy.dayWh.toFixed(0)} Wh a day, from ${d.energy.usableWh.toFixed(0)} Wh it may use.`,
      `${STANDS_A_DAY} stand-ups and sit-downs, two standard deviations over the 71 a day older adults make (Grant et al. 2011), and ${HOURS_WORN} hours worn.`, 'A bigger battery.');
  }
  add('drive', 'mass', 'The suit is light enough', d.massKg <= MASS_LIMIT_KG, `${kg(d.massKg)} with the drives and battery.`,
    `At most ${MASS_LIMIT_KG} kg: the Myosuit weighed 4.1 to 4.6 kg (Schmidt et al. 2017).`, 'A lighter battery or drive, or lighter soft parts.');

  for (const x of d.drills) add('controls', `drill-${x.id}`, x.label, x.pass, `${x.injected} It: ${MODE_NAMES[x.mode].toLowerCase()}${x.fault ? `, naming ${x.fault}` : ''}${x.respondedS !== null ? `, in ${Math.round(x.respondedS * 1000)} ms` : ''}.`,
    x.expected, 'Change the controller until the drill gives what is expected.');

  add('donning', 'seated', 'It goes on seated', DONNING.every(x => x.seated), 'Every step of putting it on and taking it off is done seated.',
    'A wearer who cannot stand unhelped cannot stand to put the suit on.', 'Change the step that needs standing.');
  return out;
}
