// @vitest-environment node
/// <reference types="node" />
/* The arm assist worn on the lifelike body. Intent, from the ask for this view: every part of the arm assist is drawn on
 * the person where it belongs (the harness, the back plate with the battery and the controller, a stop button, both
 * motors at their drums, the pulleys, the two cuffs, the elbow hinge, the hand assist on the back of the hand, the palm
 * hook left exactly where the layout has it, the cables from their drums over the pulleys to their anchors and the power
 * cable from the battery to the motors); each attachment holds (a cuff's inner face on the skin within its liner, the
 * back plate on the back, the straps over the shoulders, nothing inside the skin past its padding); the cables reach
 * from drum to anchor at more than one pose; and the picture agrees with the layout the lift, motor and mass figures
 * are worked from; and, from the same ask, the names are for the parts that face whoever looks, with a way to turn the
 * person to see their back. From the ask for the shoulder's links and sheathed cables: the shoulder turns about three
 * axes that meet at its middle, with its flexion and abduction links drawn and the abduction link standing clear of the
 * upper bar as the arm turns, and the elbow cable runs in a sheath from the back frame along the upper bar to a stop
 * before the elbow. From the ask to draw the forearm cuff's straps as two straps: each is a band of its own, a strap
 * wide, with no webbing on the skin between them. From the ask to guard the elbow against pinching: the elbow guard's two
 * plates fill the angle between the bars, out to where they close on a finger, at bends from 10° to 150°, and nothing
 * that moves with the arm but the hinge comes between them. From the ask to draw what holds each guard plate to its bar on
 * the hinge pin: a sleeve and a screw into a pillar, whose stud stops at the fork cheek's inner face, hold the upper arm's
 * plate, a screw and, where needed, a shim the forearm's, each turning with its own bar. From the goal of letting a helper
 * take it off for CPR in 10 s: the shoulder release that parts the arm from the back frame is drawn on the frame and named
 * from the worn arm's side, where a helper reaches it. From the ask to fit the shoulder for a shorter person: the ring
 * bearing's rail hangs from the abduction link over it, nothing of the link goes round outside the rail, the upper bar ends
 * under the rail with only the sheath's entry tube standing on up inside the link, and all of the shoulder ends above the
 * upper arm's cuff for a person 1550 and 1650 mm tall. The designs are the standard's for the simulated sample arms 01, 12
 * and 24 (left) and 06 (right), and for the elbow guard and the shorter person's shoulder all six, 03 and 22 (right)
 * besides, at the default standing height of 1750 mm but where a height is named. */
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { activitiesFor } from '../../body/activities';
import { bodySurface, skinDistance } from '../../body/bodySurface';
import { parseBodySkin } from '../../body/lifelike/body';
import { armJoints, personFrom, type BodySide, type Vec } from '../../body/lifelike/joints';
import { personBrief, withPerson } from '../../body/person';
import { cornersOf, facesEye, filled, minus, partCorners, times, type WornMesh, type WornPart } from '../../body/wornShapes';
import { cablePath, routeCable } from '../../layout/cables';
import { movePoint } from '../../layout/edit';
import { isLink, layoutOf, pointOf, standInOf } from '../../layout/geometry';
import { screwOfItemId } from '../../library/standards';
import { newAssembly, type AssemblyDocument } from '../../precision/documents';
import { armShape, AXIS_HEIGHT_MM, ovalPoint } from '../armShape';
import { SAMPLE_ARMS } from '../sample/arms';
import { DAY, hingeGap } from './dayToDay';
import { bentTo, poseOf, prepareEveryday } from './everyday';
import { ELBOW_GUARD, GUARD_FIXING, TUBES } from './machine';
import { drawArm, inputsOf, savedOf, withHandEnd, withSimulatedArm } from './progress';
import { armDesign } from './standard';
import { wearerOf } from './wearer';
import { WORN, wornArm } from './worn';

const WHOLE_ARM = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
const ARMS = [{ id: 'arm-01', side: 'left' }, { id: 'arm-12', side: 'left' }, { id: 'arm-24', side: 'left' }, { id: 'arm-06', side: 'right' }] as const;
/** The body's shoulder joints at 1750 mm: 1431 mm up and 176 mm either side of the middle, to the millimetre. */
const SHOULDER_Z = 1431, HALF_SHOULDERS = 176;
/** What the standard makes both cuffs with: a 3 mm liner under a 2.4 mm wall, the two ends flared 2 mm. */
const LINER_MM = 3, WALL_MM = 2.4, FLARE_MM = 2;
/** The cuffs' places: the forearm's from 15 to 195 mm from the wrist crease, the readings every sample arm has, except on
 * arm 01, whose 209.8 mm forearm leaves the cuff's end 40 mm short of the elbow at 169 mm; the upper arm's from 32% to 85%
 * of a 326 mm upper arm, 104 to 277 mm from the elbow. */
const FOREARM_CUFF: Record<string, readonly [number, number]> = { 'arm-01': [15, 169], 'arm-12': [15, 195], 'arm-24': [15, 195], 'arm-06': [15, 195] };
const UPPER_CUFF = [104, 277] as const;
/** The forearm ring's races, a quarter and three quarters along the forearm cuff, mm from the wrist crease. */
const RACES: Record<string, readonly [number, number]> = { 'arm-01': [53.5, 130.5], 'arm-12': [60, 150], 'arm-24': [60, 150], 'arm-06': [60, 150] };
/** The layout's pulleys and drums, mm across, as the standard's study has them. */
const DIAMETERS = { 'shoulder-pulley': 120, 'elbow-pulley': 100, 'guide-pulley': 40, 'elbow-drum': 50, 'shoulder-drum': 50 } as const;
/** Webbing pulled snug presses this far into the skin; a hard part not at all. */
const WEBBING_GIVE_MM = 3;
/** Rounding in the skin's distance, mm. */
const SLACK_MM = 0.05;

const EVERY_PART = [
  'back-plate', 'battery', 'controller', 'stop-button', 'shoulder-motor', 'elbow-motor', 'elbow-drum', 'shoulder-drum', 'upper-cuff',
  'forearm-cuff', 'forearm-ring', 'elbow-hinge', 'hand-assist', 'palm-hook', 'shoulder-strap-left', 'shoulder-strap-right', 'stop-cable', 'chest-strap', 'alert-light',
  'waist-belt', 'shoulder-pulley', 'elbow-pulley', 'guide-pulley', 'elbow-cable', 'shoulder-cable', 'power-cable',
  'back-frame', 'upper-bar', 'forearm-bar', 'upper-straps', 'forearm-straps', 'shoulder-joint',
  'flexion-bearing', 'flexion-link', 'abduction-bearing', 'abduction-link', 'sheath-end', 'elbow-sheath', 'sheath-stop',
  'upper-guard', 'forearm-guard', 'upper-guard-fixing', 'forearm-guard-fixing', 'shoulder-release',
];

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** The arm as the layout is posed: the upper arm `lowerDeg` below level, the forearm `bendDeg` up from the upper arm's line. */
const POSES = [{ name: 'level', lowerDeg: 0, bendDeg: 0 }, { name: 'elbow bent', lowerDeg: 0, bendDeg: 60 }, { name: 'lowered and bent', lowerDeg: 40, bendDeg: 30 }] as const;

function worn(machine: AssemblyDocument, design: ReturnType<typeof armDesign>, ids = savedOf(machine).made!.ids) {
  const wearer = wearerOf(machine, machine.measuredReference!)!, surface = bodySurface(skin, wearer.posed);
  const made = wornArm({ machine, ids, design, wearer, surface });
  const part = (id: string): WornPart => { const found = made.parts.find(item => item.id === id); if (!found) throw Error(`No worn part ${id}`); return found; };
  return { machine, ids, design, wearer, surface, parts: made.parts, part, besideMm: made.besideMm, layout: layoutOf(machine) };
}

const kept = new Map<string, ReturnType<typeof worn>>();
/** The standard's design for a sample arm, drawn, and the arm assist worn in one of the poses. */
function wornFor(id: string, side: BodySide, pose: typeof POSES[number] = POSES[0]) {
  const key = `${id}/${pose.name}`;
  if (!kept.has(key)) {
    if (pose === POSES[0]) {
      const drawn = drawArm(withSimulatedArm(withPerson(newAssembly(`Arm, ${id}`), personBrief(WHOLE_ARM, side)), SAMPLE_ARMS.find(arm => arm.id === id)!), 2);
      kept.set(key, worn(drawn, armDesign(inputsOf(drawn, 2)!)));
    } else {
      // Each point on the upper arm, its sector's included, turns with it about the shoulder, and each on the forearm, the
      // elbow's sector's included, about the elbow.
      const level = wornFor(id, side), { ids, design } = level;
      const at = (pointId: string) => pointOf(level.layout, pointId)!.atMm, shoulder = at(ids.shoulder), elbow = at(ids.elbow);
      const turned = (point: Vec, about: Vec, to: Vec, deg: number): [number, number, number] => {
        const turn = deg * Math.PI / 180, x = point[0] - about[0], z = point[2] - about[2];
        return [to[0] + x * Math.cos(turn) - z * Math.sin(turn), point[1], to[2] + x * Math.sin(turn) + z * Math.cos(turn)];
      };
      const elbowTo = turned(elbow, shoulder, shoulder, -pose.lowerDeg);
      const moves: [string, [number, number, number]][] = [
        ...[ids.elbow, ids.sheathStop!, ids.sectorEnd!].map(pointId => [pointId, turned(at(pointId), shoulder, shoulder, -pose.lowerDeg)] as [string, [number, number, number]]),
        ...[ids.anchor, ids.hook, ids.elbowEnd!].map(pointId => [pointId, turned(at(pointId), elbow, elbowTo, pose.bendDeg - pose.lowerDeg)] as [string, [number, number, number]]),
      ];
      kept.set(key, worn(moves.reduce((machine, [pointId, to]) => movePoint(machine, pointId, to), level.machine), design));
    }
  }
  return kept.get(key)!;
}

