// @vitest-environment node
/// <reference types="node" />
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Pixel } from './camera';
import { DISAGREE_MM, fitLines, placeDots, type Line } from './fit';
import { PAGES, type Paper } from './layout';
import { guessEdges } from './outline';
import { aroundOval, CAN, dotPlaces, edgePlaces, FOREARM, render, seenAt, shots, sizeAt, type RenderOptions, type Shot, type TestObject } from './testScene';
import { SIDE_ASKED } from './viewpoint';
import { findMarkers, ready, solveCameras, type OpenCv } from './vision';

/* Photos of objects of known size, rendered, put through the whole of photo measuring. */

let cv: OpenCv;
beforeAll(async () => { ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js'))); });

const LINES = [15, 60, 105, 150, 195];

function photograph(object: TestObject, plan: Shot[], { bar = 100, ...setting }: { bar?: number } & Pick<RenderOptions, 'page' | 'table'> = {}) {
  const photos = plan.map((shot, i) => render(object, shot, { seed: 7 + i, samples: 2, ...setting }));
  const views = photos.map(photo => ({ width: photo.width, height: photo.height, markers: findMarkers(cv, photo) }));
  const { cameras, errorPx } = solveCameras(cv, views, bar);
  // A person's click lands a pixel or two off the dot.
  const dots = plan.map((shot, i) => dotPlaces(object, shot.slid).map((place, k): Pixel => {
    const [u, v] = seenAt(shot, place);
    return [u + (i % 2 ? 1.5 : -1), v + (k ? 1 : -1.5)];
  }));
  const placed = placeDots(cameras, dots.map(pair => pair[0]!), dots.map(pair => pair[1]!));
  if ('problem' in placed) throw Error(placed.problem);
  return { photos, views, cameras, errorPx, dots, placed, printed: bar / 100 };
}
type Photographed = ReturnType<typeof photograph>;

/** The fits with the edges as first guessed, or placed where they truly are. On a sheet whose bar was
 * typed as other than 100 mm, the object is that much larger or smaller too. */
function measure(object: TestObject, plan: Shot[], { photos, views, cameras, dots, placed, printed }: Photographed, lines: number[], edges: 'guessed' | 'true') {
  const marked = plan.map((shot, i) => edges === 'guessed'
    ? guessEdges({ photo: photos[i]!, camera: cameras[i]!, markers: views[i]!.markers, dots: placed, wrist: dots[i]![0]!, elbow: dots[i]![1]!, printed }, lines)
      .map(pair => pair?.flatMap(mark => mark.found ? [mark.at] : []) ?? null)
    : lines.map(at => edgePlaces(object, shot, at / printed).map(point => seenAt(shot, point))));
  const input: Line[] = lines.map((at, k) => ({ id: String(at), distanceMm: at, edges: marked.map(photo => photo[k] ?? []) }));
  return fitLines(cameras, placed.frame, input).map(fit => {
    const { halfWidth, halfDepth } = sizeAt(object, fit.distanceMm / printed);
    return { ...fit, widthOff: fit.widthMm - 2 * halfWidth * printed, aroundOff: fit.circumferenceMm - aroundOval(halfWidth, halfDepth) * printed };
  });
}

const worst = (values: number[]) => Math.max(...values.map(Math.abs));

describe('measuring from photos, on objects of known size', () => {
  it('reads a forearm from top and both sides: widths to 1.5 mm and the way round to 4 mm', () => {
    const plan = shots(), seen = photograph(FOREARM, plan);
    expect(seen.views.every(view => view.markers.length >= 4)).toBe(true);
    expect(Math.max(...seen.errorPx)).toBeLessThan(1);
    expect(seen.placed.moved).toBe(false);
    for (const edges of ['true', 'guessed'] as const) {
      const fits = measure(FOREARM, plan, seen, LINES, edges);
      expect(fits).toHaveLength(5);
      expect(worst(fits.map(fit => fit.widthOff))).toBeLessThan(1.5);
      expect(worst(fits.map(fit => fit.aroundOff))).toBeLessThan(4);
      expect(worst(fits.map(fit => fit.missMm))).toBeLessThan(DISAGREE_MM);
    }
  }, 60_000);

  it('reads a drink can, 66 mm across and 207 mm round, to 2 mm', () => {
    const plan = shots(), seen = photograph(CAN, plan);
    for (const fit of measure(CAN, plan, seen, [30, 80, 130], 'guessed')) {
      expect(Math.abs(fit.widthOff)).toBeLessThan(1);
      expect(Math.abs(fit.aroundOff)).toBeLessThan(2);
    }
  }, 60_000);

  it.each([100, 97])('reads the can beside its pen dot too, with the bar at %d mm', bar => {
    const plan = shots(), seen = photograph(CAN, plan, { bar });
    const fits = measure(CAN, plan, seen, [120, 130, 135, 139], 'guessed');
    expect(fits).toHaveLength(4);
    expect(worst(fits.map(fit => fit.widthOff))).toBeLessThan(1);
    expect(worst(fits.map(fit => fit.aroundOff))).toBeLessThan(2);
  }, 60_000);

  it.each([
    ['dark', [92, 62, 48]],
    ['very dark', [50, 36, 30]],
  ] as const)('fills no wrong size for %s skin, as near the table in colour as the paper is', (_, skin) => {
    const arm: TestObject = { ...FOREARM, skin: [...skin] };
    const plan = shots(), seen = photograph(arm, plan);
    // Against the sheet the edges are plain, and these lines are still read.
    const fits = measure(arm, plan, seen, [15, 40, 60, 105, 120, 135, 150, 165, 180, 195], 'guessed').filter(fit => fit.missMm <= DISAGREE_MM);
    expect(fits.map(fit => fit.distanceMm)).toEqual(expect.arrayContaining([15, 40, 60]));
    expect(worst(fits.map(fit => fit.widthOff))).toBeLessThan(1.5);
    expect(worst(fits.map(fit => fit.aroundOff))).toBeLessThan(4);
  }, 60_000);

  const WOOD = [170, 125, 90] as const, DARK_WOOD = [96, 68, 50] as const;
  const NINE = [15, 40, 60, 105, 120, 150, 165, 180, 195];

  it.each([
    ['a3', 'light', [198, 146, 118], WOOD],
    ['tabloid', 'light', [198, 146, 118], WOOD],
    ['a3', 'dark', [92, 62, 48], DARK_WOOD],
    ['tabloid', 'dark', [92, 62, 48], DARK_WOOD],
  ] as const)('reads a forearm at the asked angle on the %s sheet, %s skin on a table near it in colour', (paper, _, skin, table) => {
    const arm: TestObject = { ...FOREARM, skin: [...skin] };
    const plan = shots(1, SIDE_ASKED), seen = photograph(arm, plan, { page: PAGES[paper], table: [...table] });
    const fits = measure(arm, plan, seen, NINE, 'guessed').filter(fit => fit.missMm <= DISAGREE_MM);
    // A line the app is unsure of is left out, never guessed: dark skin past the sheet's edge or by a square.
    expect(fits.length).toBeGreaterThanOrEqual(6);
    expect(fits.map(fit => fit.distanceMm)).toEqual(expect.arrayContaining([15, 60, 105]));
    expect(worst(fits.map(fit => fit.widthOff))).toBeLessThan(1.5);
    expect(worst(fits.map(fit => fit.aroundOff))).toBeLessThan(4);
  }, 60_000);

  // Why the instructions ask for white out to the sides.
  it.each(['a4', 'letter'] as const)('fills nothing at the asked angle from an %s sheet alone on a wooden table', (paper: Paper) => {
    const plan = shots(1, SIDE_ASKED), seen = photograph(FOREARM, plan, { page: PAGES[paper], table: [...WOOD] });
    expect(measure(FOREARM, plan, seen, NINE, 'guessed')).toEqual([]);
  }, 60_000);

  it('finds the far edge in side photos well below the asked angle, on white paper', () => {
    const paper = PAGES.a4;
    // A sheet of the same paper laid along each long side of the printed one.
    const plan = shots(1, 25), seen = photograph(FOREARM, plan, { page: { width: 3 * paper.width, height: paper.height }, table: [...WOOD] });
    const fits = measure(FOREARM, plan, seen, NINE, 'guessed').filter(fit => fit.missMm <= DISAGREE_MM);
    expect(fits.length).toBeGreaterThanOrEqual(8);
    expect(worst(fits.map(fit => fit.widthOff))).toBeLessThan(1.5);
    expect(worst(fits.map(fit => fit.aroundOff))).toBeLessThan(4);
  }, 60_000);

  it('allows for a sheet the printer shrank, by what its bar measures', () => {
    // The same pictures as of a sheet and object 3% smaller, so the bar measures 97 mm.
    const plan = shots(), seen = photograph(CAN, plan, { bar: 97 });
    for (const fit of measure(CAN, plan, seen, [80], 'true')) expect(fit.widthMm).toBeCloseTo(66 * 0.97, 0);
  }, 60_000);

  it.each([
    ['along the sheet before a side photo', 1, [10, 0]],
    ['across it before the other side photo', 2, [0, 10]],
    ['across it before the top photo', 0, [0, 6]],
  ] as const)('notices the arm sliding %s', (_, moved, slid) => {
    const plan = shots(0.6).map((shot, i) => i === moved ? { ...shot, slid: [...slid] as [number, number] } : shot);
    expect(photograph(FOREARM, plan).placed.moved).toBe(true);
  }, 60_000);

  it('gives no size for a line with an edge missing from one photo, and still gives the others', () => {
    const plan = shots(0.6), { cameras, placed } = photograph(FOREARM, plan);
    const lines = LINES.map((at): Line => ({
      id: String(at), distanceMm: at,
      edges: plan.map((shot, i) => edgePlaces(FOREARM, shot, at).map(point => seenAt(shot, point)).slice(at === 195 && i === 2 ? 1 : 0)),
    }));
    expect(fitLines(cameras, placed.frame, lines).map(fit => fit.distanceMm)).toEqual([15, 60, 105, 150]);
  }, 60_000);

  it('does not call it a disagreement when marks on the true edge are a little along the arm from the line', () => {
    const plan = shots(), { cameras, placed } = photograph(FOREARM, plan);
    const lines = LINES.map((at): Line => ({
      id: String(at), distanceMm: at,
      edges: plan.map((shot, i) => edgePlaces(FOREARM, shot, at === 105 ? at + [30, -30, -30][i]! : at).map(point => seenAt(shot, point))),
    }));
    const fit = fitLines(cameras, placed.frame, lines).find(item => item.distanceMm === 105)!;
    expect(Math.abs(fit.widthMm - 76)).toBeLessThan(1.5);
    expect(fit.missMm).toBeLessThan(1);
  }, 60_000);

  it('refuses dots too close to give the arm a direction', () => {
    const plan = shots(0.6), { cameras } = photograph(CAN, plan);
    const dot = plan.map(shot => seenAt(shot, dotPlaces(CAN)[0]!));
    expect(placeDots(cameras, dot, dot)).toEqual({ problem: expect.stringContaining('too close') });
  }, 60_000);
});
