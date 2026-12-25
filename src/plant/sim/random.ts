/* A seeded random source, so a run of a plant can be replayed exactly: the same seed, definition and actions give the
 * same events at the same times, which the gate and the films rely on. mulberry32: small, fast and good enough for
 * failure times and defect draws; not for anything secret. */

export interface Random {
  /** A number in [0, 1). */
  next(): number;
  /** An exponentially distributed number with this mean, for times between random failures. */
  exponential(mean: number): number;
  /** True with this probability. */
  chance(probability: number): boolean;
}

export function seeded(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    // 1 - next() is in (0, 1], so the logarithm is finite.
    exponential: mean => -Math.log(1 - next()) * mean,
    chance: probability => probability > 0 && next() < probability,
  };
}
