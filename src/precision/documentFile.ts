import type { AssemblyDocument, CadDocument, DocumentFile, PartDocument, SketchFeature } from './documents';
import { DOCUMENT_SCHEMA_VERSION, resolvePart } from './documents';
import { assertShape } from './documentSchema';
import { upgradeDocumentFile } from './documentUpgrade';
import { closedProfile } from './profile';
import { validateManagedReference } from './managedPaths';

/* The generated schema checks shape (types, ranges, required and unknown fields).
 * What follows it here is what a schema cannot say: identities and references. */

const fail = (message: string): never => { throw Error(message); };
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Expected a native document object.');
  return value as Record<string, unknown>;
}
function unique(items: { id: string }[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) { if (ids.has(item.id)) fail(`Duplicate identity: ${item.id}.`); ids.add(item.id); }
  return ids;
}
function json(value: unknown, depth = 0): void {
  if (depth > 40) fail('Document metadata exceeds nesting limit.');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('Non-finite metadata.');
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return;
  if (typeof value !== 'object') fail('Metadata must be JSON data.');
  Object.values(value as object).forEach(v => json(v, depth + 1));
}
function sketch(value: SketchFeature, planeIds: Set<string>): void {
  if (!planeIds.has(value.planeId)) fail('Sketch has a missing datum plane.');
  const ids = unique(value.points);
  unique(value.entities); unique(value.dimensions); unique(value.constraints);
  for (const e of value.entities) {
    if (!ids.has(e.start) || !ids.has(e.end) || e.start === e.end) fail('Invalid sketch endpoint topology.');
    if (e.kind === 'arc' && !ids.has(e.center)) fail('Invalid circular arc.');
  }
  for (const d of value.dimensions) {
    if (!ids.has(d.start) || !ids.has(d.end)) fail('Unsupported or dangling sketch dimension.');
    const a = value.points.find(p => p.id === d.start)!.uv, b = value.points.find(p => p.id === d.end)!.uv;
    if (Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - d.valueMm) > 1e-8 * Math.max(1, d.valueMm)) fail('Dimension disagrees with canonical sketch points.');
  }
  for (const c of value.constraints) if (!ids.has(c.pointId)) fail('Unsupported sketch constraint.');
}
function frameAxes(port: PartDocument['ports'][number]): void {
  if (!port.frame) return;
  const { zAxis, xAxis } = port.frame;
  const off = [Math.hypot(...zAxis) - 1, Math.hypot(...xAxis) - 1, zAxis.reduce((sum, value, i) => sum + value * xAxis[i], 0)];
  if (off.some(value => Math.abs(value) > 1e-6)) fail('Port frame axes must be perpendicular unit vectors.');
}
function part(doc: PartDocument): void {
  json(doc.metadata);
  doc.managedDependencies?.forEach(validateManagedReference);
  if (doc.origin.some(v => v !== 0)) fail('Part origin is local zero.');
  const planeIds = unique(doc.datumPlanes);
  if (new Set(doc.datumPlanes.map(p => p.plane)).size !== 3) fail('The three default datum planes are required.');
  const featureIds = unique(doc.features);
  const priorSketches = new Map<string, SketchFeature>();
  let solid: string | null = null;
  for (const f of doc.features) {
    json(f.metadata);
    if (f.kind === 'sketch') { sketch(f, planeIds); priorSketches.set(f.id, f); continue; }
    if (f.kind === 'extrude') {
      const source = priorSketches.get(f.sketchId);
      if (!source) fail('Extrusion must depend on an earlier sketch.');
      closedProfile(source!);
    }
    if (solid) fail('One solid-producing feature per part is supported, not implicit Boolean unions.');
    solid = f.id;
  }
  if (doc.body === null) { if (solid) fail('Solid feature is missing its body identity.'); }
  else if (doc.body.featureId !== solid) fail('Invalid solid body or feature dependency.');
  unique(doc.ports);
  for (const port of doc.ports) {
    json(port.metadata); frameAxes(port);
    if (port.face && !featureIds.has(port.face.featureId)) fail('Port face refers to a missing feature.');
  }
}
function assembly(doc: AssemblyDocument): void {
  json(doc.metadata);
  doc.managedDependencies?.forEach(validateManagedReference);
  const versions = new Set<string>(), definitions = new Map<string, string>();
  for (const p of doc.parts) {
    part(p);
    if (definitions.has(p.id) && definitions.get(p.id) !== p.definitionId) fail('A document identity cannot change its part definition identity.');
    definitions.set(p.id, p.definitionId);
    const key = JSON.stringify([p.id, p.versionId]);
    if (versions.has(key)) fail('Duplicate pinned part version.'); versions.add(key);
  }
  const instanceIds = unique(doc.instances), placed = new Map<string, PartDocument>();
  for (const i of doc.instances) {
    json(i.metadata);
    if (i.reference.managed) validateManagedReference(i.reference.managed);
    const resolved = resolvePart(doc, i.reference);
    if (!resolved.body) fail('Assembly instance references an empty part.');
    placed.set(i.id, resolved);
  }
  unique(doc.mates);
  for (const mate of doc.mates) {
    json(mate.metadata);
    if (mate.ends[0].instanceId === mate.ends[1].instanceId) fail('A mate joins two different instances.');
    for (const end of mate.ends) {
      const target = placed.get(end.instanceId);
      if (!target) fail('Mate refers to a missing instance.');
      if (end.portId !== null && !target!.ports.some(port => port.id === end.portId)) fail('Mate refers to a missing port.');
    }
    for (const range of [mate.limits?.translationMm, mate.limits?.rotationRad]) {
      if (range && range[0] > range[1]) fail('Mate limits must be [minimum, maximum].');
    }
  }
  unique(doc.relationships);
  for (const r of doc.relationships) {
    json(r.metadata);
    if (r.instanceIds.some(id => !instanceIds.has(id))) fail('Unsupported or dangling assembly relationship.');
  }
}
export function validateDocument(value: unknown): asserts value is CadDocument {
  const kind = object(value).kind;
  if (kind !== 'part' && kind !== 'assembly') fail('Unsupported document kind.');
  assertShape(kind === 'part' ? 'PartDocument' : 'AssemblyDocument', value);
  if (kind === 'part') part(value as PartDocument); else assembly(value as AssemblyDocument);
}
/** Read a current or version 1 document file into a detached, validated current one. */
export function openDocument(value: unknown): DocumentFile {
  const input = object(value);
  if (input.format !== 'mechaflow-cad.document' || !['1.0', DOCUMENT_SCHEMA_VERSION].includes(input.schema_version as string)) {
    fail('Open a native version 1 or 2 .mfpart.json or .mfassembly.json document.');
  }
  // Validate everything before returning a detached candidate; caller installation remains atomic.
  json(input);
  const file = upgradeDocumentFile(input);
  validateDocument(file.document);
  assertShape('DocumentFile', file);
  return structuredClone(file) as unknown as DocumentFile;
}
export function saveDocument(document: CadDocument, original?: DocumentFile): DocumentFile {
  if (original && original.document.id !== document.id) fail('Cannot reuse another document envelope.');
  return openDocument({ ...(original ? structuredClone(original) : {}), format: 'mechaflow-cad.document', schema_version: DOCUMENT_SCHEMA_VERSION, document, metadata: original?.metadata ?? {}, extensions: original?.extensions ?? {} });
}
export function parseDocument(text: string): DocumentFile {
  if (new TextEncoder().encode(text).length > 10 * 1024 * 1024) fail('Native document exceeds 10 MB.');
  return openDocument(JSON.parse(text));
}
/** Edit a detached candidate and validate it before anyone can see it. */
export function editDocument<T extends CadDocument>(document: T, update: (draft: T) => void): T {
  const draft = structuredClone(document); update(draft); validateDocument(draft); return draft;
}
