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

  // With a shorter flare or a deeper rounding, the kernel could not round the ends of each of these.
  it.each(([
    ['shell', 'a tapering child’s arm', [reading('a', 10, 110, 38), reading('b', 170, 170, 58)], { gapMm: 6, wallMm: 3 }],
    ['liner', 'a narrow arm under a thick band', [reading('a', 10, 180, 52), reading('b', 170, 180, 52)], { gapMm: 8, wallMm: 4, openingPercent: 55 }],
    ['shell', 'an arm that grows fast toward the elbow', [reading('a', 10, 150, 50), reading('b', 170, 300, 100)], { gapMm: 6, wallMm: 3 }],
    ['liner', 'the widest gap there is', measured.readings, { gapMm: 15, wallMm: 8 }],
  ] as ['shell' | 'liner', string, BodyReading[], Partial<CuffSettings>][]))('rounds the ends of the %s on %s', (role, _name, readings, settings) => {
    built(piece(role, { ventMm: 0, straps: 0, ...settings }, { ...measured, readings }));
  });
});
