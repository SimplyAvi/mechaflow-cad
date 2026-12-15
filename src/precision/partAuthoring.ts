import { editDocument } from './documentFile';
import { identity, type PartDocument, type SketchFeature } from './documents';
import { closedProfile } from './profile';

/* Part authoring commands. Each returns a validated, detached copy of the part;
 * saving and versioning are separate. */

export const sketchOf = (part: PartDocument): SketchFeature | undefined =>
  part.features.find((feature): feature is SketchFeature => feature.kind === 'sketch');

export const extrusionOf = (part: PartDocument) =>
  part.features.find((feature): feature is Extract<PartDocument['features'][number], { kind: 'extrude' }> => feature.kind === 'extrude');

function sketchIn(part: PartDocument, sketchId: string): SketchFeature {
  const feature = part.features.find(item => item.id === sketchId);
  if (feature?.kind !== 'sketch') throw Error('Choose an existing sketch feature.');
  return feature;
}

export function addSketch(part: PartDocument, sketch: SketchFeature): PartDocument {
  return editDocument(part, draft => { draft.features.push(structuredClone(sketch)); });
}

/** Update an existing sketch in place, so the features that depend on it follow. */
export function replaceSketch(part: PartDocument, sketch: SketchFeature): PartDocument {
  return editDocument(part, draft => {
    sketchIn(draft, sketch.id);
    draft.features = draft.features.map(feature => feature.id === sketch.id ? structuredClone(sketch) : feature);
  });
}

export function extrudeSketch(part: PartDocument, sketchId: string, depthMm: number): PartDocument {
  return editDocument(part, draft => {
    if (draft.body) throw Error('This part already has a solid. Additional unions and cuts are not supported.');
    closedProfile(sketchIn(draft, sketchId));
    const featureId = identity();
    draft.features.push({ id: featureId, kind: 'extrude', name: 'Extrude', sketchId, depthMm, metadata: {} });
    draft.body = { id: identity(), featureId, color: '#356caa' };
  });
}

export function setExtrusionDepth(part: PartDocument, featureId: string, depthMm: number): PartDocument {
  return editDocument(part, draft => {
    const feature = draft.features.find(item => item.id === featureId);
    if (feature?.kind !== 'extrude') throw Error('Choose an existing extrusion feature.');
    feature.depthMm = depthMm;
  });
}

export function addDistanceDimension(part: PartDocument, sketchId: string, start: string, end: string): PartDocument {
  return editDocument(part, draft => {
    const sketch = sketchIn(draft, sketchId);
    const a = sketch.points.find(point => point.id === start), b = sketch.points.find(point => point.id === end);
    if (!a || !b || start === end) throw Error('Choose two distinct sketch points.');
    sketch.dimensions.push({ id: identity(), kind: 'distance', start, end, valueMm: Math.hypot(b.uv[0] - a.uv[0], b.uv[1] - a.uv[1]) });
  });
}

/** Uniform profile resize, NOT a constraint solver. The dimension's start point
 * stays put, every point scales about it and measured distances are refreshed.
 * Extrusion depth does not change. */
export function scaleProfileToDimension(part: PartDocument, sketchId: string, dimensionId: string, valueMm: number): PartDocument {
  return editDocument(part, draft => {
    const sketch = sketchIn(draft, sketchId);
    const dimension = sketch.dimensions.find(item => item.id === dimensionId);
    if (!dimension) throw Error('Choose an existing sketch dimension.');
    if (!Number.isFinite(valueMm) || valueMm <= 0 || valueMm > 100000) throw Error('Dimension must be greater than zero and at most 100,000 mm.');
    const anchor = sketch.points.find(point => point.id === dimension.start)?.uv;
    if (!anchor) throw Error('Dimension has a missing endpoint.');
    const scale = valueMm / dimension.valueMm;
    for (const point of sketch.points) point.uv = [anchor[0] + (point.uv[0] - anchor[0]) * scale, anchor[1] + (point.uv[1] - anchor[1]) * scale];
    for (const measured of sketch.dimensions) {
      const a = sketch.points.find(point => point.id === measured.start), b = sketch.points.find(point => point.id === measured.end);
      if (!a || !b) throw Error('Dimension has a missing endpoint.');
      measured.valueMm = Math.hypot(b.uv[0] - a.uv[0], b.uv[1] - a.uv[1]);
    }
    dimension.valueMm = valueMm; // keep the entered value exactly
  });
}

/* Show/hide choices are saved with the part, beside its geometry and never in it. */

export type VisibilityTarget = { kind: 'body' } | { kind: 'planes' } | { kind: 'sketch'; id: string };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function partVisibility(part: PartDocument) {
  const value = record(part.metadata.precision_view), sketches = record(value.sketches);
  return {
    body: value.body !== false,
    planes: value.planes === true,
    // A sketch is shown until a solid is built from it.
    sketch: (id: string): boolean => typeof sketches[id] === 'boolean' ? sketches[id] as boolean : !part.body,
  };
}

export function setPartVisibility(part: PartDocument, target: VisibilityTarget, visible: boolean): PartDocument {
  return editDocument(part, draft => {
    const value = record(draft.metadata.precision_view);
    if (target.kind === 'sketch') {
      sketchIn(draft, target.id);
      draft.metadata.precision_view = { ...value, sketches: { ...record(value.sketches), [target.id]: visible } };
    } else draft.metadata.precision_view = { ...value, [target.kind]: visible };
  });
}
