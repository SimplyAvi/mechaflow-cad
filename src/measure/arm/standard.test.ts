// @vitest-environment node
/* The arm assist standard worked out for a small, a median and a large simulated left arm: the same inputs give the same
 * design and code every time and every step says what it decided; a different arm or hand end changes it and runs the
 * checks again; the arm drawn into a design is the arm the standard would draw, and one moved by hand is kept and followed;
 * and a design that fails says what would make each failure pass; a forearm too short for the forearm ring bearing's two
 * races is not worked out, and says why. The whole path in the app is the gate's arm-standard journey. */
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { activitiesFor } from '../../body/activities';
import { personBrief, withPerson } from '../../body/person';
import { routeCable } from '../../layout/cables';
import { layoutOf, pointOf } from '../../layout/geometry';
import { movePoint, removePoint } from '../../layout/edit';
import { newAssembly, type AssemblyDocument } from '../../precision/documents';
import { editDocument, openDocument, saveDocument } from '../../precision/documentFile';
import { SAMPLE_ARMS } from '../sample/arms';
import { childsArm } from '../../test/childsArm';
import { handAssistSettingsOf, withHandAssistSettings } from '../hand/parts';
import { armProgress, drawArm, editedByHand, inputsOf, savedOf, withClinicianCheck, withHandEnd, withSimulatedArm } from './progress';
import { cuffLayout, leastCuffLengthMm } from '../cuff';
import { upperReference, upperSettings } from './cuffs';
import { backFor, PULLEYS } from './machine';
import { armDesign, ARM_STANDARD, STEPS, TARGET_KG } from './standard';

const arm = (id: string) => SAMPLE_ARMS.find(item => item.id === id)!;
const SMALL = 'arm-01', MEDIAN = 'arm-12', LARGE = 'arm-24';
const SAFETY = 2;

