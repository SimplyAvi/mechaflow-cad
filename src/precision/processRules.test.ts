import { beforeAll, describe, expect, it } from 'vitest';
import seed from '../../data/process-rules.seed.json';
import type { GeometryKernel } from '../kernel/client';
import { kernelPart } from '../kernel/types';
import { partFromRecord, readRecord, userRecord } from '../library/records';
import { recordDiff } from '../library/upgrade';
import { inProcessKernel } from '../test/inProcessKernel';
import { memoryProject } from '../test/memoryDirectory';
import { openDocument, saveDocument } from './documentFile';
import {
  identity, newPart, type MachineProfile, type PartDocument, type ProcessId, type SketchEntity, type SketchFeature,
} from './documents';
import { findingsFor, roundHoles, solidToCheck, type CheckedSolid, type Finding } from './findings';
import { MACHINE_PROFILES, MachineProfileStore } from './machineProfiles';
import { draft, sharpInsideCorners, thickestSection, type Mesh } from './printChecks';
import { layerChoices, setMachine, setProcess, setSetup } from './printing';
import { draftOf, inBoxUnit, profileFrom } from './profileDraft';
import {
  builtInProfiles, defaultProfile, isMoldProcess, limitFields, limitText, machineFor, moldRules, processIds,
} from './processRules';

let kernel: GeometryKernel;
beforeAll(async () => {
  kernel = inProcessKernel();
  await kernel.load();
});

type UV = [number, number];
const rectangle = (width: number, height: number): UV[] => [[0, 0], [width, 0], [width, height], [0, height]];
const aluminum = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };

/** An outline, with any round holes, extruded up from the XY plane. `round` replaces the
 * edge leaving that point with a concave arc about the given centre. */
function part(outline: UV[], depthMm: number, { holes = [] as { at: UV; radius: number }[], round = undefined as { from: number; centre: UV } | undefined } = {}): PartDocument {
  const blank = newPart('Checked part');
  const points = outline.map((uv, i) => ({ id: `p${i}`, uv }));
  const entities: SketchEntity[] = points.map((point, i) => {
    const edge = { id: `l${i}`, start: point.id, end: points[(i + 1) % points.length].id };
    return round?.from === i ? { ...edge, kind: 'arc', center: 'centre', clockwise: true } : { ...edge, kind: 'line' };
  });
  const sketch: SketchFeature = {
    id: identity(), kind: 'sketch', name: 'Sketch', planeId: blank.datumPlanes.find(item => item.plane === 'XY')!.id,
    points: [...points, ...holes.map((hole, i) => ({ id: `c${i}`, uv: hole.at })), ...round ? [{ id: 'centre', uv: round.centre }] : []],
    entities: [...entities, ...holes.map((hole, i) => ({ id: `h${i}`, kind: 'circle' as const, center: `c${i}`, radius: hole.radius }))],
    dimensions: [], constraints: [], metadata: {},
  };
  const extrude = { id: identity(), kind: 'extrude' as const, name: 'Extrude', sketchId: sketch.id, depthMm, metadata: {} };
  return { ...blank, features: [sketch, extrude], body: { id: identity(), featureId: extrude.id, color: '#5b7c99' } };
}

async function solid(value: PartDocument): Promise<CheckedSolid> {
  const evaluation = await kernel.evaluate(kernelPart(value));
  expect(evaluation.failure).toBeNull();
  const made = solidToCheck(value, () => ({ solid: evaluation.solid!, revision: 'test' }));
  if (!('mesh' in made)) throw Error('No solid to check.');
  return made;
}
const findings = async (value: PartDocument): Promise<Record<string, Finding>> =>
  Object.fromEntries(findingsFor(value, await solid(value)).map(finding => [finding.id, finding]));
const made = (value: PartDocument, process: ProcessId, material: PartDocument['material'] = null) => setProcess({ ...value, material }, process);

