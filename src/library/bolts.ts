/* A rough, automatic check of every screwed joint: the tension and shear each screw takes at the worst
 * pose, from the masses of what hangs beyond the joint and the payload of the brief, against the screw's
 * rating, and the material of the part under the head, washer and nut: how hard it is pressed (crushing)
 * and whether the head could pull through it. Both at the project's required safety factor.
 *
 * It reads the same loads Size fasteners proposes (`analyzeFasteners`) but is worked out every time the
 * design is read, so it can never be older than the design. The figures for the material under the head
 * rest on assumed strengths and say so. Tightening, fatigue, creep and impact are not counted.
 * See docs/bolt-check.md. */
import { Euler, Vector3 } from 'three';
import type { CheckEntry, CheckFigure } from '../checks/types';
import { isInsertHole, type AssemblyDocument, type AssemblyInstance, type PartDocument } from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { printMaterial } from '../precision/printing';
import { FDM_SHELL_MM } from '../precision/printedMaterial';
import type { Units } from '../units/units';
import { items, type LibraryItem } from './catalog';
import { nutFor, seatFaces, threadWithin, washerFor, widest } from './fasteners';
import { holeSizes } from './holeSizes';
import { insertPullOutN, insertStrength } from './fittings';
import { acrossPlanes, designationOfKey, otherThread, screwOfItemId, stripCapacityN, typeName } from './standards';
import { planesOf, shearLoading, spansOf, type Span } from './shearPlanes';
import { flatFace, jointsOf, missingHoles, offFace, pastNut, placeAgain, type Joint } from './joints';
import { checkSelection, type Check } from './selection';
import { analyzeFasteners, type JointAnalysis, type Unsized } from './sizing';
import { sharedView, type LibraryView } from './view';

/** How the material figures are labelled wherever they appear. */
export const ROUGH_LABEL = 'rough estimate';
/** Shear strength as a share of tensile strength: the usual figure for polymers and metals alike. */
const SHEAR_SHARE = 0.6;
/** Rounding noise must not turn a load of exactly the limit into a failure. */
const TOLERANCE = 1e-9;
/** What a suggested joint may use of its limits: a joint suggested at 99% would fail at 101% once its parts are really swapped. */
const SUGGESTED_SHARE = 0.9;
/** The most screws that are suggested. */
const MOST_SCREWS = 24;

export interface BoltInput {
  rebuilt?: Rebuilt;
  library?: LibraryView;
  units: Units;
  /** The project's required safety factor. A screw stated with a higher one is held to that. */
  safetyFactor: number;
}

export interface BoltResult {
  /** Stable while the screws of the joint stay: the id of the first. */
  id: string;
  title: string;
  state: 'pass' | 'fail' | 'not-checked';
  why: string;
  /** What to read before trusting a Pass. */
  caution?: string;
  fix?: string;
  /** The working, line by line. */
  figures?: CheckEntry['figures'];
  /** Screw sizes whose change would carry it, each a review the panel can queue. */
  remedyThreads: string[];
  /** The screws of the joint. */
  screwIds: string[];
  /** The screws and the components they hold, for marking the tree. */
  components: string[];
  /** Whether the payload of the brief is among the loads this was worked out from. */
  usesPayload: boolean;
}

/* The material under a head, washer or nut */

interface Strength {
  /** What the material bears pressed on its surface, and in shear, in MPa. */
  bearingMpa: number;
  shearMpa: number;
  /** "Generic PLA, FDM printed at 20% infill". */
  label: string;
  /** The thickness of a hole's wall that carries load: a printed part is a shell around infill. */
  effective: (thicknessMm: number) => number;
}

/** What the material of a part can bear, or why that is not known. Printed material is taken at its
 * weaker, across-layers strength, because which way a screw loads the layers is not worked out. */
