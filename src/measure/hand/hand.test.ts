import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { Matrix4, Vector3 } from 'three';
import { newAssembly, resolvePart, type AssemblyDocument, type MeasuredReference, type Proposal } from '../../precision/documents';
import { acceptProposals, editProposal } from '../../precision/proposals';
import { AXIS_HEIGHT_MM, ovalAround, ovalPoint, ovalSized } from '../armShape';
import { placedCuff, proposeCuff } from '../cuff';
import { useSteadyDocuments } from '../fields';
import { withReference } from '../reference';
import { SAMPLE_ARMS } from '../sample/arms';
import { sampleReference } from '../sample/reference';
import { ASSIST_DEFAULTS, assistFigures, coilSlideMm, settingsProblem, SPRINGS } from './assist';
import {
  backClearance, cableLength, cablePath, PIECE, poseAt, pulleyMiddle, strapInPalmMm, thumbStrap, WRIST_DOWN_DEG, WRIST_LOWEST_DEG,
} from './device';
import { FINGERS, fingertip, handModel, handProblem, poseHand, toRadians } from './handShape';
import {
  assistFor, wornWith, GROUPS, handAssistPlan, handAssistRecord, handAssistSettingsOf, isHandAssistEdited, PALM_CUFF_NEEDED, placeOf, proposeHandAssist,
  springLabel, updateHandAssist,
} from './parts';
import { handScene, simAt } from './sim';
import { forearmSections, restView, simFrame, simView } from './view';
import { skinClearance } from './skin';
import { relaxedPull, wristTorqueNm } from './wristPull';
import { WRIST_EXTENSION_MAX_DEG } from './myoJoints';

