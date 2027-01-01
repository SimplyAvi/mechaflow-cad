// @vitest-environment node
/// <reference types="node" />
/* The lifelike body fitted to a person's height and arm. Intent: an arm assist is designed on a lifelike body the person's
 * size, its arms as long and as big round as the arm measured or simulated for the design, so what is worn on the arm is
 * sized on the arm it is drawn on. The arms are the simulated sample arms 01, 12 and 24 (left) and 06 (right) at the
 * default standing height of 1750 mm, the upper arm the standard proportions' 18.6% of it, 325.5 mm. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ARMS, trueSize } from '../../measure/sample/arms';
import { bodyFrames, GROUP_NAMES, parseBodySkin, poseBody, type GroupName, type Vec3 } from './body';
import { fitMeasured, measuredSkeleton, proportionalArm, type ForearmSection } from './measured';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** Each arm's forearm and hand, as data/sample-arms.json holds them, typed. */
const ARMS = [
  { id: 'arm-01', side: 'L', forearmMm: 209.8, handMm: 160, forearmGirthMm: 225 },
  { id: 'arm-12', side: 'L', forearmMm: 267, handMm: 193, forearmGirthMm: 310 },
  { id: 'arm-24', side: 'L', forearmMm: 308, handMm: 218, forearmGirthMm: 365 },
  { id: 'arm-06', side: 'R', forearmMm: 267, handMm: 193, forearmGirthMm: 275 },
] as const;
const HEIGHT_MM = 1750, UPPER_ARM_MM = 325.5;
/** How close a fitted length must be to the one asked for: a millimetre, less than the layout rounds its own lengths to. */
const TOLERANCE_MM = 1;
/** How close the skin's girth must be to the one asked for: 3%, about what a tape reads differently pulled snug or loose. */
const GIRTH_SHARE = 0.03;

/** The person an arm assist is designed for: the sample arm's lengths and girths, the upper arm taken to be 1.1 times as
 * big round as the forearm, the ratio the arm assist's upper-arm cuff is sized by. */
const skeletonFor = (id: string, forearmSections?: readonly ForearmSection[]) => {
  const arm = SAMPLE_ARMS.find(item => item.id === id)!;
  return measuredSkeleton({ heightMm: HEIGHT_MM, arm: {
    upperArmMm: UPPER_ARM_MM, forearmMm: arm.forearmLengthMm, handMm: arm.handLengthMm,
    forearmGirthMm: arm.forearmCircumferenceMm, upperArmGirthMm: 1.1 * arm.forearmCircumferenceMm, handBreadthMm: arm.handBreadthMm,
    ...(forearmSections ? { forearmSections } : {}),
  } });
};
/** The sample arm's own sections at places from the wrist crease, where the arm assist's flow takes its five readings. */
const sectionsOf = (id: string, places = [15, 60, 105, 150, 195]): ForearmSection[] => places.map(atMm => {
  const size = trueSize(SAMPLE_ARMS.find(item => item.id === id)!, atMm);
  return { atMm, girthMm: size.circumferenceMm, widthMm: size.widthMm };
});
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const length = Math.hypot(...a); return [a[0] / length, a[1] / length, a[2] / length]; };
const distance = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));

/** How far round the outside of points in a plane is: the perimeter of their convex hull, which is what a tape follows. */
function around(points: [number, number][]): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => list.reduce<[number, number][]>((hull, p) => {
    while (hull.length >= 2 && turn(hull.at(-2)!, hull.at(-1)!, p) <= 0) hull.pop();
    return [...hull, p];
  }, []);
  const hull = [...half(sorted).slice(0, -1), ...half([...sorted].reverse()).slice(0, -1)];
  return hull.reduce((sum, p, i) => { const q = hull[(i + 1) % hull.length]!; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
}
/** A tape measure round one group's skin, square to the line `from` → `to`, the given share of the way along it: where the
 * plane crosses each edge of the triangles that group moves most. */
function girthAt(rest: Float32Array, name: GroupName, from: Vec3, to: Vec3, share: number): number {
  const group = GROUP_NAMES.indexOf(name), line = unit(sub(to, from)), at: Vec3 = [0, 1, 2].map(k => from[k]! + (to[k]! - from[k]!) * share) as Vec3;
  const u = unit(cross(line, [1, 0, 0])), w = cross(line, u), points: [number, number][] = [];
  const vertex = (i: number): Vec3 => [rest[i * 3]!, rest[i * 3 + 1]!, rest[i * 3 + 2]!];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const corners = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!corners.every(i => skin.groups[i * 4] === group)) continue;
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const p = sub(vertex(corners[a]!), at), q = sub(vertex(corners[b]!), at), dp = dot(p, line), dq = dot(q, line);
      if ((dp < 0) === (dq < 0)) continue;
      const k = dp / (dp - dq), cut: Vec3 = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
      points.push([dot(cut, u), dot(cut, w)]);
    }
  }
  return around(points);
}

