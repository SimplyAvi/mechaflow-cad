// "Find nearby stores online" as a user meets it, with the network stubbed. It is off until
// turned on, asks only about a rounded place, and puts what it finds in the directory as
// unverified. The stores are made up.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShop } from '../shops/schema';
import { shopStore } from '../shops/store';
import { useShops } from '../shops/useShops';
import { memoryProject } from '../test/memoryDirectory';
import { UnitsProvider } from '../units/UnitsContext';
import { NearbyStores } from './NearbyStores';
import { osmStoreProvider } from './osmStores';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const result = (id: number, over: Record<string, unknown> = {}) => ({
  osm_type: 'node', osm_id: id, category: 'shop', type: 'hardware', lat: String(40.01 + id / 10_000), lon: '-105.27', name: `Example Hardware ${id} (made up)`,
  address: { road: 'Sample Street', city: 'Exampleton' }, extratags: { phone: '+1 555-0100' }, ...over,
});

function Harness({ shared, makeProvider, now }: { shared: () => ReturnType<typeof memoryProject>['directory']; makeProvider: Parameters<typeof NearbyStores>[0]['makeProvider']; now?: () => Date }) {
  const shops = useShops(shared);
  return shops.status === 'ready' ? <NearbyStores shops={shops} today="2026-12-17" makeProvider={makeProvider} now={now} /> : <p>Reading…</p>;
}

async function open({ located = true, enabled = false, answers = {} as Record<string, unknown[] | number>, now = () => new Date('2026-12-17T10:00:00Z'), system = 'metric' as 'metric' | 'us' } = {}) {
  const memory = memoryProject();
  await shopStore(memory.directory).change(directory => ({
    ...directory, ...located && { location: { latitudeDeg: 40.01512, longitudeDeg: -105.26987, label: '' } },
    ...enabled && { lookup: { enabled: true, area: 'about-10-km' as const, serviceUrl: null, recent: [] } },
  }));
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[decodeURIComponent(new URL(String(input)).searchParams.get('q')!)] ?? [];
    return typeof answer === 'number' ? new Response('', { status: answer }) : new Response(JSON.stringify(answer), { status: 200 });
  });
  const makeProvider = (serviceUrl: string | null) => osmStoreProvider({ serviceUrl, fetch: fetch as unknown as typeof globalThis.fetch, sleep: async () => {} });
  const user = userEvent.setup();
  render(<UnitsProvider system={system}><Harness shared={() => memory.directory} makeProvider={makeProvider} now={now} /></UnitsProvider>);
  await screen.findByRole('heading', { name: 'Find nearby stores online' });
  return { memory, user, fetch };
}
const saved = async (memory: ReturnType<typeof memoryProject>) => shopStore(memory.directory).load();
const find = () => screen.getByRole('button', { name: /Find nearby stores|Finding stores/ });

