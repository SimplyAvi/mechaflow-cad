/* The suit as the 3D view draws it, worn on the standing lifelike body: the core and the leg modules as the hip assist
 * draws them (measure/hips/worn.ts), an arm module on each picked arm with its two cables to the motors at the back, the
 * battery low on the back panel, the stops for what is worn, a name beside each part and, at the whole-suit step, each
 * check's number where it acts. Millimetres in the body's frame: x forward, y to the wearer's left, z up. */
import { Euler, Quaternion, Vector3 } from 'three';
import { BODY, bodyFrames, carried, sectionOf, type GroupName, type Vec3 } from '../body/lifelike/body';
import type { Side } from '../body/sides';
import type { ArmPose } from '../body/lifelike/joints';
import type { HipsDesign } from '../measure/hips/design';
import { standardFor } from '../measure/hips/progress';
import { poseAt } from '../measure/hips/rise';
import { wornAt, type WornBox, type WornLine, type WornSuit } from '../measure/hips/worn';
import type { Units } from '../units/units';
import { CHIN_PAD, padCentre } from './chinPad';
import { freeHand, noFreeHand, type CheckState, type MarkPlace, type StopId, type SuitDesign, type TogetherId } from './standard';

export interface SuitMark { id: TogetherId; number: number; state: CheckState; at: Vec3; selected: boolean }

/** How far a module's shell stands out from the middle of the arm, and its cables behind it, mm. */
const ARM_OUT_MM = 46, CABLE_BACK_MM = 40;
/** A motor's box on the back panel's arm mount, mm. */
const MOTOR_MM: Vec3 = [46, 46, 56];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A ring round a limb at a point of its axis, as points of the standing body. */
function ring(from: Vec3, to: Vec3, t: number, radius: number, count = 20): Vec3[] {
  const c = mix(from, to, t), axis: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...axis) || 1, a = axis.map(v => v / length) as Vec3;
  // Two directions across the limb: one square to it and to straight ahead, the other square to both.
  const seed: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const cross = (p: Vec3, q: Vec3): Vec3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const unit = (v: Vec3): Vec3 => { const n = Math.hypot(...v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
  const u = unit(cross(a, seed)), v = cross(a, u);
  return Array.from({ length: count + 1 }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    return [0, 1, 2].map(k => c[k]! + radius * (u[k]! * Math.cos(angle) + v[k]! * Math.sin(angle))) as Vec3;
  });
}

/** The simulated body the suit is drawn on: the leg modules' own, or for a suit with no leg the same wearer's with no cord
 * drawn. Working it takes about a second the first time, so the suit's hook asks for it with the suit. */
export function bodyFor(design: SuitDesign): HipsDesign {
  if (design.legs) return design.legs.standard.design;
  return { ...standardFor(design.inputs.wearer, 'both').design, fitted: [false, false] };
}

/** Where the suit's stops and its monitor are on the drawn body, for the suit in use (wornInUse.ts). */
export interface SuitPlaces { stops: Partial<Record<StopId, Vec3>>; monitor: Vec3 }

/** The turns that hang the mesh's arm by the side (measure/hips/rise.ts, poseAt), and how far forward the upper arm is
 * turned there, rad. */
const HANG = { inRad: 0.48, forwardRad: 0.25, elbowRad: 0.5 };

/** The suit on the standing wearer. `marks` adds each whole-suit check's number where it acts. `arm` raises each arm in a
 * module to that pose, for the suit in use; the arms' parts and cables go with them. */
