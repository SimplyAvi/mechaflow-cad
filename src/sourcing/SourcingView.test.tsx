// The sourcing view as a user meets it, with imported shapes so no kernel is needed. Every
// shop here is synthetic test data.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import electronicsPack from '../../tests/fixtures/shops/synthetic-electronics-suppliers.json';
import hardwarePack from '../../tests/fixtures/shops/synthetic-hardware-store.json';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { insertPart, newAssembly, newPart, type CadDocument, type PartDocument } from '../precision/documents';
import { connectPins } from '../precision/wiring';
import { setProcess } from '../precision/printing';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { readShops } from '../shops/schema';
import { shopStore, sourcingStore } from '../shops/store';
import { memoryProject } from '../test/memoryDirectory';
import { OSM_PIN } from '../test/osmFixture';
import { UnitsProvider } from '../units/UnitsContext';
import type { UnitSystem } from '../units/units';
import { SourcingView } from './SourcingView';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const petg = { materialId: 'mat-petg-generic', name: 'PETG' };
const block = (name: string): PartDocument => setProcess({
  ...newPart(name), material: petg,
  features: [{ id: 'f', kind: 'imported-primitive', name: 'Block', primitive: { kind: 'box', size: [40, 30, 20] }, metadata: {} }],
  body: { id: 'b', featureId: 'f', color: '#5b7c99' },
}, 'fdm');

async function open(documents: CadDocument[], shops = readShops(pack.shops), evaluate?: () => Promise<never>, system: UnitSystem = 'metric') {
  const memory = memoryProject();
  if (shops.length) await shopStore(memory.directory).change(value => ({ ...value, shops }));
  const user = userEvent.setup();
  const openProject = async () => memory.directory, shared = () => memory.directory;
  const unused = async () => { throw Error('No kernel is needed for an imported shape.'); };
  const onOpenPart = vi.fn(), onClose = vi.fn(), onWornCheck = vi.fn<(design: CadDocument) => void>();
  render(<UnitsProvider system={system}><SourcingView onWornCheck={onWornCheck} documents={documents} activeId={documents[0]?.id ?? null} openProject={openProject} shared={shared} library={sharedView}
    evaluate={evaluate ?? unused} packetSolid={unused} meshSolid={unused} onOpenPart={onOpenPart} onClose={onClose} today="2026-12-16" /></UnitsProvider>);
  return { memory, user, onOpenPart, onClose, onWornCheck };
}
const section = (name: RegExp) => screen.getByRole('region', { name });
const field = (name: string) => screen.getByRole('textbox', { name });

