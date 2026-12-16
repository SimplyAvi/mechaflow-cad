import { beforeAll, describe, expect, it } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { kernelPart } from '../kernel/types';
import { partFromRecord, readRecord, userRecord } from '../library/records';
import { recordDiff } from '../library/upgrade';
import { inProcessKernel } from '../test/inProcessKernel';
import featured from '../../tests/fixtures/documents/featured.mfpart.json';
import { openDocument } from './documentFile';
import {
  identity, insertPart, newAssembly, newPart,
  type PartDocument, type PrintSetup, type SketchFeature,
} from './documents';
import { materialOptions } from './massProperties';
import type { Vec3 } from './model';
import { buildFit, thinnestWall, volumeAndArea } from './printChecks';
import { findingsFor, solidToCheck, type CheckedSolid } from './findings';
import { estimatePrint, printMaterial, printProcesses, printProcessIds, setProcess, setSetup } from './printing';
import { defaultProfile } from './processRules';
import { acrossLayers, checkStudy, createStudy, putFixture, putLoad, studyMaterial } from './studies';

let kernel: GeometryKernel;
beforeAll(async () => {
  kernel = inProcessKernel();
  await kernel.load();
});

type UV = [number, number];
const rectangle = (width: number, height: number): UV[] => [[0, 0], [width, 0], [width, height], [0, height]];

