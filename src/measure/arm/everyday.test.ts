// @vitest-environment node
/* The arm assist's out-of-the-way checks (docs/arm-assist-standard.md, "Out of the wearer's way" and "Day to day").
 * Intent: each check fails with a part placed where it presses or hits, by a depth typed or worked out from where it is
 * placed, and passes when the part is clear; each hard piece of a part is read all over, at every corner and across its
 * faces, and webbing on it is not; the palm hook is left where it is and not judged; a reach that would carry the hand,
 * or what is worn on the forearm or the hand, into the body stops where they first meet, as the ask chose over
 * redrawing the hand assist, and says how far short of the study's angles; the day-to-day aspects the standard was
 * asked to add (getting into a car seat, the motors' heat and noise, one-handed buckles, the straps' pressure, taking
 * it off in an emergency) each read their figure from what is placed; on the simulated arms 01, 12 and 24 and right
 * arms every check reads Pass or Fail with the part, the activity, the angle, the millimetres, where its limit comes
 * from, and for a failure what would make it pass; and, from the ask for the shoulder's flexion and abduction links,
 * the joints check reads both halves of each of the shoulder's three bearings and passes on all six arms. The parts
 * here are points placed on the worn body of simulated arm 12 in the pose the design is drawn in, where every piece of
 * the person is where the parts were placed. */
import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { activitiesFor, frameAt, type ActivityId } from '../../body/activities';
import { bodySurface, insideBody } from '../../body/bodySurface';
import { BODY, parseBodySkin } from '../../body/lifelike/body';
import { armJoints, crownOf, type ArmPose, type Vec } from '../../body/lifelike/joints';
import { personBrief, withPerson } from '../../body/person';
import { REGION_BIT, type SkinRegion } from '../../body/skinRegions';
import { legJoints } from '../../body/lifelike/joints';
import { trunkOf } from '../../body/harness';
import { intoSlab, type Slab, type Surroundings } from '../../body/surroundings';
import type { WornPart } from '../../body/wornShapes';
import { newAssembly } from '../../precision/documents';
import { startingSettings } from '../cuff';
import { parseHandAssets } from '../hand/lifelike';
import { SAMPLE_ARMS } from '../sample/arms';
import { carriedBy } from './dayToDay';
import { aboveHead, atTheEar, bearingMm, bentTo, carrierOf, cuffsAtFullBend, everydayChecks, everydayPose, fasteningsOf, findingsAt, finish, poseOf, prepareEveryday, reachFastening, readActivity, sleeveAt, SLEEVE_EASE_MM, stopWords, strapsPress, surroundingsFor, takenOff, type EverydayInput, type Finding } from './everyday';
import { forearmShelled } from './cuffs';
import { drawArm, inputsOf, savedOf, withSimulatedArm } from './progress';
import { armDesign } from './standard';
import { drawnForearm, drawnHand, wearerOf } from './wearer';
import { wornArm } from './worn';

const file = (path: string) => { const bytes = readFileSync(new URL(`../../../public/${path}`, import.meta.url)); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); };
const skin = parseBodySkin(file('body/skin.bin'));
const handAssets = parseHandAssets(file('hand/skin.bin'), file('hand/bones.bin'));
const WHOLE_ARM = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
const SAFETY = 2;
/** The cuffs' liner, mm: the give the device has against the arm. */
const LINER_MM = 3;
/** 32 in, the narrowest clear width an accessible door may have (2010 ADA Standards, 404.2.3). */
const DOOR_MM = 32 * 25.4;

function designFor(id: string, side: 'left' | 'right', heightMm?: number) {
  const drawn = drawArm(withSimulatedArm(withPerson(newAssembly(`Arm ${id}`), personBrief(WHOLE_ARM, side, heightMm)), SAMPLE_ARMS.find(arm => arm.id === id)!), SAFETY);
  const design = armDesign(inputsOf(drawn, SAFETY)!), wearer = wearerOf(drawn, drawn.measuredReference!)!;
  // The lifelike hand and forearm the view draws in place of the body's own, as the app works the checks out with them.
  return { drawn, design, wearer, hand: drawnHand(wearer, drawn.measuredReference!, handAssets), forearm: drawnForearm(wearer, drawn.measuredReference!, handAssets) };
}

const { wearer, forearm: drawnFore } = designFor('arm-12', 'left');
const posed = wearer.posed, surface = bodySurface(skin, posed);
const activity = (id: ActivityId) => activitiesFor('left').find(item => item.id === id)!;
const NOTHING: Surroundings = { slabs: [], doorway: null };
const IDENTITY = new Matrix4();

/** A part that is one point. */
const pointPart = (id: string, name: string, at: Vec, more: Partial<WornPart> = {}): WornPart => ({
  id, name, on: 'body', paddingMm: 0, at, label: { at }, shapes: [{ color: '#000000', mesh: { positions: [...at, ...at, ...at], indices: [0, 1, 2] } }], ...more,
});
/** The harness's load for the checks that do not weigh it, kg. */
const CARRIED_KG = 2;
const prepared = (parts: WornPart[], carriedKg = CARRIED_KG) => prepareEveryday({ skin, wearer, parts, linerMm: LINER_MM, carriedKg });
/** What the checks read with `parts` on the person in the design's pose, read as `id`. */
function findings(parts: WornPart[], id: ActivityId = 'rest', around: Surroundings = NOTHING): Finding[] {
  const prep = prepared(parts);
  return findingsAt(prep, poseOf(prep, activity(id), 0, posed), surface, around);
}

/* The skin's points in the design's pose, and each point's outward normal, from the triangles round it. */
const P = surface.positions, count = P.length / 3;
const vertex = (i: number): Vec => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
const normals = new Float32Array(P.length);
for (let t = 0; t < skin.indices.length; t += 3) {
  const [a, b, c] = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!].map(vertex) as [Vec, Vec, Vec];
  const u = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), v = new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]), n = u.cross(v);
  for (const k of [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!]) { normals[k * 3] += n.x; normals[k * 3 + 1] += n.y; normals[k * 3 + 2] += n.z; }
}
const normal = (i: number): Vec => { const n = new Vector3(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]).normalize(); return [n.x, n.y, n.z]; };
const along = (p: Vec, n: Vec, mm: number): Vec => [p[0] + n[0] * mm, p[1] + n[1] * mm, p[2] + n[2] * mm];
const groupOf = (name: string) => BODY.groups.findIndex(group => group.name === name);
/** The skin's point of a group nearest `near`. */
function skinPoint(group: string, near: (p: Vec) => number): number {
  const g = groupOf(group);
  let best = -1, score = Infinity;
  for (let i = 0; i < count; i++) if (skin.groups[i * 4] === g && near(vertex(i)) < score) { score = near(vertex(i)); best = i; }
  return best;
}

// The middle of the upper back: the chest's skin furthest back, level with the shoulders' middle.
const upperBack = (() => {
  const shoulders = [armJoints(posed, 'left').shoulder, armJoints(posed, 'right').shoulder];
  const middle: Vec = [(shoulders[0]![0] + shoulders[1]![0]) / 2, (shoulders[0]![1] + shoulders[1]![1]) / 2, shoulders[0]![2] - 120];
  return skinPoint('chest', p => Math.hypot(p[1] - middle[1], p[2] - middle[2]) + (p[0] - middle[0]) * 0.2);
})();

describe('a part pressing into the body', () => {
  const back = upperBack;

  it('fails by how far the part is in, and passes clear of the skin', () => {
    const inside = findings([pointPart('battery', 'Battery', along(vertex(back), normal(back), -15))]).filter(item => item.check === 'presses');
    expect(inside).toHaveLength(1);
    expect(inside[0]).toMatchObject({ partId: 'battery', fails: true, mm: expect.closeTo(15, 0) });
    expect(findings([pointPart('battery', 'Battery', along(vertex(back), normal(back), 10))]).filter(item => item.check === 'presses')).toEqual([]);
  });

  // A bug fixed: a part deeper than skin is first looked for read as that search's 40 mm, however deep it was.
  it('reads the whole depth of a part deep in the body', () => {
    const deep = findings([pointPart('battery', 'Battery', along(vertex(back), normal(back), -60))]).filter(item => item.check === 'presses');
    expect(deep[0]).toMatchObject({ partId: 'battery', fails: true, mm: expect.closeTo(60, 0) });
  });

  // A bug fixed: a part's points were spread over all its pieces together, so a finger ring beside the hand assist's large
  // pieces had a few points or none, and one 6 to 8 mm in the hips was missed.
  it('reads a small piece of a part beside a large one', () => {
    const clear = along(vertex(back), normal(back), 10), large = Array.from({ length: 300 }, () => clear).flat();
    const part = pointPart('battery', 'Battery', clear, { shapes: [{ color: '#000000', mesh: { positions: large, indices: [0, 1, 2] } }, pointPart('battery', 'Battery', along(vertex(back), normal(back), -15)).shapes[0]!] });
    expect(findings([part]).filter(item => item.check === 'presses')[0]).toMatchObject({ partId: 'battery', fails: true, mm: expect.closeTo(15, 0) });
  });

  // A bug fixed: the check read at most 90 of a piece's corners, spread through its mesh, and passed the forearm cuff's end
  // in the upper arm, which none of the 90 was at (the forearm cuff short of the elbow, below).
  it('reads every corner of a piece, not a spread of them', () => {
    const clear = along(vertex(back), normal(back), 10), inside = along(vertex(back), normal(back), -15);
    const positions = [...clear, ...inside, ...Array.from({ length: 398 }, () => clear).flat()];
    const part = pointPart('battery', 'Battery', clear, { shapes: [{ color: '#000000', mesh: { positions, indices: [0, 1, 2] } }] });
    expect(findings([part]).filter(item => item.check === 'presses')[0]).toMatchObject({ partId: 'battery', fails: true, mm: expect.closeTo(15, 0) });
  });

  // A bug fixed: only the corners were read, and a face's corners can be far apart (up to 75 mm on the parts drawn today),
  // so skin curving up between them into the face was missed.
  it('reads a press across the middle of a face, away from its corners and edges', () => {
    // One flat triangle across the top of the head, level, 2 mm under the skin at the crown. The head is higher than it
    // only within about 20 mm of the crown, and 45 mm toward the back, where the head is flatter, and its edges are further
    // out, where the head has curved away below them.
    const crown = crownOf(posed), z = crown[2] - 2;
    const corners: Vec[] = [[crown[0] - 80, crown[1] - 70, z], [crown[0] - 80, crown[1] + 70, z], [crown[0] + 50, crown[1], z]];
    for (const [i, from] of corners.entries()) {
      const to = corners[(i + 1) % 3]!;
      for (let k = 0; k <= 20; k++) expect(insideBody(surface, [from[0] + (to[0] - from[0]) * k / 20, from[1] + (to[1] - from[1]) * k / 20, z])).toBe(false);
    }
    const plate = pointPart('battery', 'Battery', crown, { shapes: [{ color: '#000000', mesh: { positions: corners.flat(), indices: [0, 1, 2] } }] });
    expect(findings([plate]).filter(item => item.check === 'presses')[0]).toMatchObject({ partId: 'battery', against: 'the head', fails: true, mm: expect.closeTo(2, 0) });
  });

  // A bug fixed: a tight cable was read along its middle line only, so a cable 4 mm across lying with its middle line just
  // outside the skin passed, though it was in it.
  it('reads a cable out to its radius', () => {
    const cableAt = (mm: number) => { const p = along(vertex(back), normal(back), mm); return pointPart('elbow-cable', 'Elbow cable', p, { path: [p, p] }); };
    expect(findings([cableAt(0.5)]).filter(item => item.check === 'presses')[0]).toMatchObject({ partId: 'elbow-cable', against: 'the chest', fails: true, mm: expect.closeTo(1.5, 0) });
    expect(findings([cableAt(3)]).filter(item => item.check === 'presses')).toEqual([]);
  });

  // The hand assist's thumb strap is webbing on the skin: it goes with the skin, so it is not judged for pressing.
  it('leaves webbing on a hard part unjudged', () => {
    const strap = { ...pointPart('battery', 'Battery', along(vertex(back), normal(back), -15)).shapes[0]!, webbing: true as const };
    const part = pointPart('battery', 'Battery', along(vertex(back), normal(back), 10));
    expect(findings([{ ...part, shapes: [...part.shapes, strap] }]).filter(item => item.check === 'presses')).toEqual([]);
  });

  it('leaves the palm hook where it is, unjudged', () => {
    const hook = pointPart('palm-hook', 'Palm hook', along(vertex(back), normal(back), -15), { leftAsIs: 'It stays exactly where the study put it.' });
    expect(findings([hook]).filter(item => item.partId === 'palm-hook')).toEqual([]);
  });
});