const outOf = (side: BodySide) => side === 'left' ? 1 : -1;
const acrossAndUp = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const lengthOfLine = (line: readonly Vec[]) => line.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - line[i]![0], point[1] - line[i]![1], point[2] - line[i]![2]), 0);
/** The two faces of a part's first shape, a shell: its inner face's corners, then its outer face's, pair by pair. */
const facesOf = (part: WornPart) => { const corners = cornersOf(part.shapes[0]!.mesh), half = corners.length / 2; return { inner: corners.slice(0, half), outer: corners.slice(half) }; };
/** How far a point is from a line through `from` along `axis`, and how far along it. */
const about = (point: Vec, from: Vec, axis: Vec) => {
  const off: Vec = [point[0] - from[0], point[1] - from[1], point[2] - from[2]], along = off[0] * axis[0] + off[1] * axis[1] + off[2] * axis[2];
  return { along, radius: Math.hypot(off[0] - along * axis[0], off[1] - along * axis[1], off[2] - along * axis[2]) };
};

describe('every part of the arm assist on the body', () => {
  for (const { id, side } of ARMS) {
    it(`draws each part the ask lists on ${id}'s body, each a solid shape at real places`, () => {
      const { parts } = wornFor(id, side);
      expect(parts.map(part => part.id).sort()).toEqual([...EVERY_PART].sort());
      for (const part of parts) {
        const corners = partCorners(part);
        expect(corners.length, part.id).toBeGreaterThan(7);
        expect(corners.every(corner => corner.every(Number.isFinite)), part.id).toBe(true);
        expect(part.name.length, part.id).toBeGreaterThan(3);
      }
    });
  }

  it('draws the same parts from the standard\'s proposal, before the arm is drawn in the design', () => {
    const start = withSimulatedArm(withPerson(newAssembly('Arm, arm-12'), personBrief(WHOLE_ARM, 'left')), SAMPLE_ARMS.find(arm => arm.id === 'arm-12')!);
    const design = armDesign(inputsOf(start, 2)!);
    expect(design.source).toBe('proposed');
    const wearer = wearerOf(start, start.measuredReference!)!;
    const made = wornArm({ machine: design.machine, ids: design.ids, design, wearer, surface: bodySurface(skin, wearer.posed) });
    expect(made.parts.map(part => part.id).sort()).toEqual([...EVERY_PART].sort());
  });

  it('draws an allowance for the powered grip in place of the hand assist when that is the hand end, the palm hook still there', () => {
    const start = withHandEnd(withSimulatedArm(withPerson(newAssembly('Arm, arm-12'), personBrief(WHOLE_ARM, 'left')), SAMPLE_ARMS.find(arm => arm.id === 'arm-12')!), 'powered-grip');
    const drawn = drawArm(start, 2), { parts } = worn(drawn, armDesign(inputsOf(drawn, 2)!));
    const ids = parts.map(part => part.id);
    expect(ids).not.toContain('hand-assist');
    expect(ids).toContain('powered-grip');
    expect(ids).toContain('palm-hook');
  });

  it('keeps every part at real places when the elbow is dragged onto the shoulder', () => {
    const level = wornFor('arm-12', 'left'), shoulder = pointOf(level.layout, level.ids.shoulder)!.atMm;
    const { parts } = worn(movePoint(level.machine, level.ids.elbow, [...shoulder]), level.design);
    expect(parts.length).toBe(EVERY_PART.length);
    for (const part of parts) {
      expect(partCorners(part).every(corner => corner.every(Number.isFinite)), part.id).toBe(true);
      for (const shape of part.shapes) expect(cornersOf(shape.mesh).length, part.id).toBeGreaterThan(0);
    }
  });
});

