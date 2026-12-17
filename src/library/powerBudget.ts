/* The power budget of a rail, and the fuse on it against the wire it protects.
 *
 * A rail is what a library supply or DC-DC converter makes at its output pin. The budget walks the wiring from that pin, through any fuse, stop
 * or relay, to every part that takes power from it, and counts what each can draw:
 *
 *   - a servo or a brushed motor at its running current and, worst case, at stall (the library's figures);
 *   - a relay coil at its rated coil current;
 *   - a stepper driver and its motors from the POWER the windings take, not from their phase currents. A chopper driver switches the supply onto a
 *     winding for part of each cycle and holds the winding at its rated current, so the supply gives it far less than the sum of the phase currents.
 *     Two windings at the winding voltage and the rated current make `2 x V x I` of heat; an allowance (assumed, `STEPPER_ALLOWANCE`) covers the
 *     driver's own loss and the motor's mechanical output; dividing by the rail voltage gives what the rail gives, and it is never counted above
 *     the plain sum of the phase currents, which is shown beside it for comparison;
 *   - a converter at its output power over the lowest efficiency the maker gives, taken at the rail it hangs on.
 *
 * The worst case, with every load at its worst at once, is held against the source's published rating with a margin (`REQUIRED_MARGIN`). It is an
 * estimate from published ratings, not an electrical simulation: nothing here knows the duty cycle, the cable drops, the start-up inrush or the
 * derating of a supply with temperature. A load whose figures the library lacks makes the rail Not checked, never Pass.
 *
 * The fuse is held against the ampacity table of `data/wire-ratings.seed.json`: it must open at or below what the thinnest wire it protects may
 * carry, wires bundled in one cable derated as the table says. See docs/checks.md. */
import type { CheckFigure, CheckState } from '../checks/types';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin } from '../precision/documents';
import { cableRuns, netOf } from '../precision/wiring';
import { DEFAULT_INSULATION_C, bundleFactor, bundleNote, ratedGauges, ratingSource, wireRating } from '../precision/wireRatings';
import type { Units } from '../units/units';
import { items, ratingOf, type LibraryItem, type Rating } from './catalog';
import { motorsOf } from './driverCheck';
import { OUTPUT_PIN, outputVoltage, walkRail, type RailLoadPin } from './rail';
import { itemFor, type LibraryView } from './view';

/** What a stepper's supply gives beyond the heat in its windings: the driver's own loss and the motor's mechanical output. Assumed: the library holds neither. */
export const STEPPER_ALLOWANCE = 2;
/** How much of a source's rating is kept free: a load may use at most the rest. Published ratings are typical or at room temperature. */
export const REQUIRED_MARGIN = 0.2;
/** Rounding noise must not fail a load exactly at its limit. */
const EPSILON = 1e-9;

/** One part that takes power from a rail, and what it can draw. A current of null is one the library does not give. */
export interface Load {
  key: string;
  instance: AssemblyInstance;
  name: string;
  /** What it is, for the table: "stepper driver with Shoulder motor". */
  what: string;
  /** What it draws running, and at its worst. The worst is at least the typical. */
  typicalA: number | null;
  worstA: number | null;
  /** How the worst case was worked out, and what it is, for the note of its row. */
  note: string;
  /** The steps of its working, with its sources. */
  steps: string[];
  /** What the library does not give, so that the load cannot be counted. */
  missing: string[];
  /** A part of a kind the budget does not know how to count: what it draws, and what it passes the rail on to, are not known. */
  opaque?: true;
}

const stepNames = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** What the library says a pin is, in the maker's words. */
function noteOf(assembly: AssemblyDocument, instance: AssemblyInstance, pin: NetPin): string {
  const port = resolvePart(assembly, instance.reference).ports.find(item => item.id === pin.portId);
  const notes = port?.metadata.pinNotes;
  const note = Array.isArray(notes) && port ? notes[port.pins.indexOf(pin.pin)] : undefined;
  return typeof note === 'string' ? note : '';
}