describe('the rule table', () => {
  const profileProcesses = processIds.filter(id => !isMoldProcess(id));

  it('cites a published page for every built-in limit, and uses every source it lists', () => {
    const limits = [
      ...builtInProfiles.flatMap(profile => Object.values(profile.limits)),
      ...processIds.filter(isMoldProcess).flatMap(process => {
        const rules = moldRules(process);
        return [rules.draftDeg, rules.maxSizeMm, ...rules.feedstocks.flatMap(item => [item.minWallMm, item.maxWallMm, item.shrinkagePercent])]
          .filter(limit => limit !== undefined);
      }),
    ];
    for (const limit of limits) expect(limit.source!.url).toMatch(/^https:\/\//);
    expect(new Set(limits.map(limit => limit.source!.url))).toEqual(new Set(Object.values(seed.sources).map(source => source.url)));
  });

  it('has a generic profile for each process a machine does, stating only fields that process has', () => {
    for (const process of profileProcesses) expect(defaultProfile(process as 'fdm').process).toBe(process);
    for (const profile of builtInProfiles) {
      const known = limitFields[profile.process].map(field => field.key);
      for (const key of Object.keys(profile.limits)) expect(known, `${profile.id} ${key}`).toContain(key);
    }
  });

  it('passes the built-in profiles through the document schema', () => {
    for (const profile of builtInProfiles) {
      const block = setMachine(made(part(rectangle(10, 10), 2), profile.process), profile);
      expect(openDocument(saveDocument(block)).document).toEqual(block);
    }
  });

  it('writes a limit as it is read', () => {
    expect(limitText([220, 220, 250], 'mm')).toBe('220 × 220 × 250 mm');
    expect(limitText([0.05, 0.3], 'mm')).toBe('0.05 to 0.3 mm');
    expect(limitText(45, '°')).toBe('45°');
    expect(limitText(null, '°')).toBe('No support needed');
  });
});

describe('choosing a machine', () => {
  it('keeps a copy in the part, brings the layer height inside it, and goes back to the generic one', () => {
    const block = made(part(rectangle(10, 10), 2), 'fdm');
    const coarse = setSetup(block, { ...block.manufacturing!, layerHeightMm: 0.3 } as typeof block.manufacturing & object);
    const mini = builtInProfiles.find(item => item.id === 'prusa-mini-plus')!;
    const chosen = setMachine(coarse, mini);
    expect(chosen.manufacturing).toMatchObject({ layerHeightMm: 0.25, machine: { id: 'prusa-mini-plus' } });
    expect(machineFor(chosen.manufacturing as never).limits.buildVolumeMm!.value).toEqual([180, 180, 180]);
    expect(layerChoices(chosen.manufacturing as never).every(height => height <= 0.25)).toBe(true);
    expect(setMachine(chosen, null).manufacturing).not.toHaveProperty('machine');
  });

  it('starts a mold from the part’s own material, and shows a process in a version’s changes', () => {
    const block = made(part(rectangle(10, 10), 2), 'sand-casting', { materialId: 'mat-low-carbon-steel', name: 'Low-carbon steel' });
    expect(block.manufacturing).toEqual({ process: 'sand-casting', buildDirection: [0, 0, 1], feedstock: 'carbon-steel' });
    const license = { identifier: 'private', redistribution: 'review-required' as const, attribution: 'Mine' };
    const first = userRecord(block, 'block', '1', license), second = userRecord(setProcess(block, 'cnc-milling'), 'block', '2', license);
    expect(partFromRecord(readRecord(first)).manufacturing).toEqual(block.manufacturing);
    expect(recordDiff(first, second)).toEqual([{ label: 'Process', before: 'Sand casting, +Z direction, carbon-steel', after: 'CNC, +Z direction' }]);
  });
});

describe('print rules', () => {
  it('states what was measured, the limit and its source for each rule', async () => {
    const plate = await findings(made(part(rectangle(40, 20), 0.5), 'fdm'));
    expect(plate.wall).toMatchObject({ state: 'warning', measured: '0.5 mm', limit: 'at least 0.8 mm', source: { url: expect.stringContaining('https://') } });
    expect(plate.fit).toMatchObject({ state: 'ok', measured: '40 × 20 × 0.5 mm', limit: 'within 220 × 220 × 250 mm' });
    expect(plate.overhang).toMatchObject({ state: 'ok', measured: 'nothing overhangs', limit: '45° from vertical' });
    expect(plate['layer-height']).toMatchObject({ state: 'ok', measured: '0.2 mm', limit: '0.1 to 0.35 mm' });
    expect(plate.material).toMatchObject({ state: 'not-checked', measured: 'none assigned' });
  });

  it('holds a part to a profile of the user’s own, and says the limit is theirs', async () => {
    const own: MachineProfile = {
      id: 'own', name: 'Mine', process: 'fdm', materials: ['mat-petg-generic'],
      limits: { minWallMm: { value: 0.4, source: null }, layerHeightMm: { value: [0.05, 0.1], source: null }, minHoleMm: { value: 3, source: null } },
    };
    const drilled = part(rectangle(40, 20), 0.5, { holes: [{ at: [10, 10], radius: 1 }] });
    const chosen = setMachine(made(drilled, 'fdm', aluminum), own);
    const found = await findings(setSetup(chosen, { ...chosen.manufacturing!, layerHeightMm: 0.2 } as typeof chosen.manufacturing & object));
    expect(found.wall).toMatchObject({ state: 'ok', source: null });
    expect(found['layer-height']).toMatchObject({ state: 'warning', limit: '0.05 to 0.1 mm' });
    expect(found.hole).toMatchObject({ state: 'warning', measured: '2 mm', limit: 'at least 3 mm' });
    expect(found.material).toMatchObject({ state: 'warning', source: null });
    // Limits the profile does not state are not made up.
    expect(found.fit).toBeUndefined();
    expect(found.overhang).toBeUndefined();
  });
});

describe('machining rules', () => {
  const angle: UV[] = [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]];

  it('uses the wall limit for the material, and finds a sharp inside corner along the tool', async () => {
    const thin = await findings(made(part(rectangle(40, 20), 1.2), 'cnc-milling'));
    expect(thin.wall).toMatchObject({ state: 'warning', limit: 'at least 1.5 mm', detail: expect.stringContaining('No material') });
    const metal = await findings(made(part(rectangle(40, 20), 1.2), 'cnc-milling', aluminum));
    expect(metal.wall).toMatchObject({ state: 'ok', limit: 'at least 0.8 mm' });
    expect(metal.corner).toMatchObject({ state: 'ok', measured: 'none sharp' });

    const bracket = made(part(angle, 9), 'cnc-milling', aluminum);
    const corner = (await findings(bracket)).corner;
    expect(corner).toMatchObject({ state: 'warning', measured: '1 with no radius', detail: expect.stringContaining('3 mm') });
    expect(corner.faces).toHaveLength(2);
    // Across the corner, the tool meets a floor and not a corner.
    expect((await findings(setSetup(bracket, { ...bracket.manufacturing!, buildDirection: [1, 0, 0] }))).corner.state).toBe('ok');
  });

  it('accepts an inside corner drawn with a radius', async () => {
    const rounded: UV[] = [[0, 0], [30, 0], [30, 10], [13, 10], [10, 13], [10, 30], [0, 30]];
    const bracket = part(rounded, 9, { round: { from: 3, centre: [13, 13] } });
    expect(sharpInsideCorners((await solid(made(bracket, 'cnc-milling'))).mesh, [0, 0, 1])).toEqual([]);
  });

  it('checks hole size and depth', async () => {
    const drilled = made(part(rectangle(40, 20), 12, { holes: [{ at: [10, 10], radius: 1 }] }), 'cnc-milling', aluminum);
    expect(roundHoles(drilled)).toEqual([{ diameterMm: 2, depthMm: 12 }]);
    const found = await findings(drilled);
    expect(found.hole).toMatchObject({ state: 'warning', measured: '2 mm', limit: 'at least 2.5 mm' });
    expect(found['hole-depth']).toMatchObject({ state: 'warning', measured: '6 × diameter', limit: 'at most 4 × diameter' });
  });
});

