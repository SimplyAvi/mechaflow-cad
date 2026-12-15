import { describe, expect, it } from 'vitest';
import { crosses, overlaps, placeDimension } from './dimensionPlacement';

const size = { width: 200, height: 44 }, viewport = { width: 1000, height: 700 };
describe('bounded screen dimension placement', () => {
  it('places a fixed-size target outside the solid and controls with a truthful edge endpoint', () => {
    const solids = [{ x: 400, y: 200, width: 200, height: 200 }];
    const controls = [{ x: 600, y: 150, width: 300, height: 300 }];
    const result = placeDimension([{ x: 600, y: 200 }, { x: 400, y: 200 }], size, viewport, solids, controls)!;
    expect(result.box.width).toBe(200); expect(result.box.height).toBe(44);
    // The right-hand control forces the deterministic upper-left alternative.
    expect(result.box).toEqual({ x: 384, y: 140, width: 200, height: 44 });
    expect(result.anchor).toEqual({ x: 600, y: 200 });
    for (const obstacle of [...solids, ...controls]) expect(overlaps(result.box, obstacle, 8)).toBe(false);
    expect(placeDimension([{ x: 600, y: 200 }, { x: 400, y: 200 }], size, viewport, solids, controls)).toEqual(result);
  });
  it('never clamps an offscreen anchor, shrinks a target or paints across a silhouette', () => {
    expect(placeDimension([{ x: -1, y: 200 }], size, viewport, [], [])).toBeNull();
    expect(placeDimension([{ x: 500, y: 350 }], size, viewport, [{ x: 0, y: 0, ...viewport }], [])).toBeNull();
    expect(placeDimension([{ x: 100, y: 100 }], size, { width: 100, height: 100 }, [], [])).toBeNull();
    expect(crosses({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 40, y: 40, width: 20, height: 20 })).toBe(true);
    expect(crosses({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 40, y: 40, width: 20, height: 20 })).toBe(false);
  });
});
