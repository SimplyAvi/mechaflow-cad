/* What a day of wearing the arm assist asks of it beyond lifting: washing its cuffs, its battery lasting the day, charging
 * overnight and flying, its weight on the shoulders and hips all day, no finger caught in its elbow, and splashed water
 * kept out. Each is a check worked from the design alone, with its figure, its limit's published source and a sentence on
 * why it matters to the wearer, or a limit stated where no maker's figure yet says whether the design meets it. The checks
 * of the worn body through its activities (one-handed buckles, a car seat, the motors' heat and noise at the ear, the
 * straps' pressure, taking it off in an emergency) are everyday.ts's.
 *
 * They are read beside the standard's result, as the everyday step's are: several fail by today's design, so none counts
 * toward the standard's pass or fail or its design code until each is settled, and the export lists them beside the
 * result. See docs/arm-assist-standard.md, "Day to day". */
import { FULL_BEND_DEG, SOURCES as ACTIVITY_SOURCES } from '../../body/activities';
import { isLink, layoutOf, standInOf } from '../../layout/geometry';
import { itemById } from '../../library/catalog';
import type { AssemblyDocument } from '../../precision/documents';
import { CUFF_MATERIALS, linerChoiceNames, type CuffSettings } from '../cuff';
import { HOLD_UP, holdUpOf, itemOfInstance } from './faults';
import { guardOf, TUBES, type MachineIds } from './machine';
import type { ArmCheck, ArmLimit, ExportPart } from './standard';
import { BATTERY_ITEM, CONTROLLER_ITEM, STOP_ITEM, coreKg, coreParts, type CorePart } from '../../suit/core';

/** The figures a day is held to, each with the source it is from; DAY_SOURCES cites each source in full. */
export const DAY = {
  /** Hours a day an arm is active, the dominant arm: Bailey and Lang 2013. The motors are taken to hold through all of it. */
  activeHours: 9.1,
  /** Hours of sleep an adult should have, the night the pack charges in: Watson et al. 2015. */
  sleepHours: 7,
  /** The most a lithium-ion battery may hold to be carried on a plane without the airline's approval, and the most with it, Wh. */
  flightWh: 100,
  approvalWh: 160,
  /** The longest the cells' maker's standard charge takes, h: it ends there or when the current has fallen to 90 mA. */
  chargeH: 1.5,
  /** The hottest a hand wash may be, °C: ISO 3758's hand-wash symbol. */
  washC: 40,
  /** Where printed TPU softens, °C: its heat deflection temperature at 0.455 MPa, UltiMaker's TPU 95A. */
  tpuSoftC: 50.3,
  /** The narrowest gap a finger is not crushed in, and the widest a fingertip cannot get into, mm: ISO 13854 and ISO 13857. */
  fingerMm: 25,
  fingertipMm: 4,
} as const;

/** A load carried on the back: the share of its weight the shoulders take with a hip belt, the most force a load may put
 * on the shoulders and on the lower back, and the pressure under a strap that starts to stop the blood under it, kPa. */
export const LOAD = { shoulderShare: 0.7, shoulderN: 145, lumbarN: 135, strapKpa: 5.6 } as const;
const GRAVITY = 9.81;
export const LOAD_SOURCES = {
  share: 'LaFiandra M, Harman E. The distribution of forces between the upper and lower back during load carriage. Medicine & Science in Sports & Exercise 36(3), 2004: with a hip belt, about 70% of a pack’s weight is borne at the shoulders and 30% at the lower back. https://doi.org/10.1249/01.MSS.0000117113.77904.46',
  limits: 'Wettenschwiler PD, Lorenzetti S, Stämpfli R, Rossi RM, Ferguson SJ, Annaheim S. Mechanical predictors of discomfort during load carriage. PLOS ONE 10(11), 2015, giving Bryant et al. (2001): at most 145 N on the shoulders and 135 N on the lower back, and an average 20 kPa at the shoulders uncomfortable for 90% of soldiers; and Sangeorzan et al.: 5.6 to 9.5 kPa enough to starve the tissue under it of blood. https://doi.org/10.1371/journal.pone.0142004',
} as const;