describe('sheet metal rules', () => {
  it('reads the flat blank, and leaves bends unchecked rather than passing them', async () => {
    const blank = made(part(rectangle(100, 50), 2, { holes: [{ at: [20, 20], radius: 0.75 }] }), 'sheet-metal', aluminum);
    const found = await findings(blank);
    expect(found.thickness).toMatchObject({ state: 'ok', measured: '2 mm' });
    expect(found.hole).toMatchObject({ state: 'warning', measured: '1.5 mm', limit: 'at least 1 × thickness (2 mm)' });
    expect(found.flange.state).toBe('not-checked');
    expect(found.bend.state).toBe('not-checked');
    expect((await findings(made(part(rectangle(100, 50), 10), 'sheet-metal'))).thickness.state).toBe('warning');
  });
});

/** A block whose four sides lean in by the angle as they rise. */
function tapered(size: number, height: number, angleDeg: number): Mesh {
  const inset = height * Math.tan(angleDeg * Math.PI / 180);
  const positions = [[0, 0, 0], [size, 0, 0], [size, size, 0], [0, size, 0],
    [inset, inset, height], [size - inset, inset, height], [size - inset, size - inset, height], [inset, size - inset, height]].flat();
  const indices = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return { positions, indices };
}

describe('casting and molding rules', () => {
  it('measures draft along the pull', () => {
    expect(draft(tapered(20, 10, 0), [0, 0, 1], 0.5, [])).toMatchObject({ minDeg: 0, faces: 8 });
    const leaning = draft(tapered(20, 10, 2), [0, 0, 1], 1.5, []);
    expect(leaning.faces).toBe(0);
    expect(leaning.minDeg).toBeCloseTo(2, 3);
  });

  it('finds the heaviest section', async () => {
    expect(thickestSection((await solid(part(rectangle(40, 20), 10))).mesh)!.thicknessMm).toBeCloseTo(10, 0);
    expect(thickestSection((await solid(part(rectangle(40, 20), 0.5))).mesh)!.thicknessMm).toBeCloseTo(0.5, 2);
  });

  it('checks draft, wall, thickest section and shrinkage for the plastic chosen', async () => {
    const block = await findings(made(part(rectangle(60, 20), 10), 'injection-molding'));
    expect(block.draft).toMatchObject({ state: 'warning', measured: '0°', limit: 'at least 0.5°' });
    expect(block.draft.faces).toHaveLength(4);
    expect(block.wall).toMatchObject({ state: 'ok' });
    expect(block.thick).toMatchObject({ state: 'warning', limit: 'at most 3.56 mm' });
    expect(block.shrinkage).toMatchObject({ state: 'info', limit: '0.3 to 0.8%', detail: expect.stringContaining('60.18 to 60.48 mm') });
  });

  it('uses the alloy’s own wall and shrinkage, and says when the material disagrees', async () => {
    const casting = made(part(rectangle(60, 20), 2), 'sand-casting', aluminum);
    const found = await findings(casting);
    expect(found.wall).toMatchObject({ state: 'warning', limit: 'at least 3 mm' });
    expect(found.shrinkage.detail).toContain('pattern that much larger: 60 mm becomes 60.78 mm');
    expect(found.material).toBeUndefined();
    const other = await findings(setSetup(casting, { process: 'sand-casting', buildDirection: [0, 0, 1], feedstock: 'brass' }));
    expect(other.material).toMatchObject({ state: 'warning' });
  });
});

