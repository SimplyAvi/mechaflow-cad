// The shop directory: what a record may say, how it travels as a file, what it is kept in,
// and which shops can make a part. Every shop here is synthetic test data.
import { beforeAll, describe, expect, it } from 'vitest';
import hardwarePack from '../../tests/fixtures/shops/synthetic-hardware-store.json';
import pack from '../../tests/fixtures/shops/synthetic-shops.json';
import type { GeometryKernel } from '../kernel/client';
import { kernelPart } from '../kernel/types';
import { newPart, type PartDocument, type SketchFeature } from '../precision/documents';
import { solidToCheck, type CheckedSolid } from '../precision/findings';
import { setProcess } from '../precision/printing';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { distanceKm, estimateShop, freshness } from './estimate';
import { CSV_COLUMNS, mergeShops, parseCsv, readShopFile, shopPack, shopsCsv, shopsFromCsv } from './exchange';
import { matchShops, type MatchInput, type ShopFit } from './match';
import { newSourcing, readShop, readShops, type Shop } from './schema';
import { SHOP_DIRECTORY, shopStore, sourcingStore } from './store';

const shops = readShops(pack.shops);
const [printShop, millShop, unstated] = shops;
const TODAY = '2026-12-16';
const petg = { materialId: 'mat-petg-generic', name: 'PETG' };
const order = (partId: string) => ({ ...newSourcing(partId), quantity: 1 });

let kernel: GeometryKernel;
beforeAll(async () => {
  kernel = inProcessKernel();
  await kernel.load();
});

/** A plate with an optional round hole, extruded from the XY plane. */
function plate(width: number, height: number, depthMm: number, holeRadius?: number): PartDocument {
  const blank = newPart('Test plate');
  const points = ([[0, 0], [width, 0], [width, height], [0, height]] as [number, number][]).map((uv, i) => ({ id: `p${i}`, uv }));
  const sketch: SketchFeature = {
    id: 'sketch', kind: 'sketch', name: 'Sketch', planeId: blank.datumPlanes.find(item => item.plane === 'XY')!.id,
    points: [...points, ...holeRadius ? [{ id: 'c', uv: [width / 2, height / 2] as [number, number] }] : []],
    entities: [
      ...points.map((point, i) => ({ id: `l${i}`, kind: 'line' as const, start: point.id, end: points[(i + 1) % 4].id })),
      ...holeRadius ? [{ id: 'h', kind: 'circle' as const, center: 'c', radius: holeRadius }] : [],
    ],
    dimensions: [], constraints: [], metadata: {},
  };
  const extrude = { id: 'extrude', kind: 'extrude' as const, name: 'Extrude', sketchId: sketch.id, depthMm, metadata: {} };
  return { ...blank, features: [sketch, extrude], body: { id: 'body', featureId: 'extrude', color: '#5b7c99' } };
}
const printed = (part = plate(100, 60, 5, 4)) => setProcess({ ...part, material: petg }, 'fdm');

async function input(part: PartDocument, over: Partial<MatchInput> = {}): Promise<MatchInput> {
  const evaluation = await kernel.evaluate(kernelPart(part));
  expect(evaluation.failure).toBeNull();
  const solid = solidToCheck(part, () => ({ solid: evaluation.solid!, revision: `${part.id}` })) as CheckedSolid;
  return { part, solid, requirement: order(part.definitionId), location: { latitudeDeg: 40.1, longitudeDeg: -105.0 }, today: TODAY, ...over };
}
const byId = (fits: ShopFit[], id: string) => fits.find(fit => fit.shopId === id)!;
const reason = (fit: ShopFit, field: string) => fit.reasons.find(item => item.field === field);

describe('a shop record', () => {
  const minimal = { name: 'Synthetic minimal (test data)', asOf: '2026-12-01' };

  it('needs only a name and a date, and reads everything else as not stated', () => {
    expect(readShop(minimal)).toMatchObject({ location: null, machines: [], leadTimeDays: null, delivery: null, validUntil: null, provenance: 'imported' });
    expect(readShop(minimal).id).toBe(readShop(minimal).id);
    expect(readShop({ ...minimal, name: 'Другой (test data)' }).id).not.toBe(readShop(minimal).id);
  });

  it.each([
    ['no date', { name: 'x' }, /date/],
    ['an impossible date', { ...minimal, asOf: '2026-02-30' }, /calendar date/],
    ['an expiry before the facts', { ...minimal, validUntil: '2026-01-01' }, /before the date/],
    ['a misspelled field', { ...minimal, leadTime: [1, 2] }, /does not know: leadTime/],
    ['a reversed range', { ...minimal, leadTimeDays: [5, 2] }, /lowest value above/],
    ['a script link', { ...minimal, url: 'javascript:alert(1)' }, /http/],
    ['half a location', { ...minimal, location: { latitudeDeg: 1 } }, /both a latitude/],
    ['an unknown process', { ...minimal, machines: [{ name: 'm', process: 'forging' }] }, /process must be one of/],
    ['an unknown material', { ...minimal, machines: [{ name: 'm', process: 'fdm', materialIds: ['unobtainium'] }] }, /not a catalog material/],
    ['a negative price', { ...minimal, machines: [{ name: 'm', process: 'fdm', rate: { hourUsd: [-1, 2] } }] }, /hourly price/],
  ])('is refused with %s', (_, value, message) => {
    expect(() => readShop(value)).toThrow(message);
  });

  it('refuses two shops with one identity', () => {
    expect(() => readShops([printShop, printShop])).toThrow(/Two shops/);
  });
});