function strengthOf(part: PartDocument, name: string): Strength | string {
  if (!part.material) return `${name} has no material`;
  const printed = printMaterial(part);
  if (printed) {
    const across = printed.acrossLayers.strengthMpa;
    const setup = part.manufacturing;
    const fdm = setup?.process === 'fdm';
    const infill = fdm ? setup.infillPercent : 100;
    return {
      bearingMpa: across, shearMpa: across * SHEAR_SHARE,
      label: `${printed.name}, ${fdm ? `FDM printed at ${infill}% infill` : 'printed'}`,
      // Two shells, then infill: the solid skin of both faces carries most of a pull-through.
      effective: thickness => !fdm || thickness <= 2 * FDM_SHELL_MM ? thickness : 2 * FDM_SHELL_MM + (thickness - 2 * FDM_SHELL_MM) * infill / 100,
    };
  }
  const material = materialOptions.find(item => item.materialId === part.material!.materialId);
  if (!material?.tensileStrengthMpa) return `${part.material.name} has no strength on record`;
  return {
    bearingMpa: material.tensileStrengthMpa, shearMpa: material.tensileStrengthMpa * SHEAR_SHARE,
    label: material.name, effective: thickness => thickness,
  };
}

const screwOfThread = (thread: string) => items.find(item => item.category === 'screw' && item.thread === thread);

interface Contact {
  end: 'head' | 'nut';
  via: 'head' | 'washer' | 'nut';
  instanceId: string;
  partName: string;
  /** The hole it presses around, the ring that presses and the wall the hole goes through, in mm. */
  holeMm: number;
  ringMm: number;
  thicknessMm: number;
  strength: Strength | string;
  /** Whether a washer sits on this side. */
  washer: boolean;
  /** The head is in a counterbore or countersink of this hole. */
  seated?: boolean;
  /** It presses around the mouth of a countersink, as wide as `holeMm`, or is `apart` from the face it should bear on: how to put that right. */
  fix?: string;
  apart?: boolean;
}

const zAxis = (instance: AssemblyInstance) => new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
const at = (instance: AssemblyInstance) => new Vector3(...instance.positionMm);

/** The parts one screw presses on, at the head and at the nut: their holes, what presses on them and what they are made of. */
function contactsOf(assembly: AssemblyDocument, joint: Joint, all: Span[]): Contact[] {
  const head = at(joint.screw), axis = zAxis(joint.screw), length = joint.item.lengthMm!;
  const spans = all.filter(span => span.clamped);
  if (!spans.length) return [];
  const top = spans.reduce((best, span) => span.high > best.high ? span : best);
  const bottom = spans.filter(span => !pastNut(joint, span)).sort((a, b) => a.low - b.low).at(0);
  const side = (washers: Joint['washers']) => washers[0];
  // A washer under the head sits a thickness below it; one under the nut, about a screw's length.
  const headWasher = side(joint.washers.filter(entry => at(entry.instance).sub(head).dot(axis) > -length / 2));
  const nutWasher = side(joint.washers.filter(entry => at(entry.instance).sub(head).dot(axis) <= -length / 2));
  const countersunk = screwOfItemId(joint.item.itemId)?.type === 'countersunk', off = offFace(joint);
  const contact = (end: Contact['end'], span: (typeof spans)[number], via: Contact['via'], ring: LibraryItem, washer: boolean): Contact => {
    const seated = seatFaces(span, end === 'head' ? 1 : -1), mouth = seated && span.seat!.kind === 'countersink' && !(via === 'head' && countersunk);
    return {
      end, via, washer, instanceId: span.owner.id, partName: span.owner.name, holeMm: mouth ? span.seat!.diameterMm : span.diameterMm, ringMm: widest(ring),
      // A countersink's cone is not material the head can pull through; a counterbore is already outside the span.
      thicknessMm: span.high - span.low - (span.seat?.kind === 'countersink' ? span.seat.depthMm * span.seat.at.length : 0), ...seated && { seated }, ...off[end] ? { apart: true, fix: `To seat it, ${placeAgain(joint)}` } : mouth && { fix: end === 'nut' ? flatFace(joint, span) : `Open ${span.partName} and set its hole's type to Clearance.` }, strength: strengthOf(span.part, span.owner.name),
    };
  };
  return [
    contact('head', top, headWasher ? 'washer' : 'head', headWasher ? headWasher.item : joint.item, Boolean(headWasher)),
    ...joint.nuts.length && bottom ? [contact('nut', bottom, nutWasher ? 'washer' : 'nut', nutWasher ? nutWasher.item : joint.nuts[0].item, Boolean(nutWasher))] : [],
  ];
}

