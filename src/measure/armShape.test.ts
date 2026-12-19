import { describe, expect, it } from 'vitest';
import type { BodyPoint, BodyReading } from '../precision/documents';
import {
  arcFacing, armShape, armSurface, aroundLimits, AXIS_HEIGHT_MM, directionAround, ovalAround, ovalOf, ovalPoint, pointPlace, readingState, smoothThrough,
  type Oval,
} from './armShape';

const reading = (id: string, distanceMm: number | null, circumferenceMm: number | null, widthMm: number | null): BodyReading =>
  ({ id, distanceMm, circumferenceMm, widthMm, method: null });
const forearm = [reading('a', 15, 165, 58), reading('b', 60, 180, 62), reading('c', 105, 215, 74), reading('d', 150, 245, 86), reading('e', 195, 262, 93)];
const mm = (value: number) => `${value} mm`;

/** The way round the outline, walked point by point. */
function walked(oval: Oval, steps = 20000): { around: number; width: number; depth: number } {
  const points = Array.from({ length: steps }, (_, k) => ovalPoint(oval, k * 2 * Math.PI / steps));
  const around = points.reduce((sum, [u, v], k) => { const [nu, nv] = points[(k + 1) % steps]!; return sum + Math.hypot(nu - u, nv - v); }, 0);
  const span = (axis: 0 | 1) => Math.max(...points.map(point => point[axis])) - Math.min(...points.map(point => point[axis]));
  return { around, width: span(0), depth: span(1) };
}

describe('the oval of a reading', () => {
  it.each([
    ['wider than deep', 58, 165], ['nearly round', 60, 188], ['round', 60, 60 * Math.PI], ['deeper than wide', 60, 210],
    ['as flat as allowed', 90, aroundLimits(90)[0]], ['as deep as allowed', 60, aroundLimits(60)[1]],
  ])('keeps the width and the way round exactly: %s', (_, width, around) => {
    const oval = ovalOf(width, around);
    const found = walked(oval);
    expect(ovalAround(oval)).toBeCloseTo(around, 9);
    expect(found.around).toBeCloseTo(around, 3);
    expect(found.width).toBeCloseTo(width, 4);
    expect(found.depth).toBeCloseTo(2 * oval.halfDepth, 4);
  });

  it('meets itself smoothly, its arcs tangent where they join', () => {
    for (const oval of [ovalOf(86, 245), ovalOf(55, 190)]) {
      oval.arcs.forEach((arc, i) => {
        const next = oval.arcs[(i + 1) % 4]!;
        const a = ovalPoint(oval, arc.to, 0, arc), b = ovalPoint(oval, next.from, 0, next);
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-9);
      });
    }
  });

  it('stays within half a millimetre of the ellipse of the same width and depth', () => {
    const oval = ovalOf(86, 245), a = oval.halfWidth, b = oval.halfDepth;
    for (let k = 0; k < 360; k++) {
      const [u, v] = ovalPoint(oval, k * Math.PI / 180);
      const scale = 1 / Math.hypot(u / a, v / b);
      expect(Math.abs(Math.hypot(u, v) * (scale - 1))).toBeLessThan(0.5);
    }
  });

  it('faces every direction with the arc that turns through it', () => {
    const oval = ovalOf(58, 165);
    expect(arcFacing(oval, 0)).toBe(oval.arcs[0]);
    expect(arcFacing(oval, Math.PI / 2)).toBe(oval.arcs[1]);
    expect(arcFacing(oval, -Math.PI / 2)).toBe(oval.arcs[3]);
    expect(arcFacing(oval, 5 * Math.PI)).toBe(oval.arcs[2]);
  });
});

describe('a row of the table', () => {
  it('says what is missing and what cannot be right', () => {
    const state = (row: BodyReading, others: BodyReading[] = []) => readingState(row, [...others, row], mm);
    expect(state(reading('x', null, null, null))).toEqual({ state: 'empty' });
    expect(state(reading('x', 15, null, 58))).toEqual({ state: 'incomplete', missing: ['around'] });
    expect(state(reading('x', 900, 165, 58))).toMatchObject({ state: 'invalid', field: 'distance' });
    expect(state(reading('x', 15, 165, 5))).toMatchObject({ state: 'invalid', field: 'width' });
    // The tape round a section cannot be shorter than twice its width.
    expect(state(reading('x', 15, 100, 58))).toMatchObject({ state: 'invalid', field: 'around', reason: expect.stringContaining('136 mm to 300 mm') });
    expect(state(reading('x', 15, 170, 58), [reading('w', 15, 165, 58)])).toMatchObject({ state: 'invalid', field: 'distance' });
    expect(state(reading('x', 15, 165, 58))).toMatchObject({ state: 'ready' });
  });
});

