/* Which shops could make a part, and why not the others. Each shop machine is held to the
 * same process rules as the part's own setup (findings.ts), with the shop's stated limits
 * in place of the profile's. What a shop has not stated stays unknown; it is never taken
 * to pass. A match is a reason to ask the shop, not a promise from it. */

import { isStandardPart, type MachineProfile, type ManufacturingSetup, type PartDocument, type ProcessId } from '../precision/documents';
import { findingsFor, type CheckedSolid, type Finding } from '../precision/findings';
import { materialOptions } from '../precision/massProperties';
import { buildFit } from '../precision/printChecks';
import { estimatePrint } from '../precision/printing';
import { isMoldProcess, materialName, processes } from '../precision/processRules';
import { METRIC } from '../units/units';
import { distanceKm, estimateShop, type Estimate } from './estimate';
import { pickupState, type Coordinates, type Handover, type PartSourcing, type PickupState, type Range, type Shop, type ShopMachine } from './schema';

export type Fit = 'match' | 'unknown' | 'excluded';
export interface FitReason { field: string; state: Fit; note: string }
export interface ShopFit {
  shopId: string;
  shopName: string;
  machineId: string | null;
  machineName: string | null;
  fit: Fit;
  reasons: FitReason[];
  distanceKm: number | null;
  /** Making and, where stated, transit; with no transit when the order is picked up. */
  leadTimeDays: Range | null;
  estimate: Estimate | null;
  /** What the shop has said about pickup. */
  pickup: PickupState;
}
export interface Matches {
  shops: ShopFit[];
  /** Open findings on the part that no choice of shop settles. */
  partWarnings: Finding[];
}
export interface MatchInput {
  part: PartDocument;
  solid: CheckedSolid;
  /** What is asked of this part, with the number of pieces settled. */
  requirement: PartSourcing & { quantity: number };
  location: Coordinates | null;
  today: string;
  /** How the order reaches the user; delivery when not said. */
  handover?: Handover;
}

/** The findings a shop's own limits decide; the rest are about the design. */
const SHOP_RULES = new Set(['fit', 'wall', 'hole', 'material']);
const ORDER: Record<Fit, number> = { match: 0, unknown: 1, excluded: 2 };
const worst = (reasons: FitReason[]): Fit => reasons.reduce<Fit>((fit, reason) => ORDER[reason.state] > ORDER[fit] ? reason.state : fit, 'match');

/** The part's setup with this machine as the profile it is checked against. */
function onMachine(part: PartDocument, shop: Shop, machine: ShopMachine): PartDocument {
  const setup = part.manufacturing!;
  if (isMoldProcess(setup.process)) return part;
  const stated = <T,>(value: T | null) => value === null ? undefined : { value, source: null };
  const profile: MachineProfile = {
    id: `${shop.id}:${machine.id}`, name: `${shop.name}, ${machine.name}`, process: setup.process as MachineProfile['process'],
    materials: machine.materialIds,
    limits: Object.fromEntries(Object.entries({
      buildVolumeMm: stated(machine.sizeMm),
      // Milling rules differ for metals and plastics; a shop states one figure for what it takes.
      ...setup.process === 'cnc-milling'
        ? { minWallMetalMm: stated(machine.minWallMm), minWallPlasticMm: stated(machine.minWallMm) }
        : { minWallMm: stated(machine.minWallMm) },
      minHoleMm: stated(machine.minHoleMm),
    }).filter(([, limit]) => limit)),
  };
  return { ...part, manufacturing: { ...setup, machine: profile } as ManufacturingSetup };
}

function capabilityReasons({ part, solid }: MatchInput, shop: Shop, machine: ShopMachine, own: Finding[]): FitReason[] {
  const setup = part.manufacturing!;
  const reasons: FitReason[] = [];
  const add = (field: string, state: Fit, note: string) => { reasons.push({ field, state, note }); };
  add('process', 'match', `Lists ${processes[setup.process].name} on ${machine.name}.`);

  const material = part.material;
  if (!material) add('material', 'unknown', 'The part has no material assigned.');
  else if (!machine.materialIds.length) add('material', 'unknown', `${shop.name} has not stated which materials ${machine.name} takes.`);
  else if (machine.materialIds.includes(material.materialId)) add('material', 'match', `Takes ${material.name}.`);
  else add('material', 'excluded', `Does not list ${material.name}. It lists ${machine.materialIds.map(materialName).join(', ')}.`);

  const theirs = isMoldProcess(setup.process) ? [] : findingsFor(onMachine(part, shop, machine), solid);
  const finding = (id: string) => theirs.find(item => item.id === id);

  if (!machine.sizeMm) add('size', 'unknown', `${shop.name} has not stated the largest part ${machine.name} takes.`);
  else if (isMoldProcess(setup.process)) {
    const { fits, sizeMm } = buildFit(solid.mesh, setup.buildDirection, machine.sizeMm);
    const size = sizeMm.map(value => Number(value.toPrecision(3))).join(' × ');
    add('size', fits ? 'match' : 'excluded', `${size} mm ${fits ? 'fits' : 'does not fit'} ${machine.sizeMm.join(' × ')} mm.`);
  } else {
    const fit = finding('fit')!;
    add('size', fit.state === 'ok' ? 'match' : 'excluded', fit.detail);
  }

  // Where the shop states no limit of its own, the design's finding stays open.
  for (const [field, stated] of [['wall', machine.minWallMm], ['hole', machine.minHoleMm]] as const) {
    const mine = stated === null ? undefined : finding(field), design = own.find(item => item.id === field);
    if (mine) add(field, mine.state === 'warning' ? 'excluded' : 'match', mine.detail);
    else if (design?.state === 'warning') add(field, 'unknown', `${design.detail} ${shop.name} has not stated its own limit.`);
  }
  return reasons;
}