/** A sample arm's true sizes typed in as readings, with its hand, as a quick stand-in for photo measuring. */
function typedIn(id: string, hand?: { lengthMm: number; breadthMm: number }): MeasuredReference {
  const arm = SAMPLE_ARMS.find(item => item.id === id)!;
  const reference = sampleReference(arm, '2026-12-21');
  reference.readings = arm.stations.filter(station => station.atMm >= 10 && station.atMm <= 220).map((station, i) => ({
    id: `r${i}`, distanceMm: station.atMm, widthMm: 2 * station.halfWidthMm,
    circumferenceMm: ovalAround(ovalSized(2 * station.halfWidthMm, 2 * station.halfDepthMm)), method: null,
  }));
  reference.hand = hand ?? { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
  return reference;
}
const acceptAll = (assembly: AssemblyDocument) =>
  acceptProposals(assembly, (assembly.proposals as Proposal[]).filter(item => item.status === 'pending').map(item => item.id));
/** An arm wearing the accepted cuff, open along the palm side, ready for the hand assist. */
const cuffed = (reference: MeasuredReference, openOn: 'palm' | 'back' = 'palm') => acceptAll(proposeCuff(withReference(newAssembly('Arm'), reference), { openOn }));

describe('the hand', () => {
  it('asks for sizes a hand can have', () => {
    expect(handProblem(undefined)).toMatch(/Type the hand’s length/);
    expect(handProblem({ lengthMm: 90, breadthMm: 70 })).toMatch(/120 to 260 mm long/);
    expect(handProblem({ lengthMm: 180, breadthMm: 140 })).toMatch(/across the knuckles/);
    expect(handProblem({ lengthMm: 130, breadthMm: 100 })).toMatch(/not that broad/);
    expect(handProblem({ lengthMm: 189, breadthMm: 87 })).toBeNull();
  });

  it('is drawn to its sizes, the thumb on the side of the arm it is on, and closes when stuck', () => {
    const right = typedIn('arm-12');
    const small = handModel({ lengthMm: 160, breadthMm: 75 }, right), large = handModel({ lengthMm: 210, breadthMm: 95 }, right);
    const reach = (model: typeof small) => fingertip(model, poseHand(model, poseAt(model, 0, 0)), 'middle').x;
    expect(reach(large)).toBeLessThan(reach(small) - 30);
    const left = handModel({ lengthMm: 189, breadthMm: 87 }, { ...right, arm: right.arm === 'left' ? 'right' : 'left' });
    expect(left.toThumb).toBe(-handModel({ lengthMm: 189, breadthMm: 87 }, right).toThumb);
    // Stuck closed, the fingertip curls back toward the palm.
    const model = handModel({ lengthMm: 189, breadthMm: 87 }, right);
    expect(fingertip(model, poseHand(model, poseAt(model, 0, 1)), 'index').x).toBeGreaterThan(reach(model) + 60);
  });
});

// The captain's ruling on the hand assist: the cables run along the back of the hand and the forearm and pull back to
// open the fingers, so the wearer pushes forward to close the hand and lets go to open it, with the palm clear.
describe('the springs open the hand and the wearer closes it', () => {
  const reference = typedIn('arm-12');
  const { layout, tables, figures } = assistFor(cuffed(reference), ASSIST_DEFAULTS);

  it('runs every cable over the back of the hand, the wrist and the forearm, never the palm', () => {
    const rest = poseHand(layout.model, poseAt(layout.model, 0, 0));
    for (const finger of FINGERS) {
      const { points } = cablePath(layout, finger, rest);
      // The arm lies level with its back up, so the palm side is everything below the forearm's axis.
      expect(Math.min(...points.map(point => point.z))).toBeGreaterThan(AXIS_HEIGHT_MM + 10);
      // From the tie on the finger to the coil past the wrist, toward the elbow.
      expect(points[0]!.x).toBeLessThan(-100);
      expect(points.at(-1)!.x).toBeGreaterThan(30);
    }
    // Where a cable could cross toward the palm: round the knuckles as the hand closes, and over the wrist as it bends
    // down as far as it goes in use or rises. Each part of the path is held to the back of what it crosses there.
    const into = (frame: Matrix4) => {
      const back = frame.clone().invert();
      return (point: Vector3) => point.clone().applyMatrix4(back);
    };
    for (const [wristDeg, closure] of [[0, 1], [WRIST_DOWN_DEG, 1], [WRIST_DOWN_DEG, 0], [ASSIST_DEFAULTS.wristRaiseDeg, 0], [ASSIST_DEFAULTS.wristRaiseDeg, 1]] as const) {
      const posed = poseHand(layout.model, poseAt(layout.model, toRadians(wristDeg), closure));
      for (const finger of FINGERS) {
        const path = cablePath(layout, finger, posed), { points } = path;
        if (closure === 1) expect(path.wrapRad).toBeGreaterThan(0);
        // Round the middle knuckle: on the back of the bones either side of it, above one or the other's axis.
        const [firstBone, middleBone] = [into(posed.fingers[finger][0]), into(posed.fingers[finger][1])];
        for (const point of points.slice(1, path.tipAt)) expect(Math.max(firstBone(point).z, middleBone(point).z)).toBeGreaterThan(0);
        // From the tine's tip along the back-of-hand piece: above the knuckle.
        const hand = into(posed.hand), knuckleZ = layout.model.fingers[finger].knuckle.z;
        for (const point of points.slice(path.tipAt, path.leavesHandAt + 1)) expect(hand(point).z).toBeGreaterThan(knuckleZ);
        // From the hand over the back of the wrist to its spring, along every straight run too: above the wrist's axis.
        const forearm = into(posed.forearm), run = points.slice(path.leavesHandAt);
        for (const [i, from] of run.slice(0, -1).entries()) {
          for (let share = 0; share <= 1; share += 0.125) expect(forearm(from.clone().lerp(run[i + 1]!, share)).z).toBeGreaterThan(layout.model.wristAxis.z);
        }
      }
    }
    expect(figures.checks.find(check => check.id === 'palm-clear')).toMatchObject({ pass: true });
  });

  // The captain's ruling: the cables and every cable part run along the back of the hand, wrist and forearm only, so
  // nothing in the palm or under the wrist gets in the way of using the hand.
  it('keeps every cable part and the thumb strap off the palm and the underside of the wrist, on either hand and any size', () => {
    for (const [id, side] of [['arm-01', 'left'], ['arm-24', 'left'], ['arm-14', 'right']] as const) {
      const worn = assistFor(cuffed({ ...typedIn(id), arm: side }), ASSIST_DEFAULTS);
      const rest = poseHand(worn.layout.model, poseAt(worn.layout.model, 0, 0));
      expect(worn.figures.checks.find(check => check.id === 'palm-clear'), id).toMatchObject({ pass: true, label: 'Nothing in the palm or under the wrist' });
      expect(backClearance(worn.layout, toRadians(WRIST_LOWEST_DEG), toRadians(WRIST_EXTENSION_MAX_DEG)).heightMm, id).toBeGreaterThan(0);
      // The strap the view draws ends on the back of the hand piece, above the hand's middle, and never under the palm.
      const strap = restView(worn.layout.model, worn.layout).strap!;
      expect(strap[1].clone().applyMatrix4(rest.hand.clone().invert()).z, id).toBeGreaterThan(AXIS_HEIGHT_MM);
      expect(strapInPalmMm(worn.layout, rest, strap), id).toBe(0);
    }
  });

  it('fails the palm check for a cable under the wrist, a pulley on the palm side or the housing under the forearm, and measures a strap across the palm', () => {
    const palm = (moved: typeof layout) => checksFor(moved).find(check => check.id === 'palm-clear')!;
    const checksFor = (moved: typeof layout) => assistFigures(moved, ASSIST_DEFAULTS, tables).checks;
    const middle = (point: Vector3) => point.setZ(2 * AXIS_HEIGHT_MM - point.z);
    // The route the standard before HS-3 took: the index finger's cable crossing under the wrist to a spring under the
    // forearm.
    const underWrist = { ...layout, routes: { ...layout.routes, index: layout.routes.index.map(point => point.frame === 'forearm' ? { ...point, local: middle(point.local.clone()) } : point) } };
    expect(palm(underWrist)).toMatchObject({ pass: false, text: expect.stringMatching(/^The index finger’s cable sits [\d.]+ mm under the middle of the (wrist|forearm), with the wrist at/) });
    // The index finger's tine pulley turned down under the hand.
    const { pulleys } = layout.handPiece, tip = pulleys.index.tip.clone().setPosition(middle(new Vector3().setFromMatrixPosition(pulleys.index.tip)));
    const pulleyDown = { ...layout, handPiece: { ...layout.handPiece, pulleys: { ...pulleys, index: { ...pulleys.index, tip } } } };
    expect(palm(pulleyDown)).toMatchObject({ pass: false, text: expect.stringMatching(/^The index finger’s (tine pulley|cable) sits [\d.]+ mm below the middle of the hand, on the palm side/) });
    // The spring housing wrapped on round the sides under the forearm, with no cable in it there.
    const housingRound = { ...layout, housing: { ...layout.housing, sections: layout.housing.sections.map(section => ({ ...section, spanDeg: [-30, 210] as [number, number] })) } };
    expect(palm(housingRound)).toMatchObject({ pass: false, text: expect.stringMatching(/^The spring housing sits [\d.]+ mm under the middle of the forearm\./) });
    // The thumb strap as it was drawn before, from the thumb's ring across the palm to the little-finger edge of the
    // back-of-hand piece, runs under at least half the palm's width.
    const rest = poseHand(layout.model, poseAt(layout.model, 0, 0)), { handPiece } = layout;
    const [u, v] = ovalPoint(handPiece.oval, handPiece.shellDeg[0] * Math.PI / 180, PIECE.handGapMm + PIECE.handWallMm);
    const littleEdge = new Vector3(handPiece.lengthMm / 2, layout.ulnar * u, v)
      .applyMatrix4(new Matrix4().makeRotationZ(handPiece.turnRad).setPosition(handPiece.originX, 0, AXIS_HEIGHT_MM)).applyMatrix4(rest.hand);
    expect(strapInPalmMm(layout, rest, [thumbStrap(layout, rest)[0], littleEdge])).toBeGreaterThan(layout.model.palm.widthMm / 2);
  });

  it('pays cable out as a finger closes and bends the wrist down, so the spring pulls it back toward the elbow to open it', () => {
    const { model } = layout;
    for (const finger of FINGERS) {
      const length = (degrees: number, closure: number) => cableLength(layout, finger, poseAt(model, toRadians(degrees), closure));
      // A closed finger wraps its cable round three joints on their backs: tens of millimetres more.
      expect(length(0, 1)).toBeGreaterThan(length(0, 0) + 30);
      expect(length(-30, 0)).toBeGreaterThan(length(0, 0));
      expect(length(20, 0)).toBeLessThan(length(0, 0));
      // The carrier is drawn toward the wrist as the finger closes and back toward the elbow as it opens.
      const coilX = (closure: number) => pulleyMiddle(layout, finger, coilSlideMm(tables, finger, 0, closure)).x;
      expect(coilX(0)).toBeGreaterThan(coilX(1) + 30);
    }
  });

  // The captain's choice on this change's plan: a pulley at each spring, so the longer cable a tine pays out fits the
  // forearm piece.
  it('draws each carrier half as far as its finger pays out cable, round a pulley that takes about half the spring’s pull', () => {
    const { model } = layout;
    for (const finger of FINGERS) {
      const paidOut = cableLength(layout, finger, poseAt(model, 0, 1)) - cableLength(layout, finger, poseAt(model, 0, 0));
      const rolled = pulleyMiddle(layout, finger, coilSlideMm(tables, finger, 0, 0)).distanceTo(pulleyMiddle(layout, finger, coilSlideMm(tables, finger, 0, 1)));
      expect(rolled).toBeCloseTo(paidOut / 2, 0);
    }
    // The two legs share the spring's pull, and the bearing passes 98% of the tension round it (The Crosby Group's
    // sheave table), so the finger's leg gets at most 0.98 / 1.98 of it, less again for the bends on the way.
    expect(figures.restN).toBeLessThan(figures.spring.forceN * 0.98 / 1.98);
  });

  it('opens the hand by the springs alone and lets the wearer close it with their grip, with the lightest spring that does', () => {
    expect(figures.openSpareN).toBeGreaterThanOrEqual(0);
    expect(figures.closeN).toBeLessThanOrEqual(ASSIST_DEFAULTS.gripN);
    expect(figures.chosen).toBe(true);
    expect(figures.spring).toBe(figures.springs.find(option => option.opens)!.spring);
    const passes = (id: string) => figures.checks.find(check => check.id === id)?.pass;
    expect([passes('springs-open'), passes('close-effort'), passes('finger-force'), passes('steady-pressure')]).toEqual([true, true, true, true]);
    expect(figures.checks.every(check => check.basis.length > 10)).toBe(true);
    // A grip weaker than the springs fails, and says so.
    const weak = assistFigures(layout, { ...ASSIST_DEFAULTS, gripN: 0.5 }, tables).checks.find(check => check.id === 'close-effort')!;
    expect(weak.pass).toBe(false);
  });

  it('sets the springs into the back of the forearm piece, clear of its ends', () => {
    const { cuff } = wornWith(cuffed(reference));
    expect(layout.housing.fromMm).toBeGreaterThan(cuff.layout.fromMm + 4);
    expect(layout.housing.fromMm + layout.housing.lengthMm).toBeLessThan(cuff.layout.toMm);
  });

  it('needs the cuff open along the palm side, since the springs ride on its back', () => {
    expect(() => assistFor(cuffed(reference, 'back'), ASSIST_DEFAULTS)).toThrow(PALM_CUFF_NEEDED);
  });

  it('refuses settings out of range in plain words', () => {
    expect(settingsProblem(ASSIST_DEFAULTS)).toBeNull();
    expect(settingsProblem({ ...ASSIST_DEFAULTS, wristRaiseDeg: 120 })).toMatch(/wrist/i);
    expect(settingsProblem({ ...ASSIST_DEFAULTS, gripN: 0 })).toMatch(/grip/i);
  });
});

describe('the relaxed wrist pulls the fingers shut', () => {
  // A relaxed MyoHand with its wrist raised 40° curls its middle finger's knuckle 12° and middle joint 14° beyond where
  // they rest with the wrist level (14° and 14° from straight), which the cable must beat.
  it('curls a relaxed middle finger as the wrist rises, and not as it goes down', () => {
    const up = relaxedPull('middle', 40);
    expect(up.curlDeg[0]).toBeCloseTo(12.3, 0);
    expect(up.curlDeg[1]).toBeCloseTo(14.3, 0);
    expect(relaxedPull('middle', 0)).toEqual({ torqueNm: [0, 0], curlDeg: [0, 0] });
    expect(relaxedPull('middle', -28).curlDeg[0]).toBeLessThan(1);
    // Beyond the 45° MyoHand's wrist goes, the pull is held at its last figure.
    expect(relaxedPull('middle', 70)).toEqual(relaxedPull('middle', 45));
    // Between two rows of the table it is in between.
    expect(relaxedPull('middle', 37.5).torqueNm[0]).toBeGreaterThan(relaxedPull('middle', 35).torqueNm[0]);
    expect(relaxedPull('middle', 37.5).torqueNm[0]).toBeLessThan(relaxedPull('middle', 40).torqueNm[0]);
  });

  const reference = typedIn('arm-12');
  // The wrist raised 35° in use, where the table's rows below are read.
  const { layout, figures } = assistFor(cuffed(reference), { ...ASSIST_DEFAULTS, wristRaiseDeg: 35 });

  it('adds to the pull the cable must give, the most on the finger the wrist curls most', () => {
    const torque = (degrees: number) => wristTorqueNm(layout, 'middle', degrees);
    expect(torque(0)).toEqual([0, 0]);
    expect(torque(35)[0]).toBeGreaterThan(torque(20)[0]);
    const [index, middle, ring] = ['index', 'middle', 'ring'].map(finger => figures.fingers.find(item => item.finger === finger)!);
    // Typed from the table for the median hand: MyoHand's middle finger is pulled 0.0066 N·m at its knuckle at 35°, about
    // 0.008 N·m at this hand's size, which the cable beats over a lever of 44 to 60 mm: a tenth to a fifth of a newton.
    // Next to none on the ring finger.
    expect(middle!.wristPullN).toBeGreaterThan(0.1);
    expect(middle!.wristPullN).toBeLessThan(0.25);
    expect(middle!.wristPullN).toBeGreaterThan(index!.wristPullN);
    expect(ring!.wristPullN).toBeLessThan(0.01);
    // The springs must beat it on top of the stuck finger's stiffness, and say so.
    expect(figures.checks.find(check => check.id === 'springs-open')!.text).toMatch(/relaxed wrist’s own pull shutting the fingers/);
  });

  it('holds every joint in MyoHand’s range, and says which is out when the wrist is raised past its own', () => {
    expect(figures.checks.find(check => check.id === 'joint-ranges')).toMatchObject({ pass: true });
    // A wrist goes about 70° (AAOS joint motion chart); MyoHand's own stops at 45°, past which the pull is held.
    const at60 = assistFigures(layout, { ...ASSIST_DEFAULTS, wristRaiseDeg: 60 }).checks.find(item => item.id === 'joint-ranges')!;
    expect(at60.pass).toBe(true);
    expect(at60.text).toMatch(/MyoHand's own wrist stops at 45°.*held at its 45° figure/);
    expect(relaxedPull('middle', 60)).toEqual(relaxedPull('middle', 45));
    const at80 = assistFigures(layout, { ...ASSIST_DEFAULTS, wristRaiseDeg: 80 }).checks.find(item => item.id === 'joint-ranges')!;
    expect(at80.pass).toBe(false);
    expect(at80.text).toMatch(/wrist is raised 80° but a wrist goes 70° up at most/);
  });

  it('keeps every cable outside the skin, and fails it when the tie sits on the bone', () => {
    expect(figures.checks.find(check => check.id === 'nothing-through-skin')).toMatchObject({ pass: true });
    expect(skinClearance(layout, toRadians(35)).clearMm).toBeGreaterThan(2);
    // The tie moved down onto the bone's own axis: the cable then runs through the finger.
    const sunk = { ...layout, routes: Object.fromEntries(FINGERS.map(finger => [finger, layout.routes[finger].map(point => /^\w+:\d$/.test(point.frame) ? { ...point, local: point.local.clone().setZ(0) } : point)])) as typeof layout.routes };
    const check = assistFigures(sunk, ASSIST_DEFAULTS).checks.find(item => item.id === 'nothing-through-skin')!;
    expect(check.pass).toBe(false);
    expect(check.text).toMatch(/cable passes [\d.]+ mm into the skin/);
  });
});

describe('the hand assist parts', () => {
  const reference = typedIn('arm-12');
  const proposed = proposeHandAssist(cuffed(reference), ASSIST_DEFAULTS);

  it('is proposed in its groups, linings after what they line, and keeps its settings', () => {
    const pending = (proposed.proposals as Proposal[]).filter(item => item.status === 'pending');
    expect(pending.map(item => item.id.split(':').at(-1))).toEqual([...GROUPS]);
    const worn = acceptAll(proposed);
    expect(handAssistSettingsOf(worn)).toEqual(ASSIST_DEFAULTS);
    expect(handAssistPlan(worn, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], edited: [], moved: [], missing: [] });
  });

  // The captain asked for one 3D-printed piece round the forearm.
  it('makes the forearm piece one print in the cuff shell’s place, the springs’ housing on its back, the liner beside it', () => {
    const worn = acceptAll(proposed);
    const names = worn.instances.map(instance => resolvePart(worn, instance.reference).name);
    expect(names.filter(name => name === 'Forearm piece')).toHaveLength(1);
    expect(names).not.toContain('Forearm cuff shell');
    const cuff = placedCuff(worn, reference.id, []);
    expect(cuff.map(item => [item.role, item.part.name]).sort()).toEqual([['liner', 'Cuff liner'], ['shell', 'Forearm piece']]);
    const piece = cuff.find(item => item.role === 'shell')!.part;
    expect(piece.features.filter(feature => feature.kind === 'loft').map(feature => feature.name)).toEqual(expect.arrayContaining(['Spring housing', 'End wall']));
    // The lanes and coil pockets are cut into the housing's own profiles, not by cuts into the built solid, so no cut is a tray or a cavity.
    expect(piece.features.filter(feature => feature.kind === 'cut' && /\/(tray|cavity)$/.test(feature.id))).toHaveLength(0);
    expect(piece.features.filter(feature => feature.kind === 'cut' && /hole$/.test(feature.id))).toHaveLength(2 * FINGERS.length);
  });

  it('keeps the numbers changed in review, so the parts built from them are not called stale', () => {
    const chosen = assistFor(proposed, ASSIST_DEFAULTS).figures.spring.itemId;
    const other = SPRINGS.find(item => item.itemId !== chosen)!.itemId;
    const rings = (proposed.proposals as Proposal[]).find(item => item.id.endsWith(':rings'))!;
    const worn = acceptAll(editProposal(proposed, rings.id, { 'hand.wristRaise': 45, 'hand.spring': springLabel(other) }));
    const settings = handAssistSettingsOf(worn);
    expect(settings).toEqual({ ...ASSIST_DEFAULTS, wristRaiseDeg: 45, springItemId: other });
    expect(handAssistPlan(worn, [], settings)).toMatchObject({ stale: [], edited: [], moved: [], missing: [] });
    const updated = updateHandAssist(worn, [], { ...settings, graspsPerDay: 300 });
    expect(handAssistSettingsOf(updated)).toEqual({ ...settings, graspsPerDay: 300 });
  });

  it('remakes what a new hand size changes, and keeps a part edited by hand unless asked', () => {
    let worn = acceptAll(proposed);
    const ring = worn.instances.find(instance => handAssistRecord(resolvePart(worn, instance.reference))?.piece === 'anchor-ring')!;
    const part = resolvePart(worn, ring.reference);
    const edited = { ...part, name: 'My ring', versionId: 'my-ring' };
    worn = { ...worn, parts: [...worn.parts, edited], instances: worn.instances.map(item => item.id === ring.id ? { ...item, reference: { ...item.reference, versionId: 'my-ring' } } : item) };
    expect(isHandAssistEdited(edited)).toBe(true);

    const bigger = withReference(worn, { ...reference, hand: { lengthMm: 200, breadthMm: 92 } });
    const plan = handAssistPlan(bigger, [], ASSIST_DEFAULTS);
    expect(plan.stale.length).toBeGreaterThan(0);
    expect(plan.edited.map(item => item.instance.id)).toEqual([ring.id]);
    const kept = updateHandAssist(bigger, [], ASSIST_DEFAULTS);
    expect(resolvePart(kept, kept.instances.find(item => item.id === ring.id)!.reference).name).toBe('My ring');
    expect(handAssistPlan(kept, [], ASSIST_DEFAULTS).stale.map(item => item.instance.id)).toEqual([ring.id]);
    const replaced = updateHandAssist(bigger, [], ASSIST_DEFAULTS, true);
    expect(handAssistPlan(replaced, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], moved: [], missing: [] });
  });

  // The captain's choice on this change's plan: a design whose coils turned on axles gets a carrier and a pulley for each.
  it('gives springs made to the last standard a carrier and a pulley in place of each axle when updated', () => {
    const worn = acceptAll(proposed);
    const kind = (instance: AssemblyDocument['instances'][number]) => placeOf(instance)?.key.split('#')[0];
    // As the last standard left them: the coils on axles, with no pulleys.
    const axles = worn.parts.map(part => handAssistRecord(part)?.piece === 'coil-carrier'
      ? { ...part, metadata: { ...part.metadata, handAssist: { ...handAssistRecord(part)!, piece: 'coil-axle' } } } : part);
    const before: AssemblyDocument = {
      ...worn, parts: axles,
      instances: worn.instances.filter(instance => kind(instance) !== 'pulley').map(instance => kind(instance) === 'coil-carrier'
        ? { ...instance, metadata: { ...instance.metadata, handAssist: { ...placeOf(instance)!, key: placeOf(instance)!.key.replace('coil-carrier', 'coil-axle') } } } : instance),
    };
    expect(handAssistPlan(before, [], ASSIST_DEFAULTS)).toMatchObject({ added: ['coil-carrier', 'pulley'], obsolete: expect.arrayContaining([expect.anything()]) });
    const updated = updateHandAssist(before, [], ASSIST_DEFAULTS);
    const kinds = updated.instances.map(kind);
    expect([kinds.filter(item => item === 'coil-axle').length, kinds.filter(item => item === 'coil-carrier').length, kinds.filter(item => item === 'pulley').length]).toEqual([0, 4, 4]);
    expect(handAssistPlan(updated, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], moved: [], missing: [], added: [], obsolete: [] });
  });

  // This change's plan: a hand assist made to HS-4, whose cables turned in an eyelet at each tine's tip and a hole in the
  // bridge, needs an update, which adds a pulley and its pin at each.
  it('gives a back-of-hand piece made to the last standard its pulleys and their pins when updated', () => {
    const worn = acceptAll(proposed);
    const kind = (instance: AssemblyDocument['instances'][number]) => placeOf(instance)?.key.split('#')[0];
    const before: AssemblyDocument = { ...worn, instances: worn.instances.filter(instance => kind(instance) !== 'sheave' && kind(instance) !== 'sheave-pin') };
    expect(handAssistPlan(before, [], ASSIST_DEFAULTS)).toMatchObject({ added: ['sheave', 'sheave-pin'] });
    const updated = updateHandAssist(before, [], ASSIST_DEFAULTS);
    const kinds = updated.instances.map(kind);
    // Two on each finger's cable: at the tine's tip and in the bridge.
    expect([kinds.filter(item => item === 'sheave').length, kinds.filter(item => item === 'sheave-pin').length]).toEqual([2 * FINGERS.length, 2 * FINGERS.length]);
    expect(handAssistPlan(updated, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], moved: [], missing: [], added: [], obsolete: [] });
  });

  it('puts the forearm piece in the shell’s place when an update makes the springs, keeping a shell edited by hand unless asked', () => {
    const springs = (proposed.proposals as Proposal[]).find(item => item.id.endsWith(':springs'))!;
    const made = acceptProposals(proposed, (proposed.proposals as Proposal[]).filter(item => item.status === 'pending' && item !== springs).map(item => item.id));
    const withoutSprings: AssemblyDocument = { ...made, proposals: (made.proposals as Proposal[]).filter(item => item.id !== springs.id) as AssemblyDocument['proposals'] };
    const shell = placedCuff(withoutSprings, reference.id, []).find(item => item.role === 'shell')!;
    const forearm = (assembly: AssemblyDocument) => assembly.instances.map(instance => [instance.id, resolvePart(assembly, instance.reference).name])
      .filter(([, name]) => ['Forearm cuff shell', 'My shell', 'Forearm piece'].includes(name!));

    expect(handAssistPlan(withoutSprings, [], ASSIST_DEFAULTS)).toMatchObject({ edited: [], missing: ['springs'] });
    expect(forearm(updateHandAssist(withoutSprings, [], ASSIST_DEFAULTS))).toEqual([[shell.instance.id, 'Forearm piece']]);

    const byHand: AssemblyDocument = { ...withoutSprings, parts: withoutSprings.parts.map(part => part.versionId === shell.part.versionId ? { ...part, name: 'My shell' } : part) };
    expect(handAssistPlan(byHand, [], ASSIST_DEFAULTS).edited.map(item => item.instance.id)).toEqual([shell.instance.id]);
    const kept = updateHandAssist(byHand, [], ASSIST_DEFAULTS);
    expect(forearm(kept)).toEqual([[shell.instance.id, 'My shell']]);
    expect(handAssistPlan(kept, [], ASSIST_DEFAULTS)).toMatchObject({ missing: [], edited: [{ instance: { id: shell.instance.id } }] });
    const replaced = updateHandAssist(byHand, [], ASSIST_DEFAULTS, true);
    expect(forearm(replaced)).toEqual([[shell.instance.id, 'Forearm piece']]);
    expect(handAssistPlan(replaced, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], edited: [], missing: [] });
  });
});