describe('where the arm assist takes hold of the body', () => {
  for (const { id, side } of ARMS) {
    const out = outOf(side), middleY = -out * HALF_SHOULDERS;

    it(`lays the forearm cuff's inner face the liner's thickness off ${id}'s measured forearm`, () => {
      const { part, wearer, machine } = wornFor(id, side), shape = armShape(machine.measuredReference!.readings)!;
      const toArm = wearer.armFrame!.clone().invert(), { inner } = facesOf(part('forearm-cuff'));
      for (const corner of inner) {
        const local = new Vector3(...corner).applyMatrix4(toArm), oval = shape.sectionAt(local.x)!;
        // How far the corner is from the skin's oval there: the nearest of the oval's points, a quarter degree apart.
        let nearest = Infinity;
        for (let i = 0; i < 1440; i++) {
          const [u, v] = ovalPoint(oval, i * Math.PI / 720);
          nearest = Math.min(nearest, Math.hypot(Math.abs(local.y) - Math.abs(u), Math.abs(local.z - AXIS_HEIGHT_MM) - Math.abs(v)));
        }
        // The standard's band is blended through a few sections and keeps within 1 mm of the arm beyond its flare.
        expect(nearest, `at ${local.x.toFixed(0)} mm`).toBeGreaterThan(LINER_MM - 0.3);
        expect(nearest, `at ${local.x.toFixed(0)} mm`).toBeLessThan(LINER_MM + FLARE_MM + 1);
      }
    });

    it(`draws each of ${id}'s two forearm cuff straps as a band of its own, a strap wide, with no webbing on the skin between them`, () => {
      const { part, wearer, design } = wornFor(id, side), toArm = wearer.armFrame!.clone().invert();
      const { straps } = design.forearmCuff.layout, widthMm = design.forearmCuff.settings.strapWidthMm, mesh = part('forearm-straps').shapes[0]!.mesh;
      expect(straps).toHaveLength(2);
      const along = cornersOf(mesh).map(corner => new Vector3(...corner).applyMatrix4(toArm).x);
      const strapAt = (alongMm: number) => straps.findIndex(strap => Math.abs(alongMm - strap.atMm) <= widthMm / 2 + 1e-6);
      for (let t = 0; t < mesh.indices.length; t += 3) {
        const of = [0, 1, 2].map(k => strapAt(along[mesh.indices[t + k]!]!));
        expect(of[0], `triangle ${t / 3} lies on a strap`).toBeGreaterThanOrEqual(0);
        expect(of, `triangle ${t / 3} lies on one strap`).toEqual([of[0], of[0], of[0]]);
      }
      straps.forEach((strap, s) => {
        const own = along.filter(mm => strapAt(mm) === s);
        expect(Math.max(...own) - Math.min(...own), `strap at ${strap.atMm} mm`).toBeCloseTo(widthMm, 3);
      });
    });

    for (const pose of POSES) {
      it(`lays the upper arm cuff's inner face on ${id}'s skin within its liner, arm ${pose.name}`, () => {
        const { part, surface } = wornFor(id, side, pose), distances = facesOf(part('upper-cuff')).inner.map(corner => skinDistance(surface, corner));
        // The liner's thickness off the skin all over, and up to the flare more at the two ends.
        expect(Math.min(...distances)).toBeGreaterThan(LINER_MM - 0.3);
        expect(Math.max(...distances)).toBeLessThan(LINER_MM + FLARE_MM + 0.3);
      });
    }

    it(`rests the back plate on ${id}'s back, between the shoulders and the belt`, () => {
      const { part, surface } = wornFor(id, side), pad = cornersOf(part('back-plate').shapes[0]!.mesh), belt = partCorners(part('waist-belt'));
      const distances = pad.map(corner => skinDistance(surface, corner));
      // Its padding touches the back and nowhere sinks into it.
      expect(Math.min(...distances)).toBeGreaterThan(-SLACK_MM);
      expect(Math.min(...distances)).toBeLessThan(1);
      // Behind the body's middle, centred on it, below the shoulder joints and above the belt.
      expect(Math.max(...pad.map(corner => corner[0]))).toBeLessThan(0);
      const ys = pad.map(corner => corner[1]);
      expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(middleY, 0);
      expect(Math.max(...pad.map(corner => corner[2]))).toBeLessThan(SHOULDER_Z);
      expect(Math.min(...pad.map(corner => corner[2]))).toBeGreaterThan(Math.max(...belt.map(corner => corner[2])));
      for (const carried of ['battery', 'controller']) {
        const corners = partCorners(part(carried));
        // On the plate's far side from the body, within its width.
        expect(Math.max(...corners.map(corner => corner[0])), carried).toBeLessThan(Math.min(...pad.map(corner => corner[0])) + 40);
        expect(Math.min(...corners.map(corner => corner[1])), carried).toBeGreaterThan(Math.min(...ys) - 1);
        expect(Math.max(...corners.map(corner => corner[1])), carried).toBeLessThan(Math.max(...ys) + 1);
      }
    });

    it(`runs a strap over each of ${id}'s shoulders from the back plate to the belt, a chest strap between them and a belt all the way round`, () => {
      const { part, surface } = wornFor(id, side), beltTop = Math.max(...partCorners(part('waist-belt')).map(corner => corner[2]));
      for (const which of ['left', 'right'] as const) {
        const line = part(`shoulder-strap-${which}`).path!, top = line.reduce((best, point) => point[2] > best[2] ? point : best);
        // From behind the body, over the top of the shoulder between the neck and the joint, down the front to the belt.
        expect(line[0]![0]).toBeLessThan(-30);
        expect(line.at(-1)![0]).toBeGreaterThan(60);
        expect(top[2]).toBeGreaterThan(SHOULDER_Z + 20);
        expect(skinDistance(surface, top)).toBeLessThan(1);
        for (const point of line) {
          expect(Math.abs(point[1] - middleY)).toBeGreaterThan(60);
          expect(Math.abs(point[1] - middleY)).toBeLessThan(HALF_SHOULDERS - 40);
          expect((point[1] - middleY) * (which === 'left' ? 1 : -1)).toBeGreaterThan(0);
        }
        expect(Math.abs(line.at(-1)![2] - beltTop)).toBeLessThan(8);
      }
      const chest = part('chest-strap').path!;
      expect(Math.min(...chest.map(point => point[0]))).toBeGreaterThan(60);
      expect(Math.min(...chest.map(point => point[1])) - middleY).toBeLessThan(-80);
      expect(Math.max(...chest.map(point => point[1])) - middleY).toBeGreaterThan(80);
      for (const point of chest) expect(Math.abs(point[2] - (SHOULDER_Z - 130))).toBeLessThan(2);
      const belt = part('waist-belt').path!;
      // Round the whole waist: closed, with the body's middle line inside it, at the top of the hips.
      expect(Math.hypot(belt[0]![0] - belt.at(-1)![0], belt[0]![1] - belt.at(-1)![1])).toBeLessThan(1);
      for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) expect(belt.some(point => point[0] * x > 40 * (x > 0 ? 1 : 0) && (point[1] - middleY) * y > 60)).toBe(true);
      for (const point of belt) expect(Math.abs(point[2] - (SHOULDER_Z - 390))).toBeLessThan(2);
    });

    it(`puts the stop button on the front of ${id}'s belt, toward the free arm, facing forward`, () => {
      const { part } = wornFor(id, side), stop = part('stop-button'), belt = part('waist-belt').path!;
      const nearest = Math.min(...belt.map(point => Math.hypot(point[0] - stop.at![0], point[1] - stop.at![1], point[2] - stop.at![2])));
      // Its block is 47 mm deep behind the panel face the head is on, and stands on the belt.
      expect(nearest).toBeLessThan(47 + 8);
      expect(stop.at![0]).toBeGreaterThan(100);
      expect(stop.label.facing![0]).toBeGreaterThan(0.5);
      // On the belt 45 mm from the body's middle toward the free arm. Its face stands 51 mm out, square to the belt where the
      // belly curves round toward that side, so it is further from the middle than that by up to half its depth.
      const towardFree = (stop.at![1] + outOf(side) * HALF_SHOULDERS) * -outOf(side);
      expect(towardFree).toBeGreaterThan(45 - 5);
      expect(towardFree).toBeLessThan(45 + 51 / 2);
      expect(Math.abs(stop.at![2] - (SHOULDER_Z - 390))).toBeLessThan(25);
    });

    it(`closes ${id}'s buckles toward the worn arm and each strap of the upper arm cuff on the arm's front`, () => {
      const { part } = wornFor(id, side);
      // Design decision 14: each buckle ends at the inner edge of the worn arm's shoulder strap, 70 mm from the middle, the
      // chest strap's 60 mm buckle with its middle 40 mm from the middle and the belt's 90 mm one 25 mm, on the strap's
      // front. The hand works each at its housing's tabs, a quarter of its length from its end: the chest strap's at the
      // shoulder strap's end, 55 mm from the middle, and the belt's at the middle's end, 2.5 mm.
      for (const [strap, name, mm] of [['chest-strap', 'Chest strap buckle', 55], ['waist-belt', 'Waist belt buckle', 2.5]] as const) {
        const fastens = part(strap).fastens!;
        expect(fastens.map(closure => closure.name)).toEqual([name]);
        const { at, facing } = fastens[0]!;
        expect(Math.abs((at[1] - middleY) * out - mm), strap).toBeLessThan(1);
        expect(facing[0], strap).toBeGreaterThan(0.9);
      }
      const [nearElbow, nearShoulder] = part('upper-straps').fastens!;
      expect(part('upper-straps').fastens!.map(closure => closure.name)).toEqual(['Upper arm cuff strap nearest the elbow', 'Upper arm cuff strap nearest the shoulder']);
      // The strap nearest the elbow closes on the front of the arm, here level in front of the shoulder, where the front
      // faces up; on arms 12 and 24, whose strap is left out at the crease of the elbow, at the end of the piece from the
      // shell's front edge, still on the front. Which way it turns, and the forearm cuff's, is read sitting, where the hand
      // comes to them (everyday.test.ts).
      expect(nearElbow!.facing[2]).toBeGreaterThan(0.2);
      // Design decision 22: the strap by the armpit is drawn only round the back of the arm, so it closes on the shell at its
      // front edge, 40° round from the arm's outer side toward its front, at the strap's own place, 255.5 mm from the elbow
      // 326 mm in front of the shoulder, and on the shell's outer face: across the arm, the strap's 1.5 mm out from the
      // edge of the shell's nearest ring of corners, which is 2.5 mm along the arm from the strap.
      expect(nearShoulder!.facing[2]).toBeCloseTo(Math.sin(40 * Math.PI / 180), 2);
      expect(nearShoulder!.facing[1] * out).toBeCloseTo(Math.cos(40 * Math.PI / 180), 2);
      expect(nearShoulder!.at[0]).toBeCloseTo(326 - 255.5, 0);
      const ring = cornersOf(part('upper-cuff').shapes[0]!.mesh).filter(corner => Math.abs(corner[0] - nearShoulder!.at[0]) < 3);
      expect(Math.min(...ring.map(corner => Math.hypot(corner[1] - nearShoulder!.at[1], corner[2] - nearShoulder!.at[2])))).toBeCloseTo(1.5, 1);
    });

    it(`closes each of ${id}'s two forearm cuff straps on the forearm's thumb side`, () => {
      const { part, wearer, design } = wornFor(id, side), toArm = wearer.armFrame!.clone().invert();
      const closures = part('forearm-straps').fastens!;
      expect(closures.map(closure => closure.name)).toEqual(['Forearm cuff strap nearest the elbow', 'Forearm cuff strap nearest the wrist']);
      // The cuff is laid out from the wrist crease, so the strap nearest the elbow is the one furthest along it.
      const [first, last] = design.forearmCuff.layout.straps.map(strap => strap.atMm).sort((a, b) => a - b);
      expect(closures.map(closure => new Vector3(...closure.at).applyMatrix4(toArm).x)).toEqual([expect.closeTo(last!, 1), expect.closeTo(first!, 1)]);
      // Level in front of the shoulder palm down, the thumb side faces the body's middle.
      for (const closure of closures) expect(closure.facing[1] * -out, closure.name).toBeGreaterThan(0.9);
    });

    for (const pose of POSES) {
      it(`leaves no part inside ${id}'s skin past its padding, arm ${pose.name}`, () => {
        const { parts, surface } = wornFor(id, side, pose);
        const judged = parts.filter(part => part.on === 'body' && !part.leftAsIs);
        expect(judged.length).toBe(39);
        for (const part of judged) {
          expect([0, WEBBING_GIVE_MM], part.id).toContain(part.paddingMm);
          const deepest = Math.min(...partCorners(part).map(corner => skinDistance(surface, corner)));
          expect(deepest, part.id).toBeGreaterThan(-part.paddingMm - SLACK_MM);
        }
        // Only webbing gives: the straps and the belt.
        expect(judged.filter(part => part.paddingMm > 0).map(part => part.id).sort()).toEqual(['chest-strap', 'shoulder-strap-left', 'shoulder-strap-right', 'upper-straps', 'waist-belt']);
      });
    }

    it(`keeps the hand assist on the back of ${id}'s hand and forearm, the palm and the underside of the wrist clear`, () => {
      const { part, wearer, design } = wornFor(id, side), toArm = wearer.armFrame!.clone().invert();
      const local = (corner: Vec) => new Vector3(...corner).applyMatrix4(toArm);
      // Five rings first, which go round a finger or the thumb. Then the back-of-hand piece, its bridge and the spring
      // housing, none of which goes below the side of the hand; the four cables, all above the hand's middle; and the
      // thumb's strap, which goes down to the thumb's ring only out past the thumb's edge of the hand, never under the palm.
      const shapes = part('hand-assist').shapes, { palm } = design.hand!.layout.model;
      expect(shapes.length).toBe(5 + 3 + 4 + 1);
      for (const shape of shapes.slice(5, 8)) for (const corner of cornersOf(shape.mesh)) expect(local(corner).z - AXIS_HEIGHT_MM).toBeGreaterThan(-palm.depthMm / 4);
      for (const cable of shapes.slice(8, 12)) for (const corner of cornersOf(cable.mesh)) expect(local(corner).z - AXIS_HEIGHT_MM).toBeGreaterThan(0);
      for (const corner of cornersOf(shapes[12]!.mesh)) {
        const at = local(corner);
        if (at.z < AXIS_HEIGHT_MM) expect(out * at.y).toBeGreaterThan(palm.widthMm / 2);
      }
    });
  }
});

it('names each strap of a cuff however many it has: one alone, the ends by their joints, and one between by its place from the elbow', () => {
  const { machine, design } = wornFor('arm-12', 'left');
  type Cuff = typeof design.forearmCuff | typeof design.upperCuff;
  const strapped = <C extends Cuff>(cuff: C, straps: C['layout']['straps']): C => ({ ...cuff, layout: { ...cuff.layout, straps } });
  const names = (made: ReturnType<typeof worn>, part: string) => made.part(part).fastens!.map(closure => closure.name);
  const [foreFirst, foreLast] = [...design.forearmCuff.layout.straps].sort((a, b) => a.atMm - b.atMm);
  const [upperFirst, upperLast] = [...design.upperCuff.layout.straps].sort((a, b) => a.atMm - b.atMm);
  const three = worn(machine, {
    ...design,
    forearmCuff: strapped(design.forearmCuff, [foreFirst!, { ...foreFirst!, atMm: (foreFirst!.atMm + foreLast!.atMm) / 2 }, foreLast!]),
    upperCuff: strapped(design.upperCuff, [upperFirst!, { ...upperFirst!, atMm: (upperFirst!.atMm + upperLast!.atMm) / 2 }, upperLast!]),
  });
  expect(names(three, 'forearm-straps')).toEqual(['Forearm cuff strap nearest the elbow', 'Forearm cuff strap 2 of 3 from the elbow', 'Forearm cuff strap nearest the wrist']);
  expect(names(three, 'upper-straps')).toEqual(['Upper arm cuff strap nearest the elbow', 'Upper arm cuff strap 2 of 3 from the elbow', 'Upper arm cuff strap nearest the shoulder']);
  const one = worn(machine, { ...design, forearmCuff: strapped(design.forearmCuff, [foreLast!]), upperCuff: strapped(design.upperCuff, [upperFirst!]) });
  expect(names(one, 'forearm-straps')).toEqual(['Forearm cuff strap']);
  expect(names(one, 'upper-straps')).toEqual(['Upper arm cuff strap']);
});

