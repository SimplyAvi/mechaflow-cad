/* The hand assist played on a simulated person: the forearm wearing the forearm piece, turned thumb up above a table.
 * The springs hold the fingers open as the wrist rises and the arm reaches a cup; the wearer pushes the fingers closed
 * round the cup against the springs and lifts it; then sets it down and lets go, and the springs open the hand. Then
 * the linings come out and go back in. Every coil rolls along its slot by the cable its finger and the wrist pay out.
 * Nothing is powered.
 *
 * World coordinates are the design's: the floor is the table top. See docs/hand-assist.md. */

import { Matrix4, Vector3 } from 'three';
import { matrixPose, poseMatrix } from '../../precision/mates';
import { resolvePart, type AssemblyDocument } from '../../precision/documents';
import { AXIS_HEIGHT_MM } from '../armShape';
import { coilSlideMm, type AssistFigures, type CableTables, type HandAssistSettings } from './assist';
import { cablePath, pulleyRun, type DeviceLayout } from './device';
import { FINGERS, poseHand, toRadians, type Finger, type HandModel, type HandPose, type PosedHand } from './handShape';
import { handAssistRecord, placeOf, posedMatrix } from './parts';

export interface SimStep { id: 'worn' | 'reach' | 'close' | 'lift' | 'release' | 'linings'; fromS: number; toS: number; caption: string }

export interface HandScene {
  model: HandModel; layout: DeviceLayout; tables: CableTables; figures: AssistFigures;
  /** The wrist up as far as the wearer raises it in use, rad: as the arm reaches the cup and holds it. */
  raiseRad: number;
  /** The forearm's middle line above the table, mm: as low as lets every bone clear the table in every pose. */
  armHeightMm: number;
  /** The cup: its radius and height, and where its base stands at the grasp. */
  cup: { radiusMm: number; heightMm: number; at: Vector3 };
  /** Each finger's closure as the wearer closes the hand at the cup, at even shares of the way: as far as the wearer
   * pushes it, held back where it would meet the cup. The last is the grip it holds the cup with. */
  grip: readonly Record<Finger, number>[];
  steps: SimStep[];
  durationS: number;
}

/** Where the arm is at a moment: arm coordinates to the world. */
interface ArmPlace { forward: number; lift: number; aside: number }
/** How far the arm moves to reach the cup and how high it lifts it, mm. */
const REACH_MM = 130, ASIDE_MM = 45, LIFT_MM = 80;
/** How far the lowest bone stays above the table, mm. */
const TABLE_CLEAR_MM = 3;
/** How many moments of the hand closing the grip is worked out at. */
const GRIP_SAMPLES = 60;
/** How far each lining slides out of its piece in the lining step, mm. */
const LINING_OUT_MM = { ring: 14, hand: 26 } as const;

const ease = (share: number) => share <= 0 ? 0 : share >= 1 ? 1 : share * share * (3 - 2 * share);

/** Where the arm is a share of the way through the reach: forward past the cup's side first, then in onto it from the
 * side, so the open fingers go by the cup rather than through it. */
const reachAt = (share: number): ArmPlace => ({
  forward: REACH_MM * ease(share / 0.7), lift: 0, aside: ASIDE_MM * (1 - ease((share - 0.45) / 0.55)),
});

/** The arm turned thumb up, its middle line `heightMm` above the table and moved by `place`. */
function armMatrix(model: HandModel, heightMm: number, { forward, lift, aside }: ArmPlace): Matrix4 {
  // The thumb is toward -y on a right arm: turning about x by -90° puts it up, and the palm toward -y.
  const turn = new Matrix4().makeRotationX(model.toThumb === -1 ? -Math.PI / 2 : Math.PI / 2);
  // The back of the hand then faces +y on a right arm and -y on a left one; the cup is on the palm side.
  const facing = model.toThumb === -1 ? 1 : -1;
  return new Matrix4().makeTranslation(-forward, facing * aside, heightMm + lift).multiply(turn).multiply(new Matrix4().makeTranslation(0, 0, -AXIS_HEIGHT_MM));
}