describe('a tight cable across the skin', () => {
  const prep = prepared([]);
  const T = skin.indices;
  const corners = (t: number): [Vec, Vec, Vec] => [vertex(T[t * 3]!), vertex(T[t * 3 + 1]!), vertex(T[t * 3 + 2]!)];
  /** The middle of a triangle of the region, as near the region's middle as one comes where no other skin is nearer a
   * point 4 mm out along the triangle's outward normal, or 6 mm in (in the design's pose the arm's skin runs through the
   * chest's in the armpit): each point is then as far from the skin as it is taken. The skin is looked at in points at
   * most 1 mm apart across each triangle, as the armpit's are up to 48 mm across. */
  function regionSpot(region: SkinRegion): { at: Vec; n: Vec } {
    const members: number[] = [];
    for (let t = 0; t < T.length / 3; t++) if ([0, 1, 2].every(k => prep.regions[T[t * 3 + k]!]! & REGION_BIT[region])) members.push(t);
    const middle = (t: number) => corners(t).reduce<Vec>((sum, p) => along(sum, p, 1 / 3), [0, 0, 0]);
    const mid = members.reduce<Vec>((sum, t) => along(sum, middle(t), 1 / members.length), [0, 0, 0]);
    const apart = (p: Vec, q: Vec) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    for (const t of [...members].sort((a, b) => apart(middle(a), mid) - apart(middle(b), mid))) {
      const [a, b, c] = corners(t), at = middle(t);
      const v = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
      const n: Vec = [v.x, v.y, v.z], out = along(at, n, 4), under = along(at, n, -6);
      const open = Array.from({ length: T.length / 3 }, (_, u) => u).every(u => {
        const [p, q, r] = corners(u);
        if (Math.min(apart(p, at), apart(q, at), apart(r, at)) > 70) return true;
        const steps = Math.max(1, Math.ceil(Math.max(apart(p, q), apart(q, r), apart(r, p))));
        for (let i = 0; i <= steps; i++) for (let j = 0; i + j <= steps; j++) {
          const k = steps - i - j, x: Vec = [(p[0] * i + q[0] * j + r[0] * k) / steps, (p[1] * i + q[1] * j + r[1] * k) / steps, (p[2] * i + q[2] * j + r[2] * k) / steps];
          if (apart(x, out) < 3.9 || apart(x, under) < 5.9) return false;
        }
        return true;
      });
      if (open) return { at, n };
    }
    throw new Error(`no open skin in ${region}`);
  }
  /** The elbow cable drawn through one point, `mm` out from the region's skin. */
  const cableAt = ({ at, n }: { at: Vec; n: Vec }, mm: number): WornPart => { const p = along(at, n, mm); return pointPart('elbow-cable', 'Elbow cable', p, { path: [p, p] }); };
  // The cable is 4 mm across (worn.ts draws it 2 mm round): its middle 6 mm into the skin is 8 mm in, 4 mm out is 2 mm clear.
  it.each(['elbow', 'armpit', 'neck', 'face'] as const)('across %s fails by how far it is in, and passes clear of it', region => {
    const spot = regionSpot(region);
    const into = findings([cableAt(spot, -6)]).find(item => item.check === `cable-${region}`)!;
    expect(into).toMatchObject({ fails: true, partId: 'elbow-cable', mm: expect.closeTo(8, 0) });
    const clear = findings([cableAt(spot, 4)]).find(item => item.check === `cable-${region}`)!;
    expect(clear).toMatchObject({ fails: false, mm: expect.closeTo(2, 0) });
  });
});

describe('the device’s joints following the arm’s', () => {
  const joints = armJoints(posed, 'left');
  const bars = [
    pointPart('upper-bar', 'Upper arm bar', joints.shoulder, { path: [joints.shoulder, joints.elbow] }),
    pointPart('forearm-bar', 'Forearm bar', joints.elbow, { path: [joints.elbow, joints.wrist] }),
  ];
  /** The worst joint, with the forearm's bar carried by `fore` behind its ring bearing and the cuff by `cuff`. */
  const apart = (upper: Matrix4, fore: Matrix4, cuff = fore, parts = bars) => {
    const prep = prepared(parts), pose = poseOf(prep, activity('rest'), 0, posed);
    return findingsAt(prep, { ...pose, carry: { trunk: IDENTITY, flexion: IDENTITY, abduction: IDENTITY, upper, elbow: fore, fore: cuff } }, surface, NOTHING).filter(item => item.check === 'joints').reduce((a, b) => (b.mm > a.mm ? b : a));
  };
  it('fails by how far the two halves of a joint come apart, past the liner, and passes within it', () => {
    // The upper arm carried 50 mm up from the trunk takes the bar's top 50 mm from the frame's pivot.
    expect(apart(new Matrix4().makeTranslation(0, 0, 50), new Matrix4().makeTranslation(0, 0, 50))).toMatchObject({ against: 'at the shoulder', mm: expect.closeTo(50, 6), fails: true });
    expect(apart(IDENTITY, new Matrix4().makeTranslation(30, 0, 0))).toMatchObject({ against: 'at the elbow', mm: expect.closeTo(30, 6), fails: true });
    expect(apart(new Matrix4().makeTranslation(0, 0, 2), new Matrix4().makeTranslation(0, 0, 2))).toMatchObject({ mm: expect.closeTo(2, 6), fails: false });
  });
  it('says on a pass how far apart the joints come at the most, not the least', () => {
    // At rest the halves are carried 1 mm apart and walking 2.5 mm: both within the 3 mm liner, the walk the furthest.
    const prep = prepared(bars), apartBy = (id: ActivityId, mm: number) => {
      const lift = new Matrix4().makeTranslation(0, 0, mm), pose = poseOf(prep, activity(id), 0, posed);
      return { activity: activity(id), stop: null, findings: findingsAt(prep, { ...pose, carry: { trunk: IDENTITY, flexion: IDENTITY, abduction: IDENTITY, upper: lift, elbow: lift, fore: lift } }, surface, NOTHING), nearest: [], surroundings: NOTHING };
    };
    const joints = finish(prep, [apartBy('rest', 1), apartBy('walk', 2.5)], []).checks.find(check => check.id === 'everyday-joints')!;
    expect(joints.pass).toBe(true);
    expect(joints.text).toMatch(/^The device’s joints stay together within the 3 mm liner in every activity: at most 2\.5 mm apart, at the shoulder, in walk /);
  });
  it('reads both halves of each of the shoulder’s three bearings, and lets the carriage run along the ring bearing’s rail', () => {
    // The shoulder turns about three axes that meet at its middle: a flexion and an abduction bearing 80 mm out from it, and
    // a rail 60 mm round the upper arm's line, 100 mm down it, with the bar's carriage on the rail's middle.
    const line = new Vector3(...joints.elbow).sub(new Vector3(...joints.shoulder)).normalize();
    const u = new Vector3(0, 1, 0).projectOnPlane(line).normalize(), w = line.clone().cross(u);
    const round = (deg: number): Vec => {
      const p = new Vector3(...joints.shoulder).addScaledVector(line, 100).addScaledVector(u, 60 * Math.cos(deg * Math.PI / 180)).addScaledVector(w, 60 * Math.sin(deg * Math.PI / 180));
      return [p.x, p.y, p.z];
    };
    const parts = [
      ...bars,
      pointPart('flexion-bearing', 'Shoulder flexion bearing', along(joints.shoulder, [0, 1, 0], 80)),
      pointPart('abduction-bearing', 'Shoulder abduction bearing', along(joints.shoulder, [1, 0, 0], 80)),
      pointPart('shoulder-joint', 'Shoulder ring bearing', round(0), { path: Array.from({ length: 37 }, (_, i) => round(-90 + 5 * i)) }),
    ];
    const worst = (carry: Partial<Record<'flexion' | 'abduction' | 'upper', Matrix4>>) => {
      const prep = prepared(parts), pose = poseOf(prep, activity('rest'), 0, posed), upper = carry.upper ?? IDENTITY;
      const all = { trunk: IDENTITY, flexion: IDENTITY, abduction: IDENTITY, upper, elbow: upper, fore: upper, ...carry };
      return findingsAt(prep, { ...pose, carry: all }, surface, NOTHING).filter(item => item.check === 'joints').reduce((a, b) => (b.mm > a.mm ? b : a));
    };
    // Each carrier past one bearing moved 10 mm along the arm takes that bearing's two halves 10 mm apart.
    const shift = new Matrix4().makeTranslation(line.x * 10, line.y * 10, line.z * 10);
    expect(worst({ flexion: shift, abduction: shift, upper: shift })).toMatchObject({ partId: 'flexion-bearing', against: 'at the shoulder, raising the arm forward', mm: expect.closeTo(10, 6), fails: true });
    expect(worst({ abduction: shift, upper: shift })).toMatchObject({ partId: 'abduction-bearing', against: 'at the shoulder, swinging the arm out', mm: expect.closeTo(10, 6), fails: true });
    expect(worst({ upper: shift })).toMatchObject({ partId: 'shoulder-joint', against: 'at the shoulder, turning the arm about its length', mm: expect.closeTo(10, 6), fails: true });
    // Failing, the check's fix names the bearing that comes apart and the turn it fails at, not the elbow's hinge.
    const prep = prepared(parts), pose = poseOf(prep, activity('rest'), 0, posed);
    const apartAtAbduction = { trunk: IDENTITY, flexion: IDENTITY, abduction: shift, upper: shift, elbow: shift, fore: shift };
    const reading = { activity: activity('rest'), stop: null, findings: findingsAt(prep, { ...pose, carry: apartAtAbduction }, surface, NOTHING), nearest: [], surroundings: NOTHING };
    expect(finish(prep, [reading], []).checks.find(check => check.id === 'everyday-joints')!.fix)
      .toBe('Put the shoulder abduction bearing’s axis back through the person’s shoulder, so its two halves stay together swinging the arm out: today they come 10 mm apart.');
    // Turned 30° about its own line, the upper arm takes the carriage 30° along the rail and no joint apart.
    const s = new Vector3(...joints.shoulder);
    const turned = new Matrix4().makeTranslation(s.x, s.y, s.z).multiply(new Matrix4().makeRotationAxis(line, Math.PI / 6)).multiply(new Matrix4().makeTranslation(-s.x, -s.y, -s.z));
    expect(worst({ upper: turned })).toMatchObject({ mm: expect.closeTo(0, 1), fails: false });
  });
  it('keeps the ring bearing round the forearm cuff as the cuff turns about the forearm’s line, and fails when it turns about another', () => {
    // The races' axis is the forearm's line, from 60 to 180 mm past the elbow.
    const line = new Vector3(...joints.wrist).sub(new Vector3(...joints.elbow)).normalize();
    const on = (mm: number): Vec => along(joints.elbow, [line.x, line.y, line.z], mm);
    const ring = pointPart('forearm-ring', 'Forearm ring bearing', on(60), { path: [on(60), on(180)] });
    const turn = (offMm: number) => {
      // A quarter turn about a line parallel to the forearm's, `offMm` from it.
      const off = new Vector3(0, 0, 1).cross(line).normalize().multiplyScalar(offMm), at = new Vector3(...joints.elbow).add(off);
      return new Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new Matrix4().makeRotationAxis(line, Math.PI / 2)).multiply(new Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    };
    expect(apart(IDENTITY, IDENTITY, turn(0), [...bars, ring])).toMatchObject({ mm: expect.closeTo(0, 6), fails: false });
    // Turned a quarter turn about a line 20 mm off, every point of the axis moves 2 × 20 × sin 45°.
    expect(apart(IDENTITY, IDENTITY, turn(20), [...bars, ring])).toMatchObject({ against: 'at the forearm', mm: expect.closeTo(40 * Math.sin(Math.PI / 4), 6), fails: true });
  });
});