it('keeps the belt’s buckle at least 5 mm across the body from the stop button’s head on a person 1600 mm tall', () => {
  // The harness scales with the height and the buckle and the button do not, so on a shorter person the 90 mm buckle,
  // ending at the shoulder strap, would come onto the button's 40 mm head (design decision 14).
  const drawn = drawArm(withSimulatedArm(withPerson(newAssembly('Arm, arm-12, 1600 mm'), personBrief(WHOLE_ARM, 'left', 1600)), SAMPLE_ARMS.find(arm => arm.id === 'arm-12')!), 2);
  const { part, wearer } = worn(drawn, armDesign(inputsOf(drawn, 2)!));
  const middleY = (armJoints(wearer.posed, 'left').shoulder[1] + armJoints(wearer.posed, 'right').shoulder[1]) / 2;
  // The button's panel stands 51 mm out from the belt along the way it faces.
  const stop = part('stop-button'), onBelt = minus(stop.at!, times(stop.label.facing!, 51));
  // The hand works the buckle at its housing's tabs, a quarter of its length from the end toward the button.
  const buckleEnd = part('waist-belt').fastens![0]!.at[1] - middleY - 90 / 4, headEdge = onBelt[1] - middleY + 40 / 2;
  expect(buckleEnd - headEdge).toBeGreaterThan(5 - 0.5);
});

describe('the cables from their drums to their anchors', () => {
  for (const { id, side } of ARMS) for (const pose of POSES) {
    it(`runs ${id}'s elbow and shoulder cables from drum to anchor round their pulleys, arm ${pose.name}`, () => {
      const { part, layout, ids } = wornFor(id, side, pose);
      const runs = [
        { cable: 'elbow-cable', drum: 'elbow-drum', end: ids.elbowEnd!, round: ['elbow-pulley'] },
        { cable: 'shoulder-cable', drum: 'shoulder-drum', end: ids.sectorEnd!, round: ['guide-pulley', 'shoulder-pulley'] },
      ] as const;
      for (const run of runs) {
        const line = part(run.cable).path!, end = pointOf(layout, run.end)!.atMm;
        expect(acrossAndUp(line[0]!, part(run.drum).at!)).toBeLessThan(0.01);
        expect(acrossAndUp(line.at(-1)!, end)).toBeLessThan(0.01);
        // The shoulder cable runs flat beside the arm. The elbow cable runs from its drum as far out as the drum is, and
        // from the sheath's stop as far out as the bar's fork, round the elbow's sector.
        const bar = part('upper-bar').path!;
        if (run.cable === 'shoulder-cable') for (const point of line) expect(point[1]).toBeCloseTo(line[0]![1], 6);
        else {
          expect(line[0]![1]).toBeCloseTo(part('elbow-drum').at![1], 6);
          expect(line.at(-1)![1]).toBeCloseTo(bar.at(-1)![1], 6);
        }
        // It bends round a pulley and never cuts through one: no place on it is nearer a pulley's middle than its rim.
        for (const name of run.round) {
          const pulley = part(name), radius = DIAMETERS[name] / 2;
          for (let i = 1; i < line.length; i++) {
            for (let k = 0; k <= 8; k++) {
              const point: Vec = [line[i - 1]![0] + (line[i]![0] - line[i - 1]![0]) * k / 8, 0, line[i - 1]![2] + (line[i]![2] - line[i - 1]![2]) * k / 8];
              expect(acrossAndUp(point, pulley.at!), `${run.cable} at ${name}`).toBeGreaterThan(radius - 0.6);
            }
          }
        }
      }
    });
  }

  it('routes the cables again when the arm moves: the elbow cable is a different line with the elbow bent', () => {
    const level = wornFor('arm-12', 'left').part('elbow-cable').path!, bent = wornFor('arm-12', 'left', POSES[1]).part('elbow-cable').path!;
    // Its end is tied on the elbow's sector 53 mm from the hinge, 30° below the forearm, so bending the elbow 60° lifts it
    // 53 mm.
    expect(bent.at(-1)![2] - level.at(-1)![2]).toBeGreaterThan(50);
  });

  for (const { id, side } of ARMS) {
    it(`runs ${id}'s power cable from the battery by the controller to both motors`, () => {
      const { part } = wornFor(id, side), cable = partCorners(part('power-cable'));
      const reaches = (name: string) => { const corners = partCorners(part(name)); return Math.min(...cable.map(point => Math.min(...corners.map(corner => Math.hypot(point[0] - corner[0], point[1] - corner[1], point[2] - corner[2]))))); };
      for (const name of ['battery', 'controller', 'elbow-motor', 'shoulder-motor']) expect(reaches(name), name).toBeLessThan(25);
    });
  }
});

