/* Where outside services plug in. Sourcing works entirely from the user's own figures, and
 * this file makes no network request itself. An adapter is optional, off until the user turns
 * it on, says what leaves this computer and where it goes, and only its own checked answer is
 * ever used: a quote is a quote only when it passed `readProviderQuote`, and a store is shown
 * as found only after `readNearbyStores`, as unverified. See docs/sourcing.md. */

import { calendarDate, fail, list, object, type Coordinates } from '../shops/schema';
import type { StoreType } from '../shops/storeTypes';
import type { QuotePacket } from './packet';

/** What every optional service tells the user before it is turned on. */
export interface ProviderInfo {
  id: string;
  name: string;
  /** What leaves this computer and where it goes, for the user to read before turning it on. */
  sends: string;
}

export interface QuoteProvider extends ProviderInfo {
  /** Ask for a quote. The answer is untrusted and is checked before it is shown. */
  requestQuote(packet: QuotePacket, signal?: AbortSignal): Promise<unknown>;
}

export interface ProviderQuote {
  providerId: string;
  /** The provider's own number for the quote. */
  reference: string;
  totalUsd: number;
  leadTimeDays: number | null;
  validUntil: string;
  receivedOn: string;
}

/** The adapters built into this version. */
export const quoteProviders: readonly QuoteProvider[] = [];

export function readProviderQuote(value: unknown, providerId: string, today: string): ProviderQuote {
  const quote = object(value, 'A provider’s quote', ['reference', 'totalUsd', 'leadTimeDays', 'validUntil']);
  const { reference, totalUsd, leadTimeDays } = quote;
  if (typeof reference !== 'string' || !reference.trim() || reference.length > 200) throw Error('The quote has no reference number.');
  if (typeof totalUsd !== 'number' || !Number.isFinite(totalUsd) || totalUsd <= 0) throw Error('The quote has no price.');
  if (leadTimeDays !== null && (typeof leadTimeDays !== 'number' || !Number.isFinite(leadTimeDays) || leadTimeDays < 0)) throw Error('The quote’s lead time is not a number of days.');
  const validUntil = calendarDate(quote.validUntil, 'Quote valid until');
  if (validUntil < today) throw Error(`The quote expired after ${validUntil}.`);
  return { providerId, reference: reference.trim(), totalUsd, leadTimeDays, validUntil, receivedOn: today };
}

/** Send a packet to a provider the user has turned on, and check what comes back. */
export async function askProvider(provider: QuoteProvider, packet: QuotePacket, enabled: ReadonlySet<string>, today: string, signal?: AbortSignal): Promise<ProviderQuote> {
  if (!enabled.has(provider.id)) throw Error(`${provider.name} is not turned on, so nothing was sent.`);
  return readProviderQuote(await provider.requestQuote(packet, signal), provider.id, today);
}

/* Stores near the user */

/** What a store lookup is asked. `around` is already rounded: the exact location never gets here. */
export interface StoreLookupRequest {
  around: Coordinates;
  types: readonly StoreType[];
}

/** An answer that did not come in whole: what was asked for and why it is missing. */
export interface LookupProblem { type: StoreType; reason: string }

export interface StoreLookupProvider extends ProviderInfo {
  /** The data's licence and attribution line, shown wherever its results are. */
  attribution: string;
  /** The requests exactly as they will be made, one line each, for the user to read. */
  describe(request: StoreLookupRequest): string[];
  /** Ask. The answer is untrusted: `{ stores: [...] }` in the shape `readNearbyStores` reads, and what could not be asked. */
  lookupStores(request: StoreLookupRequest, signal?: AbortSignal): Promise<{ stores: unknown[]; problems: LookupProblem[] }>;
}

/** A place a provider says sells things over a counter. Nothing here says what it stocks or charges. */
export interface NearbyStore {
  providerId: string;
  /** The provider's own identity for it, such as `node/123`. */
  reference: string;
  /** What the provider calls this kind of place, such as `shop=hardware`. */
  tag: string;
  name: string;
  location: Coordinates;
  /** Street and town as the provider has them; empty when it has none. */
  address: string;
  phone: string;
  email: string;
  website: string;
  /** Opening hours as the provider wrote them; empty when it has none. */
  hours: string;
  fetchedOn: string;
}

export interface NearbyStores { stores: NearbyStore[]; problems: LookupProblem[] }

const STORE_KEYS = ['reference', 'tag', 'name', 'latitudeDeg', 'longitudeDeg', 'address', 'phone', 'email', 'website', 'hours'];

/** Text from outside: one line, no control characters, never longer than `max`. */
function line(value: unknown, what: string, max: number): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') return fail(`${what} must be text.`);
  const clean = [...value].map(character => character.codePointAt(0)! < 32 || character === '\u007f' || character === '\u2028' || character === '\u2029' ? ' ' : character)
    .join('').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max).trim() : clean;
}

export function readNearbyStore(value: unknown, providerId: string, today: string): NearbyStore {
  const store = object(value, 'A store a provider found', STORE_KEYS);
  const reference = line(store.reference, 'A store’s reference', 40), tag = line(store.tag, 'A store’s tag', 60);
  if (!/^(node|way|relation)\/\d{1,15}$/.test(reference)) fail('A store has no usable reference.');
  if (!/^[a-z_]+=[a-z_:-]+$/.test(tag)) fail('A store has no usable tag.');
  const name = line(store.name, 'A store’s name', 200);
  if (!name) fail('A store has no name.');
  const { latitudeDeg, longitudeDeg } = store;
  if (typeof latitudeDeg !== 'number' || typeof longitudeDeg !== 'number' || !Number.isFinite(latitudeDeg) || !Number.isFinite(longitudeDeg)
    || Math.abs(latitudeDeg) > 90 || Math.abs(longitudeDeg) > 180) return fail(`${name} has no usable place.`);
  const website = line(store.website, 'A store’s website', 500);
  return {
    providerId, reference, tag, name,
    location: { latitudeDeg, longitudeDeg },
    address: line(store.address, 'A store’s address', 200),
    phone: line(store.phone, 'A store’s phone', 60),
    email: line(store.email, 'A store’s email', 200),
    // Only web addresses are kept: a link from outside is never opened as anything else.
    website: website && URL.canParse(website) && /^https?:$/.test(new URL(website).protocol) ? website : '',
    hours: line(store.hours, 'A store’s hours', 200),
    fetchedOn: today,
  };
}

/** Read what a provider found, dropping any record that is not usable rather than trusting it. */
export function readNearbyStores(value: unknown, providerId: string, today: string): NearbyStore[] {
  const found: NearbyStore[] = [], seen = new Set<string>();
  for (const item of list(value, 'The stores found', 1000)) {
    try {
      const store = readNearbyStore(item, providerId, today);
      if (!seen.has(store.reference)) { seen.add(store.reference); found.push(store); }
    } catch { /* one bad record is not a reason to refuse the rest */ }
  }
  return found;
}

/** Ask a provider the user has turned on, and check what comes back. Nothing is asked of one that is off. */
export async function askStoreProvider(provider: StoreLookupProvider, request: StoreLookupRequest, enabled: ReadonlySet<string>, today: string, signal?: AbortSignal): Promise<NearbyStores> {
  if (!enabled.has(provider.id)) throw Error(`${provider.name} is not turned on, so nothing was sent.`);
  const { stores, problems } = await provider.lookupStores(request, signal);
  return { stores: readNearbyStores(stores, provider.id, today), problems };
}