/** How hard the material is pressed against what it can bear, with the safety factor on the load: 1 is all of it. */
function pressed(contact: Contact, strength: Strength, axialN: number, factor: number, ringMm = contact.ringMm, holeMm = contact.holeMm) {
  const area = Math.PI / 4 * (ringMm ** 2 - holeMm ** 2);
  const bearing = area > 0 ? axialN / area : Infinity;
  const shear = axialN / (Math.PI * ringMm * strength.effective(contact.thicknessMm));
  return {
    bearing, shear, area,
    bearingShare: bearing * factor / strength.bearingMpa,
    shearShare: shear * factor / strength.shearMpa,
  };
}

/* A link of the chain, for naming which is weakest */

interface Link { name: string; share: number }
const worst = <T extends { share: number }>(links: T[]): T => links.reduce((best, link) => link.share > best.share ? link : best);

/** The utilization of a joint if it were `count` screws of `thread`, with the loads shared by count. */
function usesWith(base: { count: number; axialN: number; shearN: number; factor: number; contacts: Contact[]; planes: number }, thread: string, count: number, washer: boolean): number {
  const item = screwOfThread(thread)!, size = holeSizes[thread];
  const scale = base.count / count;
  const axialN = base.axialN * scale, shearN = base.shearN * scale;
  const shares = checkSelection(acrossPlanes(item, { count: base.planes, through: 'threads' }), { safetyFactor: base.factor, axialN, shearN }).checks.flatMap(check => check.utilization !== undefined ? [check.utilization] : []);
  for (const contact of base.contacts) {
    if (typeof contact.strength === 'string') continue;
    const kind = contact.end === 'head' ? (contact.washer || washer ? washerFor(thread) : item) : (contact.washer ? washerFor(thread) : nutFor(thread));
    const result = pressed(contact, contact.strength, axialN, base.factor, widest(kind), contact.fix ? Math.max(size.holeMm, contact.holeMm) : size.holeMm);
    shares.push(result.bearingShare, result.shearShare);
  }
  return Math.max(...shares);
}

const sizeOrder = (thread: string) => Number(thread.slice(1));

/** What to do about a joint that is over: a larger screw, more of them, or a washer. */
function suggestions(base: Parameters<typeof usesWith>[0], thread: string, hasHeadWasher: boolean): { fix: string; threads: string[] } {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const options: string[] = [], threads: string[] = [];
  const bigger = Object.keys(holeSizes).filter(next => sizeOrder(next) > sizeOrder(thread)).sort((a, b) => sizeOrder(a) - sizeOrder(b))
    .find(next => usesWith(base, next, base.count, hasHeadWasher) <= SUGGESTED_SHARE);
  if (bigger) {
    threads.push(bigger);
    options.push(`${bigger} screws, the same ${base.count} (uses ${percent(usesWith(base, bigger, base.count, hasHeadWasher))}; the holes change with them, in one review)`);
  }
  let more: number | undefined;
  for (let count = base.count + 1; count <= MOST_SCREWS && more === undefined; count++) if (usesWith(base, thread, count, hasHeadWasher) <= SUGGESTED_SHARE) more = count;
  if (more !== undefined) options.push(`${more} × ${thread} instead of ${base.count}, spread the same way (uses ${percent(usesWith(base, thread, more, hasHeadWasher))})`);
  // A head sunk into a seat takes no washer.
  if (!hasHeadWasher && base.contacts.some(contact => contact.end === 'head' && !contact.seated && typeof contact.strength !== 'string')
    && usesWith(base, thread, base.count, true) <= SUGGESTED_SHARE) {
    options.push(`an ${thread} washer under the head, which widens the area it presses on (uses ${percent(usesWith(base, thread, base.count, true))})`);
  }
  if (!options.length) {
    return { fix: `No screw size in the library carries it with ${base.count} screws and room to spare, and ${MOST_SCREWS} of ${thread} would not either. Spread the load over more of them, move it closer to the joint, or hold the part another way.`, threads };
  }
  return { fix: options.length === 1 ? `Use ${options[0]}.` : `Any of these would carry it: ${options.join('; ')}.`, threads };
}

/* One joint */

