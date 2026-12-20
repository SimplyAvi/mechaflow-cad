import { crc32 } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { inProcessKernel } from '../test/inProcessKernel';
import featured from '../../tests/fixtures/documents/featured.mfpart.json';
import printed from '../../tests/fixtures/documents/printed.mfpart.json';
import { openDocument } from '../precision/documentFile';
import { identity, newPart, type PartDocument, type SketchFeature } from '../precision/documents';
import { findingsFor } from '../precision/findings';
import type { Vec3 } from '../precision/model';
import { setProcess, setSetup } from '../precision/printing';
import { stlBytes, threeMfBytes, transformText } from './formats';
import { checkMesh, placedPoints, placeOnBed, printable, weld, type TriangleMesh } from './mesh';
import { orientationAdvice, orientationsFor } from './orientation';
import { kernelPart } from '../kernel/types';
import { exportMesh, fileStem, meshTolerance, printFile, type PrintFile } from './printFile';
import { sliceSettings } from './slicerApi';

let kernel: GeometryKernel;
beforeAll(async () => {
  kernel = inProcessKernel();
  await kernel.load();
});

const meshSolid = (part: Parameters<GeometryKernel['evaluate']>[0], tolerance: ReturnType<typeof meshTolerance>) => kernel.evaluate(part, { tolerance });
const made = async (part: PartDocument) => printFile(part, await exportMesh(part, meshSolid));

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
/** A post with an arm reaching out 20 mm from its top, drawn side on. */
const bracket = () => fdm(part([[0, 0], [10, 0], [10, 30], [30, 30], [30, 40], [0, 40]], 8, { plane: 'XZ' }));

/* Reading the files back, as a slicer would. */

function readStl(bytes: Uint8Array): TriangleMesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  expect(bytes.length).toBe(84 + 50 * count);
  const positions = new Float32Array(9 * count);
  for (let face = 0; face < count; face++) {
    for (let i = 0; i < 9; i++) positions[9 * face + i] = view.getFloat32(84 + 50 * face + 12 + 4 * i, true);
  }
  return weld({ positions, indices: null });
}

/** The entries of a stored ZIP, found through its directory and checked against their sums. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const files = new Map<string, string>(), text = new TextDecoder();
  for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const sum = view.getUint32(at + 16, true), size = view.getUint32(at + 24, true), length = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    const name = text.decode(bytes.subarray(at + 46, at + 46 + length));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(crc32(data)).toBe(sum);
    files.set(name, text.decode(data));
    at += 46 + length;
  }
  return files;
}

/** The model's mesh in its own coordinates, and placed by its build item. */
function read3mf(bytes: Uint8Array) {
  const files = unzip(bytes);
  expect([...files.keys()]).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']);
  expect(files.get('_rels/.rels')).toContain('/3D/3dmodel.model');
  const xml = new DOMParser().parseFromString(files.get('3D/3dmodel.model')!, 'application/xml');
  expect(xml.getElementsByTagName('parsererror')).toHaveLength(0);
  const numbers = (tag: string, names: string[]) => [...xml.getElementsByTagName(tag)].flatMap(element => names.map(name => Number(element.getAttribute(name))));
  const mesh: TriangleMesh = {
    positions: Float64Array.from(numbers('vertex', ['x', 'y', 'z'])),
    triangles: Uint32Array.from(numbers('triangle', ['v1', 'v2', 'v3'])),
  };
  const [item] = xml.getElementsByTagName('item');
  const m = item.getAttribute('transform')!.split(' ').map(Number);
  // Row vectors, with the move in the last row.
  const positions = new Float64Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = mesh.positions.subarray(i, i + 3);
    for (let axis = 0; axis < 3; axis++) positions[i + axis] = x * m[axis] + y * m[3 + axis] + z * m[6 + axis] + m[9 + axis];
  }
  return { unit: xml.documentElement.getAttribute('unit'), name: xml.getElementsByTagName('object')[0].getAttribute('name'), mesh, placed: { positions, triangles: mesh.triangles } };
}

const extent = ({ positions }: TriangleMesh) => [0, 1, 2].map(axis => {
  const values = positions.filter((_, i) => i % 3 === axis);
  return [values.reduce((low, value) => Math.min(low, value), Infinity), values.reduce((high, value) => Math.max(high, value), -Infinity)];
});

