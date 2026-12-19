// @vitest-environment node
/* The size check for joined holes, on parts built by the real OpenCascade and joined the way the workspace
 * joins them. The sizes are the published ones: M4 and M5 coarse tap drills 3.3 and 4.2, ISO 273 medium
 * clearance 5.5 for M5, and the 22 mm outside and 8 mm bore of a 608 bearing. */
import { OcctKernel } from 'occt-wasm';
import { Matrix4 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { runChecks } from '../checks/run';
import type { CheckInput } from '../checks/types';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { newAssembly, referenceTo, type AssemblyDocument, type HoleStandard, type PinHoleStandard, type ScrewHoleStandard, type PartDocument } from '../precision/documents';
import { addSnapMate } from '../precision/mates';
import type { Vec3 } from '../precision/model';
import type { Rebuilt } from '../precision/partSolid';
import { acceptProposals, pendingProposals } from '../precision/proposals';
import { add, extruded, topFace } from '../test/drawingParts';
import { METRIC } from '../units/units';
import { libraryPartDocument } from './part';
import { proposeStandardParts } from './fasteners';
import { proposeFit } from './holeFit';
import { sharedView } from './view';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

// Kept per object: an edit returns a new part, but with the same version id until it is saved.
const solids = new WeakMap<PartDocument, ReturnType<typeof evaluatePart>>();
const rebuilt: Rebuilt = part => {
  if (!solids.has(part)) solids.set(part, evaluatePart(kernel, kernelPart(part), { drawing: true }));
  const { solid, failure } = solids.get(part)!;
  return solid ? { solid, revision: part.versionId, failure } : null;
};

const screw = (thread: string, fit: ScrewHoleStandard['fit']): ScrewHoleStandard => ({ component: 'screw', type: 'socket-head', thread, lengthMm: null, grade: '8.8', fit });

const tapping: ScrewHoleStandard = { component: 'screw', type: 'self-tapping', thread: 'ST4.2', lengthMm: null, grade: 'tapping', fit: 'pilot' };

/** A 40 × 40 plate, 5 mm thick unless said, with one hole through its middle. */
const plate = (name: string, diameterMm: number, standard?: HoleStandard, thickMm = 5): PartDocument => {
  const blank = extruded(name, { rectangle: [40, 40] }, thickMm);
  return add(blank, 'hole', { face: topFace(kernel, blank), at: [20, 20], diameterMm, depthMm: null, ...standard && { standard } });
};

/** Two parts, the second set down on the first with their axes on one line, and mated there. */
function joined(under: PartDocument, over: PartDocument, at: { under: Vec3; over: Vec3 } = { under: [20, 20, 0], over: [20, 20, 0] }) {
  const place = (part: PartDocument, id: string, positionMm: Vec3, grounded: boolean) =>
    ({ id, name: part.name, reference: referenceTo(part), positionMm, rotationRad: [0, 0, 0] as Vec3, grounded, metadata: {} });
  const lifted: Vec3 = [at.under[0] - at.over[0], at.under[1] - at.over[1], 5];
  const assembly: AssemblyDocument = { ...newAssembly('Joined'), parts: [under, over], instances: [place(under, 'under', [0, 0, 0], true), place(over, 'over', lifted, false)] };
  return addSnapMate(assembly, { baseId: 'under', movingId: 'over', kind: 'cylindrical', transform: new Matrix4(), frame: new Matrix4().setPosition(at.under[0], at.under[1], 5) }).assembly;
}

const input = (document: AssemblyDocument): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
});
const report = (assembly: AssemblyDocument) => runChecks(input(assembly));
const notes = (assembly: AssemblyDocument) => report(assembly).checks.filter(item => item.id.startsWith('hole-fit:'));
/** Takes the first offer of the note, as its button does, and accepts the review. */
function takeOffer(assembly: AssemblyDocument, label: string): AssemblyDocument {
  const remedy = notes(assembly)[0].remedies!.find(item => item.label === label)!;
  if (remedy.action.kind !== 'hole-size') throw Error('Not a hole change.');
  const proposed = proposeFit(assembly, remedy.action.offer);
  return acceptProposals(proposed, pendingProposals(proposed).map(item => item.id));
}

