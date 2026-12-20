// @vitest-environment node
/* The cuff is ordinary geometry: its shape, built here by the real kernel. */
import { beforeAll, describe, expect, it } from 'vitest';
import { EVALUATE_TIMEOUT_MS } from '../kernel/client';
import { type AroundArm, type BodyReading, type MeasuredReference } from '../precision/documents';
import { closedProfile } from '../precision/profile';
import { profileOf } from '../precision/sketchGeometry';
import { exportMesh, printFile } from '../print/printFile';
import { armShape, AROUND_STEPS, ovalOf, ovalPoint } from './armShape';
import { CUFF_DEFAULTS, FLARE_LENGTH_MM, FLARE_MM, NO_THUMB_RELIEF, RELIEF_MM, reliefNotes, cuffLayout, cuffRecord, type CuffRole, type CuffSettings } from './cuff';
import { startKernel, measured, reading, piece, built, meshSolid } from './cuffTestSupport';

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

/** The lines where a solid's mesh crosses a distance along the arm, across and up from its middle line. */
function slice(solid: { positions: ArrayLike<number>; indices: ArrayLike<number> }, atMm: number, liftMm: number): [[number, number], [number, number]][] {
  return Array.from({ length: solid.indices.length / 3 }, (_, i) => {
    const corners = [0, 1, 2].map(k => [0, 1, 2].map(axis => solid.positions[solid.indices[i * 3 + k]! * 3 + axis]!));
    return corners.flatMap((a, k) => {
      const b = corners[(k + 1) % 3]!;
      if ((a[0]! < atMm) === (b[0]! < atMm)) return [];
      const t = (atMm - a[0]!) / (b[0]! - a[0]!);
      return [[a[1]! + t * (b[1]! - a[1]!), a[2]! + t * (b[2]! - a[2]!) - liftMm] as [number, number]];
    });
  }).filter((cross): cross is [[number, number], [number, number]] => cross.length === 2);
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

  it.each(['shell', 'liner'] as const)('makes the print file of a full-length %s within the time the kernel is given', async role => {
    const part = piece(role);
    const started = performance.now();
    const exported = await exportMesh(part, meshSolid);
    expect(performance.now() - started).toBeLessThan(EVALUATE_TIMEOUT_MS);
    const { check, exactVolumeMm3 } = printFile(part, exported);
    expect(check).toMatchObject({ watertight: true, manifold: true, oriented: true });
    // About 81,000 for the shell. Meshed as finely as other parts it has 344,000, and the kernel may run out of time.
    expect(check.triangles).toBeLessThan(100_000);
    // Coarser, but still the same solid.
    expect(Math.abs(check.volumeMm3 / exactVolumeMm3! - 1)).toBeLessThan(0.001);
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

  // A wrist bump too near the end for a section of its own, and a slim arm read at more places than the blend follows.
  it.each(([
    ['a bump near the wrist end', [reading('a', 15, 176, 60), reading('b', 27, 192, 67), reading('c', 45, 180, 61), reading('d', 105, 220, 72)]],
    ['bumps near both ends', [reading('a', 15, 176, 60), reading('b', 30, 190, 66), reading('c', 95, 222, 76), reading('d', 110, 215, 71)]],
    ['readings every 13 mm', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => reading(`m${i}`, 15 + i * 13, 150 + i * 7 + i % 2 * 3, 53 + i * 2 + i % 2))],
  ] as [string, BodyReading[]][]))('is nowhere inside the arm as measured at any reading: %s', (_name, readings) => {
    const part = piece('liner', { ventMm: 0, straps: 0 }, { ...measured, readings }), solid = built(part), lift = cuffRecord(part)!.liftMm;
    for (const { distanceMm, circumferenceMm, widthMm } of readings.slice(1, -1)) {
      const oval = ovalOf(widthMm!, circumferenceMm!);
      // How far past the oval's furthest line a point is, over every direction: below zero, it is inside.
      const outside = ([u, v]: [number, number]) => Math.max(...Array.from({ length: 360 }, (_, k) => {
        const direction = k * Math.PI / 180, [a, b] = ovalPoint(oval, direction);
        return (u - a) * Math.cos(direction) + (v - b) * Math.sin(direction);
      }));
      const points = slice(solid, distanceMm! + 1e-3, lift).flat();
      expect(points.length).toBeGreaterThan(20);
      // The mesh cuts corners by a few hundredths.
      expect([distanceMm, Math.min(...points.map(outside))]).toEqual([distanceMm, expect.toSatisfy((least: number) => least > -0.1)]);
    }
  });

  // Readings close together near the wrist, which once made the blend swing inside the arm further on.
  it.each(([
    ['three near the wrist', [reading('a', 15, 170, 58), reading('b', 45, 176, 60), reading('c', 60, 186, 64), reading('d', 195, 280, 88)]],
    ['a steady rise', [reading('a', 15, 170, 58), reading('b', 45, 174, 59), reading('c', 60, 186, 64), reading('d', 180, 270, 85)]],
  ] as [string, BodyReading[]][]))('is nowhere inside the arm between crowded readings or at them: %s', (_name, readings) => {
    const part = piece('liner', { ventMm: 0, straps: 0 }, { ...measured, readings }), solid = built(part), lift = cuffRecord(part)!.liftMm;
    const shape = armShape(readings)!;
    const places = [...readings.slice(1, -1).map(item => item.distanceMm!), ...Array.from({ length: 33 }, (_, i) => 20 + i * 5).filter(atMm => atMm < shape.toMm)];
    for (const atMm of places) {
      const oval = shape.sectionAt(atMm)!;
      const outside = ([u, v]: [number, number]) => Math.max(...Array.from({ length: 360 }, (_, k) => {
        const direction = k * Math.PI / 180, [a, b] = ovalPoint(oval, direction);
        return (u - a) * Math.cos(direction) + (v - b) * Math.sin(direction);
      }));
      const off = slice(solid, atMm + 1e-3, lift).flat().map(outside);
      expect(off.length).toBeGreaterThan(20);
      expect([atMm, Math.min(...off)]).toEqual([atMm, expect.toSatisfy((least: number) => least > -0.1)]);
      // The gap, the flare and at most 2 mm more.
      expect([atMm, Math.max(...off)]).toEqual([atMm, expect.toSatisfy((most: number) => most < CUFF_DEFAULTS.gapMm + FLARE_MM + 2)]);
    }
  });

  const point = (id: string, kind: 'bony' | 'sore', name: string, distanceMm: number, around: AroundArm) => ({ id, kind, name, distanceMm, around });
  const marked: MeasuredReference = { ...measured, points: [
    point('p', 'bony', 'Knob', 40, 'little'), point('q', 'sore', 'Graze', 100, 'thumb'), point('r', 'bony', 'Elbow tip', 250, 'underneath'), point('t', 'bony', 'Ridge', 100, 'top'),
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
      if (y > 0) expect(Math.hypot(x - relief.atMm, z - height)).toBeGreaterThan(RELIEF_MM / 2 - 0.05);
    }
  });

  const child = [reading('a', 10, 120, 42), reading('b', 130, 120, 42)];
  // One wall of the band, two across a diagonal join, a wall the opening cuts in two, and a thick band.
  it.each(([
    ['on the side of an adult arm', measured.readings, 100, 'little', {}],
    ['across a diagonal', measured.readings, 100, 'under-thumb', {}],
    ['on a flat wrist', [reading('a', 10, 176, 68), reading('b', 170, 176, 68)], 71, 'under-thumb', {}],
    ['under a child’s arm', child, 70, 'under-little', {}],
    ['in the thickest band', measured.readings, 100, 'under-little', { gapMm: 15, wallMm: 8, openingPercent: 50 }],
  ] as [string, BodyReading[], number, AroundArm, Partial<CuffSettings>][]).flatMap(([name, ...rest]) => (['shell', 'liner'] as const).map(role => [role, name, ...rest] as const)))(
    'leaves no sharp edge round the %s’s relief %s', (role, _name, readings, atMm, around, settings) => {
      const reference: MeasuredReference = { ...measured, readings, points: [point('p', 'bony', 'Knob', atMm, around)] };
      const part = piece(role, { ventMm: 0, straps: 0, ...settings }, reference), solid = built(part);
      const cut = `cuff-${role}/relief1`;
      expect(solid.faces.some(face => face.ref.featureId === cut)).toBe(true);
      const beside = (featureId: string) => solid.edges.filter(edge => edge.ref!.faces.some(face => face.featureId === cut) && edge.ref!.faces.some(face => face.featureId === featureId));
      expect(beside(`cuff-${role}/loft`)).toEqual([]);
      expect(solid.faces.some(face => face.ref.featureId === `cuff-${role}/relief-edges`)).toBe(true);
    });

  it.each(['shell', 'liner'] as const)('cuts the relief through the %s where an edge of it cannot be rounded', role => {
    const reference: MeasuredReference = { ...measured, readings: [reading('a', 10, 148, 56), reading('b', 130, 148, 56)], points: [point('p', 'bony', 'Knob', 70, 'little')] };
    const solid = built(piece(role, { ventMm: 0, straps: 0, openingPercent: 50 }, reference)), cut = `cuff-${role}/relief1`;
    expect(solid.faces.some(face => face.ref.featureId === cut)).toBe(true);
    const square = solid.edges.filter(edge => edge.ref!.faces.some(face => face.featureId === cut) && edge.ref!.faces.some(face => face.featureId === `cuff-${role}/loft`));
    expect(square.length).toBeGreaterThan(0);
  });

  // Both lower diagonals at one distance, on an adult's wrist and on a child's arm.
  it.each(([
    ['an adult wrist', [reading('a', 10, 176, 62), reading('b', 80, 176, 62)]],
    ['a child’s arm', [reading('a', 10, 120, 42), reading('b', 130, 120, 42)]],
  ] as [string, BodyReading[]][]).flatMap(([name, readings]) => (['shell', 'liner'] as const).map(role => [role, name, readings] as const)))('keeps the %s under the middle of %s between reliefs on both lower diagonals', (role, _name, readings) => {
    const reference: MeasuredReference = { ...measured, readings, points: [point('p', 'bony', 'One', 45, 'under-little'), point('q', 'bony', 'Two', 45, 'under-thumb')] };
    const part = piece(role, { ventMm: 0, straps: 0 }, reference), solid = built(part), lift = cuffRecord(part)!.liftMm;
    // How far round the arm the material leaves open at 45 mm, from slices through the mesh there.
    const angles: number[] = [];
    let radius = 0;
    for (const cross of slice(solid, 45.01, lift)) {
      for (let k = 0; k <= 20; k++) {
        const u = cross[0][0] + (cross[1][0] - cross[0][0]) * k / 20, v = cross[0][1] + (cross[1][1] - cross[0][1]) * k / 20;
        if (v < 0) { angles.push(Math.atan2(u, -v)); radius = Math.max(radius, Math.hypot(u, v)); }
      }
    }
    angles.sort((a, b) => a - b);
    const gaps = angles.slice(1).map((to, i) => ({ from: angles[i]!, to })).filter(gap => gap.to - gap.from > 0.2);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]!.to).toBeLessThan(-0.1);
    expect(gaps[1]!.from).toBeGreaterThan(0.1);
    for (const gap of gaps) {
      expect((gap.to - gap.from) * radius).toBeGreaterThan(RELIEF_MM - 2);
      expect((gap.to - gap.from) * radius).toBeLessThan(RELIEF_MM * 1.5);
    }
  });

  it('cuts relief nowhere else, and says on screen why', () => {
    const reference = marked;
    const layout = cuffLayout(reference, CUFF_DEFAULTS);
    expect(layout.reliefs.map(relief => relief.atMm)).toEqual([40]);
    const notes = reliefNotes(reference, layout).join(' ');
    expect(notes).toContain('Relief opening cut over Knob at 40 mm.');
    expect(notes).toContain('Graze at 100 mm is under the cuff and gets no relief opening.');
    expect(notes).toContain('Elbow tip at 250 mm is outside the cuff');
    expect(notes).toContain('Ridge at 100 mm is in the opening');
    expect(notes).toContain(NO_THUMB_RELIEF);
    expect(reliefNotes(measured, cuffLayout(measured, CUFF_DEFAULTS)).join(' ')).toContain('No relief over the wrist bones');
    const unsided = { ...reference, arm: null };
    expect(cuffLayout(unsided, CUFF_DEFAULTS).reliefs).toEqual([]);
    expect(reliefNotes(unsided, cuffLayout(unsided, CUFF_DEFAULTS)).join(' ')).toContain('Knob at 40 mm cannot be placed');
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