const designOf = (id: string, heightMm?: number): AssemblyDocument =>
  withSimulatedArm(withPerson(newAssembly(`Left arm, ${id}`), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', heightMm)), arm(id));
const blankOf = () => withPerson(newAssembly('x'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left'));
const work = (assembly: AssemblyDocument) => armDesign(inputsOf(assembly, SAFETY)!);
/** The wearer's fingers typed at 0.06 N·m, twice a relaxed stroke hand's stiffness: the small hand fits at the starting
 * figures, and this takes the 3.56 N spring, which presses its skin past the limits (docs/arm-assist-standard.md, "The
 * simulated arms"). */
const stiffer = (assembly: AssemblyDocument) => withHandAssistSettings(assembly, { ...handAssistSettingsOf(assembly), stiffnessNm: 0.06 });

describe('the arm assist standard', () => {
  it.each([[SMALL], [MEDIAN], [LARGE]])('gives simulated arm %s the same design and code from the same inputs, and every step says what it decided and why', id => {
    const first = work(designOf(id)), again = work(designOf(id));
    expect(again.code).toBe(first.code);
    expect(again.code).toMatch(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(JSON.stringify(again.steps)).toBe(JSON.stringify(first.steps));
    expect(first.steps.map(step => step.id)).toEqual(['body', 'cuffs', 'hand', 'motors', 'lift', 'motor', 'mass', 'everyday', 'summary']);
    expect(first.steps.map(step => step.id)).toEqual(STEPS.map(step => step.id));
    for (const step of first.steps) {
      expect(step.decided.length, `${step.id} decided`).toBeGreaterThan(0);
      expect(step.why.length, `${step.id} why`).toBeGreaterThan(0);
    }
    expect(ARM_STANDARD.id).toBe('AS-1');
  });

  it.each([[SMALL], [MEDIAN], [LARGE]])('rates arm %s against 25 lb with the elbow bent and 20 lb at full reach, and holds the machine to 5 kg', id => {
    const design = work(designOf(id));
    const bent = design.lift!.bent!.maxKg! / 0.45359237, reach = design.lift!.reach!.maxKg! / 0.45359237;
    expect(bent).toBeGreaterThanOrEqual(25 - 1e-6);
    expect(reach).toBeGreaterThanOrEqual(20 - 1e-6);
    expect(design.budget.totalKg).toBeLessThan(TARGET_KG);
    expect(design.checks.find(check => check.id === 'lift-bent')!.pass).toBe(true);
    expect(design.checks.find(check => check.id === 'mass')!.pass).toBe(true);
    for (const name of ['motor-shoulder', 'motor-elbow', 'cable-side']) expect(design.checks.find(check => check.id === name)!.pass, name).toBe(true);
  });

  // At 1550 and 1400 mm the back frame, and the guide pulley the cable comes from, stand nearer the shoulder: 1400 mm is
  // the nearest they come.
  it.each([[SMALL, 1750], [MEDIAN, 1750], [LARGE, 1750], [SMALL, 1550], [MEDIAN, 1550], [LARGE, 1550], [SMALL, 1400], [MEDIAN, 1400], [LARGE, 1400]])('pulls arm %s up with at least its shoulder sector’s radius wherever the everyday activities raise it forward, for a person %i mm tall', (id, heightMm) => {
    // The lift is worked with the arm level, where the cable lies on the sector. Its tie is above the arm's line, so raised
    // far enough the cable leaves the sector and pulls on the tie straight from the guide pulley.
    const design = work(designOf(id, heightMm)), layout = layoutOf(design.machine), { ids } = design;
    const cable = layout.cables.find(item => item.id === ids.shoulderCable)!, shoulder = new Vector3(...pointOf(layout, ids.shoulder)!.atMm);
    const highest = Math.max(...activitiesFor('left').flatMap(activity => activity.frames.map(frame => frame.arm.flexionDeg)));
    const pulls = [], raising = new Vector3(0, -1, 0);
    // The arm is drawn level, 90° forward; raising it turns the tie up about the line across the shoulders. The lever is
    // the cable's pull on the tie turned about the shoulder the way that raises the arm, so a pull lowering it reads less
    // than nothing.
    for (let deg = 90; deg <= highest; deg += 2) {
      const rotation = new Quaternion().setFromAxisAngle(raising, (deg - 90) * Math.PI / 180);
      const route = routeCable(layout, cable, { origin: shoulder, rotation, carried: new Set([ids.sectorEnd!]) }), last = route.segments.at(-1)!;
      const pull = last.from.clone().sub(last.to).normalize(), tie = last.to.clone().sub(shoulder);
      pulls.push({ deg, onSector: !route.lifted.includes(ids.shoulder), leverMm: tie.cross(pull).dot(raising) });
    }
    expect(pulls.at(-1)!.deg).toBeGreaterThan(highest - 2);
    expect(pulls.filter(pull => pull.leverMm < PULLEYS.shoulderMm / 2 - 1e-6)).toEqual([]);
    expect(pulls.some(pull => !pull.onSector)).toBe(true);
  });

  it('works the whole standard again for another arm, and the arm’s own sizes change what is decided', () => {
    const median = work(designOf(MEDIAN)), large = work(designOf(LARGE)), small = work(designOf(SMALL));
    expect(new Set([small.code, median.code, large.code]).size).toBe(3);
    // Its cuffs are made to its own forearm, and its upper arm's from the forearm's widest section.
    expect(large.forearmCuff.kg).toBeGreaterThan(small.forearmCuff.kg);
    expect(large.upperCuff.kg).toBeGreaterThan(small.upperCuff.kg);
    // The same design given another arm, as the panel does: the checks are worked on the new arm at once.
    const swapped = withSimulatedArm(designOf(SMALL), arm(LARGE));
    expect(work(swapped).code).toBe(large.code);
  });

  it('draws the links and works the lift at the person’s own standing height', () => {
    const tall = withPerson(designOf(MEDIAN), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', 1900));
    const short = work(designOf(MEDIAN)), taller = work(tall);
    // Winter's upper arm is 0.186 of stature: 1.75 m is 326 mm and 1.9 m is 353 mm.
    expect(short.sizes.upperMm).toBe(326);
    expect(taller.sizes.upperMm).toBe(353);
    expect(taller.code).not.toBe(short.code);
  });

  // From keeping the elbow drum clear of a bed at 1550 mm: a shorter person's back is less deep behind the shoulder, so
  // the back frame's places come forward in the share the person is shorter than 1750 mm; their heights are kept.
  it('stands the back frame nearer the shoulder of a shorter person, in the share they are shorter, no nearer than for one 1400 mm tall, and no further back for a taller one', () => {
    const backOf = (heightMm: number) => {
      const drawn = drawArm(designOf(MEDIAN, heightMm), SAFETY);
      const { ids } = work(drawn), at = (id: string) => pointOf(layoutOf(drawn), id)!.atMm, shoulder = at(ids.shoulder);
      const from = (id: string) => [at(id)[0]! - shoulder[0]!, at(id)[2]! - shoulder[2]!];
      return { elbowDrum: from(ids.elbowDrum), sheathEnd: from(ids.hinge), shoulderDrum: from(ids.shoulderDrum), guide: from(ids.guide) };
    };
    const standard = { elbowDrum: [-80, 130], sheathEnd: [-90, 30], shoulderDrum: [-60, 300], guide: [-90, 60] };
    expect(backOf(1750)).toEqual(standard);
    expect(backOf(1900)).toEqual(standard);
    // 1,550 / 1,750 of 80, 90 and 60 mm, to the whole millimetre.
    expect(backOf(1550)).toEqual({ elbowDrum: [-71, 130], sheathEnd: [-80, 30], shoulderDrum: [-53, 300], guide: [-80, 60] });
    expect(backOf(1650)).toEqual({ elbowDrum: [-75, 130], sheathEnd: [-85, 30], shoulderDrum: [-57, 300], guide: [-85, 60] });
    // The nearest the frame comes: the guide pulley, 20 mm in radius, is still 14 mm clear of the shoulder's 60 mm sector.
    expect(backOf(1400)).toEqual({ elbowDrum: [-64, 130], sheathEnd: [-72, 30], shoulderDrum: [-48, 300], guide: [-72, 60] });
    const nearest = { elbowDrum: [-64, 0, 130], hinge: [-72, 0, 30], shoulderDrum: [-48, 0, 300], guide: [-72, 0, 60] };
    expect(backFor(1400)).toEqual(nearest);
    expect(backFor(500)).toEqual(nearest);
  });

  it('draws the forearm and the hand at the simulated arm’s own lengths, and the upper arm at the person’s height', () => {
    const small = work(designOf(SMALL)).sizes, large = work(designOf(LARGE)).sizes;
    expect(small.foreMm).toBe(Math.round(arm(SMALL).forearmLengthMm));
    expect(large.foreMm).toBe(Math.round(arm(LARGE).forearmLengthMm));
    // The hand's centre is Winter's 0.506 of its length from the wrist.
    expect(large.handCentreMm).toBe(Math.round(0.506 * arm(LARGE).handLengthMm));
    expect(large.foreMm).toBeGreaterThan(small.foreMm);
    expect(large.upperMm).toBe(small.upperMm);
  });

  it('says which lengths are the arm’s own and which are shares of height, each in a clause of its own', () => {
    const lengths = (assembly: AssemblyDocument) => work(assembly).steps[0]!.why.find(line => line.startsWith('The upper arm'))!;
    expect(lengths(designOf(MEDIAN))).toContain('The forearm’s length is the simulated arm’s own. The hand’s length is the one measured for it.');
    const photographed = editDocument(designOf(MEDIAN), draft => { delete draft.measuredReference!.forearmLengthMm; });
    expect(lengths(photographed)).toContain('The forearm is 14.6% of height. The hand’s length is the one measured for it.');
    const unhanded = withHandEnd(editDocument(photographed, draft => { delete draft.measuredReference!.hand; }), 'powered-grip');
    expect(lengths(unhanded)).toContain('The forearm is 14.6% of height. The hand is 10.8% of height.');
  });

  // From ending the forearm cuff short of the elbow: a forearm measured from photos has no length of its own, so the body
  // draws it at 14.6% of height, and on a short person that elbow is nearer the last reading than the cuff may come.
  it('ends a photographed forearm’s cuff 40 mm short of the elbow the body is drawn with', () => {
    const short = withSimulatedArm(withPerson(newAssembly('x'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', 1500)), arm(SMALL));
    const design = work(editDocument(short, draft => { delete draft.measuredReference!.forearmLengthMm; }));
    // 14.6% of 1,500 mm is 219 mm; the readings reach 195 mm.
    expect(design.sizes.foreMm).toBe(219);
    expect(design.forearmCuff.layout.toMm).toBe(179);
  });

  // From flagging a forearm too short for both ring bearing races: the race nearer the elbow stands just past the elbow
  // guard, toward the wrist, which on a short enough forearm put it on the other race, or both at the cuff's wrist end,
  // and said nothing. The bracket to a race starts at least 100 mm (the guard's reach) + 5 mm (the bracket's radius) +
  // 1.5 mm (the clearance) = 106.5 mm from the hinge.
  it('works out nothing on a child’s forearm too short for the ring bearing’s two races, and says why', () => {
    // 14.6% of 1,050 mm is 153.3 mm, drawn 153 mm. The readings end at 105 mm, before the cuff's limit 40 mm short of the
    // elbow, so the cuff runs 15 to 105 mm and its races are at 37.5 and 82.5 mm. Clear of the guard, a race is at most 153 − 106.5 = 46.5 mm
    // from the wrist crease: 9 mm from the other, where two 12 mm races need 12 mm.
    expect(() => work(childsArm(1050, [15, 60, 105]))).toThrow('The forearm is too short for the forearm bar’s ring bearing. Moved toward the wrist until the bar’s brackets to them are clear of the elbow guard, its two races would be 9 mm apart, middle to middle, and races 12 mm wide need 12 mm not to overlap. This forearm is 153 mm from the wrist crease to the elbow.');
    // 14.6% of 800 mm is 116.8 mm, drawn 117 mm, and the cuff runs 15 to 75 mm: even at 15 mm a race's bracket is
    // 117 − 15 = 102 mm from the hinge.
    expect(() => work(childsArm(800, [15, 45, 75]))).toThrow('The forearm is too short for the forearm bar’s ring bearing. Even at the forearm cuff’s end by the wrist, the bar’s bracket to a race would be 102 mm from the elbow’s hinge, inside the elbow guard’s reach, where it needs 106.5 mm. This forearm is 117 mm from the wrist crease to the elbow.');
  });

  // The upper arm's readings begin at 32% of the upper arm, which on a person under about 1,670 mm tall is inside the
  // 100 mm the elbow guard's upper plate reaches from the hinge's pin; a cuff begun there has the plate over its end, and
  // a coat sleeve goes round both.
  it.each([[1550, 100, 245], [1650, 100, 261], [1750, 104, 277], [1900, 113, 300]])('begins the upper arm cuff of a person %i mm tall %i mm from the elbow, no nearer it than the elbow guard’s plate reaches, and ends it at %i mm', (heightMm, fromMm, toMm) => {
    const design = work(withSimulatedArm(withPerson(newAssembly('x'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', heightMm)), arm(MEDIAN)));
    expect([design.upperCuff.layout.fromMm, design.upperCuff.layout.toMm]).toEqual([fromMm, toMm]);
    const cuffs = design.steps.find(step => step.id === 'cuffs')!;
    expect(cuffs.decided.find(item => item.label === 'Upper arm’s cuff covers, from the elbow')!.value).toEqual({ mmRange: [fromMm, toMm], digits: 0 });
    expect(cuffs.tables[0]!.rows.find(row => row.label === 'Upper arm')!.cells[0]).toMatchObject({ mm: toMm - fromMm });
    expect(cuffs.why.join(' ')).toContain('begins no nearer the elbow than the 100 mm the elbow guard’s plate reaches along the upper bar');
  });

  it('begins an upper arm cuff at the elbow guard’s reach only where a cuff that can be made fits beyond it', () => {
    const upperCuff = (upperMm: number) => {
      const reference = upperReference(designOf(MEDIAN).measuredReference!, upperMm), settings = upperSettings(reference), layout = cuffLayout(reference, settings);
      return [layout.fromMm, layout.toMm, layout.straps.length, leastCuffLengthMm(settings)];
    };
    // A 209 mm upper arm's readings run from 67 to 178 mm from the elbow: begun at 100 mm, the cuff is the 78 mm its two
    // 25 mm straps need. A 208 mm one's end at 177 mm, 77 mm beyond the plate.
    expect(upperCuff(209)).toEqual([100, 178, 2, 78]);
    expect(upperCuff(208)).toEqual([67, 177, 2, 78]);
    // A 130 mm upper arm's cuff has one strap and may be 60 mm long, and 111 mm is its end.
    expect(upperCuff(130)).toEqual([42, 111, 1, 60]);
  });

  it('says how much of the cuff the elbow guard’s plate lies over where the cuff cannot begin past it', () => {
    // 18.6% of 1,075 mm is 200 mm of upper arm: the cuff runs 64 to 170 mm, and the plate reaches 100 mm.
    const design = work(withSimulatedArm(withPerson(newAssembly('x'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', 1075)), arm(MEDIAN)));
    expect([design.sizes.upperMm, design.upperCuff.layout.fromMm, design.upperCuff.layout.toMm]).toEqual([200, 64, 170]);
    const why = design.steps.find(step => step.id === 'cuffs')!.why.join(' ');
    expect(why).toContain('its cuff begins 64 mm from the elbow: this upper arm is too short for a cuff that can be made beyond the 100 mm the elbow guard’s plate reaches along the upper bar.');
    expect(why).toContain('lies over the cuff’s first 36 mm');
    expect(why).not.toContain('begins no nearer the elbow than');
    // 18.6% of 620 mm is 115 mm of upper arm: its cuff ends 98 mm from the elbow, inside the plate's reach.
    const shorter = work(withSimulatedArm(withPerson(newAssembly('x'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', 620)), arm(MEDIAN)));
    expect([shorter.sizes.upperMm, shorter.upperCuff.layout.fromMm, shorter.upperCuff.layout.toMm]).toEqual([115, 37, 98]);
    expect(shorter.steps.find(step => step.id === 'cuffs')!.why.join(' ')).toContain('its cuff begins 37 mm from the elbow: this upper arm is too short for a cuff that can be made beyond the 100 mm the elbow guard’s plate reaches along the upper bar. The plate stands outside the bar and lies over the whole cuff, so');
  });

  it('says what would make each failure pass, and gives a stiffer small hand’s failed checks the hand assist standard’s words', () => {
    expect(work(designOf(SMALL)).passes).toBe(true);
    const small = work(stiffer(designOf(SMALL)));
    expect(small.passes).toBe(false);
    expect(small.failures.map(check => check.label)).toEqual(['Hand: Skin under the middle rings', 'Hand: Middle knuckles, under the tongues', 'Hand: Skin at rest']);
    for (const check of small.failures) expect(check.fix, check.id).toMatch(/\S/);
    expect(small.failures.every(check => check.step === 'hand')).toBe(true);
    expect(work(designOf(MEDIAN)).passes).toBe(true);
    expect(work(designOf(MEDIAN)).failures).toEqual([]);
  });

  it('takes the powered grip as another hand end: no hand checks, no hand pieces, and a different code', () => {
    const standard = work(designOf(SMALL)), powered = work(withHandEnd(designOf(SMALL), 'powered-grip'));
    expect(powered.hand).toBeNull();
    expect(powered.checks.some(check => check.step === 'hand')).toBe(false);
    expect(powered.passes).toBe(true);
    expect(powered.code).not.toBe(standard.code);
    expect(powered.parts.map(part => part.name)).toContain('Forearm cuff shell');
    expect(standard.parts.map(part => part.name)).not.toContain('Forearm cuff shell');
  });

  it('exports the cuffs of the forearm and the upper arm and the printed parts of the hand, and buys the springs, bearings and pins', () => {
    const design = work(designOf(MEDIAN));
    const names = design.parts.map(part => part.name);
    expect(names).toEqual(expect.arrayContaining(['Forearm cuff liner', 'Upper arm cuff shell', 'Upper arm cuff liner', 'Forearm piece', 'Coil carrier']));
    // The small pulleys' bearings and pins are bought as the springs' pulleys are, so none of them is a print file.
    expect(design.bought).toEqual([
      { name: '625ZZ deep groove ball bearing', count: 4 }, { name: 'Constant-force spring, 1.78 N (0.4 lb)', count: 4 },
      { name: '683ZZ deep groove ball bearing', count: 8 }, { name: 'Ø3 × 8 hardened dowel pin', count: 8 },
    ]);
    expect(names.filter(name => design.bought.some(item => item.name === name))).toEqual([]);
  });
});

describe('every simulated arm', () => {
  const REGIONS = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
  it.each(SAMPLE_ARMS.map(item => [item.id, item.side] as const))('arm %s (%s) takes all nine steps, and says what would make each of its failures pass', (id, side) => {
    const design = work(withSimulatedArm(withPerson(newAssembly(`Arm ${id}`), personBrief([...REGIONS], side)), arm(id)));
    expect(design.steps.map(step => step.id)).toEqual(STEPS.map(step => step.id));
    for (const step of design.steps) expect(step.decided.length, `${step.id} decided`).toBeGreaterThan(0);
    for (const check of design.failures) expect(check.fix, check.id).toMatch(/\S/);
    expect(design.passes).toBe(design.checks.every(check => check.pass));
  });

  it('names a motor and reduction that holds, or says none does, for a lift or motor check that misses', () => {
    // On the small arm, a hook dragged 300 mm out loads the elbow motor the drawing chose past what it holds, and the
    // library has one that does.
    const drawn = drawArm(designOf(SMALL), SAFETY);
    const hook = work(drawn).ids.hook;
    const at = layoutOf(drawn).points.find(point => point.id === hook)!.atMm;
    const near = work(movePoint(drawn, hook, [at[0]! + 300, at[1]!, at[2]!]));
    expect(near.failures.find(check => check.id === 'motor-elbow')!.fix).toMatch(/^Use .+ at \d+:1 on the elbow/);
    const far = armDesign({ ...inputsOf(designOf(MEDIAN), 20)! });
    const missed = far.failures.filter(check => check.step === 'lift' || check.step === 'motor');
    expect(missed.length).toBeGreaterThan(0);
    for (const check of missed) expect(check.fix, check.id).toMatch(/motor|reduction|:1/i);
    expect(far.failures.find(check => check.id === 'motor-shoulder')!.fix).toMatch(/^No library motor holds the shoulder/);
  });

  it('says how much to take off a machine over 5 kg, here one whose hook was dragged 20 m out', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const hook = work(drawn).ids.hook;
    const at = layoutOf(drawn).points.find(point => point.id === hook)!.atMm;
    const heavy = work(movePoint(drawn, hook, [at[0]! + 20000, at[1]!, at[2]!]));
    const mass = heavy.checks.find(check => check.id === 'mass')!;
    expect(heavy.budget.totalKg).toBeGreaterThan(TARGET_KG);
    expect(mass.pass).toBe(false);
    expect(mass.fix).toMatch(/^Take off \d/);
    expect(heavy.passes).toBe(false);
  });
});

describe('the arm drawn into a design', () => {
  it('is the arm the standard would draw, so drawing it does not change the design', () => {
    const before = designOf(MEDIAN);
    const proposed = work(before);
    const drawn = drawArm(before, SAFETY);
    expect(layoutOf(drawn).points.length).toBeGreaterThan(5);
    expect(drawn.instances.length).toBe(2);
    const after = work(drawn);
    expect(after.source).toBe('drawn');
    expect(after.code).toBe(proposed.code);
    expect(armProgress(drawn, after).states).toMatchObject({ body: 'done', motors: 'done', lift: 'pass', motor: 'pass', mass: 'pass', everyday: 'done', summary: 'pass' });
    // Until it is drawn the checks are worked on the machine the standard would draw, and say so by the step still waiting.
    expect(armProgress(before, proposed).states).toMatchObject({ body: 'done', motors: 'next', lift: 'pass', summary: 'pass' });
    expect(armProgress(blankOf(), null).states).toMatchObject({ body: 'next', motors: 'later', lift: 'later', everyday: 'later', summary: 'later' });
  });

  it('draws again over the earlier arm rather than beside it', () => {
    const drawn = drawArm(drawArm(designOf(MEDIAN), SAFETY), SAFETY);
    expect(drawn.instances.length).toBe(2);
    expect(layoutOf(drawn).cables.length).toBe(2);
  });

  it('keeps a motor dragged by hand where it was put, and the checks follow it', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const design = work(drawn);
    const shoulderDrum = design.ids.shoulderDrum;
    const at = layoutOf(drawn).points.find(point => point.id === shoulderDrum)!.atMm;
    const moved = movePoint(drawn, shoulderDrum, [at[0]!, at[1]!, at[2]! + 120]);
    expect(editedByHand(moved)).toBe(true);
    const after = work(moved);
    expect(after.source).toBe('drawn');
    expect(after.code).not.toBe(design.code);
    expect(armProgress(moved, after)).toMatchObject({ edited: true, drawn: true, stale: false });
    expect(armProgress(drawn, design).edited).toBe(false);
    // Another arm for the same person leaves a layout moved by hand as it is, and says so rather than drawing over it.
    const resized = withSimulatedArm(moved, arm(LARGE));
    expect(work(resized).source).toBe('drawn');
    expect(armProgress(resized, work(resized))).toMatchObject({ edited: true, drawn: true, stale: true, missing: false, states: { motors: 'update' } });
    // The checks were worked on the moved layout: its shoulder cable is longer, so the machine weighs more.
    expect(after.budget.totalKg).toBeGreaterThan(design.budget.totalKg);
  });

  it('works the checks on the arm the person’s new sizes draw, while the earlier drawing is unedited', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const swapped = withSimulatedArm(drawn, arm(LARGE));
    const design = work(swapped);
    expect(design.source).toBe('proposed');
    expect(design.code).toBe(work(designOf(LARGE)).code);
    expect(armProgress(swapped, design).states.motors).toBe('update');
    expect(armProgress(swapped, design).stale).toBe(true);
  });

  it('is not made out of date by the hand end, which the drawing does not read', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const powered = withHandEnd(drawn, 'powered-grip');
    expect(armProgress(powered, work(powered))).toMatchObject({ drawn: true, stale: false, states: { motors: 'done' } });
  });

  it('is made out of date by a changed height, says the sizes changed and not that a point is missing, and is asked to be drawn again', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const taller = withPerson(drawn, personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', 1900));
    const design = work(taller);
    expect(design.source).toBe('proposed');
    expect(armProgress(taller, design)).toMatchObject({ drawn: false, stale: true, earlierDrawing: false, missing: false, states: { motors: 'update' } });
  });

  it('is made out of date by the forearm’s or hand’s length, which the drawing reads, and not by the hand’s breadth, which it does not', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const withReference = (change: (reference: NonNullable<AssemblyDocument['measuredReference']>) => void) => editDocument(drawn, draft => { change(draft.measuredReference!); });
    const broader = withReference(reference => { reference.hand = { ...reference.hand!, breadthMm: reference.hand!.breadthMm! + 10 }; });
    expect(armProgress(broader, work(broader))).toMatchObject({ drawn: true, stale: false });
    const longer = withReference(reference => { reference.forearmLengthMm = reference.forearmLengthMm! + 20; });
    expect(armProgress(longer, work(longer))).toMatchObject({ stale: true, states: { motors: 'update' } });
    const handLonger = withReference(reference => { reference.hand = { ...reference.hand!, lengthMm: reference.hand!.lengthMm! + 20 }; });
    expect(armProgress(handLonger, work(handLonger))).toMatchObject({ stale: true });
  });

  it('is made out of date by an earlier drawing of the standard’s, says so rather than that the sizes changed, and works the checks on the machine it draws now', () => {
    // Both drawn for these same sizes: one saved before the standard numbered its drawings, which keeps no drawing in its
    // record, and one saved by drawing 2, with the back unit standing further behind the shoulder.
    const drawn = drawArm(designOf(MEDIAN), SAFETY), now = work(drawn);
    expect(armProgress(drawn, now)).toMatchObject({ drawn: true, stale: false, earlierDrawing: false, states: { motors: 'done' } });
    for (const drawing of [undefined, 2]) {
      const earlier = editDocument(drawn, draft => {
        const made = (draft.metadata.armStandard as { made: { drawing?: number } }).made;
        if (drawing === undefined) delete made.drawing;
        else made.drawing = drawing;
      });
      const design = work(earlier);
      expect(design.source).toBe('proposed');
      expect(design.code).toBe(now.code);
      expect(armProgress(earlier, design)).toMatchObject({ drawn: false, stale: true, earlierDrawing: true, missing: false, states: { motors: 'update' } });
    }
  });

  describe('a design the drawing before this one drew', () => {
    // The drawing before this one stood the back frame where this one stands it for a person 1750 mm tall or taller, and
    // for one so little shorter, from 1740.3 mm, that the nearer places round to the same whole millimetres. Their
    // design is not out of date: called so, it would lose its export until drawn again.
    const drawnBy = (drawing: number, heightMm: number) => editDocument(drawArm(designOf(MEDIAN, heightMm), SAFETY), draft => {
      (draft.metadata.armStandard as { made: { drawing?: number } }).made.drawing = drawing;
    });

    it.each([1745, 1750, 1900])('stays current for a person %i mm tall', heightMm => {
      const earlier = drawnBy(10, heightMm), design = work(earlier);
      expect(design.source).toBe('drawn');
      expect(armProgress(earlier, design)).toMatchObject({ drawn: true, stale: false, earlierDrawing: false, states: { motors: 'done' } });
    });

    it('stays current, and edited, when moved by hand', () => {
      const drawn = drawnBy(10, 1750), drum = work(drawn).ids.shoulderDrum, at = pointOf(layoutOf(drawn), drum)!.atMm;
      const moved = movePoint(drawn, drum, [at[0]!, at[1]!, at[2]! + 120]);
      expect(work(moved).source).toBe('drawn');
      expect(armProgress(moved, work(moved))).toMatchObject({ edited: true, drawn: true, stale: false, earlierDrawing: false });
    });

    // At 1740 mm the sheath end and the guide pulley stand 89 mm behind the shoulder, not 90.
    it.each([1550, 1740])('asks for one drawn for a person %i mm tall to be drawn again', heightMm => {
      const shorter = drawnBy(10, heightMm), proposed = work(shorter);
      expect(proposed.source).toBe('proposed');
      expect(armProgress(shorter, proposed)).toMatchObject({ drawn: false, stale: true, earlierDrawing: true, states: { motors: 'update' } });
    });

    it('asks for one the drawing before that drew to be drawn again', () => {
      const older = drawnBy(9, 1750);
      expect(armProgress(older, work(older))).toMatchObject({ drawn: false, stale: true, earlierDrawing: true });
    });
  });

  it('falls back to the arm it would draw when a pulley or drum is deleted, instead of throwing', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const guide = work(drawn).ids.guide;
    const without = removePoint(drawn, guide);
    const design = work(without);
    expect(design.source).toBe('proposed');
    expect(armProgress(without, design)).toMatchObject({ drawn: false, stale: true, missing: true, states: { motors: 'update' } });
  });

  it('is saved in the document file and read back as the same design, the standard’s own record in the free-form metadata', () => {
    const drawn = withClinicianCheck(withHandEnd(drawArm(designOf(LARGE), SAFETY), 'hand-standard'), 'AS1-0000-0000', true);
    const back = openDocument(JSON.parse(JSON.stringify(saveDocument(drawn)))).document as AssemblyDocument;
    expect(work(back).code).toBe(work(drawn).code);
    expect(savedOf(back)).toEqual(savedOf(drawn));
    expect(editedByHand(back)).toBe(false);
  });

  it('asks for a measured arm first', () => {
    expect(inputsOf(withPerson(newAssembly('x'), personBrief(['shoulder', 'elbow', 'forearm'], 'left')), SAFETY)).toBeNull();
    expect(() => drawArm(withPerson(newAssembly('x'), personBrief(['shoulder', 'elbow', 'forearm'], 'left')), SAFETY)).toThrow(/simulated arm/);
  });
});
