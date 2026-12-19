// Library tiers: what a project pins, how it moves to a newer version, how its folder is
// laid out, and that it all survives a trip to another computer in one file.
import { describe, expect, it } from 'vitest';
import { markWorn } from '../measure/share';
import { saveDocument } from '../precision/documentFile';
import { massRollUp, materialOptions } from '../precision/massProperties';
import {
  newAssembly, newPart, referenceTo, resolvePart, saveRevision, insertPart,
  type AssemblyDocument, type CadDocument, type DocumentFile, type PartDocument,
} from '../precision/documents';
import { cableRuns, connectorsOf, connectPins, setRoute } from '../precision/wiring';
import { plate } from '../test/wiringFixtures';
import { encode, sha256, PROJECT_MANIFEST, type ProjectDirectory } from '../precision/projectDirectory';
import { SavedDocuments } from '../precision/savedDocuments';
import { readEntry } from '../references/entry';
import { ReferenceLibrary } from '../references/library';
import { newSourcing } from '../shops/schema';
import { sourcingStore } from '../shops/store';
import { memoryProject } from '../test/memoryDirectory';
import { newCharter } from '../workspace/charter';
import { writeSnapshot } from '../workspace/cockpitSession';
import { Workspace } from '../workspace/workspace';
import { billOfMaterials } from './bom';
import { exportBundle, importBundle, readBundle, recordsIn } from './bundle';
import { layoutFiles, projectLayout } from './layout';
import { analysisRefusal, createStudy } from '../precision/studies';
import { insertItem, insertLibraryPart, isLibraryPart, setDemand } from './part';
import { addPins, readPins, restorePin } from './pins';
import { syncProject } from './projectFiles';
import { partFromRecord, readRecord, recordBytes, standardRecord, type LibraryRecord, type StandardRecord } from './records';
import { recordDiff, upgradeAssembly, upgradeEffects } from './upgrade';
import { UserLibrary } from './userLibrary';
import { libraryView, updatesFor } from './view';

const SCREW = 'iso4762-m5x16-8.8';

function box(name: string, size: [number, number, number] = [20, 20, 10]): PartDocument {
  const part = newPart(name);
  part.features = [{ id: `${part.id}:box`, kind: 'imported-primitive', name: 'Block', primitive: { kind: 'box', size }, metadata: {} }];
  part.body = { id: `${part.id}:body`, featureId: `${part.id}:box`, color: '#8899aa' };
  return part;
}
/** The screw as an earlier release of the library had it: another version, a lower rating. */
function earlierScrew(): StandardRecord {
  const current = standardRecord(SCREW)!;
  const item = structuredClone(current.item);
  item.version = '0';
  item.ratings[0].limit = 5000;
  return { ...current, version: '0', item };
}

async function newWorkspace() {
  const memory = memoryProject();
  const workspace = await Workspace.open(memory.workspace);
  const id = workspace.state.activeProjectId!;
  return { memory, workspace, id, directory: workspace.project(id) };
}
const save = async (directory: ProjectDirectory, ...documents: CadDocument[]): Promise<DocumentFile[]> => {
  const store = new SavedDocuments(directory), saved: DocumentFile[] = [];
  for (const document of documents) saved.push((await store.save(saveDocument(document), null)).file);
  return saved;
};
const assemblyOf = (name: string, ...parts: PartDocument[]): AssemblyDocument => parts.reduce((assembly, part) => insertPart(assembly, part), newAssembly(name));
const text = (bytes: Uint8Array | null) => bytes && new TextDecoder().decode(bytes);