const DAY_SOURCES = {
  activeHours: 'Bailey RR, Lang CE. Upper-limb activity in adults: referent values using accelerometry. Journal of Rehabilitation Research and Development 50(9), 2013: over 25 hours worn, the dominant arm active 9.1 ± 1.9 h and the other 8.6 ± 2.0 h. https://pmc.ncbi.nlm.nih.gov/articles/PMC3905245/',
  sleepHours: 'Watson NF, Badr MS, Belenky G, et al. Recommended amount of sleep for a healthy adult: a joint consensus statement of the American Academy of Sleep Medicine and Sleep Research Society. Sleep 38(6), 2015: 7 or more hours a night. https://doi.org/10.5665/sleep.4716',
  flight: 'US Federal Aviation Administration. PackSafe: lithium batteries, and Airline passengers and batteries (2026): a lithium-ion battery of 100 Wh or less flies without asking, 101 to 160 Wh only with the airline’s approval, and over 160 Wh not at all; spares go in the cabin only. https://www.faa.gov/hazmat/packsafe/lithium-batteries. IATA. Passengers travelling with lithium batteries, revised for the 2026 regulations, Table 1: the same limits for a battery in a portable electronic or medical device. https://www.iata.org/contentassets/6fea26dd84d24b26a7a1fd5788561d6e/passengers_travelling_with_lithium_batteries.pdf',
  charge: 'Molicel. Cell specifications of INR-21700-P45B, version 0.2: the standard charge is 4.5 A to 4.2 V, then held at 4.2 V until 1.5 h or 90 mA; 9 A at most. https://www.kronium.cz/uploads/p45b-datasheet.pdf',
  washC: 'ISO 3758:2012, Textiles: care labelling code using symbols: the hand-wash symbol allows water at 40 °C at most. https://www.iso.org/standard/54013.html',
  liner: 'Össur. Cleaning and taking care of your liner and residual limb: wash a liner inside out in warm water with a mild, pH-neutral soap and rinse it well; a 40 °C machine wash is allowed but not daily; no softener or bleach. https://media.ossur.com/ossur-dam/image/upload/v1759231562/product-documents-global/Liners_Caring-and-Cleaning_Liner-Flyer_ENG_en_za.pdf',
  tpu: 'UltiMaker. TPU 95A technical data sheet, version 2.01, 2025: heat deflection temperature 50.3 °C at 0.455 MPa, on printed specimens. https://um-support-files.ultimaker.com/materials/2.85mm/tds/TPU-95A/TDS-TPU95A-V2.01-250915.pdf',
  splash: 'IEC 60529:1989+A1:1999+A2:2013, Degrees of protection provided by enclosures (IP code): the second numeral 4 for water splashed against the enclosure from any direction with no harmful effect. https://law.resource.org/pub/us/cfr/ibr/inc/iec/iec.60529.2013.pdf',
  finger: 'ISO 13854:2017, Safety of machinery: minimum gaps to avoid crushing of parts of the human body, Table 1: 25 mm for a finger. https://www.iso.org/standard/66459.html. ISO 13857:2019, Safety of machinery: safety distances to prevent hazard zones being reached, Table 4: a slot 4 mm wide or less keeps a fingertip out. https://www.iso.org/standard/69569.html',
} as const;

/** What the checks are worked from: the design as standard.ts has it so far. */
export interface DayInput {
  machine: AssemblyDocument;
  ids: MachineIds;
  /** Each cuff's settings, and the parts the export holds. */
  cuffs: { name: string; settings: CuffSettings }[];
  parts: readonly ExportPart[];
  /** The machine's mass as the mass budget weighs it, kg. */
  machineKg: number;
  /** The core worn with the machine, weighed; one arm module's on a person 1750 mm tall where the wearer's body is not at hand. */
  core?: readonly CorePart[];
}