describe('the powered grip on the forearm bar', () => {
  it('stays at the bar’s end as the hand turns, and does not go round with the hand', () => {
    // A design with the powered grip in the hand assist’s place: its block hangs at the forearm bar’s end, which stays
    // with the elbow's hinge behind the ring bearing while the forearm turns palm up to wash under the other arm.
    const { drawn, design, wearer: armWearer } = designFor('arm-12', 'left');
    const gripped = { ...design, hand: null };
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design: gripped, wearer: armWearer, surface: bodySurface(skin, armWearer.posed) }).parts;
    const prep = prepareEveryday({ skin, wearer: armWearer, parts, linerMm: LINER_MM, carriedKg: CARRIED_KG });
    const barEnd = (list: WornPart[]) => list.find(part => part.id === 'forearm-bar')!.path!.at(-1)!;
    const grip = (list: WornPart[]) => list.find(part => part.id === 'powered-grip')!.at!;
    const gap = (list: WornPart[]) => Math.hypot(...[0, 1, 2].map(k => grip(list)[k]! - barEnd(list)[k]!));
    const wash = everydayPose(prep, activity('wash'), 0.5);
    expect(gap(parts)).toBeCloseTo(0, 6);
    expect(gap(wash.parts)).toBeCloseTo(0, 3);
  });
});

describe('the device against what is round the person', () => {
  const FAR: Vec = [-600, 0, 900];
  const slab = (id: string, name: string, kind: Slab['kind']): Slab => ({ id, name, kind, low: [FAR[0] - 40, FAR[1] - 100, FAR[2] - 100], high: [FAR[0], FAR[1] + 100, FAR[2] + 100] });
  // Each is read in the activity it is round the person for; a slab 40 mm thick, the part 20 mm into it or 12 mm off it.
  it.each([
    ['chair', 'chair', slab('backrest', 'Backrest', 'chair'), 'the backrest'],
    ['chair', 'armrests', slab('armrest-left', 'Left armrest', 'armrests'), 'the left armrest'],
    ['mouth', 'table', slab('table', 'Table top', 'table'), 'the table top'],
    ['doorway', 'door-frame', slab('jamb-left', 'Left door jamb', 'doorway'), 'the left door jamb'],
    ['bed', 'bed', slab('mattress', 'Mattress', 'bed'), 'the mattress'],
  ] as const)('in %s, %s fails by how far a part reaches in, and passes clear', (id, check, placed, against) => {
    const around: Surroundings = { slabs: [placed], doorway: null };
    expect(findings([pointPart('battery', 'Battery', [FAR[0] - 20, FAR[1], FAR[2]])], id, around).find(item => item.check === check)).toMatchObject({ fails: true, mm: expect.closeTo(20, 6), against, partId: 'battery' });
    expect(findings([pointPart('battery', 'Battery', [FAR[0] + 12, FAR[1], FAR[2]])], id, around).find(item => item.check === check)).toMatchObject({ fails: false, mm: expect.closeTo(12, 6) });
  });

  const backrest = slab('backrest', 'Backrest', 'chair');
  const againstBackrest = (part: WornPart) => findings([part], 'chair', { slabs: [backrest], doorway: null }).find(item => item.check === 'chair');
  /** A piece of four hundred corners, the second at `one` and the rest at `rest`; its one triangle is among the rest. */
  const fourHundred = (rest: Vec, one: Vec) => pointPart('battery', 'Battery', rest, {
    shapes: [{ color: '#000000', mesh: { positions: [...rest, ...one, ...Array.from({ length: 398 }, () => rest).flat()], indices: [0, 2, 3] } }],
  });

  // A bug fixed: these checks read at most 90 of a piece's corners, spread through its mesh, so one the spread passed over
  // could be in a slab unseen, and the part and gap named were not the nearest. Of four hundred it passed over the second.
  it('reads every corner of a piece against a slab, not a spread of them', () => {
    expect(againstBackrest(fourHundred([FAR[0] + 12, FAR[1], FAR[2]], [FAR[0] - 20, FAR[1], FAR[2]]))).toMatchObject({ fails: true, partId: 'battery', against: 'the backrest', mm: expect.closeTo(20, 6) });
  });

  // A slab's edge can come at a face between the face's corners, which lie up to 75 mm apart on the parts drawn today: a
  // plate that passes through the middle of the slab's thickness, 20 mm from each of its faces, every corner far outside it.
  it('reads a face that passes through a slab between its corners', () => {
    const x = FAR[0] - 20, corners: Vec[] = [[x, FAR[1] - 300, FAR[2] - 50], [x, FAR[1] + 300, FAR[2] - 50], [x, FAR[1], FAR[2] + 400]];
    for (const corner of corners) expect(intoSlab(backrest, corner)).toBeLessThan(-100);
    const plate = pointPart('battery', 'Battery', corners[0]!, { shapes: [{ color: '#000000', mesh: { positions: corners.flat(), indices: [0, 1, 2] } }] });
    expect(againstBackrest(plate)).toMatchObject({ fails: true, partId: 'battery', against: 'the backrest', mm: expect.closeTo(20, 6) });
  });

  // A tight cable is 4 mm across (worn.ts draws it 2 mm round), and was read along its middle line only: 1 mm off the slab
  // it is 1 mm into it, and 5 mm off it is 3 mm clear.
  it('reads a tight cable out to its radius against a slab', () => {
    const cableAt = (mm: number) => { const at: Vec = [FAR[0] + mm, FAR[1], FAR[2]]; return pointPart('elbow-cable', 'Elbow cable', at, { path: [at, at] }); };
    expect(againstBackrest(cableAt(1))).toMatchObject({ fails: true, partId: 'elbow-cable', mm: expect.closeTo(1, 6) });
    expect(againstBackrest(cableAt(5))).toMatchObject({ fails: false, partId: 'elbow-cable', mm: expect.closeTo(3, 6) });
  });

  // A part whose every place is too far from a slab to be the furthest in is not read against it, judged by a ball round
  // the part. A long bar, its middle 300 mm off the slab, is read after a small part 5 mm in; the bar's end decides.
  it('names a long part by the end of it in a slab, read after a small part nearer the slab than its middle', () => {
    const small = pointPart('battery', 'Battery', [FAR[0] - 5, FAR[1], FAR[2]]);
    const bar = (endMm: number) => {
      const corners: Vec[] = [[FAR[0] + endMm, FAR[1], FAR[2]], [FAR[0] + 620, FAR[1], FAR[2]], [FAR[0] + 620, FAR[1] + 10, FAR[2]]];
      return pointPart('elbow-motor', 'Elbow motor', corners[1]!, { shapes: [{ color: '#000000', mesh: { positions: corners.flat(), indices: [0, 1, 2] } }] });
    };
    const both = (endMm: number) => findings([small, bar(endMm)], 'chair', { slabs: [backrest], doorway: null }).find(item => item.check === 'chair');
    expect(both(-20)).toMatchObject({ fails: true, partId: 'elbow-motor', mm: expect.closeTo(20, 6) });
    expect(both(12)).toMatchObject({ fails: true, partId: 'battery', mm: expect.closeTo(5, 6) });
  });

  // Sitting back, the forearm is far from where the design draws it, and a part's ball goes where the part does: both
  // parts are placed where sitting has them and carried back to the design's pose, where parts are placed.
  it('judges how far a part is from a slab where it is carried to, not where it is drawn', () => {
    const sat = everydayPose(prepared([]), activity('chair'), 0);
    const drawnAt = (m: Matrix4, at: Vec): Vec => { const p = new Vector3(...at).applyMatrix4(m.clone().invert()); return [p.x, p.y, p.z]; };
    const sitting: Vec[] = [[FAR[0] - 20, FAR[1], FAR[2]], [FAR[0] + 20, FAR[1], FAR[2]], [FAR[0] + 20, FAR[1] + 10, FAR[2]]];
    const drawn = sitting.map(at => drawnAt(sat.carry.elbow, at));
    for (const at of drawn) expect(intoSlab(backrest, at)).toBeLessThan(-100);
    const parts = [
      pointPart('battery', 'Battery', drawnAt(sat.carry.trunk, [FAR[0] - 5, FAR[1], FAR[2]])),
      pointPart('forearm-guard', 'Forearm guard plate', drawn[1]!, { shapes: [{ color: '#000000', mesh: { positions: drawn.flat(), indices: [0, 1, 2] } }] }),
    ];
    const prep = prepared(parts), pose = everydayPose(prep, activity('chair'), 0);
    const found = findingsAt(prep, pose, bodySurface(skin, pose.posed), { slabs: [backrest], doorway: null }).find(item => item.check === 'chair');
    expect(found).toMatchObject({ fails: true, partId: 'forearm-guard', mm: expect.closeTo(20, 3) });
  });

  // A part with no hard piece has nothing to read, and the ball round nothing has no middle; the cable read after it
  // still is.
  it('reads a tight cable in a slab after a part with no hard piece', () => {
    const at: Vec = [FAR[0] - 20, FAR[1], FAR[2]];
    const parts = [pointPart('battery', 'Battery', [FAR[0] + 12, FAR[1], FAR[2]]), pointPart('controller', 'Controller', FAR, { shapes: [] }), pointPart('elbow-cable', 'Elbow cable', at, { path: [at, at] })];
    expect(findings(parts, 'chair', { slabs: [backrest], doorway: null }).find(item => item.check === 'chair')).toMatchObject({ fails: true, partId: 'elbow-cable', mm: expect.closeTo(22, 6) });
  });

  // A corner that is not a number leaves a part's ball without a middle too: its other corners are still read.
  it('reads the corners that are numbers of a part with one that is not, after another part', () => {
    const corners: Vec[] = [[FAR[0] - 20, FAR[1], FAR[2]], [NaN, FAR[1], FAR[2]], [FAR[0] - 20, FAR[1], FAR[2]]];
    const parts = [pointPart('battery', 'Battery', [FAR[0] + 12, FAR[1], FAR[2]]), pointPart('controller', 'Controller', corners[0]!, { shapes: [{ color: '#000000', mesh: { positions: corners.flat(), indices: [0, 1, 2] } }] })];
    expect(findings(parts, 'chair', { slabs: [backrest], doorway: null }).find(item => item.check === 'chair')).toMatchObject({ fails: true, partId: 'controller', mm: expect.closeTo(20, 6) });
  });

  it('reads a padded part that does not lie flat on the skin', () => {
    expect(againstBackrest(pointPart('battery', 'Battery', [FAR[0] - 20, FAR[1], FAR[2]], { paddingMm: 4 }))).toMatchObject({ fails: true, partId: 'battery', mm: expect.closeTo(20, 6) });
  });

  describe('through a doorway 32 in clear', () => {
    let low = Infinity, high = -Infinity;
    for (let i = 1; i < P.length; i += 3) { low = Math.min(low, P[i]!); high = Math.max(high, P[i]!); }
    const across = (parts: WornPart[]) => findings(parts, 'doorway').find(item => item.check === 'doorway-width')!;

    it('holds the person and the device to its width', () => {
      expect(across([pointPart('battery', 'Battery', [0, high + 500, 1000])])).toMatchObject({ fails: true, partName: 'Battery', mm: expect.closeTo(high + 500 - low - DOOR_MM, 2) });
      expect(across([])).toMatchObject({ fails: false, mm: expect.closeTo(DOOR_MM - (high - low), 2) });
    });

    // A bug fixed: the width was read at the same spread of 90 corners, so the corner standing furthest out could be passed
    // over, and the person and the device read narrower than they are.
    it('reads the corner of a piece that stands furthest out, of every corner', () => {
      expect(across([fourHundred([0, (low + high) / 2, 1000], [0, high + 500, 1000])])).toMatchObject({ fails: true, partName: 'Battery', mm: expect.closeTo(high + 500 - low - DOOR_MM, 2) });
    });

    it('reads a tight cable out to its radius', () => {
      const at: Vec = [0, high + 500, 1000];
      expect(across([pointPart('elbow-cable', 'Elbow cable', at, { path: [at, at] })])).toMatchObject({ fails: true, partName: 'Elbow cable', mm: expect.closeTo(high + 500 + 2 - low - DOOR_MM, 2) });
    });
  });
});

