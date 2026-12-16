import { describe, expect, it } from 'vitest';
import { applyPartEdit, beginPartEdit, insertPart, newAssembly, newPart, referenceTo, resolvePart, saveRevision, type SketchFeature } from './documents';
import { editDocument, openDocument, parseDocument, saveDocument, validateDocument } from './documentFile';
import { documentSolids, partFromPrimitive } from './documentAdapter';
import { closedProfile } from './profile';
import { displayPosition } from './model';
import { sampleAssembly } from './sampleAssembly';

const solidPart = () => partFromPrimitive(sampleAssembly()[0]);
const profile = (): SketchFeature => ({
  id: 'sketch', kind: 'sketch', name: 'D profile', planeId: 'plane', metadata: {},
  points: [{ id: 'a', uv: [0, -10] }, { id: 'b', uv: [20, -10] }, { id: 'c', uv: [20, 10] }, { id: 'd', uv: [0, 10] }, { id: 'o', uv: [20, 0] }],
  entities: [{ id: 'ab', kind: 'line', start: 'a', end: 'b' }, { id: 'bc', kind: 'arc', start: 'b', end: 'c', center: 'o', clockwise: false }, { id: 'cd', kind: 'line', start: 'c', end: 'd' }, { id: 'da', kind: 'line', start: 'd', end: 'a' }],
  dimensions: [{ id: 'width', kind: 'distance', start: 'a', end: 'b', valueMm: 20 }], constraints: [{ id: 'anchored', kind: 'horizontal', refs: ['ab'] }],
});

describe('independent native documents and pinned instances', () => {
  it('separates document, definition, body, feature and instance identities', () => {
    const part = solidPart();
    const assembly = insertPart(insertPart(newAssembly(), part), part, [100.125, -2.25, 3], [0.37, -0.61, 0.83]);
    validateDocument(assembly);
    expect(new Set([part.id, part.definitionId, part.body!.id, part.features[0].id, ...assembly.instances.map(i => i.id)]).size).toBe(6);
    expect(assembly.parts).toHaveLength(1);
    expect(assembly.instances[0].reference).toEqual(assembly.instances[1].reference);
    expect(documentSolids(part)).toHaveLength(1);
    expect(documentSolids(newPart())).toEqual([]);
    expect(documentSolids(part)[0].position).toEqual([0, 0, 0]);
    const instances = documentSolids(assembly);
    expect(instances[1].position).toEqual([100.125, -2.25, 3]);
    expect(instances[1].rotation).toEqual([0.37, -0.61, 0.83]);
    // Exploded: pushed out from the middle and lifted by height level, never written back.
    expect(instances.map(solid => solid.separation)).toEqual([
      [expect.closeTo(-20.025), expect.closeTo(0.45), 0], [expect.closeTo(20.025), expect.closeTo(-0.45), 20],
    ]);
    expect(displayPosition(instances[1], 0)).toEqual(instances[1].position);
    const coincident = documentSolids(insertPart(insertPart(newAssembly(), part), part));
    expect(coincident.map(solid => solid.separation)).toEqual([[0, 0, 0], [0, 0, 20]]);
  });
  it('roundtrips exact binary64 values, IDs, units and unknown engineering metadata', () => {
    const part = solidPart(); part.units = 'in'; part.metadata = { engineering: { toleranceMm: Number('0.12345678901234567'), supplier: ['review-required'], future: { rank: 7 } } };
    const f = part.features[0]; if (f.kind !== 'imported-primitive') throw Error('fixture');
    f.primitive = { kind: 'box', size: [Number('12.123456789012345'), 4.000000000000001, 8] };
    const file = saveDocument(part); file.extensions.future = { opaque: [0.10000000000000002, null, true] }; file.metadata.provenance = 'native test';
    const opened = parseDocument(JSON.stringify(file));
    expect(opened).toEqual(file);
    expect(saveDocument(opened.document, opened)).toEqual(file);
    expect(opened.document).not.toBe(part);
  });
  it('draft changes cannot mutate any assembly or the independently opened source part', () => {
    const part = solidPart(), original = structuredClone(part);
    const assembly = insertPart(insertPart(newAssembly(), part), part, [20, 0, 0]);
    const other = structuredClone(assembly), edit = beginPartEdit(assembly, assembly.instances[0].id);
    const changed = editDocument(edit.draft, draft => {
      const f = draft.features[0]; if (f.kind === 'imported-primitive') f.primitive = { kind: 'box', size: [200.125, 92, 10] };
    });
    expect(assembly).toEqual(other); expect(part).toEqual(original);
    const saved = saveRevision(changed), applied = applyPartEdit(assembly, edit, saved);
    validateDocument(applied);
    expect(applied.parts).toEqual([saved]);
    expect(applied.instances.every(i => i.reference.versionId === saved.versionId)).toBe(true);
    expect(applied.instances.map(i => [i.id, i.positionMm, i.rotationRad])).toEqual(assembly.instances.map(i => [i.id, i.positionMm, i.rotationRad]));
    expect(assembly).toEqual(other); expect(part).toEqual(original);
    expect(parseDocument(JSON.stringify(saveDocument(applied))).document).toEqual(applied);
    expect(() => applyPartEdit(applied, edit, saved)).toThrow('originating assembly changed');
    expect(() => applyPartEdit(insertPart(assembly, solidPart()), edit, saved)).toThrow('originating assembly changed');
  });
  it('reopening a newer independent part does not rebind the saved assembly', () => {
    const part = solidPart(), assembly = insertPart(newAssembly(), part);
    const savedAssembly = saveDocument(assembly), newer = saveRevision(part);
    openDocument(saveDocument(newer));
    const reopened = openDocument(savedAssembly).document;
    if (reopened.kind !== 'assembly') throw Error('fixture');
    expect(resolvePart(reopened, reopened.instances[0].reference)).toEqual(part);
    expect(reopened.parts[0].versionId).not.toBe(newer.versionId);
  });
  it.each(['missing', 'outdated', 'definition'] as const)('reports %s reference atomically', kind => {
    const assembly = insertPart(newAssembly(), solidPart()), file = saveDocument(assembly);
    if (file.document.kind !== 'assembly') throw Error('fixture');
    if (kind === 'missing') file.document.parts = [];
    else if (kind === 'outdated') file.document.instances[0].reference.revision++;
    else file.document.instances[0].reference.definitionId = 'unrelated';
    expect(() => openDocument(file)).toThrow(kind === 'missing' ? 'Missing part reference' : 'Outdated/version-mismatched');
    expect(assembly.parts).toHaveLength(1);
  });
  it('rejects conflicting content under a pinned version without changing assembly', () => {
    const part = solidPart(), assembly = insertPart(newAssembly(), part), changed = structuredClone(part);
    changed.name = 'Different content';
    expect(() => insertPart(assembly, changed)).toThrow('Conflicting content');
    expect(assembly.instances).toHaveLength(1);
  });
  it('rejects invalid native envelopes, future versions, dimensions and dangling ownership', () => {
    const file = saveDocument(solidPart());
    expect(() => openDocument({ ...file, schema_version: '3.0' })).toThrow('native version 1 or 2');
    expect(() => parseDocument('{')).toThrow();
    expect(() => openDocument({ ...file, metadata: { invalid: Infinity } })).toThrow('Non-finite');
    const invalid = structuredClone(file);
    if (invalid.document.kind !== 'part') throw Error('fixture');
    invalid.document.body!.featureId = 'unknown';
    expect(() => openDocument(invalid)).toThrow('dependency');
    expect(() => saveDocument(newPart(), file)).toThrow('another document');
  });
});

