import type { Vec3 } from '../precision/model';

/** The index in `to` paired with each point of `from`, one each, so that the squared distances
 * add up to the least: the Hungarian method, O(n³). Both lists have the same length. */
export function pairClosest(from: Vec3[], to: Vec3[]): number[] {
  const free = to.length;
  const cost = (i: number, j: number) => from[i].reduce((sum, value, axis) => sum + (value - to[j][axis]) ** 2, 0);
  const fromPrice = from.map(() => 0), toPrice = Array<number>(free + 1).fill(0);
  // The point each target is paired with. The extra last target holds the point being placed.
  const owner = Array<number>(free + 1).fill(-1);
  from.forEach((_, start) => {
    const slack = to.map(() => Infinity), previous = to.map(() => free), reached = new Set<number>();
    let at = free;
    owner[free] = start;
    while (owner[at] >= 0) {
      reached.add(at);
      const i = owner[at];
      let step = Infinity, next = free;
      for (let j = 0; j < free; j++) {
        if (reached.has(j)) continue;
        const extra = cost(i, j) - fromPrice[i] - toPrice[j];
        if (extra < slack[j]) { slack[j] = extra; previous[j] = at; }
        if (slack[j] < step) { step = slack[j]; next = j; }
      }
      for (const j of reached) { fromPrice[owner[j]] += step; toPrice[j] -= step; }
      for (let j = 0; j < free; j++) if (!reached.has(j)) slack[j] -= step;
      at = next;
    }
    while (at !== free) {
      owner[at] = owner[previous[at]];
      at = previous[at];
    }
  });
  const pairs = from.map(() => 0);
  for (let j = 0; j < free; j++) pairs[owner[j]] = j;
  return pairs;
}
