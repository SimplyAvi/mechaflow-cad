/* From stand-in to part. A part started from a stand-in begins as its outline, linked to it: a link's
 * length stays the part's length, whatever else the user does to the part. */
import { Matrix4 } from 'three';
import { carryMarks } from '../measure/share';
import { editDocument } from '../precision/documentFile';
import {
  canonicalJson, identity, insertPart, newPart, referenceTo, sameReference, type AssemblyDocument, type PartDocument, type SketchFeature,
} from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import { matrixPose } from '../precision/mates';
import { followPart } from '../precision/nodeParts';
import { extrudeSketch } from '../precision/partAuthoring';
import { pruneWiring } from '../precision/wiring';
import { isLink, layoutOf, linkLengthMm, standInFrame, standInOf, type Box as BoxStandIn, type Link } from './geometry';
import { bodyOf, MOUNT, settleLayout, type Mount } from './mounts';

/** Stand-ins are taken to be printed in PLA until a part says otherwise. */
export const STAND_IN_MATERIAL = materialOptions.find(item => item.materialId === 'mat-pla-generic')!;

/** Kept in a part's metadata: which stand-in it was started from, the length its outline was last
 * fitted to, and the sketch points at its far end. */
export const LAYOUT_LINK = 'layoutLink';
export interface LinkRecord { standInId: string; lengthMm: number; farPointIds: string[]; dimensionId: string }
export function linkRecordOf(part: PartDocument): LinkRecord | null {
  const record = part.metadata[LAYOUT_LINK] as Partial<LinkRecord> | undefined;
  return record && typeof record.standInId === 'string' && typeof record.lengthMm === 'number'
    && Array.isArray(record.farPointIds) && typeof record.dimensionId === 'string' ? record as LinkRecord : null;
}

