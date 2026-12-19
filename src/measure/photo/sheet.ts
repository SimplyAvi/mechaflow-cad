/* The page that prints the marker sheet. */

import type { Mark, Sheet } from '../../drawing/sheet';
import { toPdf } from '../../drawing/pdf';
import { CHECK_BAR_MM, MARKER_MM, SHEET_LENGTH_MM, SHEET_MARKERS, SHEET_WIDTH_MM } from './layout';

export type Paper = 'a4' | 'letter';
const PAGES: Record<Paper, { width: number; height: number }> = { a4: { width: 210, height: 297 }, letter: { width: 215.9, height: 279.4 } };

export function sheetPage(paper: Paper): Sheet {
  const page = PAGES[paper];
  const left = (page.width - SHEET_WIDTH_MM) / 2, top = (page.height - SHEET_LENGTH_MM) / 2;
  /** A place on the sheet as a place on the page, whose origin is at the bottom left. */
  const at = (x: number, y: number): [number, number] => [left + y + SHEET_WIDTH_MM / 2, page.height - top - x];
  const rectangle = (x0: number, y0: number, x1: number, y1: number): Mark => ({ kind: 'fill', layer: 'visible', points: [at(x0, y0), at(x0, y1), at(x1, y1), at(x1, y0)] });
  const text = (x: number, value: string, height: number, bold = false): Mark => ({ kind: 'text', layer: 'text', at: at(x, 0), text: value, height, anchor: 'middle', angle: 0, bold });
  const marks: Mark[] = [];
  const cell = MARKER_MM / 6;
  for (const marker of SHEET_MARKERS) {
    const [x0, y0] = marker.corners[0]!;
    const black = (row: number, column: number) => row === 0 || row === 5 || column === 0 || column === 5 || marker.pattern[(row - 1) * 4 + column - 1] === '0';
    // Black cells drawn as runs along the rows and again down the columns: each covers the other's
    // seams, so none prints white, and no edge moves.
    for (const down of [false, true]) {
      for (let line = 0; line < 6; line++) {
        const cellBlack = (i: number) => down ? black(i, line) : black(line, i);
        for (let from = 0; from < 6; from++) {
          if (!cellBlack(from)) continue;
          let to = from + 1;
          while (to < 6 && cellBlack(to)) to++;
          marks.push(down
            ? rectangle(x0 + from * cell, y0 + line * cell, x0 + to * cell, y0 + (line + 1) * cell)
            : rectangle(x0 + line * cell, y0 + from * cell, x0 + (line + 1) * cell, y0 + to * cell));
          from = to;
        }
      }
    }
  }
  // The check bar, with a tick at each end.
  const bar = 10, half = CHECK_BAR_MM / 2;
  marks.push(rectangle(bar - 0.25, -half, bar + 0.25, half), rectangle(bar - 4, -half, bar + 4, -half + 0.3), rectangle(bar - 4, half - 0.3, bar + 4, half));
  marks.push(
    text(3, 'WRIST END', 3.5, true),
    text(18, `This bar is ${CHECK_BAR_MM} mm. Measure it after printing.`, 2.5),
    text(23, 'Print at 100% (actual size).', 2.5),
    text(118, 'MechaFlow marker sheet', 3.5, true),
    text(126, 'Rest the forearm along the middle,', 2.5),
    text(131, 'palm down, wrist toward the wrist end.', 2.5),
    text(256, 'ELBOW END', 3.5, true),
  );
  return { width: page.width, height: page.height, scale: 1, marks };
}

export const sheetPdf = (paper: Paper): string => toPdf(sheetPage(paper), 'MechaFlow marker sheet');