describe('pinned copies', () => {
  it('copies each library version a saved design uses into the project, with its hash and licence', async () => {
    const { id, directory } = await newWorkspace();
    await save(directory, insertItem(newAssembly('Arm'), SCREW, 2));

    const result = await syncProject(id, directory);

    expect(result).toEqual({ kept: [], missing: [] });
    const [pin] = await readPins(directory);
    expect(pin.problem).toBeNull();
    expect(pin.asset).toMatchObject({
      libraryId: 'mechaflow-standard', itemId: SCREW, version: '1', tier: 'standard', role: 'dependencies',
      license: { redistribution: 'cleared' },
    });
    expect(await sha256((await directory.read(pin.asset.path))!)).toBe(pin.asset.sha256);
    const manifest = text(await directory.read(PROJECT_MANIFEST));
    await syncProject(id, directory);
    expect(text(await directory.read(PROJECT_MANIFEST))).toBe(manifest);
  });

  it('reads a pinned version from the project, whatever the library holds now', () => {
    const old = earlierScrew();
    const view = libraryView({ pins: [old] });
    const part = partFromRecord(old);

    expect(view.record({ libraryId: 'mechaflow-standard', itemId: SCREW, version: '0' })).toBe(old);
    expect(updatesFor(assemblyOf('Arm', part), view)).toMatchObject([{ from: { version: '0' }, to: { version: '1' } }]);
    // The same version with other content, as after an edit that forgot to bump it.
    const edited = structuredClone(standardRecord(SCREW)!);
    edited.item.ratings[0].limit = 1;
    const kept = libraryView({ pins: [edited] }).record(edited) as StandardRecord;
    expect(kept.item.ratings[0].limit).toBe(1);
  });

  it('keeps to the version an assembly or project already uses when more are inserted', () => {
    const assembly = assemblyOf('Arm', partFromRecord(earlierScrew()));
    const more = insertItem(assembly, SCREW);
    expect(more.parts.map(part => part.source)).toMatchObject([{ version: '0' }]);
    const elsewhere = insertItem(newAssembly('Base'), SCREW, 1, partFromRecord(earlierScrew()));
    expect(elsewhere.parts.map(part => part.source)).toMatchObject([{ version: '0' }]);
  });

  it('refuses an altered copy and restores only the exact original', async () => {
    const { memory, id, directory } = await newWorkspace();
    await save(directory, insertItem(newAssembly('Arm'), SCREW));
    await syncProject(id, directory);
    const [{ asset }] = await readPins(directory);
    const path = [...memory.files.keys()].find(file => file.endsWith(asset.path))!;
    memory.files.set(path, new TextEncoder().encode('{}'));
    expect((await readPins(directory))[0]).toMatchObject({ problem: 'tampered', record: null });

    await expect(restorePin(directory, asset, earlierScrew())).rejects.toThrow(/not the exact/);
    // The shared library still has those bytes, so the next sync repairs it.
    expect(await syncProject(id, directory)).toMatchObject({ missing: [] });
    const [repaired] = await readPins(directory);
    expect(repaired.problem).toBeNull();
    expect(repaired.asset.path).not.toBe(asset.path);
    // The altered file is still there as evidence.
    expect(text(memory.files.get(path)!)).toBe('{}');
  });

  it('pins a copy again when a page went away before the first one was written', async () => {
    const { id, directory } = await newWorkspace();
    await save(directory, insertItem(newAssembly('Arm'), SCREW));
    // The browser makes the file before it fills it: a reload right after Save leaves it empty, with no manifest entry.
    const bytes = recordBytes(standardRecord(SCREW)!);
    await directory.write(`dependencies/${await sha256(bytes)}/part.json`, new Uint8Array(), null);
    expect(await syncProject(id, directory)).toMatchObject({ missing: [] });
    const [pin] = await readPins(directory);
    expect(pin).toMatchObject({ problem: null, record: { itemId: SCREW } });
    expect(await sha256((await directory.read(pin.asset.path))!)).toBe(await sha256(bytes));
  });

  it('says what is missing when nothing holds the version', async () => {
    const { id, directory } = await newWorkspace();
    await save(directory, assemblyOf('Arm', partFromRecord(earlierScrew())));
    expect((await syncProject(id, directory)).missing).toEqual([{ libraryId: 'mechaflow-standard', itemId: SCREW, version: '0' }]);
  });
});