const round = (value: number, digits = 1) => Number(value.toFixed(digits));
const list = (names: string[]): string => names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ');
/** A name inside a sentence: its words lower-cased but for those in capitals, such as TPU. */
const inSentence = (name: string) => name.replace(/\b([A-Z])([a-z])/g, (_, first: string, next: string) => first.toLowerCase() + next);

/* ---- The battery ---- */

/** The pack the drawing carries, and the energy it holds at the least capacity its cells' maker guarantees, Wh. */
function packOf(): { name: string; energyWh: number; leastWh: number; capacityAh: number; chargeA: number | null } {
  const item = itemById(BATTERY_ITEM)!, battery = item.battery!;
  const cell = itemById(BATTERY_ITEM.split('~')[1]!);
  // The cell's standard charge is its maker's "Up to … A" charge; the larger figure the library rates is the most it takes.
  const charge = cell?.facts.find(([label]) => label === 'Charge')?.[1].match(/Up to ([\d.]+) A/);
  return {
    name: item.name, energyWh: battery.energyWh, leastWh: battery.nominalV * battery.minCapacityAh, capacityAh: battery.capacityAh,
    chargeA: charge ? Number(charge[1]) * battery.parallel : null,
  };
}

/** What the arm assist draws through a day, Wh: the controller all the waking day, and both motors at their full current
 * through every hour the arm is active. Null where a motor's maker gives no phase resistance (faults.ts, HOLD_UP). */
export function dayDraw(design: { machine: AssemblyDocument; ids: MachineIds }): { motorW: number; controllerW: number; wakingH: number; activeH: number; needWh: number } | null {
  const holdUp = holdUpOf(design);
  if (!holdUp) return null;
  const motorW = holdUp.watts - HOLD_UP.controllerW, wakingH = 24 - DAY.sleepHours, activeH = DAY.activeHours;
  return { motorW, controllerW: HOLD_UP.controllerW, wakingH, activeH, needWh: HOLD_UP.controllerW * wakingH + motorW * activeH };
}

