// @vitest-environment node
/* A cuff builds in the real kernel across its numbers and across arms. */
import { beforeAll, describe, it } from 'vitest';
import { type CuffSettings } from './cuff';
import { type BodyReading } from '../precision/documents';
import { startKernel, reading, measured, piece, built } from './cuffTestSupport';

beforeAll(startKernel);

// The real kernel takes several seconds a build, more on a busy runner.
describe('a forearm cuff', { timeout: 60_000 }, () => {
  // Shorter cuffs, so there are fewer vents to cut.
  const roles = ['shell', 'liner'] as const;

  it.each(([
    ['a thick wall and a wide gap', { wallMm: 4, gapMm: 6, toMm: 105 }],
    ['a narrow opening', { openingPercent: 50, toMm: 105 }],
    ['a wide opening and three straps', { openingPercent: 85, straps: 3, strapWidthMm: 20, toMm: 120 }],
    ['part of the forearm', { fromMm: 30, toMm: 120, straps: 1 }],
    ['foam and no vents', { liner: 'foam', ventMm: 0, toMm: 105 }],
  ] as [string, Partial<CuffSettings>][]).flatMap(([name, settings]) => roles.map(role => [role, name, settings] as const)))('builds the %s with %s', (role, _name, settings) => {
    built(piece(role, settings));
  });

  it.each(([
    ['a small child’s arm', [reading('a', 10, 120, 42), reading('b', 70, 140, 48), reading('c', 130, 160, 55)]],
    ['a large arm that is deeper than wide near the elbow', [reading('a', 20, 200, 68), reading('b', 110, 280, 86), reading('c', 210, 330, 100)]],
    ['two readings only', [reading('a', 20, 170, 60), reading('b', 180, 260, 85)]],
  ] as [string, BodyReading[]][]).flatMap(([name, readings]) => roles.map(role => [role, name, readings] as const)))('builds the %s round %s', (role, _name, readings) => {
    built(piece(role, {}, { ...measured, readings }));
  });
});
