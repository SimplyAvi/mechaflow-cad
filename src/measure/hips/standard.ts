/* The hip assist standard, step by step: for one simulated wearer, what each step decided, why, and every check with the
 * limit it is held to and what would make a failure pass. The design itself is worked out by design.ts; this only reads it.
 * See docs/hips-assist-standard.md. */
import { canonicalJson } from '../../precision/documents';
import { digest } from '../../precision/exports';
import type { Decided, Table, Value } from '../hand/standard';
import {
  ALL_DAY_KPA, ARMREST_GAP_MM, CABLE_FACTOR, CATCH_BEND, MASS_LIMIT_KG, PRESSURE_KPA, PULL_CAP_N, RISE_TARGET, SEAT_CLEARANCE_MM,
  STAIR_MOMENTS, SUIT_SIZES, TABLE_KNEE_MM, TRAINING_GAIN, WALK, WEAK_KNEE, hipsDesign, type HipsDesign, type Wearer,
} from './design';
import { LEGS, SIT_LEAN, type Leg, type Move } from './rise';
import { GIVE_WAY_S, peakEffort, peakPull, type Run } from './sim';
import { PACE, STAIR, type Way } from './stairs';
import type { Press } from './scenarios';
import { HOOK_ROOM_M, cordCount, type Alert, type AlertId } from './suit';

export type { Value, Decided, Table };
export const HIPS_STANDARD = { id: 'HU-2', name: 'Hip assist standard', prefix: 'HU2' } as const;

