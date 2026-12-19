// @vitest-environment node
/* The cuff is ordinary geometry: built here by the real kernel, edited by the real proposal commands. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, newPart, resolvePart, type AssemblyDocument, type BodyReading, type MeasuredReference, type PartDocument, type Proposal } from '../precision/documents';
import { closedProfile } from '../precision/profile';
import { acceptProposals, editProposal, rejectProposal } from '../precision/proposals';
import { profileOf } from '../precision/sketchGeometry';
import { loadSketchSolver } from '../precision/sketchSolver';
import { armShape, AROUND_STEPS, AXIS_HEIGHT_MM, ovalPoint } from './armShape';
import { CUFF_DEFAULTS, cuffLayout, cuffPart, cuffPlan, cuffRecord, cuffSettingsOf, isCuffEdited, pendingCuffOutdated, placedCuff, proposeCuff, updateCuff, type CuffRole, type CuffSettings } from './cuff';
import { newReference, withReference } from './reference';
import { wornIn } from './worn';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const reading = (id: string, distanceMm: number, circumferenceMm: number, widthMm: number): BodyReading => ({ id, distanceMm, circumferenceMm, widthMm, method: 'calipers' });
/** An adult forearm, the one the scout report built a cuff from. */
const measured: MeasuredReference = {
  ...newReference('2026-12-19'), id: 'arm', arm: 'right',
  readings: [reading('a', 15, 176, 62), reading('b', 60, 200, 67), reading('c', 105, 232, 74), reading('d', 150, 262, 82), reading('e', 195, 285, 90)],
};
const arm = () => withReference(newAssembly('Arm'), measured);
const piece = (role: CuffRole, settings: Partial<CuffSettings> = {}, reference = measured): PartDocument => {
  const values = { ...CUFF_DEFAULTS, ...settings };
  return cuffPart(newPart(), reference.id, role, values, cuffLayout(reference, values));
};
const built = (part: PartDocument) => {
  const { solid, failure } = evaluatePart(kernel, structuredClone(part));
  expect(failure).toBeNull();
  return solid!;
};
const proposals = (assembly: AssemblyDocument) => assembly.proposals as Proposal[];
const accept = (assembly: AssemblyDocument) => acceptProposals(assembly, proposals(assembly).filter(item => item.status === 'pending').map(item => item.id));
const accepted = () => accept(proposeCuff(arm()));
const parts = (assembly: AssemblyDocument) => assembly.instances.map(instance => resolvePart(assembly, instance.reference));
const change = (values: Partial<BodyReading>, id = 'c'): MeasuredReference => ({ ...measured, readings: measured.readings.map(item => item.id === id ? { ...item, ...values } : item) });
const settingsOf = (assembly: AssemblyDocument) => cuffSettingsOf(assembly, placedCuff(assembly, 'arm', []));

/** How far each point of a mesh is from the measured skin of its own section, outside positive. */
function standOff(positions: ArrayLike<number>, liftMm: number): number[] {
  const shape = armShape(measured.readings)!;
  const outlines = new Map<number, [number, number][]>();
  const outline = (x: number) => {
    const key = Math.round(x * 10) / 10;
    let points = outlines.get(key);
    if (!points) {
      const oval = shape.sectionAt(Math.min(shape.toMm, Math.max(shape.fromMm, key)))!;
      points = Array.from({ length: AROUND_STEPS * 10 }, (_, k) => ovalPoint(oval, k * Math.PI / (AROUND_STEPS * 5)));
      outlines.set(key, points);
    }
    return points;
  };
  const found: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, u = positions[i + 1]!, v = positions[i + 2]! - liftMm, points = outline(x);
    let nearest = Infinity, inside = false;
    for (let k = 0; k < points.length; k++) {
      const [a, b] = [points[k]!, points[(k + 1) % points.length]!];
      nearest = Math.min(nearest, Math.hypot(a[0] - u, a[1] - v));
      if ((a[1] > v) !== (b[1] > v) && u < a[0] + (v - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) inside = !inside;
    }
    found.push(inside ? -nearest : nearest);
  }
  return found;
}

