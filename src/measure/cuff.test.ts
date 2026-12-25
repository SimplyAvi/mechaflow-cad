// @vitest-environment node
/* Where everything on a cuff goes, its proposal and updating it, through the real proposal commands. */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, resolvePart, type AroundArm, type AssemblyDocument, type BodyReading, type MeasuredReference } from '../precision/documents';
import { poseMatrix, removeInstance } from '../precision/mates';
import { partMassKg } from '../precision/massProperties';
import { acceptProposals, editProposal, rejectProposal } from '../precision/proposals';
import { loadSketchSolver } from '../precision/sketchSolver';
import { armShape, AXIS_HEIGHT_MM, ovalPoint } from './armShape';
import { CUFF_DEFAULTS, RELIEF_MM, bandAlong, cuffLayout, cuffPlan, cuffRecord, isCuffEdited, pendingCuffOutdated, placedCuff, proposeCuff, reliefNotes, startingSettings, updateCuff, type CuffSettings } from './cuff';
import { withReference } from './reference';
import { wornIn } from './worn';
import { startKernel, measured, reading, arm, piece, built, proposals, accept, accepted, parts, change, settingsOf } from './cuffTestSupport';

beforeAll(startKernel);

const bony = (id: string, distanceMm: number, around: AroundArm) => ({ id, kind: 'bony' as const, name: id, distanceMm, around });

