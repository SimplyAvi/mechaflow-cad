/* Ordering shops and adding up orders, from the matches of match.ts. Every figure here is a
 * sum of the user's own dated figures: an estimate, never a quote. A saving is claimed only
 * where both sides are priced and count delivery alike. */

import { sum } from '../shops/estimate';
import { shopLead, type Matches, type ShopFit } from '../shops/match';
import { pickupState, type Handover, type PickupState, type Range, type Shop } from '../shops/schema';

export type RankBy = 'lead' | 'price' | 'distance';
export const rankNames: Record<RankBy, string> = { lead: 'Lead time', price: 'Price', distance: 'Distance' };

export interface PartMatches {
  key: string;
  name: string;
  quantity: number;
  pinnedShopId: string | null;
  matches: Matches;
}

const FIT = { match: 0, unknown: 1, excluded: 2 } as const;
const last = (value: number | null | undefined) => value ?? Infinity;
export const middle = (range: Range | null | undefined): number | null => range ? (range[0] + range[1]) / 2 : null;

/** Unknown sorts after every known figure, in each order. */
const keys: Record<RankBy, (item: { lead: Range | null; usd: Range | null; km: number | null }) => number> = {
  lead: item => last(item.lead?.[1]),
  price: item => last(middle(item.usd)),
  distance: item => last(item.km),
};
const order: Record<RankBy, RankBy[]> = { lead: ['lead', 'price', 'distance'], price: ['price', 'lead', 'distance'], distance: ['distance', 'lead', 'price'] };
/** Infinity − Infinity is NaN, which would leave the order to chance. */
const compare = (a: number, b: number) => a === b ? 0 : a < b ? -1 : 1;
const by = (rank: RankBy, a: Parameters<typeof keys.lead>[0], b: Parameters<typeof keys.lead>[0]) =>
  order[rank].reduce((result, key) => result || compare(keys[key](a), keys[key](b)), 0);
const figures = (fit: ShopFit) => ({ lead: fit.leadTimeDays, usd: fit.estimate?.totalUsd ?? null, km: fit.distanceKm });

/** When the order is collected, a shop that says it does not offer pickup comes after those that do or have not said. */
const PICKUP: Record<PickupState, number> = { offered: 0, 'not-stated': 0, 'not-offered': 1 };
const afterNoPickup = (handover: Handover, a: PickupState, b: PickupState) => handover === 'pickup' ? PICKUP[a] - PICKUP[b] : 0;

/** What fits before what is unsure before what cannot, then by what was asked for. */
export const rankShops = (fits: readonly ShopFit[], rank: RankBy, handover: Handover = 'deliver'): ShopFit[] =>
  [...fits].sort((a, b) => FIT[a.fit] - FIT[b.fit] || afterNoPickup(handover, a.pickup, b.pickup) || by(rank, figures(a), figures(b)) || a.shopName.localeCompare(b.shopName));

/* Orders */

export interface Assignment { key: string; fit: ShopFit }

export interface Order {
  /** Work, setup and one delivery for each shop. Null when any part has no price. */
  totalUsd: Range | null;
  /** Parts left out of the total for want of a price. */
  unpriced: number;
  /** Whether each shop's share counts delivery. Orders that differ cannot be compared. */
  delivery: 'all' | 'none' | 'some';
  /** When the last part arrives. Null when a shop has not stated its lead time. */
  leadTimeDays: Range | null;
  shops: string[];
}

export function orderOf(assignments: readonly Assignment[]): Order {
  const lines: Range[] = [], delivered = new Map<string, Range | null>();
  let unpriced = 0;
  for (const { fit } of assignments) {
    const estimate = fit.estimate;
    if (!delivered.has(fit.shopId)) delivered.set(fit.shopId, null);
    if (!estimate?.totalUsd) { unpriced++; continue; }
    for (const line of estimate.lines) {
      if (line.kind === 'delivery') delivered.set(fit.shopId, line.usd);
      else lines.push(line.usd);
    }
  }
  const trips = [...delivered.values()].filter(value => value !== null);
  const leads = assignments.map(item => item.fit.leadTimeDays);
  return {
    totalUsd: unpriced || !assignments.length ? null : sum([...lines, ...trips]),
    unpriced,
    delivery: trips.length === 0 ? 'none' : trips.length === delivered.size ? 'all' : 'some',
    leadTimeDays: assignments.length && leads.every(lead => lead !== null)
      ? [Math.max(...leads.map(lead => lead![0])), Math.max(...leads.map(lead => lead![1]))] : null,
    shops: [...new Set(assignments.map(item => item.fit.shopName))],
  };
}

/** Where each part would go as things stand: the shop chosen for it, else the first ranked.
 * A part no shop can take is left out. */
export function currentPlan(parts: readonly PartMatches[], rank: RankBy): Assignment[] {
  return parts.flatMap(part => {
    const usable = rankShops(part.matches.shops, rank).filter(fit => fit.fit !== 'excluded');
    const fit = usable.find(item => item.shopId === part.pinnedShopId) ?? usable[0];
    return fit ? [{ key: part.key, fit }] : [];
  });
}