/** Both files of a part read back as the same closed solid, standing where the app says. */
function expectRoundTrip(file: PrintFile, name: string) {
  const stl = readStl(stlBytes(file.mesh, file.placement, name));
  const model = read3mf(threeMfBytes(file.mesh, file.placement, name));
  expect(model.unit).toBe('millimeter');
  expect(model.name).toBe(name);
  for (const mesh of [stl, model.mesh, model.placed]) {
    const check = checkMesh(mesh);
    expect(check).toMatchObject({ watertight: true, manifold: true, oriented: true, openEdges: 0, triangles: file.check.triangles });
    expect(check.volumeMm3).toBeCloseTo(file.check.volumeMm3, -1);
  }
  for (const mesh of [stl, model.placed]) {
    const standing = extent(mesh);
    standing.forEach(([low, high], axis) => expect(high - low).toBeCloseTo(file.sizeMm[axis], 3));
    expect(standing[2][0]).toBeCloseTo(0, 4);
    expect(standing[0][0]).toBeGreaterThanOrEqual(-1e-4);
  }
}

describe('round trip of a seeded part', () => {
  it.each([['cut, drilled, filleted and chamfered', featured], ['set up for printing', printed]])('exports the part %s and reads it back', async (_, file) => {
    const seeded = openDocument(file).document as PartDocument;
    const exported = await made(seeded);
    expect(printable(exported.check)).toBe(true);
    expect(exported.check.shells).toBe(1);
    // The mesh is within its tolerance of the exact solid.
    expect(Math.abs(exported.check.volumeMm3 - exported.exactVolumeMm3!) / exported.exactVolumeMm3!).toBeLessThan(0.002);
    expectRoundTrip(exported, seeded.name);
  });
});

