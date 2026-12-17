// Stores a lookup found keep their source through export and import, and the file says whose data it holds.
import { describe, expect, it } from 'vitest';
import { OSM_PIN } from '../test/osmFixture';
import { OSM_PACK_ATTRIBUTION, readShopFile, shopPack, shopsCsv } from './exchange';
import { readShop, type Shop } from './schema';

const found: Shop = OSM_PIN;
const mine = readShop({ name: 'My Own Shop', asOf: '2026-12-01', place: 'Exampleton' });

describe('exporting stores that a lookup found', () => {
  it('writes the source with each record and the licence once at the top of a pack', () => {
    const pack = JSON.parse(shopPack([found, mine]));
    expect(pack.attribution).toBe(OSM_PACK_ATTRIBUTION);
    expect(OSM_PACK_ATTRIBUTION).toMatch(/© OpenStreetMap contributors.*ODbL.*openstreetmap\.org\/copyright/);
    expect(pack.shops[0].source).toEqual({ service: 'openstreetmap', reference: 'node/42', tag: 'shop=hardware', fetchedOn: '2026-12-17', confirmedOn: null });
    expect(pack.shops[1].source).toBeNull();
  });

  it('says nothing of OpenStreetMap in a pack that has none of its data', () => {
    expect(JSON.parse(shopPack([mine]))).not.toHaveProperty('attribution');
  });

  it('reads the same records back, still unverified, and never holds the user’s location', () => {
    const text = shopPack([found]);
    expect(text).not.toMatch(/latitudeDeg": 40\.015|location": \{[^}]*label/);
    const [back] = readShopFile(text);
    expect(back).toMatchObject({ ...found, provenance: 'imported' });
    expect(back!.source!.confirmedOn).toBeNull();
  });

  it('carries the source through a CSV as well', () => {
    const csv = shopsCsv([found, mine]);
    expect(csv.split('\r\n')[0]).toContain('source,source_ref,source_tag,source_fetched,source_confirmed');
    const [back, plain] = readShopFile(csv);
    expect(back!.source).toEqual(found.source);
    expect(plain!.source).toBeNull();
  });

  it('keeps a confirmation the user made', () => {
    const confirmed: Shop = { ...found, source: { ...found.source!, confirmedOn: '2026-12-18' } };
    expect(readShopFile(shopPack([confirmed]))[0]!.source!.confirmedOn).toBe('2026-12-18');
    expect(readShopFile(shopsCsv([confirmed]))[0]!.source!.confirmedOn).toBe('2026-12-18');
  });
});
