// @vitest-environment node
/* The hand assist standard worked out for a small, a median and a large simulated hand: the same inputs give the same
 * design and code every time, any change to an input changes it, every step says what it decided and why, the
 * starting pull says where it comes from, and a design takes the steps in order as its pieces are made, a right hand
 * included.
 * The whole path in the app is the gate's hand-standard and hand-standard-right journeys. */
import { describe, expect, it } from 'vitest';
import { newAssembly, type Proposal } from '../../precision/documents';
import { withReference } from '../reference';
import type { SampleArm } from '../sample/arms';
import { updateCuff } from '../cuff';
import { ASSIST_DEFAULTS, SPRINGS, type HandAssistSettings } from './assist';
import { handAssistRecord, handAssistSettingsOf, springLabel, withHandAssistSettings } from './parts';
import { arm, assemblyFor, FAIL_AT_THE_START, LOOSER_FINGER, measured } from './standardTestSupport';
import { fitCuff, inputsOf, makeStep, standardDesign, standardProgress, STEPS, updateToStandard, type StandardInputs } from './standard';

const inputs = (arm: SampleArm, settings: Partial<HandAssistSettings> = {}): StandardInputs => {
  const found = inputsOf(assemblyFor(arm))!;
  return { ...found, settings: { ...found.settings, ...settings } };
};

/** Each hand, and what still fails on it for a wearer with a looser finger. */
const HANDS = [
  // The smallest hand's rings bear on so little skin that even the lightest spring presses it past the limits.
  { id: 'arm-01', size: 'small', looser: ['anchor-pressure', 'guide-pressure', 'knuckle-pressure', 'middle-knuckle-pressure', 'steady-pressure'] },
  { id: 'arm-12', size: 'median', looser: [] },
  { id: 'arm-24', size: 'large', looser: [] },
] as const;

const failing = (design: ReturnType<typeof standardDesign>) => design.figures.checks.filter(check => !check.pass).map(check => check.id);