/* One shop for several parts */

export interface Batch {
  shopId: string;
  shopName: string;
  /** The parts to move to, or keep at, this shop. */
  keys: string[];
  before: Order;
  after: Order;
  cheaper: boolean;
  faster: boolean;
  /** Parts of the batch the shop has not been shown to suit. */
  unconfirmed: number;
}

/** The shop that, given several parts at once, makes the whole plan cheaper or faster. */
export function suggestBatch(parts: readonly PartMatches[], shops: readonly Shop[], rank: RankBy): Batch | null {
  const plan = currentPlan(parts, rank);
  if (plan.length < 2) return null;
  const before = orderOf(plan);
  const planned = new Set(plan.map(item => item.key));
  const batches = shops.flatMap((shop): Batch[] => {
    const moved = parts.flatMap(part => {
      const fit = planned.has(part.key) ? part.matches.shops.find(item => item.shopId === shop.id && item.fit !== 'excluded') : undefined;
      return fit ? [{ key: part.key, fit, quantity: part.quantity }] : [];
    });
    if (moved.length < 2) return [];
    if (moved.every(item => plan.find(other => other.key === item.key)!.fit.shopId === shop.id)) return [];
    // The shop's limit on pieces is on an order, so it holds for the parts together.
    if (shop.quantity && moved.reduce((total, item) => total + item.quantity, 0) > shop.quantity[1]) return [];
    const after = orderOf(plan.map(item => moved.find(other => other.key === item.key) ?? item));
    const comparable = before.totalUsd !== null && after.totalUsd !== null && before.delivery === after.delivery && before.delivery !== 'some';
    const cheaper = comparable && middle(after.totalUsd)! < middle(before.totalUsd)! - 0.005;
    const faster = before.leadTimeDays !== null && after.leadTimeDays !== null && after.leadTimeDays[1] < before.leadTimeDays[1];
    if (!cheaper && !faster) return [];
    return [{
      shopId: shop.id, shopName: shop.name, keys: moved.map(item => item.key), before, after, cheaper, faster,
      unconfirmed: moved.filter(item => item.fit.fit === 'unknown').length,
    }];
  });
  const saving = (batch: Batch) => batch.cheaper ? middle(batch.before.totalUsd)! - middle(batch.after.totalUsd)! : 0;
  return batches.sort((a, b) => a.unconfirmed - b.unconfirmed || Number(b.cheaper) - Number(a.cheaper)
    || saving(b) - saving(a) || b.keys.length - a.keys.length || a.shopName.localeCompare(b.shopName))[0] ?? null;
}

/* The whole design at each shop */

export interface DesignShop {
  shopId: string;
  shopName: string;
  distanceKm: number | null;
  leadTimeDays: Range | null;
  pickup: PickupState;
  /** Keys of the parts it matches, those to ask it about, and those it cannot make. */
  can: string[];
  ask: string[];
  cannot: string[];
  /** One order of everything it might take. Null when it might take nothing. */
  order: Order | null;
  /** Whether its lead time meets when the build is needed: null when either is not stated. */
  inTime: boolean | null;
}

/** Every shop, ranked by how much of the design it could take on, then as asked. */
export function shopsForDesign(
  parts: readonly PartMatches[], shops: readonly Shop[], rank: RankBy, neededWithinDays: number | null,
  distanceOf: (shop: Shop) => number | null, handover: Handover = 'deliver',
): DesignShop[] {
  return shops.map((shop): DesignShop => {
    const fits = parts.flatMap(part => part.matches.shops.filter(fit => fit.shopId === shop.id).map(fit => ({ key: part.key, fit })));
    const taken = fits.filter(item => item.fit.fit !== 'excluded');
    const lead = shopLead(shop, handover);
    return {
      shopId: shop.id, shopName: shop.name, distanceKm: distanceOf(shop), leadTimeDays: lead, pickup: pickupState(shop),
      can: fits.filter(item => item.fit.fit === 'match').map(item => item.key),
      ask: fits.filter(item => item.fit.fit === 'unknown').map(item => item.key),
      cannot: fits.filter(item => item.fit.fit === 'excluded').map(item => item.key),
      order: taken.length ? orderOf(taken) : null,
      inTime: neededWithinDays === null || !lead ? null : lead[0] > neededWithinDays ? false : lead[1] <= neededWithinDays ? true : null,
    };
  }).sort((a, b) => compare(b.can.length, a.can.length) || compare(b.ask.length, a.ask.length)
    || compare(Number(a.inTime === false), Number(b.inTime === false))
    || afterNoPickup(handover, a.pickup, b.pickup)
    || by(rank, { lead: a.leadTimeDays, usd: a.order?.totalUsd ?? null, km: a.distanceKm }, { lead: b.leadTimeDays, usd: b.order?.totalUsd ?? null, km: b.distanceKm })
    || a.shopName.localeCompare(b.shopName));
}