describe('the cuffs at the elbow’s full bend', () => {
  // A ring round the upper arm's line where the upper arm cuff is, 60 mm out, and one point of the forearm cuff, each placed
  // where it is in the full bend and carried back to the design's pose, where the parts are placed.
  const base = prepared([]), bent = bentTo(base, 150), carry = poseOf(base, activity('bend'), 0.5, bent).carry, a = armJoints(bent, 'left');
  const u = new Vector3(...a.shoulder).sub(new Vector3(...a.elbow)).normalize();
  const v = new Vector3().crossVectors(u, new Vector3(0, 0, 1)).normalize(), w = new Vector3().crossVectors(u, v);
  const at = (alongMm: number, radius: number, deg: number) => new Vector3(...a.elbow).addScaledVector(u, alongMm)
    .addScaledVector(v, radius * Math.cos(deg * Math.PI / 180)).addScaledVector(w, radius * Math.sin(deg * Math.PI / 180));
  const back = (m: Matrix4, p: Vector3): Vec => { const q = p.clone().applyMatrix4(m.clone().invert()); return [q.x, q.y, q.z]; };
  const ring: number[] = [];
  for (let mm = 20; mm <= 80; mm += 2) for (let deg = 0; deg < 360; deg += 5) ring.push(...back(carry.upper, at(mm, 60, deg)));
  const upperCuff: WornPart = { ...pointPart('upper-cuff', 'Upper arm cuff', back(carry.upper, at(50, 0, 0))), shapes: [{ color: '#000000', mesh: { positions: ring, indices: [0, 1, 2] } }] };
  const cuffs = (radius: number) => cuffsAtFullBend(prepared([upperCuff, pointPart('forearm-cuff', 'Forearm cuff', back(carry.fore, at(44, radius, 90)))]));

  it('fails by how far the forearm cuff reaches into the upper arm cuff, and passes with a gap', () => {
    expect(cuffs(55).finding).toMatchObject({ fails: true, mm: expect.closeTo(5, 1), against: 'the upper arm cuff' });
    expect(cuffs(55).meetsDeg).not.toBeNull();
    // 10 mm out from the ring, across from one of its points.
    expect(cuffs(70).finding).toMatchObject({ fails: false, mm: expect.closeTo(10, 3) });
  });
});

