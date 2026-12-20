// @vitest-environment node
/// <reference types="node" />
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Camera, V3 } from './camera';
import { advise, glance, moved, shrink, stillness, TAKE, type Frame, type Shot } from './guide';
import { PAGES, SHEET_MARKERS } from './layout';
import { FOREARM, render, shots, type Shot as Photographed } from './testScene';
import { stanceOf, viewProblems } from './viewpoint';
import { findMarkers, poseOf, ready, solveCameras, type OpenCv } from './vision';

/* The live guidance on rendered frames: what it says as a simulated phone moves. */

let cv: OpenCv;
beforeAll(async () => { ({ cv } = await ready(createRequire(import.meta.url)('@techstark/opencv-js'))); });

const [ABOVE, ONE, OTHER] = shots(0.5, 30) as [Photographed, Photographed, Photographed];
const photograph = (shot: Photographed, seed = 1, arm = FOREARM) => render(arm, shot, { samples: 1, seed, page: PAGES.a3 });

function frame(shot: Photographed): Frame {
  const photo = photograph(shot), markers = findMarkers(cv, photo);
  return { width: photo.width, height: photo.height, markers, camera: poseOf(cv, { ...photo, markers }, 100) };
}
const say = (shot: Shot, at: Photographed, otherSide = 0) => advise(shot, frame(at), otherSide).say;

describe('live guidance on rendered frames', () => {
  it('brings the phone over the arm for the photo from above', () => {
    expect(say(0, { ...ONE, elevation: 40 })).toBe('Move over the arm');
    expect(say(0, { ...ONE, elevation: 45, azimuth: -10 })).toBe('Move toward the wrist');
    expect(say(0, { ...ONE, elevation: 45, azimuth: -170 })).toBe('Move toward the elbow');
    expect(say(0, ABOVE)).toBe('Hold still');
  });

  it('talks a side photo down to 30 degrees and straight across', () => {
    expect(say(1, ABOVE)).toBe('Lower the phone');
    expect(say(1, { ...ONE, elevation: 55 })).toBe('Lower the phone');
    expect(say(1, { ...ONE, elevation: 14 })).toBe('Raise the phone');
    expect(say(1, { ...ONE, azimuth: -55 })).toBe('Move toward the wrist');
    expect(say(1, { ...ONE, azimuth: -125 })).toBe('Move toward the elbow');
    expect(say(1, ONE)).toBe('Hold still');
  });

  it('asks for the second side photo from across the table', () => {
    const first = stanceOf(frame(ONE).camera!).side;
    expect(say(2, ONE, first)).toBe('Go to the other side');
    expect(say(2, OTHER, first)).toBe('Hold still');
  });

  it('asks for the right distance, and for the sheet', () => {
    expect(say(0, { ...ABOVE, distanceMm: 1000 })).toBe('Move closer');
    expect(say(0, { ...ABOVE, distanceMm: 170 })).toBe('Move back');
    expect(advise(0, { width: 640, height: 480, markers: [], camera: null }).say).toBe('Point the phone at the sheet');
    expect(advise(0, { ...frame(ABOVE), markers: frame(ABOVE).markers.slice(0, 2) }).say).toBe('Show more of the sheet');
  });

  it('asks the phone to turn toward an end of the arm that is out of the picture, or back off', () => {
    // Straight above the middle of the arm, aimed along it: the picture's height runs along the sheet.
    const aimed = (offset: number, up = 430): Camera => ({ focalPx: 750, centre: [503.5, 377.5 + offset], k1: 0, rotation: [0, 1, 0, 1, 0, 0, 0, 0, -1], translation: [0, -130, up] as V3 });
    const markers = SHEET_MARKERS.map(({ id }) => ({ id, corners: [] }));
    const from = (offset: number, up?: number) => advise(0, { width: 1008, height: 756, markers, camera: aimed(offset, up) }).say;
    expect(from(0)).toBe('Hold still');
    expect(from(-250)).toBe('Point more toward the wrist');
    expect(from(250)).toBe('Point more toward the elbow');
    expect(from(0, 150)).toBe('Move back');
  });

  it.each([0.55, 0.73, 1.1])('reads the angle from one frame with a lens of focal length %f of its width', focal => {
    for (const shot of [ABOVE, ONE, OTHER]) {
      const at = { ...shot, focalPx: focal * shot.width, distanceMm: 640 * focal };
      const seen = frame(at);
      expect(Math.abs(stanceOf(seen.camera!).down - at.elevation)).toBeLessThan(3);
      const askew = at.azimuth < 0 ? at.azimuth + 90 : 90 - at.azimuth;
      if (at.elevation < 70) expect(Math.abs(stanceOf(seen.camera!).turned - askew)).toBeLessThan(4);
    }
  });

  it('takes a photo only from where the finished set would be accepted', () => {
    // The hardest places it takes from, solved together as the app solves kept photos.
    const edges = [
      { ...ABOVE, elevation: TAKE.aboveFrom + 1 },
      { ...ONE, elevation: TAKE.sideTo - 1, azimuth: -90 + TAKE.turnedTo - 1 },
      { ...OTHER, elevation: TAKE.sideFrom + 1, azimuth: 90 + TAKE.turnedTo - 1 },
    ];
    const first = stanceOf(frame(edges[1]!).camera!).side;
    expect([say(0, edges[0]!), say(1, edges[1]!), say(2, edges[2]!, first)]).toEqual(['Hold still', 'Hold still', 'Hold still']);
    const views = edges.map(shot => {
      const photo = photograph(shot);
      return { width: photo.width, height: photo.height, markers: findMarkers(cv, photo) };
    });
    expect(viewProblems(solveCameras(cv, views, 100).cameras)).toEqual(['', '', '']);
  });
});

describe('telling whether the picture is still', () => {
  const look = (shot: Photographed, seed: number, arm = FOREARM) => {
    const photo = photograph(shot, seed, arm);
    return glance(photo, findMarkers(cv, photo));
  };

  it('is not set off by grain', () => {
    expect(moved(look(ONE, 1), look(ONE, 2))).toBe(false);
  });

  it('sees no change between a small frame and a full-size one brought down to it, and sees one that moved', () => {
    const small = look(ONE, 1);
    const brought = (shot: Photographed) => {
      const photo = shrink(photograph(shot, 2), small.width, small.height);
      return glance(photo, findMarkers(cv, photo));
    };
    const full = shots(0.75, 30)[1]!;
    expect(moved(small, brought(full))).toBe(false);
    expect(moved(small, brought({ ...full, azimuth: full.azimuth + 1.5 }))).toBe(true);
  });

  it('sees the phone move, and the arm move under a phone that is still', () => {
    const before = look(ONE, 1);
    expect(moved(before, look({ ...ONE, azimuth: ONE.azimuth + 1.5 }, 2))).toBe(true);
    expect(moved(before, look(ONE, 2, { ...FOREARM, wristOnSheet: [FOREARM.wristOnSheet[0], FOREARM.wristOnSheet[1] + 12] }))).toBe(true);
  });

  it('counts from the first frame of a still run, so a slow drift starts it again', () => {
    const at = (azimuth: number) => look({ ...ONE, azimuth }, 1);
    let held = stillness(null, at(-84), 0);
    held = stillness(held, at(-84), 200);
    expect(held.since).toBe(0);
    for (let i = 1; i <= 8; i++) held = stillness(held, at(-84 + i * 0.25), 200 + i * 100);
    expect(held.since).toBeGreaterThan(200);
  });
});