function batteryChecks(input: DayInput): ArmCheck[] {
  const pack = packOf(), draw = dayDraw(input);
  const motors = [input.ids.shoulderMotor, input.ids.elbowMotor].map(id => itemOfInstance(input.machine, id));
  // A motor's name up to its first comma, "RobStride RS03 actuator", so a sentence can hold it.
  const unknown = motors.filter(itemId => !itemId || !HOLD_UP.phaseOhm[itemId]).map(itemId => ((itemId && itemById(itemId)?.name) ?? 'motor').split(',')[0]!.trim());
  const unknownNames = [...new Set(unknown)];
  const lasts = draw ? (pack.leastWh - draw.controllerW * draw.wakingH) / draw.motorW : null;
  const day: ArmCheck = draw && lasts !== null ? {
    id: 'day-battery-day', step: 'motor', label: 'Lasts a day of use', pass: draw.needWh <= pack.leastWh,
    text: `A day takes ${round(draw.needWh)} Wh: the controller’s ${draw.controllerW} W through ${draw.wakingH} waking hours and the motors’ ${round(draw.motorW)} W through the ${draw.activeH} hours an arm is active. The pack holds ${round(pack.leastWh)} Wh at the least, enough for ${round(Math.max(0, lasts))} hours of an active arm.`,
    basis: `The motors draw both phases at their full rated current whenever the arm is active, as the hold-up bank is sized (faults.ts), and nothing while it hangs at rest; the controller ${draw.controllerW} W all the time it is worn. An arm is active ${DAY.activeHours} h a day: ${DAY_SOURCES.activeHours}. Waking hours are the day less ${DAY.sleepHours} h of sleep: ${DAY_SOURCES.sleepHours}`,
    fix: draw.needWh <= pack.leastWh ? null : `Carry ${Math.ceil(draw.needWh / pack.leastWh)} packs and change them through the day, or ease each driver’s current to what its joint needs at the moment: a day at full current takes ${round(draw.needWh / pack.leastWh, 1)} times what the pack holds.`,
    matters: 'An arm that runs flat before evening drops the help when the wearer still needs it, and lowers whatever it holds.',
  } : {
    id: 'day-battery-day', step: 'motor', label: 'Lasts a day of use', pass: false,
    text: `Not worked out: the maker of the ${list(unknownNames)} gives no winding resistance, so what ${unknown.length > 1 ? 'they draw' : 'it draws'} holding the arm is not known. The pack holds ${round(pack.leastWh)} Wh at the least.`,
    basis: `What each motor draws at its rated current, from its maker’s phase resistance, through the ${DAY.activeHours} hours a day an arm is active: ${DAY_SOURCES.activeHours}`,
    fix: `Ask the maker of the ${list(unknownNames)} for its rated current and winding resistance, so a day’s draw can be worked out.`,
    matters: 'An arm that runs flat before evening drops the help when the wearer still needs it, and lowers whatever it holds.',
  };
  const fullCurrentH = pack.chargeA ? pack.capacityAh / pack.chargeA : null, charges = DAY.chargeH <= DAY.sleepHours;
  const charge: ArmCheck = {
    id: 'day-battery-charge', step: 'motor', label: 'Charges overnight', pass: fullCurrentH !== null && charges,
    text: fullCurrentH === null ? 'Not worked out: the cells’ maker gives no standard charge.'
      : `At the cells’ standard ${round(pack.chargeA!)} A, the pack’s ${pack.capacityAh} Ah goes in at full current in ${round(fullCurrentH)} h, then tops up at 4.2 V a cell: full within ${DAY.chargeH} h, ${charges ? 'inside' : 'longer than'} a ${DAY.sleepHours} h night.`,
    basis: `The cells’ maker’s standard charge: ${DAY_SOURCES.charge}. A night’s sleep: ${DAY_SOURCES.sleepHours}`,
    fix: fullCurrentH !== null && charges ? null : 'Charge at a higher current the cells’ maker allows, or fit a pack that charges within a night.',
    matters: 'A pack that charges while the wearer sleeps is full each morning, so the arm is never put away for a day to charge.',
  };
  const flies = pack.energyWh <= DAY.flightWh;
  const flight: ArmCheck = {
    id: 'day-battery-flight', step: 'motor', label: 'Flies without asking the airline', pass: flies,
    text: `The pack holds ${round(pack.energyWh)} Wh, ${flies ? 'within' : 'over'} the ${DAY.flightWh} Wh a battery may hold to fly without the airline’s approval${!flies && pack.energyWh <= DAY.approvalWh ? `; up to ${DAY.approvalWh} Wh it flies only with it` : !flies ? `, and over the ${DAY.approvalWh} Wh that may fly at all` : ''}.`,
    basis: DAY_SOURCES.flight,
    fix: flies ? null : `Make the pack two of half as many cells in series, ${round(pack.energyWh / 2)} Wh each, joined in series on the back plate: each then flies without asking, and a spare goes in the cabin.`,
    matters: 'A wearer who needs the arm away from home must be able to take it on a plane, the pack in the cabin, without asking each airline first.',
  };
  return [day, charge, flight];
}

/* ---- Washing ---- */

/** Where each liner's material softens, °C, or null where no maker's figure was found. */
const LINER_SOFT_C: Readonly<Record<CuffSettings['liner'], number | null>> = { tpu: DAY.tpuSoftC, foam: null };