describe('the sourcing view', () => {
  it('says what to do with nothing to source', async () => {
    const { user, onClose } = await open([], []);
    expect(screen.getByText(/Nothing to source yet/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close sourcing' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('makes no quote packet of a worn part until the clinician tick is given', async () => {
    const worn = { ...block('Ring'), metadata: { testRing: { measurementId: 'm', readingId: 'r', drawn: 'x', made: 'x' } } };
    const { user, onWornCheck } = await open([insertPart(insertPart(newAssembly('Rig'), worn), block('Lid'))]);
    const packet = (name: string) => screen.findByRole('button', { name });
    expect(await packet('Quote packet for Ring')).toBeDisabled();
    expect(await packet('Quote packet for all 2 parts')).toBeDisabled();
    expect(await packet('Quote packet for Lid')).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: 'A clinician will check this before anyone wears it' }));
    expect(onWornCheck).toHaveBeenCalledWith(expect.objectContaining({ name: 'Rig', metadata: expect.objectContaining({ clinicianCheck: expect.anything() }) }));
  });

  it('offers the shop directory while there are no shops', async () => {
    const { user } = await open([block('Cover')], []);
    await user.click(await screen.findByRole('button', { name: 'Open shop directory' }));
    expect(screen.getByRole('dialog', { name: 'Shop directory' })).toBeInTheDocument();
  });

  it('ranks shops for a part apart from what is bought, and keeps what is chosen', async () => {
    let design = insertPart(insertPart(newAssembly('Rig'), block('Cover')), block('Lid'));
    design = insertItem(design, 'bearing-608zz', 2);
    const { user, memory } = await open([design]);

    const shops = await screen.findByRole('list', { name: 'Shops for Cover' });
    const first = () => within(shops).getAllByRole('listitem')[0];
    expect(first()).toHaveTextContent(/Synthetic Print Bench.*Can make/);
    expect(first()).toHaveTextContent(/about \$[\d.]+ to \$[\d.]+/);
    expect(first()).toHaveTextContent('Dated 2026-12-01, valid to 2027-03-31');
    expect(section(/standard parts/i)).toHaveTextContent('608ZZ');
    expect(section(/shops for custom parts/i)).not.toHaveTextContent('608ZZ');
    expect(section(/make or buy/i)).toHaveTextContent('$3.48');
    const ranked = await screen.findByRole('list', { name: 'Shops ranked for this design' });
    // Parts are matched one at a time, and the design is counted once all are.
    await waitFor(() => expect(ranked).toHaveTextContent('Can make 2 of 2 parts'));

    await user.click(within(shops).getByRole('button', { name: /Choose Synthetic Print Bench/ }));
    await user.type(field('Needed within, days'), '30{Enter}');
    await user.type(within(screen.getByRole('article', { name: 'Cover' })).getByRole('textbox', { name: 'Pieces' }), '80{Enter}');
    expect(await within(screen.getByRole('article', { name: 'Cover' })).findByText(/is chosen for this part but cannot make it/)).toBeVisible();
    await expect.poll(async () => sourcingStore(memory.directory).load()).toMatchObject({
      neededWithinDays: 30, parts: [{ quantity: 80, pinnedShopId: 'syn-print' }],
    });
  });

  it('counts no shop’s parts for the design while one is still being matched', async () => {
    const lid: PartDocument = { ...block('Lid'), features: [{ id: 'f', kind: 'extrude', name: 'Extrude 1', sketchId: 's', depthMm: 20, metadata: {} }] };
    // The kernel never answers, so the lid stays unmatched.
    await open([insertPart(insertPart(newAssembly('Rig'), block('Cover')), lid)], undefined, () => new Promise<never>(() => {}));
    expect(await screen.findByRole('list', { name: 'Shops for Cover' })).toHaveTextContent('Can make');
    const ranked = screen.getByRole('list', { name: 'Shops ranked for this design' });
    expect(ranked).toHaveTextContent('Matching parts…');
    expect(ranked).not.toHaveTextContent(/Can make|cannot make|One order|Quote packet/);
  });

  it('refuses a number that is not one, and sends a part without a process back to be set up', async () => {
    const bare = { ...block('Bare'), manufacturing: undefined };
    const { user, onOpenPart } = await open([bare]);
    expect(await screen.findByText('Choose how this part is made first.')).toBeVisible();
    await user.type(field('Pieces'), '1.5{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('A whole number, 1 or more.');
    await user.click(screen.getByRole('button', { name: 'Open part Bare' }));
    expect(onOpenPart).toHaveBeenCalledWith(bare);
  });
});