describe('the hand assist standard', () => {
  it.each(HANDS)('gives $id ($size) the same design every time, and says plainly what fails at the start and for a looser finger', ({ id, looser }) => {
    const first = standardDesign(inputs(arm(id)));
    const again = standardDesign(inputs(arm(id)));
    expect(again.code).toBe(first.code);
    expect(again.code).toMatch(/^HS3-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(JSON.stringify(again.steps)).toBe(JSON.stringify(first.steps));
    expect(failing(first)).toEqual(FAIL_AT_THE_START);
    expect(first.passes).toBe(false);
    const measuredFinger = standardDesign(inputs(arm(id), LOOSER_FINGER));
    expect(failing(measuredFinger)).toEqual(looser);
    expect(measuredFinger.passes).toBe(looser.length === 0);
    // Nothing else is offered in the springs' place: the checks that fail say a clinician judges what follows.
    for (const check of [first, measuredFinger].flatMap(design => design.figures.checks).filter(item => !item.pass)) expect(check.text).toMatch(/a clinician should judge/);
  });

  // The captain's choice: the pull starts at a published stroke hand's stiffness, and the readout names its source.
  it('starts the pull that straightens a finger at a relaxed stroke hand’s 2 N, and says where that figure comes from', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    const measure = design.steps.find(step => step.id === 'measure')!;
    expect(measure.decided.find(item => item.label === 'Pull that straightens a finger')!.value).toEqual({ text: '2 N' });
    expect(measure.why.join(' ')).toContain('The starting pull, 2 N, is a relaxed stroke hand’s: about 0.03 N·m at each knuckle');
    const opens = (made: typeof design) => made.figures.checks.find(check => check.id === 'springs-open')!.basis;
    expect(opens(design)).toMatch(/^The pull that straightens a finger starts at 2\.00 N with the wrist level, a relaxed stroke hand’s: .*\(Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021, figure 3A\), over the 15 mm the cable runs above a median hand’s knuckle\. Measure the wearer’s\./);
    // A measured figure is the wearer's own, and no source is claimed for it.
    const typed = standardDesign(inputs(arm('arm-12'), LOOSER_FINGER));
    expect(opens(typed)).toMatch(/^Your figure for the pull that straightens a finger, 0\.40 N with the wrist level\./);
    expect(JSON.stringify(typed.steps)).not.toContain('Binder-Markey');
  });

  it('names this standard HS-3 in the code and in every part’s record, and still reads a part made before there were two', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    expect(design.code).toMatch(/^HS3-[0-9A-F]{4}-[0-9A-F]{4}$/);
    for (const piece of design.pieces.filter(item => item.kind !== 'spring')) expect(handAssistRecord(piece.part)?.standard, `the ${piece.kind}'s record`).toBe('HS-3');
    const { standard: _later, ...before } = handAssistRecord(design.pieces[0]!.part)!;
    expect(handAssistRecord({ ...design.pieces[0]!.part, metadata: { handAssist: before } })).not.toBeNull();
  });

  // The plan the captain approved: the standard becomes HS-3, and HS-2 designs still open.
  describe('a design made to HS-2', () => {
    // What HS-2 saved with every design, read from one it made for arm-12: its starting figures, kept as if typed,
    // and the wrist's lift that only HS-2 asked for.
    const HS2_SAVED = { openPullN: 1.2, wristEffortNm: 1, wristRaiseDeg: 35, springItemId: null, graspsPerDay: 100 };
    const HS2_PARAMETERS = [
      { name: 'hand.openPull', label: 'Pull that straightens a finger, N', value: 1.2, unit: null, basis: 'edited' },
      { name: 'hand.wristEffort', label: 'Comfortable wrist lift, N·m', value: 1, unit: null, basis: 'edited' },
      { name: 'hand.wristRaise', label: 'Comfortable wrist raise, degrees', value: 35, unit: null, basis: 'edited' },
      { name: 'hand.grasps', label: 'Grasps a day', value: 100, unit: null, basis: 'edited' },
      { name: 'hand.spring', label: 'Spring', value: 'Chosen by the design', unit: null, basis: 'edited' },
    ];
    /** A design for arm-12 made to this standard, every piece made. */
    const made = () => {
      let assembly = fitCuff(assemblyFor(arm('arm-12')));
      for (const step of ['rings', 'cables', 'springs'] as const) assembly = makeStep(assembly, step);
      return assembly;
    };
    const madeToHs2 = (saved: Record<string, unknown>) => {
      const assembly = made();
      const kept = assembly.metadata.handAssistSettings as { measurementId: string; groupId: string };
      const parameters = HS2_PARAMETERS.map(item => item.name === 'hand.openPull' ? { ...item, value: saved.openPullN } : item);
      return {
        ...assembly, metadata: { ...assembly.metadata, handAssistSettings: { ...kept, settings: saved } },
        proposals: (assembly.proposals as Proposal[]).map(item => item.source.recipeId === 'hand-assist' ? { ...item, source: { ...item.source, parameters } } : item),
      } as typeof assembly;
    };

    it('starts from this standard’s figures when it kept HS-2’s starting ones, and is this standard’s design once updated', () => {
      const assembly = madeToHs2(HS2_SAVED);
      expect(handAssistSettingsOf(assembly)).toEqual(ASSIST_DEFAULTS);
      const updated = updateToStandard(assembly, []);
      expect(standardDesign(inputsOf(updated)!).code).toBe(standardDesign(inputsOf(made())!).code);
    });

    it('keeps a figure typed for the wearer, and leaves the wrist’s lift behind', () => {
      expect(handAssistSettingsOf(madeToHs2({ ...HS2_SAVED, openPullN: 0.8 })))
        .toEqual({ openPullN: 0.8, gripN: ASSIST_DEFAULTS.gripN, wristRaiseDeg: 35, springItemId: null, graspsPerDay: 100 });
    });
  });

  it('says for every step what it decided and why, in order', () => {
    const design = standardDesign(inputs(arm('arm-12'), LOOSER_FINGER));
    expect(design.steps.map(step => step.id)).toEqual(STEPS.map(step => step.id));
    expect(design.steps.map(step => step.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const step of design.steps) {
      expect(step.decided.length, step.id).toBeGreaterThan(0);
      expect(step.why.length, step.id).toBeGreaterThan(0);
    }
    const rings = design.steps.find(step => step.id === 'rings')!;
    // Two rings on each finger and one on the thumb, each made round its lining.
    expect(rings.tables[0]!.rows).toHaveLength(9);
    const springs = design.steps.find(step => step.id === 'springs')!;
    expect(springs.tables[0]!.rows).toHaveLength(3);
    // For this wearer the spring used is the lightest that opens the hand, and it is within every limit.
    const used = design.springs.find(option => option.used)!;
    expect(used.fits).toBe(true);
    expect(design.springs.filter(option => option.opens && option.spring.forceN < used.spring.forceN)).toEqual([]);
    // The cuff opens along the palm side, so its shell, the forearm piece, carries the springs on its back.
    expect(design.inputs.cuff.openOn).toBe('palm');
  });

  it('changes the design code when any input changes', () => {
    const base = standardDesign(inputs(arm('arm-12'))).code;
    const broader = assemblyFor(arm('arm-12'));
    broader.measuredReference!.hand = { lengthMm: 193, breadthMm: 89 };
    expect(standardDesign(inputsOf(broader)!).code).not.toBe(base);
    expect(standardDesign(inputs(arm('arm-12'), { graspsPerDay: 101 })).code).not.toBe(base);
    expect(standardDesign(inputs(arm('arm-12'), { springItemId: 'constant-force-1845n2' })).code).not.toBe(base);
    // Three people, three designs.
    expect(new Set(HANDS.map(hand => standardDesign(inputs(arm(hand.id))).code)).size).toBe(3);
  });

  it('says when no spring opens a hand, and uses the strongest the table marks as used', () => {
    // A pull of 12 N to straighten a finger: more than even the strongest, 3.56 N spring gives at a middle ring.
    const design = standardDesign(inputs(arm('arm-12'), { openPullN: 12 }));
    expect(design.springs.some(option => option.opens)).toBe(false);
    expect(design.figures.spring.forceN).toBe(3.56);
    const springs = design.steps.find(step => step.id === 'springs')!;
    expect(springs.why).toContain('None of the three opens this hand, so the standard uses the strongest, the 3.56 N constant-force spring, which comes nearest. The checks say what follows.');
    expect(springs.tables[0]!.rows.filter(row => row.label.endsWith('(used)')).map(row => row.label)).toEqual([`${springLabel(SPRINGS.at(-1)!.itemId)} (used)`]);
    expect(design.figures.checks.find(check => check.id === 'springs-open')!.pass).toBe(false);
    // Springs that leave the hand shut give the grip nothing to close against, which the readout says in words, not as 0.00 N.
    expect(design.figures.checks.find(check => check.id === 'close-effort')!.text).toBe('The springs do not hold this hand open, so it closes with no effort from the wearer, against the 3.0 N they can grip.');
  });

  it('says when the lightest spring that opens a hand is not within every limit', () => {
    // At the starting pull only the strongest spring opens even the median hand.
    const stiff = standardDesign(inputs(arm('arm-12')));
    expect(stiff.figures.spring.forceN).toBe(3.56);
    expect(stiff.steps.find(step => step.id === 'springs')!.why).toContain('The lightest that opens the hand, the 3.56 N constant-force spring, is not within every limit. The checks say what follows.');
    const small = standardDesign(inputs(arm('arm-01'), LOOSER_FINGER));
    expect(small.figures.spring.forceN).toBe(0.89);
    expect(small.steps.find(step => step.id === 'springs')!.why).toContain('The lightest that opens the hand, the 0.89 N constant-force spring, is not within every limit. The checks say what follows.');
  });

  it('says the cuff keeps its own settings once its wall is edited', () => {
    let assembly = fitCuff(assemblyFor(arm('arm-12')));
    const cuffWhy = () => standardDesign(inputsOf(assembly)!).steps.find(step => step.id === 'cuff')!;
    expect(cuffWhy().why.join(' ')).toMatch(/with the standard’s starting cuff settings/);
    const reference = assembly.measuredReference!;
    assembly = updateCuff(assembly, reference, [], { ...inputsOf(assembly)!.cuff, wallMm: 3 });
    const cuff = cuffWhy();
    expect(cuff.decided.find(item => item.label === 'Shell wall')!.value).toEqual({ mm: 3, digits: 1 });
    expect(cuff.why.join(' ')).not.toMatch(/starting cuff settings/);
    expect(cuff.why.join(' ')).toMatch(/The cuff placed in the design is kept with its own settings\./);
  });

  it('says what is missing before it can start', () => {
    const blank = withReference(newAssembly('Blank'), { ...measured(arm('arm-12')), hand: undefined });
    expect(() => standardDesign(inputsOf(blank)!)).toThrow(/length and breadth/);
    const short = withReference(newAssembly('Short'), { ...measured(arm('arm-12')), readings: [] });
    expect(() => standardDesign(inputsOf(short)!)).toThrow(/Two complete readings/);
  });

  it('takes the steps in order as the cuff and each group of pieces is made', () => {
    let assembly = assemblyFor(arm('arm-12'));
    const progress = () => standardProgress(assembly, [], standardDesign(inputsOf(assembly)!));
    const waiting = () => (assembly.proposals as Proposal[]).filter(item => item.status === 'pending');
    expect(progress().current).toBe('cuff');
    expect(progress().states).toMatchObject({ measure: 'done', cuff: 'next', rings: 'later', cables: 'later', springs: 'later', checks: 'later', make: 'later' });
    assembly = fitCuff(assembly);
    expect(progress().states).toMatchObject({ cuff: 'done', rings: 'next', cables: 'later', springs: 'later' });
    expect(progress().current).toBe('rings');
    assembly = makeStep(assembly, 'rings');
    // A step adds its own pieces and leaves nothing else waiting.
    expect(waiting()).toEqual([]);
    expect(progress().states).toMatchObject({ rings: 'done', cables: 'next', springs: 'later', checks: 'later' });
    expect(progress().current).toBe('cables');
    assembly = makeStep(assembly, 'cables');
    assembly = makeStep(assembly, 'springs');
    expect(waiting()).toEqual([]);
    // At the starting pull the checks fail, and the parts wait for them.
    expect(progress().states).toMatchObject({ cables: 'done', springs: 'done', checks: 'fail', make: 'later' });
    expect(progress().current).toBe('checks');
    // A figure changed after the pieces are made asks for them to be made again: a looser finger takes a lighter spring.
    assembly = withHandAssistSettings(assembly, { ...ASSIST_DEFAULTS, ...LOOSER_FINGER });
    expect(progress().states.springs).toBe('update');
    expect(progress().current).toBe('springs');
    assembly = updateToStandard(assembly, []);
    expect(progress().states).toMatchObject({ cuff: 'done', rings: 'done', cables: 'done', springs: 'done', checks: 'pass', make: 'next' });
  });

  it('makes every piece for sample arm 14’s right hand', () => {
    // Making any step draws every proposed piece, the forearm piece's housing across the cuff's arcs among them.
    // The wearer's looser finger is typed before the pieces are made, as the gate's right-hand journey does.
    let assembly = withHandAssistSettings(fitCuff(assemblyFor(arm('arm-14'))), { ...ASSIST_DEFAULTS, ...LOOSER_FINGER });
    const progress = () => standardProgress(assembly, [], standardDesign(inputsOf(assembly)!));
    assembly = makeStep(assembly, 'rings');
    expect(progress().states).toMatchObject({ rings: 'done', cables: 'next' });
    expect(progress().current).toBe('cables');
    assembly = makeStep(assembly, 'cables');
    assembly = makeStep(assembly, 'springs');
    expect(progress().states).toMatchObject({ cables: 'done', springs: 'done', checks: 'pass', make: 'next' });
  });
});