function washCheck(input: DayInput): ArmCheck {
  const liners = input.parts.filter(item => item.name.endsWith(' liner'));
  const separate = input.cuffs.every(cuff => liners.some(item => item.name.startsWith(cuff.name)));
  const kinds = [...new Set(input.cuffs.map(cuff => cuff.settings.liner))];
  const unknown = kinds.filter(kind => LINER_SOFT_C[kind] === null);
  const softest = Math.min(...kinds.map(kind => LINER_SOFT_C[kind] ?? Infinity));
  const below = !unknown.length && DAY.washC < softest;
  const vented = input.cuffs.filter(cuff => cuff.settings.ventMm > 0).map(cuff => cuff.name.toLowerCase());
  const linerNames = kinds.map(kind => inSentence(linerChoiceNames[kind]));
  const pass = separate && below;
  return {
    id: 'day-wash', step: 'cuffs', label: 'Liners come out and wash', pass,
    text: `${separate ? `Each cuff’s ${list(linerNames)} liner is a part of its own that lifts out of its shell` : 'A cuff has no liner of its own to take out'}, washed by hand at ${DAY.washC} °C at most${unknown.length ? `; no maker’s figure says where ${list(unknown.map(kind => inSentence(linerChoiceNames[kind])))} softens` : `, below the ${softest} °C at which ${list(linerNames)} softens`}. The shells are wiped. ${vented.length ? `The ${list(vented)} ha${vented.length === 1 ? 's' : 've'} vents.` : 'The shells have no vents, so sweat stays in the liner: wash it after each day’s wear and wear a second while it dries.'}`,
    basis: `How a liner worn on the skin is washed: ${DAY_SOURCES.liner}. The hand-wash limit: ${DAY_SOURCES.washC}. Where TPU softens: ${DAY_SOURCES.tpu}. The liners are the forearm cuff tool’s, printed as parts of their own (${CUFF_MATERIALS.tpu.name} or ${CUFF_MATERIALS.foam.name}).`,
    fix: pass ? null : !separate ? 'Make each cuff’s liner a part of its own that lifts out to wash.' : `Line the cuffs in ${inSentence(linerChoiceNames.tpu)}, which stays firm in a ${DAY.washC} °C wash.`,
    matters: 'A cuff is worn against the skin all day and gathers sweat; one whose lining cannot be washed sours and rubs the skin sore.',
  };
}

/* ---- The weight on the body ---- */

/** The core worn for one arm module on a person 1750 mm tall: what a design is weighed with when the wearer's own body is not at hand. */
const ARM_CORE = coreParts({ arms: ['left'], legs: [] }, { heightMm: 1750, chestGirthMm: 900, beltGirthMm: 900 });
/** What the harness carries, kg: the machine and the core, every part of it weighed (src/suit/core.ts). */
export function carriedBy(machineKg: number, core: readonly CorePart[] = ARM_CORE): { kg: number; added: { name: string; kg: number }[]; unweighed: string[] } {
  const added = core.map(part => ({ name: part.name.toLowerCase(), kg: part.grams / 1000 }));
  return { kg: machineKg + coreKg(core), added, unweighed: [] };
}

/** The device's weight and how a harness with a hip belt shares it between the shoulders and the hips, N. */
export function weightOn(carriedKg: number): { weightN: number; shouldersN: number; hipsN: number } {
  const weightN = carriedKg * GRAVITY;
  return { weightN, shouldersN: weightN * LOAD.shoulderShare, hipsN: weightN * (1 - LOAD.shoulderShare) };
}