/** An outline, with any round holes, extruded from a datum plane. */
function part(outline: UV[], depthMm: number, { plane = 'XY', holes = [] as { at: UV; radius: number }[] } = {}): PartDocument {
  const draft = newPart('Printed block');
  const points = outline.map((uv, i) => ({ id: `p${i}`, uv }));
  const sketch: SketchFeature = {
    id: identity(), kind: 'sketch', name: 'Sketch', planeId: draft.datumPlanes.find(item => item.plane === plane)!.id,
    points: [...points, ...holes.map((hole, i) => ({ id: `c${i}`, uv: hole.at }))],
    entities: [
      ...points.map((point, i) => ({ id: `l${i}`, kind: 'line' as const, start: point.id, end: points[(i + 1) % points.length].id })),
      ...holes.map((hole, i) => ({ id: `h${i}`, kind: 'circle' as const, center: `c${i}`, radius: hole.radius })),
    ],
    dimensions: [], constraints: [], metadata: {},
  };
  const extrude = { id: identity(), kind: 'extrude' as const, name: 'Extrude', sketchId: sketch.id, depthMm, metadata: {} };
  return { ...draft, features: [sketch, extrude], body: { id: identity(), featureId: extrude.id, color: '#5b7c99' } };
}
const petg = { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' };
const fdm = (value: PartDocument): PartDocument => setProcess({ ...value, material: petg }, 'fdm');
const turned = (value: PartDocument, buildDirection: Vec3): PartDocument => setSetup(value, { ...value.manufacturing!, buildDirection });

async function solid(value: PartDocument): Promise<CheckedSolid> {
  const evaluation = await kernel.evaluate(kernelPart(value));
  expect(evaluation.failure).toBeNull();
  const made = solidToCheck(value, () => ({ solid: evaluation.solid!, revision: 'test' }));
  if (!('mesh' in made)) throw Error('No solid to check.');
  return made;
}
const findings = async (value: PartDocument) =>
  Object.fromEntries(findingsFor(value, await solid(value)).map(finding => [finding.id, finding]));

/** A post with an arm reaching out 20 mm from its top, drawn side on. */
const gantry = () => part([[0, 0], [10, 0], [10, 20], [30, 20], [30, 25], [0, 25]], 10, { plane: 'XZ' });

describe('choosing a process', () => {
  it('takes the process’s own layer height and infill, keeps the way up, and can be cleared', () => {
    const block = part(rectangle(40, 20), 10);
    const filament = setProcess(block, 'fdm');
    expect(filament.manufacturing).toEqual({ process: 'fdm', buildDirection: [0, 0, 1], layerHeightMm: 0.2, infillPercent: 20 });
    const resin = setProcess(turned(filament, [1, 0, 0]), 'sla');
    expect(resin.manufacturing).toEqual({ process: 'sla', buildDirection: [1, 0, 0], layerHeightMm: 0.05 });
    expect(setProcess(resin, 'sls').manufacturing).toMatchObject({ process: 'sls', layerHeightMm: 0.1 });
    expect(setProcess(resin, null)).not.toHaveProperty('manufacturing');
    expect(block).not.toHaveProperty('manufacturing');
  });

  it('keeps the print setup of a part saved to your own library, and shows when a version changes it', () => {
    const license = { identifier: 'private', redistribution: 'review-required' as const, attribution: 'Mine' };
    const block = fdm(part(rectangle(40, 20), 10));
    const first = userRecord(block, 'block', '1', license), second = userRecord(turned(block, [1, 0, 0]), 'block', '2', license);
    expect(partFromRecord(readRecord(first)).manufacturing).toEqual(block.manufacturing);
    expect(recordDiff(first, second)).toEqual([{
      label: 'Process', before: 'FDM, +Z up, 0.2 mm layers, 20% infill', after: 'FDM, +X up, 0.2 mm layers, 20% infill',
    }]);
  });

  it('refuses to print a bought part or lay a layer no printer lays', () => {
    const bought = { ...part(rectangle(4, 4), 4), source: { kind: 'library' as const, libraryId: 'lib', itemId: 'item', version: '1' } };
    expect(() => setProcess(bought, 'fdm')).toThrow('bought');
    const block = fdm(part(rectangle(40, 20), 10));
    expect(() => setSetup(block, { ...block.manufacturing as PrintSetup, layerHeightMm: 3 })).toThrow();
    expect(() => turned(block, [1, 1, 0])).toThrow('unit vector');
  });

  it('has complete assumptions for every material a process lists', () => {
    for (const id of printProcessIds) {
      const profile = printProcesses[id];
      expect(profile.layerHeightsMm).toContain(profile.defaultLayerHeightMm);
      for (const [materialId, assumed] of Object.entries(profile.materials)) {
        const material = materialOptions.find(item => item.materialId === materialId)!;
        expect(material, materialId).toMatchObject({ elasticModulusGpa: expect.any(Number), tensileStrengthMpa: expect.any(Number), poissonRatio: expect.any(Number) });
        expect(assumed.acrossStrength).toBeGreaterThan(0);
        expect(assumed.acrossStrength).toBeLessThanOrEqual(1);
        expect(assumed.usdPerKg[0]).toBeLessThan(assumed.usdPerKg[1]);
      }
    }
  });
});

describe('printability on the solid the kernel builds', () => {
  it('passes a plain block on the bed', async () => {
    const block = await findings(fdm(part(rectangle(40, 20), 10)));
    expect(block.fit).toMatchObject({ state: 'ok', detail: '40 × 20 × 10 mm this way up, inside 220 × 220 × 250 mm.' });
    expect(block.wall).toMatchObject({ state: 'ok', faces: [] });
    expect(block.overhang).toMatchObject({ state: 'ok', faces: [] });
  });

  it('measures a plate, and a sliver left beside a hole, thinner than the process prints', async () => {
    const plate = await findings(fdm(part(rectangle(40, 20), 0.5)));
    expect(plate.wall).toMatchObject({ state: 'warning', detail: expect.stringContaining('About 0.5 mm') });
    expect(plate.wall.faces).toHaveLength(1);

    // A ⌀10 hole whose edge is 0.4 mm in from the side of the block.
    const pierced = await solid(fdm(part(rectangle(40, 20), 10, { holes: [{ at: [20, 5.4], radius: 5 }] })));
    expect(thinnestWall(pierced.mesh)!.thicknessMm).toBeCloseTo(0.4, 1);
    // Resin prints the same 0.7 mm wall that filament does not.
    const web = fdm(part(rectangle(40, 20), 10, { holes: [{ at: [20, 5.7], radius: 5 }] }));
    expect((await findings(web)).wall.state).toBe('warning');
    expect((await findings(setProcess(web, 'sla'))).wall.state).toBe('ok');
  });

  it('does not read the chamfers, fillets and corners of a sound part as thin walls', async () => {
    const document = openDocument(featured).document as PartDocument;
    const thinnest = thinnestWall((await solid(fdm(document))).mesh)!;
    expect(thinnest.thicknessMm).toBeGreaterThan(defaultProfile('fdm').limits.minWallMm!.value);
  });

  it('finds the underside of an arm, and loses it with the part turned over', async () => {
    const upright = fdm(gantry());
    const hanging = (await findings(upright)).overhang;
    // 20 mm of arm by 10 mm of depth.
    expect(hanging).toMatchObject({ state: 'warning', detail: expect.stringContaining('200 mm²') });
    expect(hanging.faces).toHaveLength(1);
    expect((await findings(turned(upright, [0, 0, -1]))).overhang.state).toBe('ok');
    expect((await findings(setProcess(upright, 'sls'))).overhang.state).toBe('not-needed');
  });

  it('allows a slope up to the process’s angle from vertical', async () => {
    // Sides leaning out from the bed: 45° prints with filament, 60° does not.
    const flare = (lean: number) => fdm(part([[0, 0], [10, 0], [10 + lean, 10], [-lean, 10]], 10, { plane: 'XZ' }));
    expect((await findings(flare(10))).overhang.state).toBe('ok');
    expect((await findings(flare(17.32))).overhang.state).toBe('warning');
    expect((await findings(setProcess(flare(17.32), 'sla'))).overhang.state).toBe('ok');
  });

  it('turns the part on the bed to fit it, and says when no turn does', async () => {
    const volume: Vec3 = [220, 220, 250];
    // Too long for either side of the bed, but not for its diagonal.
    const rail = (await solid(fdm(part(rectangle(290, 10), 10)))).mesh;
    expect(buildFit(rail, [0, 0, 1], volume)).toMatchObject({ fits: true });
    // What fits as modeled is not turned: the size read is the size drawn.
    const plate = (await solid(fdm(part(rectangle(200, 30), 10)))).mesh;
    expect(buildFit(plate, [0, 0, 1], volume).sizeMm.map(value => Math.round(value))).toEqual([200, 30, 10]);
    expect(buildFit(rail, [1, 0, 0], volume)).toMatchObject({ fits: false });
    expect(buildFit(rail, [1, 0, 0], volume).sizeMm[2]).toBeCloseTo(290, 3);
    const long = await findings(fdm(part(rectangle(400, 10), 10)));
    expect(long.fit).toMatchObject({ state: 'warning', detail: expect.stringContaining('does not fit') });
  });

  it('checks an imported box without the kernel, and not a shape made of overlapping pieces', () => {
    const imported = (primitive: object) => ({
      ...newPart('Imported'), features: [{ id: 'base', kind: 'imported-primitive' as const, name: 'Base', primitive, metadata: {} }],
      body: { id: 'body', featureId: 'base', color: '#5b7c99' },
    }) as PartDocument;
    const box = solidToCheck(imported({ kind: 'box', size: [10, 20, 30] }), () => null);
    expect('mesh' in box && volumeAndArea(box.mesh)).toMatchObject({ volumeMm3: expect.closeTo(6000, 3) });
    const stack = imported({ kind: 'stack', baseMm: 0, sections: [{ shape: 'circle', sizeMm: 4, boreMm: null, lengthMm: 8 }] });
    expect(solidToCheck(stack, () => null)).toEqual({ problem: expect.stringContaining('overlapping') });
    expect(solidToCheck(newPart(), () => null)).toEqual({ problem: expect.stringContaining('Model this part') });
    expect(solidToCheck(part(rectangle(1, 1), 1), () => null)).toEqual({ building: true });
  });
});

describe('time and cost', () => {
  it('keeps the filmed base-plate slicer figure inside the estimate', async () => {
    // This is the 164 × 92 × 10 mm base plate used by the robot-arm walkthrough.
    const basePlate = fdm({ ...part(rectangle(164, 92), 10), name: 'Base plate' });
    const estimate = estimatePrint(basePlate, await solid(basePlate))!;

    expect(estimate.hours[1]).toBeGreaterThanOrEqual(137 / 60);
    expect(estimate.assumptions.join(' ')).toContain('perimeter and infill motion, travel and acceleration limits');
  });

  it('gives ranges that follow the layers, the infill and the way up, with what they assume', async () => {
    const block = fdm(part(rectangle(40, 20), 10));
    const made = await solid(block);
    const base = estimatePrint(block, made)!;
    expect(base.layers).toBe(50);
    expect(base.hours[0]).toBeGreaterThan(0);
    expect(base.hours[1]).toBeGreaterThan(base.hours[0]);
    expect(base.usd![1]).toBeGreaterThan(base.usd![0]);
    expect(base.assumptions.join(' ')).toMatch(/Generic desktop filament printer, 220 × 220 × 250 mm/);
    expect(base.assumptions.join(' ')).toMatch(/20% infill/);
    expect(base.assumptions.join(' ')).toMatch(/\$20 to \$40 per kg/);
    expect(base.assumptions.join(' ')).toMatch(/Leaves out labor/);

    const setup = block.manufacturing as PrintSetup & { process: 'fdm' };
    const fine = estimatePrint(setSetup(block, { ...setup, layerHeightMm: 0.12 }), made)!;
    expect(fine.layers).toBe(84);
    expect(fine.hours[1]).toBeGreaterThan(base.hours[1]);
    const dense = estimatePrint(setSetup(block, { ...setup, infillPercent: 100 }), made)!;
    expect(dense.usd![0]).toBeGreaterThan(base.usd![0]);
    expect(estimatePrint(turned(block, [1, 0, 0]), made)!.layers).toBe(200);
  });

  it('gives no cost without a material the process uses, and nothing for a part that does not fit', async () => {
    const block = setProcess(part(rectangle(40, 20), 10), 'sla');
    const made = await solid(block);
    expect(estimatePrint(block, made)).toMatchObject({ usd: null, assumptions: expect.arrayContaining(['Cost needs a material that SLA printing uses.']) });
    const long = fdm(part(rectangle(400, 10), 10));
    expect(estimatePrint(long, await solid(long))).toBeNull();
  });
});

describe('strength by direction', () => {
  it('is the material’s own within a layer and less across layers, by process', () => {
    const block = fdm(part(rectangle(40, 20), 10));
    expect(printMaterial(block)).toMatchObject({
      process: 'fdm', buildDirection: [0, 0, 1], poissonRatio: 0.38,
      inLayer: { stiffnessGpa: 2.1, strengthMpa: 50 }, acrossLayers: { stiffnessGpa: 1.785, strengthMpa: 30 },
    });
    expect(printMaterial(block)!.notes.join(' ')).toMatch(/not test data.*20% infill/s);
    expect(printMaterial({ ...block, material: null })).toBeNull();
    expect(printMaterial(part(rectangle(40, 20), 10))).toBeNull();
  });

  it('flows into a component’s study, turned with the component', () => {
    const block = fdm(part(rectangle(40, 20), 10));
    // Stood on its side: a quarter turn about X takes the part's +Z to the assembly's −Y.
    const assembly = insertPart(newAssembly(), block, [0, 0, 0], [Math.PI / 2, 0, 0]);
    const instanceId = assembly.instances[0].id;
    const made = createStudy(assembly, instanceId);
    const material = studyMaterial(made.document, instanceId)!;
    expect(material.buildDirection.map(value => Number(value.toFixed(9)) + 0)).toEqual([0, -1, 0]);
    expect(material.acrossLayers).toEqual({ stiffnessGpa: 1.785, strengthMpa: 30 });

    const face = { kind: 'face' as const, face: { featureId: block.body!.featureId, face: 'end' } };
    const push = { id: 'push', name: 'Push', kind: 'force' as const, target: face, forceN: [0, 10, 0] as Vec3, provenance: 'user-stated' as const, reason: 'Set by you.' };
    expect(acrossLayers(push, material)).toBe(true);
    expect(acrossLayers({ ...push, forceN: [10, 0, 0] }, material)).toBe(false);
    expect(acrossLayers({ ...push, forceN: null }, material)).toBe(false);
  });

  it('leaves a study unresolved while its material cannot be printed by its process', () => {
    const block = setProcess({ ...part(rectangle(40, 20), 10), material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } }, 'fdm');
    const made = createStudy(block, null);
    const face = (name: string) => ({ kind: 'face' as const, face: { featureId: block.body!.featureId, face: name } });
    let document = putFixture(made.document, made.studyId, { id: 'held', name: 'Held', target: face('start'), provenance: 'user-stated', reason: 'Set by you.' });
    document = putLoad(document, made.studyId, { id: 'push', name: 'Push', kind: 'force', target: face('end'), forceN: [0, 0, -5], provenance: 'user-stated', reason: 'Set by you.' });
    const known = { keys: new Set([`${block.body!.featureId}/start`, `${block.body!.featureId}/end`]) };
    const study = document.studies![0];
    const issues = checkStudy(document, study, known).issues;
    expect(issues).toContainEqual(expect.stringContaining('not a material FDM printing uses'));
    expect(studyMaterial(document, null)).toBeNull();
    expect(checkStudy({ ...document, material: petg }, study, known).issues).not.toContainEqual(expect.stringContaining('printing uses'));
  });
});
