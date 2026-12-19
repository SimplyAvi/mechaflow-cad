// @vitest-environment node
/// <reference types="node" />
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { SHEET_MARKERS } from './layout';
import { seenAt, shots, type Shot } from './testScene';
import { viewProblems } from './viewpoint';
import { ready, solveCameras, type OpenCv } from './vision';

let cv: OpenCv;
beforeAll(async () => { ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js'))); });

const [above, one, other] = shots() as [Shot, Shot, Shot];
const square = { one: { ...one, elevation: 45, azimuth: -90 }, other: { ...other, elevation: 45, azimuth: 90 } };
/** The cameras of three shots, worked out from where the sheet's corners land in each. */
const problems = (plan: Shot[], direction?: Parameters<typeof viewProblems>[1]) => viewProblems(solveCameras(cv, plan.map(shot => ({
  width: shot.width, height: shot.height,
  markers: SHEET_MARKERS.map(({ id, corners }) => ({ id, corners: corners.map(([x, y]) => seenAt(shot, [x, y, 0])) })),
})), 100).cameras, direction);

describe('where photos may be taken from', () => {
  it('accepts one from above and one from each side at about 45 degrees', () => {
    expect(problems([above, one, other])).toEqual(['', '', '']);
    expect(problems([above, square.one, square.other])).toEqual(['', '', '']);
  });

  it.each([
    ['as steep as 49 degrees', { elevation: 49 }, /^$/],
    ['steeper, at 52', { elevation: 52 }, /too steeply down.*Lower the phone/],
    ['as low as 20', { elevation: 20 }, /^$/],
    ['lower, at 15', { elevation: 15 }, /too low.*Raise the phone/],
    ['23 degrees toward the elbow', { azimuth: -67 }, /^$/],
    ['27 degrees toward the elbow', { azimuth: -63 }, /too near the elbow end.*toward the wrist end/],
    ['23 degrees toward the wrist', { azimuth: -113 }, /^$/],
    ['27 degrees toward the wrist', { azimuth: -117 }, /too near the wrist end.*toward the elbow end/],
  ] as const)('judges a side photo taken %s', (_, change, said) => {
    const [top, first, second] = problems([above, { ...square.one, ...change }, square.other]);
    expect(first).toMatch(said);
    expect([top, second]).toEqual(['', '']);
  });

  it('holds the other side photo to the same limits, and wants it from across the table', () => {
    expect(problems([above, square.one, { ...square.other, azimuth: 63 }])[2]).toMatch(/too near the elbow end/);
    expect(problems([above, square.one, { ...square.other, azimuth: 117 }])[2]).toMatch(/too near the wrist end/);
    expect(problems([above, square.one, { ...square.one, azimuth: -95 }])[2]).toMatch(/from the same side/);
  });

  it('measures square from the arm when it does not lie along the sheet', () => {
    const turn = 15 * Math.PI / 180, plan = [above, { ...square.one, azimuth: -102 }, { ...square.other, azimuth: 105 }];
    expect(problems(plan)).toEqual(['', '', '']);
    expect(problems(plan, ([x, y, z]) => [x * Math.cos(turn) + y * Math.sin(turn), y * Math.cos(turn) - x * Math.sin(turn), z]))
      .toEqual(['', expect.stringMatching(/too near the wrist end/), '']);
  });
});
