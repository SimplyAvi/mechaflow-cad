/* Reads reference entries from a JSON or CSV file. All or nothing: one bad row
 * imports nothing, so a file is never half in the index. */
import { readEntry, type ReferenceEntry } from './entry';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 1000;
export const columns = ['kind', 'issuing_body', 'identifier', 'edition', 'title', 'summary', 'url', 'tags', 'license', 'retrieved_on'];

/** Headers and keys match however they are spaced or cased: `Issuing body`, `issuingBody`. */
const bare = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const fields = new Map<string, string>([
  ...['kind', 'issuingBody', 'identifier', 'edition', 'title', 'summary', 'url', 'tags', 'license', 'retrievedOn']
    .map(field => [bare(field), field] as const),
  ['link', 'url'], ['officiallink', 'url'],
]);

function renamed(row: unknown): Record<string, unknown> {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('is not a reference object.');
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const field = fields.get(bare(key));
    // Refused rather than dropped, so nobody thinks a column was kept when it was not.
    if (!field) throw Error(`has an unknown field "${key}". Use ${columns.join(', ')}.`);
    if (field in result) throw Error(`gives ${key} twice.`);
    result[field] = value;
  }
  return result;
}

/** RFC 4180: quoted cells may hold commas, line breaks and doubled quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index++; }
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      rows.push([...row, cell]); row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw Error('A quoted cell is never closed.');
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

interface Row { where: string; read: () => unknown }

function jsonRows(text: string): Row[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw Error('The file is not valid JSON.'); }
  const list = Array.isArray(data) ? data : (data as { references?: unknown } | null)?.references;
  if (!Array.isArray(list)) throw Error('Expected a list of references, or an object with a "references" list.');
  return list.map((item, index) => ({ where: `Entry ${index + 1}`, read: () => item }));
}

function csvRows(text: string): Row[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  // Row numbers are those a spreadsheet shows, with the header on row 1.
  return rows.map((cells, index) => ({ cells, number: index + 2 }))
    .filter(({ cells }) => cells.some(cell => cell.trim()))
    .map(({ cells, number }) => ({
      where: `Row ${number}`,
      read: () => {
        if (cells.length > header.length && cells.slice(header.length).some(cell => cell.trim())) throw Error('has more cells than the header.');
        return Object.fromEntries(header.map((name, column) => [name, cells[column] ?? '']).filter(([name]) => name.trim()));
      },
    }));
}

export function parseImport(filename: string, source: string): ReferenceEntry[] {
  if (new TextEncoder().encode(source).length > MAX_IMPORT_BYTES) throw Error('Import files are limited to 2 MB.');
  const text = source.replace(/^﻿/, '');
  const rows = /\.json$/i.test(filename) || /^\s*[[{]/.test(text) ? jsonRows(text) : csvRows(text);
  if (!rows.length) throw Error('The file holds no references.');
  if (rows.length > MAX_IMPORT_ROWS) throw Error(`Import at most ${MAX_IMPORT_ROWS} references at a time.`);

  const entries = new Map<string, ReferenceEntry>(), problems: string[] = [];
  for (const { where, read } of rows) {
    try {
      const entry = readEntry(renamed(read()));
      if (entries.has(entry.id)) throw Error(`repeats ${entry.identifier}, already listed above.`);
      entries.set(entry.id, entry);
    } catch (cause) {
      problems.push(`${where}: ${(cause as Error).message}`);
    }
  }
  if (problems.length) {
    const more = problems.length > 5 ? ` ${problems.length - 5} more rows have problems.` : '';
    throw Error(`Nothing was imported. ${problems.slice(0, 5).join(' ')}${more}`);
  }
  return [...entries.values()];
}