describe('a forearm cuff', () => {
  it.each(['shell', 'liner'] as const)('has a %s that is one valid solid, lying on the floor with its opening up', role => {
    const part = piece(role);
    for (const feature of part.features) if (feature.kind === 'sketch') closedProfile(profileOf(feature));
    const solid = built(part);
    const [min, max] = solid.bounds;
    const outer = role === 'shell' ? CUFF_DEFAULTS.gapMm + CUFF_DEFAULTS.wallMm : CUFF_DEFAULTS.gapMm;
    expect([min[0], max[0]]).toEqual([expect.closeTo(15, 2), expect.closeTo(195, 2)]);
    expect(max[1] - min[1]).toBeCloseTo(90 + 2 * outer, 0);
    expect(min[2]).toBeGreaterThan(-0.5);
    expect(min[2]).toBeLessThan(CUFF_DEFAULTS.wallMm + 0.5);
    expect(solid.faces.some(face => face.ref.face === 'start') && solid.faces.some(face => face.ref.face === 'end')).toBe(true);
  });

  it('stands off the measured arm by the gap, all along and between the readings', () => {
    // Without vents or straps, so every point of the mesh is on the band itself.
    const settings = { ventMm: 0, straps: 0 };
    const liftMm = cuffRecord(piece('shell', settings))!.liftMm;
    const shell = standOff(built(piece('shell', settings)).positions, liftMm);
    expect(Math.min(...shell)).toBeGreaterThan(CUFF_DEFAULTS.gapMm - 0.8);
    expect(Math.max(...shell)).toBeLessThan(CUFF_DEFAULTS.gapMm + CUFF_DEFAULTS.wallMm + 0.8);
    const liner = standOff(built(piece('liner', settings)).positions, liftMm);
    expect(Math.min(...liner)).toBeGreaterThan(-0.8);
    expect(Math.max(...liner)).toBeLessThan(CUFF_DEFAULTS.gapMm + 0.8);
  });

  it('cuts every vent and a pair of strap slots below the opening', () => {
    const layout = cuffLayout(measured, CUFF_DEFAULTS);
    expect(layout.side!.count).toBeGreaterThanOrEqual(4);
    expect(layout.side!.heightMm + CUFF_DEFAULTS.ventMm / 2).toBeLessThan(Math.min(...layout.straps.map(strap => strap.bottomMm)));
    const whole = built(piece('shell', { ventMm: 0, straps: 0 })), vented = built(piece('shell'));
    expect(vented.volumeMm3).toBeLessThan(whole.volumeMm3 * 0.95);
    // Each vent underneath and through each side leaves a wall of its own, as each slot does.
    const cut = vented.faces.length - whole.faces.length;
    expect(cut).toBeGreaterThanOrEqual(layout.bottom!.count + 2 * layout.side!.count + 8 * layout.straps.length);
  });

  // Shorter cuffs, so there are fewer vents to cut.
  it.each<[string, Partial<CuffSettings>]>([
    ['a thick wall and a wide gap', { wallMm: 4, gapMm: 6, toMm: 105 }],
    ['a narrow opening', { openingPercent: 50, toMm: 105 }],
    ['a wide opening and three straps', { openingPercent: 85, straps: 3, strapWidthMm: 20, toMm: 120 }],
    ['part of the forearm', { fromMm: 30, toMm: 140, straps: 1 }],
    ['foam and no vents', { liner: 'foam', ventMm: 0 }],
  ])('builds with %s', (_name, settings) => {
    built(piece('shell', settings));
    built(piece('liner', settings));
  });

  it.each([
    ['a small child’s arm', [reading('a', 10, 120, 42), reading('b', 70, 140, 48), reading('c', 130, 160, 55)]],
    ['a large arm that is deeper than wide near the elbow', [reading('a', 20, 200, 68), reading('b', 110, 280, 86), reading('c', 210, 330, 100)]],
    ['two readings only', [reading('a', 20, 170, 60), reading('b', 180, 260, 85)]],
  ])('builds round %s', (_name, readings) => {
    const reference = { ...measured, readings };
    for (const role of ['shell', 'liner'] as const) built(piece(role, {}, reference));
  });

  it('opens in the sketch editor as it was made', async () => {
    const solver = await loadSketchSolver();
    for (const feature of piece('shell').features) {
      if (feature.kind !== 'sketch') continue;
      const solved = solver.analyze(feature);
      expect([solved.conflicting, solved.problem]).toEqual([[], undefined]);
      for (const point of solved.sketch.points) {
        const before = feature.points.find(item => item.id === point.id)!.uv;
        expect(Math.hypot(point.uv[0] - before[0], point.uv[1] - before[1])).toBeLessThan(1e-6);
      }
    }
  });

  it.each<[Partial<CuffSettings>, RegExp]>([
    [{ fromMm: 0 }, /cannot reach past the readings/],
    [{ toMm: 220 }, /cannot reach past the readings/],
    [{ toMm: 60 }, /at least 60 mm long/],
    [{ openingPercent: 100 }, /Nothing closes all the way round/],
    [{ gapMm: 0 }, /A liner needs a gap/],
    [{ straps: 4, strapWidthMm: 50 }, /do not fit/],
    [{ ventMm: 20, ventSpacingMm: 40, openingPercent: 40 }, /would cut the edges of the opening/],
    [{ ventSpacingMm: 12 }, /Vents are spaced/],
  ])('refuses %o in words', (settings, message) => {
    expect(() => cuffLayout(measured, { ...CUFF_DEFAULTS, ...settings })).toThrow(message);
  });

  it('needs two complete readings', () => {
    expect(() => cuffLayout({ ...measured, readings: measured.readings.slice(0, 1) }, CUFF_DEFAULTS)).toThrow(/Two complete readings/);
  });
});

