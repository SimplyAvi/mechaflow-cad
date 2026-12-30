// @vitest-environment node
/// <reference types="node" />
/* The lifelike body's flesh pressed onto a seat. Asked: the hip assist's simulated wearer's buttocks and thighs press onto
 * the chair's seat as soft tissue does, where the skin was drawn passing some 20 mm into it (and the standing rule that a
 * person is a lifelike body with real anatomy and motion). The bodies are the three simulated wearers the hip assist is
 * sized on, in its own scenarios on its own chair. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hipsDesign, WEARERS } from '../../measure/hips/design';
import { play, scenariosOf } from '../../measure/hips/scenarios';
import { wornAt } from '../../measure/hips/worn';
import { METRIC } from '../../units/units';
import { bodyFrames, fitBody, GROUP_NAMES, parseBodySkin, poseBody, volumeOf, type FittedBody } from './body';
import { pressOntoSeat, sunkInto, type Seat } from './seat';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** The skin's numbers are 32-bit, good to 0.00003 mm at a seat's height: under this, a depth is rounding. */
const ROUNDING_MM = 0.001;

/** How far under the seat's top the skin's surface is at its deepest, over the seat. Each triangle is read at its corners
 * and at points across it and along its edges, as an edge can pass through the seat between two corners clear of it. A
 * point counts from a rounding inside the seat's outline: flesh hanging against the seat's side, under its top, is not in
 * it. */
function deepestIn(positions: Float32Array, indices: Uint16Array, seat: Seat): number {
  const steps = 8, [x0, y0] = seat.low, [x1, y1] = seat.high;
  let deepest = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
    if (Math.min(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!) >= seat.topMm) continue;
    if (Math.max(positions[a]!, positions[b]!, positions[c]!) < x0 || Math.min(positions[a]!, positions[b]!, positions[c]!) > x1) continue;
    for (let u = 0; u <= steps; u++) for (let v = 0; v <= steps - u; v++) {
      const w = steps - u - v;
      const x = (positions[a]! * u + positions[b]! * v + positions[c]! * w) / steps, y = (positions[a + 1]! * u + positions[b + 1]! * v + positions[c + 1]! * w) / steps;
      if (x < x0 + ROUNDING_MM || x > x1 - ROUNDING_MM || y < y0 + ROUNDING_MM || y > y1 - ROUNDING_MM) continue;
      deepest = Math.max(deepest, seat.topMm - (positions[a + 2]! * u + positions[b + 2]! * v + positions[c + 2]! * w) / steps);
    }
  }
  return deepest;
}

/** The skin with each of its points that is in the seat set on the seat's top, and nothing else moved. */
function pointsSetOnTop(positions: Float32Array, seat: Seat): Float32Array {
  const set = positions.slice();
  for (let i = 0; i < set.length; i += 3) {
    if (set[i]! > seat.low[0] && set[i]! < seat.high[0] && set[i + 1]! > seat.low[1] && set[i + 1]! < seat.high[1]) set[i + 2] = Math.max(set[i + 2]!, seat.topMm);
  }
  return set;
}

const SEATED_GROUPS = new Set(['pelvis', 'thigh.L', 'thigh.R'].map(name => GROUP_NAMES.indexOf(name as typeof GROUP_NAMES[number])));
/** The points the pelvis and the thighs carry less than half of that the press moved, and how many points it moved. */
function movedOf(body: FittedBody, unpressed: Float32Array, pressed: Float32Array): { notTheirs: number[]; moved: number } {
  const notTheirs: number[] = [];
  let moved = 0;
  for (let i = 0; i < body.vertexCount; i++) {
    if (pressed[i * 3] === unpressed[i * 3] && pressed[i * 3 + 1] === unpressed[i * 3 + 1] && pressed[i * 3 + 2] === unpressed[i * 3 + 2]) continue;
    moved++;
    let theirs = 0;
    for (let k = 0; k < 4; k++) if (SEATED_GROUPS.has(body.group[i * 4 + k]!)) theirs += body.weight[i * 4 + k]!;
    if (theirs < 0.5) notTheirs.push(i);
  }
  return { notTheirs, moved };
}