describe('shop packs and CSV', () => {
  it('round trips a JSON pack, marking what came in as imported', () => {
    const read = readShopFile(shopPack(shops));
    expect(read).toEqual(shops.map(shop => ({ ...shop, provenance: 'imported' })));
    expect(shopPack(shops)).not.toContain('provenance');
  });

  it('round trips CSV, one row per machine', () => {
    const two: Shop = { ...printShop, machines: [...printShop.machines, { ...millShop.machines[0] }] };
    const csv = shopsCsv([two, millShop, unstated, readShop({ name: 'Synthetic bare (test data)', asOf: TODAY })]);
    expect(parseCsv(csv)).toHaveLength(6);
    expect(readShopFile(csv)).toEqual(readShops([two, millShop, unstated, { name: 'Synthetic bare (test data)', asOf: TODAY }]));
  });

  it('keeps commas, quotes and line breaks, and disarms spreadsheet formulas', () => {
    const awkward = readShop({ id: 'a', name: '=HYPERLINK("x")', place: 'A, "B"', notes: 'one\r\ntwo', phone: '+1 555 0100', location: { latitudeDeg: -33, longitudeDeg: -70 }, asOf: TODAY });
    const csv = shopsCsv([awkward]);
    expect(csv).toContain('\'=HYPERLINK');
    expect(csv).toContain('\'+1 555 0100');
    expect(readShopFile(csv)).toEqual([awkward]);
  });

  it('reads a hand-written CSV with names for processes and materials, and one figure for a range', () => {
    const csv = '﻿shop_name,as_of,process,machine_name,materials,hour_usd_min\nSynthetic Hand (test data),2026-12-10,FDM 3D printing,Printer,generic petg printed polymer,5\n';
    const [shop] = shopsFromCsv(csv);
    expect(shop.machines[0]).toMatchObject({ process: 'fdm', materialIds: ['mat-petg-generic'], rate: { hourUsd: [5, 5] } });
  });

  it.each([
    ['an unknown column', 'shop_name,as_of,colour\na,2026-01-01,red', /column this version does not know: colour/],
    ['no date column', 'shop_name\na', /no as_of column/],
    ['rows of one shop that disagree', 'shop_name,as_of\na,2026-01-01\na,2026-01-02', /as_of differs from line 2/],
    ['a price that is not a number', 'shop_name,as_of,process,machine_name,hour_usd_min\na,2026-01-01,fdm,m,cheap', /Line 2: hour_usd_min is not a number/],
    ['only two sizes', 'shop_name,as_of,process,machine_name,size_x_mm,size_y_mm\na,2026-01-01,fdm,m,1,2', /all three sizes/],
    ['an open quote', 'shop_name,as_of\n"a,2026-01-01', /never closed/],
    ['no rows', `${CSV_COLUMNS.join(',')}\r\n`, /holds no shops/],
    ['other JSON', '{"format":"something-else"}', /not a MechaFlow shop pack/],
    ['a newer pack', '{"format":"mechaflow-cad.shop-pack","schema_version":"2.0","shops":[]}', /newer version/],
    ['broken JSON', '{', /not readable JSON/],
  ])('refuses %s', (_, text, message) => {
    expect(() => readShopFile(text)).toThrow(message);
  });

  it('replaces shops with the same identity and adds the rest', () => {
    const renamed = { ...printShop, name: 'Renamed' };
    const merged = mergeShops([printShop, millShop], [renamed, unstated]);
    expect(merged.shops.map(shop => shop.name)).toEqual(['Renamed', millShop.name, unstated.name]);
    expect([merged.added, merged.replaced]).toEqual([[unstated], [printShop]]);
  });
});

