import { describe, expect, it } from 'vitest';
import type { SketchFeature } from './documents';
import type { Vec3 } from './model';
import type { UV } from './profile';
import { measureDimension, satisfied, withDimension } from './sketchConstraints';
import { addPoint, newDraft, newSketch } from './sketchDraft';
import { facing, sketchLabel, sketchLabels, withPlacement } from './sketchLabels';

/* Lines from a corner at the origin, along +X and up at 60 degrees. */
const corner: UV = [0, 0];
const sketch = ([[30, 0], corner, [15, 15 * Math.sqrt(3)]] as UV[])
  .reduce((next, point) => addPoint(next, point, 'line'), newDraft(newSketch('plane'))).sketch;
const both = sketch.entities.map(entity => entity.id);
const measured = measureDimension(sketch, both)!;

const at = (degrees: number, radius = 20): UV => [radius * Math.cos(degrees * Math.PI / 180), radius * Math.sin(degrees * Math.PI / 180)];
/** How far `point` is from the nearest drawn curve, not counting the straight lines to the arc's ends. */
const offArc = (lines: Vec3[][], [x, y]: Vec3) => Math.min(...lines.filter(line => line.length > 2).flatMap(line => line.slice(1).map((b, i) => {
  const a = line[i], along = [b[0] - a[0], b[1] - a[1]], size = along[0] ** 2 + along[1] ** 2;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * along[0] + (y - a[1]) * along[1]) / size));
  return Math.hypot(x - a[0] - t * along[0], y - a[1] - t * along[1]);
})));

describe('an angle on the drawing', () => {
  // The four corners of a 60 degree crossing, by plane geometry.
  it.each([[30, 60, 0, 60], [120, 120, 60, 180], [210, 60, 180, 240], [-60, 120, 240, 360]])(
    'placed at %d degrees measures %d, with its arc in that corner', (where, value, low, high) => {
      const pointer = at(where);
      const turned = facing(sketch, measured, pointer);
      expect(turned).toMatchObject({ valueDeg: expect.closeTo(value, 6) });
      // The turned dimension describes the lines as they are, so accepting it moves nothing.
      expect(satisfied(sketch, turned)).toBe(true);
      const label = sketchLabel('XY', sketch, turned, 'mm', 'full', pointer);
      expect(label.text).toBe(`${value}°`);
      expect(label.anchor[0]).toBeCloseTo(pointer[0], 6);
      expect(label.anchor[1]).toBeCloseTo(pointer[1], 6);
      expect(offArc(label.lines, label.anchor)).toBeLessThan(0.1);
      const swept = label.lines[0].slice(1, -1).map(([x, y]) => (Math.atan2(y, x) * 180 / Math.PI + 360) % 360);
      expect(Math.min(...swept)).toBeGreaterThan(low);
      expect(Math.max(...swept)).toBeLessThan(high);
    });

  it.each([30, 75, 150, 239, 241, 300, 355])('keeps its size and carries its arc when dragged to %d degrees', where => {
    const kept = withDimension(sketch, facing(sketch, measured, at(30)), 60);
    const dragged: SketchFeature = withPlacement(kept, kept.dimensions[0].id, at(where));
    const [label] = sketchLabels('XY', dragged, 'mm', null);
    expect(label.text).toBe('60°');
    expect(Math.hypot(label.anchor[0] - at(where)[0], label.anchor[1] - at(where)[1])).toBeLessThan(0.02);
    expect(offArc(label.lines, label.anchor)).toBeLessThan(0.1);
  });

  it('keeps its value on the arc close to the crossing', () => {
    const label = sketchLabel('XY', sketch, measured, 'mm', 'full', at(30, 0.5));
    expect(offArc(label.lines, label.anchor)).toBeLessThan(0.1);
  });

  it('placed again in the next corner, replaces the angle there was', () => {
    const first = withDimension(sketch, measured, 60);
    const again = facing(first, first.dimensions[0], at(120));
    const next = withDimension(first, again, 120);
    expect(next.dimensions).toHaveLength(1);
    expect(next.dimensions[0]).toMatchObject({ id: first.dimensions[0].id, valueDeg: 120 });
    expect(satisfied(next, next.dimensions[0])).toBe(true);
  });
});
