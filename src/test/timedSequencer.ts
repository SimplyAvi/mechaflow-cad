/* Which of CI's parallel parts runs each test file, and in what order, by how long each file took. */
import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Each test file's seconds, by its path from the repository root; `npm run test:times` replaces them whole. */
export const FILE_SECONDS = 'src/test/fileSeconds.json';

/**
 * What a file costs to start besides its tests, which the record leaves out: vitest's transform, setup, import and
 * environment times came to 1.8 s a file on CI, rounded up here; 1 s or 3 s gives the same parts as 2 s. Without it
 * the files that take no time at all would all go to one part.
 */
const START_SECONDS = 2;

type Spec = { moduleId: string };
type Context = { config: { root: string; shard?: { index: number; count: number } } };

/**
 * vitest's own --shard deals out files by count in hash order, which put 877 s of tests in one part and 396 s in
 * another on the same run. Here each file, longest first, goes to the part with the least time so far, and each
 * part starts its longest files first, so that no long file is left running alone at the end.
 */
export class TimedSequencer {
  private readonly ctx: Context;
  private readonly seconds: (path: string) => number;

  constructor(ctx: Context) {
    this.ctx = ctx;
    const record: Record<string, number> = JSON.parse(readFileSync(join(ctx.config.root, FILE_SECONDS), 'utf8'));
    const times = Object.values(record);
    // A file not measured yet counts as an average one.
    const average = times.reduce((sum, time) => sum + time, 0) / Math.max(times.length, 1);
    this.seconds = path => record[path] ?? average;
  }

  /** Longest first, and files of equal time by path, so that every part's machine reaches the same split. */
  sort<T extends Spec>(specs: readonly T[]): T[] {
    return this.timed(specs).map(item => item.spec);
  }

  shard<T extends Spec>(specs: readonly T[]): T[] {
    const { index, count } = this.ctx.config.shard!;
    const totals = new Array<number>(count).fill(0);
    return this.timed(specs).filter(({ seconds }) => {
      let least = 0;
      for (let part = 1; part < count; part++) if (totals[part]! < totals[least]!) least = part;
      totals[least]! += seconds;
      return least === index - 1;
    }).map(item => item.spec);
  }

  private timed<T extends Spec>(specs: readonly T[]) {
    return specs.map(spec => {
      const path = relative(this.ctx.config.root, spec.moduleId).split(sep).join('/');
      return { spec, path, seconds: START_SECONDS + this.seconds(path) };
    }).sort((a, b) => b.seconds - a.seconds || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
}