/** Whether a screw or a pin shears off under `shearN`, and by what margin, in one sentence. */
export function shearSentence(units: Units, shearN: number, capacityN: number, factor: number, planes: string, noun: 'screw' | 'pin' = 'screw'): string {
  const figures = `${units.text('force', capacityN)} across ${planes} against ${units.text('force', shearN)}`;
  if (shearN > capacityN) return `The ${noun} will shear off: ${figures}.`;
  // Under this there is no shear worth a margin.
  if (shearN < 0.5) return '';
  const margin = capacityN / shearN;
  const times = `${margin >= 100 ? Math.round(margin).toLocaleString('en-US') : Number(margin.toPrecision(2))} times the load`;
  return shearN * factor > capacityN
    ? `The ${noun} would not shear off yet, but it is inside the safety factor of ${factorText(factor)}: ${figures}, only ${times}.`
    : `The ${noun} will not shear off: ${figures}, ${times}.`;
}

/** "a", "a and b", "a, b and c". */
const joined = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
const listedParts = (names: string[]): string[] => {
  const counts = new Map<string, number>();
  for (const name of names.map(value => value.replace(/ \(\d+\)$/, ''))) counts.set(name, (counts.get(name) ?? 0) + 1);
  const entries = [...counts].map(([name, count]) => count > 1 ? `${count} × ${name}` : name);
  return entries.length > 3 ? [...entries.slice(0, 3), `${entries.length - 3} more`] : entries;
};
export const listed = (names: string[]) => joined(listedParts(names));
const percentText = (share: number) => share > 0 && share < 0.005 ? 'under 1%' : `${Math.round(share * 100).toLocaleString('en-US')}%`;
const factorText = (value: number) => Number(value.toPrecision(3)).toString();