describe('two holes joined', () => {
  const insert = { component: 'insert', thread: 'M4x0.7', lengthMm: 4 } as const;
  const rivet = { component: 'rivet', diameterMm: 4, lengthMm: null, strengthClass: 'L' } as const;

  it('takes a clearance hole over an insert of its thread, and never offers to replace the insert', () => {
    // CNC Kitchen's M4 insert goes in a 5.7 mm hole; ISO 273 medium clearance for M4 is 4.5.
    expect(notes(joined(plate('Base', 5.7, insert), plate('Lid', 4.5, screw('M4x0.7', 'normal'))))).toEqual([]);
    expect(notes(joined(plate('Base', 5.7, insert), plate('Lid', 4.5)))).toEqual([]);
    const wrong = joined(plate('Base', 5.7, insert), plate('Lid', 5.5, screw('M5x0.8', 'normal')));
    const [note] = notes(wrong);
    expect(note.why).toBe("M4 insert hole in Base and M5 clearance hole in Lid: these don't take the same bolt.");
    expect(note.remedies!.map(item => item.label)).toEqual([expect.stringContaining('Lid hole an M4 clearance hole')]);
    expect(notes(takeOffer(wrong, note.remedies![0].label))).toEqual([]);
  });

  it('reads a rivet hole by the holes ISO 15977 allows its rivet, and keeps it', () => {
    // A Ø4 rivet takes holes of 4.1 to 4.2 mm.
    expect(notes(joined(plate('Base', 4.1, rivet), plate('Lid', 4.2)))).toEqual([]);
    expect(notes(joined(plate('Base', 4.1, rivet), plate('Lid', 20)))).toEqual([]);
    const [note] = notes(joined(plate('Base', 4.1, rivet), plate('Lid', 3.1, { ...rivet, diameterMm: 3 })));
    expect(note.why).toBe('Ø4.1 mm rivet hole in Base and Ø3.1 mm rivet hole in Lid: no one rivet suits both.');
    expect(note.remedies ?? []).toEqual([]);
    const [plain] = notes(joined(plate('Base', 4.1, rivet), plate('Lid', 2)));
    expect(plain.remedies!.map(item => item.label)).toEqual([expect.stringContaining('Lid hole Ø4.1 mm')]);
  });

  it('says nothing of a hole beside a spring pocket', () => {
    const spring = { component: 'spring', series: 'medium', holeMm: 16, lengthMm: 38 } as const;
    expect(notes(joined(plate('Base', 16, spring), plate('Lid', 9)))).toEqual([]);
    expect(notes(joined(plate('Base', 16, spring), plate('Lid', 20, { ...spring, holeMm: 20 })))[0].why).toContain('no one spring suits both');
  });

  it('names a bolt mismatch, and the matching size on offer clears it', () => {
    const assembly = joined(plate('Base', 3.3, screw('M4x0.7', 'tapped')), plate('Top', 5.5, screw('M5x0.8', 'normal')));
    const [note] = notes(assembly);
    expect(note.state).toBe('note');
    expect(note.why).toBe('M4 threaded hole in Base and M5 clearance hole in Top: these don\'t take the same bolt.');
    // A note is never something to fix.
    expect(report(assembly).toFix).toBe(0);

    const fixed = takeOffer(assembly, 'Review: make the Base hole an M5 threaded hole (Ø4.2 mm)');
    expect(notes(fixed)).toEqual([]);
    const base = fixed.parts.find(part => part.name === 'Base')!;
    expect(base.features.at(-1)).toMatchObject({ kind: 'hole', diameterMm: 4.2, standard: { thread: 'M5x0.8', fit: 'tapped' } });
    expect(rebuilt(base)!.solid.threads).toHaveLength(1);
  });

  it('leaves holes a placed screw goes through on the mate axis to the screw', () => {
    const assembly = joined(plate('Base', 3.3, screw('M4x0.7', 'tapped')), plate('Top', 5.5, screw('M5x0.8', 'normal')));
    expect(notes(assembly)).toHaveLength(1);
    const proposed = proposeStandardParts(assembly, rebuilt);
    expect(notes(acceptProposals(proposed, pendingProposals(proposed).map(item => item.id)))).toEqual([]);
  });

  it('keeps the load stated for the hole when it takes the matching size', () => {
    const check = { shearN: 900, planes: 2, through: 'shank' as const };
    const assembly = joined(plate('Base', 3.3, { ...screw('M4x0.7', 'tapped'), check }), plate('Top', 5.5, screw('M5x0.8', 'normal')));
    const base = takeOffer(assembly, 'Review: make the Base hole an M5 threaded hole (Ø4.2 mm)').parts.find(part => part.name === 'Base')!;
    expect(base.features.at(-1)).toMatchObject({ diameterMm: 4.2, standard: { thread: 'M5x0.8', check } });
  });

  it('offers a plain hole over one tapped for a set screw, which has no clearance fit', () => {
    const set: ScrewHoleStandard = { component: 'screw', type: 'set', thread: 'M5x0.8', lengthMm: null, grade: '45H', fit: 'tapped' };
    const assembly = joined(plate('Collar', 4.2, set), plate('Top', 4.2));
    const fixed = takeOffer(assembly, 'Review: make the Top hole Ø5.5 mm, for the M5 screw to pass through');
    const hole = fixed.parts.find(part => part.name === 'Top')!.features.at(-1)!;
    expect(hole).toMatchObject({ kind: 'hole', diameterMm: 5.5 });
    expect(hole).not.toHaveProperty('standard');
    expect(notes(fixed)).toEqual([]);
  });

  it.each([
    ['a clearance hole over a tapped hole of the same screw', 4.2, screw('M5x0.8', 'tapped'), 5.5, screw('M5x0.8', 'normal')],
    ['a self-tapping pilot under a hole its screw passes through', 3.36, tapping, 4.5, undefined],
    ['plain holes drilled to the same two sizes', 4.2, undefined, 5.5, undefined],
    ['two plain holes of one size, for a pin', 8, undefined, 8, undefined],
    ['a clearance hole over a tapped hole of the same size and another pitch', 7, screw('M8x1', 'tapped'), 9, screw('M8x1.25', 'normal')],
    ['two clearance holes for one bolt and nut', 5.5, screw('M5x0.8', 'normal'), 5.3, screw('M5x0.8', 'close')],
    // As a NEMA 17 mount and the link on its shaft: the Ø22.5 lets the motor's boss through.
    ['a wide opening on the same line as a shaft hole', 22.5, undefined, 5, undefined],
  ] as const)('says nothing about %s', (_, under, underScrew, over, overScrew) => {
    expect(notes(joined(plate('Base', under, underScrew), plate('Top', over, overScrew)))).toEqual([]);
  });

  it('does not take two threads of one size and another pitch', () => {
    const [note] = notes(joined(plate('Base', 7, screw('M8x1', 'tapped')), plate('Top', 6.8, screw('M8x1.25', 'tapped'))));
    expect(note.why).toContain("these don't take the same bolt");
  });

  it('says two threads cannot be drawn together', () => {
    const [note] = notes(joined(plate('Base', 4.2, screw('M5x0.8', 'tapped')), plate('Top', 4.2, screw('M5x0.8', 'tapped'))));
    expect(note.why).toContain('a screw cannot draw two threads together');
  });

  it('offers a plain hole a self-tapping screw passes through, over its pilot', () => {
    const assembly = joined(plate('Base', 3.36, tapping), plate('Top', 6));
    expect(notes(assembly)[0].why).toContain("these don't take the same bolt");
    expect(notes(takeOffer(assembly, 'Review: make the Top hole Ø4.2 mm, for the ST4.2 screw to pass through'))).toEqual([]);
  });

  it('keeps a countersink and its kind of screw at the size it offers, and offers no size that has none', () => {
    const sunk: ScrewHoleStandard = { ...screw('M5x0.8', 'normal'), type: 'countersunk', grade: '10.9', seat: 'countersink' };
    const top = (assembly: AssemblyDocument) => assembly.parts.find(part => part.name === 'Top')!.features.at(-1);
    const fixed = takeOffer(joined(plate('Base', 6.6, screw('M6x1', 'normal')), plate('Top', 5.5, sunk)), 'Review: make the Top hole an M6 clearance hole (Ø6.6 mm)');
    expect(top(fixed)).toMatchObject({ diameterMm: 6.6, standard: { type: 'countersunk', thread: 'M6x1', grade: '10.9', seat: 'countersink' } });
    expect(notes(fixed)).toEqual([]);

    // DIN 974-1 lists no counterbore for M2, and a plain pin hole has none at all.
    const bored: ScrewHoleStandard = { ...screw('M5x0.8', 'normal'), seat: 'counterbore' };
    const offered = (under: PartDocument) => notes(joined(under, plate('Top', 5.5, bored, 12))).flatMap(note => note.remedies ?? []).map(item => item.label.toString());
    expect(offered(plate('Base', 2.4, screw('M2x0.4', 'normal'))).filter(label => label.includes('Top'))).toEqual([]);
    expect(offered(plate('Base', 8)).filter(label => label.includes('Top'))).toEqual([]);
  });

  it.each([
    ['counterbore', { ...screw('M5x0.8', 'normal'), seat: 'counterbore' }],
    ['countersink', { ...screw('M5x0.8', 'normal'), type: 'countersunk', grade: '10.9', seat: 'countersink' }],
  ] as [string, ScrewHoleStandard][])('offers no pin hole in place of a %s, only the change to the pin hole', (_, seated) => {
    const dowel: PinHoleStandard = { component: 'pin', type: 'dowel-hardened', diameterMm: 6, lengthMm: null, grade: 'hardened', fit: 'press' };
    // Thick enough for the counterbore, which is as deep as the M5 head is high.
    const assembly = joined(plate('Base', 6, dowel), plate('Top', 5.5, seated, 12));
    expect(notes(assembly).map(note => note.remedies!.map(item => item.label.toString()))).toEqual([['Review: make the Base hole an M5 clearance hole (Ø5.5 mm)']]);
    const fixed = takeOffer(assembly, 'Review: make the Base hole an M5 clearance hole (Ø5.5 mm)');
    expect(fixed.parts.find(part => part.name === 'Top')!.features.at(-1)).toMatchObject({ diameterMm: 5.5, standard: seated });
    expect(notes(fixed)).toEqual([]);
  });

  it('says when no one pin or bolt suits two plain holes', () => {
    const assembly = joined(plate('Base', 8), plate('Top', 6));
    expect(notes(assembly)[0].why).toContain('Ø6 mm hole in Top');
    expect(notes(takeOffer(assembly, notes(assembly)[0].remedies![0].label.toString()))).toEqual([]);
  });
});