/** The lowest efficiency the maker gives, as a share, from the library's "Efficiency" fact: "80% to 95%" gives 0.8, "89%" gives 0.89. */
export function lowestEfficiency(item: LibraryItem): number | null {
  const fact = item.facts.find(([name]) => /^efficiency/i.test(name));
  const numbers = fact ? [...fact[1].matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map(match => Number(match[1]) / 100) : [];
  return numbers.length ? Math.min(...numbers) : null;
}

/** What each part reads, written the way the other checks write a figure: its label, what it is and where it comes from. */
interface Context { assembly: AssemblyDocument; library: LibraryView; units: Units }
const amps = ({ units }: Context, value: number) => units.text('current', value, { digits: 3 });
const volts = ({ units }: Context, value: number) => units.text('voltage', value, { digits: 3 });
const watts = ({ units }: Context, value: number) => units.text('power', value, { digits: 3 });
const percent = (value: number) => `${Math.round(value * 100)} %`;
function cite({ library }: Context, id: string): string {
  const source = library.source(id);
  return source ? `${source.title} (${source.url}, read ${source.retrievedOn})` : `source ${id}`;
}
const citeRating = (context: Context, rating: Rating, shown: string) => `${rating.label}: ${shown}. ${context.units.prose(rating.basis)} Source: ${cite(context, rating.sourceId)}.`;

/** The winding voltage the library gives a stepper: what one winding takes at its rated current. */
export const windingVoltage = (item: LibraryItem): Rating | undefined =>
  item.ratings.find(rating => rating.quantity === 'voltageV' && rating.min === undefined && /winding/i.test(rating.label));

/** A source of a rail and the rail's voltage. */
export interface RailHead { instance: AssemblyInstance; item: LibraryItem; pin: NetPin; output: Rating | null }

/** The supply or converter that makes a rail: its output pin, when that pin is on a net. */
export function railHeads(assembly: AssemblyDocument, library: LibraryView): RailHead[] {
  return assembly.instances.flatMap((instance): RailHead[] => {
    const part = resolvePart(assembly, instance.reference);
    const item = itemFor(part, library);
    // A rail here is what a supply or a converter makes; the controller's 5 V logic rail is not budgeted.
    const name = item && (item.category === 'supply' || item.category === 'converter') ? OUTPUT_PIN[item.category] : undefined;
    if (!item || !name) return [];
    const port = part.ports.find(entry => entry.kind === 'electrical' && entry.pins.includes(name));
    if (!port) return [];
    const pin: NetPin = { instanceId: instance.id, portId: port.id, pin: name };
    return netOf(assembly, pin) ? [{ instance, item, pin, output: outputVoltage(item) }] : [];
  });
}

/** What one part that takes power from a rail can draw. `railV` is the rail's voltage, null where it is not known. */
function loadOf(context: Context, found: RailLoadPin, railV: number | null, depth: number): Load | null {
  const { assembly, library } = context;
  const { instance, item } = found;
  const base = { key: instance.id, instance, name: instance.name, typicalA: null, worstA: null, note: '', steps: [] as string[], missing: [] as string[] };
  const note = noteOf(assembly, instance, found.pin);
  const done = (what: string, typicalA: number | null, worstA: number | null, text: string, steps: string[], missing: string[] = []): Load =>
    ({ ...base, what, typicalA, worstA, note: text, steps, missing });

  if (item.category === 'driver' && /motor supply/i.test(note)) {
    const motors = motorsOf(assembly, instance, library);
    const missing: string[] = [];
    const steps: string[] = [];
    let total = 0;
    let plain = 0;
    if (!motors.length) missing.push(`${instance.name} is not wired to a motor, so what its supply gives it is not known`);
    if (railV === null) missing.push(`The rail ${instance.name} takes its motor supply from has no known voltage`);
    for (const motor of motors) {
      const rated = motor.rated;
      const winding = windingVoltage(motor.item);
      if (!rated) { missing.push(`The library gives no rated current per phase for ${motor.instance.name}`); continue; }
      if (!winding) { missing.push(`The library gives no winding voltage for ${motor.instance.name}, and without it what a chopper driver takes from its supply cannot be worked out from the phase current alone`); continue; }
      plain += 2 * rated.limit;
      steps.push(`${instance.name} with ${motor.instance.name}. ${citeRating(context, rated, amps(context, rated.limit))}`);
      steps.push(citeRating(context, winding, volts(context, winding.limit)));
      if (railV === null) continue;
      const heat = 2 * winding.limit * rated.limit;
      const supply = Math.min(STEPPER_ALLOWANCE * heat / railV, 2 * rated.limit);
      total += supply;
      steps.push(`Two windings at ${volts(context, winding.limit)} and ${amps(context, rated.limit)} make ${watts(context, heat)}. With an allowance of ${STEPPER_ALLOWANCE} for the driver's own loss and the motor's mechanical output (assumed: the library has neither), the rail gives ${watts(context, STEPPER_ALLOWANCE * heat)} over ${volts(context, railV)}, which is ${amps(context, supply)}${supply >= 2 * rated.limit - EPSILON ? ' (held to the two phase currents added)' : ''}. Adding the two phase currents instead would count ${amps(context, 2 * rated.limit)}.`);
    }
    const names = motors.map(motor => motor.instance.name);
    const what = `stepper driver${names.length ? ` with ${stepNames(names)}` : ''}`;
    if (missing.length) return done(what, null, null, '', steps, missing);
    return done(what, total, total, `windings at rated current, estimated; adding the phase currents would count ${amps(context, plain)}`, steps);
  }

  if (item.category === 'converter' && found.pin.pin === 'VIN') {
    const head = railHeads(assembly, library).find(entry => entry.instance.id === instance.id);
    const rail = head && depth < 4 ? railOf(context, head, depth + 1) : null;
    const efficiency = lowestEfficiency(item);
    const missing: string[] = [];
    if (!rail || (!rail.loads.length && !rail.missing.length)) missing.push(`${instance.name}'s output is not wired to anything that takes power`);
    else {
      if (!rail.volts) missing.push(`The library gives no output voltage for ${instance.name}`);
      if (rail.missing.length) missing.push(`What ${instance.name} feeds is not fully known: ${rail.missing.join('; ')}`);
    }
    if (efficiency === null) missing.push(`The library gives no efficiency for ${instance.name}`);
    if (railV === null) missing.push(`The rail ${instance.name} takes its input from has no known voltage`);
    if (missing.length || !rail || !rail.volts || efficiency === null || railV === null) return done('DC-DC converter', null, null, '', [], missing);
    const out = (watt: number) => watt / efficiency / railV;
    const typicalOut = rail.loads.reduce((sum, load) => sum + (load.typicalA ?? 0), 0) * rail.volts.limit;
    const worstOut = rail.loads.reduce((sum, load) => sum + (load.worstA ?? 0), 0) * rail.volts.limit;
    const fact = item.facts.find(([name]) => /^efficiency/i.test(name))!;
    return done('DC-DC converter', out(typicalOut), out(worstOut), `${watts(context, worstOut)} out at its lowest efficiency, ${percent(efficiency)}`, [
      `${instance.name} feeds ${rail.loads.map(load => load.name).join(', ')} at ${volts(context, rail.volts.limit)}: ${watts(context, typicalOut)} running and ${watts(context, worstOut)} at worst.`,
      `${fact[0]}: ${fact[1]}. The lowest, ${percent(efficiency)}, is used. Source: ${cite(context, item.sourceIds[0]!)}.`,
      `Input power over the rail's ${volts(context, railV)}: ${amps(context, out(typicalOut))} running, ${amps(context, out(worstOut))} at worst.`,
    ]);
  }

  if (item.category === 'relay' && /^coil/i.test(found.pin.pin)) {
    const coil = item.ratings.find(rating => rating.quantity === 'currentA' && /coil current/i.test(rating.label));
    if (!coil) return done('relay coil', null, null, '', [], [`The library gives no coil current for ${instance.name}`]);
    return done('relay coil', coil.limit, coil.limit, 'rated coil current', [`${instance.name}. ${citeRating(context, coil, amps(context, coil.limit))}`]);
  }

  if (item.category === 'motor') {
    const stall = ratingOf(item, 'currentA', 'stall') ?? ratingOf(item, 'currentA', 'peak');
    const running = ratingOf(item, 'currentA', 'continuous');
    const worst = stall ?? running;
    if (!worst) return done('motor or servo', null, null, '', [], [`The library gives no current for ${instance.name}`]);
    const steps = [running ? `${instance.name}. ${citeRating(context, running, amps(context, running.limit))}` : '', stall ? `${instance.name}. ${citeRating(context, stall, amps(context, stall.limit))} It is counted at stall, as if the servo were held, because that is what a jammed gripper asks.` : ''].filter(Boolean);
    return done('servo or motor', running?.limit ?? worst.limit, worst.limit, stall ? 'stall current' : 'rated current', steps);
  }

  return { ...done(item.name, null, null, '', [], [`The library gives no current for ${instance.name} on this rail`]), opaque: true };
}

/** A rail: its source, the loads on it and what the source is rated for. */
export interface Rail {
  head: RailHead;
  volts: Rating | null;
  ratedA: Rating | null;
  ratedW: Rating | null;
  loads: Load[];
  missing: string[];
}

/** Every load on the rail a source makes, with the figures the library gives for each. */
export function railOf(context: Context, head: RailHead, depth = 0): Rail {
  const { assembly, library } = context;
  const walk = walkRail(assembly, head.pin, library);
  const volts = head.output;
  const loads: Load[] = [];
  for (const found of walk.loads) {
    if (found.instance.id === head.instance.id) continue;
    const load = loadOf(context, found, volts?.limit ?? null, depth);
    // A part is one load however many of its pins the rail meets.
    if (load && !loads.some(entry => entry.key === load.key)) loads.push(load);
  }
  const missing = [...loads.flatMap(load => load.missing), ...[...new Set(walk.unknown.map(found => found.instance.name))].map(name => `${name} is not a library part, so what it draws from the rail is not known`)];
  return { head, volts, ratedA: ratingOf(head.item, 'currentA', 'continuous') ?? null, ratedW: ratingOf(head.item, 'powerW', 'continuous') ?? null, loads, missing };
}

export interface RailJudgement {
  state: CheckState;
  why: string;
  fix?: string;
  figures?: { caption: string; rows: CheckFigure[] };
  working: { source: string; steps: string[] };
  rail: Rail;
}

/** The library supplies and converters that give at least `needed` amps, for a fix. */
function carriers(context: Context, category: LibraryItem['category'], needed: number, volts: number | null, except: LibraryItem): string {
  const found = items.filter(item => item.category === category && item.itemId !== except.itemId).flatMap(item => {
    const rated = ratingOf(item, 'currentA', 'continuous');
    const out = outputVoltage(item);
    if (!rated || rated.limit < needed - EPSILON || (volts !== null && out && Math.abs(out.limit - volts) > 0.5)) return [];
    return [`${item.name}: ${amps(context, rated.limit)}`];
  });
  return found.length ? ` (${found.join('; ')})` : '';
}

const WORKING_SOURCE = 'Published ratings of the source and the loads; an estimate from the datasheets, not an electrical simulation';

export function judgeRail(assembly: AssemblyDocument, head: RailHead, context: { library: LibraryView; units: Units }): RailJudgement {
  const ctx: Context = { assembly, ...context };
  const rail = railOf(ctx, head);
  const { loads, ratedA, ratedW, volts } = rail;
  const name = head.instance.name;
  const rows: CheckFigure[] = [];
  const failed: string[] = [];
  const missing = [...rail.missing];
  const fixes: string[] = [];
  const known = (pick: (load: Load) => number | null) => loads.reduce((sum, load) => sum + (pick(load) ?? 0), 0);
  const typical = known(load => load.typicalA);
  const worst = known(load => load.worstA);
  const allowedA = ratedA ? ratedA.limit * (1 - REQUIRED_MARGIN) : null;
  const share = (value: number, limit: number | null) => limit && limit > 0 ? value / limit : Infinity;

  if (!volts) missing.push(`The library gives no output voltage for ${name}`);
  if (!ratedA) missing.push(`The library gives no rated output current for ${name}`);
  if (!loads.length && !rail.missing.length) missing.push(`Nothing that takes power is wired to ${name}'s ${head.pin.pin} output`);

  for (const load of loads) {
    if (load.worstA === null) continue;
    rows.push({
      name: load.name, takes: amps(ctx, load.worstA), limit: ratedA ? amps(ctx, ratedA.limit) : 'not given', share: share(load.worstA, ratedA?.limit ?? null),
      note: `${load.what}; ${load.note}${load.typicalA !== null && Math.abs(load.typicalA - load.worstA) > EPSILON ? `; ${amps(ctx, load.typicalA)} running` : ''}`,
      group: `Each load at its worst on ${name}${volts ? `, ${volts.limit} V` : ''}`,
    });
  }
  if (ratedA && loads.length) {
    const note = `${percent(1 - REQUIRED_MARGIN)} of the ${amps(ctx, ratedA.limit)} rating, so ${percent(REQUIRED_MARGIN)} is kept free`;
    rows.push({ name: `All together${missing.length ? ' (so far as the figures are known)' : ''}`, takes: amps(ctx, worst), limit: amps(ctx, allowedA!), share: share(worst, allowedA), note, group: 'The rail' });
    if (ratedW && volts) rows.push({ name: 'Power, all together', takes: watts(ctx, worst * volts.limit), limit: watts(ctx, ratedW.limit * (1 - REQUIRED_MARGIN)), share: share(worst * volts.limit, ratedW.limit * (1 - REQUIRED_MARGIN)), note: `${percent(1 - REQUIRED_MARGIN)} of the ${watts(ctx, ratedW.limit)} rating`, group: 'The rail' });
  }

  // Over the rating, or past the margin, even counting only the loads that are known.
  if (ratedA && worst > ratedA.limit + EPSILON) {
    failed.push(`${name} is rated ${amps(ctx, ratedA.limit)}${volts ? ` at ${volts.limit} V` : ''}, and the loads on it can draw ${amps(ctx, worst)} at worst (${stepNames(loads.filter(load => load.worstA).map(load => `${load.name} ${amps(ctx, load.worstA!)}`))}): ${amps(ctx, worst - ratedA.limit)} more than it gives.`);
  } else if (ratedA && allowedA !== null && worst > allowedA + EPSILON) {
    failed.push(`${name} is rated ${amps(ctx, ratedA.limit)}${volts ? ` at ${volts.limit} V` : ''}, and the loads on it can draw ${amps(ctx, worst)} at worst: inside the rating but leaving only ${amps(ctx, ratedA.limit - worst)} (${percent((ratedA.limit - worst) / ratedA.limit)}) free, and this check asks for ${percent(REQUIRED_MARGIN)}.`);
  } else if (ratedW && volts && worst * volts.limit > ratedW.limit * (1 - REQUIRED_MARGIN) + EPSILON) {
    failed.push(`${name} is rated ${watts(ctx, ratedW.limit)}, and the loads on it can draw ${watts(ctx, worst * volts.limit)} at worst, over the ${percent(1 - REQUIRED_MARGIN)} this check allows.`);
  }

  const steps = [
    `Method. Each load is counted at what it can draw from this rail, not at the current of its own parts. A chopper driver switches the supply onto a winding for part of each cycle, so a stepper driver takes far less from its supply than the sum of its phase currents: it is worked out from the power the windings take (two windings at the winding voltage and the rated current), an allowance of ${STEPPER_ALLOWANCE} for the driver's loss and the motor's output (assumed), and the rail voltage, and never counted above the phase currents added. A servo is counted at stall, and a converter at its output power over its lowest efficiency. The worst case has every load at its worst at once, and is held to ${percent(1 - REQUIRED_MARGIN)} of the source's rating.`,
    volts ? `Source: ${name}. ${citeRating(ctx, volts, volts.limit + ' V')}` : `Source: ${name}. The library gives no output voltage.`,
    ...ratedA ? [`${citeRating(ctx, ratedA, amps(ctx, ratedA.limit))}`] : [],
    ...ratedW ? [`${citeRating(ctx, ratedW, watts(ctx, ratedW.limit))}`] : [],
    ...loads.flatMap(load => load.steps),
    `Total: ${amps(ctx, typical)} running and ${amps(ctx, worst)} at worst${ratedA ? `, of ${amps(ctx, ratedA.limit)} rated, which leaves ${amps(ctx, ratedA.limit - worst)} (${percent((ratedA.limit - worst) / ratedA.limit)}) free` : ''}.`,
    'Not covered: how the rating falls with temperature (a supply\'s derating curve), start-up inrush, voltage drop in the wires, the controller\'s own 5 V logic rail, and how long a load stays at its worst. It is an estimate, not a simulation.',
  ];
  const result = (state: CheckState, why: string, fix?: string): RailJudgement => ({
    state, why, ...fix ? { fix } : {}, rail,
    ...rows.length ? { figures: { caption: `${name} against what is wired to it`, rows } } : {},
    working: { source: WORKING_SOURCE, steps },
  });

  if (failed.length) {
    if (ratedA && worst > allowedA! + EPSILON) fixes.push(`Choose ${head.item.category === 'converter' ? 'a converter' : 'a supply'} rated for at least ${amps(ctx, worst / (1 - REQUIRED_MARGIN))}${carriers(ctx, head.item.category, worst / (1 - REQUIRED_MARGIN), volts?.limit ?? null, head.item)}, or take a load off this rail (a second converter for the servo, a smaller servo).`);
    else fixes.push('Choose a source with a higher rating, or take a load off this rail.');
    return result('fail', failed.join(' '), fixes.join(' '));
  }
  if (missing.length) {
    return result('not-checked', `${[...new Set(missing)].join('. ')}. A rail is not passed while a figure is missing.`,
      'Wire every part that takes power from this rail in Wiring, and use library parts whose current the library gives.');
  }
  return result('pass', `${name}${volts ? ` at ${volts.limit} V` : ''}: the loads on it can draw ${amps(ctx, typical)} running and ${amps(ctx, worst)} at worst, of ${amps(ctx, ratedA!.limit)} rated, which keeps ${percent((ratedA!.limit - worst) / ratedA!.limit)} free (this check asks for ${percent(REQUIRED_MARGIN)}). An estimate from published ratings, not a simulation.`);
}

/* The fuse against the wire. */

/** The amps a wire of the net may carry, from the ampacity table, less the factor for the wires bundled with it in a cable. */
export interface WireAmpacity { netId: string; name: string; gaugeAwg: number; insulationC: number; ratedA: number | null; factor: number; allowedA: number | null; carrying: number; return: boolean }

export function wireAmpacities(assembly: AssemblyDocument, netIds: string[], returnIds: string[]): WireAmpacity[] {
  const runs = cableRuns(assembly);
  return [...new Set([...netIds, ...returnIds])].flatMap((id): WireAmpacity[] => {
    const net = assembly.nets.find(entry => entry.id === id);
    if (!net) return [];
    const insulationC = net.insulationC ?? DEFAULT_INSULATION_C;
    const ratedA = wireRating(net.gaugeAwg, insulationC);
    // The table is for no more than three wires carrying current in a cable; one with no current entered is taken to carry some.
    const carrying = Math.max(1, ...runs.filter(run => run.conductors.some(conductor => conductor.net.id === id))
      .map(run => run.conductors.filter(conductor => conductor.net.currentA === undefined || conductor.net.currentA > 0).length));
    const factor = bundleFactor(carrying);
    return [{ netId: id, name: net.name, gaugeAwg: net.gaugeAwg, insulationC, ratedA, factor, allowedA: ratedA === null ? null : ratedA * factor, carrying, return: returnIds.includes(id) && !netIds.includes(id) }];
  });
}

export interface FuseJudgement {
  state: CheckState;
  why: string;
  fix?: string;
  figures?: { caption: string; rows: CheckFigure[] };
  working: { source: string; steps: string[] };
  /** The wires the fuse protects. */
  wires: WireAmpacity[];
  /** The thinnest of them: the one that may carry least. */
  thinnest: WireAmpacity | null;
}

/** Whether a placed part is a fuse the library knows. */
export const isFuse = (assembly: AssemblyDocument, instance: AssemblyInstance, library: LibraryView): LibraryItem | null => {
  const item = itemFor(resolvePart(assembly, instance.reference), library);
  return item?.category === 'fuse' ? item : null;
};

export function judgeFuse(assembly: AssemblyDocument, instance: AssemblyInstance, context: { library: LibraryView; units: Units }): FuseJudgement | null {
  const { library } = context;
  const item = isFuse(assembly, instance, library);
  if (!item) return null;
  const ctx: Context = { assembly, ...context };
  const rating = ratingOf(item, 'currentA', 'continuous');
  const blades = resolvePart(assembly, instance.reference).ports.filter(port => port.kind === 'electrical')
    .flatMap(port => port.pins.filter(pin => /^blade/i.test(pin)).map((pin): NetPin => ({ instanceId: instance.id, portId: port.id, pin })));
  const sides = blades.map(pin => ({ pin, walk: walkRail(assembly, pin, library, instance.id) }));
  // A fuse nothing is wired to has nothing to say yet.
  if (!blades.some(pin => netOf(assembly, pin))) return null;
  const supplied = sides.filter(side => side.walk.sources.length > 0);
  const result = (state: CheckState, why: string, fix: string | undefined, wires: WireAmpacity[] = [], rows: CheckFigure[] = [], steps: string[] = []): FuseJudgement => {
    const thinnest = wires.filter(wire => wire.allowedA !== null).reduce<WireAmpacity | null>((least, wire) => !least || wire.allowedA! < least.allowedA! ? wire : least, null);
    return {
      state, why, ...fix ? { fix } : {}, wires, thinnest,
      ...rows.length ? { figures: { caption: `${instance.name} against the wires it protects`, rows } } : {},
      working: { source: `${ratingSource.publisher}'s published ampacity table; a rating against a rating, not a fault simulation`, steps },
    };
  };

  if (!rating) return result('not-checked', `The library gives no rated current for ${instance.name}. A fuse is not passed while its rating is missing.`, undefined);
  if (sides.length !== 2 || supplied.length !== 1) {
    return result('not-checked', `${instance.name} is not wired between a supply and what it feeds: ${supplied.length ? 'both blades lead to a supply' : 'neither blade leads to a supply or converter'}, directly or through a stop or relay. A fuse is not passed until the wire it protects is known.`,
      'Wire the supply to one blade and the loads to the other in Wiring.');
  }
  const source = supplied[0]!;
  const out = sides.find(side => side !== source)!;
  const head = source.walk.sources[0]!;
  const returnPin = ((): NetPin | null => {
    const from = assembly.instances.find(entry => entry.id === head.instanceId);
    const name = head.item.category === 'supply' ? '-V' : 'GND';
    const port = from && resolvePart(assembly, from.reference).ports.find(entry => entry.kind === 'electrical' && entry.pins.includes(name));
    return port ? { instanceId: head.instanceId, portId: port.id, pin: name } : null;
  })();
  const returnNet = returnPin ? netOf(assembly, returnPin) : null;
  const wires = wireAmpacities(assembly, out.walk.netIds, returnNet ? [returnNet.id] : []);
  const unrated = wires.filter(wire => wire.allowedA === null);
  const rated = wires.filter(wire => wire.allowedA !== null);
  const thinnestOf = (list: WireAmpacity[]) => list.reduce((least, wire) => wire.allowedA! < least.allowedA! ? wire : least);

  // What the fuse must also carry: the loads behind it, at their worst.
  const volts = head.output?.limit ?? null;
  const loads = out.walk.loads.filter(found => found.instance.id !== head.instanceId).map(found => loadOf(ctx, found, volts, 0)).filter((load): load is Load => !!load);
  const loadKnown = loads.length > 0 && !out.walk.unknown.length && loads.every(load => load.worstA !== null);
  const loadWorst = loads.reduce((sum, load) => sum + (load.worstA ?? 0), 0);

  const amp = (value: number) => amps(ctx, value);
  const rows: CheckFigure[] = rated.map(wire => ({
    name: `${wire.name} (${wire.gaugeAwg} AWG)`, takes: `${amp(rating.limit)} fuse`, limit: `${amp(wire.allowedA!)} allowed`, share: rating.limit / wire.allowedA!,
    note: `${wire.gaugeAwg} AWG at ${wire.insulationC} °C: ${amp(wire.ratedA!)} in the table${wire.factor < 1 ? `, times ${wire.factor} for ${wire.carrying} wires in the cable` : ''}${wire.return ? '; the return of the rail' : ''}`,
    group: 'The fuse must open at or below what each wire may carry',
  }));
  if (loadKnown) rows.push({ name: 'What it carries', takes: amp(loadWorst), limit: `${amp(rating.limit)} fuse`, share: loadWorst / rating.limit, note: `${stepNames(loads.map(load => load.name))} at worst, all at once`, group: 'And must carry what is behind it' });

  const steps = [
    `Method. A fuse protects a wire when it opens at or below the current the wire may carry. The fuse's rated current is held against the ampacity the table gives for each wire behind it, by gauge and insulation, less the factor the same page prints for wires bundled in one cable. ${bundleNote}`,
    `${instance.name}. ${citeRating(ctx, rating, amp(rating.limit))}`,
    `Wires behind the fuse: ${wires.map(wire => `${wire.name} (${wire.gaugeAwg} AWG, ${wire.insulationC} °C${wire.allowedA === null ? ', not in the table' : `, ${amp(wire.allowedA)} allowed`})`).join('; ')}. The wire from the supply to the fuse is protected by the supply's own limit, not by this fuse.`,
    `Ampacity: ${ratingSource.title}, ${ratingSource.publisher} (${ratingSource.url}, read ${ratingSource.retrieved}). ${ratingSource.basis}`,
    ...loadKnown ? [`What is behind it draws ${amp(loadWorst)} at worst: ${loads.map(load => `${load.name} ${amp(load.worstA!)}`).join(', ')}.`] : [],
    'Not covered: how fast the fuse opens (its time-current curve is not recorded, and a fuse carries its rating without opening for a long time), the air around the wire, and a fault in a wire downstream of a converter, which the converter limits.',
  ];

  const over = rated.filter(wire => rating.limit > wire.allowedA! + EPSILON);
  if (over.length || (loadKnown && loadWorst > rating.limit + EPSILON)) {
    const reasons = [
      ...over.map(wire => `${wire.name} is ${wire.gaugeAwg} AWG, and the table allows it ${amp(wire.allowedA!)}${wire.factor < 1 ? ` with ${wire.carrying} wires in its cable` : ''}, while ${instance.name} is rated ${amp(rating.limit)}: the wire can carry more than it is rated for before the fuse opens.`),
      ...loadKnown && loadWorst > rating.limit + EPSILON ? [`What is behind ${instance.name} can draw ${amp(loadWorst)} at worst, more than its ${amp(rating.limit)}: it would open in normal use.`] : [],
    ];
    const thin = thinnestOf(rated);
    const gauge = over.length ? ratedGauges.find(awg => { const rated0 = wireRating(awg, thin.insulationC); return rated0 !== null && rated0 * thin.factor >= rating.limit - EPSILON; }) : undefined;
    const fix = [
      ...over.length ? [`Use a fuse rated at most ${amp(thin.allowedA!)}, or a thicker wire${gauge ? ` (${gauge} AWG or thicker for ${thin.name})` : ''}.`] : [],
      ...loadKnown && loadWorst > rating.limit + EPSILON ? [`Use a fuse rated above ${amp(loadWorst)}.`] : [],
    ].join(' ');
    return result('fail', reasons.join(' '), fix, wires, rows, steps);
  }
  const strangers = [...new Set(out.walk.unknown.map(found => found.instance.name))];
  const opaque = [...new Set(loads.filter(load => load.opaque).map(load => load.name))];
  if (strangers.length || opaque.length) {
    const reasons = [
      ...strangers.length ? [`${stepNames(strangers)} ${strangers.length > 1 ? 'are not library parts' : 'is not a library part'}, so the wires beyond ${strangers.length > 1 ? 'them' : 'it'} and what ${strangers.length > 1 ? 'they draw' : 'it draws'} are not known.`] : [],
      ...opaque.length ? [`The library gives no current for ${stepNames(opaque)}, and the rail is not followed through ${opaque.length > 1 ? 'them' : 'it'}, so the wires beyond ${opaque.length > 1 ? 'them' : 'it'} are not known.`] : [],
    ];
    return result('not-checked', `${reasons.join(' ')} A fuse is not passed while a wire it protects is not known.`,
      [...strangers.length ? [`Choose a library part for ${stepNames(strangers)}.`] : [], ...opaque.length ? [`Wire ${stepNames(opaque)} off the fused rail.`] : [], 'Or check the wires beyond by hand.'].join(' '), wires, rows, steps);
  }
  if (unrated.length) {
    return result('not-checked', `${stepNames(unrated.map(wire => `${wire.name} is ${wire.gaugeAwg} AWG at ${wire.insulationC} °C, which the ampacity table has no rating for`))}. A fuse is not passed while a wire it protects has no rating.`,
      'Choose a gauge and insulation the ampacity table lists.', wires, rows, steps);
  }
  if (!rated.length) return result('not-checked', `No wire is known behind ${instance.name}.`, 'Wire the loads to the fuse in Wiring.', wires, rows, steps);
  const thin = thinnestOf(rated);
  return result('pass', `${instance.name} is rated ${amp(rating.limit)} and the thinnest wire behind it, ${thin.name} at ${thin.gaugeAwg} AWG, may carry ${amp(thin.allowedA!)}: the fuse opens before the wire is carrying more than it is rated for.${loadKnown ? ` The loads behind it draw ${amp(loadWorst)} at worst, so it carries them.` : ''} A comparison of ratings, not a fault simulation.`, undefined, wires, rows, steps);
}
