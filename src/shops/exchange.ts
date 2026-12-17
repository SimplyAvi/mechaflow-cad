/* Shops as files that move between people: a JSON shop pack, or a CSV with one row per
 * machine for spreadsheets. A pack never holds the user's location. A file is read whole
 * or not at all. */

import { materialOptions } from '../precision/massProperties';
import { processes, processIds } from '../precision/processRules';
import { fail, object, readShops, type Range, type Shop, type ShopMachine } from './schema';

export const PACK_FORMAT = 'mechaflow-cad.shop-pack';
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** Said in any pack that holds a record from OpenStreetMap, as its licence asks. */
export const OSM_PACK_ATTRIBUTION = 'Contains data © OpenStreetMap contributors, available under the Open Database Licence (ODbL): https://www.openstreetmap.org/copyright';

export const shopPack = (shops: Shop[]): string => {
  const attribution = shops.some(shop => shop.source?.service === 'openstreetmap') ? { attribution: OSM_PACK_ATTRIBUTION } : {};
  return `${JSON.stringify({ format: PACK_FORMAT, schema_version: '1.0', ...attribution, shops: shops.map(shop => ({ ...shop, provenance: undefined })) }, null, 2)}\n`;
};

/* CSV */

const SHOP_COLUMNS = [
  'shop_id', 'shop_name', 'kind', 'supplies', 'pickup', 'pickup_hours', 'place', 'latitude', 'longitude', 'url', 'email', 'phone', 'as_of', 'valid_until',
  'source', 'source_ref', 'source_tag', 'source_fetched', 'source_confirmed',
  'lead_days_min', 'lead_days_max', 'quantity_min', 'quantity_max', 'services',
  'delivery_usd_min', 'delivery_usd_max', 'delivery_usd_per_km_min', 'delivery_usd_per_km_max', 'transit_days_min', 'transit_days_max', 'notes',
] as const;
const MACHINE_COLUMNS = [
  'machine_id', 'machine_name', 'process', 'materials', 'size_x_mm', 'size_y_mm', 'size_z_mm', 'min_wall_mm', 'min_hole_mm', 'tolerance_mm',
  'setup_usd_min', 'setup_usd_max', 'hour_usd_min', 'hour_usd_max', 'piece_usd_min', 'piece_usd_max',
] as const;
export const CSV_COLUMNS = [...SHOP_COLUMNS, ...MACHINE_COLUMNS];
type Column = (typeof CSV_COLUMNS)[number];
type Row = Partial<Record<Column, string | number>>;