describe('finding a shop near you', () => {
  const everyShop = () => readShops([...pack.shops, ...hardwarePack.shops]);
  const design = () => insertPart(newAssembly('Rig'), block('Cover'));
  const ranked = async () => within(await screen.findByRole('list', { name: 'Shops ranked for this design' }));
  const item = async (name: RegExp) => (await ranked()).getAllByRole('listitem').find(entry => name.test(entry.textContent ?? ''))!;
  /** What a shop card says under a label: the figure beside it. */
  const fact = (card: HTMLElement, label: string) => within(card).getByText(label, { selector: 'dt' }).nextElementSibling!.textContent;
  const where = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(await screen.findByRole('textbox', { name: 'Your location' }), '40.015, -105.27');
    await user.click(screen.getByRole('button', { name: 'Set' }));
  };

  it('shows each shop’s phone and email up front, with links that call, write and copy, and not in the fold', async () => {
    const { user } = await open([design()], everyShop());
    const print = await item(/Print Bench/);
    const call = within(print).getByRole('link', { name: 'Call +1 555 0100' });
    expect(call).toHaveAttribute('href', 'tel:+15550100');
    expect(within(print).getByRole('link', { name: 'Email quotes@print.example.invalid' })).toHaveAttribute('href', 'mailto:quotes@print.example.invalid');
    expect(within(print).getByRole('link', { name: /^Website/ })).toHaveAttribute('href', 'https://print.example.invalid');
    for (const link of within(print).getAllByRole('link')) expect(link.closest('details')).toBeNull();

    await user.click(within(print).getByRole('button', { name: 'Copy phone number of Synthetic Print Bench (test data)' }));
    expect(await navigator.clipboard.readText()).toBe('+1 555 0100');
    expect(within(print).getByRole('status')).toHaveTextContent('Copied phone number of Synthetic Print Bench (test data).');
    await user.click(within(print).getByRole('button', { name: /Copy email of/ }));
    expect(await navigator.clipboard.readText()).toBe('quotes@print.example.invalid');

    // A shop with nothing recorded says so, and does not make up a way to reach it.
    expect(within(await item(/Unstated Works/)).getByText(/No phone, email or website recorded/)).toBeVisible();
    // The cards under a part carry the contact too, outside "What it rests on".
    const cover = within(screen.getByRole('article', { name: 'Cover' }));
    const card = (await cover.findAllByRole('listitem')).find(entry => /Print Bench/.test(entry.textContent ?? ''))!;
    expect(within(card).getByRole('link', { name: 'Call +1 555 0100' }).closest('details')).toBeNull();
  });

  it('tells a hardware store from a fabrication shop and filters by kind', async () => {
    const { user } = await open([design()], everyShop());
    const list = await ranked();
    expect(list.getAllByRole('listitem')).toHaveLength(4);
    const store = await item(/Hardware Counter/);
    expect(store).toHaveTextContent('Hardware store');
    expect(fact(store, 'Supplies')).toBe('Fasteners, Bearings, Small motors, Wire and connectors');
    expect(store).toHaveTextContent('Sold over the counter, not matched to your custom parts');
    expect(store).not.toHaveTextContent('Quote packet');
    expect(await item(/Print Bench/)).toHaveTextContent('Fabrication shop');
    // The store is never offered the custom part to make.
    expect(within(screen.getByRole('article', { name: 'Cover' })).queryByText(/Hardware Counter/)).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Hardware stores' }));
    expect(list.getAllByRole('listitem')).toHaveLength(1);
    expect(list.getByRole('listitem')).toHaveTextContent('Hardware Counter');
    await user.click(screen.getByRole('radio', { name: 'Fabrication shops' }));
    expect(list.getAllByRole('listitem')).toHaveLength(3);
    expect(list.queryByText(/Hardware Counter/)).toBeNull();
  });

  it('says so when there is no store of the kind asked for', async () => {
    const { user } = await open([design()]);
    await user.click(await screen.findByRole('radio', { name: 'Hardware stores' }));
    expect(screen.getByText(/No hardware store in your directory yet/)).toBeVisible();
  });

  it('draws the shops as pins by distance and direction, with the one that has no place apart', async () => {
    const { user } = await open([design()]);
    expect(await screen.findByText('Set your location to see shops by distance and direction.')).toBeVisible();
    expect(screen.getByText('Synthetic Unstated Works (test data)', { selector: 'li' })).toBeInTheDocument();
    await where(user);

    const key = await screen.findByRole('list', { name: 'Shops on the map' });
    const entries = within(key).getAllByRole('listitem');
    expect(entries).toHaveLength(2);
    // Nearest first, with how far and which way, in kilometres.
    expect(entries[0]).toHaveTextContent(/Print Bench.*23 km E · Fabrication shop/);
    expect(entries[1]).toHaveTextContent(/Mill Room.*\d+ km N · Fabrication shop/);
    const map = screen.getByRole('img', { name: /Map of 2 shops by distance and direction from you, north up/ });
    expect(map.querySelectorAll('.shop-map-pin')).toHaveLength(2);
    const apart = screen.getByRole('heading', { name: 'Not on the map: no place listed' }).parentElement!;
    expect(apart).toHaveTextContent('Synthetic Unstated Works (test data)');
    expect(apart).not.toHaveTextContent('Print Bench');

    // Choosing a shop marks it on the map and in the list.
    await user.click(within(key).getByRole('button', { name: /Mill Room/ }));
    expect(within(key).getByRole('button', { name: /Mill Room/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await item(/Mill Room/)).toHaveAttribute('aria-current', 'true');
    expect(map.querySelectorAll('.shop-map-pin.is-selected')).toHaveLength(1);
  });

  it('reads distances in miles under US customary units, on the map, the cards and the reasons', async () => {
    const { user } = await open([design()], everyShop(), undefined, 'us');
    await where(user);
    const key = await screen.findByRole('list', { name: 'Shops on the map' });
    expect(key).toHaveTextContent(/14 mi E/);
    expect(key).not.toHaveTextContent(/\bkm\b/);
    const print = await item(/Print Bench/);
    expect(fact(print, 'Distance')).toMatch(/^\d+ mi$/);
    expect(print).not.toHaveTextContent(/\bkm\b/);
    // The charge by distance is shown by the mile too, and the part's limit is typed in miles.
    expect(print).toHaveTextContent(/per mi/);
    const cover = within(screen.getByRole('article', { name: 'Cover' }));
    await user.type(cover.getByRole('textbox', { name: 'Within, mi' }), '5{Enter}');
    expect(await cover.findAllByText(/mi away in a straight line; 5 mi at most asked/)).toHaveLength(2);
    expect(screen.getByRole('article', { name: 'Cover' })).not.toHaveTextContent(/\bkm\b/);
  });

  it('switches between pick up and deliver, and the lead times, charges and order follow', async () => {
    const { user } = await open([design()], everyShop());
    await where(user);
    await waitFor(async () => expect(await item(/Print Bench/)).toHaveTextContent('Can make 1 of 1 part'));
    const deliver = await item(/Print Bench/);
    expect(fact(deliver, 'Pick up')).toBe('yes, Weekdays 9 to 17');
    expect(fact(deliver, 'Delivery')).toMatch(/^\$6\.00 to \$8\.00 plus \$0\.10 to \$0\.20 per km, 1 to 2 days in transit$/);
    expect(fact(deliver, 'Lead time, delivered')).toBe('3 to 6 days');
    const delivered = fact(deliver, 'One order of 1 part');
    expect(screen.getByRole('radio', { name: 'Deliver' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Pick up' }));
    const pickup = await item(/Print Bench/);
    expect(fact(pickup, 'Lead time, picked up')).toBe('2 to 4 days');
    expect(fact(pickup, 'One order of 1 part')).not.toBe(delivered);
    expect(screen.getByText(/collecting the order yourself: no delivery charge and no days in transit/)).toBeVisible();
    // A shop that does not offer pickup is marked and listed after those that do.
    const mill = await item(/Mill Room/);
    expect(within(mill).getByText('No pickup')).toBeVisible();
    const order = (await ranked()).getAllByRole('listitem').map(entry => entry.querySelector('strong')!.textContent);
    expect(order.indexOf('Synthetic Mill Room (test data)')).toBeGreaterThan(order.indexOf('Synthetic Print Bench (test data)'));
    // Under a part, the shop's reasons and the estimate leave delivery out.
    const cover = within(screen.getByRole('article', { name: 'Cover' }));
    const card = (await cover.findAllByRole('listitem')).find(entry => /Print Bench/.test(entry.textContent ?? ''))!;
    expect(fact(card, 'Lead time, picked up')).toBe('2 to 4 days');
  });

  it('makes no network request and loads nothing from outside', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no network')));
    vi.stubGlobal('fetch', fetchSpy);
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const beacon = vi.fn(() => false);
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    const socket = vi.fn();
    vi.stubGlobal('WebSocket', socket);
    try {
      const { user } = await open([design()], everyShop());
      await where(user);
      await screen.findByRole('list', { name: 'Shops on the map' });
      await user.click(screen.getByRole('radio', { name: 'Pick up' }));
      await user.click(screen.getByRole('radio', { name: 'Hardware stores' }));
      await user.click(screen.getByRole('radio', { name: 'All' }));
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
      expect(beacon).not.toHaveBeenCalled();
      expect(socket).not.toHaveBeenCalled();
      // A map made of tiles would be pictures, frames or scripts from elsewhere.
      expect(document.querySelectorAll('img, iframe, script[src], link[rel="stylesheet"], svg image, object, embed')).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      delete (navigator as { sendBeacon?: unknown }).sendBeacon;
    }
  });
});


describe('where to buy the standard parts', () => {
  const rig = () => insertItem(insertItem(insertPart(newAssembly('Rig'), block('Cover')), 'bearing-608zz', 2), 'motor-nema17-17hs19-2004s1', 1);
  const located = async (shops: ReturnType<typeof readShops>) => {
    const made = await open([rig()], shops);
    await made.user.type(await screen.findByRole('textbox', { name: 'Your location' }), '40.015, -105.27');
    await made.user.click(screen.getByRole('button', { name: 'Set' }));
    return made;
  };

  it('names the kinds of store that may sell each part, never that one has it in stock, and sends nothing', async () => {
    const asked = vi.spyOn(globalThis, 'fetch');
    await open([rig()], readShops(hardwarePack.shops));
    const buy = await screen.findByRole('region', { name: 'Where to buy' });
    const bearings = within(buy).getByRole('article', { name: 'Where to buy bearings' });
    expect(bearings).toHaveTextContent('2 pieces');
    expect(bearings).toHaveTextContent('May be sold at trade suppliers and hardware stores.');
    const motors = within(buy).getByRole('article', { name: 'Where to buy motors' });
    expect(motors).toHaveTextContent('May be sold at trade suppliers and electronics suppliers.');
    expect(buy).toHaveTextContent('Nothing here says a store has a part in stock or what it costs: call to confirm.');
    expect(buy.textContent).not.toMatch(/in stock\b(?! or)|available|\$\d/i);
    // The made-up hardware counter is a hardware store: listed for bearings, not for motors, which want a trade supplier.
    const stores = within(bearings).getByRole('list', { name: 'Nearest stores for bearings' });
    expect(stores).toHaveTextContent('Synthetic Hardware Counter (test data)');
    expect(stores).toHaveTextContent('Call to confirm it has what you need.');
    expect(stores).toHaveTextContent('Your note on this store lists it among what it supplies.');
    expect(within(stores).getByRole('link', { name: 'Call +1 555 0102' })).toHaveAttribute('href', 'tel:+15550102');
    expect(within(motors).queryByRole('list')).toBeNull();
    expect(motors).toHaveTextContent('None of your listed stores is one of these kinds yet.');
    expect(within(buy).getByRole('switch', { name: 'Allow looking up stores online' })).not.toBeChecked();
    expect(asked).not.toHaveBeenCalled();
  });

  it('puts stores a lookup found in order of distance, each marked unverified with its source and day', async () => {
    const near = { ...OSM_PIN, id: 'osm-node-43', name: 'Nearer Hardware (made up)', location: { latitudeDeg: 40.0151, longitudeDeg: -105.2701 } };
    await located([...readShops(hardwarePack.shops), OSM_PIN, near]);
    const stores = within(await screen.findByRole('list', { name: 'Nearest stores for bearings' }));
    const names = stores.getAllByRole('listitem').map(entry => within(entry).getByRole('strong').textContent);
    expect(names).toEqual(['Nearer Hardware (made up)', 'Example Hardware (made up)', 'Synthetic Hardware Counter (test data)']);
    const found = stores.getAllByRole('listitem')[0]!;
    expect(found).toHaveTextContent('Unverified');
    expect(found).toHaveTextContent(/From OpenStreetMap.*fetched 2026-12-17\./);
    expect(found).toHaveTextContent('Call to confirm it exists, its hours and what it stocks.');
    expect(within(found).getByRole('link', { name: /OpenStreetMap, entry for Nearer Hardware/ })).toHaveAttribute('href', 'https://www.openstreetmap.org/node/42');
    expect(found).toHaveTextContent(/Data ©.*OpenStreetMap contributors.*ODbL\./);
    expect(stores.getAllByRole('listitem')[2]).not.toHaveTextContent('Unverified');
  });

  it('also marks an unverified store on the ranked shops', async () => {
    await located([...readShops(pack.shops), OSM_PIN]);
    const card = (await screen.findAllByRole('listitem')).find(entry => /Example Hardware \(made up\)/.test(entry.textContent ?? '') && entry.closest('ol[aria-labelledby]'))!;
    expect(card).toHaveTextContent('Unverified');
  });
});

describe('where to buy electronics, wire and connectors', () => {
  const electronics = () => ['controller-arduino-uno-r3', 'driver-pololu-a4988', 'driver-pololu-drv8825', 'supply-meanwell-lrs-150-24']
    .reduce((assembly, itemId) => insertItem(assembly, itemId, 1), newAssembly('Electronics'));
  /** Two plates joined by three wires, so the wiring has wire to cut and connectors to buy. */
  const wiredRig = () => {
    const motor = plate('Motor', [40, 40, 30], [{ id: 'drive', name: 'Drive', pins: ['V+', 'GND', 'PWM'], connector: 'JST XH', face: 'end' }]);
    const board = plate('Controller', [60, 40, 10], [{ id: 'out', name: 'Motor output', pins: ['V+', 'GND', 'PWM'], face: 'end' }]);
    return connectPins(assemblyOf([motor, [0, 0, 0]], [board, [200, 0, 0]]),
      ['V+', 'GND', 'PWM'].map(name => [{ instanceId: 'Motor', portId: 'drive', pin: name }, { instanceId: 'Controller', portId: 'out', pin: name }]));
  };

  it('names electronics and electrical suppliers for the controller, the drivers and the supply, and lists the made-up ones with contacts and pickup or delivery', async () => {
    const asked = vi.spyOn(globalThis, 'fetch');
    const { user } = await open([electronics()], readShops(electronicsPack.shops));
    await user.type(await screen.findByRole('textbox', { name: 'Your location' }), '40.015, -105.27');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    const buy = await screen.findByRole('region', { name: 'Where to buy' });
    const controller = within(buy).getByRole('article', { name: 'Where to buy controller boards' });
    expect(controller).toHaveTextContent('May be sold at electronics suppliers.');
    expect(within(buy).getByRole('article', { name: 'Where to buy stepper drivers' })).toHaveTextContent('2 pieces');
    const supply = within(buy).getByRole('article', { name: 'Where to buy power supplies' });
    expect(supply).toHaveTextContent('May be sold at electronics suppliers and electrical suppliers.');
    const stores = within(supply).getByRole('list', { name: 'Nearest stores for power supplies' });
    expect(within(stores).getAllByRole('listitem').map(entry => within(entry).getByRole('strong').textContent))
      .toEqual(['Synthetic Board and Driver Supply (test data)', 'Synthetic Switch and Fuse Counter (test data)']);
    const supplier = within(stores).getAllByRole('listitem')[0]!;
    expect(supplier).toHaveTextContent('Electronics supplier');
    expect(within(supplier).getByRole('link', { name: 'Call +1 555 0103' })).toHaveAttribute('href', 'tel:+15550103');
    expect(within(supplier).getByRole('link', { name: 'Email orders@boards.example.invalid' })).toHaveAttribute('href', 'mailto:orders@boards.example.invalid');
    expect(supplier).toHaveTextContent('Your note on this store lists it among what it supplies.');
    // The same suppliers are ranked with how an order reaches you.
    const ranked = await screen.findByRole('list', { name: 'Shops ranked for this design' });
    const card = within(ranked).getAllByRole('listitem').find(entry => /Board and Driver Supply/.test(entry.textContent ?? ''))!;
    expect(card).toHaveTextContent('Electronics supplier');
    expect(card).toHaveTextContent('Sold over the counter, not matched to your custom parts');
    expect(card).toHaveTextContent('yes, Weekdays 10 to 17');
    expect(card).toHaveTextContent('Delivery');
    expect(buy.textContent).not.toMatch(/in stock\b(?! or)|available now/i);
    expect(asked).not.toHaveBeenCalled();
  });

  it('lists the wire by gauge and colour with its cut length, and the connectors, from the wiring', async () => {
    await open([wiredRig()], readShops(electronicsPack.shops));
    const buy = await screen.findByRole('region', { name: 'Where to buy' });
    const wire = within(buy).getByRole('article', { name: 'Where to buy wire' });
    expect(wire).toHaveTextContent(/cut length/);
    const lines = within(wire).getByRole('list', { name: 'Wire to buy' });
    expect(within(lines).getAllByRole('listitem').map(entry => entry.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^\d+ AWG (red|black|yellow) wire: [\d.]+ (mm|m)$/)]));
    expect(wire).toHaveTextContent('May be sold at electronics suppliers, electrical suppliers and hardware stores.');
    const connectors = within(buy).getByRole('article', { name: 'Where to buy connectors' });
    expect(within(connectors).getByRole('list', { name: 'Connectors to buy' })).toHaveTextContent(/JST XH, 3 pins: 1 piece/);
    expect(within(wire).getByRole('list', { name: 'Nearest stores for wire' })).toHaveTextContent('Synthetic Board and Driver Supply (test data)');
  });
});