describe('what the directory is kept in', () => {
  it('keeps shops and location in the workspace, and refuses a file it cannot read without replacing it', async () => {
    const memory = memoryProject(), store = shopStore(memory.directory);
    expect(await store.load()).toEqual({ location: null, shops: [] });
    await store.change(value => ({ ...value, shops }));
    await store.change(value => ({ ...value, location: { latitudeDeg: 40, longitudeDeg: -105, label: 'Home' } }));
    const read = await shopStore(memory.directory).load();
    expect(read.shops).toEqual(shops);
    expect(read.location?.label).toBe('Home');
    expect(shopPack(read.shops)).not.toContain('Home');

    const damaged = new TextEncoder().encode('{"format":"mechaflow-cad.shop-directory","schema_version":"9.0","location":null,"shops":[]}');
    memory.files.set(SHOP_DIRECTORY, damaged);
    await expect(store.change(value => value)).rejects.toThrow(/left as it is/);
    expect(memory.files.get(SHOP_DIRECTORY)).toBe(damaged);
  });

  it('keeps one sourcing record a part', async () => {
    const store = sourcingStore(memoryProject().directory);
    const record = { ...newSourcing('part-1'), quantity: 4, pinnedShopId: printShop.id };
    await store.change(() => ({ parts: [record] }));
    expect(await store.load()).toEqual({ parts: [record] });
    await expect(store.change(() => ({ parts: [record, record] }))).rejects.toThrow(/twice/);
    await expect(store.change(() => ({ parts: [{ ...record, quantity: 0 }] }))).rejects.toThrow(/Quantity/);
  });
});

describe('distance, age and estimates', () => {
  it('measures the straight line between two places', () => {
    // One degree of latitude.
    expect(distanceKm({ latitudeDeg: 0, longitudeDeg: 0 }, { latitudeDeg: 1, longitudeDeg: 0 })).toBeCloseTo(111.195, 2);
    expect(distanceKm({ latitudeDeg: 0, longitudeDeg: 179.5 }, { latitudeDeg: 0, longitudeDeg: -179.5 })).toBeCloseTo(111.195, 2);
  });

  it('calls facts old or expired by their dates', () => {
    expect(freshness({ asOf: '2026-12-01', validUntil: null }, TODAY).state).toBe('current');
    expect(freshness({ asOf: '2026-06-01', validUntil: null }, TODAY)).toEqual({ state: 'old', label: 'Dated 2026-06-01, over 90 days old' });
    expect(freshness({ asOf: '2026-06-01', validUntil: '2027-01-01' }, TODAY).state).toBe('current');
    expect(freshness({ asOf: '2026-06-01', validUntil: '2026-12-01' }, TODAY).state).toBe('expired');
  });

  it('prices machine time, setup and delivery, and never calls an unknown zero', () => {
    const machine = printShop.machines[0], order = { quantity: 2 };
    const full = estimateShop(printShop, machine, order, [1, 2], 10, TODAY);
    // 2 pieces at 1 to 2 h and $4 to $6, plus $5 to $10, plus $6 to $8 and 10 km at $0.10 to $0.20.
    expect(full.totalUsd).toEqual([8 + 5 + 7, 24 + 10 + 10]);
    const noKm = estimateShop(printShop, machine, order, [1, 2], null, TODAY);
    expect(noKm.totalUsd).toEqual([13, 34]);
    expect(noKm.notes.join()).toMatch(/Delivery is left out/);
    expect(estimateShop(printShop, machine, order, null, 10, TODAY)).toMatchObject({ totalUsd: null, notes: [expect.stringMatching(/machine time/)] });
    expect(estimateShop(unstated, unstated.machines[0], order, [1, 2], 10, TODAY).totalUsd).toBeNull();
    expect(estimateShop(printShop, machine, order, [1, 2], 10, '2027-04-01')).toMatchObject({ totalUsd: null, notes: [expect.stringMatching(/expired/)] });
  });
});