const FORMULA = /^[=+\-@\t\r]/;
/** A spreadsheet must not run a shop's name as a formula. */
const cell = (value: string | number | undefined): string => {
  if (value === undefined) return '';
  const text = String(value), safe = typeof value === 'string' && FORMULA.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const pair = (row: Row, min: Column, max: Column, value: Range | null | undefined) => {
  if (value) [row[min], row[max]] = value;
};
const materialNames = (ids: string[]) => ids.join('; ');

function shopRow(shop: Shop): Row {
  const row: Row = {
    shop_id: shop.id, shop_name: shop.name, kind: shop.kind, supplies: shop.supplies.join('; '),
    pickup: shop.pickup ? (shop.pickup.offered ? 'yes' : 'no') : '', pickup_hours: shop.pickup?.hours ?? '', place: shop.place, latitude: shop.location?.latitudeDeg, longitude: shop.location?.longitudeDeg,
    url: shop.url, email: shop.email, phone: shop.phone, as_of: shop.asOf, valid_until: shop.validUntil ?? '',
    services: shop.services.join('; '), notes: shop.notes,
    source: shop.source?.service, source_ref: shop.source?.reference, source_tag: shop.source?.tag,
    source_fetched: shop.source?.fetchedOn, source_confirmed: shop.source?.confirmedOn ?? undefined,
  };
  pair(row, 'lead_days_min', 'lead_days_max', shop.leadTimeDays);
  pair(row, 'quantity_min', 'quantity_max', shop.quantity);
  pair(row, 'delivery_usd_min', 'delivery_usd_max', shop.delivery?.flatUsd);
  pair(row, 'delivery_usd_per_km_min', 'delivery_usd_per_km_max', shop.delivery?.perKmUsd);
  pair(row, 'transit_days_min', 'transit_days_max', shop.delivery?.transitDays);
  return row;
}
function machineRow(machine: ShopMachine): Row {
  const row: Row = {
    machine_id: machine.id, machine_name: machine.name, process: machine.process, materials: materialNames(machine.materialIds),
    size_x_mm: machine.sizeMm?.[0], size_y_mm: machine.sizeMm?.[1], size_z_mm: machine.sizeMm?.[2],
    min_wall_mm: machine.minWallMm ?? undefined, min_hole_mm: machine.minHoleMm ?? undefined, tolerance_mm: machine.tolerancePlusMinusMm ?? undefined,
  };
  pair(row, 'setup_usd_min', 'setup_usd_max', machine.rate.setupUsd);
  pair(row, 'hour_usd_min', 'hour_usd_max', machine.rate.hourUsd);
  pair(row, 'piece_usd_min', 'piece_usd_max', machine.rate.pieceUsd);
  return row;
}

export function shopsCsv(shops: Shop[]): string {
  const rows = shops.flatMap(shop => {
    const own = shopRow(shop);
    return shop.machines.length ? shop.machines.map(machine => ({ ...own, ...machineRow(machine) })) : [own];
  });
  return [CSV_COLUMNS.join(','), ...rows.map(row => CSV_COLUMNS.map(column => cell(row[column])).join(','))].join('\r\n') + '\r\n';
}

/** RFC 4180: quoted fields may hold commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const source = text.replace(/^﻿/, '');
  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (quoted) {
      if (character !== '"') field += character;
      else if (source[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (character === '"' && !field) quoted = true;
    else if (character === ',') { row.push(field); field = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[i + 1] === '\n') i++;
      rows.push([...row, field]);
      row = []; field = '';
    } else field += character;
  }
  if (quoted) fail('A quoted value in this CSV is never closed.');
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

const processNamed = (value: string) => processIds.find(id => [id, processes[id].name, processes[id].shortName].some(name => name.toLowerCase() === value.toLowerCase())) ?? value;
const materialNamed = (value: string) => materialOptions.find(item => [item.materialId, item.name].some(name => name.toLowerCase() === value.toLowerCase()))?.materialId ?? value;
const items = (value: string) => value.split(';').map(item => item.trim()).filter(Boolean);

export function shopsFromCsv(text: string): Shop[] {
  const [header, ...body] = parseCsv(text);
  const columns = (header ?? []).map(name => name.trim().toLowerCase());
  const unknown = columns.find(name => !(CSV_COLUMNS as string[]).includes(name));
  if (unknown !== undefined) fail(`This CSV has a column this version does not know: ${unknown || 'one with no name'}. Export a CSV to see the columns.`);
  for (const name of ['shop_name', 'as_of']) if (!columns.includes(name)) fail(`This CSV has no ${name} column.`);
  if (new Set(columns).size !== columns.length) fail('This CSV names a column twice.');

  const shops = new Map<string, { values: Map<Column, string>; line: number; machines: unknown[] }>();
  body.forEach((cells, index) => {
    const line = index + 2;
    if (cells.every(value => !value.trim())) return;
    if (cells.length > columns.length) fail(`Line ${line} has more values than the CSV has columns.`);
    const read = (column: Column) => {
      const value = (cells[columns.indexOf(column)] ?? '').trim();
      // Undo the guard the export adds against spreadsheet formulas.
      return value.startsWith('\'') && FORMULA.test(value.slice(1)) ? value.slice(1) : value;
    };
    const number = (column: Column): number | null => {
      const value = read(column);
      if (!value) return null;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fail(`Line ${line}: ${column} is not a number: ${value}.`);
    };
    const span = (min: Column, max: Column): Range | null => {
      const low = number(min), high = number(max);
      // One end alone means a single figure.
      return low === null && high === null ? null : [low ?? high!, high ?? low!];
    };

    const key = read('shop_id') || read('shop_name') || fail(`Line ${line} has no shop name.`);
    let shop = shops.get(key);
    if (!shop) shops.set(key, shop = { values: new Map(), line, machines: [] });
    for (const column of SHOP_COLUMNS) {
      const value = read(column), stated = shop.values.get(column);
      if (!value) continue;
      if (stated !== undefined && stated !== value) fail(`Line ${line}: ${column} differs from line ${shop.line} for the same shop.`);
      shop.values.set(column, value);
    }

    if (!MACHINE_COLUMNS.some(column => read(column))) return;
    const size = [number('size_x_mm'), number('size_y_mm'), number('size_z_mm')];
    if (size.some(value => value !== null) && size.includes(null)) fail(`Line ${line}: give all three sizes or none.`);
    shop.machines.push({
      id: read('machine_id'), name: read('machine_name'), process: processNamed(read('process')), materialIds: items(read('materials')).map(materialNamed),
      sizeMm: size[0] === null ? null : size,
      minWallMm: number('min_wall_mm'), minHoleMm: number('min_hole_mm'), tolerancePlusMinusMm: number('tolerance_mm'),
      rate: { setupUsd: span('setup_usd_min', 'setup_usd_max'), hourUsd: span('hour_usd_min', 'hour_usd_max'), pieceUsd: span('piece_usd_min', 'piece_usd_max') },
    });
  });

  return readShops([...shops.values()].map(({ values, machines }) => {
    const value = (column: Column) => values.get(column) ?? '';
    const number = (column: Column): number | null => {
      if (!value(column)) return null;
      const parsed = Number(value(column));
      return Number.isFinite(parsed) ? parsed : fail(`${value('shop_name')}: ${column} is not a number: ${value(column)}.`);
    };
    const span = (min: Column, max: Column): Range | null => {
      const low = number(min), high = number(max);
      return low === null && high === null ? null : [low ?? high!, high ?? low!];
    };
    const latitude = number('latitude'), longitude = number('longitude');
    const said = value('pickup').toLowerCase();
    if (said && !['yes', 'no', 'true', 'false'].includes(said)) fail(`${value('shop_name')}: pickup must be yes or no: ${value('pickup')}.`);
    if (!said && value('pickup_hours')) fail(`${value('shop_name')}: pickup hours are given but pickup is not yes or no.`);
    return {
      id: value('shop_id'), name: value('shop_name'), kind: value('kind').toLowerCase(), supplies: items(value('supplies')), place: value('place'),
      pickup: said ? { offered: said === 'yes' || said === 'true', hours: value('pickup_hours') } : null,
      location: latitude === null && longitude === null ? null : { latitudeDeg: latitude, longitudeDeg: longitude },
      url: value('url'), email: value('email'), phone: value('phone'), services: items(value('services')), machines,
      leadTimeDays: span('lead_days_min', 'lead_days_max'), quantity: span('quantity_min', 'quantity_max'),
      delivery: { flatUsd: span('delivery_usd_min', 'delivery_usd_max'), perKmUsd: span('delivery_usd_per_km_min', 'delivery_usd_per_km_max'), transitDays: span('transit_days_min', 'transit_days_max') },
      asOf: value('as_of'), validUntil: value('valid_until') || null, notes: value('notes'),
      source: value('source') ? { service: value('source'), reference: value('source_ref'), tag: value('source_tag'), fetchedOn: value('source_fetched'), confirmedOn: value('source_confirmed') || null } : null,
    };
  }));
}

/** The shops a chosen file holds, told apart by what it starts with. Each is marked imported. */
export function readShopFile(text: string): Shop[] {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) fail('This file is too large for a shop list.');
  let shops: Shop[];
  if (/^﻿?\s*[{[]/.test(text)) {
    let value: unknown;
    try { value = JSON.parse(text.replace(/^﻿/, '')); }
    catch { return fail('This file is not readable JSON.'); }
    const pack = object(value, 'The file', ['format', 'schema_version', 'name', 'attribution', 'shops']);
    if (pack.format !== PACK_FORMAT) fail('This is not a MechaFlow shop pack.');
    if (pack.schema_version !== '1.0') fail('This shop pack was written by a newer version of MechaFlow CAD.');
    shops = readShops(pack.shops);
  } else shops = shopsFromCsv(text);
  if (!shops.length) fail('This file holds no shops.');
  return shops.map(shop => ({ ...shop, provenance: 'imported' }));
}

/** Shops of the file replace those with the same identity; the rest are added. */
export function mergeShops(mine: Shop[], incoming: Shop[]): { shops: Shop[]; added: Shop[]; replaced: Shop[] } {
  const byId = new Map(incoming.map(shop => [shop.id, shop]));
  const replaced = mine.filter(shop => byId.has(shop.id));
  const held = new Set(mine.map(shop => shop.id));
  const added = incoming.filter(shop => !held.has(shop.id));
  return { shops: [...mine.map(shop => byId.get(shop.id) ?? shop), ...added], added, replaced };
}
