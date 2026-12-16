import { Mesh, Raycaster, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { createGeometry, featureSize, volumeMm3, type SketchPlane, type SolidFeature } from './model';
import { closedProfile, PROFILE_CHORD_TOLERANCE_MM, type ProfileOutline } from './profile';

/** A plate with one straight end and one semicircular end. */
function dProfile(): ProfileOutline {
  return {
    points: [{ id: 'a', uv: [0, -10] }, { id: 'b', uv: [20, -10] }, { id: 'c', uv: [20, 10] }, { id: 'd', uv: [0, 10] }, { id: 'center', uv: [20, 0] }],
    entities: [{ id: 'ab', kind: 'line', start: 'a', end: 'b' }, { id: 'bc', kind: 'arc', start: 'b', end: 'c', center: 'center', clockwise: false }, { id: 'cd', kind: 'line', start: 'c', end: 'd' }, { id: 'da', kind: 'line', start: 'd', end: 'a' }],
  };
}
const extrusion = (profile: ProfileOutline, depthMm: number, plane: SketchPlane = 'XY') => ({ kind: 'profile-extrusion', plane, profile, depthMm }) satisfies SolidFeature;
const reversed = (profile: ProfileOutline): ProfileOutline => ({
  ...profile,
  entities: [...profile.entities].reverse().flatMap(e => e.kind === 'circle' ? [] : [e]).map(e => ({ ...e, start: e.end, end: e.start, ...(e.kind === 'arc' ? { clockwise: !e.clockwise } : {}) })),
});

// Independent scalar mesh oracle: no production geometry or matrix helpers.
function meshMeasure(geometry: BufferGeometry) {
  const attribute = geometry.getAttribute('position'), index = geometry.index;
  const count = index?.count ?? attribute.count;
  const points = Array.from({ length: attribute.count }, (_, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i)]);
  const vertex = (i: number) => points[index ? index.getX(i) : i];
  const edges = new Map<string, { count: number; balance: number }>(), vertices = new Set<string>();
  let signedVolume = 0;
  for (let i = 0; i < count; i += 3) {
    const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
    signedVolume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    const keys = [a, b, c].map(p => JSON.stringify(p));
    keys.forEach((key, j) => {
      vertices.add(key);
      const next = keys[(j + 1) % 3], ascending = key < next, edge = JSON.stringify(ascending ? [key, next] : [next, key]);
      const old = edges.get(edge) ?? { count: 0, balance: 0 };
      edges.set(edge, { count: old.count + 1, balance: old.balance + (ascending ? 1 : -1) });
    });
  }
  return { signedVolume, points, edges, euler: vertices.size - edges.size + count / 3 };
}
function expectClosed(geometry: BufferGeometry) {
  const measured = meshMeasure(geometry);
  expect(measured.euler).toBe(2);
  for (const edge of measured.edges.values()) expect(edge).toEqual({ count: 2, balance: 0 });
  return measured;
}

describe('closed profile extrusion', () => {
  it.each((['XY', 'XZ', 'YZ'] as const).flatMap(plane => [false, true].map(reverse => ({ plane, reverse }))))('caps a line and arc profile on $plane, reversed=$reverse', ({ plane, reverse }) => {
    const feature = extrusion(reverse ? reversed(dProfile()) : dProfile(), 7.125, plane), geometry = createGeometry(feature);
    const measured = expectClosed(geometry);
    const volume = (20 * 20 + Math.PI * 10 ** 2 / 2) * 7.125;
    // Chordal deficit plus a small Float32 allowance, distinct from the exact analytic volume.
    expect(volume - measured.signedVolume).toBeGreaterThan(0);
    expect(volume - measured.signedVolume).toBeLessThan(Math.PI * 10 * PROFILE_CHORD_TOLERANCE_MM * 7.125 + 0.01);
    expect(volumeMm3(feature)).toBeCloseTo(volume, 9);
    expect(featureSize(feature)).toEqual([30, 20, 7.125]);
    const expected = plane === 'XY' ? [[0, -10, 0], [30, 10, 7.125]] : plane === 'XZ' ? [[0, -7.125, -10], [30, 0, 10]] : [[0, 0, -10], [7.125, 30, 10]];
    for (let axis = 0; axis < 3; axis++) {
      expect(Math.abs(Math.min(...measured.points.map(p => p[axis])) - expected[0][axis])).toBeLessThan(0.0021);
      expect(Math.abs(Math.max(...measured.points.map(p => p[axis])) - expected[1][axis])).toBeLessThan(0.0021);
    }
    geometry.dispose();
  });

  it('raycasts the actual cap and curved side rather than rectangular bounds', () => {
    const geometry = createGeometry(extrusion(dProfile(), 7.125)), mesh = new Mesh(geometry);
    mesh.updateMatrixWorld(true);
    const hit = (x: number, y: number) => new Raycaster(new Vector3(x, y, 30), new Vector3(0, 0, -1)).intersectObject(mesh, false);
    expect(hit(10, 0)[0].point.z).toBe(7.125);
    expect(hit(29, 0).length).toBeGreaterThan(0);
    expect(hit(29, 9)).toHaveLength(0); // Inside the bounding box, outside the semicircle.
    geometry.dispose();
  });

  it.each([false, true])('supports a major arc with line closure, clockwise=%s', clockwise => {
    const profile: ProfileOutline = {
      points: [{ id: 'a', uv: [10, 0] }, { id: 'b', uv: [0, clockwise ? 10 : -10] }, { id: 'center', uv: [0, 0] }],
      entities: [{ id: 'arc', kind: 'arc', start: 'a', end: 'b', center: 'center', clockwise }, { id: 'rb', kind: 'line', start: 'b', end: 'center' }, { id: 'ra', kind: 'line', start: 'center', end: 'a' }],
    };
    const geometry = createGeometry(extrusion(profile, 2));
    expect(volumeMm3(extrusion(profile, 2))).toBeCloseTo(Math.PI * 100 * 0.75 * 2, 10);
    expect(closedProfile(profile).bounds).toEqual([[-10, -10], [10, 10]]);
    expectClosed(geometry);
    geometry.dispose();
  });

  it('computes exact arc bounds when tessellation misses a quadrant extreme', () => {
    const profile = dProfile(), angle = 0.123;
    profile.points.forEach(p => { const [x, y] = p.uv; p.uv = [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]; });
    const evaluated = closedProfile(profile);
    expect(evaluated.bounds[1][0]).toBeCloseTo(20 * Math.cos(angle) + 10, 12);
    expect(Math.max(...evaluated.points.map(p => p[0]))).toBeLessThan(evaluated.bounds[1][0]);
  });

  it('rejects open, degenerate, self-crossing and mismatched-arc profiles', () => {
    const open = dProfile(); open.entities.pop();
    const degenerate = dProfile(); degenerate.points[1].uv = [0, -10];
    const crossing = dProfile(); crossing.entities = [{ id: 'a', kind: 'line', start: 'a', end: 'c' }, { id: 'b', kind: 'line', start: 'c', end: 'b' }, { id: 'c', kind: 'line', start: 'b', end: 'd' }, { id: 'd', kind: 'line', start: 'd', end: 'a' }];
    const badArc = dProfile(); badArc.points[2].uv = [20, 11];
    for (const profile of [open, degenerate, crossing, badArc]) expect(() => createGeometry(extrusion(profile, 5))).toThrow();
    for (const depth of [0, -1, NaN, Infinity, 100001]) expect(() => createGeometry(extrusion(dProfile(), depth))).toThrow();
  });
});