const STEP_IDS = ['worn', 'reach', 'close', 'lift', 'release', 'linings'] as const satisfies readonly SimStep['id'][];
const LENGTHS_S: Readonly<Record<SimStep['id'], number>> = { worn: 4.5, reach: 3, close: 3, lift: 2.5, release: 4, linings: 8 };
/** What each step shows, in a sentence or two, with the figures of this hand. */
function captions(figures: AssistFigures): Record<SimStep['id'], string> {
  return {
    worn: 'Worn on the forearm and hand: one printed forearm piece with a constant-force spring for each finger on its back, the back-of-hand piece, and a soft-lined ring on each finger. The cables run along the back of the hand and wrist, and the thumb strap goes over the back of the web; nothing sits in the palm or under the wrist. Nothing is powered.',
    reach: 'Reach: the springs pull the cables back toward the elbow, so the fingers stay open as the wrist rises and the arm moves to the cup.',
    close: `Grip: the wearer pushes the fingers closed against the springs, ${figures.closeN.toFixed(1)} N at a middle ring at most, until they meet the cup. The cables pay out and the coils roll toward the wrist.`,
    lift: 'Lift: the wearer keeps gripping, and the fingers hold the cup as the arm lifts it.',
    release: 'Let go: the cup goes back down and the wearer relaxes the grip. The springs pull the cables back and open the fingers. No motor, no battery.',
    linings: 'Off the hand, every lining comes out to wash or replace: each finger ring’s pushes out past its snap bead, the back-of-hand lining peels off its hook-and-loop dots. Then they go back in.',
  };
}

/** The cup grab for a hand assist, worked out once before it plays. */
export function handScene(model: HandModel, layout: DeviceLayout, tables: CableTables, figures: AssistFigures, settings: HandAssistSettings): HandScene {
  const raiseRad = toRadians(settings.wristRaiseDeg);
  const words = captions(figures);
  let clock = 0;
  const steps = STEP_IDS.map(id => {
    const fromS = clock;
    clock += LENGTHS_S[id];
    return { id, caption: words[id], fromS, toS: clock };
  });
  // A tall glass, standing against the palm at the end of the reach, as near the palm as the hand lets it be: nothing
  // may pass through it on the way there. The fingers stop where they meet it, so they close round it.
  // The arm as low as lets every bone clear the table, whatever the wrist and the fingers do: only the wrist and the
  // closure move a bone up or down, the reach moves it across.
  const lowest = (heightMm: number) => {
    let low = Infinity;
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 10; j++) {
      const hand = poseHand(model, { wristRad: raiseRad * i / 12, closure: closed(j / 10), arm: armMatrix(model, heightMm, { forward: 0, lift: 0, aside: 0 }) });
      const bones = [...hand.thumb.map((frame, k) => [frame, model.thumb.segments[k]!] as const),
        ...FINGERS.flatMap(finger => hand.fingers[finger].map((frame, k) => [frame, model.fingers[finger].segments[k]!] as const))];
      for (const [frame, { lengthMm, widthMm, depthMm }] of bones) for (const share of [0, 0.5, 1]) {
        low = Math.min(low, new Vector3(-share * lengthMm, 0, 0).applyMatrix4(frame).z - (widthMm + depthMm) / 4);
      }
    }
    return low;
  };
  const armHeightMm = Math.ceil(TABLE_CLEAR_MM - lowest(0));
  const radiusMm = 0.4 * model.sizes.breadthMm, heightMm = armHeightMm + 0.5 * model.sizes.breadthMm + 30;
  const reached = armMatrix(model, armHeightMm, { forward: REACH_MM, lift: 0, aside: 0 });
  const posed = poseHand(model, { wristRad: raiseRad, closure: closed(0), arm: reached });
  const out = new Vector3(0, 0, -1).transformDirection(posed.hand).setZ(0).normalize();
  const solid: { at: Vector3; radius: number }[] = [];
  const bone = (frame: Matrix4, segment: { lengthMm: number; widthMm: number; depthMm: number }) =>
    [0, 0.25, 0.5, 0.75, 1].forEach(share => solid.push({ at: new Vector3(-share * segment.lengthMm, 0, 0).applyMatrix4(frame), radius: (segment.widthMm + segment.depthMm) / 4 }));
  const body = (hand: PosedHand) => {
    hand.thumb.forEach((frame, i) => bone(frame, model.thumb.segments[i]!));
    for (const share of [0.3, 0.6, 0.9]) for (const across of [-0.4, 0, 0.4]) {
      solid.push({ at: new Vector3(model.palm.knuckleX * share, across * model.palm.widthMm, AXIS_HEIGHT_MM - model.palm.depthMm / 2).applyMatrix4(hand.hand), radius: 1 });
    }
    FINGERS.forEach(finger => hand.fingers[finger].forEach((frame, i) => bone(frame, model.fingers[finger].segments[i]!)));
  };
  for (let i = 0; i <= 12; i++) body(poseHand(model, { wristRad: raiseRad, closure: closed(0), arm: armMatrix(model, armHeightMm, reachAt(i / 12)) }));
  const clear = (center: Vector3) => solid.every(({ at, radius }) => at.z > heightMm || Math.hypot(at.x - center.x, at.y - center.y) > radiusMm + radius + 1);
  const { knuckleX } = model.palm, L = model.sizes.lengthMm;
  let center: Vector3 | null = null;
  for (let push = radiusMm + 3; !center && push < radiusMm + 80; push += 2) {
    // Against the palm if the thumb leaves room, else further out, in front of the fingers' first bones.
    for (const x of [0.2, 0.16, 0.12, 0.08, 0.04, 0, -0.04, -0.08, -0.12, -0.16, -0.2].map(share => knuckleX + share * L)) {
      const at = new Vector3(x, 0, AXIS_HEIGHT_MM - model.palm.depthMm / 2).applyMatrix4(posed.hand).addScaledVector(out, push);
      if (clear(at)) { center = at; break; }
    }
  }
  center ??= new Vector3(knuckleX, 0, AXIS_HEIGHT_MM).applyMatrix4(posed.hand).addScaledVector(out, radiusMm + 80);
  const scene = { model, layout, tables, figures, raiseRad, armHeightMm, cup: { radiusMm, heightMm, at: new Vector3(center.x, center.y, 0) }, steps, durationS: clock };
  return { ...scene, grip: gripThrough(scene, reached, scene.cup.at) };
}