describe('the worn picture against the layout the figures are worked from', () => {
  for (const { id, side } of ARMS) {
    it(`stands ${id}'s pulleys, drums, sheath and hinge at the layout's own places, each cable's in its own plane beside the arm`, () => {
      const { part, layout, ids } = wornFor(id, side), out = outOf(side);
      // The shoulder cable's drum and pulleys in one plane; the elbow cable's drum and sheath end as far out as the upper
      // bar's line at the shoulder's level, and its sheath stop, sector and the elbow's hinge as far out as the bar's fork.
      const planes = [
        [['shoulder-drum', ids.shoulderDrum], ['guide-pulley', ids.guide], ['shoulder-pulley', ids.shoulder]],
        [['elbow-drum', ids.elbowDrum], ['sheath-end', ids.hinge]],
        [['sheath-stop', ids.sheathStop!], ['elbow-pulley', ids.elbow], ['elbow-hinge', ids.elbow]],
      ] as const;
      const beside = planes.map(pairs => pairs.map(([name, pointId]) => {
        const at = part(name).at!, own = pointOf(layout, pointId)!.atMm;
        expect(at[0], name).toBe(own[0]);
        expect(at[2], name).toBe(own[2]);
        return (at[1] - own[1]) * out;
      }));
      for (const plane of beside) for (const distance of plane) expect(distance).toBeCloseTo(plane[0]!, 9);
      // The bar is straight from its carriage to the sheath's stop: carried on up the arm, its line is at the shoulder's
      // level where the two are as far apart along the arm as the carriage is from the shoulder.
      const bar = part('upper-bar').path!, shoulder = pointOf(layout, ids.shoulder)!.atMm, elbow = pointOf(layout, ids.elbow)!.atMm;
      const armLength = Math.hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1], elbow[2] - shoulder[2]);
      const arm: Vec = [(elbow[0] - shoulder[0]) / armLength, (elbow[1] - shoulder[1]) / armLength, (elbow[2] - shoulder[2]) / armLength];
      const [carriageAlong, stopAlong] = [about(bar[0]!, shoulder, arm).along, about(bar[1]!, shoulder, arm).along];
      const atShoulder = bar[0]![1] - (bar[1]![1] - bar[0]![1]) * carriageAlong / (stopAlong - carriageAlong);
      expect(beside[1]![0]).toBeCloseTo((atShoulder - shoulder[1]) * out, 6);
      expect(beside[2]![0]).toBeCloseTo((bar.at(-1)![1] - shoulder[1]) * out, 9);
    });

    it(`draws ${id}'s pulleys and drums as big across as the layout has them`, () => {
      const { part } = wornFor(id, side), out = outOf(side);
      for (const [name, diameterMm] of Object.entries(DIAMETERS)) {
        const wheel = part(name), rim = Math.max(...cornersOf(wheel.shapes[0]!.mesh).map(corner => about(corner, wheel.at!, [0, out, 0]).radius));
        expect(rim * 2, name).toBeCloseTo(diameterMm, 6);
      }
    });

    it(`draws as many motors as ${id}'s layout mounts, each at its own cable's drum`, () => {
      const { part, parts, machine } = wornFor(id, side), out = outOf(side);
      expect(machine.instances.length).toBe(2);
      expect(parts.filter(item => item.id.endsWith('-motor')).length).toBe(2);
      for (const joint of ['elbow', 'shoulder'] as const) {
        const motor = part(`${joint}-motor`), drum = part(`${joint}-drum`);
        expect(motor.at).toEqual(drum.at);
        // Its body is about the drum's own line, not at the joint the layout mounts it on.
        const body = cornersOf(motor.shapes[0]!.mesh), middle = body.reduce((sum, corner) => [sum[0] + corner[0] / body.length, sum[1] + corner[1] / body.length, sum[2] + corner[2] / body.length] as const, [0, 0, 0] as Vec);
        expect(about(middle, drum.at!, [0, out, 0]).radius).toBeLessThan(0.5);
      }
    });

    for (const pose of POSES) {
      it(`keeps ${id}'s cables as long as the layout routes them, arm ${pose.name}`, () => {
        const { part, layout, ids } = wornFor(id, side, pose);
        for (const [name, cableId] of [['elbow-cable', ids.elbowCable], ['shoulder-cable', ids.shoulderCable]] as const) {
          const routed = cablePath(routeCable(layout, layout.cables.find(cable => cable.id === cableId)!)).map(point => [point.x, point.y, point.z] as const);
          // Measured across and up, the plane the layout is drawn in: the elbow cable leans in along the upper bar beside it.
          const flat = (line: readonly (readonly [number, number, number])[]) => line.map(point => [point[0], 0, point[2]] as const);
          expect(lengthOfLine(flat(part(name).path!)), name).toBeCloseTo(lengthOfLine(flat(routed)), 6);
        }
      });
    }

    it(`turns ${id}'s shoulder about three axes: across the shoulders, square to that and to the upper arm, and about the upper arm's line`, () => {
      const { part, layout, ids } = wornFor(id, side), shoulder = pointOf(layout, ids.shoulder)!.atMm, elbow = pointOf(layout, ids.elbow)!.atMm;
      // Each bearing's axis is the way its label faces. The flexion bearing's axis goes across the shoulders, the abduction bearing's square to it and to the upper arm.
      const across = part('flexion-bearing').label.facing!, out = part('abduction-bearing').label.facing!, armLength = Math.hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1], elbow[2] - shoulder[2]);
      const arm: Vec = [(elbow[0] - shoulder[0]) / armLength, (elbow[1] - shoulder[1]) / armLength, (elbow[2] - shoulder[2]) / armLength];
      expect(Math.abs(across[1])).toBeCloseTo(1, 9);
      expect(out[0] * across[0] + out[1] * across[1] + out[2] * across[2]).toBeCloseTo(0, 9);
      expect(out[0] * arm[0] + out[1] * arm[1] + out[2] * arm[2]).toBeCloseTo(0, 6);
      // The ring bearing's rail is an arc of one circle about the upper arm's line, the carriage on it.
      const rail = part('shoulder-joint'), carriage = about(rail.at!, shoulder, arm);
      for (const point of rail.path!) {
        const on = about(point, shoulder, arm);
        expect(on.along).toBeCloseTo(carriage.along, 6);
        expect(on.radius).toBeCloseTo(carriage.radius, 6);
      }
    });

    it(`hangs ${id}'s ring bearing's rail from the abduction link over it, with nothing of the link round outside the rail, and ends the upper bar under it but for the sheath's entry tube`, () => {
      const { part, layout, ids } = wornFor(id, side), shoulder = pointOf(layout, ids.shoulder)!.atMm, elbow = pointOf(layout, ids.elbow)!.atMm;
      const armLength = Math.hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1], elbow[2] - shoulder[2]);
      const arm: Vec = [(elbow[0] - shoulder[0]) / armLength, (elbow[1] - shoulder[1]) / armLength, (elbow[2] - shoulder[2]) / armLength];
      const { railTubeMm, linkTubeMm } = WORN.shoulder, rail = part('shoulder-joint').path!.map(point => about(point, shoulder, arm)), railAt = rail[0]!;
      // The link's arc is over the rail: as far from the arm's line, and its tube lying on the rail's toward the shoulder.
      const link = part('abduction-link'), arc = link.path!;
      for (const point of arc) {
        const at = about(point, shoulder, arm);
        expect(at.radius).toBeCloseTo(railAt.radius, 6);
        expect(at.along).toBeCloseTo(railAt.along - (railTubeMm + linkTubeMm) / 2, 6);
      }
      // It starts over the rail's back end and ends toward the arm's front, where the abduction bearing is. The rail's front
      // end stands on past it, as far as the arm turns further washing under the other arm.
      const apart = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), railPath = part('shoulder-joint').path!;
      const outOf = (point: Vec): Vec => {
        const off: Vec = [point[0] - shoulder[0], point[1] - shoulder[1], point[2] - shoulder[2]], along = off[0] * arm[0] + off[1] * arm[1] + off[2] * arm[2];
        const out: Vec = [off[0] - along * arm[0], off[1] - along * arm[1], off[2] - along * arm[2]], length = Math.hypot(out[0], out[1], out[2]);
        return [out[0] / length, out[1] / length, out[2] / length];
      };
      const turnedDeg = (a: Vec, b: Vec) => { const [p, q] = [outOf(a), outOf(b)]; return Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])) * 180 / Math.PI; };
      expect(apart(arc[0]!, railPath[0]!)).toBeCloseTo((railTubeMm + linkTubeMm) / 2, 6);
      expect(turnedDeg(arc.at(-1)!, part('abduction-bearing').at!)).toBeLessThan(1e-4);
      expect(turnedDeg(arc.at(-1)!, railPath.at(-1)!)).toBeGreaterThan(6);
      // Nothing of the link is down the arm past the rail's near side, so none of it is round the rail or beyond it.
      for (const corner of partCorners(link)) expect(about(corner, shoulder, arm).along).toBeLessThan(railAt.along - railTubeMm / 2 + 1e-6);
      // The bar is a straight tube from its carriage to the sheath's stop. Its carriage runs on the rail, so the rail is no
      // nearer the arm's line than the bar. Between the rail and the shoulder, where the link is, the bar has only the
      // sheath's entry tube, which turns with the arm inside the link and the rail, clear of both.
      const [barTop, stop] = part('upper-bar').path!, barAt = (alongMm: number) => {
        const a = about(barTop!, shoulder, arm), b = about(stop!, shoulder, arm);
        return a.radius + (b.radius - a.radius) * (alongMm - a.along) / (b.along - a.along);
      };
      for (const at of rail) expect(at.radius - barAt(at.along)).toBeGreaterThan(-1e-6);
      const pastTheRail = partCorners(part('upper-bar')).map(corner => about(corner, shoulder, arm)).filter(at => at.along < railAt.along - railTubeMm / 2);
      expect(pastTheRail.length).toBeGreaterThan(0);
      for (const at of pastTheRail) expect(railAt.radius - railTubeMm / 2 - at.radius).toBeGreaterThan(WORN.clearMm - 1e-6);
      // The elbow cable's sheath comes straight down that tube from the shoulder's level into the bar's top: there it is
      // inside the bore the bar's wall leaves.
      const [, crossing, entry] = part('elbow-sheath').path!.map(point => about(point, shoulder, arm)), top = about(barTop!, shoulder, arm);
      expect(crossing!.along).toBeCloseTo(0, 6);
      expect(entry!.along).toBeCloseTo(top.along, 6);
      expect(entry!.radius).toBeCloseTo(crossing!.radius, 6);
      for (const corner of cornersOf(part('upper-bar').shapes[0]!.mesh)) {
        const at = about(corner, shoulder, arm);
        expect(at.along).toBeGreaterThan(-1e-6);
        expect(at.along).toBeLessThan(top.along + 1e-6);
      }
      const tube = standInOf(layout, ids.upperLink), hollow = tube && isLink(tube) ? tube.shape.hollow! : TUBES.upper;
      expect(Math.abs(entry!.radius - top.radius)).toBeLessThanOrEqual(hollow.outerMm / 2 - hollow.wallMm - WORN.sheathMm / 2 + 1e-6);
    });

    it(`draws ${id}'s shoulder sector wherever its cable lies on it in the activities, and nothing at the shoulder down the arm where its cuff starts`, () => {
      const { part, layout, ids, wearer } = wornFor(id, side), shoulder = pointOf(layout, ids.shoulder)!.atMm;
      const cable = layout.cables.find(item => item.id === ids.shoulderCable)!, design = wearer.posed.joints.arms[side].flexionDeg;
      // Angles about the shoulder in the plane the layout is drawn in, forward along the arm's line toward up, counted on
      // from the tie, so the sector is the stretch between its first and last corner on the rim.
      const angleOf = (point: Vec) => Math.atan2(point[2] - shoulder[2], point[0] - shoulder[0]) * 180 / Math.PI;
      const tieDeg = angleOf(pointOf(layout, ids.sectorEnd!)!.atMm), fromTie = (deg: number) => (deg - tieDeg + 370) % 360 - 10;
      const rim = cornersOf(part('shoulder-pulley').shapes[0]!.mesh).filter(corner => acrossAndUp(corner, shoulder) > DIAMETERS['shoulder-pulley'] / 2 - 1).map(corner => fromTie(angleOf(corner)));
      const [first, last] = [Math.min(...rim), Math.max(...rim)];
      expect(last - first).toBeLessThan(270);
      // The sector turns with the arm's flexion, the guide pulley stays on the back frame: in each activity's pose, where the
      // layout's own route lays the cable on the sector's rim, turned back with the sector, is on the drawn sector.
      let laid = 0;
      for (const deg of activitiesFor(side).flatMap(activity => activity.frames.map(frame => frame.arm.flexionDeg))) {
        const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, -1, 0), (deg - design) * Math.PI / 180);
        const bend = routeCable(layout, cable, { origin: new Vector3(...shoulder), rotation, carried: new Set([ids.sectorEnd!]) }).bends.find(item => item.pointId === ids.shoulder);
        if (!bend) continue;
        laid++;
        const leaves = bend.from.clone().sub(bend.center).applyAxisAngle(bend.axis, bend.side * bend.wrapRad).add(bend.center);
        for (const on of [bend.from, leaves]) {
          const onSector = fromTie(angleOf([on.x, on.y, on.z]) - (deg - design));
          expect(onSector, `${deg}°`).toBeGreaterThanOrEqual(first - 1e-6);
          expect(onSector, `${deg}°`).toBeLessThanOrEqual(last + 1e-6);
        }
      }
      expect(laid).toBeGreaterThan(0);
      // The sector, its tie and its cable, the ring bearing's rail and the abduction link over it end before the upper
      // arm's cuff, where a coat sleeve goes round the arm.
      const joints = armJoints(wearer.posed, side), length = Math.hypot(joints.elbow[0] - joints.shoulder[0], joints.elbow[1] - joints.shoulder[1], joints.elbow[2] - joints.shoulder[2]);
      const armward: Vec = [(joints.elbow[0] - joints.shoulder[0]) / length, (joints.elbow[1] - joints.shoulder[1]) / length, (joints.elbow[2] - joints.shoulder[2]) / length];
      for (const name of ['shoulder-pulley', 'shoulder-cable', 'shoulder-joint', 'abduction-link']) {
        expect(Math.max(...partCorners(part(name)).map(corner => about(corner, joints.shoulder, armward).along)), name).toBeLessThan(length - UPPER_CUFF[1]);
      }
    });

    it(`draws ${id}'s cuffs at the standard's places along the arm, as long, with its wall`, () => {
      const { part, wearer } = wornFor(id, side);
      const fore = facesOf(part('forearm-cuff')), toArm = wearer.armFrame!.clone().invert(), along = fore.inner.map(corner => new Vector3(...corner).applyMatrix4(toArm).x);
      expect(Math.min(...along)).toBeCloseTo(FOREARM_CUFF[id]![0], 3);
      expect(Math.max(...along)).toBeCloseTo(FOREARM_CUFF[id]![1], 3);
      fore.inner.forEach((corner, i) => expect(Math.hypot(corner[0] - fore.outer[i]![0], corner[1] - fore.outer[i]![1], corner[2] - fore.outer[i]![2])).toBeCloseTo(WALL_MM, 2));
      const joints = armJoints(wearer.posed, side), length = Math.hypot(joints.shoulder[0] - joints.elbow[0], joints.shoulder[1] - joints.elbow[1], joints.shoulder[2] - joints.elbow[2]);
      const axis: Vec = [(joints.shoulder[0] - joints.elbow[0]) / length, (joints.shoulder[1] - joints.elbow[1]) / length, (joints.shoulder[2] - joints.elbow[2]) / length];
      const upper = facesOf(part('upper-cuff')), fromElbow = upper.inner.map(corner => about(corner, joints.elbow, axis).along);
      expect(Math.min(...fromElbow)).toBeCloseTo(UPPER_CUFF[0], 3);
      expect(Math.max(...fromElbow)).toBeCloseTo(UPPER_CUFF[1], 3);
      upper.inner.forEach((corner, i) => expect(Math.hypot(corner[0] - upper.outer[i]![0], corner[1] - upper.outer[i]![1], corner[2] - upper.outer[i]![2])).toBeCloseTo(WALL_MM, 2));
    });

    it(`holds ${id}'s forearm bar on the forearm cuff through ring bearing races on its outer side, at a quarter and three quarters of it`, () => {
      const { part, wearer, layout, ids } = wornFor(id, side), ring = part('forearm-ring'), toArm = wearer.armFrame!.clone().invert();
      // The races turn about the cuff's own middle line. On arm 01's short forearm the bracket from the race nearer the
      // elbow would be under the elbow guard's upper arm plate, so that race stands nearer the wrist, its bracket just past
      // the plate's reach; on the others both races stand where they were.
      const axis = ring.path!.map(point => new Vector3(...point).applyMatrix4(toArm));
      if (id !== 'arm-01') expect(axis.map(point => point.x)).toEqual(RACES[id]!.map(mm => expect.closeTo(mm, 3)));
      else {
        expect(axis[0]!.x).toBeCloseTo(RACES[id]![0], 3);
        expect(axis[1]!.x).toBeLessThan(RACES[id]![1]);
        const elbow = pointOf(layout, ids.elbow)!.atMm, bracket = cornersOf(ring.shapes.at(-1)!.mesh);
        const nearest = Math.min(...bracket.map(corner => acrossAndUp(corner, elbow)));
        expect(nearest).toBeGreaterThanOrEqual(ELBOW_GUARD.reachMm + WORN.clearMm - 1e-6);
        expect(nearest).toBeLessThan(ELBOW_GUARD.reachMm + WORN.clearMm + 1);
      }
      for (const point of axis) { expect(point.y).toBeCloseTo(0, 3); expect(point.z).toBeCloseTo(AXIS_HEIGHT_MM, 3); }
      // Nothing of it is on the inner side of that line, toward the body.
      for (const corner of partCorners(ring)) expect((corner[1] - ring.path![0]![1]) * outOf(side)).toBeGreaterThan(0);
    });

    it(`leaves ${id}'s palm hook exactly where the layout has it, listed as left there and judged by no check`, () => {
      const { part, parts, layout, ids } = wornFor(id, side), hook = part('palm-hook');
      expect(hook.at).toEqual(pointOf(layout, ids.hook)!.atMm);
      expect(hook.leftAsIs).toMatch(/left where the layout has it/);
      expect(parts.filter(item => item.leftAsIs).map(item => item.id)).toEqual(['palm-hook']);
    });
  }

  it('leaves the design it reads exactly as it was', () => {
    const level = wornFor('arm-12', 'left'), before = JSON.stringify(level.machine);
    wornArm({ machine: level.machine, ids: level.ids, design: level.design, wearer: level.wearer, surface: level.surface });
    expect(JSON.stringify(level.machine)).toBe(before);
  });
});