/** A rectangle from (u0, v0) to (u1, v1) with its width and height dimensioned. */
function rectangle(planeId: string, [u0, v0]: [number, number], [u1, v1]: [number, number]): SketchFeature {
  const points = ([[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as [number, number][]).map(uv => ({ id: identity(), uv }));
  const entities = points.map((point, i) => ({ id: identity(), kind: 'line' as const, start: point.id, end: points[(i + 1) % 4]!.id }));
  return {
    id: identity(), kind: 'sketch', name: 'Outline', planeId, points, entities,
    dimensions: [
      { id: identity(), kind: 'distance', start: points[0]!.id, end: points[1]!.id, valueMm: u1 - u0 },
      { id: identity(), kind: 'distance', start: points[1]!.id, end: points[2]!.id, valueMm: v1 - v0 },
    ],
    constraints: entities.map((entity, i) => ({ id: identity(), kind: i % 2 ? 'vertical' as const : 'horizontal' as const, refs: [entity.id] })),
    metadata: {},
  };
}

/** The part a stand-in starts: its outline extruded to its thickness. */
function seedPart(assembly: AssemblyDocument, standInId: string): PartDocument {
  const layout = layoutOf(assembly), item = standInOf(layout, standInId)!;
  const blank = newPart(item.name);
  blank.units = assembly.units;
  blank.material = { materialId: STAND_IN_MATERIAL.materialId, name: STAND_IN_MATERIAL.name };
  const plane = blank.datumPlanes.find(datum => datum.plane === 'XY')!.id;
  let sketch: SketchFeature, depthMm: number;
  if (isLink(item)) {
    const lengthMm = Math.round(linkLengthMm(layout, item) * 1000) / 1000, half = item.shape.widthMm / 2;
    sketch = rectangle(plane, [0, -half], [lengthMm, half]);
    depthMm = item.shape.thicknessMm;
    blank.metadata[LAYOUT_LINK] = {
      standInId, lengthMm, farPointIds: [sketch.points[1]!.id, sketch.points[2]!.id], dimensionId: sketch.dimensions[0]!.id,
    } satisfies LinkRecord;
  } else {
    const [x, y, z] = (item as BoxStandIn).shape.sizeMm;
    sketch = rectangle(plane, [-x / 2, -y / 2], [x / 2, y / 2]);
    depthMm = z;
  }
  return extrudeSketch(editDocument(blank, draft => { draft.features.push(sketch); }), sketch.id, depthMm);
}

/** Where a stand-in's part stands: its outline along the stand-in, its thickness centred on it. */
function bodyPose(assembly: AssemblyDocument, standInId: string): Matrix4 {
  const layout = layoutOf(assembly), item = standInOf(layout, standInId)!;
  const depth = isLink(item) ? item.shape.thicknessMm : (item as BoxStandIn).shape.sizeMm[2];
  return standInFrame(layout, item).multiply(new Matrix4().makeTranslation(0, 0, -depth / 2));
}

/** Start a part from a stand-in and place it where the stand-in is, as one change to the assembly. */
export function turnIntoPart(assembly: AssemblyDocument, standInId: string): { assembly: AssemblyDocument; part: PartDocument; instanceId: string } {
  const item = standInOf(layoutOf(assembly), standInId);
  if (!item) throw Error('That stand-in is no longer in the layout.');
  if (bodyOf(assembly, standInId)) throw Error(`${item.name} already has a part.`);
  const part = seedPart(assembly, standInId);
  const pose = bodyPose(assembly, standInId);
  const inserted = insertPart(assembly, part);
  const instance = inserted.instances[inserted.instances.length - 1]!;
  const next = editDocument({ ...inserted, revision: assembly.revision, versionId: assembly.versionId }, draft => {
    const placed = draft.instances.find(other => other.id === instance.id)!;
    const drawn = matrixPose(pose);
    Object.assign(placed, drawn);
    placed.metadata[MOUNT] = { standInId, drawn } satisfies Mount;
    standInOf(draft.layout!, standInId)!.partId = part.id;
    settleLayout(draft, assembly);
  });
  return { assembly: next, part, instanceId: instance.id };
}

/** Bring a part's outline to a link's length, moving the far end it was seeded with. The same part
 * when the length has not changed since it was fitted, or when that outline is gone. */
export function fitOutline(part: PartDocument, lengthMm: number): PartDocument {
  const record = linkRecordOf(part);
  const length = Math.round(lengthMm * 1000) / 1000;
  if (!record || record.lengthMm === length) return part;
  const by = length - record.lengthMm;
  const outline = part.features.find((feature): feature is SketchFeature => feature.kind === 'sketch'
    && record.farPointIds.every(id => feature.points.some(point => point.id === id)));
  if (!outline) return part;
  try {
    return editDocument(part, draft => {
      const sketch = draft.features.find(feature => feature.id === outline.id) as SketchFeature;
      for (const point of sketch.points) if (record.farPointIds.includes(point.id)) point.uv = [point.uv[0] + by, point.uv[1]];
      for (const dimension of sketch.dimensions) if (dimension.id === record.dimensionId && dimension.kind === 'distance') dimension.valueMm += by;
      draft.metadata[LAYOUT_LINK] = { ...record, lengthMm: length };
    });
  } catch {
    // The user has drawn on since, so that moving the end would break the sketch.
    return part;
  }
}

/** Keep every stand-in's part placed as it now is: its outline fitted to its link, and the copy the
 * assembly pins the same as the part. `latest` gives the part as it is being worked on, or null to
 * keep the pinned copy. Returns what changed. */
export function followParts(assembly: AssemblyDocument, latest: (partId: string) => PartDocument | null): { assembly: AssemblyDocument; parts: PartDocument[] } {
  const layout = layoutOf(assembly);
  let next = assembly;
  const parts: PartDocument[] = [];
  for (const item of layout.standIns) {
    const body = item.partId ? bodyOf(next, item.id) : undefined;
    if (!body || body.reference.documentId !== item.partId) continue;
    const pinned = next.parts.find(part => sameReference(referenceTo(part), body.reference))!;
    const current = latest(item.partId!);
    let part = current?.body ? current : pinned;
    if (isLink(item)) part = fitOutline(part, linkLengthMm(layout, item as Link));
    if (current && part !== current) parts.push(part);
    part = carryMarks(part, pinned);
    if (part === pinned || canonicalJson(part) === canonicalJson(pinned)) continue;
    next = editDocument(next, draft => {
      const reference = body.reference;
      draft.parts = draft.parts.filter(other => !sameReference(referenceTo(other), reference));
      draft.instances = draft.instances.map(other => sameReference(other.reference, reference) ? { ...other, reference: referenceTo(part) } : other);
      followPart(draft, part, node => sameReference(node.part!, reference));
      pruneWiring(draft);
    });
  }
  return { assembly: next, parts };
}