describe('the profile editor’s values', () => {
  const generic = builtInProfiles[0];

  it('keeps the source of a value left alone, and makes a changed one the user’s own', () => {
    const typed = draftOf(generic);
    expect(profileFrom(generic, typed)).toEqual(generic);
    typed.limits.minWallMm = ['1.2'];
    typed.limits.nozzleMm = [''];
    const changed = profileFrom(generic, typed) as MachineProfile;
    expect(changed.limits.minWallMm).toEqual({ value: 1.2, source: null });
    expect(changed.limits.buildVolumeMm).toEqual(generic.limits.buildVolumeMm);
    expect(changed.limits).not.toHaveProperty('nozzleMm');
  });

  it('takes a build volume in inches, stores millimetres, and keeps a source through a change of unit', () => {
    const typed = draftOf(generic);
    typed.limits.buildVolumeMm = ['2', '2', '2'];
    const tiny = profileFrom(generic, { ...typed, boxUnit: 'in' }) as MachineProfile;
    expect(tiny.limits.buildVolumeMm).toEqual({ value: [50.8, 50.8, 50.8], source: null });
    expect(inBoxUnit(generic, { ...typed, boxUnit: 'in' }, 'mm').limits.buildVolumeMm).toEqual(['50.8', '50.8', '50.8']);
    // Shown in inches and saved untouched, a published figure is still the published one.
    const converted = inBoxUnit(generic, draftOf(generic), 'in');
    expect((profileFrom(generic, converted) as MachineProfile).limits.buildVolumeMm).toEqual(generic.limits.buildVolumeMm);
  });

  it('says what is wrong with a value', () => {
    const wrong = (key: 'minWallMm' | 'layerHeightMm' | 'buildVolumeMm' | 'maxOverhangDeg', values: string[]) => {
      const typed = draftOf(generic);
      typed.limits[key] = values;
      return profileFrom(generic, typed);
    };
    expect(wrong('minWallMm', ['-1'])).toBe('Minimum wall needs a number above zero.');
    expect(wrong('buildVolumeMm', ['200', '', '200'])).toBe('Build volume needs 3 numbers above zero.');
    expect(wrong('layerHeightMm', ['0.3', '0.1'])).toBe('Layer height runs from its lowest value to its highest.');
    expect(wrong('maxOverhangDeg', ['120'])).toBe('Maximum overhang from vertical is an angle from 0 to 90.');
    expect(profileFrom(generic, { ...draftOf(generic), name: ' ' })).toBe('Give the profile a name.');
    expect((profileFrom(generic, { ...draftOf(generic), noSupport: true }) as MachineProfile).limits.maxOverhangDeg).toEqual({ value: null, source: null });
  });
});

