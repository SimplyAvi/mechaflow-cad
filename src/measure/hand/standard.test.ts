// @vitest-environment node
/* The hand assist standard worked out for a small, a median and a large simulated hand: the same inputs give the same
 * design and code every time, any change to an input changes it, every step says what it decided and why, the
 * starting stiffness says where it comes from, and a design takes the steps in order as its pieces are made, a right
 * hand included.
 * The whole path in the app is the gate's hand-standard, hand-standard-large and hand-standard-right journeys. */
import { describe, expect, it } from 'vitest';
import { newAssembly, type Proposal } from '../../precision/documents';
import { withReference } from '../reference';
import type { SampleArm } from '../sample/arms';
import { updateCuff } from '../cuff';
import { ASSIST_DEFAULTS, SPRINGS, type HandAssistSettings } from './assist';
import { handAssistRecord, handAssistSettingsOf, springLabel, withHandAssistSettings } from './parts';
import { arm, assemblyFor, measured } from './standardTestSupport';
import { fitCuff, inputsOf, makeStep, standardDesign, standardProgress, STEPS, updateToStandard, type StandardInputs } from './standard';

const inputs = (arm: SampleArm, settings: Partial<HandAssistSettings> = {}): StandardInputs => {
  const found = inputsOf(assemblyFor(arm))!;
  return { ...found, settings: { ...found.settings, ...settings } };
};

const HANDS = [
  // The smallest hand too: with pulleys where its cables turn and middle rings three quarters of the bone long, the
  // lightest spring that opens its fingers keeps their skin within the limits.
  { id: 'arm-01', size: 'small', fails: [] },
  { id: 'arm-12', size: 'median', fails: [] },
  { id: 'arm-24', size: 'large', fails: [] },
] as const;