describe('circles inside an outline cut holes', () => {
  const holed = (holes: [number, number, number][], profile = dProfile()): ProfileOutline => ({
    points: [...profile.points, ...holes.map(([u, v], i) => ({ id: `h${i}`, uv: [u, v] as [number, number] }))],
    entities: [...profile.entities, ...holes.map(([, , radius], i) => ({ id: `hole${i}`, kind: 'circle' as const, center: `h${i}`, radius }))],
  });
  const ring = (holes: [number, number, number][]) => holed(holes, { points: [{ id: 'o', uv: [0, 0] }], entities: [{ id: 'rim', kind: 'circle', center: 'o', radius: 10 }] });

  it.each(['XY', 'XZ', 'YZ'] as const)('extrudes a watertight solid with holes on %s', plane => {
    const feature = extrusion(holed([[6, 0, 2], [22, 3, 3]]), 4, plane), geometry = createGeometry(feature);
    const measured = meshMeasure(geometry);
    for (const edge of measured.edges.values()) expect(edge).toEqual({ count: 2, balance: 0 });
    expect(measured.euler).toBe(-2); // A body with two through holes.
    const volume = (400 + Math.PI * 50 - Math.PI * (4 + 9)) * 4;
    expect(volumeMm3(feature)).toBeCloseTo(volume, 9);
    expect(Math.abs(measured.signedVolume - volume)).toBeLessThan(0.5);
    expect(featureSize(feature)).toEqual([30, 20, 4]);
    geometry.dispose();
  });

  it('can be seen through, and treats the largest lone circle as the outline', () => {
    const outline = ring([[0, 0, 4]]);
    expect(closedProfile(outline).areaMm2).toBeCloseTo(Math.PI * (100 - 16), 9);
    // Entity order does not decide which circle is the outline.
    expect(closedProfile({ ...outline, entities: [...outline.entities].reverse() }).areaMm2).toBeCloseTo(Math.PI * 84, 9);
    const geometry = createGeometry(extrusion(outline, 5)), mesh = new Mesh(geometry);
    mesh.updateMatrixWorld(true);
    const hit = (x: number) => new Raycaster(new Vector3(x, 0, 30), new Vector3(0, 0, -1)).intersectObject(mesh, false);
    expect(hit(0)).toHaveLength(0);
    expect(hit(7).length).toBeGreaterThan(0);
    geometry.dispose();
  });

  it.each<[string, ProfileOutline]>([
    ['outside the outline', holed([[60, 0, 2]])],
    ['across the edge', holed([[0, 0, 2]])],
    ['touching the edge', holed([[5, 0, 5]])],
    ['around the outline', holed([[10, 0, 100]])],
    ['overlapping each other', holed([[8, 0, 3], [12, 0, 3]])],
    ['nested', holed([[10, 0, 5], [10, 0, 2]])],
    ['two separate circles', ring([[30, 0, 2]])],
    ['a circle crossing the rim', ring([[9, 0, 3]])],
  ])('rejects holes %s', (_, profile) => {
    expect(() => closedProfile(profile)).toThrow('Keep every hole inside the outline');
  });
});
