import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { Vector3 } from 'three';
import { newAssembly, resolvePart, type AssemblyDocument, type MeasuredReference, type Proposal } from '../../precision/documents';
import { acceptProposals, editProposal } from '../../precision/proposals';
import { ovalAround, ovalSized } from '../armShape';
import { proposeCuff } from '../cuff';
import { useSteadyDocuments } from '../fields';
import { withReference } from '../reference';
import { SAMPLE_ARMS } from '../sample/arms';
import { sampleReference } from '../sample/reference';
import { ASSIST_DEFAULTS, assistFigures, closureAt, settingsProblem, SPRINGS } from './assist';
import { cableLength, poseAt } from './device';
import { FINGERS, fingertip, handModel, handProblem, poseHand, toRadians } from './handShape';
import { assistFor, wornWith, GROUPS, handAssistPlan, handAssistRecord, handAssistSettingsOf, isHandAssistEdited, proposeHandAssist, springLabel, updateHandAssist } from './parts';
import { handScene, simAt } from './sim';
import { forearmSections, restView, simFrame, simView } from './view';
import { skinClearance } from './skin';
import { relaxedPull, wristPullN } from './wristPull';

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
/** An arm wearing the accepted cuff, ready for the hand assist. */
const cuffed = (reference: MeasuredReference) => acceptAll(proposeCuff(withReference(newAssembly('Arm'), reference)));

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

describe('the wrist works the cables', () => {
  const reference = typedIn('arm-12');
  const { layout, tables, figures } = assistFor(cuffed(reference), ASSIST_DEFAULTS);

  it('pulls each cable as the wrist goes up, so wrist up opens the hand and wrist down lets it close', () => {
    const { model } = layout;
    for (const finger of FINGERS) {
      const length = (degrees: number) => cableLength(layout, finger, poseAt(model, toRadians(degrees), 1));
      expect(length(30)).toBeGreaterThan(length(0) + 10);
      expect(length(0)).toBeGreaterThan(length(-25));
      const closure = (degrees: number) => closureAt(tables, finger, toRadians(degrees));
      expect(closure(-25)).toBeGreaterThan(0.95);
      expect(closure(10)).toBeLessThan(closure(-10));
      expect(closure(ASSIST_DEFAULTS.wristRaiseDeg)).toBeLessThan(0.05);
    }
    // About three quarters of a millimetre of cable a degree, within what a wrist can give.
    expect(figures.perDegreeMm[0]).toBeGreaterThan(0.5);
    expect(figures.perDegreeMm[1]).toBeLessThan(1.2);
  });

  it('sets the springs into the cuff, clear of its ends, and picks one that keeps the cables taut and the hand at rest', () => {
    const { cuff } = wornWith(cuffed(reference));
    expect(layout.housing.fromMm).toBeGreaterThan(cuff.layout.fromMm + 4);
    expect(layout.housing.fromMm + 60).toBeLessThan(cuff.layout.toMm);
    expect(figures.chosen).toBe(true);
    expect(SPRINGS).toContain(figures.spring);
    const passes = (id: string) => figures.checks.find(check => check.id === id)?.pass;
    expect([passes('finger-force'), passes('rests-closed'), passes('steady-pressure')]).toEqual([true, true, true]);
    expect(figures.checks.every(check => check.basis.length > 10)).toBe(true);
  });

  it('refuses settings out of range in plain words', () => {
    expect(settingsProblem(ASSIST_DEFAULTS)).toBeNull();
    expect(settingsProblem({ ...ASSIST_DEFAULTS, wristRaiseDeg: 120 })).toMatch(/wrist/i);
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
  const { layout, figures } = assistFor(cuffed(reference), ASSIST_DEFAULTS);

  it('adds to the pull the cable must give, the most on the finger the wrist curls most', () => {
    const pull = (degrees: number) => wristPullN(layout, 'middle', degrees);
    expect(pull(0)).toBe(0);
    expect(pull(35)).toBeGreaterThan(pull(20));
    const [index, middle, ring] = ['index', 'middle', 'ring'].map(finger => figures.fingers.find(item => item.finger === finger)!);
    // Typed from the table for the median hand: a third to two thirds of a newton on the middle finger, next to none on the ring finger.
    expect(middle!.wristPullN).toBeGreaterThan(0.3);
    expect(middle!.wristPullN).toBeLessThan(0.8);
    expect(middle!.wristPullN).toBeGreaterThan(index!.wristPullN);
    expect(ring!.wristPullN).toBeLessThan(0.01);
    // The pull is added to the cable's: the ring takes the pull that straightens the finger plus the wrist's, and the
    // worst cable tension, typed from the run, is the median hand's 3.81 N (2.7 N before the wrist's pull was counted, 3.7 N before the knuckle radii were read from the lifelike skin).
    const ringAnchor = layout.rings.find(ring => ring.digit === 'middle' && ring.role === 'anchor')!;
    expect(middle!.opening.anchorKPa).toBeCloseTo((ASSIST_DEFAULTS.openPullN + middle!.wristPullN) / (ringAnchor.lengthMm * ringAnchor.skinMm) * 1000, 6);
    expect(Math.max(...figures.fingers.map(item => item.openTensionN))).toBeCloseTo(3.81, 1);
    expect(figures.checks.find(check => check.id === 'wrist-effort')!.text).toMatch(/relaxed wrist’s own pull shutting the fingers/);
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

  it('keeps every cable outside the skin, and fails it when the eyelets sit on the bone', () => {
    expect(figures.checks.find(check => check.id === 'nothing-through-skin')).toMatchObject({ pass: true });
    expect(skinClearance(layout, toRadians(35)).clearMm).toBeGreaterThan(2);
    // The tie and the eyelet moved down onto the bone's own axis: the cable then runs through the finger.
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
    expect(worn0.labels.map(label => label.text)).toEqual(expect.arrayContaining(['Finger rings, soft-lined', 'Cables', 'Back-of-hand piece', 'Constant-force springs', 'Forearm cuff']));
    expect(worn0.cables).toHaveLength(FINGERS.length);
    const linings = scene.steps.find(step => step.id === 'linings')!;
    const out = simView(scene, simAt(scene, (linings.fromS + linings.toS) / 2), forearm);
    expect(out.labels.map(label => label.text)).toEqual(['Ring linings out', 'Back-of-hand lining out']);
    expect(out.cup).toBeNull();
    expect(out.opacity).toBeLessThan(0.5);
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