function orderReasons({ requirement, location }: MatchInput, shop: Shop, machine: ShopMachine | null, km: number | null, lead: Range | null): FitReason[] {
  const reasons: FitReason[] = [];
  const add = (field: string, state: Fit, note: string) => { reasons.push({ field, state, note }); };
  const { quantity, tolerancePlusMinusMm: tolerance, maxDistanceKm: farthest, maxLeadTimeDays: longest } = requirement;

  if (tolerance !== null && machine) {
    const held = machine.tolerancePlusMinusMm;
    if (held === null) add('tolerance', 'unknown', `${shop.name} has not stated what ${machine.name} holds.`);
    else add('tolerance', tolerance >= held ? 'match' : 'excluded', `Holds ±${held} mm; ±${tolerance} mm is asked.`);
  }
  if (shop.quantity) {
    const [fewest, most] = shop.quantity, inside = quantity >= fewest && quantity <= most;
    add('quantity', inside ? 'match' : 'excluded', `Takes ${fewest} to ${most} pieces; ${quantity} asked.`);
  } else if (quantity > 1) add('quantity', 'unknown', `${shop.name} has not stated its order sizes.`);
  if (farthest !== null) {
    if (km === null) add('distance', 'unknown', location ? `${shop.name} has no recorded location.` : 'Your location is not set.');
    else add('distance', km <= farthest ? 'match' : 'excluded', `${METRIC.text('distance', km, { digits: 3 })} away in a straight line; ${METRIC.text('distance', farthest, { digits: 6 })} at most asked.`);
  }
  if (longest !== null) {
    if (!lead) add('lead-time', 'unknown', `${shop.name} has not stated a lead time.`);
    else {
      const [soonest, latest] = lead;
      add('lead-time', latest <= longest ? 'match' : soonest > longest ? 'excluded' : 'unknown', `${soonest} to ${latest} days; ${longest} at most asked.`);
    }
  }
  return reasons;
}

/** Making and, where stated, transit. Picked up, there is no transit. */
export function shopLead({ leadTimeDays, delivery }: Shop, handover: Handover = 'deliver'): Range | null {
  const transit = handover === 'deliver' ? delivery?.transitDays : undefined;
  return leadTimeDays && [leadTimeDays[0] + (transit?.[0] ?? 0), leadTimeDays[1] + (transit?.[1] ?? 0)];
}

function fitFor(input: MatchInput, shop: Shop, own: Finding[]): ShopFit {
  const { part, solid, requirement, location, today, handover = 'deliver' } = input;
  const process: ProcessId = part.manufacturing!.process;
  const km = location && shop.location ? distanceKm(location, shop.location) : null;
  const lead = shopLead(shop, handover);
  const base = { shopId: shop.id, shopName: shop.name, distanceKm: km, leadTimeDays: lead, pickup: pickupState(shop) };

  const offered = shop.machines.filter(machine => machine.process === process).map((machine): ShopFit => {
    const reasons = [...capabilityReasons(input, shop, machine, own), ...orderReasons(input, shop, machine, km, lead)];
    const hours = estimatePrint(onMachine(part, shop, machine), solid)?.hours ?? requirement.hoursEach;
    const fit = worst(reasons);
    return {
      ...base, machineId: machine.id, machineName: machine.name, fit, reasons,
      estimate: fit === 'excluded' ? null : estimateShop(shop, machine, requirement, hours, km, today, handover),
    };
  });
  if (offered.length) return offered.sort(compare)[0];

  const reasons: FitReason[] = [shop.machines.length
    ? { field: 'process', state: 'excluded', note: `Lists no machine for ${processes[process].name}.` }
    : { field: 'process', state: 'unknown', note: `${shop.name} has no machines recorded.` },
  ...orderReasons(input, shop, null, km, lead)];
  return { ...base, machineId: null, machineName: null, fit: worst(reasons), reasons, estimate: null };
}

const last = (value: number | null | undefined) => value ?? Infinity;
/** What fits before what is unsure, then soonest, cheapest and nearest. */
function compare(a: ShopFit, b: ShopFit): number {
  return ORDER[a.fit] - ORDER[b.fit]
    || last(a.leadTimeDays?.[1]) - last(b.leadTimeDays?.[1])
    || last(a.estimate?.totalUsd?.[0]) - last(b.estimate?.totalUsd?.[0])
    || last(a.distanceKm) - last(b.distanceKm)
    || a.shopName.localeCompare(b.shopName)
    || 0;
}

/** Why a part is not one a shop can be matched to, or nothing. */
export function matchProblem(part: PartDocument): string | undefined {
  if (isStandardPart(part)) return 'A standard part is bought, not made.';
  if (!part.manufacturing) return 'Choose how this part is made first.';
  if (part.material && !materialOptions.some(item => item.materialId === part.material!.materialId)) return 'This part’s material is not in the catalog.';
  return undefined;
}

/** A hardware store sells what is on its shelves; it is not asked to make a part to order. */
export const makesToOrder = (shop: Shop): boolean => shop.kind === 'fabrication';

export function matchShops(input: MatchInput, shops: readonly Shop[]): Matches {
  const problem = matchProblem(input.part);
  if (problem) throw Error(problem);
  const own = findingsFor(input.part, input.solid);
  return {
    shops: shops.filter(makesToOrder).map(shop => fitFor(input, shop, own)).sort(compare),
    partWarnings: own.filter(finding => finding.state === 'warning' && !SHOP_RULES.has(finding.id)),
  };
}
