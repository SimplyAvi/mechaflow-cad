// @vitest-environment node
/* CI's frontend test parts must each stay under 70% of their time limit (.github/workflows/ci.yml) and still run every test file once. */
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FILE_SECONDS, TimedSequencer } from './timedSequencer';

const root = fileURLToPath(new URL('../..', import.meta.url));
const record: Record<string, number> = JSON.parse(readFileSync(join(root, FILE_SECONDS), 'utf8'));
const recorded = Object.keys(record);
const unmeasured = 'src/measure/notMeasuredYet.test.ts';
const specs = [...recorded, unmeasured].map(path => ({ moduleId: join(root, path) }));
const pathOf = (spec: { moduleId: string }) => relative(root, spec.moduleId);
const sequencer = (shard?: { index: number; count: number }) => new TimedSequencer({ config: { root, shard } });
const parts = (count: number, given = specs) => Array.from({ length: count }, (_, i) => sequencer({ index: i + 1, count }).shard(given).map(pathOf));
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const ciParts = Number(/--shard=\$\{\{ matrix\.part \}\}\/(\d+)/.exec(workflow)![1]);
const total = Object.values(record).reduce((sum, seconds) => sum + seconds, 0);

describe('splitting the test files over CI parts', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('runs every test file, measured or not, in exactly one of %i parts', count => {
    expect(parts(count).flat().sort()).toEqual([...recorded, unmeasured].sort());
  });

  it('gives each part the same files whatever order vitest lists them in', () => {
    const turned = [...specs.slice(100), ...specs.slice(0, 100)];
    expect(parts(ciParts, [...specs].reverse()).map(part => part.sort())).toEqual(parts(ciParts).map(part => part.sort()));
    expect(parts(ciParts, turned).map(part => part.sort())).toEqual(parts(ciParts).map(part => part.sort()));
  });

  it('gives each of CI’s parts within 5% of an even share of the time, starting each file included', () => {
    // vitest's Duration lines on four CI runs: transform, setup, import and environment came to 1.8 s a test file.
    const startSeconds = 1.8;
    const share = (total + startSeconds * recorded.length) / ciParts;
    for (const part of parts(ciParts, recorded.map(path => ({ moduleId: join(root, path) })))) {
      expect(part.reduce((sum, path) => sum + startSeconds + record[path]!, 0)).toBeLessThan(share * 1.05);
    }
  });

  // A file runs on one worker while the rest of its part shares the others, so a file this long holds the part up
  // whatever else it gets: split it. One cuff test file took 359 s of a slow runner's 540 s alone.
  it('has no recorded file longer than half of a part’s even share', () => {
    expect(recorded.filter(path => record[path]! > total / ciParts / 2)).toEqual([]);
  });

  it('starts the longest files first, and counts a file not measured yet as an average one', () => {
    const longest = recorded.reduce((a, b) => (record[b]! > record[a]! ? b : a));
    const shortest = recorded.reduce((a, b) => (record[b]! < record[a]! ? b : a));
    const given = [shortest, unmeasured, longest].map(path => ({ moduleId: join(root, path) }));
    expect(sequencer().sort(given).map(pathOf)).toEqual([longest, unmeasured, shortest]);
    const times = sequencer().sort(specs).map(spec => record[pathOf(spec)] ?? total / recorded.length);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});