describe('a coat sleeve over the arm', () => {
  const joints = armJoints(posed, 'left');
  const line = (from: Vec, to: Vec) => { const u = new Vector3(...to).sub(new Vector3(...from)).normalize(), v = new Vector3().crossVectors(u, new Vector3(0, 0, 1)).normalize(); return { u, v, w: new Vector3().crossVectors(u, v) }; };
  /** A 72-sided band round the line from `from` toward `to`, `radius` out, from `fromMm` to `toMm` along it: its corners
   * are on its two ends alone. */
  const band = (from: Vec, to: Vec, fromMm: number, toMm: number, radius: number) => {
    const { u, v, w } = line(from, to), positions: number[] = [], indices: number[] = [];
    for (const mm of [fromMm, toMm]) for (let deg = 0; deg < 360; deg += 5) {
      const p = new Vector3(...from).addScaledVector(u, mm).addScaledVector(v, radius * Math.cos(deg * Math.PI / 180)).addScaledVector(w, radius * Math.sin(deg * Math.PI / 180));
      positions.push(p.x, p.y, p.z);
    }
    for (let i = 0; i < 72; i++) { const j = (i + 1) % 72; indices.push(i, j, 72 + i, j, 72 + j, 72 + i); }
    return { positions, indices };
  };
  const banded = (id: string, name: string, from: Vec, to: Vec, fromMm: number, toMm: number, radius: number): WornPart => {
    const { u } = line(from, to), middle = new Vector3(...from).addScaledVector(u, (fromMm + toMm) / 2);
    return { ...pointPart(id, name, [middle.x, middle.y, middle.z]), shapes: [{ color: '#000000', mesh: band(from, to, fromMm, toMm, radius) }] };
  };
  const sleeve = (parts: WornPart[], against: string) => { const prep = prepared(parts); return sleeveAt(prep, poseOf(prep, activity('coat'), 0, posed)).find(finding => finding.against.startsWith(against))!; };
  /** Round the arm, a 72-sided band 20 mm further out is longer by 72 × 2 sin 2.5° × 20 mm. */
  const WIDER_MM = 144 * Math.sin(2.5 * Math.PI / 180) * 20;

  const half = Math.hypot(...(joints.elbow.map((x, i) => x - joints.shoulder[i]!) as [number, number, number])) / 2;
  const upper = (radius: number) => sleeve([banded('upper-cuff', 'Upper arm cuff', joints.shoulder, joints.elbow, half - 20, half + 20, radius)], 'round the upper arm');

  it('passes with nothing out round the arm, and fails by what a part adds round it past the sleeve’s ease', () => {
    expect(upper(0)).toMatchObject({ fails: false, mm: expect.closeTo(SLEEVE_EASE_MM, 6) });
    const near = upper(80), far = upper(100);
    expect(far.fails).toBe(true);
    expect(far.mm - near.mm).toBeCloseTo(WIDER_MM, 1);
  });

  // From the goal of fitting the shoulder under a coat sleeve: the upper arm is read along its whole cuff, as the forearm
  // is, so what stands out at the cuff's shoulder end is read, not only what is round its middle.
  it('reads the upper arm along its whole cuff, naming the part and the place it is worst', () => {
    const upperCuff = banded('upper-cuff', 'Upper arm cuff', joints.shoulder, joints.elbow, half / 2, half * 1.5, 80);
    // A ring 8 mm long, 10 mm in from the cuff's shoulder end.
    const ring = (radius: number) => sleeve([upperCuff, banded('shoulder-joint', 'Shoulder ring bearing', joints.shoulder, joints.elbow, half / 2 + 6, half / 2 + 14, radius)], 'round the upper arm');
    const near = ring(100), far = ring(120);
    expect(far).toMatchObject({ fails: true, partId: 'shoulder-joint', partName: 'Shoulder ring bearing', against: 'round the upper arm near its cuff’s shoulder end' });
    expect(far.mm - near.mm).toBeCloseTo(WIDER_MM, 1);
  });

  // From the goal of fitting the forearm under a coat sleeve: the forearm is read along its whole cuff, through every
  // part cut where the sleeve goes round it, not at the corners near the cuff's middle.
  const length = Math.hypot(...(joints.wrist.map((x, i) => x - joints.elbow[i]!) as [number, number, number]));
  const [fromMm, toMm] = [0.25 * length, 0.75 * length];
  const foreCuff = (radius: number) => banded('forearm-cuff', 'Forearm cuff', joints.elbow, joints.wrist, fromMm, toMm, radius);

  it('reads a part on the forearm where it is cut, though its corners are far from the place it is read', () => {
    const near = sleeve([foreCuff(80)], 'round the forearm'), far = sleeve([foreCuff(100)], 'round the forearm');
    expect(far.fails).toBe(true);
    expect(far.mm - near.mm).toBeCloseTo(WIDER_MM, 1);
  });

  it('reads the forearm along its whole cuff, naming the part and the place it is worst', () => {
    // A ring 8 mm long, 10 mm in from the cuff's wrist end, on a cuff 80 mm out.
    const ring = (radius: number) => sleeve([foreCuff(80), banded('hand-assist', 'Hand assist', joints.elbow, joints.wrist, toMm - 14, toMm - 6, radius)], 'round the forearm');
    const near = ring(100), far = ring(120);
    expect(far).toMatchObject({ fails: true, partId: 'hand-assist', partName: 'Hand assist', against: 'round the forearm near its cuff’s wrist end' });
    expect(far.mm - near.mm).toBeCloseTo(WIDER_MM, 1);
  });

  // One sleeve goes over the upper arm and the forearm, so the check's sentence gives each its own reading against the
  // ease, the worse first: the worse alone would hide whether the sleeve goes over the other.
  it('says what the device adds round the upper arm and round the forearm, each against the sleeve’s ease', () => {
    const said = (upperOut: number, foreOut: number) => {
      const prep = prepared([banded('upper-cuff', 'Upper arm cuff', joints.shoulder, joints.elbow, half - 20, half + 20, upperOut), foreCuff(foreOut)]);
      return finish(prep, [readActivity(prep, activity('coat'))], []).checks.find(check => check.id === 'everyday-sleeve')!;
    };
    // Which of the two is worse, and so said first, is the bands' own; each clause names its own segment and cuff, and
    // what it adds is the ease and what it is past it by, each said to the millimetre.
    const neither = said(120, 100);
    expect(neither.pass).toBe(false);
    const past = /, round the (upper arm|forearm) [^.]+, the device adds ([\d.]+) mm of girth, ([\d.]+) mm past a sleeve’s 58\.6 mm; the (upper arm|forearm) cuff stands furthest out\. Round the (upper arm|forearm) [^.]+, it adds ([\d.]+) mm, ([\d.]+) mm past the sleeve’s ease; the (upper arm|forearm) cuff stands furthest out\. Limit: 58\.6 mm\.$/.exec(neither.text)!;
    expect([past[1], past[5]].sort()).toEqual(['forearm', 'upper arm']);
    expect([past[4], past[8]]).toEqual([past[1], past[5]]);
    const [firstAdds, firstPast, otherAdds, otherPast] = [past[2], past[3], past[6], past[7]].map(Number) as [number, number, number, number];
    expect(Math.abs(firstAdds - firstPast - SLEEVE_EASE_MM)).toBeLessThanOrEqual(1);
    expect(Math.abs(otherAdds - otherPast - SLEEVE_EASE_MM)).toBeLessThanOrEqual(1);
    expect(firstPast).toBeGreaterThanOrEqual(otherPast);
    // Within the ease on both, the one that adds more is said first: the upper arm's band in the first, the forearm's in
    // the second.
    for (const [upperOut, foreOut, first, other] of [[60, 0, 'upper arm', 'forearm'], [55, 40, 'forearm', 'upper arm']] as const) {
      const both = said(upperOut, foreOut);
      expect(both.pass).toBe(true);
      const within = /, round the (upper arm|forearm) [^.]+, the device adds ([\d.]+) mm of girth, within a sleeve’s 58\.6 mm; the [a-z ]+ stands furthest out\. Round the (upper arm|forearm) [^.]+, it adds ([\d.]+) mm, within the sleeve’s ease; the [a-z ]+ stands furthest out\. Limit: 58\.6 mm\.$/.exec(both.text)!;
      expect([within[1], within[3]]).toEqual([first, other]);
      expect(Number(within[2])).toBeLessThanOrEqual(SLEEVE_EASE_MM);
      expect(Number(within[2])).toBeGreaterThan(Number(within[4]));
    }
  });

  // From the goal of reading the sleeve between the two cuffs: a sleeve that goes over a cuff has first to pass the elbow,
  // where nothing lies on the arm and the hinge and its guard stand off it. The upper arm's cuff here is 80 mm out and
  // ends 100 mm from the elbow, and the forearm's begins a quarter of the way down the forearm.
  const upperLength = half * 2;
  const cuffed = (foreOut: number, ...more: WornPart[]) => [banded('upper-cuff', 'Upper arm cuff', joints.shoulder, joints.elbow, half, upperLength - 100, 80), foreCuff(foreOut), ...more];
  const between = (parts: WornPart[], at = posed) => { const prep = prepared(parts); return sleeveAt(prep, poseOf(prep, activity('coat'), 0, at)).filter(finding => finding.against.startsWith('between the cuffs')); };

  it('reads the arm between the cuffs, over the elbow, naming the part and how far from the elbow it is worst', () => {
    // A ring 8 mm long round the upper arm, 30 mm from the elbow.
    const ring = (radius: number) => between(cuffed(80, banded('elbow-hinge', 'Elbow hinge', joints.shoulder, joints.elbow, upperLength - 34, upperLength - 26, radius)));
    const near = ring(100), far = ring(120);
    expect(far).toEqual([expect.objectContaining({ check: 'sleeve', activity: 'coat', fails: true, partId: 'elbow-hinge', partName: 'Elbow hinge', against: 'between the cuffs, 30 mm from the elbow toward the shoulder' })]);
    expect(far[0]!.mm - near[0]!.mm).toBeCloseTo(WIDER_MM, 1);
    // 50 mm out the ring lies partly inside the arm, which is not round about its line: it adds something, within the ease.
    const close = ring(50);
    expect(close).toEqual([expect.objectContaining({ fails: false, partId: 'elbow-hinge' })]);
    expect(close[0]!.mm).toBeGreaterThan(0);
    expect(close[0]!.mm).toBeLessThan(SLEEVE_EASE_MM);
    // Round the forearm short of its cuff, and round the elbow itself.
    expect(between(cuffed(80, banded('forearm-guard', 'Forearm guard plate', joints.elbow, joints.wrist, 16, 24, 120)))).toEqual([expect.objectContaining({ fails: true, partId: 'forearm-guard', against: 'between the cuffs, 20 mm from the elbow toward the wrist' })]);
    expect(between(cuffed(80, banded('elbow-hinge', 'Elbow hinge', joints.elbow, joints.wrist, -4, 4, 120)))).toEqual([expect.objectContaining({ fails: true, partId: 'elbow-hinge', against: 'between the cuffs, at the elbow' })]);
  });

  // With the arm straight the elbow guard's two plates end edge to edge in the plane through the elbow. Two rings 3 mm
  // long, one ending at the elbow from each side, lie between the readings 5 mm either side of it.
  it('reads both of two parts that end edge to edge at the elbow', () => {
    const plates = (upperOut: number, foreOut: number) => between(cuffed(80, banded('upper-guard', 'Upper arm guard plate', joints.shoulder, joints.elbow, upperLength - 3, upperLength, upperOut), banded('forearm-guard', 'Forearm guard plate', joints.elbow, joints.wrist, 0, 3, foreOut)));
    const upperOut = plates(120, 100), foreOut = plates(100, 120);
    expect(upperOut).toEqual([expect.objectContaining({ fails: true, partId: 'upper-guard', against: 'between the cuffs, at the elbow' })]);
    expect(foreOut).toEqual([expect.objectContaining({ fails: true, partId: 'forearm-guard', against: 'between the cuffs, at the elbow' })]);
    expect(foreOut[0]!.mm).toBeCloseTo(upperOut[0]!.mm, 1);
  });

  it('reads the worst place between the cuffs, and nothing there where no part of the device is', () => {
    expect(between(cuffed(80))).toEqual([]);
    const rings = between(cuffed(80, banded('elbow-hinge', 'Elbow hinge', joints.shoulder, joints.elbow, upperLength - 34, upperLength - 26, 100), banded('forearm-guard', 'Forearm guard plate', joints.elbow, joints.wrist, 16, 24, 120)));
    expect(rings).toEqual([expect.objectContaining({ partId: 'forearm-guard', against: 'between the cuffs, 20 mm from the elbow toward the wrist' })]);
  });

  // The design's pose may have the elbow bent. A cut square to the upper arm near the elbow then runs on along the
  // forearm, and would read the forearm's cuff, 67 to 200 mm down the forearm, as standing that far out from the upper
  // arm. The cuff here is 60 mm out, nearer the forearm's line than it is to the elbow, so none of it reaches across the
  // plane that halves the bend.
  it('reads each side of a bent elbow on its own, so a cut round the upper arm does not run on along the forearm’s cuff', () => {
    const parts = cuffed(60), bent = bentTo(prepared(parts), 90);
    const arm = armJoints(bent, 'left'), toElbow = new Vector3(...arm.elbow).sub(new Vector3(...arm.shoulder)).normalize(), toWrist = new Vector3(...arm.wrist).sub(new Vector3(...arm.elbow)).normalize();
    expect(toElbow.angleTo(toWrist) * 180 / Math.PI).toBeCloseTo(90, 0);
    expect(between(parts, bent)).toEqual([]);
    // What stands out round the upper arm there is still read.
    const ringed = between([...parts, banded('upper-bar', 'Upper arm bar', joints.shoulder, joints.elbow, upperLength - 64, upperLength - 56, 120)], bent);
    expect(ringed).toEqual([expect.objectContaining({ fails: true, partId: 'upper-bar', against: 'between the cuffs, 60 mm from the elbow toward the shoulder' })]);
    // So is what stands out round the forearm short of its cuff.
    expect(between([...parts, banded('forearm-guard', 'Forearm guard plate', joints.elbow, joints.wrist, 16, 24, 120)], bent)).toEqual([expect.objectContaining({ fails: true, partId: 'forearm-guard', against: 'between the cuffs, 20 mm from the elbow toward the wrist' })]);
    // And what stands off the point of the bent elbow, which only the cut through the elbow meets: a peg 20 mm across,
    // 90 to 110 mm out along the line that halves the bend's outside, placed in the bent pose and carried back to the
    // design's, where the parts are placed.
    const carry = poseOf(prepared(parts), activity('coat'), 0, bent).carry.upper.clone().invert();
    const out = toElbow.clone().sub(toWrist).normalize(), elbow = new Vector3(...arm.elbow), beyond = elbow.clone().add(out);
    const back = (x: number, y: number, z: number): Vec => { const q = new Vector3(x, y, z).applyMatrix4(carry); return [q.x, q.y, q.z]; };
    const peg = band(arm.elbow, [beyond.x, beyond.y, beyond.z], 90, 110, 10), placed: number[] = [];
    for (let i = 0; i < peg.positions.length; i += 3) placed.push(...back(peg.positions[i]!, peg.positions[i + 1]!, peg.positions[i + 2]!));
    const tip = elbow.clone().addScaledVector(out, 100);
    const hinge: WornPart = { ...pointPart('elbow-hinge', 'Elbow hinge', back(tip.x, tip.y, tip.z)), shapes: [{ color: '#000000', mesh: { positions: placed, indices: peg.indices } }] };
    expect(between([...parts, hinge], bent)).toEqual([expect.objectContaining({ fails: true, partId: 'elbow-hinge', against: 'between the cuffs, at the elbow' })]);
  });

  // Cuffs that all but meet leave no place 5 mm from the elbow between them: the upper arm's ends 7 mm short of the
  // elbow and the forearm's begins 2 mm past it, and 2 mm in from each the arm is read from 5 to 0 mm, neither included.
  it('reads the middle of a gap between the cuffs too short to hold a reading 5 mm from the elbow', () => {
    const close = (...more: WornPart[]) => between([banded('upper-cuff', 'Upper arm cuff', joints.shoulder, joints.elbow, half, upperLength - 7, 80), banded('forearm-cuff', 'Forearm cuff', joints.elbow, joints.wrist, 2, toMm, 80), ...more]);
    expect(close()).toEqual([]);
    expect(close(banded('elbow-hinge', 'Elbow hinge', joints.shoulder, joints.elbow, upperLength - 4, upperLength - 1, 120))).toEqual([expect.objectContaining({ fails: true, partId: 'elbow-hinge', against: 'between the cuffs, 2.5 mm from the elbow toward the shoulder' })]);
  });

  // The sentence gives the elbow its own reading beside the two cuffs', the worst of the three first.
  it('says what the device adds between the cuffs beside what it adds round each cuff', () => {
    const prep = prepared(cuffed(80, banded('elbow-hinge', 'Elbow hinge', joints.shoulder, joints.elbow, upperLength - 34, upperLength - 26, 120)));
    const check = finish(prep, [readActivity(prep, activity('coat'))], []).checks.find(item => item.id === 'everyday-sleeve')!;
    expect(check.pass).toBe(false);
    const said = /, between the cuffs, 30 mm from the elbow toward the shoulder, the device adds (\d+) mm of girth, (\d+) mm past a sleeve’s 58\.6 mm; the elbow hinge stands furthest out\. Round the upper arm [^.]+, it adds \d+ mm, \d+ mm past the sleeve’s ease; the upper arm cuff stands furthest out\. Round the forearm [^.]+, it adds \d+ mm, \d+ mm past the sleeve’s ease; the forearm cuff stands furthest out\. Limit: 58\.6 mm\.$/.exec(check.text)!;
    expect(Math.abs(Number(said[1]) - Number(said[2]) - SLEEVE_EASE_MM)).toBeLessThanOrEqual(1);
    expect(check.fix).toBe(`Bring the parts on the arm ${said[2]} mm in round it: the elbow hinge stands furthest out.`);
    expect(check.basis).toMatch(/and round the arm between the cuffs, over the elbow, every 5 mm from the elbow/);
  });

  // From correcting the coat sleeve's reading: the sleeve goes over the forearm the view draws, the lifelike one fitted to
  // the measured forearm, not the body's own forearm hidden inside it: fitted to the same girths and widths, that is still
  // another mesh, and a part made on the forearm the view draws lies on that one's skin.
  it('reads the forearm round the forearm the view draws, so a part lying on its skin adds nothing round it', () => {
    const { positions } = drawnFore!.skin, first: Vec = [positions[0]!, positions[1]!, positions[2]!];
    const onSkin: WornPart = { ...pointPart('forearm-cuff', 'Forearm cuff', first), shapes: [{ color: '#000000', mesh: drawnFore!.skin }] };
    const prep = prepareEveryday({ skin, wearer, parts: [onSkin], linerMm: LINER_MM, forearm: drawnFore, carriedKg: CARRIED_KG });
    const read = sleeveAt(prep, poseOf(prep, activity('coat'), 0, posed)).find(finding => finding.against.startsWith('round the forearm'))!;
    expect(read).toMatchObject({ fails: false, mm: expect.closeTo(SLEEVE_EASE_MM, 6) });
  });
});