function weightCheck(input: DayInput): ArmCheck {
  const carried = carriedBy(input.machineKg, input.core), on = weightOn(carried.kg), pass = on.shouldersN <= LOAD.shoulderN && on.hipsN <= LOAD.lumbarN;
  const what = [`the machine’s ${round(input.machineKg, 2)} kg, as the mass budget weighs it`, `the core’s ${round(carried.kg - input.machineKg, 2)} kg: ${list(carried.added.map(item => `the ${item.name}’s ${Math.round(item.kg * 1000)} g`))}`];
  const most = Math.min(LOAD.shoulderN / LOAD.shoulderShare, LOAD.lumbarN / (1 - LOAD.shoulderShare)) / GRAVITY;
  return {
    id: 'day-weight', step: 'mass', label: 'Weight on the shoulders and hips', pass,
    text: `The harness carries ${round(carried.kg, 2)} kg, ${list(what)}, ${round(on.weightN)} N: ${round(on.shouldersN)} N on the shoulders and ${round(on.hipsN)} N on the hips, ${pass ? 'under' : 'past'} the ${LOAD.shoulderN} N and ${LOAD.lumbarN} N a carried load may put on them.`,
    basis: `How a harness with a hip belt shares a load: ${LOAD_SOURCES.share}. The most on each: ${LOAD_SOURCES.limits}`,
    fix: pass ? null : `Bring the device under ${round(most, 1)} kg, the most whose shares stay within both limits.`,
    matters: 'The harness is worn all day; a load past what the shoulders and the lower back bear for a day aches by evening and wears the wearer out.',
  };
}

/* ---- The elbow hinge ---- */

/** Where the bars beside the arm close on each other at the elbow's fullest bend: the gap between their sides at a distance
 * along the forearm's bar from the hinge's axis is that distance times the sine of the angle between them, less the two
 * tubes' radii. A finger fits between them and is crushed where the gap is wider than a fingertip goes into and narrower
 * than a finger is safe in. Distances mm. */
export function hingeGap(upperMm: number, foreMm: number, bendDeg: number = FULL_BEND_DEG): { angleDeg: number; fromMm: number; toMm: number } {
  const angleDeg = 180 - bendDeg, s = Math.sin(angleDeg * Math.PI / 180), radii = (upperMm + foreMm) / 2;
  return { angleDeg, fromMm: (DAY.fingertipMm + radii) / s, toMm: (DAY.fingerMm + radii) / s };
}

function pinchCheck(input: DayInput): ArmCheck {
  const layout = layoutOf(input.machine);
  const outer = (id: string, fallback: number) => { const link = standInOf(layout, id); return (link && isLink(link) ? link.shape.hollow?.outerMm : undefined) ?? fallback; };
  const upperMm = outer(input.ids.upperLink, TUBES.upper.outerMm), foreMm = outer(input.ids.foreLink, TUBES.fore.outerMm);
  const gap = hingeGap(upperMm, foreMm);
  // The trap reaches no further than the shorter bar: the upper arm's to the shoulder, the forearm's through its cable
  // anchor to the palm hook.
  const at = (id: string) => layout.points.find(point => point.id === id)!.atMm;
  const span = (a: string, b: string) => Math.hypot(...at(a).map((value, i) => value - at(b)[i]!));
  const barMm = Math.min(span(input.ids.shoulder, input.ids.elbow), span(input.ids.elbow, input.ids.anchor) + span(input.ids.anchor, input.ids.hook));
  // To the micrometre first: sin 30° is a hair under a half in floating point, which would put a 97 mm guard at 98.
  const trapMm = Math.ceil(round(Math.min(gap.toMm, barMm), 3));
  const open = gap.fromMm >= barMm, guard = guardOf(input.machine, input.ids);
  const covered = !open && guard !== null && guard.reachMm >= trapMm && guard.gapMm <= DAY.fingertipMm;
  const trap = `Bent fully to ${FULL_BEND_DEG}°, the ${upperMm} mm and ${foreMm} mm bars close to ${gap.angleDeg}° apart: from ${Math.round(gap.fromMm)} to ${trapMm} mm out from the hinge the gap between them is wider than ${DAY.fingertipMm} mm and narrower than ${DAY.fingerMm} mm, so a finger there would be crushed.`;
  const text = open ? `Bent fully to ${FULL_BEND_DEG}°, the bars close to ${gap.angleDeg}° apart, and along their ${Math.round(barMm)} mm the gap between them stays under ${DAY.fingertipMm} mm, too narrow for a fingertip.`
    : !guard ? `${trap} Nothing covers it.`
    : `${trap} The elbow guard ${covered ? 'covers it' : 'covers only part of it'}: a plate on each bar reaching ${guard.reachMm} mm from the hinge, which between them fill the angle between the bars at every bend and pass each other ${guard.gapMm} mm apart.`;
  return {
    id: 'day-pinch', step: 'everyday', label: 'No finger caught at the elbow hinge', pass: open || covered, text,
    basis: `A gap a finger is not crushed in, ${DAY.fingerMm} mm, and one a fingertip cannot get into, ${DAY.fingertipMm} mm: ${DAY_SOURCES.finger}. The elbow bends to ${FULL_BEND_DEG}°: ${ACTIVITY_SOURCES.soucie}`,
    fix: open || covered ? null : `${guard ? 'Make the elbow guard reach' : 'Cover the hinge with a guard that reaches'} ${trapMm} mm along both bars and leave${guard ? '' : 's'} no opening wider than ${DAY.fingertipMm} mm between them.`,
    matters: 'The wearer’s other hand, a helper’s fingers or a child’s reach the elbow as it bends; the motor closes it with more force than a finger stands.',
  };
}

