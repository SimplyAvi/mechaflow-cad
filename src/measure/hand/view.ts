/* What the 3D view draws of a hand assist's wearer: at rest beside the design, or at a moment of the cup grab. */
import { Box3, Matrix4, Vector3 } from 'three';
import type { Vec3 } from '../../precision/model';
import type { MeasuredReference } from '../../precision/documents';
import { armShape, AXIS_HEIGHT_MM, ovalPoint, ovalSized, type Oval } from '../armShape';
import { cablePath, coilMiddle, PIECE, poseAt, pulleyRun, thumbStrap, type CablePath, type DeviceLayout } from './device';
import { at, FINGERS, fingertip, poseHand, type HandModel, type PosedHand } from './handShape';
import type { HandView } from './HandLayer';
import { cablesAt, simAt, type HandScene, type SimState, type SimStep } from './sim';

export const SKIN = '#c9916e';
/** How see-through the hand is beside a design, as the measured arm is. */
const BESIDE = 0.38;
/** How far the forearm is drawn past the last reading, toward the elbow. */
const PAST_LAST_MM = 50;

/** The forearm from the wrist crease toward the elbow: the wrist's section, then the measured one. Worn on the lifelike
 * body it ends `endMm` from the crease, where the body's own forearm takes over. */
export function forearmSections(model: HandModel, reference: MeasuredReference, endMm?: number): { atMm: number; oval: Oval }[] {
  const shape = armShape(reference.readings);
  const wrist = ovalSized(model.wrist.widthMm, model.wrist.depthMm);
  const along = shape ? [0, ...Array.from({ length: 13 }, (_, i) => shape.fromMm + (shape.toMm - shape.fromMm) * i / 12), shape.toMm + PAST_LAST_MM] : [0, 220];
  const ended = endMm === undefined ? along : [...along.filter(atMm => atMm < endMm), endMm];
  return ended.map(atMm => ({ atMm, oval: !shape || atMm < shape.fromMm ? wrist : shape.sectionAt(Math.min(atMm, shape.toMm))! }));
}

/** A point round the arm, in arm coordinates. */
const armPoint = (layout: DeviceLayout, oval: Oval, xMm: number, degrees: number, out: number) => {
  const [u, v] = ovalPoint(oval, degrees * Math.PI / 180, out);
  return new Vector3(xMm, layout.ulnar * u, AXIS_HEIGHT_MM + v);
};

/** What carries the device beyond the parts: each coil's strip along its slot's floor to where it hooks round the
 * floor at the elbow end, and the thumb's strap. */
function extras(layout: DeviceLayout, posed: PosedHand, slideMm: (finger: typeof FINGERS[number]) => number) {
  const { housing } = layout, hook = housing.fromMm + PIECE.capMm + housing.lengthMm;
  const strips = FINGERS.map(finger => {
    const slot = housing.slots[finger];
    const onFloor = (xMm: number) => new Vector3(xMm, layout.ulnar * slot.u, AXIS_HEIGHT_MM + slot.floorMm + slot.slope * (xMm - housing.fromMm) + 0.5);
    return [onFloor(coilMiddle(layout, finger, slideMm(finger)).x), onFloor(hook)].map(point => point.applyMatrix4(posed.forearm)) as [Vector3, Vector3];
  });
  return { strips, strap: thumbStrap(layout, posed) };
}

/** The hand beside the design, palm down, wrist level and fingers straight: see-through, with the cables when the hand
 * assist is there, the forearm the measured arm's. Given the forearm's sections it is worn on the lifelike body instead,
 * with its own forearm, solid as the body is. */
export function restView(model: HandModel, layout: DeviceLayout | null, showBones = false, worn: { atMm: number; oval: Oval }[] | null = null): HandView {
  const posed = poseHand(model, poseAt(model, 0, 0));
  const device = layout && extras(layout, posed, finger => layout.housing.restSlideMm[finger]);
  return {
    model, forearm: worn, posed, opacity: worn ? 1 : BESIDE, skin: SKIN, showBones, cup: null, labels: [],
    cables: layout ? FINGERS.map(finger => [...cablePath(layout, finger, posed).points.slice(0, -1), ...pulleyRun(layout, finger, layout.housing.restSlideMm[finger])]) : [],
    strips: device?.strips ?? [], strap: device?.strap ?? null,
  };
}

