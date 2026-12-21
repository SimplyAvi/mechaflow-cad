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
import { ASSIST_DEFAULTS, closureAt, settingsProblem, SPRINGS } from './assist';
import { cableLength, poseAt } from './device';
import { FINGERS, fingertip, handModel, handProblem, poseHand, toRadians } from './handShape';
import { assistFor, wornWith, GROUPS, handAssistPlan, handAssistRecord, handAssistSettingsOf, isHandAssistEdited, proposeHandAssist, springLabel, updateHandAssist } from './parts';
import { handScene, simAt } from './sim';
import { forearmSections, restView, simFrame, simView } from './view';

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