describe('the arm between the readings', () => {
  it('passes exactly through each reading', () => {
    const shape = armShape(forearm)!;
    for (const { distanceMm, circumferenceMm, widthMm } of forearm) {
      const oval = shape.sectionAt(distanceMm!)!;
      expect(ovalAround(oval)).toBeCloseTo(circumferenceMm!, 9);
      expect(oval.halfWidth * 2).toBeCloseTo(widthMm!, 9);
    }
  });

  it('draws nothing before the first reading or past the last', () => {
    const shape = armShape(forearm)!;
    expect([shape.fromMm, shape.toMm]).toEqual([15, 195]);
    for (const outside of [0, 14.99, 195.01, 250]) expect(shape.sectionAt(outside)).toBeNull();
    const surface = armSurface(shape)!;
    const along = Array.from({ length: surface.positions.length / 3 }, (_, i) => surface.positions[i * 3]!);
    expect(Math.min(...along)).toBe(15);
    expect(Math.max(...along)).toBe(195);
    expect(surface.positions.every(Number.isFinite)).toBe(true);
    expect(Math.max(...surface.indices)).toBe(along.length - 1);
  });

  it('takes the readings in order of distance, and only the complete ones', () => {
    const shape = armShape([forearm[3]!, reading('gap', 120, null, 80), forearm[0]!])!;
    expect(shape.readings.map(item => item.id)).toEqual(['a', 'd']);
    expect(armShape([reading('gap', 120, null, 80)])).toBeNull();
    expect(armSurface(armShape([forearm[0]!])!)).toBeNull();
  });

  it('never swings outside two neighbouring readings', () => {
    const at = [15, 60, 105, 150, 195], values = [165, 165, 215, 214, 262], curve = smoothThrough(at, values);
    for (let i = 0; i < at.length - 1; i++) {
      for (let x = at[i]!; x <= at[i + 1]!; x += 1) {
        expect(curve(x)).toBeGreaterThanOrEqual(Math.min(values[i]!, values[i + 1]!) - 1e-9);
        expect(curve(x)).toBeLessThanOrEqual(Math.max(values[i]!, values[i + 1]!) + 1e-9);
      }
    }
  });
});

describe('a marked point', () => {
  const shape = armShape(forearm);
  const point = (values: Partial<BodyPoint>): BodyPoint => ({ id: 'p', kind: 'bony', name: '', distanceMm: 60, around: 'top', ...values });

  it('sits on the skin the way round it says', () => {
    const oval = shape!.sectionAt(60)!;
    expect(pointPlace(point({}), shape, null)).toEqual({ at: [60, expect.closeTo(0, 9), expect.closeTo(oval.halfDepth + AXIS_HEIGHT_MM, 9)] });
    // Palm down, the right thumb is toward -y and the left toward +y.
    const right = pointPlace(point({ around: 'thumb' }), shape, 'right'), left = pointPlace(point({ around: 'thumb' }), shape, 'left');
    expect('at' in right && right.at[1]).toBeCloseTo(-oval.halfWidth, 9);
    expect('at' in left && left.at[1]).toBeCloseTo(oval.halfWidth, 9);
    expect(directionAround('under-little', 'right')).toBeCloseTo(-Math.PI / 4, 9);
  });

  it('says why it is not drawn', () => {
    expect(pointPlace(point({ distanceMm: null }), shape, 'right')).toEqual({ reason: expect.stringContaining('how far') });
    expect(pointPlace(point({ around: 'thumb' }), shape, null)).toEqual({ reason: expect.stringContaining('which arm') });
    expect(pointPlace(point({ distanceMm: 240 }), shape, 'right')).toEqual({ reason: expect.stringContaining('Outside the measured length') });
  });
});