function judgeJoint(assembly: AssemblyDocument, analysis: JointAnalysis, names: Map<string, string>, records: Map<string, Joint>, input: BoltInput): BoltResult {
  const { joint, load, carried } = analysis;
  const { units } = input;
  const count = joint.screws.length;
  const factor = Math.max(input.safetyFactor, ...joint.screws.map(screw => screw.instance.demand?.safetyFactor ?? 0));
  const threads = [...new Set(joint.screws.map(screw => screw.item.thread!))];
  const where = [...joint.members].sort((a, b) => Number(carried.includes(a)) - Number(carried.includes(b))).map(member => names.get(member)).join(' – ');
  const screwIds = joint.screws.map(screw => screw.instance.id).sort();

  /* The screws against their ratings, each across the planes that cut it. */
  const loaded = joint.screws.map(screw => {
    const record = records.get(screw.instance.id), spans = record ? spansOf(assembly, record) : [];
    const loading = shearLoading(screw.instance, planesOf(spans));
    const result = checkSelection(acrossPlanes(screw.item, loading), { safetyFactor: factor, axialN: load.axialN, shearN: load.shearN });
    return { screw, record, spans, planes: loading.count, through: loading.through, caution: loading.caution, result };
  });
  const pick = (quantity: 'axialN' | 'shearN') => loaded.flatMap(entry => entry.result.checks.filter(check => check.quantity === quantity && check.utilization !== undefined).map(check => ({ check, entry })))
    .reduce<{ check: Check; entry: (typeof loaded)[number] } | undefined>((best, next) => !best || next.check.utilization! > best.check.utilization! ? next : best, undefined);
  const tension = pick('axialN'), shear = pick('shearN');
  // A screw with no published strength is never called strong enough.
  const unrated = [...new Set(loaded.flatMap(({ screw, result }) => result.checks.some(check => check.utilization === undefined)
    ? [`a ${typeName(screwOfItemId(screw.item.itemId)?.type ?? 'socket-head')} has no published strength, so the screw itself is not checked`] : []))];
  const links: Link[] = [...tension ? [{ name: 'screw tension', share: tension.check.utilization! }] : [], ...shear ? [{ name: 'screw shear', share: shear.check.utilization! }] : []];

  /* The material under each head, washer and nut. Screws of one joint press on the same parts. */
  const merged = new Map<string, Contact>();
  for (const { record, spans } of loaded) {
    for (const contact of record ? contactsOf(assembly, record, spans) : []) {
      const key = `${contact.instanceId}/${contact.end}`;
      const kept = merged.get(key);
      // The smaller ring or the thinner wall is the weaker, and one that is not on a flat face weaker still.
      if (!kept || contact.fix && !kept.fix || Boolean(contact.fix) === Boolean(kept.fix) && (contact.ringMm < kept.ringMm || contact.thicknessMm < kept.thicknessMm)) merged.set(key, contact);
    }
  }
  const contacts = [...merged.values()];
  const unknown: string[] = [];
  const planesText = (planes: number, through: string) => `${planes} shear ${planes === 1 ? 'plane' : 'planes'} through the ${through === 'shank' ? 'plain shank' : 'thread'}`;
  const rows: CheckFigure[] = [
    ...tension ? [{ name: 'Screw tension', takes: units.text('force', tension.check.factored!), limit: units.text('force', tension.check.rating!.limit), share: tension.check.utilization!, note: 'proof load of the screw' }] : [],
    ...shear ? [{
      name: 'Screw shear', takes: units.text('force', shear.check.factored!), limit: units.text('force', shear.check.rating!.limit), share: shear.check.utilization!,
      note: shear.entry.planes === 1 && shear.entry.through === 'threads' ? 'estimated shear rating of the screw' : `estimated shear rating, ${planesText(shear.entry.planes, shear.entry.through)}`,
    }] : [],
  ];
  /* A tapped hole can give way before its screw does: the softer of the two threads strips. */
  const tapped = new Map<string, { span: Span; engagedMm: number; designation: string }>();
  for (const { screw, spans } of loaded) {
    const designation = screwOfItemId(screw.item.itemId)?.thread ?? designationOfKey(screw.item.thread!);
    for (const span of spans.filter(item => item.role === 'tapped')) {
      const other = otherThread(screw.item.thread!, span.threads);
      if (other) {
        unknown.push(`${span.owner.name} is threaded for ${other}, not for ${screw.item.thread}`);
        continue;
      }
      const engagedMm = threadWithin(span, -screw.item.lengthMm!, 0);
      const kept = tapped.get(span.owner.id);
      if (designation && (!kept || engagedMm < kept.engagedMm)) tapped.set(span.owner.id, { span, engagedMm, designation });
    }
  }
  for (const { span, engagedMm, designation } of tapped.values()) {
    // A screw in an insert does not cut into the part: the insert pulls out of it first.
    const insert = isInsertHole(span.standard) ? span.standard : undefined;
    let capacity: number, label: string;
    if (insert) {
      const own = insertStrength(span.part, insert);
      if (!own) {
        unknown.push(span.part.material ? `${span.part.material.name} has no yield strength on record` : `${span.owner.name} has no material`);
        continue;
      }
      capacity = engagedMm > 0 ? insertPullOutN(insert, own.mpa) ?? 0 : 0;
      label = `${own.from}, ${units.text('stress', own.mpa)} yield`;
    } else {
      const strength = strengthOf(span.part, span.owner.name);
      if (typeof strength === 'string') {
        unknown.push(strength);
        continue;
      }
      capacity = stripCapacityN(designation, engagedMm, strength.shearMpa);
      label = strength.label;
    }
    const share = capacity > 0 ? load.axialN * factor / capacity : Infinity;
    links.push({ name: `${span.owner.name} ${insert ? 'insert (pulling out)' : 'thread (stripping)'}`, share });
    rows.push({
      name: `${span.owner.name}: ${insert ? 'insert pull-out' : 'thread stripping'}`, takes: units.text('force', load.axialN * factor), limit: units.text('force', capacity), share,
      group: `Material under the screws: a ${ROUGH_LABEL}`, note: insert
        ? `${label}, ${units.text('length', insert.lengthMm)} insert, shear area 0.5 π × outside diameter × length`
        : `${label}, ${units.text('length', engagedMm)} of thread engaged, shear area 0.5 π × pitch diameter × engagement`,
    });
  }
  for (const contact of contacts) {
    if (typeof contact.strength === 'string') {
      unknown.push(contact.strength);
      continue;
    }
    const result = pressed(contact, contact.strength, load.axialN, factor);
    const name = `${contact.partName} under the ${contact.via}`;
    const group = `Material under the screws: a ${ROUGH_LABEL}`;
    const ring = `Ø${units.text('length', contact.ringMm)} ${contact.via} on a Ø${units.text('length', contact.holeMm)} hole`;
    if (result.area <= 0 || contact.apart) {
      links.push({ name: `${name} (nothing to press on)`, share: Infinity });
      rows.push({ name: `${name}: nothing to press on`, takes: '', limit: '', share: Infinity, group, note: contact.apart ? `The ${contact.via} is not on the face it should bear on` : `${ring}: the ${contact.via} is no wider than the hole` });
      continue;
    }
    const note = `${contact.strength.label}, ${units.text('length', contact.thicknessMm)} thick, ${ring}`;
    links.push({ name: `${name} (crushing)`, share: result.bearingShare }, { name: `${name} (pull-through)`, share: result.shearShare });
    rows.push(
      { name: `${name}: crushing`, takes: units.text('stress', result.bearing * factor), limit: units.text('stress', contact.strength.bearingMpa), share: result.bearingShare, group, note },
      { name: `${name}: pull-through`, takes: units.text('stress', result.shear * factor), limit: units.text('stress', contact.strength.shearMpa), share: result.shearShare, group },
    );
  }

  /* The verdict. */
  const weakest = links.length ? worst(links) : null;
  const over = links.filter(link => link.share > 1 + TOLERANCE);
  const incomplete = [
    ...load.unweighed.length ? [`${listed(load.unweighed)} ${load.unweighed.length === 1 ? 'has' : 'have'} no mass yet, so the load is only a floor`] : [],
    ...load.unresisted.map(text => text.replace(/^(\w)/, letter => letter.toLowerCase())),
    ...unknown.map(text => `${text}, so what it can bear under the screw is not checked`),
    ...contacts.length || tapped.size ? [] : ['no part with a hole under the head is modeled, so what it can bear is not checked'],
    ...unrated,
    ...new Set(loaded.flatMap(({ record }) => record?.missing.length ? [missingHoles(record).replace(/^T/, 't').replace(/\.$/, '')] : [])),
  ];
  const state: BoltResult['state'] = over.length ? 'fail' : incomplete.length ? 'not-checked' : 'pass';

  const carriedText = load.weighed.length ? `${joined(listedParts(load.weighed))} (${units.text('mass', load.kg - (load.payload?.kg ?? 0))})` : '';
  const loadText = [carriedText, load.payload ? `the ${units.text('mass', load.payload.kg)} payload of the brief` : ''].filter(Boolean).join(' plus ');
  const screwLine = `Each screw takes ${units.text('force', load.axialN)} of tension and ${units.text('force', load.shearN)} of shear at the worst pose, from ${loadText}.`;
  const shearLine = shear ? shearSentence(units, load.shearN, shear.check.rating!.limit, factor, planesText(shear.entry.planes, shear.entry.through)) : '';
  const materialLine = rows.some(row => row.group) ? `The material figures are a ${ROUGH_LABEL} from assumed strengths; tightening, creep and fatigue are not counted.` : '';
  const verdict = !weakest ? `Nothing in this joint can be judged yet: ${incomplete.join('; ')}.`
    : over.length ? `Over what it can take: the ${weakest.name} is ${Number.isFinite(weakest.share) ? `at ${percentText(weakest.share)}` : 'over any limit'}${over.length > 1 ? `, and ${over.length - 1} more ${over.length === 2 ? 'link is' : 'links are'} over` : ''}.`
      : state === 'pass' ? `Holds. The weakest link is the ${weakest.name}, at ${percentText(weakest.share)} of what it can take.`
        : `Holds for what is known, the weakest link being the ${weakest.name} at ${percentText(weakest.share)}, but it is not called Pass: ${incomplete.join('; ')}.`;

  const cautions = [...new Set(loaded.flatMap(entry => entry.caution ?? []))].join(' ');

  const base = { count, axialN: load.axialN, shearN: load.shearN, factor, contacts, planes: Math.min(...loaded.map(entry => entry.planes)) };
  const hasHeadWasher = contacts.some(contact => contact.end === 'head' && contact.washer);
  // Other sizes and counts are only worked out for the priced socket heads, through the thread, with no tapped hole.
  const listedScrews = !tapped.size && loaded.every(entry => !entry.record?.missing.length && entry.screw.item.itemId.startsWith('iso4762-') && entry.through === 'threads');
  const covering = contacts.find(contact => contact.fix && (contact.apart || contact.ringMm <= contact.holeMm));
  const advice = !over.length ? null
    : covering ? { fix: covering.fix!, threads: [] }
    : listedScrews ? suggestions(base, threads.length === 1 ? threads[0] : threads.sort((a, b) => sizeOrder(b) - sizeOrder(a))[0], hasHeadWasher)
      : { fix: 'Use a larger or stronger screw (change it on the hole, then add fasteners again), a longer thread engagement, or more screws to share the load.', threads: [] };
  const fix = advice?.fix ?? (state === 'not-checked' ? `Give ${load.unweighed.length ? listed(load.unweighed) : 'each part'} a material, or model what is missing, so the whole load is known.` : undefined);

  return {
    id: `bolt:${screwIds[0]}`, title: `${where}: ${count} × ${threads.join(' and ')}`, state,
    why: [cautions, verdict, screwLine, shearLine, materialLine].filter(Boolean).join(' '),
    ...cautions && { caution: cautions },
    ...rows.length && { figures: { caption: `With the safety factor of ${factorText(factor)}, what each takes against what it can take`, rows } },
    ...fix && { fix }, remedyThreads: advice?.threads ?? [], screwIds,
    components: [...new Set([...screwIds, ...joint.members])], usesPayload: Boolean(load.payload),
  };
}