/** The person at a moment of the cup grab. */
export function simView(scene: HandScene, state: SimState, forearm: { atMm: number; oval: Oval }[], showBones = false): HandView {
  const { layout } = scene, { posed } = state;
  const { strips, strap } = extras(layout, posed, finger => state.slideMm[finger]);
  const cables = cablesAt(scene, state);
  const labels: HandView['labels'] = [];
  const ringTop = (finger: typeof FINGERS[number], outMm = 0) => {
    const ring = layout.rings.find(item => item.digit === finger && item.role === 'anchor')!;
    return new Vector3(-(ring.fromMm + ring.lengthMm / 2) + outMm, 0, ring.eyeletMm + 4).applyMatrix4(posed.fingers[finger][ring.segment]!);
  };
  if (state.step.id === 'worn') {
    // A label that would cover another is left out, and the cables run over the back-of-hand piece and the springs sit
    // on the forearm piece's back. So the rings, the back-of-hand piece and the forearm piece are named from their
    // little-finger side, its edge and the far side of its middle, clear of the cables' and the springs' labels. The
    // cables are named halfway along the back-of-hand piece's channel, counted in points from where they enter it to
    // where they leave the hand, so the points drawn round the small pulleys do not move the name onto the tines. No
    // spot near the tines clears the cables' and the back-of-hand piece's labels, so the tines go unlabelled.
    const { housing } = layout, top = housing.sections[Math.floor(housing.sections.length / 2)]!;
    const springs = armPoint(layout, top.oval, top.atMm, 90, top.topMm + 10);
    const middleMm = (layout.cuff.layout.fromMm + layout.cuff.layout.toMm) / 2;
    const middle = forearm.reduce((near, section) => Math.abs(section.atMm - middleMm) < Math.abs(near.atMm - middleMm) ? section : near);
    const piece = armPoint(layout, middle.oval, middleMm, 135, 12);
    const handEdge = new Vector3(layout.handPiece.originX + layout.handPiece.lengthMm / 2, layout.ulnar * model(scene).palm.widthMm / 2, AXIS_HEIGHT_MM + 4);
    // The way each named side faces, canonical, in the frame it rides on: the back is 90°, the little finger's edge 0°.
    // The back-of-hand piece is named on its little-finger edge, which it covers from the back round to the side.
    const facing = (frame: Matrix4, degrees: number) =>
      new Vector3(0, layout.ulnar * Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)).transformDirection(frame);
    labels.push(
      { text: 'Finger rings, soft-lined', at: ringTop('little'), facing: facing(posed.fingers.little[1], 90) },
      { text: 'Cables', at: cables.index[channelMiddle(cablePath(layout, 'index', posed))]!, facing: facing(posed.hand, 90) },
      { text: 'Back-of-hand piece', at: handEdge.applyMatrix4(posed.hand), facing: facing(posed.hand, 45) },
      { text: 'Constant-force springs', at: springs.applyMatrix4(posed.forearm), facing: facing(posed.forearm, 90) },
      { text: 'Forearm piece, one print', at: piece.applyMatrix4(posed.forearm), facing: facing(posed.forearm, 135) },
      { text: 'Thumb strap', at: strap[0].clone().lerp(strap[1], 0.5), facing: facing(posed.hand, 135) },
    );
  }
  if (state.step.id === 'linings' && state.liningOutMm.ring > 2) {
    labels.push({ text: 'Ring linings out', at: ringTop('index', -state.liningOutMm.ring) },
      { text: 'Back-of-hand lining out', at: new Vector3(layout.handPiece.originX + layout.handPiece.lengthMm + state.liningOutMm.hand, 0, AXIS_HEIGHT_MM + model(scene).palm.depthMm / 2 + 8).applyMatrix4(posed.hand) });
  }
  return {
    model: scene.model, forearm, posed, opacity: state.bodyOpacity, skin: SKIN, showBones, labels,
    cables: FINGERS.map(finger => cables[finger]), strips, strap,
    cup: state.step.id === 'linings' ? null : { at: state.cupAt, radiusMm: scene.cup.radiusMm, heightMm: scene.cup.heightMm },
  };
}
const model = (scene: HandScene) => scene.model;
const channelMiddle = ({ entryAt, leavesHandAt }: CablePath) => Math.floor((entryAt + leavesHandAt) / 2);

/** How a step is looked at: from the back of the hand, a little ahead of the fingers and above, or for the person
 * wearing it and the linings from further round; and what is framed, over the whole step. The worn step and the linings
 * show the whole forearm; the others the hand, the wrist and the cup. */
export function simFrame(scene: HandScene, step: SimStep, forearm: { atMm: number; oval: Oval }[]): { min: Vec3; max: Vec3; direction: Vec3 } {
  const back = scene.model.toThumb === -1 ? 1 : -1;
  // The person wearing it shows the whole forearm, the linings only the hand they come off, the moves the hand and the
  // cuff's springs.
  const whole = step.id === 'worn', linings = step.id === 'linings';
  const box = new Box3();
  const armTo = whole ? forearm.at(-1)!.atMm : linings ? 0 : scene.layout.housing.fromMm;
  const { handPiece } = scene.layout;
  for (const share of [0, 0.25, 0.5, 0.75, 1]) {
    const state = simAt(scene, step.fromS + (step.toS - step.fromS) * share - (share === 1 ? 1e-3 : 0));
    const { posed } = state;
    for (const atMm of [0, armTo]) {
      const { oval } = forearm.reduce((best, item) => Math.abs(item.atMm - atMm) < Math.abs(best.atMm - atMm) ? item : best);
      for (const degrees of [0, 90, 180, 270]) box.expandByPoint(armPoint(scene.layout, oval, atMm, degrees, 0).applyMatrix4(posed.forearm));
    }
    FINGERS.forEach(finger => box.expandByPoint(fingertip(scene.model, posed, finger)));
    box.expandByPoint(at(posed.hand, scene.model.palm.knuckleX));
    const thumb = scene.model.thumb.segments[2];
    box.expandByPoint(at(posed.thumb[2], -thumb.lengthMm));
    if (linings) box.expandByPoint(at(posed.hand, handPiece.originX + handPiece.lengthMm + state.liningOutMm.hand, 0, AXIS_HEIGHT_MM + scene.model.palm.depthMm / 2));
    if (!whole && !linings) {
      const { radiusMm: r, heightMm: h } = scene.cup;
      box.expandByPoint(state.cupAt.clone().add(new Vector3(-r, -r, 0))).expandByPoint(state.cupAt.clone().add(new Vector3(r, r, h)));
    }
  }
  return {
    min: box.min.toArray(), max: box.max.toArray(),
    direction: whole ? [-0.3, back * 0.6, 0.75] : linings ? [-0.45, back * 0.75, 0.5] : [-0.6, back * 0.5, 0.62],
  };
}