describe('a forearm cuff', () => {
  it('leaves out a vent that would run into a relief opening, so the two never meet', () => {
    const vents = (rows: { firstMm: number; count: number; spacingMm: number }[]) =>
      rows.flatMap(row => Array.from({ length: row.count }, (_, i) => row.firstMm + i * row.spacingMm));
    const plain = cuffLayout(measured, CUFF_DEFAULTS);
    // A bony point right over a side vent in the middle of the row, on the little-finger side.
    const atMm = vents(plain.side)[2]!;
    const marked: MeasuredReference = { ...measured, points: [{ id: 'p', kind: 'bony', name: 'Ulna', distanceMm: atMm, around: 'little' }] };
    const layout = cuffLayout(marked, { ...CUFF_DEFAULTS, straps: 0 });
    const relief = layout.reliefs[0]!;
    expect(layout.reliefs).toHaveLength(1);
    for (const x of vents(layout.side)) {
      expect(Math.hypot(x - relief.atMm, layout.side[0]!.heightMm - relief.heightMm)).toBeGreaterThanOrEqual((RELIEF_MM + CUFF_DEFAULTS.ventMm) / 2 + 3 - 1e-6);
    }
    // The vents either side of the opening stay, and the underside keeps them all.
    expect(vents(layout.side).filter(x => x < atMm).length).toBeGreaterThan(0);
    expect(vents(layout.side).filter(x => x > atMm).length).toBeGreaterThan(0);
    expect(vents(layout.bottom)).toEqual(vents(cuffLayout(measured, { ...CUFF_DEFAULTS, straps: 0 }).bottom));
  });

  it('leaves out an underside vent that a relief on the lower diagonal would run into', () => {
    // A child's arm, where a diagonal opening comes within a few millimetres of the middle.
    const child: MeasuredReference = { ...measured, readings: [reading('a', 10, 120, 42), reading('b', 130, 120, 42)] };
    const settings = { ...CUFF_DEFAULTS, straps: 0 };
    const usual = cuffLayout(child, settings).bottom.flatMap(row => Array.from({ length: row.count }, (_, i) => row.firstMm + i * row.spacingMm));
    const layout = cuffLayout({ ...child, points: [bony('Ulna', usual[1]!, 'under-little')] }, settings);
    expect(layout.reliefs).toHaveLength(1);
    expect(layout.bottom.flatMap(row => Array.from({ length: row.count }, (_, i) => row.firstMm + i * row.spacingMm))).toEqual(usual.filter((_, i) => i !== 1));
  });

  it('cuts one relief for a bump marked twice, and says so', () => {
    const marked: MeasuredReference = { ...measured, points: [bony('Knob', 60, 'little'), bony('Again', 60, 'little'), bony('Near', 75, 'little'), bony('Far', 90, 'little')] };
    const layout = cuffLayout(marked, CUFF_DEFAULTS), notes = reliefNotes(marked, layout);
    expect(layout.reliefs.map(relief => relief.atMm)).toEqual([60, 90]);
    expect(notes[1]).toContain('Again at 60 mm is in or right beside the relief opening over another marked point');
    expect(notes[2]).toContain('Near at 75 mm is in or right beside');
  });

  it('cuts no relief where the opening is already clear of the place, or where the arm curves too tightly', () => {
    const wide = { ...CUFF_DEFAULTS, openingPercent: 90, straps: 0 };
    const round: MeasuredReference = { ...measured, readings: [reading('a', 10, 232, 74), reading('b', 130, 232, 74)], points: [bony('Ridge', 70, 'top-little')] };
    expect(cuffLayout(round, wide).reliefs).toEqual([]);
    expect(reliefNotes(round, cuffLayout(round, wide))[0]).toContain('Ridge at 70 mm is in the opening');
    const flat: MeasuredReference = { ...measured, readings: [reading('a', 10, 130, 52), reading('b', 130, 130, 52)], points: [bony('Edge', 70, 'under-little')] };
    expect(cuffLayout(flat, CUFF_DEFAULTS).reliefs).toEqual([]);
    expect(reliefNotes(flat, cuffLayout(flat, CUFF_DEFAULTS))[0]).toContain('curves too tightly');
  });

  it('moves a strap clear of a relief opening', () => {
    const reference: MeasuredReference = { ...measured, points: [{ id: 'p', kind: 'bony', name: '', distanceMm: 36, around: 'thumb' }] };
    const layout = cuffLayout(reference, CUFF_DEFAULTS), usual = cuffLayout(measured, CUFF_DEFAULTS);
    expect(layout.reliefs).toHaveLength(1);
    expect(Math.abs(layout.straps[0]!.atMm - 36)).toBeGreaterThan(Math.abs(usual.straps[0]!.atMm - 36));
  });

  const little = (distanceMm: number, readings = measured.readings): MeasuredReference => ({ ...measured, readings, points: [bony('Bone', distanceMm, 'little')] });
  const featureIds = (reference: MeasuredReference, settings: CuffSettings) => piece('shell', settings, reference).features.map(feature => feature.id);

  it('cuts no relief that would reach an end or the opening, and says which, leaving the cuff as it was', () => {
    const settings = { ...CUFF_DEFAULTS, straps: 0 };
    const note = (atMm: number) => reliefNotes(little(atMm), cuffLayout(little(atMm), settings))[0];
    // 11 mm of opening and 8 mm of cuff beside it, from ends at 15 and 195 mm.
    for (const atMm of [15, 25, 33.9]) expect(note(atMm)).toContain('would reach the wrist end of the cuff, so the cuff is left whole. Pad around that spot or have a clinician check it.');
    for (const atMm of [176.1, 183, 195]) expect(note(atMm)).toContain('would reach the elbow end of the cuff');
    for (const atMm of [34.1, 100, 175.9]) expect(note(atMm)).toBe(`Relief opening cut over Bone at ${atMm} mm.`);
    const child: MeasuredReference = little(70, [reading('a', 10, 120, 42), reading('b', 130, 120, 42)]);
    expect(reliefNotes(child, cuffLayout(child, settings))[0]).toContain('would reach the edge of the opening along the top');
    for (const [reference, none] of [[little(25), measured], [little(183), measured], [child, { ...child, points: [] as MeasuredReference['points'] }]] as const) {
      expect(featureIds(reference, settings)).toEqual(featureIds(none, settings));
    }
  });

  it.each(([
    ['readings at 15 and 80 mm', [reading('a', 15, 165, 58), reading('b', 80, 200, 70)], ['thumb', 'little']],
    ['three readings to 105 mm', measured.readings.slice(0, 3), ['top-thumb', 'top-little', 'little', 'under-thumb']],
    ['a child’s arm', [reading('a', 10, 120, 42), reading('b', 90, 130, 48)], ['thumb', 'little', 'under-thumb', 'under-little', 'underneath']],
  ] as [string, BodyReading[], AroundArm[]][]))('never starts a cuff without a strap, wherever one bone is marked: %s', (_name, readings, sides) => {
    for (const around of sides) for (let atMm = 25; atMm <= 75; atMm += 2.5) {
      const reference: MeasuredReference = { ...measured, readings, points: [bony('Bone', atMm, around)] };
      const settings = startingSettings(reference), layout = cuffLayout(reference, settings);
      expect([around, atMm, layout.straps.length > 0]).toEqual([around, atMm, true]);
    }
  });

  it('starts with one strap where two would cost a relief, and keeps the straps asked for over a relief', () => {
    const reference = little(45, measured.readings.slice(0, 3));
    const [shell] = proposals(proposeCuff(withReference(newAssembly('Arm'), reference)));
    expect(shell!.source.parameters.find(item => item.name === 'cuff.straps')!.value).toBe(1);
    expect(cuffLayout(reference, { ...CUFF_DEFAULTS, straps: 1 }).reliefs).toHaveLength(1);
    const two = cuffLayout(reference, CUFF_DEFAULTS);
    expect([two.straps.length, two.reliefs.length]).toEqual([2, 0]);
    expect(reliefNotes(reference, two)[0]).toContain('it would leave no room for the strap slots. Use fewer or narrower straps to cut it.');
  });

  it('keeps one strap over a relief where a short cuff cannot have both', () => {
    const reference = little(50, [reading('a', 15, 165, 58), reading('b', 80, 200, 70)]);
    const layout = cuffLayout(reference, startingSettings(reference));
    expect([layout.straps.length, layout.reliefs.length]).toEqual([1, 0]);
    expect(reliefNotes(reference, layout)[0]).toContain('it would leave no room for the strap slots');
  });

  it('calls no place beside a relief that was not cut', () => {
    const reference: MeasuredReference = { ...measured, readings: measured.readings.slice(0, 3), points: [bony('One', 45, 'little'), bony('Two', 47, 'little')] };
    const layout = cuffLayout(reference, CUFF_DEFAULTS);
    expect(layout.reliefs).toEqual([]);
    expect(layout.fates.map(found => found.fate)).toEqual(['strap', 'strap']);
  });

  it('says in the reasons how many places got no relief, and why, naming none', () => {
    const reference: MeasuredReference = { ...measured, points: [bony('Ulna', 25, 'little'), bony('Radius', 100, 'thumb')] };
    const [shell] = proposals(proposeCuff(withReference(newAssembly('Arm'), reference)));
    const reasons = shell!.rationale.join('\n');
    expect(reasons).toContain('1 relief opening of 22 mm, with rounded edges, where the table marks places to keep clear.');
    expect(reasons).toContain('1 place marked to keep clear gets no relief opening: one there would reach an end of the cuff or the opening. Pad around it or have a clinician check.');
    expect(reasons).not.toMatch(/Ulna|Radius|bony/i);
  });

  it('says which readings have no section of their own, on screen and in the reasons', () => {
    const bump = [reading('a', 15, 176, 60), reading('b', 27, 192, 67), reading('c', 45, 180, 61), reading('d', 105, 220, 72)];
    const reference: MeasuredReference = { ...measured, readings: bump };
    const layout = cuffLayout(reference, CUFF_DEFAULTS);
    expect(layout.stations.map(station => station.atMm)).not.toContain(27);
    expect(layout.notes.join()).toContain('No section of its own for the reading at 27 mm');
    const [shell] = proposals(proposeCuff(withReference(newAssembly('Arm'), reference)));
    expect(shell!.rationale.join()).toContain('No section of its own for the reading at 27 mm');
    expect(cuffLayout(measured, CUFF_DEFAULTS).notes).toEqual([]);
    // One every 15 mm is more than the blend can follow: those left out are said, and none is lost.
    const many: MeasuredReference = { ...measured, readings: Array.from({ length: 13 }, (_, i) => reading(`m${i}`, 15 + i * 15, 176 + i * 9, 62 + i * 2.4)) };
    const close = cuffLayout(many, CUFF_DEFAULTS), noted = close.notes.join();
    for (const { distanceMm } of many.readings) {
      expect(close.stations.some(station => station.atMm === distanceMm)).toBe(!noted.includes(` ${distanceMm} mm`));
    }
  });

  const crowded: [string, BodyReading[], number][] = [
    ['three near the wrist', [reading('a', 15, 170, 58), reading('b', 45, 176, 60), reading('c', 60, 186, 64), reading('d', 195, 280, 88)], 1],
    ['a steady rise', [reading('a', 15, 170, 58), reading('b', 45, 174, 59), reading('c', 60, 186, 64), reading('d', 180, 270, 85)], 1],
    ['one more beside the usual five', [...measured.readings, reading('f', 66, 206, 71)], 3],
    ['two 5 mm apart', [reading('a', 15, 170, 58), reading('b', 45, 172, 60), reading('c', 50, 180, 64), reading('d', 195, 280, 88)], 3],
    ['three over a small bump', [reading('a', 15, 176, 62), reading('b', 50, 190, 65), reading('c', 60, 205, 71), reading('d', 70, 196, 67), reading('e', 195, 280, 88)], 3],
    ['the usual five', measured.readings, 1],
  ];
  it.each(crowded)('keeps to the arm all along it, between readings as well as at them: %s', (_name, readings, mostMm) => {
    const shape = armShape(readings)!, band = bandAlong(shape, shape.fromMm, shape.toMm);
    for (let atMm = shape.fromMm; atMm <= shape.toMm; atMm += 0.5) {
      const arm = shape.sectionAt(atMm)!, { oval, flareMm } = band.at(atMm);
      const off = Array.from({ length: 72 }, (_, k) => k * Math.PI / 36).map(direction => {
        const out = ([u, v]: readonly [number, number]) => u * Math.cos(direction) + v * Math.sin(direction);
        return out(ovalPoint(oval, direction, flareMm)) - out(ovalPoint(arm, direction));
      });
      expect([atMm, Math.min(...off)]).toEqual([atMm, expect.toSatisfy((least: number) => least >= 0)]);
      // The flare is 2 mm at the ends. The cuff's own oval is up to 1 mm outside the arm's between joins.
      expect([atMm, Math.max(...off)]).toEqual([atMm, expect.toSatisfy((most: number) => most <= mostMm + 1 + 2)]);
    }
    const notes = cuffLayout({ ...measured, readings }, CUFF_DEFAULTS).notes.join();
    for (const { distanceMm } of readings.filter(item => item.distanceMm! > shape.fromMm && item.distanceMm! < shape.toMm)) {
      expect(band.sections.some(section => section.atMm === distanceMm)).toBe(!notes.includes(` ${distanceMm} mm`));
    }
  });

  it('refuses readings no cuff can follow, and says how far off it stands where they change sharply', () => {
    const jump = [reading('a', 15, 170, 58), reading('b', 90, 172, 59), reading('c', 100, 230, 76), reading('d', 195, 235, 78)];
    expect(() => cuffLayout({ ...measured, readings: jump }, CUFF_DEFAULTS)).toThrow(/change too sharply along the arm/);
    const reasons = (readings: BodyReading[]) => proposals(proposeCuff(withReference(newAssembly('Arm'), { ...measured, readings })))[0]!.rationale.join();
    expect(reasons(crowded[4]![1])).toMatch(/up to [23](\.\d)? mm more where the readings change sharply/);
    expect(reasons(measured.readings)).not.toContain('change sharply');
  });

  it('keeps a 22 mm relief whose edges cannot all be rounded, and says to smooth them by hand', () => {
    const reference: MeasuredReference = { ...measured, readings: [reading('a', 10, 148, 56), reading('b', 130, 148, 56)], points: [bony('Ulna', 70, 'little')] };
    const layout = cuffLayout(reference, { ...CUFF_DEFAULTS, openingPercent: 50 });
    expect(layout.reliefs).toHaveLength(1);
    expect(reliefNotes(reference, layout)[0]).toBe('Relief opening cut over Ulna at 70 mm. Not all its edges could be rounded: smooth them by hand before wear.');
    const proposed = proposeCuff(withReference(newAssembly('Arm'), reference));
    const reasons = proposals(editProposal(proposed, proposals(proposed)[0]!.id, { 'cuff.opening': '50' }))[0]!.rationale.join('\n');
    expect(reasons).toContain('1 relief opening of 22 mm, with edges rounded where they can be');
    expect(reasons).toContain('1 relief opening has edges that could not be rounded. Smooth them by hand before wear.');
  });

  it('says of a sore spot what it says of a bony one where nothing covers it or it cannot be placed', () => {
    const sore = (around: AroundArm, distanceMm = 100) => ({ id: around, kind: 'sore' as const, name: 'Graze', distanceMm, around });
    const note = (reference: MeasuredReference, settings = CUFF_DEFAULTS) => reliefNotes(reference, cuffLayout(reference, settings))[0];
    expect(note({ ...measured, points: [sore('top')] })).toContain('is in the opening, so nothing covers it');
    expect(note({ ...measured, points: [sore('top-little')] }, { ...CUFF_DEFAULTS, openingPercent: 90 })).toContain('is in the opening, so nothing covers it');
    expect(note({ ...measured, points: [sore('top-little')] }, { ...CUFF_DEFAULTS, openingPercent: 40 })).toContain('is under the cuff and gets no relief opening');
    expect(note({ ...measured, arm: null, points: [sore('thumb')] })).toContain('cannot be placed');
    expect(note({ ...measured, arm: null, points: [sore('underneath')] })).toContain('is under the cuff');
  });

  it('refuses one strap too wide for the cuff in words of one strap', () => {
    expect(() => cuffLayout(measured, { ...CUFF_DEFAULTS, straps: 1, strapWidthMm: 50, toMm: 75 }))
      .toThrow('A strap 50 mm wide does not fit on a 60 mm cuff. Use a narrower one.');
  });

  it('draws an arm whose end readings are sixteenths of an inch', () => {
    for (const [first, last] of [[15, 87.3125], [14.2875, 90], [17.4625, 87.3125]] as const) {
      const reference = { ...little(last), readings: [reading('a', first, 176, 62), reading('b', last, 220, 72)] };
      const layout = cuffLayout(reference, { ...CUFF_DEFAULTS, straps: 0 });
      expect(layout.toMm).toBe(last);
      expect(reliefNotes(reference, layout)[0]).toContain('would reach the elbow end of the cuff');
    }
  });

  it.each([[10.3, 128.3], [10.4, 70.4], [3.3, 128.3], [2.4, 65.4]])('draws an even arm read at %s and %s mm', (first, last) => {
    const layout = cuffLayout({ ...measured, readings: [reading('a', first, 176, 62), reading('b', last, 220, 72)] }, { ...CUFF_DEFAULTS, straps: 0 });
    expect([layout.fromMm, layout.toMm]).toEqual([first, last]);
    expect(layout.strayMm).toBeLessThan(1);
  });

  it('opens in the sketch editor as it was made', async () => {
    const solver = await loadSketchSolver();
    const relieved = { ...measured, points: [bony('Side', 60, 'little'), bony('Top', 120, 'top-thumb')] };
    for (const feature of [...piece('shell').features, ...piece('liner', { straps: 0 }, relieved).features]) {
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
    [{ gapMm: 0 }, /A cuff is always padded/],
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

describe('a cuff open along the palm side', () => {
  // The captain's direction: the forearm piece of the hand assist is one printed part, its springs on the back of the
  // forearm, so the cuff it is made from is whole along the back and opens on the palm side.
  const palm = { ...CUFF_DEFAULTS, openOn: 'palm' as const };

  it('is open under the arm and whole along the back, with no vents in the back', () => {
    const sore = (around: AroundArm) => ({ id: around, kind: 'sore' as const, name: 'Graze', distanceMm: 100, around });
    const note = (around: AroundArm, settings: CuffSettings) => reliefNotes({ ...measured, points: [sore(around)] }, cuffLayout({ ...measured, points: [sore(around)] }, settings))[0];
    expect(note('underneath', palm)).toContain('is in the opening, so nothing covers it');
    expect(note('top', palm)).toContain('is under the cuff');
    expect(note('top', CUFF_DEFAULTS)).toContain('is in the opening, so nothing covers it');
    const layout = cuffLayout(measured, palm);
    expect(layout.bottom).toEqual([]);
    expect(layout.side.length).toBeGreaterThan(0);
    expect(layout.notes).toContain('No vents along the back of the forearm, which carries the springs of a hand assist.');
    expect(cuffLayout(measured, CUFF_DEFAULTS).bottom.length).toBeGreaterThan(0);
  });

  // Builds the shell and the liner with the kernel: about 23 s on a CI runner, and past 30 s on a slow one.
  it('is drawn as the usual cuff and placed turned over about the arm, its middle line on the arm’s', () => {
    const proposed = proposeCuff(arm());
    const turned = accept(editProposal(proposed, proposals(proposed)[0]!.id, { 'cuff.openOn': 'Along the palm side' }));
    expect(proposals(turned)[0]!.rationale.join(' ')).toContain('It is open along the palm side over 70% of the arm’s width');
    for (const instance of turned.instances) {
      const part = resolvePart(turned, instance.reference), lift = cuffRecord(part)!.liftMm;
      expect(instance.rotationRad).toEqual([Math.PI, 0, 0]);
      expect(instance.positionMm[2] - lift).toBeCloseTo(AXIS_HEIGHT_MM);
      // The middle of the band, under the arm in its own file, is over it as worn.
      const under = new Vector3(100, 0, 0).applyMatrix4(poseMatrix(instance));
      expect(under.z).toBeCloseTo(AXIS_HEIGHT_MM + lift);
    }
    expect(parts(turned).map(part => built(part)).length).toBe(2);
    expect(() => editProposal(proposed, proposals(proposed)[0]!.id, { 'cuff.openOn': 'Along the side' })).toThrow('Open must be one of Along the back, Along the palm side.');
  }, 60_000);

  it('turns a cuff already worn over when the side it opens on changes, and back again', () => {
    const first = accepted();
    const turned = updateCuff(first, measured, [], { ...settingsOf(first), openOn: 'palm' });
    for (const instance of turned.instances) {
      expect(instance.rotationRad).toEqual([Math.PI, 0, 0]);
      expect(instance.positionMm[2] - cuffRecord(resolvePart(turned, instance.reference))!.liftMm).toBeCloseTo(AXIS_HEIGHT_MM);
    }
    const back = updateCuff(turned, measured, [], { ...settingsOf(turned), openOn: 'back' });
    for (const instance of back.instances) {
      expect(instance.rotationRad).toEqual([0, 0, 0]);
      expect(instance.positionMm[2] + cuffRecord(resolvePart(back, instance.reference))!.liftMm).toBeCloseTo(AXIS_HEIGHT_MM);
    }
  });
});

describe('the cuff proposal', () => {
  it('arrives as a shell and a liner to review, saying what was not checked, and accepting makes ordinary worn parts', () => {
    const proposed = proposeCuff(arm());
    const [shell, liner] = proposals(proposed);
    expect([shell!.title, liner!.title, liner!.requires]).toEqual(['Forearm cuff shell', 'Cuff liner, 3 mm soft TPU', [shell!.id]]);
    expect(shell!.source.parameters.map(item => item.name)).toEqual(['gap', 'wall', 'from', 'to', 'opening', 'openOn', 'vent', 'ventSpacing', 'straps', 'strapWidth', 'liner', 'shellMaterial'].map(name => `cuff.${name}`));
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

  it('is rebuilt when a number is edited, and is always padded', () => {
    const proposed = proposeCuff(arm());
    const [shell] = proposals(proposed);
    const thick = editProposal(proposed, shell!.id, { 'cuff.wall': 3, 'cuff.straps': '3' });
    const [now] = proposals(thick);
    expect(now!.source.parameters.filter(item => item.basis === 'edited').map(item => [item.name, item.value])).toEqual([['cuff.wall', 3], ['cuff.straps', '3']]);
    expect(now!.rationale.join(' ')).toContain('3 mm thick');
    expect(now!.rationale.join(' ')).toContain('3 straps');
    expect(() => editProposal(proposed, shell!.id, { 'cuff.liner': 'None' })).toThrow(/Liner must be one of Soft TPU, Foam\./);
    expect(proposals(editProposal(thick, shell!.id, { 'cuff.liner': 'Foam' })).map(item => item.title)).toEqual(['Forearm cuff shell', 'Cuff liner, 3 mm foam']);
    expect(() => editProposal(proposed, shell!.id, { 'cuff.to': 400 })).toThrow(/cannot reach past the readings/);
    for (const blank of ['', '  ']) {
      expect(() => editProposal(proposed, shell!.id, { 'cuff.straps': blank })).toThrow('Straps must be a number.');
      expect(() => editProposal(proposed, shell!.id, { 'cuff.opening': blank })).toThrow('Opening, % of arm width must be a number.');
    }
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

  it('is out of date when a new mark changes only its reasons', () => {
    const proposed = proposeCuff(arm());
    const marked = (name: string) => withReference(proposed, { ...measured, points: [bony(name, 25, 'little')] });
    const drawn = (assembly: AssemblyDocument) => parts(accept(assembly)).map(part => cuffRecord(part)!.drawn);
    expect(pendingCuffOutdated(marked('Ulna'))).toBe(true);
    const again = proposeCuff(marked('Ulna'));
    expect(drawn(again)).toEqual(drawn(proposed));
    expect(proposals(again)[0]!.rationale.join()).toContain('1 place marked to keep clear gets no relief opening');
    expect(pendingCuffOutdated(again)).toBe(false);
    expect(pendingCuffOutdated(withReference(again, { ...measured, points: [bony('Renamed', 25, 'little')] }))).toBe(false);
    expect(pendingCuffOutdated(withReference(again, measured))).toBe(true);
  });

  it('saves no marked point’s name or kind with the design', () => {
    const reference: MeasuredReference = { ...measured, points: [
      { id: 'p', kind: 'sore', name: 'Zebra graze', distanceMm: 80, around: 'thumb' }, { id: 'q', kind: 'bony', name: 'Zebra knob', distanceMm: 30, around: 'little' },
    ] };
    const made = accept(proposeCuff(withReference(newAssembly('Arm'), reference)));
    const { measuredReference: _measured, ...bare } = made;
    expect(JSON.stringify(bare)).not.toMatch(/Zebra|[Ss]ore spot|[Bb]ony|"sore"/);
  });

  it('draws only the liner again once the shell is accepted, to the shell’s numbers', () => {
    const proposed = proposeCuff(arm());
    const set = editProposal(proposed, proposals(proposed)[0]!.id, { 'cuff.gap': 5 });
    const [shell] = proposals(set);
    const half = acceptProposals(set, [shell!.id]);
    expect(pendingCuffOutdated(half)).toBe(false);
    const moved = withReference(half, change({ circumferenceMm: 240 }));
    expect(pendingCuffOutdated(moved)).toBe(true);
    const again = proposeCuff(moved);
    const waiting = proposals(again).filter(item => item.status === 'pending');
    expect(waiting.map(item => [item.title, item.requires])).toEqual([['Cuff liner, 5 mm soft TPU', [shell!.id]]]);
    // A liner waiting for review is not also added by Update cuff.
    expect(cuffPlan(half, measured, [], settingsOf(half)).missing).toEqual([]);
    expect(parts(accept(again)).map(part => part.name)).toEqual(['Forearm cuff shell', 'Cuff liner']);
  });

  it('takes nothing from a cuff that was removed', () => {
    const first = accepted();
    const thick = updateCuff(first, measured, [], { ...settingsOf(first), wallMm: 4 });
    const emptied = thick.instances.reduce((current, item) => removeInstance(current, item.id), thick);
    const next = accept(proposeCuff(emptied));
    expect(settingsOf(next).wallMm).toBe(CUFF_DEFAULTS.wallMm);
    expect(cuffPlan(next, measured, [], settingsOf(next)).stale).toEqual([]);
  });

  it('can have its liner turned down, and Update cuff puts one back', () => {
    const proposed = proposeCuff(arm());
    const [shell, liner] = proposals(proposed);
    const made = acceptProposals(rejectProposal(proposed, liner!.id), [shell!.id]);
    expect(parts(made).map(part => part.name)).toEqual(['Forearm cuff shell']);
    const plan = cuffPlan(made, measured, [], settingsOf(made));
    expect([plan.missing, plan.stale]).toEqual([['liner'], []]);
  });
});

describe('updating an accepted cuff', () => {
  const update = (assembly: AssemblyDocument, reference: MeasuredReference, settings: Partial<CuffSettings> = {}, replace = false) =>
    updateCuff(withReference(assembly, reference), reference, [], { ...settingsOf(assembly), ...settings }, replace);

  it('has nothing to do until the table or a number changes', () => {
    const made = accepted();
    const plan = cuffPlan(made, measured, [], settingsOf(made));
    expect([plan.missing, plan.stale, plan.edited]).toEqual([[], [], []]);
  });

  // Builds the shell with the kernel: about 15 s on a CI runner, and 21 s on a slow one.
  it('remakes the parts in place, and keeps the numbers', () => {
    const made = accepted();
    const next = update(made, change({ circumferenceMm: 240 }), { wallMm: 3, toMm: 105 });
    expect(next.instances.map(item => item.id)).toEqual(made.instances.map(item => item.id));
    expect(next.parts).toHaveLength(2);
    expect(parts(next).map(part => part.versionId)).not.toEqual(parts(made).map(part => part.versionId));
    expect(settingsOf(next).wallMm).toBe(3);
    const reference = change({ circumferenceMm: 240 });
    expect(cuffPlan(next, reference, [], settingsOf(next)).stale).toEqual([]);
    expect(() => openDocument(saveDocument(next))).not.toThrow();
    built(parts(next)[0]!);
  }, 60_000);

  it.each([
    ['Vent spacing', { ventMm: 0 }, { ventSpacingMm: Number.NaN }],
    ['Strap width', { straps: 0 }, { strapWidthMm: Number.NaN }],
  ])('names a blank %s though nothing uses it, and saves once it is a number', (label, unused, blank) => {
    const made = accepted();
    expect(() => update(made, measured, { ...unused, ...blank })).toThrow(`${label} must be a number.`);
    expect(() => openDocument(saveDocument(update(made, measured, unused)))).not.toThrow();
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

  it('swaps the liner, and adds back one that was removed', () => {
    const made = accepted();
    const foam = update(made, measured, { liner: 'foam' });
    expect(parts(foam).map(part => part.material!.materialId)).toEqual(['mat-petg-generic', 'mat-eva-foam-generic']);
    expect(parts(foam)[1]!.manufacturing).toBeUndefined();
    const bare = removeInstance(foam, foam.instances[1]!.id);
    expect(settingsOf(bare).liner).toBe('foam');
    expect(parts(update(bare, measured, { liner: 'tpu' })).map(part => part.material!.materialId)).toEqual(['mat-petg-generic', 'mat-tpu-generic']);
  });
});

describe('what a cuff weighs', { timeout: 60_000 }, () => {
  // The study of a 5 kg arm weighed the default shell and liner at 201 g, and a 1.6 mm carbon-filled nylon shell at 60 g.
  const kg = (role: 'shell' | 'liner', settings: Partial<CuffSettings> = {}) => {
    const part = piece(role, settings), solid = built(part);
    return partMassKg(part, () => ({ solid, revision: 'built' }))!;
  };

  it('is about 200 g for the default shell and liner', () => {
    const grams = (kg('shell') + kg('liner')) * 1000;
    expect(grams).toBeGreaterThan(190);
    expect(grams).toBeLessThan(215);
  });

  it('is about 60 g for a 1.6 mm carbon-filled nylon shell', () => {
    const grams = kg('shell', { wallMm: 1.6, shellMaterialId: 'mat-carbon-fiber-nylon' }) * 1000;
    expect(grams).toBeGreaterThan(55);
    expect(grams).toBeLessThan(65);
  });

  it('follows the wall, close to in proportion', () => {
    const thin = kg('shell', { wallMm: 1.6 }), thick = kg('shell', { wallMm: 3.2 });
    expect(thick / thin).toBeGreaterThan(1.9);
    expect(thick / thin).toBeLessThan(2.1);
  });
});
