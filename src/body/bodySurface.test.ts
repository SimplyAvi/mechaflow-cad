// @vitest-environment node
/// <reference types="node" />
/* The questions asked of the body's skin. Intent: what a person wears is drawn on the lifelike body and checked against
 * it (a cuff's inner face on the skin, a strap over the shoulder, no hard part inside the skin), so the distance to the
 * skin, which side of it a point is on and the snug line round a cut must each be true. The bodies are the simulated
 * person at 1750 mm fitted to sample arms 01, 12 and 24 (left) and 06 (right), the designed arm level forward as the arm
 * assist standard draws it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ARMS } from '../measure/sample/arms';
import { bodySurface, closeHoles, cutPoints, hullAround, inClearBox, insideBody, skinDistance, skinNearest, skinNearestByClass } from './bodySurface';
import { BODY, parseBodySkin } from './lifelike/body';
import { armJoints, crownOf, legJoints, poseAtJoints, STANDING, ZERO_ARM, type BodySide, type Vec } from './lifelike/joints';
import { measuredSkeleton } from './lifelike/measured';

const bytes = readFileSync(new URL('../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** Each arm's forearm at its biggest round, as data/sample-arms.json holds it, typed; the body's upper arm is fitted 1.1
 * times as big round, the ratio the arm assist's upper-arm cuff is sized by. */
const ARMS = [
  { id: 'arm-01', side: 'left', forearmGirthMm: 225 },
  { id: 'arm-12', side: 'left', forearmGirthMm: 310 },
  { id: 'arm-24', side: 'left', forearmGirthMm: 365 },
  { id: 'arm-06', side: 'right', forearmGirthMm: 275 },
] as const;
const HEIGHT_MM = 1750, UPPER_ARM_MM = 325.5;
const SUFFIX = { left: 'L', right: 'R' } as const;

function surfaceFor(id: string, side: BodySide) {
  const arm = SAMPLE_ARMS.find(item => item.id === id)!;
  const body = measuredSkeleton({ heightMm: HEIGHT_MM, arm: {
    upperArmMm: UPPER_ARM_MM, forearmMm: arm.forearmLengthMm, handMm: arm.handLengthMm,
    forearmGirthMm: arm.forearmCircumferenceMm, upperArmGirthMm: 1.1 * arm.forearmCircumferenceMm, handBreadthMm: arm.handBreadthMm,
  } });
  const posed = poseAtJoints(body, { ...STANDING, arms: { ...STANDING.arms, [side]: { ...ZERO_ARM, flexionDeg: 90, forearmDeg: 90 } } });
  return { posed, surface: bodySurface(skin, posed) };
}

const lengthAround = (line: readonly Vec[]) => line.reduce((sum, p, i) => { const q = line[(i + 1) % line.length]!; return sum + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); }, 0);