export function suitWorn(design: SuitDesign, units: Units, marks: boolean, selected: TogetherId | null, arm?: ArmPose): WornSuit & { marks: SuitMark[]; places: SuitPlaces } {
  const hips = bodyFor(design), { skeleton, worn } = hips, config = design.config;
  const standing = hips.moves.rise.samples.at(-1)!;
  const base = wornAt(hips, standing, [0, 0], ['loose', 'loose'], { chair: false, suit: true }, units);
  const pose = poseAt(worn, standing);
  if (arm) {
    // From hanging by the side to held out in front: the shoulder's raising is the whole of the turn forward. The mesh's
    // own elbow is bent, so the forearm is turned from how it hangs to straight along the upper arm as the arm is raised.
    const raised = Math.min(1, Math.max(0, arm.flexionDeg / 90));
    for (const s of config.arms) {
      const name = s === 'left' ? 'L' : 'R', sign = s === 'left' ? 1 : -1;
      const shoulder = skeleton.pivots[`upperarm.${name}`], elbow = skeleton.pivots[`forearm.${name}`], wrist = skeleton.pivots[`hand.${name}`];
      const along = (from: Vec3, to: Vec3) => new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
      const hanging = new Quaternion().setFromEuler(new Euler(0, -HANG.elbowRad, 0, 'ZYX'));
      const straight = new Quaternion().setFromUnitVectors(along(elbow, wrist), along(shoulder, elbow));
      const turn = new Euler().setFromQuaternion(hanging.slerp(straight, raised), 'ZYX');
      pose.turns[`upperarm.${name}`] = [-sign * HANG.inRad, -(HANG.forwardRad + (Math.PI / 2 - HANG.forwardRad) * raised), 0];
      pose.turns[`forearm.${name}`] = [turn.x, turn.y, turn.z];
    }
  }
  const frames = bodyFrames(skeleton, pose);
  const p = skeleton.pivots, tips = skeleton.tips;
  const on = (group: GroupName, point: Vec3) => carried(frames, group, point);
  // This body is fitted by height and weight, so its chin is the mesh's, as far from the head's joint as its height makes it.
  const meshHead = BODY.groups.find(group => group.name === 'head')!.pivot;
  const chin = add(p.head, [0, 1, 2].map(k => (BODY.chin[k]! - meshHead[k]!) * skeleton.scale) as Vec3);
  const chest = sectionOf(skeleton, 'chest'), belt = sectionOf(skeleton, 'belt');
  const chestBack = chest.atMm[0] - chest.depthMm / 2, chestFront = chest.atMm[0] + chest.depthMm / 2, beltFront = belt.atMm[0] + belt.depthMm / 2;
  const lines: WornLine[] = [...base.lines], boxes: WornBox[] = [...base.boxes];
  // A name that would cover another is left out, the earlier one kept: the modules first, then the stops, then the core.
  const labels: WornSuit['labels'] = [];
  const coreLabels: WornSuit['labels'] = [
    { text: 'Chest band and monitor', at: on('chest', [chestFront, 0, chest.atMm[2] + 40]) },
    { text: config.legs.length ? 'Hip belt, slides and pull-tabs' : 'Hip belt', at: on('pelvis', [beltFront, 0, belt.atMm[2] + 20]) },
  ];
  const side = (s: Side) => ({ name: s === 'left' ? 'L' as const : 'R' as const, sign: s === 'left' ? 1 : -1 });
  const places: Partial<Record<MarkPlace, Vec3>> = {
    trunk: on('spine03', [chestFront, 0, (chest.atMm[2] + belt.atMm[2]) / 2]),
    chest: on('chest', [chestFront, 0.3 * chest.widthMm, chest.atMm[2]]),
    belt: on('pelvis', [beltFront, 0, belt.atMm[2]]),
    chin: on('neck', padCentre({ pivots: p, chin })),
  };
  const stops: SuitPlaces['stops'] = {};

  for (const s of config.arms) {
    const { name, sign } = side(s);
    const upper: GroupName = `upperarm.${name}`, fore: GroupName = `forearm.${name}`, hand: GroupName = `hand.${name}`;
    const shoulder = p[upper], elbow = p[fore], wrist = p[hand], knuckles = tips[hand];
    const out: Vec3 = [0, sign * ARM_OUT_MM, 0], back: Vec3 = [-CABLE_BACK_MM, 0, 0];
    // The links beside the arm, a cuff round each segment, and the hand end on the back of the hand.
    lines.push({ id: `arm-upper-${name}`, kind: 'frame', points: [on(upper, add(mix(shoulder, elbow, 0.25), out)), on(upper, add(elbow, out))] });
    lines.push({ id: `arm-fore-${name}`, kind: 'frame', points: [on(fore, add(elbow, out)), on(fore, add(mix(elbow, wrist, 0.8), out))] });
    lines.push({ id: `arm-upper-cuff-${name}`, kind: 'strap', points: ring(shoulder, elbow, 0.55, ARM_OUT_MM).map(point => on(upper, point)) });
    lines.push({ id: `arm-fore-cuff-${name}`, kind: 'strap', points: ring(elbow, wrist, 0.5, ARM_OUT_MM - 8).map(point => on(fore, point)) });
    boxes.push({ id: `hand-end-${name}`, kind: 'part', at: on(hand, add(mix(wrist, knuckles, 0.45), [-18, 0, 0])), sizeMm: [10, 50, 60] });
    // Two motors on the arm mount above the shoulder blade, and a cable from each along the back of the arm: one to the
    // elbow's sector, one on to the forearm.
    const mount: Vec3 = [chestBack - 30, sign * 0.5 * Math.abs(shoulder[1]), chest.atMm[2] + 70];
    boxes.push({ id: `motor-shoulder-${name}`, kind: 'part', at: on('chest', mount), sizeMm: MOTOR_MM });
    boxes.push({ id: `motor-elbow-${name}`, kind: 'part', at: on('chest', add(mount, [0, 0, -MOTOR_MM[2] - 6])), sizeMm: MOTOR_MM });
    const overShoulder = on('chest', [shoulder[0] - 30, shoulder[1], shoulder[2] + 45]);
    lines.push({ id: `arm-cable-shoulder-${name}`, kind: 'cable', points: [on('chest', mount), overShoulder, on(upper, add(mix(shoulder, elbow, 0.3), back)), on(upper, add(mix(shoulder, elbow, 0.85), back))] });
    lines.push({ id: `arm-cable-elbow-${name}`, kind: 'cable', points: [on('chest', add(mount, [0, 0, -MOTOR_MM[2] - 6])), overShoulder, on(upper, add(mix(shoulder, elbow, 0.5), add(back, out))), on(upper, add(elbow, add(back, out))), on(fore, add(mix(elbow, wrist, 0.6), add(back, out)))] });
    labels.push({ text: `${s === 'left' ? 'Left' : 'Right'} arm module · AS-1`, at: on(upper, add(mix(shoulder, elbow, 0.5), out)) });
    labels.push({ text: 'Hand end · HS-5, palm clear', at: on(hand, mix(wrist, knuckles, 0.5)) });
    places.shoulder ??= on('chest', [shoulder[0], 0.55 * shoulder[1], shoulder[2] + 0.35 * (shoulder[2] - chest.atMm[2])]);
    stops['push-arm'] ??= on(fore, add(mix(elbow, wrist, 0.5), out));
  }
  if (config.arms.length) {
    boxes.push({ id: 'battery', kind: 'part', at: on('spine04', [belt.atMm[0] - belt.depthMm / 2 - 28, 0, belt.atMm[2] + 70]), sizeMm: [36, 150, 90] });
    const free = freeHand(config), toward = free ? side(free).sign * 0.25 * belt.widthMm : 0;
    const button = on('pelvis', [beltFront + 10, toward, belt.atMm[2]]);
    boxes.push({ id: 'stop-button', kind: 'stop', at: button, sizeMm: [14, 26, 26] });
    labels.push({ text: free ? `Belt stop button, by the free ${free} hand` : 'Belt stop button, for a helper', at: button });
    places.belt = button;
    stops['belt-button'] = button;
    if (noFreeHand(config)) {
      stops['chin-pad'] = places.chin!;
      boxes.push({ id: 'chin-pad', kind: 'stop', at: places.chin!, sizeMm: [CHIN_PAD.depthMm, CHIN_PAD.widthMm, CHIN_PAD.thickMm] });
      labels.push({ text: 'Chin pad stop at the collar', at: places.chin! });
    }
  }
  const first = config.legs.includes('right') ? 'right' : config.legs[0];
  if (first) {
    const { name, sign } = side(first);
    const thigh: GroupName = `thigh.${name}`, shank: GroupName = `shank.${name}`;
    labels.push({ text: config.legs.length === 2 ? 'Leg modules · HU-2, elastic cords, no motor' : `${first === 'left' ? 'Left' : 'Right'} leg module · HU-2, no motor`, at: on(thigh, mix(p[thigh], p[shank], 0.55)) });
    const tab = on('pelvis', [belt.atMm[0] + 0.2 * belt.depthMm, sign * (belt.widthMm / 2 + 12), belt.atMm[2]]);
    places.handle = tab;
    places['pull-tab'] = tab;
    stops['pull-tabs'] = tab;
    places.knees = on(thigh, add(p[shank], [60, 0, 0]));
    places.shoulder ??= on('chest', [p[`upperarm.${name}`][0], 0.55 * p[`upperarm.${name}`][1], p[`upperarm.${name}`][2] + 20]);
  }
  // With no leg module the standing check is still of the knees, and the shoulders' of the straps.
  places.knees ??= on('thigh.R', add(p['shank.R'], [60, 0, 0]));
  places.shoulder ??= on('chest', [p['upperarm.R'][0], 0.55 * p['upperarm.R'][1], p['upperarm.R'][2] + 20]);
  places.handle ??= places.belt;
  // Where two modules come nearest: the wrist beside the hip, on the side that has both, else across the chest.
  const both = config.arms.find(s => config.legs.includes(s)) ?? config.arms[0] ?? config.legs[0] ?? 'right';
  places.between = on('pelvis', [p[`thigh.${side(both).name}`][0], side(both).sign * (belt.widthMm / 2 + 30), p[`thigh.${side(both).name}`][2] - 40]);

  const marked: SuitMark[] = marks ? design.checks.filter(check => check.state !== 'not-part' && places[check.place]).map(check =>
    ({ id: check.id, number: check.number, state: check.state, at: places[check.place]!, selected: selected === check.id })) : [];
  if (config.arms.length) coreLabels.push({ text: 'Motors at the back, battery low', at: on('chest', [chestBack - 30, 0, chest.atMm[2] + 110]) });
  const monitor = on('chest', [chestFront + 8, 0, chest.atMm[2]]);
  return { pose, toes: base.toes, lines, boxes, labels: marks ? [] : [...labels, ...coreLabels], marks: marked, places: { stops, monitor } };
}
