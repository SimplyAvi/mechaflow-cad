// @vitest-environment node
/// <reference types="node" />
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHECK_BAR_MM, SHEET_LENGTH_MM, SHEET_MARKERS, SHEET_WIDTH_MM, type Paper } from './layout';
import { sheetPage, sheetPdf } from './sheet';
import { findMarkers, ready, type OpenCv, type Photo } from './vision';

/** Pixels per millimetre the page is painted at. */
const FINE = 4;

/** The page's filled shapes painted as a printer would, each a rectangle. */
function printed(paper: Paper): Photo {
  const page = sheetPage(paper);
  const width = Math.round(page.width * FINE), height = Math.round(page.height * FINE);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const mark of page.marks) {
    if (mark.kind !== 'fill') continue;
    const xs = mark.points.map(point => point[0] * FINE), ys = mark.points.map(point => (page.height - point[1]) * FINE);
    for (let y = Math.round(Math.min(...ys)); y < Math.round(Math.max(...ys)); y++) {
      for (let x = Math.round(Math.min(...xs)); x < Math.round(Math.max(...xs)); x++) data.set([0, 0, 0], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

let cv: OpenCv;
beforeAll(async () => { ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js'))); });

describe('the printed marker sheet', () => {
  it.each(['a3', 'tabloid', 'a4', 'letter'] as const)('reads back on %s as ten squares where the measuring expects them, the right way round', paper => {
    const page = sheetPage(paper);
    const left = (page.width - SHEET_WIDTH_MM) / 2, top = (page.height - SHEET_LENGTH_MM) / 2;
    const found = findMarkers(cv, printed(paper));
    expect(found.map(marker => marker.id)).toEqual(SHEET_MARKERS.map(marker => marker.id));
    for (const marker of found) {
      marker.corners.forEach(([u, v], k) => {
        // Down the page is along the sheet, and across the page is across it.
        const [x, y] = [(v + 0.5) / FINE - top, (u + 0.5) / FINE - left - SHEET_WIDTH_MM / 2];
        const [wantX, wantY] = SHEET_MARKERS[marker.id]!.corners[k]!;
        expect(Math.hypot(x - wantX, y - wantY)).toBeLessThan(0.6);
      });
    }
  });

  it.each(['a3', 'tabloid'] as const)('leaves %s white far enough out on each side of the arm for a side photo to see its edge against paper', paper => {
    const page = sheetPage(paper);
    expect(page.width / 2).toBeGreaterThanOrEqual(210);
    const across = page.marks.flatMap(mark => mark.kind === 'fill' ? mark.points.map(([x]) => Math.abs(x - page.width / 2)) : []);
    expect(Math.max(...across)).toBeLessThanOrEqual(SHEET_WIDTH_MM / 2);
  });

  it.each(['a3', 'tabloid', 'a4', 'letter'] as const)('fits on %s with a margin and prints a 100 mm bar', paper => {
    const page = sheetPage(paper);
    const points = page.marks.flatMap(mark => mark.kind === 'fill' ? mark.points : []);
    for (const [x, y] of points) {
      expect(Math.min(x, page.width - x)).toBeGreaterThanOrEqual(9);
      expect(Math.min(y, page.height - y)).toBeGreaterThanOrEqual(8);
    }
    const bar = page.marks.find(mark => mark.kind === 'fill' && Math.abs(Math.abs(mark.points[0]![0] - mark.points[1]![0]) - CHECK_BAR_MM) < 0.001);
    expect(bar).toBeDefined();
    expect(sheetPdf(paper).startsWith('%PDF-')).toBe(true);
  });
});
