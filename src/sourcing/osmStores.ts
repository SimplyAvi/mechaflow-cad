/* Hardware stores near the user, from OpenStreetMap's public Nominatim search, as the opt-in
 * `StoreLookupProvider` of `providers.ts`. Nothing here runs until the user has turned the
 * lookup on, and what it sends is only the rounded location the caller gives it and the words
 * of the search.
 *
 * Why Nominatim and not Overpass: the main Overpass server's policy discourages use by apps
 * and its public Nominatim policy allows a search the user starts, a moderate number of users,
 * an identifying User-Agent, at most one request a second, attribution and a way to switch the
 * server without a new version. Those terms are summarised, with their links and the date they
 * were read, in docs/shop-directory.md#finding-stores-online. */

import type { Coordinates, CoarseArea } from '../shops/schema';
import { coarseAreas } from '../shops/schema';
import { listOf, storeTags, storeTypeNames, storeTypes, type StoreType } from '../shops/storeTypes';
import type { LookupProblem, StoreLookupProvider, StoreLookupRequest } from './providers';

export const OSM_PROVIDER_ID = 'openstreetmap-nominatim';
export const OSM_SERVICE_URL = 'https://nominatim.openstreetmap.org';
/** A generic name for the app and where to read about it, never a person. A page cannot set it (browsers drop it), so the
 *  desktop shell puts it on these requests (`desktop/request-identity.cjs`); in a browser the service sees the page's own address instead. */
export const USER_AGENT = 'MechaFlow-CAD (+https://github.com/SimplyAvi/mechaflow-cad)';
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors, available under the Open Database Licence (ODbL)';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const OSM_POLICY_URL = 'https://operations.osmfoundation.org/policies/nominatim/';
/** The service allows one request a second at most. */
export const MIN_GAP_MS = 1100;
/** Half the width of the search area, in degrees: about 17 km north to south. */
export const HALF_BOX_DEG = 0.15;
/** Results asked for from each search. */
export const PER_SEARCH = 20;
const REQUEST_TIMEOUT_MS = 15_000;

/** The user's place rounded to the grid of the chosen precision. This is the only place the search ever uses. */
export function coarsePoint(location: Coordinates, area: CoarseArea): Coordinates {
  const step = coarseAreas[area].stepDeg, decimals = area === 'about-10-km' ? 1 : 2;
  const round = (degrees: number) => Number((Math.round(degrees / step) * step).toFixed(decimals));
  return { latitudeDeg: Math.max(-90, Math.min(90, round(location.latitudeDeg))), longitudeDeg: Math.max(-180, Math.min(180, round(location.longitudeDeg))) };
}
export const pointText = (point: Coordinates, area: CoarseArea): string => {
  const decimals = area === 'about-10-km' ? 1 : 2;
  return `${point.latitudeDeg.toFixed(decimals)}, ${point.longitudeDeg.toFixed(decimals)}`;
};

/** The box searched, from the rounded point alone: wider in longitude toward the poles so it stays about as wide as it is tall. */
export function searchBox(around: Coordinates): { west: number; south: number; east: number; north: number } {
  const { latitudeDeg: lat, longitudeDeg: lon } = around;
  const wide = Math.min(180, HALF_BOX_DEG / Math.max(Math.cos(lat * Math.PI / 180), 0.05));
  const edge = (value: number, limit: number) => Number(Math.max(-limit, Math.min(limit, value)).toFixed(3));
  return { west: edge(lon - wide, 180), south: edge(lat - HALF_BOX_DEG, 90), east: edge(lon + wide, 180), north: edge(lat + HALF_BOX_DEG, 90) };
}

/** Nominatim's search address for one kind of store. */
export function searchAddress(serviceUrl: string, around: Coordinates, type: StoreType): string {
  const { west, south, east, north } = searchBox(around);
  const query = new URLSearchParams({
    q: `[${storeTags[type]}]`, format: 'jsonv2', viewbox: `${west},${north},${east},${south}`, bounded: '1',
    limit: String(PER_SEARCH), extratags: '1', addressdetails: '1', dedupe: '1',
  });
  return `${serviceUrl.replace(/\/+$/, '')}/search?${query}`;
}

const record = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const textOf = (value: unknown): string => typeof value === 'string' ? value : '';
/** The first of several values a mapper separated with semicolons. */
const first = (value: string): string => value.split(';')[0]!.trim();