export type StepId = 'body' | 'fitting' | 'cords' | 'technique' | 'stability' | 'training' | 'stairs' | 'controls' | 'donning' | 'summary';
export interface StepInfo { id: StepId; title: string; aim: string }
export const STEPS: readonly StepInfo[] = [
  { id: 'body', title: 'Body and strength', aim: 'The wearer as a lifelike simulated body at their height and weight, their strength, and the suit size that fits.' },
  { id: 'fitting', title: 'The fitting, out of the way', aim: 'The harness, back panel, belt, frames and cuffs: where each sits so it never gets in the way of sitting, standing, walking or the hands.' },
  { id: 'cords', title: 'Cords and bands', aim: 'Where each cord runs, its band and its slack: loose for walking, a low pull for standing up, and links that open before it can hurt.' },
  { id: 'technique', title: 'Standing up the natural way', aim: 'The technique the wearer is trained to, chosen from how the joints load, and what standing up and sitting down then ask of them.' },
  { id: 'stability', title: 'Steadying the legs and falls', aim: 'Steady for standing still, a knee giving way, going back to the seat part way up, and falls.' },
  { id: 'training', title: 'Training and weaning', aim: 'What training adds, and the lighter bands the wearer steps down through until they need none.' },
  { id: 'stairs', title: 'Stairs, and one knee weaker', aim: 'Up and down a stair a foot to each step, each leg worked on its own; and the same wearer with one knee weaker than the other.' },
  { id: 'controls', title: 'Controls, alerts and repairs', aim: 'Who sees and does what, each fault drilled through the monitor, and how each is put right.' },
  { id: 'donning', title: 'Putting it on', aim: 'Putting the suit on and taking it off seated, and the self-check before each use.' },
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
/** A joint's strength at both legs: one figure when the legs are alike, each leg's when they are not. */
const legsNm = ([left, right]: readonly [number, number], joint: string) => nm(left) === nm(right) ? `${nm(left)} at each ${joint}` : `${nm(left)} at the left ${joint} and ${nm(right)} at the right`;
const pct = (value: number) => `${Math.round(value * 100)}%`;
const deg = (value: number) => `${Math.round(value * DEG)}°`;
const kg = (value: number) => `${value.toFixed(2)} kg`;
const cm = (metres: number) => `${(metres * 100).toFixed(1)} cm`;

const THIRDS = ['', 'One third', 'Two thirds'];
/** A band grade by its share of the fitted band's stiffness, which GRADES holds in thirds. */
export const gradeLabel = (share: number) => share === 1 ? 'The band as fitted' : `${THIRDS[Math.round(share * 3)]} of its stiffness`;

/** The roles that use the suit, what each may see and do, and the presses on the tablet each may make. */
export const ROLES: readonly { role: string; sees: string; may: string; not: string; presses: readonly Press['kind'][] }[] = [
  { role: 'Wearer', sees: 'The slides and tabs by touch; the monitor’s buzz when it raises an alert.', may: 'Stand up and sit down; slide each cord to Steady and back; pull a tab to let a cord go; hook it back on.', not: 'Change a band or the fit.', presses: ['steady-on', 'steady-off', 'release', 'rehook'] },
  { role: 'Overseer', sees: 'The tablet: each cord’s pull and slide, the alerts and the log, live.', may: 'Pull a tab when beside the wearer; hook a cord back on; refit a slipped strap to its marks; call for help.', not: 'Change a band grade or the fit; sign off a repair.', presses: ['release', 'rehook'] },
  { role: 'Clinician', sees: 'All the overseer sees, the wearer’s strength tests and each day’s stand-ups, tries and alerts.', may: 'Teach the technique; fit the suit and mark the straps; set the band grade and the training plan.', not: 'Sign off a repair to a cord, band or link.', presses: [] },
  { role: 'Technician', sees: 'The log, the self-check, each band’s and link’s history.', may: 'Replace bands, ropes, links, straps and the coin cell; sign off a repair once the self-check passes.', not: 'Change the band grade or the training plan.', presses: ['repaired'] },
];

/** What each alert looks like to the overseer, who puts it right, and how. */
export const REPAIRS: Readonly<Record<AlertId, { shows: string; who: string; repair: string }>> = {
  'fall': { shows: 'The tablet calls the overseer at once; the monitor buzzes.', who: 'Overseer, then technician', repair: 'See to the wearer first. A technician looks over the frames, cords and links before the next use.' },
  'tries': { shows: 'The tablet calls the overseer: the hips left the seat and came back, twice.', who: 'Overseer, then clinician', repair: 'Help the wearer rest. The clinician goes over the technique, or a stiffer band grade.' },
  'gave-way': { shows: 'The tablet calls the overseer: a knee bent fast while standing.', who: 'Overseer, then clinician', repair: 'Check on the wearer. The clinician decides whether to stand still in Steady.' },
  'cord-off': { shows: 'The tablet names the cord that carries nothing.', who: 'Technician', repair: 'Seat the rope back on its arcs, or replace the cord; then the self-check.' },
  'cord-worn': { shows: 'The tablet names the cord whose bands are wearing, or both.', who: 'Technician', repair: 'Replace the cord’s bands, or both cords’, with the clinician’s grade; then the self-check.' },
  'strap-slip': { shows: 'The tablet names the cord that starts pulling late.', who: 'Overseer', repair: 'Refit the strap to its marks, seated.' },
  'breakaway': { shows: 'The tablet says which link opened.', who: 'Wearer or overseer', repair: 'Sit back with the legs stretched out and press the link closed. Twice in a day, the clinician looks at why.' },
  'let-go': { shows: 'The tablet says which cord was let go.', who: 'Wearer', repair: 'Sit back with the legs stretched out and hook the cord back on at the hip.' },
  'monitor-battery': { shows: 'The tablet asks for a new coin cell.', who: 'Wearer or overseer', repair: 'Change the cell. The cords work without it.' },
  'link-lost': { shows: 'The tablet says when it last heard.', who: 'Overseer', repair: 'Bring the tablet in range. The cords work without it.' },
};

/** Putting it on and taking it off, seated in a chair or on the edge of a bed. Minutes are estimates. */
export const DONNING = [
  { step: 'Sit on the front of the chair, feet flat.', who: 'Wearer', seated: true, minutes: 0.2 },
  { step: 'Put the hip belt round the hips and buckle it in front; each slide at Rise, each tab home.', who: 'Wearer or overseer', seated: true, minutes: 0.8 },
  { step: 'Put the harness on as a vest; close its chest band; clip the back panel to the belt.', who: 'Wearer or overseer', seated: true, minutes: 0.8 },
  { step: 'Line each knee frame’s hinge up with the knee’s crease; close the thigh and shank cuffs to their marks.', who: 'Overseer', seated: true, minutes: 1.4 },
  { step: 'Sit back with the legs stretched out; clip each cord to its shank link.', who: 'Wearer or overseer', seated: true, minutes: 0.4 },
  { step: 'The self-check, seated.', who: 'Wearer', seated: true, minutes: 0.5 },
  { step: 'Taking it off: pull both tabs, then the reverse order.', who: 'Wearer or overseer', seated: true, minutes: 2 },
] as const;

/** What the wearer and the monitor check each time the suit is put on, seated, before standing up. */
export const SELF_CHECK = [
  'Each slide is at Rise and each tab is home: the monitor reads their switches.',
  'Sitting upright with the feet drawn back, each cord’s gauge reads within a fifth of what it should at those bends.',
  'Leaning forward a little, both cords’ pulls rise together.',
  'Each breakaway link is closed: the monitor reads its switch.',
  'The coin cell has more than a tenth left and the tablet is in touch.',
  'The bands show no cracks and do not feel sticky.',
];

/** The four phases of standing up (Schenkman et al. 1990) and the muscles that lead each, from the leg and back muscles'
 * order of firing (Goulart and Valls-Solé 1999; Tebbache et al. 2021). */
export const PHASES = [
  { phase: 'Leaning forward, hips still on the seat', muscles: 'The shin muscle draws the shanks forward over the feet; the back muscles start to brace the trunk.' },
  { phase: 'The hips leave the seat', muscles: 'The back muscles, then the thigh’s front and back and the buttock together, catch the leaning trunk.' },
  { phase: 'Rising', muscles: 'The thigh’s front straightens the knees, the buttock and the hamstrings the hips, the back muscles the trunk.' },
  { phase: 'Standing', muscles: 'The calf muscles last, holding the body over the feet.' },
] as const;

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

/** The cords through standing up: their pull as the hips leave the seat, at their most and when they are loose again. */
export function phasesOf(d: HipsDesign) {
  const frames = d.runs.rise.frames, off = d.plan.seatOff * d.plan.duration;
  const pull = (f: (typeof frames)[number]) => Math.min(...f.tension.filter((_, i) => d.fitted[i]));
  const atOff = frames.find(f => f.t >= off - 1e-9) ?? frames.at(-1)!;
  const most = frames.reduce((a, f) => pull(f) > pull(a) ? f : a);
  const loose = frames.find(f => f.t > most.t && pull(f) <= d.cords.tidyN + 1e-9) ?? frames.at(-1)!;
  return { seatOffS: off, offN: pull(atOff), mostN: pull(most), mostS: most.t, looseS: loose.t };
}

/** What the stairs ask of each leg and what the cords do there. */
export function stairsOf(d: HipsDesign) {
  const kg = d.wearer.massKg;
  /** Each leg's most extension moment at a joint in a movement, N·m a kilogram of the wearer. */
  const mostOf = (move: Move, joint: 'kneeMoment' | 'hipMoment' | 'ankleMoment') => LEGS.map(i => Math.max(...move.samples.map(s => s.legs[i][joint])) / kg) as [number, number];
  const ways = (['up', 'down'] as const).map(way => {
    const { run, bare } = d.stairs[way];
    const frames = run.frames;
    // With its foot down a cord helps its leg straighten; with it in the air it holds back the swinging leg's hip and knee.
    const most = (down: boolean, of: (f: Run['frames'][number], i: Leg) => number) => Math.max(0, ...frames.flatMap(f => LEGS.filter(i => f.sample.legs[i].grounded === down).map(i => of(f, i))));
    return {
      way, bare: { knee: mostOf(bare, 'kneeMoment'), hip: mostOf(bare, 'hipMoment'), ankle: mostOf(bare, 'ankleMoment') }, measured: STAIR_MOMENTS[way],
      down: { pull: most(true, (f, i) => f.tension[i]), knee: most(true, (f, i) => f.assist.knee[i]) },
      air: { pull: most(false, (f, i) => f.tension[i]), hip: most(false, (f, i) => f.assist.hip[i]) },
    };
  });
  // Each joint's model moment over older adults', at its most of either leg.
  const ratios = ways.flatMap(w => (['knee', 'hip', 'ankle'] as const).map(j => Math.max(...w.bare[j]) / w.measured[j]));
  return { ways, ratios: { least: Math.min(...ratios), most: Math.max(...ratios) } };
}

/** Every run on the stairs, and which they are. */
const stairRuns = (d: HipsDesign): [string, Run][] => [
  ['going up', d.stairs.up.run], ['going down', d.stairs.down.run],
  ['going up with the left knee weaker', d.weak.stairs.up.run], ['going down with the left knee weaker', d.weak.stairs.down.run],
];

type Made = Pick<StepDesign, 'decided' | 'tables' | 'why'>;

function madeFor(id: StepId, d: HipsDesign): Made {
  const { wearer, levers, cords, efforts } = d;
  // Whether the wearer may sit hooked on a while: no waist or leg strap presses over what is worn all day, seated upright.
  // Leaning to a table pulls the cords more, and the cords are not fitted to it, so that claim is made for upright only.
  const seatedKPa = Math.max(...d.fitting.map(p => p.seatedKPa ?? 0)), sitsHookedOn = seatedKPa <= ALL_DAY_KPA;
  const tableKPa = Math.max(...d.fitting.map(p => p.tableKPa ?? 0)), tableOver = tableKPa > ALL_DAY_KPA;
  switch (id) {
    case 'body': return {
      decided: [
        { label: 'Wearer', value: text(`${wearer.heightMm} mm, ${wearer.massKg} kg: a simulated person, not a real one`) },
        { label: 'Leg strength', value: text(`${pct(wearer.strength)} of a healthy older adult’s: ${legsNm(d.strength.knee, 'knee')}, ${legsNm(d.strength.hip, 'hip')}`) },
        { label: 'Cords', value: text(cordCount(d.cords) === 1 ? `One, on the ${d.fitted[0] ? 'left' : 'right'} leg: the other leg carries its own share with its own strength` : 'Two, one on each leg') },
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
        `Standing up the usual way unhelped would take ${pct(efforts.usual.knee)} of the wearer’s knee strength and ${pct(efforts.usual.hip)} of their hip strength: more than they have, which is what the suit and the training are for.`,
      ],
    };
    case 'fitting': return {
      decided: [
        ...d.fitting.filter(p => p.widthMm).map(p => ({ label: `${p.name} width`, value: mm(p.widthMm!) })),
        { label: 'Hip arc over the seat', value: mm(d.room.seatMm) },
        { label: 'Knee arc’s top, seated', value: mm(d.room.tableMm) },
        { label: 'Across the hip frames', value: mm(d.room.widthMm) },
        { label: 'Suit mass', value: text(kg(d.massKg)) },
        { label: 'Sitting hooked on', value: text(sitsHookedOn
          ? `As long as the wearer likes, seated upright: no waist or leg strap presses over ${ALL_DAY_KPA} kPa${tableOver ? `; leaning to a table they press up to ${tableKPa.toFixed(1)} kPa, so the wearer pulls the tabs first` : ''}`
          : 'Only to stand up, or just after sitting down; to sit a while, the wearer pulls the tabs') },
      ],
      tables: [
        { caption: 'Where each piece sits, out of the way', columns: ['Does', 'Sits'], rows: d.fitting.map(p => ({ label: p.name, cells: [text(p.role), text(p.where)] })) },
        {
          caption: 'What each piece carries with the cords at their breakaway pull',
          columns: ['Round the body', 'Force', 'Pressure'],
          rows: d.fitting.filter(p => p.girthMm && p.pressureKPa !== null).map(p => ({ label: p.name, cells: [mm(p.girthMm!), text(n(p.forceN!)), text(`${p.pressureKPa!.toFixed(1)} kPa`)] })),
        },
        {
          caption: 'What each piece carries sitting upright with the cords hooked on',
          columns: ['Force', 'Pressure', 'Against the all-day figure', `Leaning to a table: force`, 'Leaning to a table: pressure'],
          rows: d.fitting.filter(p => p.seatedN !== null).map(p => ({ label: p.name, cells: [
            text(n(p.seatedN!)),
            text(p.seatedKPa === null ? 'On the shoulders' : `${p.seatedKPa.toFixed(1)} kPa`),
            text(p.seatedKPa === null ? 'Not worked' : p.seatedKPa <= ALL_DAY_KPA ? `Within ${ALL_DAY_KPA} kPa` : `Over ${ALL_DAY_KPA} kPa`),
            text(n(p.tableN!)),
            text(p.tableKPa === null ? 'On the shoulders' : `${p.tableKPa.toFixed(1)} kPa`),
          ] })),
        },
        { caption: 'The suit’s mass', columns: ['Mass', 'From'], rows: d.parts.map(p => ({ label: p.name, cells: [text(`${p.grams} g`), text(p.basis)] })) },
        { caption: 'The suit core these legs wear: its checks', columns: ['Result', 'Reading'], rows: d.core.checks.map(c => ({ label: c.label, cells: [text(c.pass ? 'Pass' : 'Fail'), text(`${c.text} ${c.basis}`)] })) },
      ],
      why: [
        'Nothing is on the front of the thighs or the knees, where the hands push to stand up, and nothing is under the seat or the buttocks. The arms and the hands are free: the harness sits below the armpits.',
        'The hip frames and the knee frames ride beside the joints, hinged at them, so they bend with the legs and fit between a chair’s arms and under a table.',
        'There is no motor and no battery for power. The only battery is the monitor’s coin cell, which drives nothing.',
        sitsHookedOn
          ? `Sitting upright hooked on, the cords hang ${n(cordCount(d.cords) * d.pulls.seated)} on the shoulders and the straps press at most ${seatedKPa.toFixed(1)} kPa, within the ${ALL_DAY_KPA} kPa a band round the waist is tolerated at all day (Lee et al. 2020). The wearer sits upright hooked on as long as they like, with no tab to pull first.${tableOver ? ` Leaning to a table, the cords pull ${n(cordCount(d.cords) * d.pulls.table)} on the shoulders and the straps press up to ${tableKPa.toFixed(1)} kPa, over that figure and not fitted to it, so the wearer pulls the tabs before leaning to a table.` : ''}`
          : `Sitting upright hooked on, the cords hang ${n(cordCount(d.cords) * d.pulls.seated)} on the shoulders and the straps press up to ${seatedKPa.toFixed(1)} kPa, over the ${ALL_DAY_KPA} kPa a band round the waist is tolerated at all day (Lee et al. 2020). No study found gives how long a strap is tolerated between that and the ${PRESSURE_KPA} kPa where discomfort starts, so the wearer sits hooked on only to stand up, and pulls the tabs to sit a while.`,
      ],
    };
    case 'cords': return {
      decided: [
        { label: 'Lever behind the low back', value: mm(levers.lumbar * 1000) },
        { label: 'Lever behind the hip', value: mm(levers.hip * 1000) },
        { label: 'Lever in front of the knee', value: mm(levers.knee * 1000) },
        { label: 'Slack in Rise', value: text(cm(cords.slack)) },
        { label: 'Band in Rise', value: text(`${d.band.tubes} latex tubes side by side, ${Math.round(d.band.restMm)} mm at rest, ${Math.round(cords.stiffness)} N/m`) },
        ...(cords.second && d.band.second ? [{ label: 'Second band in Rise', value: text(`${d.band.second.tubes} latex tubes, ${Math.round(d.band.second.restMm)} mm at rest, ${Math.round(cords.second.stiffness)} N/m, taut from ${cm(cords.second.slack)}: seated upright`) }] : []),
        { label: 'Band in Steady', value: text(`${d.band.steadyTubes} latex tubes, ${Math.round(d.band.steadyRestMm)} mm at rest, ${Math.round(cords.steadyStiffness)} N/m, with ${cm(cords.steadySlack)} slack`) },
        { label: 'Rope', value: text(`${d.rope.item.name}, ${Math.round(d.rope.lengthMm)} mm each`) },
        { label: 'Breakaway links', value: text(`At the harness ${n(cords.breakN)}, at the shank cuff ${n(cords.steadyBreakN)}`) },
      ],
      tables: [{
        caption: 'Each cord’s path, longer than standing, and its pull in Rise',
        columns: ['Longer by', 'Pull'],
        rows: [
          { label: 'Walking, the deepest step', cells: [text(cm(d.lengths.walking)), text(n(d.pulls.walking))] },
          { label: 'Sitting back, the legs stretched out', cells: [text(cm(d.lengths.lounge)), text(n(d.pulls.lounge))] },
          { label: 'Sitting upright, the feet drawn back', cells: [text(cm(d.lengths.seated)), text(n(d.pulls.seated))] },
          { label: 'Leaning to a table', cells: [text(cm(d.lengths.table)), text(n(d.pulls.table))] },
          { label: 'The deepest lean standing up or sitting down', cells: [text(cm(d.lengths.peak)), text(n(d.pulls.peak))] },
        ],
      }],
      why: [
        'Each cord runs from the harness down the back panel, round the hip frame’s arc behind the hip, down the outside of the thigh and round the knee frame’s arc in front of the knee, to the shank cuff. Leaning forward and bending the hips and knees lengthens its path; lifting the chest and straightening shortens it.',
        'Past its slack the band stretches as the wearer leans and bends, storing the energy of the lean, and gives most of it back as they lift the chest and straighten. The pull comes from the wearer’s own movement, not from a motor.',
        `The slack is ${cm(cords.slack - d.lengths.walking)} longer than the deepest step of walking lengthens the path (the hip at ${deg(WALK.hip)}, the knee at ${deg(WALK.knee)} together), so walking leaves the cords loose.`,
        cords.second
          ? `One band stiff enough to pull ${n(PULL_CAP_N)} at the deepest lean would press the straps past the ${ALL_DAY_KPA} kPa worn all day seated upright. So the band from the slack is softer, pulling only ${n(d.pulls.seated)} seated upright, and a second band beside it, on a tether as long as the path seated upright, takes up as the wearer leans: together they pull ${n(PULL_CAP_N)} at the deepest lean, nine tenths of the harness link’s ${n(cords.breakN)}.`
          : `The band is as stiff as pulls ${n(PULL_CAP_N)} at the deepest lean of standing up or sitting down, nine tenths of the harness link’s ${n(cords.breakN)}.`,
        ...(cords.second ? ['At the first fitting the clinician shortens each second band’s tether, the wearer seated upright with the feet drawn back, until it is just taut, and marks it.'] : []),
        sitsHookedOn
          ? `Sitting upright, each cord pulls ${n(d.pulls.seated)}, so the wearer sits upright hooked on as long as they like. Sitting back with the legs stretched out leaves the cords loose to hook on.`
          : `Sitting upright, each cord pulls ${n(d.pulls.seated)}. To sit a long while, the wearer pulls the tabs and hooks back on before standing; sitting back with the legs stretched out leaves the cords loose to hook on.`,
      ],
    };
    case 'technique': {
      const ph = phasesOf(d), t = d.technique, usual = d.study.find(x => x.technique.id === 'usual')!;
      return {
        decided: [
          { label: 'Feet', value: text(`Drawn back until the shanks lean ${deg(t.shankTilt)} forward`) },
          { label: 'Lean by the time the hips leave the seat', value: text(deg(t.lean)) },
          { label: 'Taking', value: text(`${t.duration} s`) },
          { label: 'Most pull', value: text(`${n(ph.mostN)}, ${Math.round((ph.mostS - ph.seatOffS) * 1000)} ms after the hips leave the seat`) },
          { label: 'Low back', value: text(`The cords carry ${pct(d.back.share)} of its ${nm(d.back.peakNm)} at its most`) },
        ],
        tables: [
          {
            caption: 'The techniques tried: the most of their strength the wearer uses standing up',
            columns: ['Weight over the feet', 'Knee, without', 'Hip, without', 'Knee, with', 'Hip, with'],
            rows: d.study.map(x => ({ label: x.technique.id === 'usual' ? 'The usual way' : `Feet ${deg(x.technique.shankTilt)}, lean ${deg(x.technique.lean)}${x.technique.id === t.id ? ' (chosen)' : ''}`, cells: [text(x.balanced ? 'Yes' : 'No'), text(pct(x.bare.knee)), text(pct(x.bare.hip)), text(pct(x.suit.knee)), text(pct(x.suit.hip))] })),
          },
          {
            caption: 'The phases of standing up, the muscles that lead each, and the cords',
            columns: ['Muscles', 'The cords'],
            rows: PHASES.map((p, i) => ({ label: p.phase, cells: [text(p.muscles), text([
              `Stretch as the trunk leans, to ${n(ph.offN)} as the hips leave the seat.`,
              `Pull most, ${n(ph.mostN)}, just after: when the knees and hips work hardest.`,
              `Give their stretch back as the chest lifts; loose ${(ph.looseS - ph.seatOffS).toFixed(1)} s after the hips leave the seat.`,
              'Loose in Rise, so the wearer can walk; held short in Steady, to stand still.',
            ][i]!)] })),
          },
          {
            caption: 'The most of their own strength the wearer uses, with the technique',
            columns: ['Knee', 'Hip', 'Low back'],
            rows: [
              { label: 'Standing up, without the suit', cells: [text(pct(efforts.technique.knee)), text(pct(efforts.technique.hip)), text('')] },
              { label: 'Standing up, with it', cells: [text(pct(efforts.today.knee)), text(pct(efforts.today.hip)), text(pct(efforts.today.back))] },
              { label: 'Sitting down, with it', cells: [text(pct(efforts.sit.knee)), text(pct(efforts.sit.hip)), text('')] },
            ],
          },
        ],
        why: [
          'The wearer draws the feet back, leans the chest forward over the knees, and lifts the chest as the hips leave the seat. Feet drawn back bring the body over the feet sooner and lower what the hips must give (Janssen et al. 2002); leaning further moves load from the knees to the hips (Yoshioka et al. 2007), and a slower rise lowers both peaks a little (Yoshioka et al. 2009).',
          `Of the techniques tried, this one leaves the most strength in hand at whichever of the knee and the hip works harder, the weight staying over the feet once the hips are off the seat. The usual way, unhelped, would take ${pct(usual.bare.knee)} at the knee and ${pct(usual.bare.hip)} at the hip.`,
          'The cords add to the wearer’s own muscles in their natural order: they stretch while the shin and back muscles lean the body forward, and pull most when the thighs, buttocks and back take the weight. Lifting the chest stays the wearer’s own work, which keeps the core and the back in use.',
          `To sit down the wearer leans the chest ${deg(SIT_LEAN)} forward, then bends the knees: the rise backwards, a little slower (Kerr et al. 1997). The thighs work lengthening, braking the body, and the cords take some of that load as they stretch. Leaning first lets the monitor tell sitting down from a knee giving way.`,
        ],
      };
    }
    case 'stability': return {
      decided: [
        { label: 'Steady', value: text(`Each slide clamps its rope at the belt: the short band pulls from ${deg(cords.steadySlack / (levers.knee + levers.hip / 2))} of knee bend`) },
        { label: 'A knee giving way, in Steady', value: text(`Bends to ${deg(d.buckle.steady.deepest)} and straightens`) },
        { label: 'In Rise', value: text(d.buckle.rise.dropped ? 'Not caught: the cords are loose standing' : deg(d.buckle.rise.deepest)) },
        { label: 'Without the suit', value: text(d.buckle.none.dropped ? 'The wearer drops' : deg(d.buckle.none.deepest)) },
      ],
      tables: [{
        caption: 'Going back to the seat from part way up: the most of their strength the wearer uses',
        columns: ['Knee', 'Hip'],
        rows: [
          { label: 'With the cords kept on', cells: [text(pct(efforts.keptOn.knee)), text(pct(efforts.keptOn.hip))] },
          { label: 'With both tabs pulled', cells: [text(pct(efforts.letGo.knee)), text(pct(efforts.letGo.hip))] },
        ],
      }],
      why: [
        `Standing still, the wearer moves each slide to Steady. A knee giving way is simulated as the knee’s muscles giving nothing for ${GIVE_WAY_S} s; the short band catches it as it bends.`,
        'Before walking, the slides go back to Rise: in Steady the first step would pull the shank links open.',
        'Part way up, the wearer who cannot go on sits back with the cords on: they take the weight as the body goes back down. The tabs are for a cord doing harm, not for sitting back.',
        'In a fall the cords neither hold nor push: the body tips whole at the ankles, which bends no joint, so they stay as loose as they were. The monitor calls the overseer.',
        `Reaching to the floor seated stretches the cords past their limit; the links open first, at ${n(cords.breakN)}, and the monitor says so.`,
      ],
    };
    case 'training': return {
      decided: [
        { label: 'Training adds', value: text(`${pct(TRAINING_GAIN.knee)} at the knee and ${pct(TRAINING_GAIN.hip)} at the hip`) },
        { label: 'Standing up after training, no suit', value: text(`${pct(efforts.weaned.knee)} at the knee, ${pct(efforts.weaned.hip)} at the hip`) },
      ],
      tables: [{
        caption: 'After training: the most of their strength the wearer uses standing up, with each band grade',
        columns: ['Knee', 'Hip', 'Within a healthy older adult’s'],
        rows: [
          ...d.grades.map(g => ({ label: gradeLabel(g.share), cells: [text(pct(g.knee)), text(pct(g.hip)), text(g.within ? 'Yes' : 'No')] })),
          { label: 'No suit', cells: [text(pct(efforts.weaned.knee)), text(pct(efforts.weaned.hip)), text(efforts.weaned.knee <= RISE_TARGET.knee && efforts.weaned.hip <= RISE_TARGET.hip ? 'Yes' : 'No')] },
        ],
      }],
      why: [
        `The training is the resistance training older adults gain from (Peterson et al. 2010), and practising the technique with the suit on: eight weeks of practice change how older adults stand up (Schot et al. 2003).`,
        `A healthy older adult uses ${pct(RISE_TARGET.knee)} of their knee strength and ${pct(RISE_TARGET.hip)} of their hip strength to stand up (Samuel et al. 2013). The clinician steps the wearer down to a lighter band while they stay within it.`,
      ],
    };
    case 'stairs': {
      const st = stairsOf(d), [up, down] = st.ways, weak = d.weak, kg = wearer.massKg;
      const perKg = (value: number) => value.toFixed(2);
      const side = (i: Leg) => i === 0 ? 'left' : 'right';
      const shares = (run: Run) => [peakEffort(run, 'knee', 0), peakEffort(run, 'knee', 1), peakEffort(run, 'hip', 0), peakEffort(run, 'hip', 1)].map(x => text(pct(x)));
      const muscles = (run: Run) => (['knee', 'hip'] as const).flatMap(j => LEGS.map(i => text(perKg(Math.max(...run.frames.map(f => f.sample.legs[i][`${j}Moment`] - f.assist[j][i])) / kg))));
      const shifted = { knee: peakEffort(weak.shifted, 'knee', 0), right: peakEffort(weak.shifted, 'knee', 1) };
      const hardest = Math.max(peakEffort(weak.shifted, 'knee'), peakEffort(weak.shifted, 'hip'));
      const knee = d.strength.knee[0] / kg;
      return {
        decided: [
          { label: 'The stair', value: text(`${STAIR.rises} rises of ${Math.round(STAIR.rise * 1000)} mm, ${Math.round(STAIR.going * 1000)} mm deep, no handrail: the stair Hood (2012) measured older adults on`) },
          { label: 'The pace', value: text(`A stride every ${PACE.up.cycle} s going up and ${PACE.down.cycle} s going down, as those older adults went`) },
          { label: 'The cords on the stairs', value: text(`At most ${n(Math.max(up!.down.pull, down!.down.pull))} with the foot down, and ${n(Math.max(up!.air.pull, down!.air.pull))} with it in the air`) },
          { label: 'The left knee weaker, standing up', value: text(`${pct(shifted.knee)} of the left knee’s strength and ${pct(shifted.right)} of the right’s, with ${pct(weak.share)} of the weight on the left foot`) },
        ],
        tables: [
          {
            caption: 'Each leg’s most moment on the stairs without the suit, N·m a kilogram, beside older adults’ on the same stair (Hood 2012)',
            columns: ['Knee', 'Hip', 'Ankle'],
            rows: st.ways.flatMap(w => [
              ...LEGS.map(i => ({ label: `Going ${w.way}, the ${side(i)} leg`, cells: [text(perKg(w.bare.knee[i])), text(perKg(w.bare.hip[i])), text(perKg(w.bare.ankle[i]))] })),
              { label: `Going ${w.way}, older adults`, cells: [text(perKg(w.measured.knee)), text(perKg(w.measured.hip)), text(perKg(w.measured.ankle))] },
            ]),
          },
          {
            caption: 'Each cord on the stairs: helping its leg with the foot down, holding it back with the foot in the air',
            columns: ['Foot down, most pull', 'Help at the knee', 'Foot in the air, most pull', 'Holding back the hip'],
            rows: st.ways.map(w => ({ label: `Going ${w.way}`, cells: [text(n(w.down.pull)), text(nm(w.down.knee)), text(n(w.air.pull)), text(nm(w.air.hip))] })),
          },
          {
            caption: `With the left knee at ${pct(WEAK_KNEE.strength)} of the right’s strength: the most of each joint’s strength used standing up with the suit`,
            columns: ['Left knee', 'Right knee', 'Left hip', 'Right hip'],
            rows: [
              { label: 'The weight even on both feet', cells: shares(weak.even) },
              { label: `${pct(weak.share)} of the weight on the left foot`, cells: shares(weak.shifted) },
            ],
          },
          {
            caption: 'With the left knee weaker, both feet to each step: each leg’s most moment of its own muscles with the suit, N·m a kilogram',
            columns: ['Left knee', 'Right knee', 'Left hip', 'Right hip'],
            rows: (['up', 'down'] as Way[]).map(way => ({ label: `Going ${way}, the ${side(weak.stairs[way].lead)} leg first`, cells: muscles(weak.stairs[way].run) })),
          },
        ],
        why: [
          'Each leg is worked on its own, from its own share of the floor’s push through its own foot, shank and thigh. On the stairs the leg that stands carries the body while the other swings, so the two legs’ moments differ at each moment.',
          `The model’s moments run ${st.ratios.least.toFixed(1)} to ${st.ratios.most.toFixed(1)} times older adults’ on the same stair. Its body is lower than a person’s as each foot lands, so the knee that takes the weight bends further. The stairs are shown by each leg’s moments, not judged by the share of strength they use.`,
          `Going up this stair, older adults’ knees make ${pct(STAIR_MOMENTS.up.knee / knee)} of this wearer’s knee strength (Hood 2012).`,
          `The cords are loose for walking, and a step bends the legs only a little past it. They pull most on the swinging leg, whose hip and knee bend furthest: up to ${n(Math.max(up!.air.pull, down!.air.pull))}, holding back its hip by ${nm(Math.max(up!.air.hip, down!.air.hip))}. With the foot down they help the knee at most ${nm(Math.max(up!.down.knee, down!.down.knee))}.`,
          `A wearer whose left knee has ${pct(WEAK_KNEE.strength)} of the right’s strength puts less weight on the left foot standing up, as people do a month after a knee replacement (Christiansen et al. 2013). That lowers the left knee’s share of its strength from ${pct(peakEffort(weak.even, 'knee', 0))} to ${pct(shifted.knee)} and raises the right’s.`,
          hardest > 1
            ? `Even so, the joint that works hardest needs ${pct(hardest)} of its strength: this fitting does not let such a wearer stand up by themselves.`
            : `With that, every joint stays within its strength: ${pct(hardest)} at the hardest-working.`,
          'On the stairs the wearer goes both feet to each step, up with the stronger leg first and down with the weaker first, so the stronger leg lifts and lowers the body (Merck Manual Professional Version).',
        ],
      };
    }
    case 'controls': return {
      decided: [{ label: 'The wearer’s controls', value: text('A Rise–Steady slide and a pull-tab beside each hip; nothing else to press') }],
      tables: [
        { caption: 'Who sees and does what', columns: ['Sees', 'May', 'May not'], rows: ROLES.map(r => ({ label: r.role, cells: [text(r.sees), text(r.may), text(r.not)] })) },
        { caption: 'Each fault, drilled on the simulated wearer', columns: ['Done or put wrong', 'The monitor', 'Repair'], rows: d.drills.map(x => ({ label: x.label, cells: [text(x.injected), text(x.alert && x.raisedS !== null ? `${x.run.alerts.find(a => a.id === x.alert)!.text} At ${x.raisedS.toFixed(2)} s.` : 'Nothing'), text(x.alert ? REPAIRS[x.alert].repair : '')] })) },
      ],
      why: [
        'The wearer controls the suit with their own hands and body: the slides and the tabs are beside the hips, where the hands rest seated and standing. Nothing needs power to work.',
        'The monitor on the harness reads each cord’s gauge, the motion units and the switches on the slides, tabs and links. It drives nothing; it tells the overseer’s tablet and buzzes, and the overseer goes to the wearer when it calls.',
        'After a fault only a technician’s sign-off clears it, once the self-check passes; the tablet keeps it until then.',
      ],
    };
    case 'donning': return {
      decided: [{ label: 'Time to put on', value: text(`About ${Math.round(DONNING.slice(0, -1).reduce((s, x) => s + x.minutes, 0))} minutes, seated`) }],
      tables: [
        { caption: 'Putting it on and taking it off', columns: ['Who', 'Seated', 'Minutes'], rows: DONNING.map(x => ({ label: x.step, cells: [text(x.who), text(x.seated ? 'Yes' : 'No'), text(x.minutes.toFixed(1))] })) },
        { caption: 'The self-check before each use', columns: ['Checks'], rows: SELF_CHECK.map((x, i) => ({ label: `${i + 1}`, cells: [text(x)] })) },
      ],
      why: [`Everything is done seated and in front of the body. The suit is sized by height (${SUIT_SIZES.map(s => s.name).join(', ')}); every strap closes over its own range of girth, and the clinician marks each strap’s place at the first fitting.`],
    };
    case 'summary': return { decided: [], tables: [], why: [] };
  }
}

/** What would make standing up pass for a suit on one leg: the strength each leg that falls short needs, and whether a cord on
 * the other leg as well would do it. A cord's help does not depend on the leg's strength, so a leg that falls short by a share
 * of its strength needs that share more; the technique is taken as it is, so the figure is about. */
export function oneLegAdvice(d: HipsDesign, both: HipsDesign | null): string {
  const names = ['left', 'right'] as const;
  const needs = LEGS.map(i => {
    const e = d.efforts.legs[i]!;
    return d.shares[i] * Math.max(e.today.knee, e.today.hip, e.sit.knee, e.sit.hip, e.kept.knee, e.kept.hip, e.trained.knee / RISE_TARGET.knee, e.trained.hip / RISE_TARGET.hip, e.trainedSit.knee / RISE_TARGET.knee, e.trainedSit.hip / RISE_TARGET.hip);
  });
  const short = LEGS.filter(i => needs[i]! > d.shares[i]! + 1e-9);
  const strength = short.map(i => `the ${names[i]} leg needs about ${pct(Math.ceil(needs[i]! * 100) / 100)} of a healthy older adult’s strength, not ${pct(d.shares[i]!)}`);
  const bothPasses = both ? LEGS.every(i => {
    const e = both.efforts.legs[i]!;
    return e.today.knee <= 1 && e.today.hip <= 1 && e.sit.knee <= 1 && e.sit.hip <= 1 && e.kept.knee <= 1 && e.kept.hip <= 1 && e.trained.knee <= RISE_TARGET.knee && e.trained.hip <= RISE_TARGET.hip && e.trainedSit.knee <= RISE_TARGET.knee && e.trainedSit.hip <= RISE_TARGET.hip;
  }) : null;
  const other = d.fitted[0] ? 'right' : 'left';
  const cord = bothPasses === null ? '' : bothPasses ? `a cord on the ${other} leg too would pass` : `even a cord on the ${other} leg too would not pass`;
  return `One cord gives too little help. What would pass: ${[...strength, cord].filter(Boolean).join('; or ')}.`;
}

/** Whether a Steady catch holds a knee giving way. */
const catches = (b: HipsDesign['buckle']['steady']) => !b.dropped && !b.opened && b.recovered && b.deepest <= CATCH_BEND + 1e-9;

function checksOf(d: HipsDesign): HipsCheck[] {
  const out: HipsCheck[] = [];
  const lone = cordCount(d.cords) === 1;
  // The same wearer with a cord on each leg, worked only when a check of a one-cord suit fails: it takes a few seconds.
  let both: HipsDesign | null = null;
  const withBoth = () => both ??= hipsDesign({ ...d.wearer, legs: 'both' });
  const other = d.fitted[0] ? 'right' : 'left';
  const advise = (kind: 'stand' | 'catch'): string => {
    if (kind === 'stand') return oneLegAdvice(d, withBoth());
    return `One cord cannot hold the knee. What would pass: ${catches(withBoth().buckle.steady) ? `a cord on the ${other} leg too would hold it` : `even a cord on the ${other} leg too would not hold it`}.`;
  };
  const add = (step: StepId, id: string, label: string, pass: boolean, textValue: string, basis: string, fix: string, oneLeg: false | 'stand' | 'catch' = false) => {
    out.push({ id, step, label, pass, text: textValue, basis, fix: pass ? null : lone && oneLeg ? `${advise(oneLeg)} ${fix}` : fix });
  };
  const { efforts, cords, levers, room } = d;

  add('body', 'size', 'A suit size fits', d.size !== null, d.size ? `Size ${d.size} fits ${d.wearer.heightMm} mm.` : `No size fits ${d.wearer.heightMm} mm.`,
    `The sizes are by height: ${SUIT_SIZES.map(s => `${s.name} ${s.heightMm[0]} to ${s.heightMm[1]} mm`).join(', ')}.`, 'A frame made to the wearer’s own hip-to-knee length.');

  for (const p of d.fitting.filter(x => x.pressureKPa !== null)) add('fitting', `pressure-${p.id}`, `${p.name}: pressure`, p.pressureKPa! <= PRESSURE_KPA,
    `${p.pressureKPa!.toFixed(1)} kPa at ${n(p.forceN!)}, ${p.widthMm} mm wide.`, `Discomfort starts from about ${PRESSURE_KPA} kPa on the limbs (Kermavnar et al. 2018). The force is taken over half the girth.`, 'A wider strap.');
  for (const p of d.fitting.filter(x => x.seatedKPa !== null)) add('fitting', `seated-${p.id}`, `${p.name}: sitting hooked on`, p.seatedKPa! <= ALL_DAY_KPA,
    `${p.seatedKPa!.toFixed(1)} kPa at ${n(p.seatedN!)}, sitting upright with the cords hooked on; ${p.seatedKPa! <= ALL_DAY_KPA ? 'within' : 'over'} the ${ALL_DAY_KPA} kPa worn all day.`,
    `At most the ${ALL_DAY_KPA} kPa a band round the waist is tolerated at all day (Lee et al. 2020), so the wearer can sit upright hooked on as long as they like. Leaning to a table is not checked against it.`, 'A softer first band with a second band that takes up past seated upright, or a wider strap.');
  for (const p of d.fitting.filter(x => x.comfortN !== null)) add('fitting', `comfort-${p.id}`, `${p.name}: pull`, p.forceN! <= p.comfortN!,
    `${n(p.forceN!)} at most, against ${n(p.comfortN!)}.`, 'The pull people tolerated there, the mean less one standard deviation (Yandell et al. 2020). The breakaway links open below it.', 'A lower breakaway pull.');
  for (const p of d.fitting.filter(x => x.roomMm !== null && x.girthMm !== null)) add('fitting', `room-${p.id}`, `${p.name}: room`, p.widthMm! <= p.roomMm!,
    `${p.widthMm} mm wide where ${Math.round(p.roomMm!)} mm is free.`, 'A cuff may take at most 45% of its segment’s length, leaving room for the knee frame and the shoe.', 'A lower breakaway pull, so the cuff can be narrower.');
  add('fitting', 'seat', 'Nothing under the seat', levers.hip <= d.hipLeverLimit + 1e-9 && room.seatMm >= SEAT_CLEARANCE_MM - 1e-9,
    `Seated, the hip arc passes ${Math.round(room.seatMm)} mm over the seat.`, `At least ${SEAT_CLEARANCE_MM} mm, so the wearer never sits on a frame.`, 'A shorter hip arc.');
  add('fitting', 'table', 'Fits under a table', room.tableMm <= TABLE_KNEE_MM,
    `Seated, the knee arc’s top is ${Math.round(room.tableMm)} mm off the floor.`, `At most ${TABLE_KNEE_MM} mm, the knee clearance the ADA 2010 Standards (306.3.3) ask under a table.`, 'A shorter knee arc, or one that folds seated.');
  add('fitting', 'armrests', 'Fits between a chair’s arms', room.widthMm <= ARMREST_GAP_MM,
    `${Math.round(room.widthMm)} mm across the hip frames.`, `At most ${ARMREST_GAP_MM} mm, the least gap between fixed armrests the draft BSR/HFES 100-2026 (5.19.7) asks.`, 'Slimmer hip frames.');
  add('fitting', 'mass', 'Light', d.massKg <= MASS_LIMIT_KG, `${kg(d.massKg)}, with no motor and no battery for power.`,
    `At most ${MASS_LIMIT_KG} kg: under half the Myosuit’s 4.09 kg (Schmidt et al. 2017). A passive suit of bands and struts weighed 970 g (Kong et al. 2026).`, 'Lighter frames.');

  add('fitting', 'uneven-shoulder', 'The uneven pull on the shoulders',
    d.uneven.loadedN <= d.uneven.shoulderLimitN,
    d.uneven.unloadedN === 0 ? `The one cord’s ${n(d.uneven.loadedN)} all falls on one shoulder, none on the other, against ${n(d.uneven.shoulderLimitN)} for a shoulder.` : `Each shoulder carries ${n(d.uneven.loadedN)}, against ${n(d.uneven.shoulderLimitN)} for a shoulder.`,
    'Each cord hangs from its own shoulder, so a shoulder may carry at most half the shoulders’ comfort limit (Yandell et al. 2020) whether or not the other has a cord.', 'A lower breakaway pull.');
  add('fitting', 'uneven-belt', 'The uneven press on the belt', d.uneven.beltKPa <= PRESSURE_KPA,
    `${d.uneven.beltKPa.toFixed(1)} kPa from the ${n(d.uneven.beltN)} the loaded hip’s arc presses on the belt, over the quarter of the belt round that hip.`,
    `Under ${PRESSURE_KPA} kPa (Kermavnar et al. 2018). With one cord the belt takes that press on one side only, so it is sized for it, as wide as for two.`, 'A wider belt.');
  if (lone) add('technique', 'other-leg', 'The leg with no cord carries its own share', LEGS.every(i => d.fitted[i] || (d.efforts.legs[i]!.today.knee <= 1 && d.efforts.legs[i]!.today.hip <= 1 && d.efforts.legs[i]!.trained.knee <= RISE_TARGET.knee && d.efforts.legs[i]!.trained.hip <= RISE_TARGET.hip)),
    `The ${d.fitted[0] ? 'right' : 'left'} leg uses ${pct(Math.max(...LEGS.filter(i => !d.fitted[i]).map(i => d.efforts.legs[i]!.today.knee)))} of its knee strength and ${pct(Math.max(...LEGS.filter(i => !d.fitted[i]).map(i => d.efforts.legs[i]!.today.hip)))} of its hip strength standing up, with no help.`,
    `Within the strength it has today, and within ${pct(RISE_TARGET.knee)} and ${pct(RISE_TARGET.hip)} after training (Samuel et al. 2013; Peterson et al. 2010): nothing helps that leg but its own muscles.`, 'The leg’s own strength, or a cord on it.', 'stand');

  add('cords', 'walking', 'Walking leaves the cords loose', d.pulls.walking <= cords.tidyN + 1e-9,
    `The deepest step lengthens the path ${cm(d.lengths.walking)}, within the ${cm(cords.slack)} slack: the cords pull only their ${n(cords.tidyN)} take-up.`,
    `Older adults’ hip and knee at their most bent in walking, the knee two standard deviations over (Fukuchi et al. 2018).`, 'More slack.');
  add('cords', 'hook-on', 'Sitting back loosens the cords to hook on', d.lengths.lounge <= cords.slack + HOOK_ROOM_M,
    `Sitting back with the legs stretched out lengthens the path ${cm(d.lengths.lounge)}, within the slack and ${Math.round(HOOK_ROOM_M * 1000)} mm.`,
    'Hooking a cord on under pull takes more than hands can give.', 'More slack, or a lower hip arc.');
  add('cords', 'low-pull', 'A low pull', d.pulls.peak <= PULL_CAP_N + 1e-6,
    `${n(d.pulls.peak)} at most standing up and sitting down.`, `At most ${n(PULL_CAP_N)}, nine tenths of the harness link’s ${n(cords.breakN)}: half the shoulders’ comfort limit (Yandell et al. 2020), as each cord hangs from its own shoulder.`, 'A softer band.');
  add('cords', 'rope', 'The rope is strong enough', d.rope.factor >= CABLE_FACTOR,
    `${d.rope.item.designation}: ${n(d.rope.item.ratings[0]!.limit)}, ${d.rope.factor.toFixed(1)} times the harness link’s pull.`, `At least ${CABLE_FACTOR} times: twice the 5 ASME B30.9 asks of synthetic rope slings.`, 'A thicker rope.');

  const balanced = d.study.find(x => x.technique.id === d.technique.id)!.balanced;
  add('technique', 'balance', 'The weight stays over the feet', balanced,
    'From the moment the hips leave the seat, the floor’s push stays between the heel and the toes, with the suit and without.', 'Otherwise the wearer tips back onto the seat or forward.', 'Draw the feet further back, or lean less.');
  add('technique', 'stands', 'The wearer stands up by themselves', efforts.today.knee <= 1 && efforts.today.hip <= 1,
    `${pct(efforts.today.knee)} of their knee strength and ${pct(efforts.today.hip)} of their hip strength, from ${pct(efforts.usual.knee)} and ${pct(efforts.usual.hip)} the usual way without the suit.`,
    'Within the strength they have today, with the technique and the cords.', 'A stiffer band, a higher seat or more practice of the technique.', 'stand');
  add('technique', 'sits', 'The wearer sits down by themselves', efforts.sit.knee <= 1 && efforts.sit.hip <= 1,
    `${pct(efforts.sit.knee)} at the knee and ${pct(efforts.sit.hip)} at the hip.`, 'Within the strength they have today.', 'A stiffer band.', 'stand');
  const quiet = [...d.runs.rise.alerts, ...d.runs.sit.alerts];
  add('technique', 'no-false-alerts', 'Standing up and sitting down raise no alert', quiet.length === 0,
    quiet.length ? `It raised ${quiet.map(x => x.id).join(', ')}.` : 'The monitor stays quiet through both.', 'An overseer called for nothing learns to stop coming.', 'Change the monitor’s limits, or the taught way to sit.')
  add('technique', 'core', 'The back is helped and stays in use', efforts.today.back > 0 && efforts.today.back < 1,
    `The back’s own muscles carry ${pct(efforts.today.back)} of what standing up the usual way asks of them.`, 'The suit helps the back, never takes it over: lifting the chest stays the wearer’s work.', 'A shorter lever behind the low back.');

  add('stability', 'catch', 'Steady catches a knee giving way', catches(d.buckle.steady),
    `It bends to ${deg(d.buckle.steady.deepest)} and straightens, the link closed; without the suit ${d.buckle.none.dropped ? 'the wearer drops' : `it bends to ${deg(d.buckle.none.deepest)}`}.`,
    `A give-way of ${GIVE_WAY_S} s with no knee muscle at all, worked forward from the forces. Caught means held within ${deg(CATCH_BEND)}, about what a knee bends taking the weight at each step (Fukuchi et al. 2018).`, 'A stiffer Steady band.', 'catch');
  const sawGiveWay = (alerts: readonly Alert[]) => alerts.some(a => a.id === 'gave-way');
  const saw = { steady: sawGiveWay(d.buckle.alerts.steady), rise: sawGiveWay(d.buckle.alerts.rise) };
  add('stability', 'gave-way-alert', 'The monitor sees a knee give way, in Steady and in Rise', saw.steady && saw.rise,
    saw.steady && saw.rise ? 'It calls the overseer either way.' : `It saw nothing in ${saw.steady ? 'Rise' : saw.rise ? 'Steady' : 'Steady or Rise'}.`, 'The overseer should know, whether or not Steady caught it.', 'A lower bend or rate for the monitor’s give-way alert.');
  const footLength = d.standing.toe - d.standing.heel, margin = 0.2 * footLength;
  add('stability', 'stand-balance', 'Standing balance with the suit on', d.standing.com >= d.standing.heel + margin && d.standing.com <= d.standing.toe - margin,
    `The centre of mass stands ${Math.round((d.standing.com - d.standing.heel) * 1000)} mm in front of the heel, of a ${Math.round(footLength * 1000)} mm foot.`,
    'Over the middle three fifths of the foot, so the suit’s weight at the back does not tip the wearer.', 'Lighter parts at the back.');
  add('stability', 'sit-back', 'Back to the seat from part way up', efforts.keptOn.knee <= 1 && efforts.keptOn.hip <= 1,
    `With the cords on, ${pct(efforts.keptOn.knee)} at the knee and ${pct(efforts.keptOn.hip)} at the hip.`, 'Within the wearer’s strength, so they sit back, not drop.', 'A stiffer band.', 'stand');

  add('training', 'trained', 'After training, standing up as a healthy older adult does', efforts.trained.knee <= RISE_TARGET.knee && efforts.trained.hip <= RISE_TARGET.hip,
    `${pct(efforts.trained.knee)} at the knee and ${pct(efforts.trained.hip)} at the hip, with the band as fitted.`,
    `At most ${pct(RISE_TARGET.knee)} and ${pct(RISE_TARGET.hip)}, what healthy older adults use (Samuel et al. 2013), with what training adds (Peterson et al. 2010).`, 'A stiffer band, or longer training.', 'stand');
  add('training', 'trained-sit', 'After training, sitting down too', efforts.trainedSit.knee <= RISE_TARGET.knee && efforts.trainedSit.hip <= RISE_TARGET.hip,
    `${pct(efforts.trainedSit.knee)} at the knee and ${pct(efforts.trainedSit.hip)} at the hip.`, 'Held to the standing-up shares; people use less to sit down (Samuel et al. 2013).', 'A stiffer band.', 'stand');

  add('training', 'weaned', 'After training, standing up without the suit', efforts.weaned.knee <= 1 && efforts.weaned.hip <= 1,
    `${pct(efforts.weaned.knee)} at the knee and ${pct(efforts.weaned.hip)} at the hip, with the technique and no suit.`,
    'Within the strength they have after training, so the wearer can get up by themselves.', 'Longer training.');

  const quietRuns = [...stairRuns(d), ['standing up with the left knee weaker', d.weak.shifted] as [string, Run]].filter(([, run]) => run.alerts.length > 0);
  add('stairs', 'stairs-quiet', 'The stairs raise no alert', quietRuns.length === 0,
    quietRuns.length ? quietRuns.map(([name, run]) => `${name[0]!.toUpperCase()}${name.slice(1)} raised ${run.alerts.map(x => x.id).join(', ')}.`).join(' ') : 'The monitor stays quiet going up and down, and with the left knee weaker standing up and on the stairs.',
    'A knee bends fast at every step. An overseer called for nothing learns to stop coming.', 'Change the monitor’s give-way rule.');
  const stairPull = Math.max(...stairRuns(d).map(([, run]) => peakPull(run)));
  add('stairs', 'stairs-links', 'The links stay closed on the stairs', stairPull < cords.breakN,
    `${n(stairPull)} at most, under the harness link’s ${n(cords.breakN)}.`, 'A link that opened on a step would leave its cord loose for the rest of the stair.', 'More slack, or a softer band.');

  for (const x of d.drills) add('controls', `drill-${x.id}`, x.label, x.pass,
    `${x.injected} ${x.raisedS !== null ? `The monitor raised it at ${x.raisedS.toFixed(2)} s.` : 'The monitor raised nothing.'}`, x.expected, 'Change the monitor or the cords until the drill gives what is expected.');

  add('donning', 'seated', 'It goes on seated', DONNING.every(x => x.seated), 'Every step of putting it on and taking it off is done seated.',
    'A wearer who cannot stand unhelped cannot stand to put the suit on.', 'Change the step that needs standing.');
  return out;
}