describe('how far a point is from the skin', () => {
  for (const { id, side } of ARMS) {
    const { posed, surface } = surfaceFor(id, side);

    it(`reads a point over the head and one under a sole as that far outside the body fitted to ${id}`, () => {
      // Nothing of the skin is higher than the top of the head or lower than the soles, so the nearest skin is straight
      // below, or above, at exactly the distance the point was put.
      const crown = crownOf(posed), sole = legJoints(posed, side).sole;
      expect(skinDistance(surface, [crown[0], crown[1], crown[2] + 40])).toBeCloseTo(40, 1);
      expect(skinDistance(surface, [sole[0], sole[1], sole[2] - 25])).toBeCloseTo(25, 1);
    });

    it(`reads the joints of ${id}'s body as inside it, and the air round it as outside`, () => {
      const arm = armJoints(posed, side), leg = legJoints(posed, side), other = legJoints(posed, side === 'left' ? 'right' : 'left');
      for (const joint of [arm.shoulder, arm.elbow, arm.wrist, leg.hip, leg.knee]) {
        expect(insideBody(surface, joint)).toBe(true);
        expect(skinDistance(surface, joint)).toBeLessThan(0);
      }
      // Between the knees, with a leg on each side and the trunk above: outside, though the body is all round it.
      const betweenKnees: Vec = [(leg.knee[0] + other.knee[0]) / 2, (leg.knee[1] + other.knee[1]) / 2, leg.knee[2]];
      const ahead: Vec = [arm.shoulder[0] + 400, (leg.hip[1] + other.hip[1]) / 2, arm.shoulder[2] - 150], behind: Vec = [ahead[0] - 800, ahead[1], ahead[2]];
      for (const point of [betweenKnees, ahead, behind]) {
        expect(insideBody(surface, point)).toBe(false);
        expect(skinDistance(surface, point)).toBeGreaterThan(0);
      }
    });

    it(`reads a point just either side of ${id}'s skin on the side every triangle the line ahead of it crosses says`, () => {
      // Points a millimetre or two off the skin, where the grid's boxes cannot say and a line is drawn: each reads as the
      // count of every triangle of the skin the line along x crosses ahead of it says, odd inside and even outside, so
      // the line is held to all of them, not only those it looks at.
      const P = surface.positions, { indices } = surface.skin, triangles = indices.length / 3;
      const crossedAhead = (point: Vec) => {
        let count = 0;
        for (let t = 0; t < triangles; t++) {
          const [a, b, c] = [0, 1, 2].map(k => indices[t * 3 + k]! * 3) as [number, number, number];
          const side = (from: number, to: number) => (P[to + 1]! - P[from + 1]!) * (point[2] - P[from + 2]!) - (P[to + 2]! - P[from + 2]!) * (point[1] - P[from + 1]!);
          const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
          if (!((ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0))) continue;
          if ((bc * P[a]! + ca * P[b]! + ab * P[c]!) / (ab + bc + ca) > point[0]) count++;
        }
        return count;
      };
      // The middle of each 37th triangle of the skin, moved 1.5 mm off it each way, and by a few hundredths of a
      // millimetre sideways so no line runs along an edge.
      const read = { inside: 0, outside: 0 };
      for (let t = 0; t < triangles; t += 37) {
        const [a, b, c] = [0, 1, 2].map(k => [P[indices[t * 3 + k]! * 3]!, P[indices[t * 3 + k]! * 3 + 1]!, P[indices[t * 3 + k]! * 3 + 2]!] as Vec);
        const u: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: Vec = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n: Vec = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], length = Math.hypot(...n);
        const middle: Vec = [(a[0] + b[0] + c[0]) / 3 + 0.0123, (a[1] + b[1] + c[1]) / 3 + 0.0071, (a[2] + b[2] + c[2]) / 3 - 0.0047];
        for (const mm of [1.5, -1.5]) {
          const point: Vec = [middle[0] + n[0] / length * mm, middle[1] + n[1] / length * mm, middle[2] + n[2] / length * mm];
          const inside = insideBody(surface, point);
          expect(inside, `${point}`).toBe(crossedAhead(point) % 2 === 1);
          read[inside ? 'inside' : 'outside']++;
        }
      }
      expect(read.inside).toBeGreaterThan(300);
      expect(read.outside).toBeGreaterThan(300);
    });

    it(`reads a point further off than it looks for as that limit, on its side of ${id}'s skin`, () => {
      const crown = crownOf(posed), leg = legJoints(posed, side), other = legJoints(posed, side === 'left' ? 'right' : 'left');
      expect(skinDistance(surface, [crown[0], crown[1], crown[2] + 500], 60)).toBe(60);
      // The middle of the hips is deeper under the skin than 20 mm.
      expect(skinDistance(surface, [(leg.hip[0] + other.hip[0]) / 2, (leg.hip[1] + other.hip[1]) / 2, leg.hip[2]], 20)).toBe(-20);
    });

    it(`names the part of ${id}'s body whose skin is nearest a point, and none past the limit`, () => {
      // Intent, from the everyday-use checks on the worn arm assist: a part may rest on some of the body and not the rest,
      // so where it is inside the skin the check needs to know whose skin that is, and a cable across the inside of the
      // elbow, the armpit, the neck or the face which part of the skin it touches. Over the head the nearest skin is the
      // head's, under a sole that foot's, and the designed arm's elbow joint is under the skin of its upper arm or forearm.
      const name = (group: number) => BODY.groups[group]?.name ?? 'none';
      const crown = crownOf(posed), sole = legJoints(posed, side).sole, s = SUFFIX[side];
      const over = skinNearest(surface, [crown[0], crown[1], crown[2] + 40]);
      expect(name(over.group)).toBe('head');
      expect(over.distanceMm).toBeCloseTo(40, 1);
      // The nearest triangle is on the head, its corners no further from the point than 40 mm and a triangle's width.
      const corners = [0, 1, 2].map(k => surface.skin.indices[over.triangle * 3 + k]!);
      expect(corners.map(i => name(surface.skin.groups[i * 4]!))).toContain('head');
      for (const i of corners) expect(Math.hypot(surface.positions[i * 3]! - crown[0], surface.positions[i * 3 + 1]! - crown[1], surface.positions[i * 3 + 2]! - crown[2] - 40)).toBeLessThan(40 + 30);
      expect(name(skinNearest(surface, [sole[0], sole[1], sole[2] - 25]).group)).toBe(`foot.${s}`);
      const elbow = skinNearest(surface, armJoints(posed, side).elbow);
      expect([`upperarm.${s}`, `forearm.${s}`]).toContain(name(elbow.group));
      expect(elbow.distanceMm).toBeLessThan(0);
      expect(skinNearest(surface, [crown[0], crown[1], crown[2] + 500], 60)).toEqual({ distanceMm: 60, group: -1, triangle: -1 });
    });

    it(`reads the nearest skin of each overlapping class on ${id}, not only the class of the one nearest triangle`, () => {
      // Intent, from the everyday-use checks' cable figures: a cable close to one region's skin must still be measured against
      // a neighbouring region a little further off. Over the crown, class 1 is all skin and class 2 all skin but the very
      // nearest triangle, so class 2 must read a real, further distance; class 4 is the soles, past the 60 mm asked about.
      const crown = crownOf(posed), point: Vec = [crown[0], crown[1], crown[2] + 40];
      const nearest = skinNearest(surface, point, 60);
      const foot = (t: number) => BODY.groups[surface.skin.groups[surface.skin.indices[t * 3]! * 4]!]?.name.startsWith('foot') ? 4 : 0;
      const [all, rest, soles] = skinNearestByClass(surface, point, 60, t => 1 | (t === nearest.triangle ? 0 : 2) | foot(t), [1, 2, 4]);
      expect(all).toBeCloseTo(nearest.distanceMm, 6);
      expect(rest!).toBeGreaterThanOrEqual(all!);
      expect(rest!).toBeLessThan(60);
      expect(soles).toBe(Infinity);
    });
  }
});

