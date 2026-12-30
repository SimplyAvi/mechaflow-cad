import { describe, expect, it } from 'vitest';
import { exportBundle, readBundle } from '../library/bundle';
import { layoutFiles, projectLayout } from '../library/layout';
import { userRecord } from '../library/records';
import { libraryView } from '../library/view';
import { openDocument, parseDocument, saveDocument } from '../precision/documentFile';
import { insertPart, newAssembly, newPart, referenceTo, saveRevision, type AssemblyDocument, type BodyReading, type PartDocument } from '../precision/documents';
import { followPart } from '../precision/nodeParts';
import { SavedDocuments } from '../precision/savedDocuments';
import { memoryProject } from '../test/memoryDirectory';
import { Workspace } from '../workspace/workspace';
import { newReference, withReference } from './reference';
import { holdsMeasurements, isMarked, withoutMeasurements } from './share';
import { makeRings, ringPart } from './testRings';
import { keepWorn, wornIn } from './worn';

const readings: BodyReading[] = [{ id: 'a', distanceMm: 15, circumferenceMm: 165, widthMm: 58, method: null }];
const reference = { ...newReference('2026-12-19'), readings, notes: 'Swollen in the evening' };
const measuredPart = (): PartDocument => withReference(ringPart(reference.id, { id: 'a', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Cuff'), reference);

describe('a copy made to be shared', () => {
  it('leaves the measurements out, and the design as it was', () => {
    const file = saveDocument(makeRings(withReference(newAssembly('Arm'), reference), reference, [], String));
    const shared = withoutMeasurements(file);
    expect(shared.document.measuredReference).toBeUndefined();
    expect(JSON.stringify(shared)).not.toContain('Swollen');
    expect((shared.document as AssemblyDocument).instances).toEqual((file.document as AssemblyDocument).instances);
    // The project's own copy still has them.
    expect(file.document.measuredReference).toEqual(reference);
  });

  it('leaves out the second arm of a design for both arms, and asks about a design measured on that arm alone', () => {
    // Intent: the measured arm is health information, whichever of a design's two arms it is (MEC-366 review).
    const second = { ...reference, id: 'second', arm: 'right' as const, notes: 'Right arm, a scar near the elbow' };
    const both = { ...newAssembly('Two arms'), person: { regions: ['forearm' as const], arms: 'both' as const, legs: null, heightMm: 1750 }, otherReference: second };
    expect(holdsMeasurements(both)).toBe(true);
    expect(wornIn([both])(both)).toBe(true);
    const shared = withoutMeasurements(saveDocument(withReference(both, { ...reference, arm: 'left' })));
    expect(JSON.stringify(shared)).not.toContain('scar');
    expect(JSON.stringify(shared)).not.toContain('Swollen');
    expect((shared.document as AssemblyDocument).otherReference).toBeUndefined();
    expect(isMarked(shared.document)).toBe(true);
    expect(JSON.stringify(withoutMeasurements(saveDocument(both)))).not.toContain('scar');
  });

  it('leaves out those of a part pinned in an assembly or waiting in a proposal', () => {
    const part = measuredPart();
    const assembly: AssemblyDocument = {
      ...newAssembly('Holder'), parts: [part],
      instances: [{ id: 'i', name: 'Cuff', reference: referenceTo(part), positionMm: [0, 0, 0], rotationRad: [0, 0, 0], grounded: true, metadata: {} }],
      proposals: [{
        id: 'pr', title: 'Change', createdAt: '2026-12-19T00:00:00Z', status: 'pending', source: { recipeId: 'r' }, assumptions: [],
        changes: [{ id: 'c', collection: 'parts', before: part, after: part, reason: 'Trial' }],
      } as unknown as AssemblyDocument['proposals'][number]],
    };
    expect(holdsMeasurements(assembly)).toBe(true);
    const shared = withoutMeasurements({ ...saveDocument(newAssembly()), document: assembly });
    expect(JSON.stringify(shared)).not.toContain('measuredReference');
    expect(assembly.parts[0]!.measuredReference).toEqual(reference);
  });

  it('is still worn without them, so the note shows where it is opened', () => {
    const cuff = withReference(newPart('Cuff'), reference);
    const alone = openDocument(withoutMeasurements(saveDocument(cuff))).document;
    expect(alone.measuredReference).toBeUndefined();
    expect(wornIn([alone])(alone)).toBe(true);
    const saved = userRecord(cuff, 'cuff', '1', { identifier: 'CC0-1.0', redistribution: 'cleared', attribution: 'Test' });
    expect(wornIn([])(saved.part)).toBe(true);
  });

  it('is marked when it was worn only by the design it was made for', () => {
    const cuff: PartDocument = { ...ringPart('m', { id: 'a', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Cuff'), metadata: {} };
    const arm = insertPart(withReference(newAssembly('Arm'), reference), cuff), holder = insertPart(newAssembly('Holder'), cuff);
    expect(wornIn([cuff])(cuff)).toBe(false);
    const part = keepWorn(cuff, [arm, cuff]);
    expect(wornIn([part])(part)).toBe(true);
    const assembly = keepWorn(holder, [arm, holder]);
    expect(wornIn([assembly])(assembly)).toBe(true);
    expect(keepWorn(cuff, [holder])).toEqual(cuff);
    const folder = layoutFiles(projectLayout([saveDocument(arm), saveDocument(cuff)])).find(file => file.path.endsWith('part.mfpart.json'))!;
    const copy = parseDocument(new TextDecoder().decode(folder.bytes)).document;
    expect(wornIn([copy])(copy)).toBe(true);
  });

  it('leaves every copy of one part version the same, so it can be inserted again', async () => {
    const cuff: PartDocument = { ...ringPart('m', { id: 'a', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Cuff'), metadata: {} };
    const arm: AssemblyDocument = { ...insertPart(withReference(newAssembly('Arm'), reference), cuff), proposals: [{
      id: 'pr', title: 'Change', createdAt: '2026-12-19T00:00:00Z', status: 'pending', source: { recipeId: 'r' }, assumptions: [],
      changes: [{ id: 'c', collection: 'parts', before: cuff, after: { ...cuff, name: 'Cuff 2' }, reason: 'Trial' }],
    } as unknown as AssemblyDocument['proposals'][number]] };
    const project = [arm, cuff];
    const out = <T extends PartDocument | AssemblyDocument>(document: T) =>
      keepWorn(withoutMeasurements({ ...saveDocument(newPart()), document }).document, project) as T;
    const part = out(cuff), assembly = out(arm);
    expect(insertPart(assembly, part).instances).toHaveLength(2);
    const [change] = assembly.proposals[0]!.changes;
    expect(change!.before).toEqual(assembly.parts[0]);

    const workspace = await Workspace.open(memoryProject().workspace);
    const id = workspace.state.activeProjectId!, directory = workspace.project(id), store = new SavedDocuments(directory);
    await store.save(saveDocument({ ...arm, proposals: [] }), null);
    const { bytes } = await exportBundle({ projectId: id, name: 'Arm', charter: null, directory, shared: libraryView() });
    const bundled = (await readBundle(bytes)).documents[0]!.document as AssemblyDocument;
    expect(insertPart(bundled, part).instances).toHaveLength(2);
  });

  it.each([['before', true], ['after', false]])('is the same part version when it left %s the arm was measured, and stays worn', (_when, partFirst) => {
    const cuff: PartDocument = { ...ringPart('m', { id: 'a', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Cuff'), metadata: {} };
    const plain = insertPart(newAssembly('Holder'), cuff), arm = insertPart(withReference(newAssembly('Arm'), reference), cuff);
    const early = { part: keepWorn(cuff, [plain, cuff]), holder: keepWorn(plain, [plain, cuff]) };
    const late = { part: keepWorn(cuff, [arm, plain, cuff]), holder: keepWorn(plain, [arm, plain, cuff]) };
    const joined = partFirst ? insertPart(late.holder, early.part) : insertPart(early.holder, late.part);
    expect(joined.instances).toHaveLength(2);
    expect(joined.parts).toHaveLength(1);
    expect(wornIn([joined])(joined)).toBe(true);
    expect(() => insertPart(late.holder, { ...early.part, name: 'Another' })).toThrow('Conflicting content');
  });

  it('stays worn when a component moves to a saved version that has no mark', () => {
    const cuff: PartDocument = { ...ringPart('m', { id: 'a', distanceMm: 15, circumferenceMm: 165, widthMm: 58 }, 'Cuff'), metadata: {} };
    const arm = withReference(newAssembly('Arm'), reference), holder = insertPart(newAssembly('Holder'), cuff);
    const shared = structuredClone(keepWorn(holder, [insertPart(arm, cuff), holder])), newer = saveRevision(cuff);
    shared.instances[0]!.reference = referenceTo(newer);
    followPart(shared, newer, () => false);
    expect(shared.parts.map(part => part.versionId)).toEqual([newer.versionId]);
    expect(wornIn([shared])(shared)).toBe(true);
  });

  it('leaves out a table with nothing typed in it without calling the copy worn', () => {
    const file = saveDocument(withReference(newPart('Bracket'), newReference('2026-12-19')));
    expect(holdsMeasurements(file.document)).toBe(false);
    const { document } = withoutMeasurements(file);
    expect(document.measuredReference).toBeUndefined();
    expect(wornIn([document])(document)).toBe(false);
  });

  it('counts a hand whose sizes alone were typed as measured, and asks before sharing it', () => {
    const file = saveDocument(withReference(newPart('Ring'), { ...newReference('2026-12-19'), hand: { lengthMm: 185, breadthMm: null } }));
    expect(holdsMeasurements(file.document)).toBe(true);
    const { document } = withoutMeasurements(file);
    expect(document.measuredReference).toBeUndefined();
    expect(wornIn([document])(document)).toBe(true);
  });

  it('is the same file when there is nothing to leave out', () => {
    const file = saveDocument(newPart('Plate'));
    expect(withoutMeasurements(file)).toBe(file);
  });

  it('keeps them out of the folder copies and the parts library', () => {
    const part = measuredPart();
    const files = layoutFiles(projectLayout([saveDocument(part)]));
    expect(files.map(file => new TextDecoder().decode(file.bytes)).join()).not.toContain('measuredReference');
    const saved = userRecord(part, 'cuff', '1', { identifier: 'CC0-1.0', redistribution: 'cleared', attribution: 'Test' });
    expect(saved.part.measuredReference).toBeUndefined();
    expect(JSON.stringify(saved)).not.toContain('Swollen');
  });
});

describe('a project bundle', () => {
  it('leaves the measurements out unless they are included', async () => {
    const workspace = await Workspace.open(memoryProject().workspace);
    const id = workspace.state.activeProjectId!, directory = workspace.project(id);
    await new SavedDocuments(directory).save(saveDocument(makeRings(withReference(newAssembly('Arm'), reference), reference, [], String)), null);
    const bundled = async (includeMeasurements?: boolean) => {
      const { bytes } = await exportBundle({ projectId: id, name: 'Arm', charter: null, directory, shared: libraryView(), includeMeasurements });
      return { text: new TextDecoder().decode(bytes), document: (await readBundle(bytes)).documents[0]!.document };
    };
    const shared = await bundled();
    expect(shared.text).not.toContain('measuredReference');
    expect(shared.text).not.toContain('Swollen');
    expect((shared.document as AssemblyDocument).instances).toHaveLength(1);
    expect((await bundled(true)).document.measuredReference).toEqual(reference);
  });
});