const closed = (value: number): Record<Finger, number> => ({ index: value, middle: value, ring: value, little: value });

export interface SimState {
  step: SimStep;
  pose: HandPose;
  posed: PosedHand;
  /** How far each coil is rolled back along its slot from the end wall, mm. */
  slideMm: Record<Finger, number>;
  /** Where the cup's base is. */
  cupAt: Vector3;
  /** How far the linings are out, mm, and how see-through the person is: 1 solid. */
  liningOutMm: { ring: number; hand: number };
  bodyOpacity: number;
}

/** Whether a finger at a closure meets the cup, with the wrist and arm as posed. */
function touches(scene: Pick<HandScene, 'model' | 'cup'>, posed: PosedHand, finger: Finger, cupAt: Vector3): boolean {
  const { segments } = scene.model.fingers[finger];
  return posed.fingers[finger].some((frame, bone) => {
    const { lengthMm, widthMm, depthMm } = segments[bone]!;
    const radius = (widthMm + depthMm) / 4;
    return [0.25, 0.5, 0.75, 1].some(share => {
      const point = new Vector3(-share * lengthMm, 0, 0).applyMatrix4(frame);
      return point.z > cupAt.z && point.z < cupAt.z + scene.cup.heightMm
        && Math.hypot(point.x - cupAt.x, point.y - cupAt.y) < scene.cup.radiusMm + radius;
    });
  });
}

/** Each finger's closure as the wearer closes the hand at the cup, at GRIP_SAMPLES + 1 even shares of the way. A finger
 * closes as far as the wearer pushes it until a bone would meet the cup, and stops there, so no bone passes through the
 * cup at any moment. */
function gripThrough(scene: Omit<HandScene, 'grip'>, arm: Matrix4, cupAt: Vector3): Record<Finger, number>[] {
  const wristRad = scene.raiseRad;
  const meets = (finger: Finger, closure: number) =>
    touches(scene, poseHand(scene.model, { wristRad, arm, closure: { ...closed(0), [finger]: closure } }), finger, cupAt);
  // Between a closure that is clear and one that meets the cup, the clear one nearest the cup.
  const edge = (finger: Finger, clear: number, meeting: number) => {
    for (let i = 0; i < 12; i++) {
      const middle = (clear + meeting) / 2;
      if (meets(finger, middle)) meeting = middle; else clear = middle;
    }
    return clear;
  };
  const STEP = 0.02;
  const samples: Record<Finger, number>[] = [];
  let last = closed(0);
  for (let k = 0; k <= GRIP_SAMPLES; k++) {
    const pushed = k / GRIP_SAMPLES;
    last = Object.fromEntries(FINGERS.map(finger => {
      let closure = last[finger];
      while (closure < pushed) {
        const next = Math.min(pushed, closure + STEP);
        if (meets(finger, next)) return [finger, edge(finger, closure, next)];
        closure = next;
      }
      return [finger, closure];
    })) as Record<Finger, number>;
    samples.push(last);
  }
  return samples;
}

/** The grip a share of the way through the hand closing. */
function gripAt(scene: HandScene, share: number): Record<Finger, number> {
  const at = Math.min(Math.max(share, 0), 1) * (scene.grip.length - 1), k = Math.min(Math.floor(at), scene.grip.length - 2), rest = at - k;
  return Object.fromEntries(FINGERS.map(finger => [finger, scene.grip[k]![finger] + (scene.grip[k + 1]![finger] - scene.grip[k]![finger]) * rest])) as Record<Finger, number>;
}

