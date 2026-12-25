/* CSV reading on its own, with no imports, so the acceptance gate can read a downloaded file with it under Node. */

/** RFC 4180: quoted cells may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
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
