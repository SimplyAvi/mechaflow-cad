// @vitest-environment node
/* The cuff's relief openings over marked points, built here by the real kernel, as docs/measuring.md#relief-over-marked-points describes them. */
import { beforeAll, describe, expect, it } from 'vitest';
import { type AroundArm, type BodyReading, type MeasuredReference } from '../precision/documents';
import { CUFF_DEFAULTS, NO_THUMB_RELIEF, RELIEF_MM, reliefNotes, cuffLayout, cuffRecord, type CuffSettings } from './cuff';
import { startKernel, measured, reading, piece, built, slice } from './cuffTestSupport';

beforeAll(startKernel);

// The real kernel takes several seconds a build, more on a busy runner.
describe('the shape of a forearm cuff', { timeout: 60_000 }, () => {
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
});
