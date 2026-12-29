// @vitest-environment node
/* The arm assist standard's cuffs have a hard shell over only part of the turn round the arm, with soft straps round the
 * rest (docs/arm-assist-standard.md, design decision 6): the cuff tool builds that shell, centred underneath the arm or
 * turned toward one side, with the real kernel. Intent: the shell covers the span asked, round the middle asked. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CUFF_DEFAULTS, cuffLayout, EDGE_WEB_MM, SLOT_HEIGHT_MM, settingsProblem, SIDE_SHELL_SPAN_DEG, type CuffSettings } from './cuff';
import { ovalPoint } from './armShape';
import { built, measured, piece, slice, startKernel } from './cuffTestSupport';

beforeAll(startKernel);

/** Where the cross-section's points lie round the arm, measured as the cuff's own band is: up from the width axis, so
 * underneath is 270°, in degrees, turned to lie within 180° of `middleDeg`. */
function directionsAround(settings: CuffSettings, middleDeg: number): number[] {
  const layout = cuffLayout(measured, settings), middle = layout.stations[Math.floor(layout.stations.length / 2)]!;
  const solid = built(piece('shell', settings));
  return slice(solid, middle.atMm, layout.liftMm).flat().map(([u, v]) => {
    const degrees = Math.atan2(v / middle.oval.halfDepth, u / middle.oval.halfWidth) * 180 / Math.PI;
    return middleDeg + (((degrees - middleDeg + 180) % 360) + 360) % 360 - 180;
  });
}

describe('a cuff whose shell covers part of the turn', { timeout: 120_000 }, () => {
  // The edges are rounded by half the wall and the section is not a circle, so the extent is read to a few degrees.
  const TOLERANCE_DEG = 10;
  it.each<[string, number, number]>([
    ['80° underneath', 80, 0],
    ['110° turned 45° toward the first side', 110, 45],
    ['110° turned 45° toward the other side', 110, -45],
    ['150° turned 70° toward the first side', 150, 70],
    ['180° turned 90° toward the other side', 180, -90],
  ])('puts a shell of %s over just that part of the arm', (_name, span, turn) => {
    const settings: CuffSettings = { ...CUFF_DEFAULTS, toMm: 105, ventMm: 0, straps: 0, openOn: 'palm', shellSpanDeg: span, shellTurnDeg: turn };
    expect(settingsProblem(settings)).toBeUndefined();
    const middle = 270 + turn, directions = directionsAround(settings, middle);
    expect(Math.abs(Math.min(...directions) - (middle - span / 2))).toBeLessThan(TOLERANCE_DEG);
    expect(Math.abs(Math.max(...directions) - (middle + span / 2))).toBeLessThan(TOLERANCE_DEG);
  });

  // A shell that crosses one of the arm section's joins must follow the section's own arcs on both sides of it, not cut across.
  it.each<[number, number]>([[150, 70], [180, 90]])('keeps a %s° shell turned %s° to its wall thickness round the arm', (span, turn) => {
    const settings: CuffSettings = { ...CUFF_DEFAULTS, toMm: 105, ventMm: 0, straps: 0, openOn: 'palm', shellSpanDeg: span, shellTurnDeg: turn };
    const layout = cuffLayout(measured, settings), middle = layout.stations[Math.floor(layout.stations.length / 2)]!;
    const skin = Array.from({ length: 720 }, (_, k) => ovalPoint(middle.oval, k * Math.PI / 360));
    const outMm = (point: [number, number]) => Math.min(...skin.map(([u, v]) => Math.hypot(u - point[0], v - point[1])));
    const points = slice(built(piece('shell', settings)), (layout.stations[0]!.atMm + layout.stations.at(-1)!.atMm) / 2, layout.liftMm).flat();
    const wall = { least: settings.gapMm, most: settings.gapMm + settings.wallMm };
    for (const point of points) {
      expect(outMm(point)).toBeGreaterThan(wall.least - 0.25);
      expect(outMm(point)).toBeLessThan(wall.most + 0.25);
    }
  });

  // The strap passes through a slot beside each edge of the shell; a turned shell's edges stand at different heights, so a
  // slot cut level at the unturned edge's height lands inside the shell on one side and misses it on the other.
  it.each<[number, number]>([[110, 45], [110, -45], [150, 70]])('cuts each strap slot beside its own edge of a %s° shell turned %s°', (span, turn) => {
    const settings: CuffSettings = { ...CUFF_DEFAULTS, toMm: 105, ventMm: 0, straps: 2, openOn: 'palm', shellSpanDeg: span, shellTurnDeg: turn };
    const layout = cuffLayout(measured, settings), strap = layout.straps[0]!;
    expect(strap.slots).toHaveLength(2);
    // The shell's sloping edge stands high on one side and nearly underneath the arm on the other.
    const segments = slice(built(piece('shell', settings)), strap.atMm, layout.liftMm);
    const levels = strap.slots!.filter(slotAt => slotAt.kind === 'level'), unders = strap.slots!.filter(slotAt => slotAt.kind === 'under');
    expect(levels).toHaveLength(1);
    expect(unders).toHaveLength(1);
    // A slot's floor is a flat segment at its bottom, on its own side of the arm.
    const floors = segments.filter(([a, b]) => Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(a[1] - levels[0]!.bottomMm) < 0.05);
    expect(floors.length).toBeGreaterThan(0);
    for (const [a] of floors) expect(Math.sign(a[0])).toBe(levels[0]!.side === 'near' ? 1 : -1);
    // The underside slot lies a web in from the shell's own edge, read off the same station cut without straps: the slot
    // is measured from the shell as sliced, not from where the layout says it is.
    const plain = slice(built(piece('shell', { ...settings, straps: 0 })), strap.atMm, layout.liftMm).flat();
    const across = (unders[0] as { acrossMm: number }).acrossMm;
    const lowPoints = plain.filter(([, v]) => v < Math.min(...plain.map(([, w]) => w)) * 0.6).map(([u]) => u);
    // The edge the slot is beside is the end of the shell's low part nearest it.
    const edgeU = [Math.min(...lowPoints), Math.max(...lowPoints)].reduce((nearest, end) => (Math.abs(end - across) < Math.abs(nearest - across) ? end : nearest));
    const walls = segments.filter(([a, b]) => Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) > 1).map(([a]) => Math.abs(a[0] - edgeU));
    expect(walls).toHaveLength(2);
    expect(Math.min(...walls)).toBeGreaterThan(EDGE_WEB_MM - 2);
    expect(Math.min(...walls)).toBeLessThan(EDGE_WEB_MM + 2);
  });

  it('refuses a span narrower or wider than the tool carries, and a shell turned past the side', () => {
    const base = { ...CUFF_DEFAULTS, shellSpanDeg: 100 };
    expect(settingsProblem({ ...base, shellSpanDeg: SIDE_SHELL_SPAN_DEG.least - 1 })).toMatch(/covers 60 to 180 degrees/);
    expect(settingsProblem({ ...base, shellSpanDeg: SIDE_SHELL_SPAN_DEG.most + 1 })).toMatch(/covers 60 to 180 degrees/);
    expect(settingsProblem({ ...base, shellTurnDeg: 91 })).toMatch(/turned no more than 90 degrees/);
  });
});