describe('a shaft or bearing joined into a hole', () => {
  const pin = (diameterMm: number) => extruded('Pin', { circle: diameterMm / 2 }, 20);
  const bearing = () => libraryPartDocument('bearing-608zz');
  const onAxis = (under: Vec3, over: Vec3) => ({ under, over });

  it.each([[8, []], [7.95, []]])('takes a Ø%d mm pin in a Ø8 mm hole', (diameter, expected) => {
    expect(notes(joined(plate('Base', 8), pin(diameter), onAxis([20, 20, 0], [0, 0, 0])))).toEqual(expected);
  });

  it('says a pin does not go into a smaller hole', () => {
    expect(notes(joined(plate('Base', 6), pin(8), onAxis([20, 20, 0], [0, 0, 0])))[0].why).toBe('Ø8 mm shaft of Pin does not go into the Ø6 mm hole in Base.');
  });

  it('judges a grooved shaft by the shaft, not by the floor of its seal groove', () => {
    // The groove's floor is 54.44 across, which would go into the 55 mm bore the shaft does not.
    const shaft = extruded('Shaft', { circle: 30 }, 20);
    const side = rebuilt(shaft)!.solid.faces.find(face => face.cylinder)!;
    const grooved = add(shaft, 'seal-groove', { face: side.ref, seal: { series: 'as568', dash: '227' }, placement: { on: 'round', offsetMm: 10 } });
    const blank = extruded('Housing', { rectangle: [100, 100] }, 5);
    const housing = add(blank, 'hole', { face: topFace(kernel, blank), at: [50, 50], diameterMm: 55, depthMm: null });
    expect(notes(joined(housing, grooved, onAxis([50, 50, 0], [0, 0, 0])))[0].why).toBe('Ø60 mm shaft of Shaft does not go into the Ø55 mm hole in Housing.');
  });

  it('sizes a bearing seat to the outside of the bearing', () => {
    expect(notes(joined(plate('Housing', 22), bearing(), onAxis([20, 20, 0], [0, 0, 0])))).toEqual([]);
    const assembly = joined(plate('Housing', 21), bearing(), onAxis([20, 20, 0], [0, 0, 0]));
    expect(notes(assembly)[0].why).toBe('Ø21 mm bore in Housing for the 608ZZ bearing with a Ø22 mm outside: it will not go in.');
    expect(notes(takeOffer(assembly, 'Review: make the Housing hole Ø22 mm'))).toEqual([]);
  });
});