/** One Nominatim result as the generic shape the seam checks, or null where it is not a named place of a tag we asked about. */
export function storeFromResult(result: unknown, type: StoreType): Record<string, unknown> | null {
  const item = record(result);
  if (!item) return null;
  const kind = textOf(item.osm_type), id = item.osm_id;
  const tag = `${textOf(item.category)}=${textOf(item.type)}`;
  if (!['node', 'way', 'relation'].includes(kind) || typeof id !== 'number' || tag !== storeTags[type]) return null;
  const latitudeDeg = Number(item.lat), longitudeDeg = Number(item.lon);
  const extra = record(item.extratags) ?? {}, address = record(item.address) ?? {};
  const street = [textOf(address.house_number), textOf(address.road)].filter(Boolean).join(' ');
  const town = textOf(address.city) || textOf(address.town) || textOf(address.village) || textOf(address.suburb) || textOf(address.municipality);
  const pick = (...keys: string[]) => first(keys.map(key => textOf(extra[key])).find(Boolean) ?? '');
  return {
    reference: `${kind}/${id}`, tag, name: textOf(item.name), latitudeDeg, longitudeDeg,
    address: [street, town].filter(Boolean).join(', '),
    phone: pick('phone', 'contact:phone'), email: pick('email', 'contact:email'), website: pick('website', 'contact:website'),
    hours: pick('opening_hours'),
  };
}

export interface OsmOptions {
  /** Another server that answers like Nominatim. Defaults to the public one. */
  serviceUrl?: string | null;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const hostOf = (serviceUrl: string) => new URL(serviceUrl).host;

const reasons = (status: number, host: string): string =>
  status === 429 ? `${host} says there have been too many requests. Try again later.`
    : status === 403 ? `${host} refused the request. Try again later, or use a different server in Advanced.`
      : `${host} answered with an error (${status}).`;

export function osmStoreProvider({ serviceUrl, fetch: request = (...args) => fetch(...args), sleep = wait }: OsmOptions = {}): StoreLookupProvider {
  const base = serviceUrl || OSM_SERVICE_URL, host = hostOf(base);
  const operator = host === hostOf(OSM_SERVICE_URL) ? 'run by the OpenStreetMap Foundation' : 'a server you chose';
  return {
    id: OSM_PROVIDER_ID,
    name: `Find nearby stores (${host})`,
    sends: `Your location, rounded to about 10 km or about 1 km as you choose, as the area to search, and the kinds of store asked for (${listOf(storeTypes.map(type => storeTypeNames[type].many))}), to ${host}, ${operator}. `
      + 'Nothing about your designs, parts, shops, name or exact location is sent. Like any web request it carries your IP address and the address of this page.',
    attribution: OSM_ATTRIBUTION,

    describe: ({ around, types }: StoreLookupRequest) => types.map(type => `GET ${searchAddress(base, around, type)}`),

    async lookupStores({ around, types }: StoreLookupRequest, signal?: AbortSignal) {
      const stores: unknown[] = [], problems: LookupProblem[] = [];
      for (const [index, type] of types.entries()) {
        // The service allows one request a second, from every user of the app together.
        if (index > 0) await sleep(MIN_GAP_MS);
        signal?.throwIfAborted();
        const timeout = new AbortController(), timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
        const stop = () => timeout.abort();
        signal?.addEventListener('abort', stop, { once: true });
        try {
          const response = await request(searchAddress(base, around, type), {
            method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', signal: timeout.signal,
          });
          if (!response.ok) { problems.push({ type, reason: reasons(response.status, host) }); continue; }
          const answer: unknown = await response.json();
          if (!Array.isArray(answer)) { problems.push({ type, reason: `${host} gave an answer this version cannot read.` }); continue; }
          for (const result of answer) {
            const store = storeFromResult(result, type);
            if (store) stores.push(store);
          }
        } catch (cause) {
          if (signal?.aborted) throw cause;
          problems.push({ type, reason: timeout.signal.aborted ? `${host} did not answer in time.` : `${host} could not be reached. Check your connection.` });
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', stop);
        }
      }
      return { stores, problems };
    },
  };
}

export const typesSearched = (types: readonly StoreType[]): string => types.map(type => storeTypeNames[type].many).join(', ');
