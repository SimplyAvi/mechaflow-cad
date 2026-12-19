// @vitest-environment node
/* The cuff is ordinary geometry: its shape, built here by the real kernel. */
import { beforeAll, describe, expect, it } from 'vitest';
import { type AroundArm, type MeasuredReference } from '../precision/documents';
import { closedProfile } from '../precision/profile';
import { profileOf } from '../precision/sketchGeometry';
import { armShape, AROUND_STEPS, ovalPoint } from './armShape';
import { CUFF_DEFAULTS, FLARE_LENGTH_MM, FLARE_MM, NO_THUMB_RELIEF, RELIEF_MM, reliefNotes, cuffLayout, cuffRecord, type CuffRole, type CuffSettings } from './cuff';
import { startKernel, measured, piece, built } from './cuffTestSupport';

beforeAll(startKernel);

function standOff(positions: ArrayLike<number>, liftMm: number): number[] {
  const shape = armShape(measured.readings)!;
  const outlines = new Map<number, [number, number][]>();
  const outline = (x: number) => {
    const key = Math.round(x * 10) / 10;
    let points = outlines.get(key);
    if (!points) {
      const oval = shape.sectionAt(Math.min(shape.toMm, Math.max(shape.fromMm, key)))!;
      points = Array.from({ length: AROUND_STEPS * 10 }, (_, k) => ovalPoint(oval, k * Math.PI / (AROUND_STEPS * 5)));
      outlines.set(key, points);
    }
    return points;
  };
  const found: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, u = positions[i + 1]!, v = positions[i + 2]! - liftMm, points = outline(x);
    let nearest = Infinity, inside = false;
    for (let k = 0; k < points.length; k++) {
      const [a, b] = [points[k]!, points[(k + 1) % points.length]!];
      nearest = Math.min(nearest, Math.hypot(a[0] - u, a[1] - v));
      if ((a[1] > v) !== (b[1] > v) && u < a[0] + (v - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) inside = !inside;
    }
    found.push(inside ? -nearest : nearest);
  }
  return found;
}