describe('a reach that meets the body', () => {
  const preps = new Map<string, ReturnType<typeof prepareEveryday>>();
  const reading = (arm: 'arm-12' | 'arm-24', id: ActivityId) => {
    if (!preps.has(arm)) {
      const { drawn, design, wearer, hand, forearm } = designFor(arm, 'left');
      const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer, surface: bodySurface(skin, wearer.posed) }).parts;
      preps.set(arm, prepareEveryday({ skin, wearer, parts, linerMm: design.forearmCuff.settings.gapMm, hand, forearm, carriedKg: CARRIED_KG }));
    }
    const prep = preps.get(arm)!;
    return readActivity(prep, prep.activities.find(item => item.id === id)!);
  };
  const near = (arm: ArmPose) => Object.fromEntries(Object.entries(arm).map(([key, value]) => [key, expect.closeTo(value as number, 6)]));

  // Going to the study's angles carries the lifelike hand, or the hand assist on it, into the body: on the median arm the
  // hand through the thigh on its way behind the back and into the trunk washing under the other arm; on the large arm
  // the hand assist into the chest bending fully, and the hand through the head on its way up combing the hair. Where
  // each stops is typed as the app read it; the study's angles are the study's own.
  it.each([
    ['arm-12', 'behind', 'The hand meets the thigh, so the person stops at shoulder 36° back and 15° out, elbow bent 59°, short of the study’s shoulder 68° back and 23° out, elbow bent 101°.'],
    ['arm-12', 'wash', 'The hand meets the trunk, so the person stops at shoulder 51° forward and 7° across, elbow bent 97°, short of the study’s shoulder 55° forward and 8° across, elbow bent 104°.'],
    ['arm-24', 'bend', 'The hand assist meets the chest, so the person stops at shoulder 0° forward and 6° out, elbow bent 148°, short of the study’s shoulder 0° forward and 6° out, elbow bent 150°.'],
    ['arm-24', 'comb', 'The hand meets the head, so the person stops at shoulder 103° forward and 31° out, elbow bent 111°, short of the study’s shoulder 137° forward and 39° out, elbow bent 144°.'],
  ] as const)('on %s, %s stops where the hand or what is worn on it first meets the body, and is read and played there', (arm, id, words) => {
    const study = activity(id), read = reading(arm, id);
    expect(stopWords(read.stop!)).toBe(words);
    const { share, arm: stopped } = read.stop!;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(0.5);
    expect(read.stop!.peak).toEqual(near(frameAt(study, 0.5).arm));
    // The motion read, and played in the view, goes out to the stop and back in the study's time.
    expect(frameAt(read.activity, 0.5).arm).toEqual(near(stopped));
    expect(frameAt(read.activity, 1).arm).toEqual(near(frameAt(study, 1).arm));
    expect(read.activity.seconds).toBe(study.seconds);
    expect(read.findings.filter(finding => finding.check === 'presses' && finding.fails)).toEqual([]);
  });

  it('says beside the worn arm\'s angles only what meets the body and the study\'s angles', () => {
    expect(stopWords(reading('arm-12', 'behind').stop!, true)).toBe('The hand meets the thigh, short of the study’s shoulder 68° back and 23° out, elbow bent 101°.');
  });

  it('does not stop a reach that is clear of the body, nor a motion that is not a reach', () => {
    for (const id of ['shelf', 'walk', 'lift'] as const) {
      const read = reading('arm-12', id);
      expect(read.stop, id).toBeNull();
      expect(read.activity, id).toEqual(activity(id));
    }
  });
});

/** The skin's points of a group in a pose. */
function groupPoints(group: string, positions: ArrayLike<number> = P): Vec[] {
  const g = groupOf(group), out: Vec[] = [];
  for (let i = 0; i < count; i++) if (skin.groups[i * 4] === g) out.push([positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]);
  return out;
}
describe('the motors’ heat against the skin', () => {
  it('fails where a motor touches the skin, by how far it is in, and passes by how far it is clear', () => {
    const warm = (mm: number) => findings([pointPart('elbow-motor', 'Elbow motor', along(vertex(upperBack), normal(upperBack), mm))]).find(item => item.check === 'warm')!;
    expect(warm(-5)).toMatchObject({ fails: true, partId: 'elbow-motor', mm: expect.closeTo(5, 0) });
    expect(warm(20)).toMatchObject({ fails: false, mm: expect.closeTo(20, 0) });
    // A bug fixed: a motor deeper in the body than the 80 mm the check looks for skin read as clear of it.
    expect(warm(-90)).toMatchObject({ fails: true, mm: expect.toSatisfy((mm: number) => mm > 80 && mm <= 90) });
  });
});

describe('getting into a car', () => {
  const headTop = Math.max(...groupPoints('head').map(point => point[2]));
  it('fails by how far a part stands above the top of the head, and passes by how far below it is', () => {
    const top = (z: number) => aboveHead(prepared([pointPart('shoulder-drum', 'Shoulder drum', [0, 0, z])]))!;
    expect(top(headTop + 30)).toMatchObject({ fails: true, partId: 'shoulder-drum', mm: expect.closeTo(30, 6) });
    expect(top(headTop - 20)).toMatchObject({ fails: false, mm: expect.closeTo(20, 6) });
  });

  it('puts the head restraint where FMVSS 202a lets it be furthest from a device on the back', () => {
    // At most 55 mm behind the back of the head, at least 170 mm wide, its top at least 800 mm above the hip joints.
    const prep = prepared([]), car = activity('car'), around = surroundingsFor(prep, car), seated = everydayPose(prep, car, 0).posed;
    const restraint = around.slabs.find(slab => slab.id === 'head-restraint')!;
    const backOfHead = Math.min(...groupPoints('head', bodySurface(skin, seated).positions).map(point => point[0]));
    expect(restraint.high[0]).toBeCloseTo(backOfHead - 55, 6);
    expect(restraint.high[1] - restraint.low[1]).toBeCloseTo(170, 6);
    expect(restraint.high[2]).toBeCloseTo((legJoints(seated, 'left').hip[2] + legJoints(seated, 'right').hip[2]) / 2 + 800, 6);
  });

  it('fails a part reaching into the seat back by how far it reaches, and passes one clear of it', () => {
    const back = vertex(upperBack);
    const seatBack: Slab = { id: 'seat-back', name: 'Seat back', kind: 'car-seat', low: [back[0] - 80, back[1] - 250, back[2] - 200], high: [back[0], back[1] + 250, back[2] + 200] };
    const at = (x: number) => findings([pointPart('power-cable', 'Power cable', [x, back[1], back[2]])], 'car', { slabs: [seatBack], doorway: null }).find(item => item.check === 'car-seat')!;
    expect(at(back[0] - 20)).toMatchObject({ fails: true, partId: 'power-cable', against: 'the seat back', mm: expect.closeTo(20, 6) });
    expect(at(back[0] + 15)).toMatchObject({ fails: false, mm: expect.closeTo(15, 6) });
  });
});

/** Every fastening of the design on a simulated arm, in the order the check reads them: each buckle, then each cuff's
 * straps from the elbow. */
const FASTENED = ['Chest strap buckle', 'Waist belt buckle', 'Upper arm cuff strap nearest the elbow', 'Upper arm cuff strap nearest the shoulder', 'Forearm cuff strap nearest the elbow', 'Forearm cuff strap nearest the wrist'];