describe('the cuff proposal', () => {
  it('arrives as a shell and a liner to review, saying what was not checked, and accepting makes ordinary worn parts', () => {
    const proposed = proposeCuff(arm());
    const [shell, liner] = proposals(proposed);
    expect([shell!.title, liner!.title, liner!.requires]).toEqual(['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU', [shell!.id]]);
    expect(shell!.source.parameters.map(item => item.name)).toEqual(['gap', 'wall', 'from', 'to', 'opening', 'vent', 'ventSpacing', 'straps', 'strapWidth', 'liner'].map(name => `cuff.${name}`));
    expect(shell!.rationale.join(' ')).toContain('Skin pressure: not checked.');
    expect(shell!.rationale.join(' ')).toContain('Not a medical device.');
    expect(proposed.instances).toEqual([]);

    const made = accept(proposed);
    expect(parts(made).map(part => [part.name, part.material!.materialId, part.manufacturing?.process])).toEqual([
      ['Forearm cuff shell', 'mat-petg-generic', 'fdm'], ['Cuff liner', 'mat-tpu-generic', 'fdm'],
    ]);
    // Round the measured arm: its middle line where the arm's is.
    for (const instance of made.instances) {
      const part = resolvePart(made, instance.reference);
      expect(instance.positionMm[2] + cuffRecord(part)!.liftMm).toBeCloseTo(AXIS_HEIGHT_MM);
      expect(isCuffEdited(part)).toBe(false);
    }
    const reopened = openDocument(saveDocument(made)).document as AssemblyDocument;
    expect(parts(reopened).map(isCuffEdited)).toEqual([false, false]);
    // Worn even with the measurements taken out, because of what it was made from.
    const { measuredReference: _measured, ...bare } = reopened;
    const worn = wornIn([bare as AssemblyDocument]);
    expect([worn(bare as AssemblyDocument), ...parts(reopened).map(worn)]).toEqual([true, true, true]);
  });

  it('is rebuilt when a number is edited, and drops the liner when none is chosen', () => {
    const proposed = proposeCuff(arm());
    const [shell] = proposals(proposed);
    const thick = editProposal(proposed, shell!.id, { 'cuff.wall': 3, 'cuff.straps': '3' });
    const [now] = proposals(thick);
    expect(now!.source.parameters.filter(item => item.basis === 'edited').map(item => [item.name, item.value])).toEqual([['cuff.wall', 3], ['cuff.straps', '3']]);
    expect(now!.rationale.join(' ')).toContain('3 mm thick');
    expect(now!.rationale.join(' ')).toContain('3 straps');
    const bare = editProposal(thick, shell!.id, { 'cuff.liner': 'None' });
    expect(proposals(bare).map(item => item.title)).toEqual(['Forearm cuff shell']);
    expect(proposals(editProposal(bare, shell!.id, { 'cuff.liner': 'Foam' })).map(item => item.title)).toEqual(['Forearm cuff shell', 'Cuff liner, 3 mm foam']);
    expect(() => editProposal(proposed, shell!.id, { 'cuff.to': 400 })).toThrow(/cannot reach past the readings/);
  });

  it('is remade from a changed table while it waits, keeping the numbers already set', () => {
    const proposed = proposeCuff(arm());
    const set = editProposal(proposed, proposals(proposed)[0]!.id, { 'cuff.wall': 3 });
    expect(pendingCuffOutdated(set)).toBe(false);
    const moved = withReference(set, change({ circumferenceMm: 240 }));
    expect(pendingCuffOutdated(moved)).toBe(true);
    const again = proposeCuff(moved);
    expect(proposals(again)).toHaveLength(2);
    expect(proposals(again)[0]!.source.parameters.find(item => item.name === 'cuff.wall')).toMatchObject({ value: 3, basis: 'edited' });
    expect(pendingCuffOutdated(again)).toBe(false);
  });

  it('can have its liner turned down', () => {
    const proposed = proposeCuff(arm());
    const [shell, liner] = proposals(proposed);
    const made = acceptProposals(rejectProposal(proposed, liner!.id), [shell!.id]);
    expect(parts(made).map(part => part.name)).toEqual(['Forearm cuff shell']);
    expect(settingsOf(made).liner).toBe('none');
    const plan = cuffPlan(made, measured, [], settingsOf(made));
    expect([plan.missing, plan.stale, plan.orphaned]).toEqual([[], [], []]);
  });
});