describe('prices and masses', () => {
  it('come from the version the project pins, with where they came from', () => {
    const old = earlierScrew();
    old.item.mass = { g: 9, sourceId: 'retired-sheet' };
    old.item.price = { amountUsd: 0.5, note: 'Then.', retrievedOn: '2026-01-05', url: 'https://example.com/screw' };
    old.sources = [{ id: 'retired-sheet', issuingBody: 'Old Maker', identifier: 'Sheet 1', title: 'Weights', url: 'https://example.com/sheet', retrievedOn: '2026-01-05', summary: 'Weights.' }];
    const assembly = insertPart(newAssembly('Arm'), partFromRecord(old));
    const view = libraryView({ pins: [readRecord(recordBytes(old))] });

    expect(massRollUp(assembly, undefined, view).massKg).toBeCloseTo(0.009);
    expect(billOfMaterials(assembly, view).pricedUsd).toBe(0.5);
    expect(view.source('retired-sheet')?.issuingBody).toBe('Old Maker');
    // Without that copy the version is unknown, rather than given today's figures.
    expect(massRollUp(assembly)).toMatchObject({ counted: 0, unpublished: [expect.any(String)] });
    expect(recordDiff(old, standardRecord(SCREW)!).map(row => row.label)).toEqual(expect.arrayContaining(['Mass', 'Unit price']));
  });

  it('weigh a part from your own library by its solid and material, not as an off-the-shelf part', async () => {
    const { workspace } = await newWorkspace();
    const bracket = box('Bracket');
    bracket.material = { materialId: materialOptions[0].materialId, name: materialOptions[0].name } as PartDocument['material'];
    const own = (await new UserLibrary(workspace.shared()).publish(bracket)).record;
    const assembly = insertLibraryPart(newAssembly('Arm'), partFromRecord(own));

    const mass = massRollUp(assembly);

    expect(mass).toMatchObject({ counted: 1, unpublished: [], missing: [] });
    expect(mass.massKg).toBeCloseTo(20 * 20 * 10 * 1e-9 * materialOptions[0].densityKgM3);
  });
});