describe('matching shops to a part', () => {
  it('matches a print on the shop’s own limits and prices it from the print time', async () => {
    const { shops: fits } = matchShops(await input(printed()), shops);
    expect(fits.map(fit => [fit.shopId, fit.fit])).toEqual([['syn-print', 'match'], ['syn-unstated', 'unknown'], ['syn-mill', 'excluded']]);
    const match = fits[0];
    expect(match.reasons.map(item => [item.field, item.state])).toEqual([['process', 'match'], ['material', 'match'], ['size', 'match'], ['wall', 'match'], ['hole', 'match'], ['quantity', 'match']]);
    expect(match.distanceKm).toBeCloseTo(11.1, 1);
    expect(match.leadTimeDays).toEqual([3, 6]);
    expect(match.estimate!.totalUsd![0]).toBeGreaterThan(0);
    expect(match.estimate!.freshness.label).toBe('Dated 2026-12-01, valid to 2027-03-31');
    expect(reason(byId(fits, 'syn-unstated'), 'material')!.note).toMatch(/not stated which materials/);
    expect(reason(byId(fits, 'syn-mill'), 'process')!.note).toMatch(/no machine for FDM/i);
    expect(byId(fits, 'syn-mill').estimate).toBeNull();
  });

  it('asks fabrication shops only: a hardware store sells over the counter and is not matched to a custom part', async () => {
    const [store] = readShops(hardwarePack.shops);
    const { shops: fits } = matchShops(await input(printed()), [...shops, store]);
    expect(fits.map(fit => fit.shopId).sort()).toEqual(['syn-mill', 'syn-print', 'syn-unstated']);
    expect(fits.find(fit => fit.shopId === 'syn-print')!.pickup).toBe('offered');
    expect(matchShops(await input(printed(), { handover: 'pickup' }), shops).shops.find(fit => fit.shopId === 'syn-print')!.leadTimeDays).toEqual([2, 4]);
  });

  it('excludes a shop by the findings its limits give the part', async () => {
    const tooBig = byId(matchShops(await input(printed(plate(300, 60, 5))), shops).shops, 'syn-print');
    expect(tooBig.fit).toBe('excluded');
    expect(reason(tooBig, 'size')!.note).toMatch(/does not fit 250 × 210 × 220 mm/);

    const thin = byId(matchShops(await input(printed(plate(60, 40, 0.9))), shops).shops, 'syn-print');
    expect(reason(thin, 'wall')).toMatchObject({ state: 'excluded', note: expect.stringMatching(/under the 1.2 mm limit for/) });

    const smallHole = byId(matchShops(await input(printed(plate(60, 40, 5, 0.75))), shops).shops, 'syn-print');
    expect(reason(smallHole, 'hole')!.state).toBe('excluded');

    const aluminum = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };
    const wrongMaterial = byId(matchShops(await input(setProcess({ ...plate(60, 40, 5), material: aluminum }, 'fdm')), shops).shops, 'syn-print');
    expect(reason(wrongMaterial, 'material')!.state).toBe('excluded');
  });

  it('leaves the design’s own finding open where a shop states no limit', async () => {
    // 0.5 mm is under the generic FDM wall, and the unstated shop gives none of its own.
    const { shops: fits } = matchShops(await input(printed(plate(60, 40, 0.5))), shops);
    expect(reason(byId(fits, 'syn-unstated'), 'wall')).toMatchObject({ state: 'unknown', note: expect.stringMatching(/not stated its own limit/) });
  });

  it('reports findings no shop settles apart from the shops', async () => {
    const block = setProcess({ ...plate(40, 40, 10), material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } }, 'sheet-metal');
    expect(matchShops(await input(block), shops).partWarnings.map(finding => finding.id)).toContain('thickness');
  });

  it('needs machine time from the user to price milling', async () => {
    const part = setProcess({ ...plate(100, 60, 10), material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } }, 'cnc-milling');
    const without = await input(part);
    expect(matchShops(without, shops).shops[0]).toMatchObject({ shopId: 'syn-mill', fit: 'match', estimate: { totalUsd: null } });
    const timed = await input(part, { requirement: { ...order(part.definitionId), hoursEach: [0.5, 1] } });
    const mill = matchShops(timed, shops).shops[0];
    expect(mill.estimate!.totalUsd).toEqual([35 + 60, 95 + 90]);
    expect(mill.estimate!.freshness.state).toBe('old');
  });

  it('holds a shop to what the order asks, keeping the unstated unknown', async () => {
    const asked = { ...newSourcing('p'), quantity: 80, tolerancePlusMinusMm: 0.1, maxDistanceKm: 5, maxLeadTimeDays: 4 };
    const { shops: fits } = matchShops(await input(printed(), { requirement: asked }), shops);
    const print = byId(fits, 'syn-print');
    expect(Object.fromEntries(print.reasons.map(item => [item.field, item.state]))).toMatchObject({
      quantity: 'excluded', tolerance: 'excluded', distance: 'excluded', 'lead-time': 'unknown',
    });
    expect(byId(fits, 'syn-unstated').reasons.filter(item => ['tolerance', 'quantity', 'distance', 'lead-time'].includes(item.field)).map(item => item.state))
      .toEqual(['unknown', 'unknown', 'unknown', 'unknown']);
    const nowhere = matchShops(await input(printed(), { requirement: asked, location: null }), shops);
    expect(reason(byId(nowhere.shops, 'syn-print'), 'distance')).toMatchObject({ state: 'unknown', note: 'Your location is not set.' });
  });

  it('refuses a standard part and a part with no process', async () => {
    const bought: PartDocument = { ...printed(), source: { kind: 'library', libraryId: 'mechaflow-standard', itemId: 'x', version: '1' } };
    const made = await input(printed());
    expect(() => matchShops({ ...made, part: bought }, shops)).toThrow(/bought, not made/);
    expect(() => matchShops({ ...made, part: plate(10, 10, 2) }, shops)).toThrow(/how this part is made/);
  });
});