describe('the cup grab', () => {
  const reference = typedIn('arm-12');
  const worn = acceptAll(proposeHandAssist(cuffed(reference), ASSIST_DEFAULTS));
  const { layout, tables, figures } = assistFor(worn, ASSIST_DEFAULTS);
  const scene = handScene(layout.model, layout, tables, figures, ASSIST_DEFAULTS);
  const forearm = forearmSections(layout.model, reference);

  it('opens on the person wearing it, every piece named, and shows the linings out', () => {
    const worn0 = simView(scene, simAt(scene, 0.5), forearm);
    expect(worn0.forearm).not.toBeNull();
    expect(worn0.labels.map(label => label.text)).toEqual(expect.arrayContaining(['Finger rings, soft-lined', 'Cables', 'Back-of-hand piece', 'Constant-force springs', 'Forearm piece, one print']));
    expect(worn0.cables).toHaveLength(FINGERS.length);
    const linings = scene.steps.find(step => step.id === 'linings')!;
    const out = simView(scene, simAt(scene, (linings.fromS + linings.toS) / 2), forearm);
    expect(out.labels.map(label => label.text)).toEqual(['Ring linings out', 'Back-of-hand lining out']);
    expect(out.cup).toBeNull();
    expect(out.opacity).toBeLessThan(0.5);
  });

  it('closes round the cup by the wearer’s grip with the wrist held, and opens again by the springs on letting go', () => {
    const at = (stepId: string, share: number) => {
      const step = scene.steps.find(item => item.id === stepId)!;
      return simAt(scene, step.fromS + (step.toS - step.fromS) * share);
    };
    const closure = (state: ReturnType<typeof simAt>) => Math.max(...FINGERS.map(finger => state.pose.closure[finger]));
    expect(scene.steps.map(step => step.id)).toEqual(['worn', 'reach', 'close', 'lift', 'release', 'linings']);
    expect(closure(at('reach', 0.95))).toBe(0);
    const [gripping, gripped] = [at('close', 0.05), at('close', 0.95)];
    expect(gripped.pose.wristRad).toBeCloseTo(gripping.pose.wristRad, 6);
    expect(closure(gripped)).toBeGreaterThan(0.3);
    // Closing pays the cables out, so each coil rolls toward the wrist.
    for (const finger of FINGERS) expect(gripped.slideMm[finger]).toBeLessThan(gripping.slideMm[finger] - 5);
    expect(closure(at('release', 0.95))).toBeLessThan(0.05);
  });

  it('frames the person, then the hand and the cup', () => {
    const box = (stepId: string) => simFrame(scene, scene.steps.find(step => step.id === stepId)!, forearm);
    const size = (frame: ReturnType<typeof box>) => new Vector3(...frame.max).sub(new Vector3(...frame.min)).length();
    expect(size(box('worn'))).toBeGreaterThan(size(box('linings')));
    const close = box('close'), cup = scene.cup.at;
    expect(cup.x).toBeGreaterThan(close.min[0]);
    expect(cup.x).toBeLessThan(close.max[0]);
  });

  it('shows the hand at rest, open and see-through, before it is played', () => {
    const view = restView(layout.model, layout);
    expect(view.opacity).toBeLessThan(1);
    expect(view.cables).toHaveLength(FINGERS.length);
    expect(restView(layout.model, null).cables).toEqual([]);
  });
});

describe('useSteadyDocuments', () => {
  it('keeps the same list until a document changes', () => {
    const a = newAssembly('A'), b = newAssembly('B');
    const { result, rerender } = renderHook(({ documents }) => useSteadyDocuments(documents), { initialProps: { documents: [a, b] } });
    const first = result.current;
    rerender({ documents: [a, b] });
    expect(result.current).toBe(first);
    rerender({ documents: [a, { ...b, versionId: 'next' }] });
    expect(result.current).not.toBe(first);
  });
});