describe('the snug line round a cut through the body', () => {
  for (const { id, side, forearmGirthMm } of ARMS) {
    const { posed, surface } = surfaceFor(id, side);
    const upperArm = [`upperarm.${SUFFIX[side]}`];

    it(`goes round ${id}'s raised upper arm in as much as the arm is big round`, () => {
      // The arm is level forward, so a cut square to it halfway along is an upright plane across the body.
      const { shoulder, elbow } = armJoints(posed, side);
      const middle: Vec = [(shoulder[0] + elbow[0]) / 2, (shoulder[1] + elbow[1]) / 2, (shoulder[2] + elbow[2]) / 2];
      const cut = cutPoints(surface, middle, [1, 0, 0], upperArm);
      for (const point of cut) expect(point[0]).toBeCloseTo(middle[0], 3);
      const girth = lengthAround(hullAround(cut, [0, 1, 0], [0, 0, 1]));
      // 3%: what a tape reads differently pulled snug or loose, the tolerance the body's fit is held to.
      expect(Math.abs(girth / (1.1 * forearmGirthMm) - 1)).toBeLessThan(0.03);
    });

    it(`bridges the hollows of ${id}'s trunk at the waist and leaves no skin outside it`, () => {
      const waistZ = armJoints(posed, side).shoulder[2] - 280;
      const cut = cutPoints(surface, [0, 0, waistZ], [0, 0, 1], ['pelvis', 'spine', 'chest']);
      const line = hullAround(cut, [1, 0, 0], [0, 1, 0]);
      expect(line.length).toBeGreaterThan(8);
      const turn = (o: Vec, a: Vec, b: Vec) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      // Every corner turns the same way, so the line has no hollow, and every point of the cut is on it or inside it.
      line.forEach((point, i) => expect(turn(point, line[(i + 1) % line.length]!, line[(i + 2) % line.length]!)).toBeGreaterThan(0));
      for (const point of cut) line.forEach((from, i) => expect(turn(from, line[(i + 1) % line.length]!, point)).toBeGreaterThan(-1e-6));
      // The snug line is shorter than the skin's own outline, which dips into the hollow of the back, and longer than
      // twice the trunk's breadth, the least a line round it could be.
      const breadth = Math.max(...cut.map(point => point[1])) - Math.min(...cut.map(point => point[1]));
      expect(lengthAround(line)).toBeGreaterThan(2 * breadth);
    });
  }
});