describe('the hand assist standard', () => {
  it.each(HANDS)('gives $id ($size) the same design every time, and says plainly what fails', ({ id, fails }) => {
    const first = standardDesign(inputs(arm(id)));
    const again = standardDesign(inputs(arm(id)));
    expect(again.code).toBe(first.code);
    expect(again.code).toMatch(/^HS5-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(JSON.stringify(again.steps)).toBe(JSON.stringify(first.steps));
    expect(first.figures.checks.filter(check => !check.pass).map(check => check.id)).toEqual(fails);
    expect(first.passes).toBe(fails.length === 0);
    // Nothing else is offered in the springs' place: the checks that fail say a clinician judges what follows.
    for (const check of first.figures.checks.filter(item => !item.pass)) expect(check.text).toMatch(/a clinician should judge/);
  });

  // The captain's choice: the stiffness starts at a published stroke hand's, and the readout names its source.
  it('starts a finger’s stiffness at a relaxed stroke hand’s 0.03 N·m, and says where that figure comes from', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    const measure = design.steps.find(step => step.id === 'measure')!;
    expect(measure.decided.find(item => item.label === 'Finger stiffness at each knuckle')!.value).toEqual({ text: '0.03 N·m' });
    expect(measure.why.join(' ')).toContain('The starting stiffness, 0.03 N·m, is a relaxed stroke hand’s: about 0.03 N·m at each knuckle');
    const opens = (made: typeof design) => made.figures.checks.find(check => check.id === 'springs-open')!.basis;
    expect(opens(design)).toMatch(/^A finger’s stiffness at its knuckle starts at 0\.03 N·m with the wrist level, a relaxed stroke hand’s: .*\(Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021, figure 3A\)\. Measure the wearer’s\./);
    // A measured figure is the wearer's own, and no source is claimed for it.
    const typed = standardDesign(inputs(arm('arm-12'), { stiffnessNm: 0.02 }));
    expect(opens(typed)).toMatch(/^Your figure for a finger’s stiffness at its knuckle, 0\.02 N·m with the wrist level\./);
    expect(JSON.stringify(typed.steps)).not.toContain('Binder-Markey');
  });

  // This change's plan: the standard becomes HS-5, with pulleys at the tines and the bridge.
  it('names this standard HS-5 in the code and in every part’s record, and still reads a part made before there were two', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    expect(design.code).toMatch(/^HS5-[0-9A-F]{4}-[0-9A-F]{4}$/);
    for (const piece of design.pieces.filter(item => item.part.source.kind !== 'library')) expect(handAssistRecord(piece.part)?.standard, `the ${piece.kind}'s record`).toBe('HS-5');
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
    const madeToHs2 = (saved: Record<string, unknown>) => {
      let assembly = fitCuff(assemblyFor(arm('arm-12')));
      for (const step of ['rings', 'cables', 'springs'] as const) assembly = makeStep(assembly, step);
      const kept = assembly.metadata.handAssistSettings as { measurementId: string; groupId: string };
      const parameters = HS2_PARAMETERS.map(item => item.name === 'hand.openPull' ? { ...item, value: saved.openPullN } : item);
      return {
        ...assembly, metadata: { ...assembly.metadata, handAssistSettings: { ...kept, settings: saved } },
        proposals: (assembly.proposals as Proposal[]).map(item => item.source.recipeId === 'hand-assist' ? { ...item, source: { ...item.source, parameters } } : item),
      } as typeof assembly;
    };

    it('starts from this standard’s figures when it kept HS-2’s starting ones, and passes once updated', () => {
      const assembly = madeToHs2(HS2_SAVED);
      expect(handAssistSettingsOf(assembly)).toEqual(ASSIST_DEFAULTS);
      const updated = updateToStandard(assembly, []);
      expect(standardDesign(inputsOf(updated)!).passes).toBe(true);
    });

    it('keeps a figure typed for the wearer, and leaves the wrist’s lift behind', () => {
      // The pull typed, 0.8 N, read as a stiffness over the 15 mm lever HS-2 and HS-3 turned the knuckle with: 0.012 N·m.
      expect(handAssistSettingsOf(madeToHs2({ ...HS2_SAVED, openPullN: 0.8 })))
        .toEqual({ stiffnessNm: 0.012, gripN: ASSIST_DEFAULTS.gripN, wristRaiseDeg: 35, springItemId: null, graspsPerDay: 100 });
    });
  });

  // This change's plan: the standard becomes HS-4, which asks for a finger's stiffness at its knuckle, and HS-3 designs
  // still open, a pull typed for the wearer read as a stiffness over the lever HS-3 turned the knuckle with.
  describe('a design made to HS-3', () => {
    // What HS-3 saved with every design: its starting figures, kept as if typed, and the pull that straightens a finger.
    // It started at 2 N, a relaxed stroke hand's 0.03 N·m over its 15 mm lever.
    const HS3_SAVED = { openPullN: 2, gripN: 3, wristRaiseDeg: 20, springItemId: null, graspsPerDay: 100 };
    const madeToHs3 = (saved: typeof HS3_SAVED) => {
      let assembly = fitCuff(assemblyFor(arm('arm-12')));
      for (const step of ['rings', 'cables', 'springs'] as const) assembly = makeStep(assembly, step);
      const kept = assembly.metadata.handAssistSettings as { measurementId: string; groupId: string };
      const parameters = [
        { name: 'hand.openPull', label: 'Pull that straightens a finger, N', value: saved.openPullN, unit: null, basis: 'edited' },
        { name: 'hand.grip', label: 'Wearer’s grip at a middle ring, N', value: saved.gripN, unit: null, basis: 'edited' },
        { name: 'hand.wristRaise', label: 'Wrist raised in use, degrees', value: saved.wristRaiseDeg, unit: null, basis: 'edited' },
        { name: 'hand.grasps', label: 'Grasps a day', value: saved.graspsPerDay, unit: null, basis: 'edited' },
        { name: 'hand.spring', label: 'Spring', value: 'Chosen by the design', unit: null, basis: 'edited' },
      ];
      return {
        ...assembly, metadata: { ...assembly.metadata, handAssistSettings: { ...kept, settings: saved } },
        proposals: (assembly.proposals as Proposal[]).map(item => item.source.recipeId === 'hand-assist' ? { ...item, source: { ...item.source, parameters } } : item),
      } as typeof assembly;
    };

    it('starts from this standard’s figures when it kept HS-3’s starting ones, and passes once updated', () => {
      const assembly = madeToHs3(HS3_SAVED);
      expect(handAssistSettingsOf(assembly)).toEqual(ASSIST_DEFAULTS);
      expect(standardDesign(inputsOf(updateToStandard(assembly, []))!).passes).toBe(true);
    });

    it('reads a pull typed for the wearer as the stiffness it stood for', () => {
      // 0.8 N at the middle ring over HS-3's 15 mm lever: 0.012 N·m at the knuckle.
      expect(handAssistSettingsOf(madeToHs3({ ...HS3_SAVED, openPullN: 0.8 }))).toEqual({ ...ASSIST_DEFAULTS, stiffnessNm: 0.012 });
      expect(handAssistSettingsOf(madeToHs3({ ...HS3_SAVED, gripN: 5 }))).toEqual({ ...ASSIST_DEFAULTS, gripN: 5 });
    });

    it('keeps a looser finger typed at the other figures HS-3 started at', () => {
      // 0.4 N, a looser finger a clinician measured, over HS-3's 15 mm lever: 0.006 N·m, never the starting stiffness.
      expect(handAssistSettingsOf(madeToHs3({ ...HS3_SAVED, openPullN: 0.4 }))).toEqual({ ...ASSIST_DEFAULTS, stiffnessNm: 0.006 });
    });
  });

  it('says for every step what it decided and why, in order', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    expect(design.steps.map(step => step.id)).toEqual(STEPS.map(step => step.id));
    expect(design.steps.map(step => step.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const step of design.steps) {
      expect(step.decided.length, step.id).toBeGreaterThan(0);
      expect(step.why.length, step.id).toBeGreaterThan(0);
    }
    const rings = design.steps.find(step => step.id === 'rings')!;
    // A middle ring on each finger and one on the thumb, each made round its lining.
    expect(rings.tables[0]!.rows).toHaveLength(5);
    const springs = design.steps.find(step => step.id === 'springs')!;
    expect(springs.tables[0]!.rows).toHaveLength(3);
    // The spring used is the lightest that opens the hand, and it is within every limit.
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
    // A severely spastic knuckle, about 0.55 N·m (Shi et al., Front Bioeng Biotechnol 2020): over a lever of 40 to 60 mm
    // it takes about 9 to 14 N at a middle ring, more than even the strongest, 3.56 N spring gives.
    const design = standardDesign(inputs(arm('arm-12'), { stiffnessNm: 0.55 }));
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
    // A stiffer finger on the median hand, 0.06 N·m, needs more than the 1.78 N spring gives, and the 3.56 N spring
    // presses its skin past the limits.
    const design = standardDesign(inputs(arm('arm-12'), { stiffnessNm: 0.06 }));
    expect(design.figures.spring.forceN).toBe(3.56);
    expect(design.steps.find(step => step.id === 'springs')!.why).toContain('The lightest that opens the hand, the 3.56 N constant-force spring, is not within every limit. The checks say what follows.');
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
    expect(progress().states).toMatchObject({ cables: 'done', springs: 'done', checks: 'pass', make: 'next' });
    // A figure changed after the pieces are made asks for them to be made again: a finger twice as stiff takes a stronger spring.
    assembly = withHandAssistSettings(assembly, { ...ASSIST_DEFAULTS, stiffnessNm: 0.06 });
    expect(progress().states.springs).toBe('update');
    expect(progress().current).toBe('springs');
    assembly = updateToStandard(assembly, []);
    expect(progress().states).toMatchObject({ cuff: 'done', rings: 'done', cables: 'done', springs: 'done' });
  });

  it('makes every piece for sample arm 14’s right hand', () => {
    // Making any step draws every proposed piece, the forearm piece's housing across the cuff's arcs among them.
    let assembly = fitCuff(assemblyFor(arm('arm-14')));
    const progress = () => standardProgress(assembly, [], standardDesign(inputsOf(assembly)!));
    assembly = makeStep(assembly, 'rings');
    expect(progress().states).toMatchObject({ rings: 'done', cables: 'next' });
    expect(progress().current).toBe('cables');
    assembly = makeStep(assembly, 'cables');
    assembly = makeStep(assembly, 'springs');
    expect(progress().states).toMatchObject({ cables: 'done', springs: 'done', checks: 'pass', make: 'next' });
  });
});