/** A joint whose loads could not be worked out, said so, never as a pass. */
function unjudged(entries: Unsized[], names: Map<string, string>): BoltResult[] {
  const loose = entries.filter(entry => !entry.members.length);
  const results = entries.filter(entry => entry.members.length).map((entry): BoltResult => {
    const screwIds = entry.screws.map(screw => screw.instance.id).sort();
    const threads = [...new Set(entry.screws.map(screw => screw.item.thread!))];
    return {
      id: `bolt:${screwIds[0]}`, title: `${entry.members.map(member => names.get(member)).join(' – ')}: ${entry.screws.length} × ${threads.join(' and ')}`,
      state: 'not-checked', why: `The loads on these screws are not worked out: ${entry.reason}.`,
      fix: 'Anchor the component the design stands on, mate what hangs from it, and give each part a material, so what the screws hold is known. Or state the load on a screw in Standard parts, Check.',
      remedyThreads: [], screwIds, components: [...screwIds, ...entry.members], usesPayload: false,
    };
  });
  if (loose.length) {
    const screws = loose.flatMap(entry => entry.screws);
    results.push({
      id: `bolt:${screws.map(screw => screw.instance.id).sort()[0]}`, title: `${listed(screws.map(screw => screw.instance.name))}: not fastened to anything`,
      state: 'not-checked', why: `${screws.length === 1 ? 'This screw' : 'These screws'} hold${screws.length === 1 ? 's' : ''} nothing in the model, so there is no joint to check.`,
      fix: 'Place the screw through the holes it is meant for, or remove it.',
      remedyThreads: [], screwIds: screws.map(screw => screw.instance.id), components: screws.map(screw => screw.instance.id), usesPayload: false,
    });
  }
  return results;
}

/** Every screwed joint of the assembly, judged against what it carries. Nothing here is stored. */
export function judgeBolts(assembly: AssemblyDocument, input: BoltInput): BoltResult[] {
  const library = input.library ?? sharedView;
  let analysis;
  try {
    analysis = analyzeFasteners(assembly, input.rebuilt, library);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    // No screws is no joints, and nothing to say about them.
    if (reason.startsWith('There are no library screws')) return [];
    return [{
      id: 'bolt:all', title: 'Screwed joints', state: 'not-checked', why: reason, remedyThreads: [], screwIds: [], components: [], usesPayload: false,
      fix: reason.startsWith('Anchor') ? 'Anchor the component the design stands on, in the tree.' : undefined,
    }];
  }
  const records = new Map(jointsOf(assembly, library, input.rebuilt).map(record => [record.id, record]));
  return [
    ...analysis.sized.map(item => judgeJoint(assembly, item, analysis.names, records, input)),
    ...unjudged(analysis.unsized, analysis.names),
  ];
}
