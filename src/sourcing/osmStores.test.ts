// The store lookup, with the network stubbed: nothing is asked while it is off, a request carries
// only the rounded location, and what comes back is checked and marked unverified. The stores in
// these answers are made up.
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { foldFound, isTheirs, nearest, shopFromStore } from '../shops/lookupShops';
import { MAX_SHOPS, readNearbyLookup, readServiceUrl, readShop, type Coordinates, type Shop } from '../shops/schema';
import { MIN_GAP_MS, OSM_PROVIDER_ID, OSM_SERVICE_URL, USER_AGENT, coarsePoint, osmStoreProvider, searchAddress, searchBox, storeFromResult } from './osmStores';
import { askStoreProvider, readNearbyStore, readNearbyStores } from './providers';

/** Exactly where the made-up user stands. It must never appear in a request. */
const exact: Coordinates = { latitudeDeg: 40.01512, longitudeDeg: -105.26987 };
const on = new Set([OSM_PROVIDER_ID]);

const result = (over: Record<string, unknown> = {}) => ({
  osm_type: 'node', osm_id: 1001, category: 'shop', type: 'hardware', lat: '40.0162', lon: '-105.2617', name: 'Example Hardware Co (made up)',
  address: { house_number: '12', road: 'Sample Street', city: 'Exampleton' },
  extratags: { phone: '+1 555-0142; +1 555-0143', website: 'https://hardware.example.invalid/', opening_hours: 'Mo-Sa 08:00-19:00' }, ...over,
});

function service(answers: Record<string, unknown[] | number | Error>) {
  const fetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input), tag = decodeURIComponent(new URL(url).searchParams.get('q')!);
    const answer = answers[tag] ?? [];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'number') return new Response('', { status: answer });
    return new Response(JSON.stringify(answer), { status: 200 });
  });
  const sleep = vi.fn(async () => {});
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls: fetch, sleep, provider: osmStoreProvider({ fetch: fetch as unknown as typeof globalThis.fetch, sleep }) };
}

describe('the rounded place', () => {
  it('rounds to a tenth of a degree or a hundredth, and never sends more', () => {
    expect(coarsePoint(exact, 'about-10-km')).toEqual({ latitudeDeg: 40, longitudeDeg: -105.3 });
    expect(coarsePoint(exact, 'about-1-km')).toEqual({ latitudeDeg: 40.02, longitudeDeg: -105.27 });
    expect(coarsePoint({ latitudeDeg: -33.8688, longitudeDeg: 151.2093 }, 'about-10-km')).toEqual({ latitudeDeg: -33.9, longitudeDeg: 151.2 });
    expect(coarsePoint({ latitudeDeg: 89.99, longitudeDeg: 179.99 }, 'about-10-km')).toEqual({ latitudeDeg: 90, longitudeDeg: 180 });
  });

  it('searches a box about 33 km tall around the rounded point alone, wider toward the poles', () => {
    const around = coarsePoint(exact, 'about-10-km');
    const equator = searchBox({ latitudeDeg: 0, longitudeDeg: 10 }), north = searchBox({ latitudeDeg: 60, longitudeDeg: 10 });
    const box = searchBox(around);
    expect([box.south, box.north]).toEqual([39.85, 40.15]);
    expect(box.west).toBeCloseTo(-105.496, 2);
    expect(box.east).toBeCloseTo(-105.104, 2);
    expect(equator.north - equator.south).toBeCloseTo(0.3, 5);
    expect(equator.east - equator.west).toBeCloseTo(0.3, 3);
    expect(north.east - north.west).toBeGreaterThan(0.55);
    expect(searchBox({ latitudeDeg: 90, longitudeDeg: 179.9 })).toMatchObject({ north: 90, east: 180 });
  });

  it('asks for one kind of store, bounded to the box, with a small limit', () => {
    const address = new URL(searchAddress(`${OSM_SERVICE_URL}/`, { latitudeDeg: 40, longitudeDeg: -105.3 }, 'hardware'));
    expect(`${address.origin}${address.pathname}`).toBe('https://nominatim.openstreetmap.org/search');
    expect(Object.fromEntries(address.searchParams)).toMatchObject({ q: '[shop=hardware]', bounded: '1', limit: '20', format: 'jsonv2' });
    expect(new URL(searchAddress(OSM_SERVICE_URL, { latitudeDeg: 40, longitudeDeg: -105.3 }, 'trade')).searchParams.get('q')).toBe('[shop=trade]');
  });
});