describe('the user library', () => {
  it('versions a part only when it changes, and keeps removed versions from being reused', async () => {
    const { workspace } = await newWorkspace();
    const library = new UserLibrary(workspace.shared());
    const part = box('Bracket');

    expect(await library.publish(part)).toMatchObject({ added: true, record: { version: '1' } });
    expect(await library.publish(saveRevision(part))).toMatchObject({ added: false, record: { version: '1' } });
    const wider = structuredClone(part);
    wider.features = box('Bracket', [30, 20, 10]).features.map(feature => ({ ...feature, id: part.features[0].id }));
    expect(await library.publish(wider)).toMatchObject({ added: true, record: { version: '2' } });
    expect((await library.list()).records.map(record => record.version)).toEqual(['1', '2']);

    await library.remove(part.definitionId);
    expect((await library.list()).records).toEqual([]);
    expect(await library.publish(wider)).toMatchObject({ added: true, record: { version: '3' } });
    expect((await library.list()).records).toHaveLength(3);
  });

  it('treats a part from either library as used as it is, not modeled', async () => {
    const { workspace } = await newWorkspace();
    const own = (await new UserLibrary(workspace.shared()).publish(box('Bracket'))).record;

    expect(isLibraryPart(partFromRecord(own))).toBe(true);
    expect(isLibraryPart(partFromRecord(standardRecord(SCREW)!))).toBe(true);
    expect(isLibraryPart(box('Bracket'))).toBe(false);
  });

  it('can be studied like any custom part once placed, while a standard part cannot', async () => {
    const { workspace } = await newWorkspace();
    const bracket = box('Bracket');
    bracket.studies = [{ id: 'study', name: 'Bench test', instanceId: null, fixtures: [], loads: [], metadata: {} }];
    const own = (await new UserLibrary(workspace.shared()).publish(bracket)).record;
    // The study stays with the design it was made in.
    expect(own.part.studies).toBeUndefined();

    const assembly = insertItem(insertLibraryPart(newAssembly('Arm'), partFromRecord(own)), SCREW);
    const [mine, screw] = assembly.instances.map(instance => resolvePart(assembly, instance.reference));
    expect(analysisRefusal(mine)).toBeUndefined();
    expect(analysisRefusal(screw)).toMatch(/Standard parts/);
    const { document } = createStudy(assembly, assembly.instances[0].id);
    expect(upgradeEffects(document, own, own).join(' ')).toContain('its study is kept');
  });

  it('refuses parts with no solid, library parts and text that looks like a credential or a local path', async () => {
    const { workspace } = await newWorkspace();
    const library = new UserLibrary(workspace.shared());
    await expect(library.publish(newPart('Empty'))).rejects.toThrow(/solid/);
    await expect(library.publish(partFromRecord(standardRecord(SCREW)!))).rejects.toThrow(/already comes from a library/);
    const leaky = box('Bracket');
    leaky.metadata = { note: 'see /Users/someone/drawings/bracket.pdf' };
    await expect(library.publish(leaky)).rejects.toThrow(/path from your computer/);
  });

  it('leaves a design on its version until it is upgraded, with the difference shown first', async () => {
    const { workspace, id, directory } = await newWorkspace();
    const library = new UserLibrary(workspace.shared());
    const part = box('Bracket');
    part.ports = [{ id: 'face', name: 'Mounting face', kind: 'mechanical', frame: null, face: null, pins: [], metadata: {} }];
    const first = (await library.publish(part)).record;
    let assembly = insertLibraryPart(newAssembly('Arm'), partFromRecord(first), 2);
    assembly.mates = [{
      id: 'mate', name: 'Bracket joint', kind: 'fastened', motion: null, limits: null, metadata: {},
      ends: [{ instanceId: assembly.instances[0].id, portId: 'face', frame: null }, { instanceId: assembly.instances[1].id, portId: null, frame: null }],
    }];
    const [saved] = await save(directory, assembly);
    assembly = saved.document as AssemblyDocument;

    const wider = { ...structuredClone(part), name: 'Wide bracket', ports: [], features: [{ ...part.features[0], primitive: { kind: 'box' as const, size: [40, 20, 10] as [number, number, number] } }] } as PartDocument;
    const second = (await library.publish(wider)).record;
    const view = libraryView({ user: [first, second] });

    // Nothing about the design moved.
    expect((await new SavedDocuments(directory).list()).documents[0].file.document).toEqual(assembly);
    const [update] = updatesFor(assembly, view);
    expect(recordDiff(first, update.to)).toEqual(expect.arrayContaining([
      { label: 'Name', before: 'Bracket', after: 'Wide bracket' },
      { label: 'Overall size', before: '20 × 20 × 10 mm', after: '40 × 20 × 10 mm' },
      { label: 'Ports', before: 'Mounting face', after: 'none' },
    ]));
    expect(upgradeEffects(assembly, update.from, update.to).join(' ')).toContain('uses a port the new version lacks');

    const upgraded = upgradeAssembly(assembly, update.from, update.to);
    expect(upgraded.parts.map(item => item.source)).toEqual([{ kind: 'library', libraryId: 'mechaflow-user', itemId: part.definitionId, version: '2' }]);
    expect(upgraded.instances.map(item => item.name)).toEqual(['Wide bracket', 'Wide bracket (2)']);
    expect(upgraded.instances.map(item => item.positionMm)).toEqual(assembly.instances.map(item => item.positionMm));
    expect(upgraded.mates[0].ends[0].portId).toBeNull();
    expect(upgraded.revision).toBe(assembly.revision + 1);
    expect(updatesFor(upgraded, view)).toEqual([]);
    const worn = upgradeAssembly({ ...assembly, parts: assembly.parts.map(markWorn) }, update.from, update.to);
    expect(worn.parts.map(item => [item.name, item.metadata.worn])).toEqual([['Wide bracket', true]]);
    expect(updatesFor(worn, view)).toEqual([]);

    // The project keeps the old version's copy, and works without the library.
    await syncProject(id, directory, view);
    await library.remove(part.definitionId);
    const [pin] = await readPins(directory);
    expect(pin.record).toMatchObject({ version: '1', tier: 'user' });
    expect(libraryView({ pins: [pin.record!] }).record(pin.asset)).toBeTruthy();
  });

  it('re-checks a stated demand against the new rating, and keeps it', () => {
    let assembly = assemblyOf('Arm', partFromRecord(earlierScrew()));
    assembly = setDemand(assembly, assembly.instances[0].id, { axialN: 4000, safetyFactor: 1.5 });
    const to = standardRecord(SCREW)!;
    expect(recordDiff(earlierScrew(), to)).toEqual([{ label: 'Proof load (tension)', before: '5,000 N', after: '8,230 N' }]);
    expect(upgradeEffects(assembly, earlierScrew(), to)[1]).toContain('Within rating');
    const upgraded = upgradeAssembly(assembly, earlierScrew(), to);
    expect(upgraded.instances[0].demand).toEqual({ axialN: 4000, safetyFactor: 1.5 });
    expect(resolvePart(upgraded, upgraded.instances[0].reference).source).toMatchObject({ version: '1' });
  });
});