describe('the user’s saved profiles', () => {
  const mine: MachineProfile = { id: 'mine', name: 'Shop mill', process: 'cnc-milling', materials: [], limits: { minHoleMm: { value: 1, source: null } } };

  it('are kept, replaced and removed', async () => {
    const store = new MachineProfileStore(memoryProject().directory);
    expect(await store.list()).toEqual([]);
    await store.save(mine);
    await store.save({ ...mine, name: 'New mill' });
    expect(await store.list()).toEqual([{ ...mine, name: 'New mill' }]);
    expect(await store.remove('mine')).toEqual([]);
  });

  it('refuse what a document could not hold, and leave a file they cannot read', async () => {
    const memory = memoryProject(), store = new MachineProfileStore(memory.directory);
    expect(() => store.save({ ...mine, id: 'generic-cnc' })).toThrow('built-in');
    expect(() => store.save({ ...mine, limits: { layerHeightMm: { value: [2, 1], source: null } } })).toThrow('lowest');
    expect(() => store.save({ ...mine, limits: { minHoleMm: { value: -1, source: null } } })).toThrow();
    const bytes = new TextEncoder().encode('{"format":"something else"}');
    await memory.directory.write(MACHINE_PROFILES, bytes, null);
    await expect(store.list()).rejects.toThrow('left as they are');
    await expect(store.save(mine)).rejects.toThrow('left as they are');
    expect(new TextDecoder().decode((await memory.directory.read(MACHINE_PROFILES))!)).toContain('something else');
  });
});
