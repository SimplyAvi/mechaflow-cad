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
import { pressOntoSeat, type Seat } from './seat';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** The skin's numbers are 32-bit, good to 0.00003 mm at a seat's height: under this, a depth is rounding. */
const ROUNDING_MM = 0.001;

/** How far under the seat's top the skin's surface is at its deepest, over the seat. Each triangle is read at its corners
 * and at points across it and along its edges, as an edge can pass through the seat between two corners clear of it. A
 * point counts from a millimetre inside the seat's outline: flesh hanging beside the seat, under its top, is not in it. */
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
      if (x < x0 + 1 || x > x1 - 1 || y < y0 + 1 || y > y1 - 1) continue;
      deepest = Math.max(deepest, seat.topMm - (positions[a + 2]! * u + positions[b + 2]! * v + positions[c + 2]! * w) / steps);
    }
  }
  return deepest;
}

describe.each(WEARERS.map(wearer => [wearer.name, wearer] as const))('the %s wearer’s flesh on the hip assist’s chair', (_, wearer) => {
  const design = hipsDesign(wearer), body: FittedBody = fitBody(skin, wearer);
  const onChair = scenariosOf(design).filter(scenario => scenario.chair);
  /** The skin at a frame of a scenario as the bones alone leave it, and pressed onto the chair's seat. */
  const at = (scenario: typeof onChair[number], frame: ReturnType<typeof play>['frames'][number]) => {
    const suit = wornAt(design, frame.sample, [0, 0], ['loose', 'loose'], scenario, METRIC);
    const unpressed = new Float32Array(body.vertexCount * 3);
    poseBody(body, bodyFrames(body, suit.pose), unpressed);
    const pressed = unpressed.slice(), seat = suit.seat!;
    return { seat, unpressed, pressed, did: pressOntoSeat(body, pressed, seat) };
  };
  const standUp = onChair.find(scenario => scenario.id === 'stand-up')!;
  const seated = () => at(standUp, play(design, 'stand-up').frames[0]!);

  it('sits on the seat, where the bones alone leave the skin more than 20 mm into it', () => {
    const { seat, unpressed, pressed, did } = seated();
    expect(deepestIn(unpressed, body.indices, seat)).toBeGreaterThan(20);
    expect(deepestIn(pressed, body.indices, seat)).toBeLessThan(ROUNDING_MM);
    expect(did.deepestMm).toBeGreaterThan(20);
  });

  // Ten readings a second of every scenario on the chair: sitting, leaning, leaving the seat and landing on it.
  it('has no part of its skin in the seat, and holds the volume it had, at every moment of every scenario on the chair', () => {
    let inSeat = 0, changed = 0, read = 0;
    for (const scenario of onChair) {
      const frames = play(design, scenario.id).frames;
      for (let f = 0; f < frames.length; f += 10) {
        const { seat, unpressed, pressed } = at(scenario, frames[f]!);
        inSeat = Math.max(inSeat, deepestIn(pressed, body.indices, seat));
        changed = Math.max(changed, Math.abs(volumeOf(pressed, body.indices) - volumeOf(unpressed, body.indices)));
        read++;
      }
    }
    expect(read).toBeGreaterThan(100);
    expect(inSeat).toBeLessThan(ROUNDING_MM);
    // A cubic centimetre, of the litre or so the seat presses in under a seated wearer.
    expect(changed).toBeLessThan(1000);
  });

  // Flattened onto the seat and no more, the flesh would have lost what was in the seat: that much has to come out round it.
  it('moves out round the seat what the seat presses in', () => {
    const { seat, unpressed, pressed } = seated();
    const flattened = unpressed.slice();
    for (let i = 0; i < flattened.length; i += 3) {
      if (flattened[i]! > seat.low[0] && flattened[i]! < seat.high[0] && flattened[i + 1]! > seat.low[1] && flattened[i + 1]! < seat.high[1]) flattened[i + 2] = Math.max(flattened[i + 2]!, seat.topMm);
    }
    const lost = volumeOf(unpressed, body.indices) - volumeOf(flattened, body.indices);
    // Over a third of a litre for the small wearer and more for the others.
    expect(lost).toBeGreaterThan(300_000);
    expect(Math.abs(volumeOf(pressed, body.indices) - volumeOf(unpressed, body.indices))).toBeLessThan(lost / 1000);
  });

  it('moves only the flesh the pelvis and the thighs carry', () => {
    const { unpressed, pressed } = seated();
    const fleshy = new Set(['pelvis', 'thigh.L', 'thigh.R'].map(name => GROUP_NAMES.indexOf(name as typeof GROUP_NAMES[number])));
    let elsewhere = 0, moved = 0;
    for (let i = 0; i < body.vertexCount; i++) {
      const same = pressed[i * 3] === unpressed[i * 3] && pressed[i * 3 + 1] === unpressed[i * 3 + 1] && pressed[i * 3 + 2] === unpressed[i * 3 + 2];
      if (!same) moved++;
      if ([0, 1, 2, 3].some(k => body.weight[i * 4 + k]! > 0 && fleshy.has(body.group[i * 4 + k]!))) continue;
      elsewhere++;
      if (!same) throw new Error(`point ${i}, which neither the pelvis nor a thigh carries, was moved`);
    }
    expect(elsewhere).toBeGreaterThan(body.vertexCount / 2);
    expect(moved).toBeGreaterThan(100);
  });

  it('is left exactly as it was once it stands clear of the seat', () => {
    const { unpressed, pressed, did } = at(standUp, play(design, 'stand-up').frames.at(-1)!);
    expect(did).toEqual({ deepestMm: 0, spreadMm: 0, pressedMm3: 0 });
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