// The real kernel takes several seconds a build, more on a busy runner.
describe('the shape of a forearm cuff', { timeout: 60_000 }, () => {
  it.each(['shell', 'liner'] as const)('has a %s that is one valid solid, lying on the floor with its opening up', role => {
    const part = piece(role);
    for (const feature of part.features) if (feature.kind === 'sketch') closedProfile(profileOf(feature));
    const solid = built(part);
    const [min, max] = solid.bounds;
    const outer = role === 'shell' ? CUFF_DEFAULTS.gapMm + CUFF_DEFAULTS.wallMm : CUFF_DEFAULTS.gapMm;
    expect([min[0], max[0]]).toEqual([expect.closeTo(15, 2), expect.closeTo(195, 2)]);
    // As wide as the arm, the band and the flare at the elbow end, less what rounding takes off the corner.
    expect(max[1] - min[1]).toBeGreaterThan(90 + 2 * (outer + FLARE_MM) - 1.5);
    expect(max[1] - min[1]).toBeLessThan(90 + 2 * (outer + FLARE_MM) + 0.1);
    expect(min[2]).toBeGreaterThan(-0.5);
    expect(min[2]).toBeLessThan(CUFF_DEFAULTS.wallMm + 0.5);
    expect(solid.faces.some(face => face.ref.face === 'start') && solid.faces.some(face => face.ref.face === 'end')).toBe(true);
  });

  it.each(['shell', 'liner'] as const)('has a %s that stands off the arm by its place in the gap, and further out at its flared, rounded ends', role => {
    // Without vents or straps, so every point of the mesh is on the band itself.
    const part = piece(role, { ventMm: 0, straps: 0 });
    const solid = built(part);
    const { gapMm, wallMm } = CUFF_DEFAULTS;
    const [inner, outer] = role === 'shell' ? [gapMm, gapMm + wallMm] : [0, gapMm];
    const off = standOff(solid.positions, cuffRecord(part)!.liftMm);
    const along = (from: number, to: number) => off.filter((_, i) => solid.positions[i * 3]! >= from && solid.positions[i * 3]! <= to);
    const body = along(15 + FLARE_LENGTH_MM, 195 - FLARE_LENGTH_MM);
    expect(Math.min(...body)).toBeGreaterThan(inner - 0.9);
    expect(Math.max(...body)).toBeLessThan(outer + 0.8);
    for (const end of [along(15, 17), along(193, 195)]) {
      expect(Math.min(...end)).toBeGreaterThan(inner + 1);
      expect(Math.max(...end)).toBeGreaterThan(outer + 1);
      expect(Math.max(...end)).toBeLessThan(outer + FLARE_MM + 0.8);
    }
    // Nothing past the first or last reading.
    expect([solid.bounds[0][0], solid.bounds[1][0]]).toEqual([expect.closeTo(15, 2), expect.closeTo(195, 2)]);
    // Every end edge is rounded, on the inside and the outside.
    const rounded = part.features.find(feature => feature.kind === 'fillet')!;
    expect(solid.faces.filter(face => face.ref.featureId === rounded.id).length).toBeGreaterThanOrEqual(24);
  });

  const point = (id: string, kind: 'bony' | 'sore', name: string, distanceMm: number, around: AroundArm) => ({ id, kind, name, distanceMm, around });
  const marked: MeasuredReference = { ...measured, points: [
    point('p', 'bony', 'Knob', 20, 'little'), point('q', 'sore', 'Graze', 100, 'thumb'), point('r', 'bony', 'Elbow tip', 250, 'underneath'), point('t', 'bony', 'Ridge', 100, 'top'),
  ] };
  const short = { toMm: 105, ventMm: 0, straps: 0 };

  it.each(['shell', 'liner'] as const)('cuts relief through the %s over a marked bony point it reaches', role => {
    const relief = cuffLayout(marked, { ...CUFF_DEFAULTS, ...short }).reliefs[0]!;
    const whole = built(piece(role, short)), part = piece(role, short, marked), open = built(part);
    expect(open.volumeMm3).toBeLessThan(whole.volumeMm3 - 100);
    // The right arm's little-finger side is +y: no material is left within the opening there.
    const height = cuffRecord(part)!.liftMm + relief.heightMm;
    for (let i = 0; i < open.positions.length; i += 3) {
      const [x, y, z] = [open.positions[i]!, open.positions[i + 1]!, open.positions[i + 2]!];
      if (y > 0) expect(Math.hypot(x - 20, z - height)).toBeGreaterThan(RELIEF_MM / 2 - 0.05);
    }
  });

  it('cuts relief nowhere else, and says on screen why', () => {
    const reference = marked;
    const layout = cuffLayout(reference, CUFF_DEFAULTS);
    expect(layout.reliefs.map(relief => relief.atMm)).toEqual([20]);
    const notes = reliefNotes(reference, CUFF_DEFAULTS, layout).join(' ');
    expect(notes).toContain('Relief opening cut over Knob at 20 mm.');
    expect(notes).toContain('Graze at 100 mm is under the cuff and gets no relief opening.');
    expect(notes).toContain('Elbow tip at 250 mm is outside the cuff');
    expect(notes).toContain('Ridge at 100 mm is in the opening');
    expect(notes).toContain(NO_THUMB_RELIEF);
    expect(reliefNotes(measured, CUFF_DEFAULTS, cuffLayout(measured, CUFF_DEFAULTS)).join(' ')).toContain('No relief over the wrist bones');
    const unsided = { ...reference, arm: null };
    expect(cuffLayout(unsided, CUFF_DEFAULTS).reliefs).toEqual([]);
    expect(reliefNotes(unsided, CUFF_DEFAULTS, cuffLayout(unsided, CUFF_DEFAULTS)).join(' ')).toContain('Knob at 20 mm cannot be placed');
  });

  it.each<[string, Partial<CuffSettings>]>([
    ['the usual numbers', { toMm: 105 }],
    ['the narrowest opening and the widest gap', { openingPercent: 40, gapMm: 15, ventMm: 6, toMm: 105, straps: 0 }],
    ['the widest opening', { openingPercent: 90, gapMm: 2, toMm: 105, straps: 0 }],
  ])('leaves the asked share of the arm open, liner and rounded edge included, with %s', (_name, settings) => {
    const values = { ...CUFF_DEFAULTS, ...settings, ventMm: 0, straps: 0 };
    const layout = cuffLayout(measured, values);
    const nearest = layout.stations.map(station => ({ atMm: station.atMm, half: values.openingPercent / 100 * station.oval.halfWidth }));
    const open = ['shell', 'liner'].map(role => {
      const solid = built(piece(role as CuffRole, values));
      return nearest.map(({ atMm, half }) => {
        let least = Infinity;
        for (let i = 0; i < solid.positions.length; i += 3) {
          const above = solid.positions[i + 2]! > layout.liftMm;
          if (above && Math.abs(solid.positions[i]! - atMm) < 0.5) least = Math.min(least, Math.abs(solid.positions[i + 1]!));
        }
        return least - half;
      });
    });
    // Whichever of the two comes nearer the middle stops at the opening asked for.
    const closest = open[0]!.map((value, i) => Math.min(value, open[1]![i]!));
    for (const value of closest.filter(Number.isFinite)) expect(value).toBeGreaterThan(-0.7);
  });

  it('cuts every vent and a pair of strap slots below the opening', () => {
    const short = { toMm: 150 };
    const layout = cuffLayout(measured, { ...CUFF_DEFAULTS, ...short });
    expect(layout.side[0]!.count).toBeGreaterThanOrEqual(4);
    expect(layout.side[0]!.heightMm + CUFF_DEFAULTS.ventMm / 2).toBeLessThan(Math.min(...layout.straps.map(strap => strap.bottomMm)));
    const whole = built(piece('shell', { ...short, ventMm: 0, straps: 0 })), vented = built(piece('shell', short));
    expect(vented.volumeMm3).toBeLessThan(whole.volumeMm3 * 0.95);
    // Each vent underneath and through each side leaves a wall of its own, as each slot does.
    const cut = vented.faces.length - whole.faces.length;
    expect(cut).toBeGreaterThanOrEqual(layout.bottom[0]!.count + 2 * layout.side[0]!.count + 8 * layout.straps.length);
  });
});