describe('Find nearby stores online', () => {
  it('is off by default: it says nothing is sent, and no request is made however the page is used', async () => {
    const { user, fetch } = await open();
    const toggle = screen.getByRole('switch', { name: 'Allow looking up stores online' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/Off\. Nothing is sent/)).toBeVisible();
    expect(find()).toBeDisabled();
    await user.click(find());
    await user.click(screen.getByText('Advanced: use a different server'));
    await user.click(screen.getByText('The requests, exactly'));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says exactly what is sent and to whom, before it is turned on', async () => {
    await open();
    const sends = screen.getByRole('group', { name: 'What is sent' }) ?? screen.getByLabelText('What is sent');
    expect(sends).toHaveTextContent('nominatim.openstreetmap.org, run by the OpenStreetMap Foundation');
    expect(sends).toHaveTextContent('hardware stores, home-improvement stores, trade suppliers, electronics suppliers and electrical suppliers');
    expect(sends).toHaveTextContent('5 searches one second apart');
    expect(sends).toHaveTextContent('about 33 km across');
    expect(sends).toHaveTextContent('IP address');
    expect(sends).toHaveTextContent('Not sentYour exact location, your designs and parts, your shops, your name or any account');
  });

  it('offers a rounded location, shows it beside the exact one it hides, and lists the requests as they will go', async () => {
    const { user } = await open();
    expect(screen.getByText(/Your location is sent as 40\.0, -105\.3, not as 40\.01512, -105\.26987/)).toBeVisible();
    const requests = screen.getByLabelText('The requests that would be made');
    expect(requests).toHaveTextContent('GET https://nominatim.openstreetmap.org/search?');
    expect(requests.textContent).toContain('shop%3Dhardware');
    expect(requests.textContent).not.toMatch(/40\.015|105\.269/);
    await user.click(screen.getByRole('radio', { name: 'About 1 km' }));
    expect(await screen.findByText(/Your location is sent as 40\.02, -105\.27,/)).toBeVisible();
  });

  it('keeps the choice in the workspace folder, and turning it on asks nothing', async () => {
    const { memory, user, fetch } = await open();
    await user.click(screen.getByRole('switch', { name: 'Allow looking up stores online' }));
    await waitFor(async () => expect((await saved(memory)).lookup).toMatchObject({ enabled: true, area: 'about-10-km', serviceUrl: null }));
    expect(screen.getByRole('switch', { name: 'Allow looking up stores online' })).toBeChecked();
    expect(find()).toBeEnabled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('needs a location, and says to set one', async () => {
    const { fetch } = await open({ located: false, enabled: true });
    expect(find()).toBeDisabled();
    expect(screen.getByText('Set your location first.')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('asks only about the rounded place, then lists what it found as unverified, from OpenStreetMap, with the day', async () => {
    const { memory, user, fetch } = await open({
      enabled: true,
      answers: { '[shop=hardware]': [result(1), result(2, { extratags: null })], '[shop=trade]': [result(3, { type: 'trade' })] },
    });
    await user.click(find());
    await waitFor(() => expect(screen.getByRole('status', { name: '' })).toHaveTextContent(/Added 3 stores/));
    expect(fetch).toHaveBeenCalledTimes(5);
    for (const [url] of fetch.mock.calls) {
      const sent = decodeURIComponent(String(url));
      expect(sent).not.toMatch(/40\.015|105\.269|40\.0151|-105\.27(?!\d)/);
      expect(new URL(String(url)).searchParams.get('viewbox')).toMatch(/^-105\.4\d*,40\.15,-105\.1\d*,39\.85$/);
    }
    const { shops, lookup } = await saved(memory);
    expect(shops).toHaveLength(3);
    expect(shops.find(shop => shop.id === 'osm-node-1')).toMatchObject({
      id: 'osm-node-1', kind: 'hardware', asOf: '2026-12-17', phone: '+1 555-0100', email: '',
      source: { service: 'openstreetmap', reference: 'node/1', tag: 'shop=hardware', fetchedOn: '2026-12-17', confirmedOn: null },
    });
    expect(shops.find(shop => shop.id === 'osm-node-3')!.source!.tag).toBe('shop=trade');
    expect(lookup!.recent).toEqual([{ cell: '40.0, -105.3', area: 'about-10-km', at: '2026-12-17T10:00:00.000Z', found: 3 }]);
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('They are marked unverified: call to confirm they exist, their hours and what they stock.');
    expect(screen.getByRole('button', { name: /Remove 3 unverified stores/ })).toBeVisible();
    // The precise location is still where it was, and is in nothing that was sent.
    expect((await saved(memory)).location).toMatchObject({ latitudeDeg: 40.01512, longitudeDeg: -105.26987 });
  });

  it('also looks for electronics and electrical suppliers, and keeps what it finds as that kind of store, unverified', async () => {
    const { memory, user, fetch } = await open({
      enabled: true,
      answers: {
        '[shop=electronics]': [result(7, { type: 'electronics', name: 'Example Electronics 7 (made up)' })],
        '[shop=electrical]': [result(8, { type: 'electrical', name: 'Example Electrical 8 (made up)' })],
      },
    });
    await user.click(screen.getByText('The requests, exactly'));
    expect(screen.getByLabelText('The requests that would be made').textContent).toMatch(/shop%3Delectronics[\s\S]*shop%3Delectrical/);
    await user.click(find());
    await waitFor(() => expect(screen.getByRole('status', { name: '' })).toHaveTextContent(/Added 2 stores/));
    expect(fetch).toHaveBeenCalledTimes(5);
    const { shops } = await saved(memory);
    expect(shops.find(shop => shop.id === 'osm-node-7')).toMatchObject({ kind: 'electronics', source: { tag: 'shop=electronics', confirmedOn: null } });
    expect(shops.find(shop => shop.id === 'osm-node-8')).toMatchObject({ kind: 'electrical', source: { tag: 'shop=electrical', confirmedOn: null } });
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('They are marked unverified');
  });

  it('does not ask the same area twice in a day, as the service requires', async () => {
    const { user, fetch } = await open({ enabled: true, answers: { '[shop=hardware]': [result(1)] } });
    await user.click(find());
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
    await user.click(find());
    expect(await screen.findByText(/You already searched this area/)).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('may ask again after a day', async () => {
    let clock = new Date('2026-12-17T10:00:00Z');
    const { user, fetch } = await open({ enabled: true, answers: { '[shop=hardware]': [result(1)] }, now: () => clock });
    await user.click(find());
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
    clock = new Date('2026-12-18T10:30:00Z');
    await user.click(find());
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(10));
  });

  it('leaves a store the user changed or confirmed as it was', async () => {
    const memory = memoryProject();
    const mine = readShop({
      id: 'osm-node-1', name: 'My own name for it', kind: 'hardware', asOf: '2026-12-01', provenance: 'user-entered', phone: 'my number',
      source: { service: 'openstreetmap', reference: 'node/1', tag: 'shop=hardware', fetchedOn: '2026-12-01', confirmedOn: null },
    });
    await shopStore(memory.directory).change(() => ({
      location: { latitudeDeg: 40.01512, longitudeDeg: -105.26987, label: '' }, shops: [mine], lookup: { enabled: true, area: 'about-10-km', serviceUrl: null, recent: [] },
    }));
    const fetch = vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(decodeURIComponent(new URL(String(input)).searchParams.get('q')!) === '[shop=hardware]' ? [result(1, { name: 'Renamed By The Map' })] : []), { status: 200 }));
    const provider = () => osmStoreProvider({ fetch: fetch as unknown as typeof globalThis.fetch, sleep: async () => {} });
    const user = userEvent.setup();
    render(<UnitsProvider system="metric"><Harness shared={() => memory.directory} makeProvider={provider} /></UnitsProvider>);
    await user.click(await screen.findByRole('button', { name: 'Find nearby stores' }));
    await waitFor(() => expect(screen.getByRole('status', { name: '' })).toHaveTextContent(/Left 1 you changed or confirmed as they were/));
    const [only] = (await saved(memory)).shops;
    expect(only).toMatchObject({ name: 'My own name for it', phone: 'my number' });
    expect((await saved(memory)).shops).toHaveLength(1);
  });

  it('says what could not be asked and does not remember the area, so it can be tried again', async () => {
    const { memory, user, fetch } = await open({ enabled: true, answers: { '[shop=hardware]': [result(1)], '[shop=trade]': 429 } });
    await user.click(find());
    expect(await screen.findByRole('alert')).toHaveTextContent(/trade suppliers: nominatim\.openstreetmap\.org says there have been too many requests/);
    expect((await saved(memory)).shops).toHaveLength(1);
    expect((await saved(memory)).lookup!.recent).toEqual([]);
    await user.click(find());
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(10));
  });

  it('says so when nothing is listed, without saying there is none', async () => {
    const { user } = await open({ enabled: true });
    await user.click(find());
    expect(await screen.findByText(/lists no store of these kinds in this area: hardware stores, home-improvement stores, trade suppliers, electronics suppliers and electrical suppliers\. That does not mean there is none\./)).toBeVisible();
  });

  it('removes only the stores nobody has checked, after asking', async () => {
    const { memory, user } = await open({ enabled: true, answers: { '[shop=hardware]': [result(1), result(2)] } });
    await user.click(find());
    await user.click(await screen.findByRole('button', { name: /Remove 2 unverified stores/ }));
    await user.click(screen.getByRole('button', { name: 'Keep them' }));
    expect((await saved(memory)).shops).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /Remove 2 unverified stores/ }));
    await user.click(screen.getByRole('button', { name: 'Remove 2 unverified stores' }));
    await waitFor(async () => expect((await saved(memory)).shops).toHaveLength(0));
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Removed 2 unverified stores.');
  });

  it('can be pointed at another https server, never a plain one, and says where requests then go', async () => {
    const { memory, user, fetch } = await open({ enabled: true, answers: {} });
    await user.click(screen.getByText('Advanced: use a different server'));
    const address = screen.getByRole('textbox', { name: 'Search server address' });
    await user.type(address, 'http://geo.example.invalid');
    await user.click(screen.getByRole('button', { name: 'Use this server' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('must start with https://');
    await user.clear(address);
    await user.type(address, 'https://geo.example.invalid');
    await user.click(screen.getByRole('button', { name: 'Use this server' }));
    await waitFor(async () => expect((await saved(memory)).lookup!.serviceUrl).toBe('https://geo.example.invalid'));
    expect(screen.getByRole('group', { name: 'What is sent' })).toHaveTextContent('geo.example.invalid, a server you chose');
    await user.click(find());
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(new URL(String(fetch.mock.calls[0]![0])).host).toBe('geo.example.invalid');
  });

  it('shows its sizes in miles under US customary units', async () => {
    await open({ system: 'us' });
    expect(screen.getByRole('radio', { name: /About 6\.2 mi/ })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'What is sent' })).getByText(/about \d+ mi across/)).toBeVisible();
  });

  it('credits the data and links its licence and the server’s policy', async () => {
    await open();
    expect(screen.getByText(/OpenStreetMap contributors/)).toBeVisible();
    expect(screen.getByRole('link', { name: /licence/ })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    expect(screen.getByRole('link', { name: /usage policy/ })).toHaveAttribute('href', 'https://operations.osmfoundation.org/policies/nominatim/');
  });
});