describe('putting it on and taking it off with one hand', () => {
  it('reaches the chest strap’s and the belt’s buckles with the other hand', () => {
    const { drawn, design, wearer: armWearer } = designFor('arm-12', 'left');
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer: armWearer, surface: bodySurface(skin, armWearer.posed) }).parts;
    const prep = prepareEveryday({ skin, wearer: armWearer, parts, linerMm: LINER_MM, carriedKg: CARRIED_KG });
    const fastenings = fasteningsOf(prep);
    expect(fastenings.map(item => item.name)).toEqual(FASTENED);
    const buckles = fastenings.slice(0, 2).map(buckle => reachFastening(prep, buckle));
    expect(buckles.map(buckle => buckle.fails)).toEqual([false, false]);
    for (const buckle of buckles) expect(buckle.mm, buckle.partName).toBeLessThanOrEqual(10);
  });

  it('reads each strap of a cuff, and fails by name the one the other hand cannot come to', () => {
    const { drawn, design, wearer: armWearer } = designFor('arm-12', 'left');
    const made = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer: armWearer, surface: bodySurface(skin, armWearer.posed) }).parts;
    // The upper arm cuff's strap by the armpit closed 300 mm off the arm, the way its closure faces: past the worn arm.
    const parts = made.map(part => part.id !== 'upper-straps' ? part : { ...part, fastens: part.fastens!.map((closure, i) => i === 1 ? { ...closure, at: along(closure.at, closure.facing, 300) } : closure) });
    const prep = prepareEveryday({ skin, wearer: armWearer, parts, linerMm: LINER_MM, carriedKg: CARRIED_KG });
    const reached = fasteningsOf(prep).map(fastening => reachFastening(prep, fastening));
    expect(reached.map(finding => finding.partName)).toEqual(FASTENED);
    expect(reached.filter(finding => finding.fails).map(finding => finding.partName)).toEqual(['Upper arm cuff strap nearest the shoulder']);
    const check = finish(prep, [], reached).checks.find(item => item.id === 'everyday-fastenings')!;
    expect(check.pass).toBe(false);
    expect(check.text).toMatch(/the other hand misses the upper arm cuff strap nearest the shoulder by \d+ mm\. Limit: 10 mm\.$/);
    expect(check.fix).toMatch(/^Close the upper arm cuff strap nearest the shoulder where the other hand reaches: today its fingertip misses by \d+ mm\.$/);
  });

  it('fails a buckle the other hand cannot come to, at the middle of the back', () => {
    const at = along(vertex(upperBack), normal(upperBack), 4);
    const prep = prepared([pointPart('waist-belt', 'Waist belt', at, { fastens: [{ name: 'Waist belt buckle', at, facing: normal(upperBack) }] })]);
    const [buckle] = fasteningsOf(prep);
    const reached = reachFastening(prep, buckle!);
    expect(reached.fails).toBe(true);
    expect(reached.mm).toBeGreaterThan(10);
  });
});

describe('the shoulder straps’ pressure', () => {
  it('reads the length a strap bears on as how far forward its line runs from the back over the shoulder', () => {
    expect(bearingMm([[0, 0, 0], [10, 0, 10], [30, 0, 20], [40, 0, 10], [35, 0, 0]])).toBe(40);
  });

  it('spreads each strap’s share of the weight over its width and that length, and fails past 5.6 kPa', () => {
    // A strap over a shoulder 120 mm front to back: half a circle of 60 mm radius from the back up over the top.
    const arc = Array.from({ length: 37 }, (_, i): Vec => { const a = Math.PI * (1 - i / 36); return [60 * Math.cos(a), 0, 1400 + 60 * Math.sin(a)]; });
    const strap = pointPart('shoulder-strap-left', 'Shoulder strap', arc[18]!, { path: arc, paddingMm: 1 });
    const widthMm = 40 * trunkOf(posed).scale, press = (kg: number) => strapsPress(prepared([strap], kg))!;
    // 70% of 5 kg on the shoulders, half on each strap: 5 × 9.81 × 0.7 / 2 = 17.1675 N.
    expect(press(5)).toMatchObject({ fails: false, mm: expect.closeTo(120, 9), kpa: expect.closeTo(17.1675 / (widthMm * 120) * 1000, 9) });
    // 8 kg: 27.468 N, 5.7 kPa.
    expect(press(8)).toMatchObject({ fails: true, kpa: expect.closeTo(27.468 / (widthMm * 120) * 1000, 9) });
  });
});

describe('taking it off for CPR', () => {
  it('adds up the steps of taking it off the trunk, and arm 12’s design is off within the 10 s before compressions start', () => {
    const { drawn, design, wearer: armWearer } = designFor('arm-12', 'left');
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer: armWearer, surface: bodySurface(skin, armWearer.posed) }).parts;
    // Arm 12's design has every part a step frees: the shoulder release 1 s, the chest strap's and the belt's buckles 1
    // each and the other shoulder strap with the back plate 4, 7 s; the arm's cuffs and hand assist stay on the arm.
    expect(takenOff(prepareEveryday({ skin, wearer: armWearer, parts, linerMm: LINER_MM, carriedKg: CARRIED_KG }))).toMatchObject({ seconds: 7, partName: '4 steps', fails: false });
    // A back plate on a belt and its straps alone, with no arm to part from it: the belt's buckle and the straps, 1 + 4 s.
    expect(takenOff(prepared([pointPart('back-plate', 'Back plate', [0, 0, 1400]), pointPart('waist-belt', 'Waist belt', [0, 0, 1100])]))).toMatchObject({ seconds: 5, partName: '2 steps', fails: false });
  });
});

describe('noise at the ear', () => {
  // The worn side's ear: the head's skin furthest out to the left.
  const ear = groupPoints('head').reduce((a, b) => (b[1] > a[1] ? b : a));
  it('says what each motor may make a metre away for the two together to stay at 35 dBA at the ear', () => {
    const motors = atTheEar(prepared([pointPart('shoulder-motor', 'Shoulder motor', along(ear, [0, 0, 1], 250)), pointPart('elbow-motor', 'Elbow motor', along(ear, [-1, 0, 0], 500))]));
    // Two equal sounds add 10 log10 2 = 3.0103 dB; 250 mm is 20 log10 4 = 12.0412 dB louder than 1 m, 500 mm 6.0206 dB.
    expect(motors).toEqual([
      { partName: 'Shoulder motor', mm: expect.closeTo(250, 6), atMetreDba: expect.closeTo(35 - 3.0103 - 12.0412, 3) },
      { partName: 'Elbow motor', mm: expect.closeTo(500, 6), atMetreDba: expect.closeTo(35 - 3.0103 - 6.0206, 3) },
    ]);
  });
});

// 32% of the upper arm is 98 mm from the elbow for a person 1650 mm tall and 95 mm for one 1600 mm tall, inside the 100 mm
// the elbow guard's upper plate reaches: a cuff begun there has the plate over its first 2 or 5 mm, and a sleeve over the
// cuff's end goes round the plate. The check reads 2 mm in from a cuff's end, where the plate is only on the 1600 mm cuff,
// so each cuff's beginning is held as well as its reading.
describe.each([1650, 1600])('for a person %i mm tall', (heightMm) => {
  it.each([['arm-01', 'left'], ['arm-12', 'left'], ['arm-24', 'left'], ['arm-03', 'right'], ['arm-06', 'right'], ['arm-22', 'right']] as const)('a coat sleeve goes over the upper arm of %s (%s) along its whole cuff, which begins where the elbow guard’s plate ends', (id, side) => {
    const { drawn, design, wearer, hand, forearm } = designFor(id, side, heightMm);
    expect(design.upperCuff.layout.fromMm).toBe(100);
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer, surface: bodySurface(skin, wearer.posed) }).parts;
    const prep = prepareEveryday({ skin, wearer, parts, linerMm: design.forearmCuff.settings.gapMm, hand, forearm, carriedKg: carriedBy(design.budget.totalKg).kg });
    const coat = activitiesFor(side).find(item => item.id === 'coat')!;
    const upper = sleeveAt(prep, poseOf(prep, coat, 0, wearer.posed)).filter(finding => finding.against.startsWith('round the upper arm'));
    expect(upper.map(finding => `${finding.partId} ${finding.fails}`)).toEqual(['upper-bar false']);
  });
});