describe('the body’s joints fitted to a standing height and an arm', () => {
  for (const { id, forearmMm, handMm } of ARMS) {
    it(`has arm ${id}'s lengths on both arms, and the legs, trunk and head the proportions give ${HEIGHT_MM} mm`, () => {
      const body = skeletonFor(id);
      for (const side of ['L', 'R'] as const) {
        const [shoulder, elbow, wrist] = [body.pivots[`upperarm.${side}`], body.pivots[`forearm.${side}`], body.pivots[`hand.${side}`]];
        expect(Math.abs(distance(elbow, shoulder) - UPPER_ARM_MM)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(distance(wrist, elbow) - forearmMm)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(distance(body.fingertips[side], wrist) - handMm)).toBeLessThan(TOLERANCE_MM);
        // Drillis and Contini's heights: the hip at 53% of the height and the knee at 28.5%, so a thigh of 428.75 mm; the
        // shoulder at 81.8%, so 504 mm above the hip and 318.5 mm under the top of the head.
        expect(Math.abs(distance(body.pivots[`shank.${side}`], body.pivots[`thigh.${side}`]) - 428.75)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(shoulder[2] - body.pivots[`thigh.${side}`][2] - 504)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(body.crown[2] - shoulder[2] - 318.5)).toBeLessThan(TOLERANCE_MM);
      }
    });
  }

  it('stands in the body’s frame: the lower sole on the floor, the ankles over x = 0, the left side at +y', () => {
    const body = skeletonFor('arm-12');
    expect(Math.min(body.soles.L[2], body.soles.R[2])).toBeCloseTo(0, 6);
    expect((body.pivots['foot.L'][0] + body.pivots['foot.R'][0]) / 2).toBeCloseTo(0, 6);
    expect(body.pivots['upperarm.L'][1]).toBeGreaterThan(150);
    expect(body.pivots['upperarm.R'][1]).toBeLessThan(-150);
  });

  it('gives a height the arm the standard proportions do when no arm is measured', () => {
    // 18.6%, 14.6% and 10.8% of 1750 mm.
    const arm = proportionalArm(HEIGHT_MM);
    expect(Object.keys(arm).sort()).toEqual(['forearmMm', 'handMm', 'upperArmMm']);
    expect(arm.upperArmMm).toBeCloseTo(325.5, 9);
    expect(arm.forearmMm).toBeCloseTo(255.5, 9);
    expect(arm.handMm).toBeCloseTo(189, 9);
  });

  it('fits people outside the range a weight can be fitted at, as an arm’s layout is drawn for them', () => {
    // The arm flow takes a standing height from 500 to 2500 mm.
    for (const heightMm of [500, 2500]) {
      const body = measuredSkeleton({ heightMm, arm: proportionalArm(heightMm) });
      expect(distance(body.pivots['forearm.L'], body.pivots['upperarm.L'])).toBeCloseTo(0.186 * heightMm, 6);
    }
  });
});

describe('the skin fitted to the person', () => {
  for (const { id, side, forearmGirthMm } of ARMS) {
    const skeleton = skeletonFor(id), body = fitMeasured(skin, skeleton);

    it(`is as big round as arm ${id} at the forearm and the upper arm`, () => {
      const [shoulder, elbow, wrist] = [body.pivots[`upperarm.${side}`], body.pivots[`forearm.${side}`], body.pivots[`hand.${side}`]];
      // The forearm is biggest round a little below the elbow; the upper arm is measured half way down.
      const widest = Math.max(...[0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5].map(share => girthAt(body.rest, `forearm.${side}`, elbow, wrist, share)));
      expect(Math.abs(widest / forearmGirthMm - 1)).toBeLessThan(GIRTH_SHARE);
      expect(Math.abs(girthAt(body.rest, `upperarm.${side}`, shoulder, elbow, 0.5) / (1.1 * forearmGirthMm) - 1)).toBeLessThan(GIRTH_SHARE);
    });

    it(`reaches from the floor to the top of the head and to arm ${id}'s fingertips, where the joints say`, () => {
      let lowest = Infinity, highest = -Infinity, furthest = -Infinity;
      const wrist = skeleton.pivots[`hand.${side}`], line = unit(sub(skeleton.fingertips[side], wrist)), hand = GROUP_NAMES.indexOf(`hand.${side}`);
      for (let i = 0; i < body.vertexCount; i++) {
        const p: Vec3 = [body.rest[i * 3]!, body.rest[i * 3 + 1]!, body.rest[i * 3 + 2]!];
        lowest = Math.min(lowest, p[2]); highest = Math.max(highest, p[2]);
        if (skin.groups[i * 4] === hand) furthest = Math.max(furthest, dot(sub(p, wrist), line));
      }
      expect(Math.abs(lowest)).toBeLessThan(TOLERANCE_MM);
      expect(Math.abs(highest - skeleton.crown[2])).toBeLessThan(TOLERANCE_MM);
      expect(Math.abs(furthest - distance(skeleton.fingertips[side], wrist))).toBeLessThan(TOLERANCE_MM);
    });
  }
});

