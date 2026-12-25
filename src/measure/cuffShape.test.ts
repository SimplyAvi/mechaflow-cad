// @vitest-environment node
/* The cuff is ordinary geometry: its shape, built here by the real kernel, as docs/measuring.md#forearm-cuff describes it. */
import { beforeAll, describe, expect, it } from 'vitest';
import { EVALUATE_TIMEOUT_MS } from '../kernel/client';
import { type BodyReading } from '../precision/documents';
import { closedProfile } from '../precision/profile';
import { profileOf } from '../precision/sketchGeometry';
import { exportMesh, printFile } from '../print/printFile';
import { armShape, ovalOf, ovalPoint } from './armShape';
import { CUFF_DEFAULTS, FLARE_LENGTH_MM, FLARE_MM, cuffRecord } from './cuff';
import { startKernel, measured, reading, piece, built, meshSolid, standOff, slice } from './cuffTestSupport';

beforeAll(startKernel);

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
});
