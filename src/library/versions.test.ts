// A published library version never changes: designs pin it. `data/standard-parts.versions.json`
// records the content of every version ever shipped.
// To record new versions: UPDATE_LIBRARY_VERSIONS=1 npx vitest run src/library/versions.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { items } from './catalog';
import { contentHash, standardRecord } from './records';

const path = resolve('data/standard-parts.versions.json');

it('keeps every published standard part version as it was', async () => {
  const current = Object.fromEntries(await Promise.all(items.map(async item =>
    [`${item.itemId}@${item.version}`, await contentHash(standardRecord(item.itemId)!)] as const)));
  let published = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
  // Only ever adds: a recorded version is not rewritten.
  if (process.env.UPDATE_LIBRARY_VERSIONS) {
    published = { ...current, ...published };
    writeFileSync(path, `${JSON.stringify(Object.fromEntries(Object.entries(published).sort(([a], [b]) => a.localeCompare(b))), null, 1)}\n`);
  }
  const changed = Object.keys(current).filter(key => published[key] !== current[key]);
  expect(changed, 'Give each changed part a new version in data/standard-parts.seed.json, then record it.').toEqual([]);
});