/* ---- Splashed water ---- */

/** The second figure of a maker's IP rating, the water it keeps out, or null where its facts give none. */
function waterRatingOf(itemId: string): { code: string; water: number } | null {
  for (const [, value] of itemById(itemId)?.facts ?? []) {
    const found = value.match(/\bIP([0-6X])([0-9X])\b/);
    if (found) return { code: found[0], water: found[2] === 'X' ? 0 : Number(found[2]) };
  }
  return null;
}

/** What the electrical parts must keep out: water splashed from any direction, IPX4. Stated, not checked, while their
 * makers give no rating. */
function splashLimit(input: DayInput): ArmLimit {
  const motors = [...new Set([input.ids.shoulderMotor, input.ids.elbowMotor].map(id => itemOfInstance(input.machine, id)).filter((id): id is string => !!id))];
  const parts = [{ name: 'motors', ids: motors }, { name: 'controller', ids: [CONTROLLER_ITEM] }, { name: 'battery pack', ids: [BATTERY_ITEM] }, { name: 'stop button', ids: [STOP_ITEM] }];
  const rated = parts.map(part => ({ name: part.name, ratings: part.ids.map(waterRatingOf) }));
  const unrated = rated.filter(part => part.ratings.some(rating => !rating)).map(part => `the ${part.name}`);
  const low = rated.flatMap(part => part.ratings.flatMap(rating => rating && rating.water < 4 ? [`the ${part.name} is rated ${rating.code}`] : []));
  const enough = rated.flatMap(part => part.ratings.every(rating => rating && rating.water >= 4) ? [`the ${part.name}’s ${part.ratings.map(rating => rating!.code).join(' and ')}`] : []);
  return {
    id: 'day-splash', step: 'motor', label: 'Keeps splashed water out',
    text: `The ${list(parts.map(part => part.name))} must each keep out water splashed from any direction, IPX4, or sit in a cover that does.${unrated.length ? ` Their makers give no rating for ${list(unrated)}, so each needs that cover.` : ''}${low.length ? ` ${list(low).replace(/^t/, 'T')}, under it.` : ''}${enough.length ? ` It is met by ${list(enough)}.` : ''}`,
    basis: DAY_SOURCES.splash,
    matters: 'Worn outdoors and at the sink, the device meets rain, sweat and splashes; a motor, a battery or a board that lets water in can fail or short while it holds the arm.',
  };
}

/** The day-to-day checks the design alone answers, in the order of the steps they belong to. */
export function dayChecks(input: DayInput): ArmCheck[] {
  return [washCheck(input), ...batteryChecks(input), weightCheck(input), pinchCheck(input)];
}

/** The limits stated beside them. */
export function dayLimits(input: DayInput): ArmLimit[] {
  return [splashLimit(input)];
}