describe('updating an accepted cuff', () => {
  const update = (assembly: AssemblyDocument, reference: MeasuredReference, settings: Partial<CuffSettings> = {}, replace = false) =>
    updateCuff(withReference(assembly, reference), reference, [], { ...settingsOf(assembly), ...settings }, replace);

  it('has nothing to do until the table or a number changes', () => {
    const made = accepted();
    const plan = cuffPlan(made, measured, [], settingsOf(made));
    expect([plan.missing, plan.stale, plan.orphaned, plan.edited]).toEqual([[], [], [], []]);
  });

  it('remakes the parts in place, and keeps the numbers', () => {
    const made = accepted();
    const next = update(made, change({ circumferenceMm: 240 }), { wallMm: 3 });
    expect(next.instances.map(item => item.id)).toEqual(made.instances.map(item => item.id));
    expect(next.parts).toHaveLength(2);
    expect(parts(next).map(part => part.versionId)).not.toEqual(parts(made).map(part => part.versionId));
    expect(settingsOf(next).wallMm).toBe(3);
    const reference = change({ circumferenceMm: 240 });
    expect(cuffPlan(next, reference, [], settingsOf(next)).stale).toEqual([]);
    expect(() => openDocument(saveDocument(next))).not.toThrow();
    built(parts(next)[0]!);
  });

  it('keeps a part edited by hand unless the user says to replace it', () => {
    const made = accepted();
    const shell = parts(made)[0]!;
    const byHand: AssemblyDocument = { ...made, parts: made.parts.map(part => part.id === shell.id ? { ...part, name: 'My shell' } : part) };
    const plan = cuffPlan(byHand, measured, [], { ...settingsOf(byHand), wallMm: 3 });
    expect(plan.edited.map(item => item.part.name)).toEqual(['My shell']);
    const kept = update(byHand, measured, { wallMm: 3, gapMm: 4 });
    expect(parts(kept).map(part => part.name)).toEqual(['My shell', 'Cuff liner']);
    expect(parts(kept)[0]!.versionId).toBe(shell.versionId);
    expect(parts(kept)[1]!.versionId).not.toBe(parts(made)[1]!.versionId);
    expect(settingsOf(kept).gapMm).toBe(4);
    const replaced = update(byHand, measured, { wallMm: 3 }, true);
    expect(parts(replaced).map(part => part.name)).toEqual(['Forearm cuff shell', 'Cuff liner']);
  });

  it('counts an edit made in the part’s own saved document', () => {
    const made = accepted();
    const own = { ...parts(made)[0]!, onePiece: { reason: '' } };
    expect(placedCuff(made, 'arm', [own]).map(item => item.edited)).toEqual([true, false]);
  });

  it('adds, swaps and removes the liner', () => {
    const made = accepted();
    const bare = update(made, measured, { liner: 'none' });
    expect(parts(bare).map(part => part.name)).toEqual(['Forearm cuff shell']);
    expect(bare.parts).toHaveLength(1);
    const foam = update(bare, measured, { liner: 'foam' });
    expect(parts(foam).map(part => part.material!.materialId)).toEqual(['mat-petg-generic', 'mat-eva-foam-generic']);
    expect(parts(foam)[1]!.manufacturing).toBeUndefined();
    expect(update(foam, measured, { liner: 'tpu' }).parts.some(part => part.material!.materialId === 'mat-tpu-generic')).toBe(true);
  });
});