describe('asking the service', () => {
  it('sends only the rounded place and the words of the search, as a plain request with no account', async () => {
    const { provider, calls } = service({ '[shop=hardware]': [result()] });
    const around = coarsePoint(exact, 'about-10-km');
    await provider.lookupStores({ around, types: ['hardware', 'diy', 'trade'] });
    expect(calls).toHaveBeenCalledTimes(3);
    for (const [url, init] of calls.mock.calls) {
      const sent = decodeURIComponent(String(url));
      expect(new URL(String(url)).host).toBe('nominatim.openstreetmap.org');
      for (const secret of ['40.0151', '105.2698', '40.01512', '105.26987', '-105.27']) expect(sent).not.toContain(secret);
      expect(JSON.stringify(init)).not.toMatch(/40\.015|105\.26/);
      // A plain request: nothing a browser would have to ask the service's permission for first.
      expect((init as RequestInit).headers).toEqual({ Accept: 'application/json' });
      expect((init as RequestInit).credentials).toBe('omit');
      expect((init as RequestInit).method).toBe('GET');
      expect((init as RequestInit).body).toBeUndefined();
    }
  });

  it('waits more than a second between searches, so the service’s limit is kept', async () => {
    const { provider, sleep } = service({});
    await provider.lookupStores({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware', 'diy', 'trade'] });
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(MIN_GAP_MS);
    expect(MIN_GAP_MS).toBeGreaterThanOrEqual(1000);
  });

  it('says in words what is sent, to whom, and lists the requests exactly', () => {
    const { provider } = service({});
    expect(provider.sends).toMatch(/nominatim\.openstreetmap\.org, run by the OpenStreetMap Foundation/);
    expect(provider.sends).toMatch(/rounded/);
    expect(provider.sends).toMatch(/exact location is sent|exact location/);
    expect(provider.attribution).toMatch(/OpenStreetMap contributors/);
    const lines = provider.describe({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware', 'trade'] });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^GET https:\/\/nominatim\.openstreetmap\.org\/search\?/);
  });

  it('searches electronics and electrical stores under their own tags, and says it does', () => {
    const around = { latitudeDeg: 40, longitudeDeg: -105.3 };
    expect(new URL(searchAddress(OSM_SERVICE_URL, around, 'electronics')).searchParams.get('q')).toBe('[shop=electronics]');
    expect(new URL(searchAddress(OSM_SERVICE_URL, around, 'electrical')).searchParams.get('q')).toBe('[shop=electrical]');
    const { provider } = service({});
    expect(provider.sends).toMatch(/electronics suppliers and electrical suppliers/);
    expect(storeFromResult({ osm_type: 'node', osm_id: 5, category: 'shop', type: 'electronics', lat: '40.1', lon: '-105.3', name: 'Example Electronics (made up)' }, 'electronics'))
      .toMatchObject({ reference: 'node/5', tag: 'shop=electronics' });
    // A result under another tag than the one asked about is not taken for it.
    expect(storeFromResult({ osm_type: 'node', osm_id: 6, category: 'shop', type: 'electrical', lat: '40.1', lon: '-105.3', name: 'Example (made up)' }, 'electronics')).toBeNull();
  });

  it('can be pointed at another server, which it then names instead', () => {
    const own = osmStoreProvider({ serviceUrl: 'https://geo.example.invalid/nominatim' });
    expect(own.sends).toContain('geo.example.invalid');
    expect(own.sends).not.toContain('OpenStreetMap Foundation');
    expect(own.describe({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware'] })[0]).toMatch(/^GET https:\/\/geo\.example\.invalid\/nominatim\/search\?/);
  });

  it('reads what comes back, keeping only named places of the kind it asked for', async () => {
    const { provider } = service({
      '[shop=hardware]': [result(), result({ osm_id: 1002, type: 'florist' }), result({ osm_id: 1003, name: '' }), 'not an object', null],
      '[shop=doityourself]': [result({ osm_type: 'way', osm_id: 2001, type: 'doityourself', name: 'Example Home Centre (made up)', extratags: null })],
    });
    const found = await provider.lookupStores({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware', 'diy'] });
    expect(found.problems).toEqual([]);
    expect(found.stores).toHaveLength(3);
    expect(storeFromResult(result(), 'hardware')).toMatchObject({
      reference: 'node/1001', tag: 'shop=hardware', address: '12 Sample Street, Exampleton', phone: '+1 555-0142', website: 'https://hardware.example.invalid/', hours: 'Mo-Sa 08:00-19:00', email: '',
    });
    expect(storeFromResult(result(), 'diy')).toBeNull();
  });

  it.each([
    [429, /too many requests/],
    [403, /refused/],
    [500, /error \(500\)/],
  ])('reports status %i and carries on with the other searches', async (status, reason) => {
    const { provider, calls } = service({ '[shop=hardware]': status, '[shop=trade]': [result({ type: 'trade', osm_id: 3001 })] });
    const found = await provider.lookupStores({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware', 'trade'] });
    expect(calls).toHaveBeenCalledTimes(2);
    expect(found.problems).toEqual([{ type: 'hardware', reason: expect.stringMatching(reason) }]);
    expect(found.stores).toHaveLength(1);
  });

  it('reports a server that cannot be reached and an answer it cannot read, without throwing', async () => {
    const down = service({ '[shop=hardware]': new TypeError('Failed to fetch') });
    const found = await down.provider.lookupStores({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware'] });
    expect(found.problems[0]!.reason).toMatch(/could not be reached/);
    const odd = osmStoreProvider({ fetch: (async () => new Response('{"error":"x"}', { status: 200 })) as unknown as typeof fetch, sleep: async () => {} });
    expect((await odd.lookupStores({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware'] })).problems[0]!.reason).toMatch(/cannot read/);
  });

  it('stops when told to, and says nothing was found rather than something partial', async () => {
    const control = new AbortController();
    const { provider } = service({});
    control.abort();
    await expect(provider.lookupStores({ around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware'] }, control.signal)).rejects.toBeDefined();
  });
});

describe('the opt-in seam', () => {
  const request = { around: { latitudeDeg: 40, longitudeDeg: -105.3 }, types: ['hardware'] as const };

  it('makes no request for a provider that is off, and says so', async () => {
    const { provider, calls, sleep } = service({ '[shop=hardware]': [result()] });
    await expect(askStoreProvider(provider, request, new Set(), '2026-12-17')).rejects.toThrow(/is not turned on, so nothing was sent/);
    expect(calls).not.toHaveBeenCalled();
    expect(sleep).not.toHaveBeenCalled();
  });

  it('marks every store with its provider and the day, and checks each record', async () => {
    const { provider } = service({ '[shop=hardware]': [
      result(),
      result({ osm_id: 1004, name: 'Bad Link Hardware', extratags: { website: 'javascript:alert(1)', email: 'hello@hardware.example.invalid' } }),
      result({ osm_id: 1005, name: 'Line\nBreak\tHardware', lat: '95' }),
      result({ osm_id: 1001 }),
    ] });
    const { stores } = await askStoreProvider(provider, request, on, '2026-12-17');
    expect(stores.map(store => store.reference)).toEqual(['node/1001', 'node/1004']);
    expect(stores[0]).toMatchObject({ providerId: OSM_PROVIDER_ID, fetchedOn: '2026-12-17', name: 'Example Hardware Co (made up)' });
    expect(stores[1]).toMatchObject({ website: '', email: 'hello@hardware.example.invalid' });
  });

  it('refuses a record with a field it does not know, and keeps the rest', () => {
    expect(() => readNearbyStore({ reference: 'node/1', tag: 'shop=hardware', name: 'A', latitudeDeg: 1, longitudeDeg: 1, stock: 'yes' }, 'p', '2026-12-17')).toThrow(/field this version does not know: stock/);
    expect(readNearbyStores([{ reference: 'node/1', tag: 'shop=hardware', name: 'A', latitudeDeg: 1, longitudeDeg: 1 }, { reference: 'x' }], 'p', '2026-12-17')).toHaveLength(1);
  });
});

/** A found store, as the lookup makes it. */
const store = (id: number, over: Partial<Parameters<typeof shopFromStore>[0]> = {}) => shopFromStore({
  providerId: OSM_PROVIDER_ID, reference: `node/${id}`, tag: 'shop=hardware', name: `Store ${id}`, location: { latitudeDeg: 40 + id / 1000, longitudeDeg: -105.3 },
  address: '', phone: '', email: '', website: '', hours: '', fetchedOn: '2026-12-17', ...over,
});

describe('stores in the directory', () => {
  it('are marked with their source and day, unverified, and carry only what the data had', () => {
    const shop = store(7, { phone: '+1 555-0142', hours: 'Mo-Fr 09:00-17:00', address: '1 Sample Street, Exampleton' });
    expect(shop).toMatchObject({
      id: 'osm-node-7', kind: 'hardware', asOf: '2026-12-17', provenance: 'imported', place: '1 Sample Street, Exampleton', phone: '+1 555-0142', email: '', url: '',
      source: { service: 'openstreetmap', reference: 'node/7', tag: 'shop=hardware', fetchedOn: '2026-12-17', confirmedOn: null },
    });
    expect(shop.notes).toMatch(/Opening hours, as OpenStreetMap had them on 2026-12-17: Mo-Fr 09:00-17:00\. They may be out of date\./);
    expect(shop.pickup).toBeNull();
    expect(shop.delivery).toBeNull();
    expect(shop.supplies).toEqual([]);
    expect(store(8).notes).toBe('');
  });

  it('survive being read again, and a source that is not understood is refused', () => {
    const shop = store(7);
    expect(readShop(JSON.parse(JSON.stringify(shop)))).toEqual(shop);
    expect(() => readShop({ ...shop, source: { ...shop.source, service: 'elsewhere' } })).toThrow(/source must be openstreetmap/);
    expect(() => readShop({ ...shop, source: { ...shop.source, reference: 'shop 7' } })).toThrow(/node\/123/);
    expect(() => readShop({ ...shop, source: { ...shop.source, extra: 1 } })).toThrow(/does not know: extra/);
    expect(readShop({ ...shop, source: undefined }).source).toBeNull();
  });

  it('keep the nearest few, nearest first', () => {
    const many = Array.from({ length: 45 }, (_, index) => ({ ...store(index + 1), index })).map(({ id, source, location }) => ({
      providerId: OSM_PROVIDER_ID, reference: source!.reference, tag: source!.tag, name: id, location: location!, address: '', phone: '', email: '', website: '', hours: '', fetchedOn: '2026-12-17',
    }));
    const near = nearest(many, { latitudeDeg: 40, longitudeDeg: -105.3 });
    expect(near).toHaveLength(30);
    expect(near[0]!.name).toBe('osm-node-1');
    expect(near.at(-1)!.name).toBe('osm-node-30');
  });

  it('are refreshed by a later lookup, but never over a store the user changed or confirmed', () => {
    const plain = store(1, { name: 'Old name' }), edited: Shop = { ...store(2), provenance: 'user-entered', phone: 'mine' };
    const confirmed: Shop = { ...store(3), source: { ...store(3).source!, confirmedOn: '2026-12-18' } };
    expect([plain, edited, confirmed].map(isTheirs)).toEqual([false, true, true]);
    const folded = foldFound([plain, edited, confirmed], [store(1, { name: 'New name' }), store(2), store(3), store(4)]);
    expect(folded).toMatchObject({ added: 1, refreshed: 1, kept: 2, skipped: 0 });
    expect(folded.shops.map(shop => shop.name)).toEqual(['New name', edited.name, confirmed.name, 'Store 4']);
    expect(folded.shops[1]!.phone).toBe('mine');
  });

  it('stop at the directory’s size rather than past it', () => {
    const full = Array.from({ length: MAX_SHOPS - 1 }, (_, index) => store(index + 10_000));
    const folded = foldFound(full, [store(1), store(2), store(3)]);
    expect(folded.shops).toHaveLength(MAX_SHOPS);
    expect(folded).toMatchObject({ added: 1, skipped: 2 });
  });
});

describe('the choice to look stores up', () => {
  it('is off unless the file says it is on, and a server must be https', () => {
    expect(readNearbyLookup(undefined)).toBeNull();
    expect(readNearbyLookup({ enabled: true, area: 'about-1-km', serviceUrl: 'https://geo.example.invalid/', recent: [] })).toEqual({ enabled: true, area: 'about-1-km', serviceUrl: 'https://geo.example.invalid', recent: [] });
    expect(() => readNearbyLookup({ enabled: 'yes' })).toThrow(/true or false/);
    expect(() => readNearbyLookup({ enabled: true, area: 'exact' })).toThrow(/about-10-km/);
    expect(() => readServiceUrl('http://geo.example.invalid')).toThrow(/https/);
    expect(() => readServiceUrl('https://user:pass@geo.example.invalid')).toThrow(/no sign-in/);
    expect(() => readServiceUrl('https://geo.example.invalid/?key=1')).toThrow(/no sign-in, query/);
    expect(() => readServiceUrl('not a url')).toThrow(/web address/);
    expect(readServiceUrl('')).toBeNull();
  });
});

describe('naming the app to the service', () => {
  const identity = createRequire(import.meta.url)('../../desktop/request-identity.cjs') as { USER_AGENT: string; isStoreSearch: (url: string) => boolean; identifyStoreSearches: (session: unknown, matches?: (url: string) => boolean) => void };

  it('is a generic app name with where to read about it, the same in the desktop shell as here', () => {
    expect(USER_AGENT).toMatch(/^MechaFlow-CAD \(\+https:\/\/github\.com\/SimplyAvi\/mechaflow-cad\)$/);
    expect(identity.USER_AGENT).toBe(USER_AGENT);
  });

  it('is put by the desktop shell on the store search, which is made as the shell recognises it, and on nothing else', () => {
    for (const type of ['hardware', 'diy', 'trade'] as const) {
      expect(identity.isStoreSearch(searchAddress(OSM_SERVICE_URL, { latitudeDeg: 40, longitudeDeg: -105.3 }, type))).toBe(true);
      expect(identity.isStoreSearch(searchAddress('https://geo.example.invalid/nominatim', { latitudeDeg: 40, longitudeDeg: -105.3 }, type))).toBe(true);
    }
    for (const other of ['https://nominatim.openstreetmap.org/search?q=Boulder', 'http://localhost:47321/search?q=%5Bshop%3Dhardware%5D', 'https://example.invalid/api/search', 'not a url']) {
      expect(identity.isStoreSearch(other)).toBe(false);
    }
    let handler: ((details: { url: string; requestHeaders: Record<string, string> }, callback: (response: { requestHeaders: Record<string, string> }) => void) => void) | undefined;
    identity.identifyStoreSearches({ webRequest: { onBeforeSendHeaders: (_filter: unknown, listener: typeof handler) => { handler = listener; } } });
    const answer = (url: string) => { let got: Record<string, string> = {}; handler!({ url, requestHeaders: { Accept: 'application/json' } }, ({ requestHeaders }) => { got = requestHeaders; }); return got; };
    expect(answer(searchAddress(OSM_SERVICE_URL, { latitudeDeg: 40, longitudeDeg: -105.3 }, 'hardware'))).toEqual({ Accept: 'application/json', 'User-Agent': USER_AGENT });
    expect(answer('https://example.invalid/search?q=cats')).toEqual({ Accept: 'application/json' });
  });
});