describe('the elbow guard over the hinge', () => {
  const SIX = [...ARMS, { id: 'arm-03', side: 'right' }, { id: 'arm-22', side: 'right' }] as const;
  /** Where the bars, bent fully, are a finger's 25 mm apart, mm from the hinge: past it a finger is not crushed. */
  const trapMm = hingeGap(TUBES.upper.outerMm, TUBES.fore.outerMm).toMm;
  const BENDS = [10, 45, 90, 120, 150];
  /** Whether a point in a plane lies inside any of a mesh's triangles drawn flat in it. */
  const insideAny = (flat: readonly (readonly [number, number])[], indices: readonly number[], p: readonly [number, number]) => {
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [flat[indices[t]!]!, flat[indices[t + 1]!]!, flat[indices[t + 2]!]!];
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(d) < 1e-9) continue;
      const s = ((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])) / d, u = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d;
      if (s >= -1e-9 && u >= -1e-9 && s + u <= 1 + 1e-9) return true;
    }
    return false;
  };

  const keptBends = new Map<string, ReturnType<typeof bendsOf>>();
  /** The device carried with the person standing, the arm hanging, the elbow bent each of `BENDS`; and, at each, where a
   * point lies in the plane the elbow turns in, through the pin, with `e1` along the upper bar toward the shoulder, how
   * far out along the pin it is, and the forearm bar's angle from the upper bar in that plane. */
  function bendsOf(id: string, side: BodySide) {
    const { parts, wearer } = wornFor(id, side);
    const prep = prepareEveryday({ skin, wearer, parts, linerMm: LINER_MM, carriedKg: 0 }), bend = prep.activities.find(activity => activity.id === 'bend')!;
    return BENDS.map(deg => {
      const pose = poseOf(prep, bend, 0.5, bentTo(prep, deg)), at = (partId: string) => pose.parts.find(part => part.id === partId)!;
      const turned = new Vector3(0, outOf(side), 0).transformDirection(pose.carry.upper), axis: Vec = [turned.x, turned.y, turned.z];
      const pin = at('elbow-hinge').at!, [top, stop] = at('upper-bar').path!, [foreFrom, foreTo] = at('forearm-bar').path!;
      const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const flatten = (way: Vec) => { const off = dot(way, axis), v: Vec = [way[0] - off * axis[0], way[1] - off * axis[1], way[2] - off * axis[2]], n = Math.hypot(...v); return [v[0] / n, v[1] / n, v[2] / n] as Vec; };
      const e1 = flatten([top![0] - stop![0], top![1] - stop![1], top![2] - stop![2]]);
      const e2: Vec = [axis[1] * e1[2] - axis[2] * e1[1], axis[2] * e1[0] - axis[0] * e1[2], axis[0] * e1[1] - axis[1] * e1[0]];
      const inPlane = (point: Vec): [number, number] => { const off: Vec = [point[0] - pin[0], point[1] - pin[1], point[2] - pin[2]]; return [dot(off, e1), dot(off, e2)]; };
      const out = (point: Vec) => dot([point[0] - pin[0], point[1] - pin[1], point[2] - pin[2]], axis);
      const fore = flatten([foreTo![0] - foreFrom![0], foreTo![1] - foreFrom![1], foreTo![2] - foreFrom![2]]), between = Math.atan2(dot(fore, e2), dot(fore, e1));
      return { deg, pose, at, inPlane, out, between };
    });
  }
  const bendsFor = (id: string, side: BodySide) => { if (!keptBends.has(id)) keptBends.set(id, bendsOf(id, side)); return keptBends.get(id)!; };
  /** A drawn round piece about the pin's line: its middle in the elbow's plane, its radius, and where it starts and ends
   * out along the pin. */
  const roundOf = (mesh: WornMesh, inPlane: (point: Vec) => [number, number], out: (point: Vec) => number) => {
    const corners = cornersOf(mesh), flat = corners.map(inPlane), outs = corners.map(out);
    const middle: [number, number] = [flat.reduce((sum, p) => sum + p[0], 0) / flat.length, flat.reduce((sum, p) => sum + p[1], 0) / flat.length];
    return { middle, radius: Math.max(...flat.map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1]))), inner: Math.min(...outs), outer: Math.max(...outs) };
  };
  /** Places round the rim of a round piece, in the elbow's plane. */
  const rimOf = ({ middle, radius }: { middle: [number, number]; radius: number }) =>
    Array.from({ length: 16 }, (_, k): [number, number] => [middle[0] + radius * Math.cos(k * Math.PI / 8), middle[1] + radius * Math.sin(k * Math.PI / 8)]);
  const FIXINGS = ['upper-guard-fixing', 'forearm-guard-fixing'];

  for (const { id, side } of SIX) {
    it(`fills the angle between ${id}'s bars from 10 mm out from the hinge to where they close on a finger, bent 10° to 150°, and nothing but the hinge comes between its plates`, () => {
      for (const { deg, pose, at, inPlane, out, between } of bendsFor(id, side)) {
        const plates = ['upper-guard', 'forearm-guard'].map(partId => { const mesh = at(partId).shapes[0]!.mesh, corners = cornersOf(mesh); return { mesh, corners, flat: corners.map(inPlane) }; });
        // Every place between the two bars' lines, out to the finger's gap, is behind one plate or the other.
        for (let k = 0; k <= 24; k++) for (let mm = 10; mm <= trapMm; mm += 3) {
          const turn = between * k / 24, p: [number, number] = [mm * Math.cos(turn), mm * Math.sin(turn)];
          expect(plates.some(plate => insideAny(plate.flat, plate.mesh.indices, p)), `${deg}° bend, ${mm} mm out at ${(turn * 180 / Math.PI).toFixed(0)}°`).toBe(true);
        }
        // The forearm's plate stands out beyond the upper arm's, closer to it than a fingertip.
        const [upperPlate, forePlate] = plates.map(plate => ({ inner: Math.min(...plate.corners.map(out)), outer: Math.max(...plate.corners.map(out)) }));
        expect(forePlate!.inner - upperPlate!.outer).toBeGreaterThan(0);
        expect(forePlate!.inner - upperPlate!.outer).toBeLessThanOrEqual(DAY.fingertipMm);
        // Within the plates' reach of the pin, all else stands in from the upper arm's plate, and the forearm bar out beyond
        // the forearm's; the hinge's pin goes through both, and what holds each plate is the next test's.
        for (const part of pose.parts) {
          if (['upper-guard', 'forearm-guard', 'elbow-hinge', ...FIXINGS].includes(part.id)) continue;
          for (const corner of partCorners(part)) {
            const [x, y] = inPlane(corner);
            if (Math.hypot(x, y) > ELBOW_GUARD.reachMm) continue;
            if (part.id === 'forearm-bar') expect(out(corner), `${part.id}, ${deg}° bend`).toBeGreaterThanOrEqual(forePlate!.outer - 1e-6);
            else expect(out(corner), `${part.id}, ${deg}° bend`).toBeLessThanOrEqual(upperPlate!.inner + 1e-6);
          }
        }
      }
    });

    // Intent (the task to draw what holds each guard plate to its bar on the hinge pin): each plate is held by two things,
    // so it turns with its own bar: the upper arm's by a sleeve on the pin and a screw into a pillar on the fork's outer
    // cheek, the forearm's by a screw into the forearm bar's hinge boss, on a shim where the boss stands off it; what
    // fills each space along the pin closes it, each screw's head is flush with its plate's face toward the other plate
    // and its end inside what it is screwed into, the pillar's stud ends at the cheek's inner face, so nothing comes through
    // into the elbow's sector, nothing else of the device passes through them, and no sleeve, pillar or shim is longer than
    // the mass budget counts.
    it(`holds each of ${id}'s guard plates to its own bar on the hinge pin, bent 10° to 150°`, () => {
      const along: Record<'upper' | 'fore', number[]> = { upper: [], fore: [] };
      for (const { deg, pose, at, inPlane, out, between } of bendsFor(id, side)) {
        const rounds = (partId: string) => at(partId).shapes.map(shape => roundOf(shape.mesh, inPlane, out));
        // The forearm turns with the body's elbow, whose middle is half a millimetre off the hinge's pin, so what turns with
        // the forearm is found about the forearm bar's own end at the hinge, and what turns with the upper arm about the pin.
        const hub = inPlane(at('forearm-bar').path![0]!);
        const centred = (on: readonly [number, number]) => (round: ReturnType<typeof roundOf>) => Math.hypot(round.middle[0] - on[0], round.middle[1] - on[1]) < 0.01;
        const onPin = centred([0, 0]), onHub = centred(hub);
        const extent = (partId: string) => { const outs = partCorners(at(partId)).map(out); return { inner: Math.min(...outs), outer: Math.max(...outs) }; };
        const flat = (partId: string) => { const mesh = at(partId).shapes[0]!.mesh; return { flat: cornersOf(mesh).map(inPlane), indices: mesh.indices }; };
        const covers = (on: ReturnType<typeof flat>, round: ReturnType<typeof roundOf>) => rimOf(round).every(p => insideAny(on.flat, on.indices, p));
        const upperPlate = extent('upper-guard'), forePlate = extent('forearm-guard');
        // The fork's outer cheek: of the upper bar's pieces at the pin, the one standing furthest out.
        const cheek = at('upper-bar').shapes.map(shape => shape.mesh).filter(mesh => cornersOf(mesh).some(corner => Math.hypot(...inPlane(corner)) < 20))
          .map(mesh => ({ flat: cornersOf(mesh).map(inPlane), indices: mesh.indices, inner: Math.min(...cornersOf(mesh).map(out)), outer: Math.max(...cornersOf(mesh).map(out)) }))
          .sort((a, b) => b.outer - a.outer)[0]!;
        const [pin, boss] = rounds('elbow-hinge').sort((a, b) => a.radius - b.radius);
        const upper = rounds('upper-guard-fixing'), fore = rounds('forearm-guard-fixing');
        const sleeve = upper.find(onPin)!, [stud, pillar, upperHead] = upper.filter(round => !onPin(round)).sort((a, b) => a.outer - b.outer);
        const shim = fore.find(onHub), foreHead = fore.find(round => !onHub(round))!;
        const label = `${deg}° bend`;

        // Out along the pin: the cheek with the pillar's stud in it, the sleeve and the pillar beside it, the upper arm's
        // plate, the gap, the forearm's plate, the shim if there is one, the boss.
        for (const stand of [sleeve, pillar!]) {
          expect(stand.inner, label).toBeCloseTo(cheek.outer, 4);
          expect(stand.outer, label).toBeCloseTo(upperPlate.inner, 4);
          expect(stand.outer - stand.inner, label).toBeGreaterThanOrEqual(GUARD_FIXING.leastStandMm);
          expect(stand.outer - stand.inner, label).toBeLessThanOrEqual(GUARD_FIXING.mostStandMm);
        }
        expect(stud!.outer, label).toBeCloseTo(cheek.outer, 4);
        expect(stud!.inner, label).toBeGreaterThan(cheek.inner - 1e-6);
        expect(Math.hypot(stud!.middle[0] - pillar!.middle[0], stud!.middle[1] - pillar!.middle[1]), label).toBeLessThan(1e-4);
        expect(stud!.radius, label).toBeLessThan(pillar!.radius);
        expect(covers(cheek, stud!), label).toBe(true);
        if (shim) {
          expect(shim.inner, label).toBeCloseTo(forePlate.outer, 4);
          expect(shim.outer, label).toBeCloseTo(boss!.inner, 4);
          expect(shim.outer - shim.inner, label).toBeLessThanOrEqual(GUARD_FIXING.mostShimMm);
          expect(shim.radius, label).toBeGreaterThan(pin!.radius);
        } else expect(boss!.inner, label).toBeCloseTo(forePlate.outer, 4);
        expect(sleeve.radius, label).toBeGreaterThan(pin!.radius);
        // Each head is flush with its plate's face toward the other plate, and sunk into what that plate stands on.
        expect(upperHead!.outer, label).toBeCloseTo(upperPlate.outer, 4);
        expect(upperHead!.inner, label).toBeGreaterThanOrEqual(cheek.outer);
        expect(foreHead.inner, label).toBeCloseTo(forePlate.inner, 4);
        expect(foreHead.outer, label).toBeLessThanOrEqual(boss!.outer);
        for (const piece of [...upper, ...fore]) expect(piece.outer <= upperPlate.outer + 1e-6 || piece.inner >= forePlate.inner - 1e-6, label).toBe(true);

        // The upper arm's screw is on its bar's line, through the plate into the pillar, which stands on the cheek clear of the sleeve;
        // the forearm's on the forearm bar's line, through the plate into the boss, clear of the pin.
        expect(upperHead!.middle[1], label).toBeCloseTo(0, 4);
        expect(Math.hypot(pillar!.middle[0] - upperHead!.middle[0], pillar!.middle[1] - upperHead!.middle[1]), label).toBeLessThan(1e-4);
        expect(upperHead!.middle[0] - pillar!.radius, label).toBeGreaterThan(sleeve.radius);
        expect(covers(cheek, pillar!) && covers(flat('upper-guard'), upperHead!), label).toBe(true);
        const foreAt = Math.hypot(foreHead.middle[0] - hub[0], foreHead.middle[1] - hub[1]);
        expect(Math.atan2(foreHead.middle[1] - hub[1], foreHead.middle[0] - hub[0]), label).toBeCloseTo(between, 4);
        expect(foreAt - foreHead.radius, label).toBeGreaterThan(pin!.radius);
        expect(foreAt + foreHead.radius, label).toBeLessThanOrEqual(boss!.radius);
        expect(covers(flat('forearm-guard'), foreHead), label).toBe(true);
        // Each screw, its length taken from the top of its head, ends inside what it is screwed into: the upper one in the
        // pillar, short of the cheek and the elbow's sector turning inside the fork; the forearm's in the boss.
        const reach = (itemId: string) => screwOfItemId(itemId)!.lengthMm;
        expect(upperPlate.outer - reach(GUARD_FIXING.screws.upper), label).toBeGreaterThan(pillar!.inner);
        expect(forePlate.inner + reach(GUARD_FIXING.screws.fore), label).toBeGreaterThan(boss!.inner);
        expect(forePlate.inner + reach(GUARD_FIXING.screws.fore), label).toBeLessThan(boss!.outer);
        along.upper.push(upperHead!.middle[0]);
        along.fore.push(foreAt);

        // Nothing else of the device comes inside them.
        for (const part of pose.parts) {
          if (['upper-guard', 'forearm-guard', 'elbow-hinge', ...FIXINGS].includes(part.id)) continue;
          for (const corner of partCorners(part)) {
            const [x, y] = inPlane(corner), o = out(corner);
            for (const piece of [...upper, ...fore]) {
              const inside = Math.hypot(x - piece.middle[0], y - piece.middle[1]) < piece.radius - 1e-6 && o > piece.inner + 1e-6 && o < piece.outer - 1e-6;
              expect(inside, `${part.id} inside a fixing, ${label}`).toBe(false);
            }
          }
        }
      }
      // Each screw keeps its place along its own bar as the elbow bends, so each plate turns with its bar.
      for (const places of [along.upper, along.fore]) for (const place of places) expect(place).toBeCloseTo(places[0]!, 4);
    });
  }

  // Intent (the task to draw what holds each guard plate to its bar): the machine's mass counts the plates and what holds
  // them. Aluminium at 2700 kg/m³: the two 1.5 mm plates, each a quarter of a disc 100 mm out from the pin and a 100 by
  // 14.5 mm strip, 2 × (7854 + 1450) × 1.5 = 27,912 mm³; a 16 mm sleeve on the 12 mm pin and a 7 mm pillar counted solid,
  // each 15 mm long, (88.0 + 38.5) × 15 = 1,897 mm³; a 28 mm shim on the pin, 2 mm thick, 1,005 mm³; and the two stainless
  // screws, the parts library's 0.51 g for the M3 6 mm one and 0.62 g for the M3 8 mm one.
  it('counts the guard plates and what holds them in the machine’s mass', () => {
    const { machine, ids } = wornFor('arm-12', 'left');
    expect(standInOf(layoutOf(machine), ids.elbowGuardBox!)!.massKg).toBeCloseTo((27_912 + 1_897 + 1_005) * 2700e-9 + (0.51 + 0.62) / 1000, 4);
  });
});