describe('the forearm fitted to its sections along it', () => {
  /** How close the skin's girth must be to the one asked for, where it is given: 1%, a third of what a tape reads differently
   * pulled snug or loose. Past the sections given, where the forearm is held to the mesh's shape less firmly, 1.5%. */
  const PLACED_SHARE = 0.01, HELD_SHARE = 0.015;
  /** The forearm's girth `fromWristMm` from the wrist, cut square to the forearm on the fitted skin. */
  const girthFrom = (rest: Float32Array, skeleton: ReturnType<typeof skeletonFor>, side: 'L' | 'R', fromWristMm: number) => {
    const elbow = skeleton.pivots[`forearm.${side}`], wrist = skeleton.pivots[`hand.${side}`];
    return girthAt(rest, `forearm.${side}`, elbow, wrist, 1 - fromWristMm / distance(wrist, elbow));
  };

  for (const { id } of ARMS) {
    const sections = sectionsOf(id), skeleton = skeletonFor(id, sections), body = fitMeasured(skin, skeleton);

    it(`is as big round as arm ${id} at each place its forearm's section is given, and between them, on both arms`, () => {
      for (const side of ['L', 'R'] as const) {
        for (const { atMm, girthMm } of sections) expect(Math.abs(girthFrom(body.rest, skeleton, side, atMm) / girthMm - 1), `${side} at ${atMm} mm`).toBeLessThan(PLACED_SHARE);
        // Half way between two places it follows the straight line between their girths.
        for (let k = 0; k + 1 < sections.length; k++) {
          const [a, b] = [sections[k]!, sections[k + 1]!];
          expect(Math.abs(girthFrom(body.rest, skeleton, side, (a.atMm + b.atMm) / 2) / ((a.girthMm + b.girthMm) / 2) - 1), `${side} between ${a.atMm} and ${b.atMm} mm`).toBeLessThan(PLACED_SHARE);
        }
      }
    });

    it(`moves only arm ${id}'s forearm skin from where its thickest girth alone puts it`, () => {
      const alone = fitMeasured(skin, skeletonFor(id)), forearms = new Set([GROUP_NAMES.indexOf('forearm.L'), GROUP_NAMES.indexOf('forearm.R')]);
      let moved = 0;
      for (let i = 0; i < body.vertexCount; i++) {
        const shift = Math.hypot(body.rest[i * 3]! - alone.rest[i * 3]!, body.rest[i * 3 + 1]! - alone.rest[i * 3 + 1]!, body.rest[i * 3 + 2]! - alone.rest[i * 3 + 2]!);
        const forearm = [0, 1, 2, 3].some(k => skin.weights[i * 4 + k]! > 0 && forearms.has(skin.groups[i * 4 + k]!));
        if (!forearm) expect(shift, `vertex ${i}`).toBe(0);
        else moved = Math.max(moved, shift);
      }
      expect(moved).toBeGreaterThan(1);
      expect(skeletonFor(id, sections).pivots).toEqual(skeletonFor(id).pivots);
    });
  }

  it('keeps the mesh’s own shape past the first and last section given, no bigger round than the biggest, joined without a step', () => {
    // Only the middle of arm 24's forearm measured: from 60 to 150 mm of its 308. Past 150 mm the mesh's forearm swells
    // toward the elbow, bigger round than the biggest girth given.
    const sections = sectionsOf('arm-24', [60, 105, 150]), skeleton = skeletonFor('arm-24', sections), body = fitMeasured(skin, skeleton);
    const alone = fitMeasured(skin, skeletonFor('arm-24')), biggest = Math.max(...sections.map(item => item.girthMm));
    const girth = (rest: Float32Array, atMm: number) => girthFrom(rest, skeleton, 'L', atMm);
    // Stretched across as at the nearest girth given, the forearm keeps the shape the mesh has there: its girth in step with
    // the forearm fitted to one girth alone, which keeps the mesh's shape all along, until it is as big round as the biggest.
    const expected = (atMm: number, from: number, given: number) => Math.min(biggest, given * girth(alone.rest, atMm) / girth(alone.rest, from));
    for (const atMm of [20, 40]) expect(Math.abs(girth(body.rest, atMm) / expected(atMm, 60, sections[0]!.girthMm) - 1), `at ${atMm} mm`).toBeLessThan(HELD_SHARE);
    for (const atMm of [160, 170, 200, 240, 270]) expect(Math.abs(girth(body.rest, atMm) / expected(atMm, 150, sections[2]!.girthMm) - 1), `at ${atMm} mm`).toBeLessThan(HELD_SHARE);
    expect(girth(alone.rest, 240) / girth(alone.rest, 150) * sections[2]!.girthMm).toBeGreaterThan(1.03 * biggest);
    // No step either side of the measured part: 5 mm further on, the girth is within 3% of the last given.
    expect(Math.abs(girth(body.rest, 155) / sections[2]!.girthMm - 1)).toBeLessThan(0.03);
    expect(Math.abs(girth(body.rest, 55) / sections[0]!.girthMm - 1)).toBeLessThan(0.03);
  });

  it('stretches the forearm by its thickest girth alone where no section given can be read on it', () => {
    const alone = fitMeasured(skin, skeletonFor('arm-12')).rest;
    // None given, and one given past the elbow, 400 mm from the wrist of a forearm 267 mm long.
    for (const given of [[], [{ atMm: 400, girthMm: 300, widthMm: 100 }]]) expect(fitMeasured(skin, skeletonFor('arm-12', given)).rest).toEqual(alone);
  });

  describe('turned with the hand', () => {
    // Arm 12's body standing as the mesh stands, only its forearms twisted; and the same skin with no shape to slide in,
    // which the pose turns as it turns any twisted limb.
    const body = fitMeasured(skin, skeletonFor('arm-12', sectionsOf('arm-12'))), plain = { ...body, shapes: undefined };
    const frames = bodyFrames(body, { turns: {} }), count = body.vertexCount;
    const posed = (from: typeof body, twists: Record<string, number>) => { const out = new Float32Array(count * 3); poseBody(from, frames, out, twists); return out; };
    const moved = (a: Float32Array, b: Float32Array, i: number) => Math.hypot(a[i * 3]! - b[i * 3]!, a[i * 3 + 1]! - b[i * 3 + 1]!, a[i * 3 + 2]! - b[i * 3 + 2]!);

    it('is left as it was fitted when the hand is turned palm down', () => {
      const twists = { 'forearm.L': body.shapes!['forearm.L']!.fittedAt, 'forearm.R': body.shapes!['forearm.R']!.fittedAt };
      const fitted = posed(body, twists), turned = posed(plain, twists);
      for (let i = 0; i < count; i++) expect(moved(fitted, turned, i), `vertex ${i}`).toBeLessThan(1e-3);
    });

    it('slides its skin round its shape from past the elbow on, and leaves the elbow’s own skin as any twist leaves it', () => {
      for (const side of ['L', 'R'] as const) {
        const shape = body.shapes![`forearm.${side}`]!, elbow = body.pivots[`forearm.${side}`], wrist = body.tips[`forearm.${side}`], line = unit(sub(wrist, elbow));
        const forearm = GROUP_NAMES.indexOf(`forearm.${side}`);
        // Palm up: half a turn back from palm down.
        const twists = { [`forearm.${side}`]: shape.fittedAt + (shape.turns - 1) * shape.turnStep };
        const fitted = posed(body, twists), turned = posed(plain, twists);
        let byElbow = 0, slid = 0;
        for (let i = 0; i < count; i++) {
          const along = dot(sub([body.rest[i * 3]!, body.rest[i * 3 + 1]!, body.rest[i * 3 + 2]!], elbow), line);
          if (!(body.group[i * 4] === forearm && body.weight[i * 4]! > 0.999)) continue;
          if (along <= shape.inStepToMm) { byElbow++; expect(moved(fitted, turned, i), `vertex ${i}, ${along.toFixed(0)} mm from the elbow`).toBeLessThan(1e-3); }
          else if (along >= shape.wholeFromMm) slid = Math.max(slid, moved(fitted, turned, i));
        }
        expect(byElbow).toBeGreaterThan(10);
        expect(slid).toBeGreaterThan(5);
        // The elbow's own skin ends within the quarter of the forearm nearest the elbow.
        expect(shape.wholeFromMm).toBeLessThan(0.25 * distance(wrist, elbow));
      }
    });
  });

  it('places the same skin for a size fitted again after another', () => {
    const first = fitMeasured(skin, skeletonFor('arm-01', sectionsOf('arm-01'))).rest;
    fitMeasured(skin, skeletonFor('arm-24', sectionsOf('arm-24')));
    expect(fitMeasured(skin, skeletonFor('arm-01', sectionsOf('arm-01'))).rest).toEqual(first);
  });
});