describe('print files', () => {
  it('are closed solids for plates, holes and every datum plane', async () => {
    for (const plane of ['XY', 'XZ', 'YZ']) {
      const value = part(rectangle(40, 20), 6, { plane, holes: [{ at: [10, 10], radius: 3 }, { at: [30, 10], radius: 1.6 }] });
      const file = await made(value);
      expect(printable(file.check), plane).toBe(true);
      expectRoundTrip(file, value.name);
    }
  });

  it('are closed where three fillets meet at a corner', async () => {
    const block = part(rectangle(20, 20), 20);
    const extrude = block.features[1].id;
    const face = (name: string) => ({ featureId: extrude, face: name });
    const edges = [['end', 'side:l0'], ['end', 'side:l1'], ['side:l0', 'side:l1']].map(([a, b]) => ({ faces: [face(a), face(b)].sort((x, y) => x.face.localeCompare(y.face)) as [ReturnType<typeof face>, ReturnType<typeof face>], index: 0 }));
    const filleted: PartDocument = { ...block, features: [...block.features, { id: identity(), kind: 'fillet', name: 'Fillet', radiusMm: 4, edges, metadata: {} }] };
    const file = await made(filleted);
    expect(printable(file.check)).toBe(true);
    expectRoundTrip(file, block.name);
  });

  it('exports an imported cylinder without the kernel', async () => {
    const draft = newPart('Rod');
    const rod: PartDocument = {
      ...draft, features: [{ id: 'f', kind: 'imported-primitive', name: 'Rod', primitive: { kind: 'cylinder', radius: 5, length: 30 }, metadata: {} } as never],
      body: { id: 'b', featureId: 'f', color: '#5b7c99' },
    };
    const file = printFile(rod, await exportMesh(rod, () => Promise.reject(Error('not asked'))));
    expect(printable(file.check)).toBe(true);
    expect(file.exactVolumeMm3).toBeNull();
    expectRoundTrip(file, 'Rod');
  });

  it('meshes a print file without the faces and edges only the view reads, and measures the same solid', async () => {
    const value = fdm(part(rectangle(60, 40), 10, { holes: [{ at: [15, 20], radius: 6 }] }));
    const shown = (await kernel.evaluate(kernelPart(value))).solid!;
    const meshed = (await meshSolid(kernelPart(value), meshTolerance(value))).solid!;
    expect([meshed.faces, meshed.edges, meshed.corners]).toEqual([[], [], []]);
    expect(meshed.indices.length).toBeGreaterThan(shown.indices.length);
    expect(meshed.volumeMm3).toBeCloseTo(60 * 40 * 10 - Math.PI * 36 * 10, 6);
    expect(meshed.bounds).toEqual(shown.bounds);
    expect(meshed.areaMm2 / shown.areaMm2).toBeCloseTo(1, 3);
  });

  it('meshes curves finer for a finer layer', async () => {
    const value = fdm(part(rectangle(30, 30), 4, { holes: [{ at: [15, 15], radius: 12 }] }));
    const coarse = setSetup(value, { ...value.manufacturing!, layerHeightMm: 0.2 } as never);
    const fine = setProcess({ ...value, manufacturing: undefined }, 'sla');
    expect(meshTolerance(coarse).linearMm).toBe(0.02);
    expect(meshTolerance(fine).linearMm).toBe(0.005);
    expect((await made(fine)).check.triangles).toBeGreaterThan((await made(coarse)).check.triangles);
  });

  it('stands a print the way up it is set, and its 3MF keeps the part’s own coordinates', async () => {
    const file = await made(turned(bracket(), [1, 0, 0]));
    // 30 along X becomes the height; the middle of the generic 220 mm bed is under it.
    expect(file.sizeMm[2]).toBeCloseTo(30, 3);
    const stl = extent(readStl(stlBytes(file.mesh, file.placement, 'bracket')));
    expect((stl[0][0] + stl[0][1]) / 2).toBeCloseTo(110, 3);
    expect((stl[1][0] + stl[1][1]) / 2).toBeCloseTo(110, 3);
    const model = read3mf(threeMfBytes(file.mesh, file.placement, 'bracket'));
    expect(extent(model.mesh)[0][1] - extent(model.mesh)[0][0]).toBeCloseTo(30, 3);
    expectRoundTrip(file, 'bracket');
  });

  it('turns any way up without mirroring the part', async () => {
    const mesh = (await made(bracket())).mesh;
    for (const up of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] as Vec3[]) {
      const file = printFile(turned(bracket(), up), await exportMesh(turned(bracket(), up), meshSolid));
      const check = checkMesh({ positions: Float64Array.from(placedPoints(file.mesh, file.placement).flat()), triangles: file.mesh.triangles });
      // A mirrored solid would read inside out.
      expect(check.volumeMm3, String(up)).toBeCloseTo(checkMesh(mesh).volumeMm3, -1);
      expect(transformText(file.placement).split(' ')).toHaveLength(12);
    }
    expect(transformText(placeOnBed(mesh, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], null)).startsWith('1 0 0 0 1 0 0 0 1 ')).toBe(true);
  });

  it('escapes a part name for XML', async () => {
    const file = await made(part(rectangle(5, 5), 5));
    expect(read3mf(threeMfBytes(file.mesh, file.placement, 'A <"bracket"> & co')).name).toBe('A <"bracket"> & co');
  });

  it('refuses to export a part with a feature that cannot be built, or no solid', async () => {
    const block = part(rectangle(10, 10), 5);
    const broken: PartDocument = { ...block, features: [...block.features, { id: 'h', kind: 'hole', name: 'Lost hole', face: { featureId: 'gone', face: 'end' }, at: [0, 0], diameterMm: 2, depthMm: null, metadata: {} }] };
    await expect(made(broken)).rejects.toThrow('Lost hole cannot be built: The face this feature was placed on no longer exists.');
    await expect(made(newPart('Empty'))).rejects.toThrow('Model this part to export it.');
  });

  it('names files in letters every system accepts', () => {
    expect(fileStem('Überarm / left:2')).toBe('Uberarm - left-2');
    expect(fileStem('  .hidden ')).toBe('hidden');
    expect(fileStem('Plate.')).toBe('Plate');
    expect(fileStem('con')).toBe('part');
    expect(fileStem('夹爪')).toBe('part');
  });
});

