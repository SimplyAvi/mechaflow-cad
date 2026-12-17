/* Stores a lookup found, as records in the shop directory: marked with where they came from
 * and the day, unverified, and editable like any other. Nothing here says what a store
 * stocks or charges; the provider never told us. */

import type { NearbyStore } from '../sourcing/providers';
import { distanceKm } from './estimate';
import { MAX_SHOPS, readShop, type Coordinates, type Shop, type ShopKind } from './schema';

/** Stores kept from one lookup: the nearest, so a big town does not fill the directory. */
export const MAX_FOUND = 30;

const SERVICES = { 'openstreetmap-nominatim': 'openstreetmap' } as const;

/** What a store found under this tag is kept as: an electronics or electrical supplier, or else a store that sells over the counter. */
const kindOfTag = (tag: string): ShopKind => tag === 'shop=electronics' ? 'electronics' : tag === 'shop=electrical' ? 'electrical' : 'hardware';

export function shopFromStore(store: NearbyStore): Shop {
  const service = SERVICES[store.providerId as keyof typeof SERVICES];
  if (!service) throw Error(`${store.providerId} is not a provider this version can record.`);
  return readShop({
    id: `osm-${store.reference.replace('/', '-')}`,
    name: store.name, kind: kindOfTag(store.tag), place: store.address,
    location: { latitudeDeg: store.location.latitudeDeg, longitudeDeg: store.location.longitudeDeg },
    url: store.website, email: store.email, phone: store.phone,
    asOf: store.fetchedOn, validUntil: null, provenance: 'imported',
    source: { service, reference: store.reference, tag: store.tag, fetchedOn: store.fetchedOn, confirmedOn: null },
    notes: store.hours ? `Opening hours, as OpenStreetMap had them on ${store.fetchedOn}: ${store.hours}. They may be out of date.` : '',
  });
}

/** True for a record the user has made their own, by editing it or by confirming it, so a later lookup leaves it alone. */
export const isTheirs = (shop: Shop): boolean => shop.provenance === 'user-entered' || shop.source?.confirmedOn != null;

/** The nearest `MAX_FOUND` of what was found, as records, nearest first. Without a location the order is the provider's. */
export function nearest(stores: readonly NearbyStore[], from: Coordinates | null): NearbyStore[] {
  const away = (store: NearbyStore) => from ? distanceKm(from, store.location) : 0;
  return [...stores].sort((a, b) => away(a) - away(b) || a.name.localeCompare(b.name)).slice(0, MAX_FOUND);
}

export interface Folded { shops: Shop[]; added: number; refreshed: number; kept: number; skipped: number }

/** Put found stores into the directory. A store already there is refreshed unless the user has changed or confirmed it. */
export function foldFound(mine: readonly Shop[], found: readonly Shop[]): Folded {
  const byId = new Map(found.map(shop => [shop.id, shop]));
  let refreshed = 0, kept = 0;
  const shops = mine.map(shop => {
    const again = byId.get(shop.id);
    if (!again) return shop;
    byId.delete(shop.id);
    if (isTheirs(shop)) { kept++; return shop; }
    refreshed++;
    return again;
  });
  const fresh = [...byId.values()];
  const room = Math.max(0, MAX_SHOPS - shops.length);
  return { shops: [...shops, ...fresh.slice(0, room)], added: Math.min(room, fresh.length), refreshed, kept, skipped: Math.max(0, fresh.length - room) };
}

/** Records a lookup made that nobody has changed or confirmed. */
export const unverified = (shops: readonly Shop[]): Shop[] => shops.filter(shop => shop.source !== null && !isTheirs(shop));