describe('wiring library parts', () => {
  const socket = (pins: string[], connector: string) => plate('Driver', [40, 30, 10], [{ id: 'io', name: 'IO', pins, connector, face: 'end' }]);

  /** Two of your own parts placed and wired, then a newer version that drops a pin. */
  async function rewired() {
    const space = await newWorkspace();
    const library = new UserLibrary(space.workspace.shared());
    const source = socket(['V+', 'GND', 'PWM'], 'JST XH');
    const first = (await library.publish(source)).record;
    let assembly = insertLibraryPart(newAssembly('Arm'), partFromRecord(first), 2);
    const [a, b] = assembly.instances;
    assembly = connectPins(assembly, ['V+', 'GND', 'PWM'].map(pin => [{ instanceId: a.id, portId: 'io', pin }, { instanceId: b.id, portId: 'io', pin }]));
    assembly = setRoute(assembly, cableRuns(assembly)[0].ends, { lengthMm: 400 });
    const second = (await library.publish({ ...source, ports: socket(['V+', 'GND'], 'JST PH').ports.map(port => ({ ...port, face: source.ports[0].face })) })).record;
    return { ...space, library, first, second, assembly };
  }

  it('reads connectors from the pinned version, and disconnects only what an update drops', async () => {
    const { first, second, assembly } = await rewired();
    const view = libraryView({ pins: [first], user: [first, second] });

    expect(connectorsOf(assembly).map(item => [item.port.connector, item.port.pins.length])).toEqual([['JST XH', 3], ['JST XH', 3]]);
    const [update] = updatesFor(assembly, view);
    expect(recordDiff(first, update.to)).toContainEqual({ label: 'Ports', before: 'IO (V+, GND, PWM; JST XH)', after: 'IO (V+, GND; JST PH)' });
    expect(upgradeEffects(assembly, update.from, update.to).filter(effect => effect.includes('wired pin')))
      .toEqual(assembly.instances.map(instance => `${instance.name}: the new version lacks wired pin PWM. It is disconnected.`));

    const upgraded = upgradeAssembly(assembly, update.from, update.to);
    expect(upgraded.nets.map(net => net.name)).toEqual(['V+', 'GND']);
    expect(upgraded.routes.map(route => route.lengthMm)).toEqual([400]);
    expect(connectorsOf(upgraded).map(item => item.port.connector)).toEqual(['JST PH', 'JST PH']);
  });

  it('keeps wiring in the project folder and in the bundle', async () => {
    const { workspace, id, directory, first, assembly } = await rewired();
    const [saved] = await save(directory, assembly);
    await syncProject(id, directory, libraryView({ user: [first as never] }));
    const filed = JSON.parse(text(await directory.layout!.read('assemblies/arm/assembly.mfassembly.json'))!) as DocumentFile;
    expect((filed.document as AssemblyDocument).nets).toEqual(assembly.nets);

    const project = workspace.state.projects.find(item => item.id === id)!;
    const { bytes } = await exportBundle({ projectId: id, name: project.name, charter: null, directory, shared: libraryView({ user: [first as never] }) });
    const other = await newWorkspace();
    const entry = await importBundle(other.workspace, await readBundle(bytes), libraryView());
    const [opened] = (await new SavedDocuments(other.workspace.project(entry.id)).list()).documents;
    expect(opened.file.document).toEqual(saved.document);
  });
});