describe('composable profile canonical foundation', () => {
  it('keeps a circular arc exact while deriving a bounded polygon approximation', () => {
    const sketch = profile(), original = structuredClone(sketch), result = closedProfile(sketch);
    expect(result.areaMm2).toBeCloseTo(400 + Math.PI * 100 / 2, 10);
    const polygonArea = Math.abs(result.points.reduce((sum, a, i, points) => { const b = points[(i + 1) % points.length]; return sum + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2;
    expect(result.areaMm2 - polygonArea).toBeGreaterThan(0);
    expect(result.areaMm2 - polygonArea).toBeLessThan(0.05);
    expect(sketch).toEqual(original);
  });
  it('persists actual sketch/extrude dependencies without masquerading as v1 primitives', () => {
    const part = newPart(), sketch = profile(); sketch.planeId = part.datumPlanes[0].id;
    part.features = [sketch, { id: 'extrude', kind: 'extrude', name: 'Extrude', sketchId: sketch.id, depthMm: Number('12.123456789012345'), metadata: {} }];
    part.body = { id: 'body', featureId: 'extrude', color: '#356caa' };
    expect(openDocument(saveDocument(part)).document).toEqual(part);
    expect(documentSolids(part)[0].feature).toEqual({ kind: 'profile-extrusion', plane: 'XY', profile: { points: sketch.points, entities: sketch.entities }, depthMm: Number('12.123456789012345') });
    const invalid = structuredClone(part); invalid.features.reverse();
    expect(() => saveDocument(invalid)).toThrow('earlier sketch');
  });
  it('rejects open, degenerate, inconsistent circular and self-crossing profiles', () => {
    const open = profile(); open.entities.pop(); expect(() => closedProfile(open)).toThrow('Open profile');
    const invalidArc = profile(); invalidArc.points[2].uv = [20, 12]; expect(() => closedProfile(invalidArc)).toThrow('same nonzero radius');
    const crossed = profile(); crossed.entities = [{ id: 'a', kind: 'line', start: 'a', end: 'c' }, { id: 'b', kind: 'line', start: 'c', end: 'b' }, { id: 'c', kind: 'line', start: 'b', end: 'd' }, { id: 'd', kind: 'line', start: 'd', end: 'a' }];
    expect(() => closedProfile(crossed)).toThrow();
    const part = newPart(), sketch = profile(); sketch.planeId = part.datumPlanes[0].id; part.features = [sketch];
    const unmet = structuredClone(part); (unmet.features[0] as typeof sketch).dimensions = [{ id: 'd', kind: 'distance', start: 'a', end: 'b', valueMm: 21 }];
    expect(() => saveDocument(unmet)).toThrow('Dimension disagrees');
    for (const broken of [
      (s: typeof sketch) => { s.dimensions = [{ id: 'd', kind: 'distance', start: 'a', end: 'gone', valueMm: 1 }]; },
      (s: typeof sketch) => { s.dimensions = [{ id: 'd', kind: 'diameter', entityId: 'ab', valueMm: 1 }]; },
      (s: typeof sketch) => { s.constraints = [{ id: 'c', kind: 'parallel', refs: ['ab', 'gone'] }]; },
      (s: typeof sketch) => { s.constraints = [{ id: 'c', kind: 'tangent', refs: ['ab', 'cd'] }]; },
    ]) {
      const next = structuredClone(part); broken(next.features[0] as typeof sketch);
      expect(() => saveDocument(next)).toThrow(/dangling/);
    }
  });
  it('uses pinned reference identity rather than name matching', () => {
    const a = solidPart(), b = solidPart(); expect(a.name).toBe(b.name);
    expect(referenceTo(a)).not.toEqual(referenceTo(b));
  });
});