describe('on the simulated arms', () => {
  const ORDER = ['presses', 'cable-elbow', 'cable-armpit', 'cable-neck', 'cable-face', 'cuffs', 'joints', 'warm', 'chair', 'armrests', 'car-seat', 'head-height', 'table', 'door-frame', 'doorway-width', 'bed', 'sleeve', 'fastenings', 'straps', 'emergency'];
  /** Read standing as the design draws the person, in no activity, so with no angle; the emergency's figure is a time. */
  const STANDING = ['head-height', 'straps', 'emergency'];
  it.each([['arm-01', 'left'], ['arm-12', 'left'], ['arm-24', 'left'], ['arm-03', 'right'], ['arm-06', 'right'], ['arm-22', 'right']] as const)('arm %s (%s) reads every check with its figures, its source and, failing, its fix', (id, side) => {
    const { drawn, design, wearer, hand, forearm } = designFor(id, side);
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer, surface: bodySurface(skin, wearer.posed) }).parts;
    const input: EverydayInput = { skin, wearer, parts, linerMm: design.forearmCuff.settings.gapMm, hand, forearm, carriedKg: carriedBy(design.budget.totalKg).kg };
    const everyday = everydayChecks(input);
    expect(everyday.checks.map(check => check.id)).toEqual(ORDER.map(name => `everyday-${name}`));
    // What the design decisions have made pass, on every arm; any of these failing again undoes one of them. The others
    // still fail (docs/arm-assist-standard.md#what-todays-design-fails).
    const passing = ['presses', 'cuffs', 'joints', 'cable-elbow', 'cable-armpit', 'cable-neck', 'cable-face', 'warm', 'chair', 'armrests', 'car-seat', 'head-height', 'table', 'door-frame', 'doorway-width', 'bed', 'fastenings', 'straps', 'emergency'];
    expect(everyday.checks.filter(check => passing.includes(check.id.replace('everyday-', '')) && !check.pass).map(check => check.text)).toEqual([]);
    // Every fastening is read, each strap of both cuffs among them: one left out would let the check pass without it.
    const fastenings = fasteningsOf(everyday.prep);
    expect(fastenings.map(fastening => fastening.name)).toEqual(FASTENED);
    expect(fastenings.map(fastening => fastening.partId)).toEqual(['chest-strap', 'waist-belt', 'upper-straps', 'upper-straps', 'forearm-straps', 'forearm-straps']);
    // Its sentence names each as reached, which it says only when none is missed.
    expect(everyday.checks.find(check => check.id === 'everyday-fastenings')!.text).toMatch(new RegExp(`reaches each of ${FASTENED.slice(0, -1).map(name => `the ${name.toLowerCase()}`).join(', ')} and the ${FASTENED.at(-1)!.toLowerCase()};`));
    // Sitting with the worn forearm level in front, where the other hand comes to them. The forearm cuff's straps close
    // facing the body's middle (design decision 14). The upper arm cuff's strap nearest the elbow closes facing forward,
    // turned toward the body; on arms 12, 24 and 22, whose strap is left out at the crease of the elbow, at the end of the
    // piece from the shell's front edge, turned less than halfway outward. Its strap by the armpit closes on the shell at
    // its front edge, facing forward and outward (design decision 22).
    const seated = everydayPose(everyday.prep, everyday.prep.activities.find(item => item.id === 'chair')!, 0);
    const worn = armJoints(seated.posed, side).shoulder, other = armJoints(seated.posed, side === 'left' ? 'right' : 'left').shoulder;
    const closures = (part: string) => seated.parts.find(item => item.id === part)!.fastens!;
    const towardBody = (facing: Vec) => facing[1] * Math.sign(other[1] - worn[1]);
    for (const closure of closures('forearm-straps')) expect(towardBody(closure.facing), closure.name).toBeGreaterThan(0.9);
    const [nearElbow, nearShoulder] = closures('upper-straps').map(closure => closure.facing);
    expect(nearElbow![0]).toBeGreaterThan(0.2);
    if (['arm-12', 'arm-24', 'arm-22'].includes(id)) expect(nearElbow![0]).toBeGreaterThan(-towardBody(nearElbow!));
    else expect(towardBody(nearElbow!)).toBeGreaterThan(0.2);
    expect(nearShoulder![0]).toBeGreaterThan(0.5);
    expect(-towardBody(nearShoulder!)).toBeGreaterThan(0.5);
    // Nothing presses into the light and buzzer on the free arm's shoulder strap; on the chest strap the worn forearm,
    // washing under the other arm, pressed into it 4.6 to 8.8 mm (docs/arm-assist-standard.md, "Design decisions in use").
    expect(everyday.readings.flatMap(reading => reading.findings).filter(finding => finding.partId === 'alert-light' && finding.fails)).toEqual([]);
    for (const check of everyday.checks) {
      const name = check.id.replace('everyday-', ''), figure = name === 'emergency' ? /\d s\b/ : /\d mm/;
      expect(check.step).toBe('everyday');
      expect(check.text.split(' Limit:')[0], check.id).toMatch(figure);
      // Each check reads with the part, the activity and the angle it is read at; a cable that comes nowhere near a place
      // has no part or moment to name, and one read standing no activity.
      if (!/^No (tight cable|motor) comes within/.test(check.text) && !STANDING.includes(name)) expect(check.text, check.id).toMatch(/\d+°/);
      expect(check.text, check.id).toMatch(/Limit: .+\.$/);
      // Where its limit and the activity's angles come from: a published study with its year and link, or the body's own doc.
      expect(check.basis, check.id).toMatch(/(\b(19|20)\d{2}\b.*https:\/\/)|docs\/[a-z-]+\.md/);
      expect(check.text + check.basis + (check.fix ?? ''), check.id).not.toMatch(/palm hook/i);
      if (check.pass) expect(check.fix, check.id).toBeNull();
      else expect(check.fix, check.id).toMatch(figure);
    }
    // A bug fixed: with every motor further from the skin than the 80 mm the warm check looks, it gave the 80 mm as the
    // nearest. It now says none comes that near, and a distance it does give is one it found.
    const warm = everyday.checks.find(check => check.id === 'everyday-warm')!, nearest = warm.text.match(/^The nearest a motor comes to the skin is ([\d.]+) mm/);
    expect(nearest ? Number(nearest[1]) < 80 : warm.text.startsWith('No motor comes within 80 mm of the skin in any activity.'), warm.text).toBe(true);
    // Each day-to-day aspect says why it matters to the wearer.
    for (const check of everyday.checks.filter(item => ['warm', 'chair', 'armrests', 'car-seat', 'head-height', 'bed', 'fastenings', 'straps', 'emergency'].includes(item.id.replace('everyday-', '')))) expect(check.matters, check.id).toMatch(/^[A-Z].{30,}\.$/);
    // The motors' noise at the ear is stated, with each motor's distance from it and what it may make a metre away.
    expect(everyday.limits.map(limit => limit.id)).toEqual(['everyday-noise']);
    expect(everyday.limits[0]!.text).toMatch(/motor \d+ mm .* at most \d+ dBA measured 1 m away/);
    // The stop button, on the front of the belt toward the free arm, is pressed into nothing: the worn arm reaching across
    // the body or washing under the other arm does not come onto it, and nor does a thigh sitting down.
    const all = everyday.readings.flatMap(reading => reading.findings);
    const stopPresses = all.filter(finding => finding.check === 'presses' && finding.partId === 'stop-button');
    expect(stopPresses.map(finding => `${finding.activity} ${finding.against} ${finding.mm}`)).toEqual([]);
    // Putting on a coat, the sleeve is read along the whole upper arm cuff and goes over it: the shoulder's sector, its
    // cable, the abduction link and the ring bearing's rail end before the cuff, so what the upper arm carries stands
    // furthest out: the upper bar, or on arm 01 the elbow guard's plate near the cuff's elbow end.
    const upperSleeve = all.filter(finding => finding.check === 'sleeve' && finding.against.startsWith('round the upper arm'));
    expect(upperSleeve.map(finding => `${carrierOf(finding.partId!)} ${finding.fails}`)).toEqual(['upper false']);
    // The joints check reads each of the device's joints: the shoulder's three bearings, the elbow's hinge and the forearm's
    // ring bearing, whose halves stay together within the liner in every activity, the hand palm up, palm down or anywhere
    // between.
    const joints = all.filter(finding => finding.check === 'joints');
    expect(new Set(joints.map(finding => finding.against))).toEqual(new Set(['at the shoulder, raising the arm forward', 'at the shoulder, swinging the arm out', 'at the shoulder, turning the arm about its length', 'at the elbow', 'at the forearm']));
    // Reaching behind the back to a pocket, the arm meets nothing the back carries: the elbow's drum and motor stand above
    // the shoulder blade beside the shoulder's, not below it where the elbow and forearm go.
    const behind = all.filter(finding => finding.check === 'presses' && finding.activity === 'behind' && carrierOf(finding.partId!) === 'trunk');
    expect(behind.map(finding => `${finding.partId} ${finding.against} ${finding.mm}`)).toEqual([]);
    // Sitting back in a chair, eating or reaching at a table, nothing reaches into the chair's seat or its backrest, which
    // comes up to the shoulder blades: the back frame stands on two flat feet above the back plate's top edge, no further
    // back than the plate's face.
    const chair = all.filter(finding => finding.check === 'chair' && finding.fails);
    expect(chair.map(finding => `${finding.activity} ${finding.partId} ${finding.against} ${finding.mm}`)).toEqual([]);
    // Lying on the back in bed, nothing the back carries reaches into the mattress: the drums, pulleys and motors stand 80
    // to 90 mm behind the shoulder's middle, in front of the shoulder blades the person lies on.
    const bed = all.filter(finding => finding.check === 'bed' && finding.fails);
    expect(bed.map(finding => `${finding.partId} ${finding.mm}`)).toEqual([]);
    expect(everyday.checks.find(check => check.id === 'everyday-bed')!.pass).toBe(true);
    // Between the cuffs the sleeve is read over the elbow, where it does not go: at the elbow itself the hinge and the
    // elbow guard's two plates add 176 to 230 mm round the arm, the forearm's plate standing furthest out.
    const overElbow = all.filter(finding => finding.check === 'sleeve' && finding.against.startsWith('between the cuffs'));
    expect(overElbow.map(finding => `${finding.partId} ${finding.against} ${finding.fails}`)).toEqual(['forearm-guard between the cuffs, at the elbow true']);
    expect(overElbow[0]!.mm + SLEEVE_EASE_MM).toBeGreaterThan(175);
    expect(overElbow[0]!.mm + SLEEVE_EASE_MM).toBeLessThan(231);
    // The sleeve check's sentence reads the three out, the worst first, which is the elbow or the forearm on every arm;
    // the upper arm follows within the ease.
    expect(everyday.checks.find(check => check.id === 'everyday-sleeve')!.text).toMatch(/^In put on a coat \([^)]+\), (between the cuffs|round the forearm)[^.]+, the device adds \d+ mm of girth, \d+ mm past a sleeve’s 58\.6 mm; the [a-z ]+ stands furthest out\.( (Between the cuffs|Round the forearm)[^.]+, it adds \d+ mm, \d+ mm past the sleeve’s ease; the [a-z ]+ stands furthest out\.| Round the upper arm (near its cuff’s (elbow|shoulder) end|at its cuff’s middle), it adds \d+ mm, within the sleeve’s ease; the upper arm bar stands furthest out\.){2} Limit: 58\.6 mm\.$/);
    // Sitting at a table, the table top is under the forearm, within the 28 to 34 in an accessible one may be (ADA 902.3).
    const table = everyday.readings.find(reading => reading.activity.id === 'mouth')!.surroundings.slabs.find(item => item.id === 'table')!;
    expect(table.high[2]).toBeGreaterThanOrEqual(28 * 25.4);
    expect(table.high[2]).toBeLessThanOrEqual(34 * 25.4);
    // Bending fully, what the activity bar says fails in it includes the cuffs, read at that activity's full bend.
    const cuffs = everyday.checks.find(check => check.id === 'everyday-cuffs')!;
    const bend = everyday.readings.find(reading => reading.activity.id === 'bend')!;
    expect(bend.findings.some(finding => finding.check === 'cuffs' && finding.fails)).toBe(!cuffs.pass);
    const doorway = everyday.readings.find(reading => reading.activity.id === 'doorway')!, jambs = doorway.surroundings.slabs;
    expect(jambs.find(item => item.id === 'jamb-left')!.low[1] - jambs.find(item => item.id === 'jamb-right')!.high[1]).toBeCloseTo(DOOR_MM, 6);
    // Going through the doorway, the wall is across the body at the moment the activity is shown still and checked at,
    // so the door frame is judged with the body in the doorway (the goal: the device against the door frame).
    const shown = everydayPose(everyday.prep, doorway.activity, doorway.activity.looks.at(-1)!);
    const across = bodySurface(skin, shown.posed).positions.filter((_, i) => i % 3 === 0);
    expect(doorway.surroundings.doorway!.wallX).toBeGreaterThan(Math.min(...across));
    expect(doorway.surroundings.doorway!.wallX).toBeLessThan(Math.max(...across));
  });
});

describe('the forearm cuff short of the elbow', () => {
  // From fitting the forearm under a coat sleeve, where the forearm cuff's end was found inside the upper arm: sitting back
  // with the forearms on a chair's armrests, the elbow bent 90°, the end of the cuff's shell over the top of the forearm
  // meets the upper arm unless the cuff ends clear of the elbow. Arms 01 and 03 have the shortest forearms.
  const pressing = (id: string, side: 'left' | 'right', long: boolean) => {
    const { drawn, design, wearer: armWearer } = designFor(id, side);
    // The cuff as the standard made it before it ended 40 mm short of the elbow: at the forearm's last reading.
    const worn = long ? armDesign({ ...inputsOf(drawn, SAFETY)!, cuff: forearmShelled(startingSettings(drawn.measuredReference!), side) }) : design;
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design: worn, wearer: armWearer, surface: bodySurface(skin, armWearer.posed) }).parts;
    const prep = prepareEveryday({ skin, wearer: armWearer, parts, linerMm: worn.forearmCuff.settings.gapMm, carriedKg: CARRIED_KG });
    return readActivity(prep, activitiesFor(side).find(item => item.id === 'chair')!).findings.filter(finding => finding.check === 'presses' && finding.fails);
  };

  it.each([['arm-01', 'left'], ['arm-03', 'right']] as const)('on %s (%s), nothing presses sitting back at a chair', (id, side) => {
    expect(pressing(id, side, false).map(finding => `${finding.partId} ${finding.against} ${finding.mm}`)).toEqual([]);
  });

  // A bug fixed: the presses check read 90 of the shell's 350 corners and passed each cuff at the forearm's last reading,
  // though its end was in the upper arm: arm 01's 15 mm short of the elbow at a corner it passed over, and arm 03's 23 mm
  // short across a face, with no corner of the shell inside the upper arm.
  it.each([['arm-01', 'left'], ['arm-03', 'right']] as const)('fails %s (%s) with its cuff at the forearm\'s last reading, pressing into the upper arm', (id, side) => {
    expect(pressing(id, side, true)).toEqual([expect.objectContaining({ partId: 'forearm-cuff', against: 'the upper arm', fails: true, mm: expect.any(Number) })]);
  });
});