describe('the project folder', () => {
  it('is organized by assembly and the parts each needs, with shared parts apart and library parts by reference', () => {
    const bracket = box('Bracket'), plate = box('Plate'), loose = box('Spare');
    const arm = insertItem(assemblyOf('Arm', bracket, plate), SCREW, 4);
    const base = assemblyOf('Base', plate);
    const files = [arm, base, loose].map(document => saveDocument(document));

    const layout = projectLayout(files);

    expect(layoutFiles(layout).map(file => file.path)).toEqual([
      'assemblies/arm/assembly.mfassembly.json',
      'assemblies/base/assembly.mfassembly.json',
      'assemblies/arm/parts/bracket/part.mfpart.json',
      'shared-parts/plate/part.mfpart.json',
      'parts/spare/part.mfpart.json',
      'library-references.json',
    ]);
    expect(layout.library).toEqual([expect.objectContaining({ itemId: SCREW, version: '1', quantity: 4, assemblies: ['Arm'] })]);
  });

  it('files the part modeled for a tree node with its design, before it is placed', () => {
    const plate = box('Base plate');
    const design = newAssembly('Arm');
    design.parts = [plate];
    design.nodes = [{
      id: 'base', parentId: null, kind: 'part', name: 'Base plate', role: 'Carries the arm', fidelity: 'placeholder',
      fidelitySource: 'user', part: referenceTo(plate), origin: null, metadata: {},
    }];

    const modeled = projectLayout([design, plate].map(document => saveDocument(document)));
    expect(modeled.assemblies[0].parts.map(part => part.path)).toEqual(['assemblies/arm/parts/base-plate/part.mfpart.json']);
    expect(modeled.loose).toEqual([]);
    // Nothing is filed for a node whose part was never saved.
    expect(projectLayout([saveDocument(design)]).assemblies[0].parts).toEqual([]);
  });

  it('gives assemblies with one name their own folders', () => {
    const layout = projectLayout([newAssembly('Arm'), newAssembly('arm!')].map(document => saveDocument(document)));
    expect(layout.assemblies.map(assembly => assembly.folder).sort()).toEqual(['assemblies/arm', 'assemblies/arm-2']);
  });

  it('follows renames, and leaves a file the user changed alone', async () => {
    const { id, directory } = await newWorkspace();
    const store = new SavedDocuments(directory);
    const first = await store.save(saveDocument(assemblyOf('Arm', box('Bracket'))), null);
    await syncProject(id, directory);
    const layout = directory.layout!;
    expect(await layout.read('assemblies/arm/parts/bracket/part.mfpart.json')).not.toBeNull();

    const note = 'assemblies/arm/parts/bracket/part.mfpart.json';
    await layout.write(note, new TextEncoder().encode('my notes'), await layout.read(note));
    const renamed = structuredClone(first.file);
    renamed.document = { ...saveRevision(renamed.document), name: 'Lift arm' };
    await store.save(renamed, first.token, first.file);
    const result = await syncProject(id, directory);

    expect(result.kept).toEqual([note]);
    expect(await layout.read('assemblies/arm/assembly.mfassembly.json')).toBeNull();
    expect(text(await layout.read(note))).toBe('my notes');
    expect(await layout.read('assemblies/lift-arm/assembly.mfassembly.json')).not.toBeNull();
    expect(await layout.read('assemblies/lift-arm/parts/bracket/part.mfpart.json')).not.toBeNull();
  });

  it('brings a project from before library tiers up to date without touching its documents', async () => {
    const { memory, id, directory } = await newWorkspace();
    await save(directory, insertItem(assemblyOf('Arm', box('Bracket')), SCREW));
    const before = new Map([...memory.files].filter(([path]) => path.includes('/versions/') || path.includes('/documents/')));
    const manifest = JSON.parse(text(await directory.read(PROJECT_MANIFEST))!) as { assets: unknown[] };
    expect(manifest.assets).toEqual([]);

    await syncProject(id, directory);

    for (const [path, bytes] of before) expect(memory.files.get(path)).toBe(bytes);
    expect(await readPins(directory)).toHaveLength(1);
    expect([...memory.files.keys()].some(path => path.endsWith('assemblies/arm/assembly.mfassembly.json'))).toBe(true);
  });

  it('writes nothing into a project with nothing saved', async () => {
    const { memory, id, directory } = await newWorkspace();
    const before = [...memory.files.keys()];
    await syncProject(id, directory);
    expect([...memory.files.keys()]).toEqual(before);
  });
});

