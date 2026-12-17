// What kind of shop it is, what it supplies, and whether an order can be picked up instead of
// delivered. Every shop here is synthetic test data.
import { describe, expect, it } from 'vitest';
import electronicsPack from '../../tests/fixtures/shops/synthetic-electronics-suppliers.json';
import hardwarePack from '../../tests/fixtures/shops/synthetic-hardware-store.json';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import { estimateShop, pickupNote } from './estimate';
import { readShopFile, shopPack, shopsCsv } from './exchange';
import { shopFromStore } from './lookupShops';
import { makesToOrder, shopLead } from './match';
import { pickupState, readShop, readShops } from './schema';
import { draftOf, shopFrom } from './shopDraft';
import { storeTypeOf } from './storeTypes';

const [printShop, millShop, unstated] = readShops(pack.shops);
const [hardware] = readShops(hardwarePack.shops);
const [electronics, electrical] = readShops(electronicsPack.shops);
const TODAY = '2026-12-16';

describe('the kind of a shop', () => {
  it('reads as a fabrication shop where nothing is said, as every earlier record was', () => {
    expect(readShop({ name: 'Synthetic old record (test data)', asOf: TODAY })).toMatchObject({ kind: 'fabrication', supplies: [], pickup: null });
    expect(unstated.kind).toBe('fabrication');
  });

  it('tells a hardware store from a fabrication shop, with what it supplies', () => {
    expect(hardware).toMatchObject({ kind: 'hardware', supplies: ['Fasteners', 'Bearings', 'Small motors', 'Wire and connectors'], machines: [] });
    expect(printShop.kind).toBe('fabrication');
  });

  it('tells an electronics supplier and an electrical supplier from the rest, each with its contacts and how an order reaches you', () => {
    expect(electronics).toMatchObject({
      kind: 'electronics', phone: '+1 555 0103', email: 'orders@boards.example.invalid', pickup: { offered: true, hours: 'Weekdays 10 to 17' },
      delivery: { flatUsd: [4, 8], transitDays: [2, 4] }, machines: [],
    });
    expect(electronics.supplies).toContain('Stepper drivers');
    expect(electrical).toMatchObject({ kind: 'electrical', pickup: { offered: false } });
    expect(pickupState(electronics)).toBe('offered');
    expect(pickupState(electrical)).toBe('not-offered');
    expect(makesToOrder(electronics) || makesToOrder(electrical) || makesToOrder(hardware)).toBe(false);
    expect([electronics, electrical, hardware, printShop].map(shop => storeTypeOf(shop))).toEqual(['electronics', 'electrical', 'hardware', null]);
    expect(electronics.name).toMatch(/\(test data\)$/);
    expect(electronicsPack.name).toMatch(/None of these businesses exist/);
  });

  it('keeps a store a lookup found under an electronics or electrical tag as that kind', () => {
    const found = (tag: string, reference: string) => shopFromStore({
      providerId: 'openstreetmap-nominatim', reference, tag, name: 'Example (made up)', location: { latitudeDeg: 40, longitudeDeg: -105 },
      address: '', phone: '', email: '', website: '', hours: '', fetchedOn: TODAY,
    });
    expect(found('shop=electronics', 'node/1')).toMatchObject({ kind: 'electronics', source: { tag: 'shop=electronics', confirmedOn: null } });
    expect(found('shop=electrical', 'node/2')).toMatchObject({ kind: 'electrical' });
    expect(found('shop=trade', 'node/3')).toMatchObject({ kind: 'hardware' });
    expect(storeTypeOf(found('shop=electrical', 'node/2'))).toBe('electrical');
  });

  it.each([
    ['an unknown kind', { kind: 'warehouse' }, /kind must be one of fabrication, hardware, electronics, electrical/],
    ['pickup that does not say yes or no', { pickup: { hours: 'noon' } }, /whether it is offered/],
    ['a misspelled pickup field', { pickup: { offered: true, hour: 'noon' } }, /does not know: hour/],
    ['a supply that is not text', { supplies: [3] }, /supply must be text/],
  ])('refuses %s', (_, over, message) => {
    expect(() => readShop({ name: 'Synthetic bad (test data)', asOf: TODAY, ...over })).toThrow(message);
  });

  it('is kept through a pack, a CSV and the form', () => {
    const all = [printShop, millShop, hardware, electronics, electrical];
    expect(readShopFile(shopPack(all))).toEqual(all.map(shop => ({ ...shop, provenance: 'imported' })));
    const csv = shopsCsv(all);
    expect(csv.split('\r\n')[0]).toContain('kind,supplies,pickup,pickup_hours');
    expect(readShopFile(csv)).toEqual(all.map(shop => ({ ...shop, provenance: 'imported' })));
    for (const shop of all) expect(shopFrom(draftOf(shop))).toEqual({ ...shop, provenance: 'user-entered' });
  });

  it('reads a hand-written CSV that says yes or no, and refuses hours with no answer', () => {
    const [shop] = readShopFile('shop_name,as_of,kind,supplies,pickup,pickup_hours\nSynthetic Hand Store (test data),2026-12-10,Hardware,Screws; Nuts,YES,Mon to Sat\n');
    expect(shop).toMatchObject({ kind: 'hardware', supplies: ['Screws', 'Nuts'], pickup: { offered: true, hours: 'Mon to Sat' } });
    expect(() => readShopFile('shop_name,as_of,pickup\na,2026-12-10,maybe')).toThrow(/pickup must be yes or no/);
    expect(() => readShopFile('shop_name,as_of,pickup_hours\na,2026-12-10,noon')).toThrow(/pickup hours are given but pickup is not yes or no/);
  });
});

describe('pickup and delivery', () => {
  it('says what each shop has said about pickup, apart from its hours', () => {
    expect([printShop, millShop, unstated].map(pickupState)).toEqual(['offered', 'not-offered', 'not-stated']);
    expect(printShop.pickup).toEqual({ offered: true, hours: 'Weekdays 9 to 17' });
  });

  it('leaves transit out of the lead time when the order is picked up', () => {
    expect(shopLead(printShop)).toEqual([3, 6]);
    expect(shopLead(printShop, 'deliver')).toEqual([3, 6]);
    expect(shopLead(printShop, 'pickup')).toEqual([2, 4]);
    expect(shopLead(unstated, 'pickup')).toBeNull();
  });

  it('leaves the delivery charge out of the estimate when the order is picked up, and says who travels', () => {
    const machine = printShop.machines[0], order = { quantity: 2 };
    const delivered = estimateShop(printShop, machine, order, [1, 2], 10, TODAY);
    const collected = estimateShop(printShop, machine, order, [1, 2], 10, TODAY, 'pickup');
    expect(delivered.lines.map(line => line.kind)).toEqual(['work', 'setup', 'delivery']);
    expect(collected.lines.map(line => line.kind)).toEqual(['work', 'setup']);
    expect(collected.totalUsd).toEqual([13, 34]);
    expect(delivered.totalUsd).toEqual([20, 44]);
    expect(collected.notes.join(' ')).toContain('Picked up: no delivery charge is counted. Pickup: Weekdays 9 to 17. It is 10 km away in a straight line.');
    expect(collected.notes.join(' ')).not.toMatch(/Delivery is/);
  });

  it('does not call a shop that has not said, or that refuses, a pickup shop', () => {
    expect(pickupNote(millShop, null)).toContain('does not offer pickup');
    expect(pickupNote(unstated, 5)).toContain('has not said whether it offers pickup');
    expect(pickupNote(unstated, 5)).toContain('5.0 km'.replace('5.0', '5'));
  });
});