describe.each(WEARERS.map(wearer => [wearer.name, wearer] as const))('the %s wearer’s flesh on the hip assist’s chair', (_, wearer) => {
  const design = hipsDesign(wearer), body: FittedBody = fitBody(skin, wearer);
  const onChair = scenariosOf(design).filter(scenario => scenario.chair);
  type Frame = ReturnType<typeof play>['frames'][number];
  /** The skin at a frame of a scenario as the bones alone leave it, and pressed onto the chair's seat, or onto another. */
  const at = (scenario: typeof onChair[number], frame: Frame, other?: (seat: Seat, frame: Frame) => Seat) => {
    const suit = wornAt(design, frame.sample, [0, 0], ['loose', 'loose'], scenario, METRIC);
    const unpressed = new Float32Array(body.vertexCount * 3);
    poseBody(body, bodyFrames(body, suit.pose), unpressed, {}, suit.toes);
    const pressed = unpressed.slice(), seat = other ? other(suit.seat!, frame) : suit.seat!;
    return { seat, unpressed, pressed, did: pressOntoSeat(body, pressed, seat) };
  };
  const standUp = onChair.find(scenario => scenario.id === 'stand-up')!;
  const seated = (other?: (seat: Seat, frame: Frame) => Seat) => at(standUp, play(design, 'stand-up').frames[0]!, other);

  it('sits on the seat, where the bones alone leave the skin more than 20 mm into it', () => {
    const { seat, unpressed, pressed, did } = seated();
    expect(deepestIn(unpressed, body.indices, seat)).toBeGreaterThan(20);
    expect(deepestIn(pressed, body.indices, seat)).toBeLessThan(ROUNDING_MM);
    expect(did.deepestMm).toBeGreaterThan(20);
  });

  // The view says how far the skin it draws is in the seat (the hip assist's `data-hips-in-seat`), and the test that walks
  // the whole app reads it. Set on the seat's top point by point, the skin still passes through the seat between its
  // points, where a triangle runs off the seat's front edge under a thigh: a reading of the points alone would say none.
  it('is read as in the seat by how far its surface is, between its points as well as at them', () => {
    const { seat, unpressed, pressed } = seated();
    const pointsOnTop = pointsSetOnTop(unpressed, seat);
    const between = deepestIn(pointsOnTop, body.indices, seat);
    // 14 mm for the small wearer, 27 mm for the middling.
    expect(between).toBeGreaterThan(10);
    // The reading is of the whole surface: not under the deepest of the places sampled across it, nor over the deepest
    // the surface was before any of its points was set on the top.
    expect(sunkInto(pointsOnTop, body.indices, seat)).toBeGreaterThanOrEqual(between - ROUNDING_MM);
    expect(sunkInto(pointsOnTop, body.indices, seat)).toBeLessThanOrEqual(sunkInto(unpressed, body.indices, seat));
    expect(sunkInto(unpressed, body.indices, seat)).toBeGreaterThanOrEqual(deepestIn(unpressed, body.indices, seat) - ROUNDING_MM);
    expect(sunkInto(pressed, body.indices, seat)).toBeLessThan(ROUNDING_MM);
  });

  // Every scenario on the chair, read ten times a second: sitting, leaning, leaving the seat and landing on it.
  it('has no part of its skin in the seat, lies on it, turns no part of its skin over and holds the volume it had, ten times a second through every scenario on the chair', () => {
    let inSeat = 0, lifted = 0, changed = 0, misreported = 0, turnedOver = 0, read = 0;
    for (const scenario of onChair) {
      const frames = play(design, scenario.id).frames;
      for (let f = 0; f < frames.length; f += 10) {
        const { seat, unpressed, pressed, did } = at(scenario, frames[f]!);
        inSeat = Math.max(inSeat, deepestIn(pressed, body.indices, seat));
        for (let i = 0; i < unpressed.length; i += 3) {
          const inIt = unpressed[i + 2]! < seat.topMm && unpressed[i]! > seat.low[0] && unpressed[i]! < seat.high[0] && unpressed[i + 1]! > seat.low[1] && unpressed[i + 1]! < seat.high[1];
          if (inIt) lifted = Math.max(lifted, pressed[i + 2]! - seat.topMm);
        }
        for (let t = 0; t < body.indices.length; t += 3) {
          const facing = (p: Float32Array) => {
            const a = body.indices[t]! * 3, b = body.indices[t + 1]! * 3, c = body.indices[t + 2]! * 3;
            const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!], v = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
            return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
          };
          const was = facing(unpressed), is = facing(pressed);
          if (was[0]! * is[0]! + was[1]! * is[1]! + was[2]! * is[2]! < 0) turnedOver++;
        }
        const held = volumeOf(unpressed, body.indices) - volumeOf(pressed, body.indices);
        changed = Math.max(changed, Math.abs(held));
        misreported = Math.max(misreported, Math.abs(did.shortMm3 - held));
        read++;
      }
    }
    expect(read).toBeGreaterThan(100);
    expect(inSeat).toBeLessThan(ROUNDING_MM);
    // Flesh the seat pressed lies on its top: clearing the seat's edge lifts the points beside it off the top by under
    // 2 mm, where lifting both ends of an edge alike would lift them 5 to 8 mm.
    expect(lifted).toBeLessThan(3);
    // Facing the other way than the bones leave it: the two sides of the fold between a thigh and the pelvis, each moved
    // out its own way, pass through each other and turn the triangles between them over.
    expect(turnedOver).toBe(0);
    // A cubic centimetre, of the litre or so the seat presses in under a seated wearer; and the press says what it held.
    expect(changed).toBeLessThan(1000);
    expect(misreported).toBeLessThan(1);
  });

  // Set on the seat's top and no more, the flesh would have lost what was in the seat: that much has to come out round it.
  it('holds the volume the seat presses in by moving the flesh beside the seat out, short of the most it may', () => {
    const { seat, unpressed, pressed, did } = seated();
    const lost = volumeOf(unpressed, body.indices) - volumeOf(pointsSetOnTop(unpressed, seat), body.indices);
    // Over a third of a litre for the small wearer and more for the others.
    expect(lost).toBeGreaterThan(300_000);
    expect(Math.abs(volumeOf(pressed, body.indices) - volumeOf(unpressed, body.indices))).toBeLessThan(lost / 1000);
    // Lying flat and round the seat's edge takes in more than setting the points on the top does.
    expect(did.pressedMm3).toBeGreaterThan(lost);
    // The flesh beside the seat moves out by millimetres: 40 mm is the most the press moves it, where it stops short of
    // holding the volume.
    expect(did.spreadMm).toBeGreaterThan(1);
    expect(did.spreadMm).toBeLessThan(40);
    let out = 0;
    for (let i = 0; i < pressed.length; i += 3) {
      if (unpressed[i + 2]! >= seat.topMm && Math.hypot(pressed[i]! - unpressed[i]!, pressed[i + 1]! - unpressed[i + 1]!) > 1) out++;
    }
    expect(out).toBeGreaterThan(100);
  });

  // A chair's seat often runs to some 40 mm short of the back of the knee, further than the hip assist's wearer sits on
  // theirs: the seat's front edge is then under skin the shank carries as much as the thigh. Clearing an edge between that
  // skin and the thigh's by raising both its ends would move those points, by as much as 250 mm.
  it('moves only the flesh the pelvis and the thighs carry at least half of, on its own seat and on one that reaches the knees', () => {
    const own = seated(), onOwn = movedOf(body, own.unpressed, own.pressed);
    expect(onOwn.notTheirs).toEqual([]);
    expect(onOwn.moved).toBeGreaterThan(100);
    const deep = seated((seat, frame) => ({ ...seat, high: [Math.min(...frame.sample.points.legs.map(leg => leg.knee[0])) * 1000 - 40, seat.high[1]] }));
    expect(deep.seat.high[0]).toBeGreaterThan(own.seat.high[0] + 100);
    expect(movedOf(body, deep.unpressed, deep.pressed).notTheirs).toEqual([]);
  });

  it('is left exactly as it was once it stands clear of the seat', () => {
    const { unpressed, pressed, did } = at(standUp, play(design, 'stand-up').frames.at(-1)!);
    expect(did).toEqual({ deepestMm: 0, spreadMm: 0, pressedMm3: 0, shortMm3: 0 });
    expect(pressed).toEqual(unpressed);
  });

  // Frames are 10 ms apart. Sliding a point to the seat's edge, or raising a hanging point alone to clear it, moves it 13
  // to 40 mm in one frame as a thigh leaves the seat. The press's most is 6.1 mm, as the large wearer lands on the seat's
  // front edge.
  it('follows the body leaving the seat and landing on it with no point jumping from one frame to the next', () => {
    let worst = 0;
    for (const id of ['stand-up', 'sit-down'] as const) {
      const scenario = onChair.find(found => found.id === id)!;
      let last: Float32Array | null = null;
      for (const frame of play(design, id).frames) {
        const { unpressed, pressed } = at(scenario, frame);
        const added = pressed.map((value, i) => value - unpressed[i]!);
        if (last) for (let i = 0; i < added.length; i += 3) worst = Math.max(worst, Math.hypot(added[i]! - last[i]!, added[i + 1]! - last[i + 1]!, added[i + 2]! - last[i + 2]!));
        last = added;
      }
    }
    expect(worst).toBeLessThan(8);
  });
});