describe('the export bundle', () => {
  async function exported() {
    const source = await newWorkspace();
    const { workspace } = source;
    const library = new UserLibrary(workspace.shared());
    const own = (await library.publish(box('Hinge'))).record;
    const project = await workspace.create('Classroom arm', { charter: newCharter('A pick-and-place arm for a classroom', 'typed') });
    const directory = workspace.project(project.id);
    let arm = insertItem(assemblyOf('Arm', box('Bracket')), SCREW, 2);
    arm = insertLibraryPart(arm, partFromRecord(own));
    // A version this release of the app no longer ships.
    arm = insertPart(arm, { ...partFromRecord({ ...earlierScrew(), itemId: SCREW }), name: 'Old screw' });
    await addPins(directory, [earlierScrew()]);
    const documents = await save(directory, box('Spare'), arm);
    const references = new ReferenceLibrary(directory);
    const sheet = readEntry({ kind: 'datasheet', issuingBody: 'Maker', identifier: 'DS-1', title: 'Hinge datasheet', summary: 'Notes on the hinge.', license: 'Own notes' });
    await references.import([sheet]);
    await references.attach(sheet.id, 'hinge.txt', new TextEncoder().encode('rated 3 N·m'));
    await sourcingStore(directory).change(() => ({ parts: [{ ...newSourcing('hinge-part'), quantity: 3, pinnedShopId: 'shop-a' }] }));
    await writeSnapshot(directory, { design: { id: 'd', name: 'Cockpit arm', assemblies: [], backend: {} } as never, intentText: 'an arm', referenceImages: [], savedAt: 1 });
    const view = libraryView({ user: [own as never] });
    const result = await exportBundle({ projectId: project.id, name: project.name, charter: await workspace.charter(project.id), directory, shared: view });
    return { ...result, documentsSaved: documents, directory };
  }

  it('opens on another computer with every document, pinned copy, reference and design', async () => {
    const source = await exported();
    expect(source).toMatchObject({ missing: [], documents: 2, parts: 3 });
    const sourcePins = (await readPins(source.directory)).map(pin => pin.asset.sha256).sort();

    // A fresh workspace with nothing in its user library.
    const { workspace } = await newWorkspace();
    const bundle = await readBundle(source.bytes);
    const entry = await importBundle(workspace, bundle, libraryView());

    const directory = workspace.project(entry.id);
    expect(entry.name).toBe('Classroom arm');
    expect((await workspace.charter(entry.id))?.purpose).toBe('A pick-and-place arm for a classroom');
    const saved = await new SavedDocuments(directory).list();
    expect(saved.unreadable).toEqual([]);
    const byName = (files: DocumentFile[]) => [...files].sort((a, b) => a.document.name.localeCompare(b.document.name));
    expect(byName(saved.documents.map(item => item.file))).toEqual(byName(source.documentsSaved));
    expect(saved.activeDocumentId).toBe(source.documentsSaved[1].document.id);
    const pins = await readPins(directory);
    expect(pins.map(pin => pin.problem)).toEqual([null, null, null]);
    expect(pins.map(pin => pin.asset.sha256).sort()).toEqual(sourcePins);
    const [reference] = await new ReferenceLibrary(directory).list();
    expect(text(await new ReferenceLibrary(directory).readFile(reference.file!))).toBe('rated 3 N·m');
    expect(text(await directory.read('cockpit/session.json'))).toContain('Cockpit arm');
    expect((await sourcingStore(directory).load()).parts).toEqual([{ ...newSourcing('hinge-part'), quantity: 3, pinnedShopId: 'shop-a' }]);
    expect(await directory.layout!.read('assemblies/arm/parts/bracket/part.mfpart.json')).not.toBeNull();
  });

  it('refuses an altered bundle and leaves no project behind', async () => {
    const { bytes } = await exported();
    const altered = JSON.parse(text(bytes)!) as { library: { record: { item?: { ratings: { limit: number }[] } } }[]; documents: { file: { document: { name: string } } }[] };
    const rated = altered.library.find(entry => entry.record.item)!;
    rated.record.item!.ratings[0].limit = 999999;
    await expect(readBundle(encode(altered))).rejects.toThrow(/was altered/);
    const renamed = JSON.parse(text(bytes)!) as typeof altered;
    renamed.documents[0].file.document.name = 'Swapped';
    await expect(readBundle(encode(renamed))).rejects.toThrow(/document in this bundle was altered/);
    await expect(readBundle(new TextEncoder().encode('not json'))).rejects.toThrow(/not a MechaFlow project bundle/);

    const { workspace, memory } = await newWorkspace();
    const bundle = await readBundle(bytes);
    bundle.documents.push(bundle.documents[0]);
    const listed = workspace.state.projects.map(project => project.name);
    await expect(importBundle(workspace, { ...bundle, documents: bundle.documents }, libraryView())).rejects.toThrow();
    expect(workspace.state.projects.map(project => project.name)).toEqual(listed);
    expect(memory.files.size).toBeGreaterThan(0);
  });

  it('can be exported while the folder is still being brought up to date after a save', async () => {
    const { id, directory } = await newWorkspace();
    await save(directory, insertItem(newAssembly('Arm'), SCREW));

    const [, result] = await Promise.all([
      syncProject(id, directory),
      exportBundle({ projectId: id, name: 'Arm', charter: null, directory, shared: libraryView() }),
    ]);

    expect(result).toMatchObject({ documents: 1, parts: 1 });
  });

  it('offers its copies to repair a project that lost one', async () => {
    const { bytes } = await exported();
    const records: LibraryRecord[] = await recordsIn(bytes);
    expect(records.map(record => record.version).sort()).toEqual(['0', '1', '1']);
    expect(await recordsIn(recordBytes(records[0]))).toEqual([records[0]]);
  });
});