/** Everything that moves, at a moment of the scene. */
export function simAt(scene: HandScene, timeS: number): SimState {
  const t = Math.min(Math.max(timeS, 0), scene.durationS - 1e-6);
  const step = scene.steps.find(item => t < item.toS) ?? scene.steps.at(-1)!;
  const share = (t - step.fromS) / (step.toS - step.fromS), within = ease(share);
  const raise = scene.raiseRad;
  const lerp = (a: number, b: number) => a + (b - a) * within;
  const home: ArmPlace = { forward: 0, lift: 0, aside: ASIDE_MM }, reached: ArmPlace = { forward: REACH_MM, lift: 0, aside: 0 };
  // The springs hold every finger open unless the wearer closes it: `gripping` is how far through the grip it is.
  let wristRad = 0, arm = home, gripping = 0, holding = false, liningShare = 0, bodyOpacity = 1;
  switch (step.id) {
    case 'worn': break;
    case 'reach': wristRad = lerp(0, raise); arm = reachAt(share); break;
    case 'close': wristRad = raise; arm = reached; gripping = within; break;
    case 'lift': wristRad = raise; arm = { ...reached, lift: lerp(0, LIFT_MM) }; gripping = 1; holding = true; break;
    case 'release': {
      // Down over the first half, still gripping; then the grip relaxes and the springs open the hand.
      wristRad = raise;
      arm = { ...reached, lift: LIFT_MM * (1 - ease(share * 2)) };
      gripping = 1 - ease(share * 2 - 1);
      holding = share < 0.5;
      break;
    }
    case 'linings': {
      // Out over the first third, held, back over the last third; the person shown faintly behind.
      liningShare = share < 1 / 3 ? ease(share * 3) : share < 2 / 3 ? 1 : ease((1 - share) * 3);
      bodyOpacity = 0.22;
      break;
    }
  }
  const armAt = armMatrix(scene.model, scene.armHeightMm, arm);
  const cupAt = holding ? scene.cup.at.clone().setZ(arm.lift) : scene.cup.at.clone();
  const closure = gripAt(scene, gripping);
  const pose: HandPose = { wristRad, arm: armAt, closure };
  const slideMm = Object.fromEntries(FINGERS.map(finger => [finger, Math.min(scene.layout.housing.travelMm, coilSlideMm(scene.tables, finger, wristRad, closure[finger]))])) as Record<Finger, number>;
  return {
    step, pose, posed: poseHand(scene.model, pose), slideMm, cupAt,
    liningOutMm: { ring: LINING_OUT_MM.ring * liningShare, hand: LINING_OUT_MM.hand * liningShare }, bodyOpacity,
  };
}

/** The assembly as the moment shows it: every component carried by its frame of the hand, the cuff by the forearm,
 * the coils rolled along their slots and the linings slid out: a ring's toward the fingertip, past its bead, and the
 * back-of-hand lining toward the elbow. Only the screen is posed. */
export function posedAssembly(scene: HandScene, assembly: AssemblyDocument, state: SimState): AssemblyDocument {
  return {
    ...assembly,
    instances: assembly.instances.map(instance => {
      const place = placeOf(instance);
      let matrix = place ? posedMatrix(scene.layout, instance, state.posed, finger => state.slideMm[finger]) : state.posed.forearm.clone().multiply(poseMatrix(instance));
      const record = place ? handAssistRecord(resolvePart(assembly, instance.reference)) : null;
      const out = record?.piece === 'ring-lining' ? -state.liningOutMm.ring : record?.piece === 'hand-lining' ? state.liningOutMm.hand : 0;
      if (out) matrix = matrix.multiply(new Matrix4().makeTranslation(out, 0, 0));
      return { ...instance, ...matrixPose(matrix) };
    }),
  };
}

/** The cable of each finger at a moment, in the world, round its pulley where the carrier has rolled to and back to the
 * end wall. */
export function cablesAt(scene: HandScene, state: SimState): Record<Finger, Vector3[]> {
  return Object.fromEntries(FINGERS.map(finger => {
    const round = pulleyRun(scene.layout, finger, state.slideMm[finger]).map(point => point.applyMatrix4(state.posed.forearm));
    return [finger, [...cablePath(scene.layout, finger, state.posed).points.slice(0, -1), ...round]];
  })) as Record<Finger, Vector3[]>;
}