describe('mesh check', () => {
  const cube = async () => (await made(part(rectangle(10, 10), 10))).mesh;
  const faces = (mesh: TriangleMesh) => Array.from({ length: mesh.triangles.length / 3 }, (_, i) => Array.from(mesh.triangles.subarray(3 * i, 3 * i + 3)));
  const withFaces = (mesh: TriangleMesh, list: number[][]): TriangleMesh => ({ positions: mesh.positions, triangles: Uint32Array.from(list.flat()) });

  it('finds holes, flipped, repeated and inside-out triangles', async () => {
    const mesh = await cube(), all = faces(mesh);
    expect(checkMesh(mesh)).toMatchObject({ openEdges: 0, shells: 1, watertight: true, manifold: true, oriented: true });
    expect(checkMesh(withFaces(mesh, all.slice(1)))).toMatchObject({ openEdges: 3, watertight: false });
    expect(checkMesh(withFaces(mesh, [[...all[0]].reverse(), ...all.slice(1)]))).toMatchObject({ flippedEdges: 3, oriented: false, watertight: true });
    expect(checkMesh(withFaces(mesh, [...all, all[0]]))).toMatchObject({ branchingEdges: 3, manifold: false });
    expect(checkMesh(withFaces(mesh, all.map(face => [...face].reverse())))).toMatchObject({ flippedEdges: 0, oriented: false });
    expect(printable(checkMesh({ positions: new Float64Array(), triangles: new Uint32Array() }))).toBe(false);
  });

  it('finds two solids that touch at one point', async () => {
    const mesh = await cube(), [[, high]] = extent(mesh);
    // A second cube whose near corner is the first one's far corner.
    const both = new Float64Array([...mesh.positions, ...mesh.positions.map(value => value + high)]);
    const positions = both, offset = mesh.positions.length / 3;
    const joined = weld({ positions, indices: [...mesh.triangles, ...mesh.triangles.map(i => i + offset)] });
    expect(checkMesh(joined)).toMatchObject({ pinchedVertices: 1, openEdges: 0, shells: 2, manifold: false });
  });
});

describe('advice from the process rules', () => {
  const solidOf = async (value: PartDocument) => {
    const exported = await exportMesh(value, meshSolid);
    return { mesh: exported.mesh, faces: [] };
  };
  const ways = [{ name: '+Z up', unit: [0, 0, 1] as Vec3 }, { name: '+X up', unit: [1, 0, 0] as Vec3 }, { name: '−Y up', unit: [0, -1, 0] as Vec3 }];

  it('prefers the way up that needs no support and rests on more of the bed', async () => {
    const value = bracket();
    const options = orientationsFor(value, await solidOf(value), ways);
    // Lying on its drawn face, the outline is printed flat: nothing hangs.
    expect(options[0]).toMatchObject({ name: '−Y up', fits: true, supportMm2: 0, current: false });
    const current = options.find(option => option.current)!;
    expect(current.name).toBe('+Z up');
    expect(current.supportMm2).toBeCloseTo(160, 0);
    expect(current.layers).toBe(200);
    expect(orientationAdvice(options)).toBe('This way up needs support. Try −Y up.');
    const best = turned(value, [0, -1, 0]);
    expect(orientationAdvice(orientationsFor(best, await solidOf(best), ways))).toBe('−Y up is as good as any way up checked.');
  });

  it('says so when no way up fits the printer', async () => {
    const value = fdm(part(rectangle(400, 400), 400));
    expect(orientationAdvice(orientationsFor(value, await solidOf(value), ways))).toContain('does not fit the printer');
  });

  it('says how thick a thin wall should be, in lines of the nozzle, and whether the height is whole layers', async () => {
    const value = fdm(part(rectangle(20, 10), 0.5));
    const findings = Object.fromEntries(findingsFor(value, await solidOf(value)).map(finding => [finding.id, finding]));
    expect(findings.wall.detail).toContain('Thicken it to 0.8 mm or more: 2 lines of the 0.4 mm nozzle.');
    expect(findings.layers).toMatchObject({ state: 'info' });
    expect(findings.layers.detail).toContain('the top prints at 0.4 mm or 0.6 mm');
    const whole = fdm(part(rectangle(20, 10), 4));
    const rules = findingsFor(whole, await solidOf(whole));
    expect(rules.find(finding => finding.id === 'layers')).toMatchObject({ state: 'ok', detail: '4 mm is 20 layers of 0.2 mm.' });
    expect(rules.find(finding => finding.id === 'wall')!.detail).not.toContain('Thicken');
  });

  it('hands a slicer the printer and the design’s choices, and supports only where something hangs', async () => {
    const value = bracket();
    expect(sliceSettings(value, (await solidOf(value)).mesh)).toEqual({
      bed_mm: [220, 220, 250], nozzle_mm: 0.4, layer_height_mm: 0.2, infill_percent: 20,
      supports: true, overhang_deg: 45, filament_density_g_cm3: 1.27,
    });
    const flat = turned(value, [0, -1, 0]);
    expect(sliceSettings(flat, (await solidOf(flat)).mesh)!.supports).toBe(false);
    const resin = setProcess(value, 'sla');
    expect(sliceSettings(resin, (await solidOf(resin)).mesh)).toBeNull();
    expect(sliceSettings(part(rectangle(5, 5), 5), (await solidOf(part(rectangle(5, 5), 5))).mesh)).toBeNull();
  });
});
