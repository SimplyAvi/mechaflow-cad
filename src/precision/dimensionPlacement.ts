/** CSS-pixel placement only. Geometry projection and depth tests belong to the scene. */
export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }
export const overlaps = (a: Rect, b: Rect, gap = 0): boolean => a.x < b.x + b.width + gap && a.x + a.width + gap > b.x && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;

/** Conservative segment/rectangle intersection, including touching boundaries. */
export function crosses(a: Point, b: Point, r: Rect): boolean {
  let low = 0, high = 1;
  for (const axis of ['x', 'y'] as const) {
    const delta = b[axis] - a[axis], size = axis === 'x' ? r.width : r.height;
    if (Math.abs(delta) < 1e-8) { if (a[axis] < r[axis] || a[axis] > r[axis] + size) return false; }
    else {
      const t1 = (r[axis] - a[axis]) / delta, t2 = (r[axis] + size - a[axis]) / delta;
      low = Math.max(low, Math.min(t1, t2)); high = Math.min(high, Math.max(t1, t2));
      if (low > high) return false;
    }
  }
  return true;
}

/** One owner summary, eight fixed offsets per visible anchor, no clamped anchors.
 * Bounds deliberately over-approximate silhouettes. False suppression is safer
 * than drawing a leader through another part or over a hidden feature.
 */
export function placeDimension(anchors: Point[], size: { width: number; height: number }, viewport: { width: number; height: number }, solids: Rect[], controls: Rect[]): { box: Rect; anchor: Point; end: Point } | null {
  const { width, height } = size, gap = 16;
  for (const anchor of anchors) {
    if (anchor.x < 0 || anchor.y < 0 || anchor.x > viewport.width || anchor.y > viewport.height) continue;
    const offsets = [[gap, -height / 2], [-width - gap, -height / 2], [-width / 2, -height - gap], [-width / 2, gap], [gap, -height - gap], [-width - gap, -height - gap], [gap, gap], [-width - gap, gap]];
    for (const [dx, dy] of offsets) {
      const box = { x: anchor.x + dx, y: anchor.y + dy, width, height };
      if (box.x < 8 || box.y < 8 || box.x + width > viewport.width - 8 || box.y + height > viewport.height - 8) continue;
      if ([...solids, ...controls].some(r => overlaps(box, r, 8))) continue;
      const end = { x: Math.max(box.x, Math.min(anchor.x, box.x + width)), y: Math.max(box.y, Math.min(anchor.y, box.y + height)) };
      // Ignore the first half pixel at the actual surface endpoint only.
      const distance = Math.hypot(end.x - anchor.x, end.y - anchor.y);
      const start = { x: anchor.x + (end.x - anchor.x) * 0.5 / distance, y: anchor.y + (end.y - anchor.y) * 0.5 / distance };
      if ([...solids, ...controls].some(r => crosses(start, end, r))) continue;
      return { box, anchor, end };
    }
  }
  return null;
}