describe('a point well clear of the skin', () => {
  const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  /** How many of the skin's triangles the ray from `from` along `way` passes through, each triangle tried in turn: odd
   * for a point inside the skin. It owes nothing to the surface's boxes, which the quick answer is read from. */
  const crossed = (positions: Float32Array, from: Vec, way: Vec) => {
    const corner = (vertex: number): Vec => [positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!];
    let count = 0;
    for (let t = 0; t < skin.indices.length; t += 3) {
      const a = corner(skin.indices[t]!), toB = minus(corner(skin.indices[t + 1]!), a), toC = minus(corner(skin.indices[t + 2]!), a);
      const p = cross(way, toC), det = dot(toB, p);
      if (Math.abs(det) < 1e-12) continue;
      const fromA = minus(from, a), u = dot(fromA, p) / det, q = cross(fromA, toB), v = dot(way, q) / det;
      if (u >= 0 && v >= 0 && u + v <= 1 && dot(toC, q) / det > 0) count++;
    }
    return count;
  };
  for (const { id, side } of ARMS) {
    it(`is said to be clear of ${id}'s body only where it is outside it`, () => {
      // What reads a pose against the body skips every point said to be clear, so one said clear inside the body would be
      // a part of the arm in the body that nothing counts.
      const { posed, surface } = surfaceFor(id, side), crown = crownOf(posed), middle: Vec = [crown[0], crown[1], crown[2] / 2];
      let clear = 0, unsaid = 0, tried = 0;
      for (let x = -400; x <= 900; x += 35) for (let y = -500; y <= 500; y += 35) for (let z = -100; z <= crown[2] + 100; z += 35) {
        if (!inClearBox(surface, x, y, z)) { unsaid++; continue; }
        // One clear point in 97 is tried, spread through the lattice, along the ray away from the body's middle.
        if (clear++ % 97) continue;
        tried++;
        expect(crossed(surface.positions, [x, y, z], minus([x, y, z], middle)) % 2, `${x}, ${y}, ${z}`).toBe(0);
      }
      expect(clear).toBeGreaterThan(1000);
      expect(unsaid).toBeGreaterThan(1000);
      expect(tried).toBeGreaterThan(100);
      // The same count tells a point in the chest from one outside it.
      const chest: Vec = [crown[0], crown[1], crown[2] - 400];
      expect(crossed(surface.positions, chest, [0, 0.3, 1]) % 2).toBe(1);
      expect(inClearBox(surface, chest[0], chest[1], chest[2])).toBe(false);
      for (const joint of Object.values(armJoints(posed, side))) expect(inClearBox(surface, joint[0], joint[1], joint[2])).toBe(false);
      expect(inClearBox(surface, crown[0], crown[1], crown[2] + 5000)).toBe(true);
    });
  }
});

describe('skin with a part cut away', () => {
  /** How many edges of the triangles only one triangle has. */
  const openEdges = (indices: Uint16Array) => {
    const edges = new Set<string>();
    for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) edges.add(`${indices[t + k]},${indices[t + (k + 1) % 3]}`);
    return [...edges].filter(edge => !edges.has(edge.split(',').reverse().join(','))).length;
  };
  it('is closed across the cut, so the middle of the chest still reads as inside the body', () => {
    const { posed } = surfaceFor('arm-12', 'left');
    const arm = ['upperarm.L', 'forearm.L', 'hand.L'].map(name => BODY.groups.findIndex(group => group.name === name));
    const kept: number[] = [];
    for (let t = 0; t < skin.indices.length; t += 3) {
      const corners = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
      if (!corners.some(vertex => arm.includes(skin.groups[vertex * 4]!))) kept.push(...corners);
    }
    const cut = Uint16Array.from(kept), closed = closeHoles(cut);
    expect(openEdges(cut)).toBeGreaterThan(openEdges(skin.indices));
    expect(openEdges(closed)).toBe(0);
    expect(Array.from(closed.subarray(0, cut.length))).toEqual(kept);
    // Halfway between the shoulder joints and 100 mm down. Through the opening the arm left, the empty boxes in the chest
    // join the air outside, so the open skin reads it as outside.
    const left = armJoints(posed, 'left').shoulder, right = armJoints(posed, 'right').shoulder;
    const chest: Vec = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2, (left[2] + right[2]) / 2 - 100];
    expect(insideBody(bodySurface(skin, posed), chest)).toBe(true);
    expect(insideBody(bodySurface({ ...skin, indices: cut }, posed), chest)).toBe(false);
    expect(insideBody(bodySurface({ ...skin, indices: closed }, posed), chest)).toBe(true);
  });
});