describe('the shoulder release on the back frame', () => {
  /** Seen along the shoulders' line, where the points stand, x and z, as the corners of the outline round them in turn. */
  const outline = (points: readonly Vec[]): [number, number][] => {
    const flat = points.map((point): [number, number] => [point[0], point[2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list: [number, number][]) => {
      const kept: [number, number][] = [];
      for (const point of list) { while (kept.length >= 2 && turn(kept.at(-2)!, kept.at(-1)!, point) <= 1e-9) kept.pop(); kept.push(point); }
      return kept.slice(0, -1);
    };
    return [...half(flat), ...half([...flat].reverse())];
  };
  /** How far a place, seen along the shoulders' line, is from an outline going round anticlockwise: none inside it. */
  const fromOutline = (corners: readonly [number, number][], [x, z]: [number, number]) => {
    let inside = true, nearest = Infinity;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length]!, edge = [b[0] - a[0], b[1] - a[1]], to = [x - a[0], z - a[1]];
      if (edge[0] * to[1] - edge[1] * to[0] < 0) inside = false;
      const share = Math.max(0, Math.min(1, (to[0] * edge[0] + to[1] * edge[1]) / (edge[0] ** 2 + edge[1] ** 2)));
      nearest = Math.min(nearest, Math.hypot(to[0] - share * edge[0], to[1] - share * edge[1]));
    });
    return inside ? 0 : nearest;
  };
  /** The shoulder cable is drawn as a tube 4 mm across. */
  const CABLE_MM = 4;

  for (const { id, side } of ARMS) {
    it(`puts ${id}'s shoulder release on the frame's arm to the flexion bearing, clear of where the shoulder's sector turns and of its cable`, () => {
      const { part, layout, ids } = wornFor(id, side), shoulder = pointOf(layout, ids.shoulder)!.atMm;
      const release = part('shoulder-release'), handle = outline(partCorners(release));
      // On the outside of the frame's tube from the flexion bearing to the nearest point of the mast: the tube's half and
      // the handle's half thickness out from its line.
      const bearing = part('flexion-bearing').at!, [top, bottom] = part('back-frame').path! as [Vec, Vec];
      const nearest = (from: Vec, a: Vec, b: Vec): Vec => {
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], share = Math.max(0, Math.min(1, ((from[0] - a[0]) * ab[0] + (from[1] - a[1]) * ab[1] + (from[2] - a[2]) * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
        return [a[0] + share * ab[0], a[1] + share * ab[1], a[2] + share * ab[2]];
      };
      const onArm = nearest(release.at!, bearing, nearest(bearing, top, bottom));
      expect(Math.hypot(release.at![0] - onArm[0], release.at![1] - onArm[1], release.at![2] - onArm[2])).toBeCloseTo(WORN.frameTubeMm / 2 + WORN.release.mm[2] / 2, 0);
      // The sector and its cable's tie turn about the shoulders' line with the arm's flexion, so the handle stays outside
      // the circle the furthest of them goes round, in every pose.
      const sweptMm = Math.max(...partCorners(part('shoulder-pulley')).map(point => Math.hypot(point[0] - shoulder[0], point[2] - shoulder[2])));
      expect(fromOutline(handle, [shoulder[0], shoulder[2]]) - sweptMm).toBeGreaterThan(WORN.clearMm);
      // The shoulder cable comes down past it from the guide pulley onto the sector.
      for (const point of filled(part('shoulder-cable').path!, 0.5)) expect(fromOutline(handle, [point[0], point[2]]) - CABLE_MM / 2).toBeGreaterThan(WORN.clearMm);
    });
  }
});

describe('the shoulder above the upper arm’s cuff on a shorter person', () => {
  // From fitting the shoulder for people shorter than 1,650 mm: the shoulder's parts end 46 mm down the arm whatever its
  // length, and at 85% of a shorter upper arm the cuff started under them, 43 mm down for a person 1,550 mm tall, where a
  // coat sleeve then had to go round the shoulder sector's tie as well.
  const SIX = [...ARMS, { id: 'arm-03', side: 'right' }, { id: 'arm-22', side: 'right' }] as const;
  for (const heightMm of [1550, 1650]) for (const { id, side } of SIX) {
    it(`ends all ${id}'s shoulder carries above its upper arm's cuff, for a person ${heightMm} mm tall`, () => {
      const drawn = drawArm(withSimulatedArm(withPerson(newAssembly(`Arm, ${id}`), personBrief(WHOLE_ARM, side, heightMm)), SAMPLE_ARMS.find(arm => arm.id === id)!), 2);
      const { part, wearer } = worn(drawn, armDesign(inputsOf(drawn, 2)!));
      const joints = armJoints(wearer.posed, side), length = Math.hypot(joints.elbow[0] - joints.shoulder[0], joints.elbow[1] - joints.shoulder[1], joints.elbow[2] - joints.shoulder[2]);
      const armward: Vec = [(joints.elbow[0] - joints.shoulder[0]) / length, (joints.elbow[1] - joints.shoulder[1]) / length, (joints.elbow[2] - joints.shoulder[2]) / length];
      const downArm = (corners: readonly Vec[]) => corners.map(corner => about(corner, joints.shoulder, armward).along);
      const cuffFrom = Math.min(...downArm(partCorners(part('upper-cuff'))));
      for (const name of ['flexion-bearing', 'flexion-link', 'abduction-bearing', 'abduction-link', 'shoulder-joint', 'shoulder-pulley', 'shoulder-cable']) {
        expect(Math.max(...downArm(partCorners(part(name)))), name).toBeLessThan(cuffFrom);
      }
      // The upper bar goes on down the arm under the cuff's straps; the sheath's entry tube and the carriage, its first two
      // shapes, are the shoulder's.
      for (const shape of part('upper-bar').shapes.slice(0, 2)) expect(Math.max(...downArm(cornersOf(shape.mesh)))).toBeLessThan(cuffFrom);
    });
  }
});

describe('names for the parts that face whoever looks, as the person is turned', () => {
  /** What is on the person's chest, what is on their back, and what goes round the arm and hand. */
  const ON_THE_CHEST = ['stop-button', 'chest-strap', 'shoulder-strap-left', 'shoulder-strap-right', 'waist-belt'];
  const ON_THE_BACK = ['back-plate', 'battery', 'controller', 'shoulder-motor', 'elbow-motor', 'shoulder-drum', 'elbow-drum', 'back-frame', 'power-cable'];
  const ROUND_THE_ARM = ['upper-cuff', 'forearm-cuff', 'hand-assist', 'palm-hook'];
  const BESIDE_THE_ARM = ['shoulder-pulley', 'elbow-pulley', 'elbow-hinge', 'forearm-ring', 'upper-bar', 'forearm-bar', 'elbow-cable', 'shoulder-cable', 'flexion-bearing', 'sheath-stop', 'upper-guard', 'forearm-guard', 'shoulder-release'];

  for (const { id, side } of ARMS) {
    const named = (to: 'front' | 'side' | 'back') => { const eye = personFrom(side, to); return wornFor(id, side).parts.filter(part => facesEye(part.label, eye)).map(part => part.id); };

    it(`names what is on the chest and round the arm from the person's front, and nothing on their back, for ${id}`, () => {
      const front = named('front');
      expect(front).toEqual(expect.arrayContaining([...ON_THE_CHEST, ...ROUND_THE_ARM]));
      for (const part of ON_THE_BACK) expect(front, part).not.toContain(part);
    });

    it(`names what is on the back and round the arm from the person's back, and nothing on their chest, for ${id}`, () => {
      const back = named('back');
      expect(back).toEqual(expect.arrayContaining([...ON_THE_BACK, ...ROUND_THE_ARM]));
      for (const part of ON_THE_CHEST) expect(back, part).not.toContain(part);
    });

    it(`names what is beside and round the arm from the worn arm's side, and nothing on the chest or flat on the back, for ${id}`, () => {
      const beside = named('side');
      expect(beside).toEqual(expect.arrayContaining([...BESIDE_THE_ARM, ...ROUND_THE_ARM]));
      for (const part of [...ON_THE_CHEST, 'back-plate', 'battery', 'controller']) expect(beside, part).not.toContain(part);
    });

    it(`looks at the front from where the arm held out ahead does not cross the chest strap or the stop button, for ${id}`, () => {
      const made = wornFor(id, side), eye = personFrom(side, 'front'), reach = Math.hypot(...eye);
      const at = (pointId: string) => pointOf(made.layout, pointId)!.atMm, shoulder = at(made.ids.shoulder), hook = at(made.ids.hook);
      // The arm, a hand's breadth thick at most: 60 mm either side of the line from the shoulder to the palm hook.
      const ARM_HALF_MM = 60;
      for (const part of ['chest-strap', 'stop-button']) {
        const from = made.part(part).label.at;
        let nearest = Infinity;
        for (let mm = 0; mm <= 1500; mm += 10) {
          const seen: Vec = [from[0] + eye[0] / reach * mm, from[1] + eye[1] / reach * mm, from[2] + eye[2] / reach * mm];
          for (let share = 0; share <= 1; share += 0.02) {
            nearest = Math.min(nearest, Math.hypot(seen[0] - (shoulder[0] + (hook[0] - shoulder[0]) * share), seen[1] - (shoulder[1] + (hook[1] - shoulder[1]) * share), seen[2] - (shoulder[2] + (hook[2] - shoulder[2]) * share)));
          }
        }
        expect(nearest, part).toBeGreaterThan(ARM_HALF_MM);
      }
    });
  }
});
