import type { AssemblyDocument, CadDocument, DocumentFile, SketchFeature } from './documents';
import { resolvePart } from './documents';
import { closedProfile } from './profile';
import { validateManagedReference } from './managedPaths';

const fail = (message: string): never => { throw Error(message); };
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Expected a native document object.');
  return value as Record<string, unknown>;
}
function text(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) fail('Invalid identity or name.');
}
function number(value: unknown, positive = false): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 100000 || (positive && value <= 0)) fail('Expected a finite canonical millimetre value within 100,000.');
}
function revision(value: unknown): void {
  if (!Number.isSafeInteger(value) || Number(value) < 1) fail('Invalid document revision.');
}
function vector(value: unknown, size: number): void {
  if (!Array.isArray(value) || value.length !== size) fail('Invalid coordinate vector.');
  (value as unknown[]).forEach(v => number(v));
}
function list(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > 1000) return fail('Expected at most 1,000 document records.');
  return value.map(object);
}
function unique(items: Record<string, unknown>[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) { text(item.id); if (ids.has(item.id)) fail(`Duplicate identity: ${item.id}.`); ids.add(item.id); }
  return ids;
}
function json(value: unknown, depth = 0): void {
  if (depth > 40) fail('Document metadata exceeds nesting limit.');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('Non-finite metadata.');
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return;
  if (typeof value !== 'object') fail('Metadata must be JSON data.');
  Object.values(value as object).forEach(v => json(v, depth + 1));
}
function metadata(value: unknown): void { object(value); json(value); }
function base(doc: Record<string, unknown>): void {
  text(doc.id); text(doc.name); text(doc.versionId); revision(doc.revision); metadata(doc.metadata);
  if (doc.managedDependencies !== undefined) list(doc.managedDependencies).forEach(validateManagedReference);
  if (!['mm', 'cm', 'm', 'in'].includes(String(doc.units))) fail('Unsupported display units. Canonical lengths are always mm.');
}
function primitive(value: unknown): void {
  const p = object(value);
  if (p.kind === 'cylinder') { number(p.radius, true); number(p.length, true); }
  else if (p.kind === 'box' || p.kind === 'extrusion') {
    vector(p.size, 3); (p.size as number[]).forEach(v => number(v, true));
    if (p.kind === 'extrusion' && !['XY', 'XZ', 'YZ'].includes(String(p.plane))) fail('Unsupported primitive plane.');
  } else fail('Unsupported imported primitive. Profile features are not backend-v1 primitives.');
}
function sketch(value: Record<string, unknown>, planeIds: Set<string>): void {
  if (!planeIds.has(String(value.planeId))) fail('Sketch has a missing datum plane.');
  const points = list(value.points), ids = unique(points);
  points.forEach(p => vector(p.uv, 2));
  const entities = list(value.entities); unique(entities);
  for (const e of entities) {
    if (!ids.has(String(e.start)) || !ids.has(String(e.end)) || e.start === e.end) fail('Invalid sketch endpoint topology.');
    if (e.kind === 'arc') {
      if (!ids.has(String(e.center)) || typeof e.clockwise !== 'boolean') fail('Invalid circular arc.');
    } else if (e.kind !== 'line') fail('Unsupported sketch entity.');
  }
  const dimensions = list(value.dimensions); unique(dimensions);
  for (const d of dimensions) {
    if (d.kind !== 'distance' || !ids.has(String(d.start)) || !ids.has(String(d.end))) fail('Unsupported or dangling sketch dimension.');
    number(d.valueMm, true);
    const a = points.find(p => p.id === d.start)!.uv as number[], b = points.find(p => p.id === d.end)!.uv as number[];
    if (Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - d.valueMm) > 1e-8 * Math.max(1, d.valueMm)) fail('Dimension disagrees with canonical sketch points.');
  }
  const constraints = list(value.constraints); unique(constraints);
  for (const c of constraints) if (c.kind !== 'coincident' || !ids.has(String(c.pointId))) fail('Unsupported sketch constraint.');
}
function part(doc: Record<string, unknown>): void {
  base(doc); text(doc.definitionId); vector(doc.origin, 3);
  if ((doc.origin as number[]).some(v => v !== 0)) fail('Part origin is local zero in native version 1.');
  const planes = list(doc.datumPlanes), planeIds = unique(planes);
  if (planes.length !== 3 || new Set(planes.map(p => p.plane)).size !== 3) fail('Version 1 requires the three default datum planes.');
  for (const p of planes) { text(p.name); if (!['XY', 'XZ', 'YZ'].includes(String(p.plane))) fail('Unsupported datum plane.'); }
  const features = list(doc.features); unique(features);
  const priorSketches = new Map<string, SketchFeature>();
  let solid: string | null = null;
  for (const f of features) {
    text(f.name); metadata(f.metadata);
    if (f.kind === 'sketch') { sketch(f, planeIds); priorSketches.set(String(f.id), f as unknown as SketchFeature); }
    else if (f.kind === 'extrude') {
      number(f.depthMm, true);
      const source = priorSketches.get(String(f.sketchId));
      if (!source) fail('Extrusion must depend on an earlier sketch.');
      closedProfile(source!);
      if (solid) fail('Version 1 supports one solid-producing feature per part, not implicit Boolean unions.');
      solid = String(f.id);
    } else if (f.kind === 'imported-primitive') {
      primitive(f.primitive);
      if (solid) fail('Version 1 supports one solid-producing feature per part.');
      solid = String(f.id);
    } else fail('Unsupported part feature.');
  }
  if (doc.body === null) { if (solid) fail('Solid feature is missing its body identity.'); }
  else {
    const body = object(doc.body); text(body.id);
    if (!solid || body.featureId !== solid || typeof body.color !== 'string' || !/^#[\da-f]{6}$/i.test(body.color)) fail('Invalid solid body or feature dependency.');
  }
}
export function validateDocument(value: unknown): asserts value is CadDocument {
  const doc = object(value);
  if (doc.kind === 'part') { part(doc); return; }
  if (doc.kind !== 'assembly') fail('Unsupported document kind.');
  base(doc);
  const parts = list(doc.parts), versions = new Set<string>(), definitions = new Map<string, string>();
  for (const p of parts) {
    if (p.kind !== 'part') fail('Only part snapshots can be embedded.');
    part(p);
    if (definitions.has(String(p.id)) && definitions.get(String(p.id)) !== p.definitionId) fail('A document identity cannot change its part definition identity.');
    definitions.set(String(p.id), String(p.definitionId));
    const key = JSON.stringify([p.id, p.versionId]);
    if (versions.has(key)) fail('Duplicate pinned part version.'); versions.add(key);
  }
  const instances = list(doc.instances), ids = unique(instances);
  for (const i of instances) {
    text(i.name); vector(i.positionMm, 3); vector(i.rotationRad, 3); metadata(i.metadata);
    const r = object(i.reference); text(r.documentId); text(r.definitionId); text(r.versionId); revision(r.revision);
    if (r.managed !== undefined) validateManagedReference(r.managed);
    const resolved = resolvePart(doc as unknown as AssemblyDocument, r as unknown as AssemblyDocument['instances'][number]['reference']);
    if (!resolved.body) fail('Assembly instance references an empty part.');
  }
  const relationships = list(doc.relationships); unique(relationships);
  for (const r of relationships) {
    metadata(r.metadata);
    if (r.kind !== 'reference' || !Array.isArray(r.instanceIds) || !r.instanceIds.length || r.instanceIds.some(id => !ids.has(id))) fail('Unsupported or dangling assembly relationship.');
  }
}
export function openDocument(value: unknown): DocumentFile {
  const file = object(value);
  if (file.format !== 'mechaflow-cad.document' || file.schema_version !== '1.0') fail('Open a native version 1 .mfpart.json or .mfassembly.json document.');
  // Validate everything before returning a detached candidate; caller installation remains atomic.
  json(file); metadata(file.metadata); metadata(file.extensions); validateDocument(file.document);
  return structuredClone(file) as unknown as DocumentFile;
}
export function saveDocument(document: CadDocument, original?: DocumentFile): DocumentFile {
  if (original && original.document.id !== document.id) fail('Cannot reuse another document envelope.');
  return openDocument({ ...(original ? structuredClone(original) : {}), format: 'mechaflow-cad.document', schema_version: '1.0', document, metadata: original?.metadata ?? {}, extensions: original?.extensions ?? {} });
}
export function parseDocument(text: string): DocumentFile {
  if (new TextEncoder().encode(text).length > 10 * 1024 * 1024) fail('Native document exceeds 10 MB.');
  return openDocument(JSON.parse(text));
}
/** Edit a detached candidate and validate it before anyone can see it. */
export function editDocument<T extends CadDocument>(document: T, update: (draft: T) => void): T {
  const draft = structuredClone(document); update(draft); validateDocument(draft); return draft;
}
