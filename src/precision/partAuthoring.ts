import { editDocument } from './documentFile';
import { identity, isModifier, type ModifierFeature, type PartDocument, type PartFeature, type SketchFeature } from './documents';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';

/* Part authoring commands. Each returns a validated, detached copy of the part;
 * saving and versioning are separate. */

export const sketchesOf = (part: PartDocument): SketchFeature[] =>
  part.features.filter((feature): feature is SketchFeature => feature.kind === 'sketch');

/** The sketch the solid is extruded from: the first one. */
export const sketchOf = (part: PartDocument): SketchFeature | undefined => sketchesOf(part)[0];

/** A sketch no feature has been built from yet, waiting for an extrude or a cut. */
export function openSketch(part: PartDocument): SketchFeature | undefined {
  const used = new Set(part.features.flatMap(feature => feature.kind === 'extrude' || feature.kind === 'cut' ? [feature.sketchId] : []));
  return sketchesOf(part).find(sketch => !used.has(sketch.id));
}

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
    closedProfile(profileOf(sketchIn(draft, sketchId)));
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

const modifierNames: Record<ModifierFeature['kind'], string> = { cut: 'Cut', hole: 'Hole', fillet: 'Fillet', chamfer: 'Chamfer' };

/** "Hole 2": numbered past the highest one so far, so a removed name is not reused. */
export function featureName(part: PartDocument, kind: ModifierFeature['kind']): string {
  const label = modifierNames[kind];
  const used = part.features.map(feature => Number(new RegExp(`^${label} (\\d+)$`).exec(feature.name)?.[1] ?? 0));
  return `${label} ${Math.max(0, ...used) + 1}`;
}

/** Append a feature that changes the solid, or replace the one with the same identity. */
export function putModifier(part: PartDocument, feature: ModifierFeature): PartDocument {
  return editDocument(part, draft => {
    const next = structuredClone(feature) as PartFeature;
    if (draft.features.some(item => item.id === feature.id)) draft.features = draft.features.map(item => item.id === feature.id ? next : item);
    else draft.features.push(next);
  });
}

/** Take a modifier out again, with the sketch only it used. Refused while a later
 * feature stands on one of its faces. */
export function removeModifier(part: PartDocument, featureId: string): PartDocument {
  const feature = part.features.find(item => item.id === featureId);
  if (!feature || !isModifier(feature)) throw Error('Choose a cut, hole, fillet or chamfer to remove.');
  const dependent = part.features.find(item => (item.kind === 'hole' && item.face.featureId === featureId)
    || ((item.kind === 'fillet' || item.kind === 'chamfer') && item.edges.some(edge => edge.faces.some(face => face.featureId === featureId))));
  if (dependent) throw Error(`Remove ${dependent.name} first: it is built on ${feature.name}.`);
  return editDocument(part, draft => {
    const sketchId = feature.kind === 'cut' ? feature.sketchId : null;
    draft.features = draft.features.filter(item => item.id !== featureId && item.id !== sketchId);
  });
}

/** Drop a sketch that nothing has been built from. */
export function removeSketch(part: PartDocument, sketchId: string): PartDocument {
  if (part.features.some(feature => (feature.kind === 'extrude' || feature.kind === 'cut') && feature.sketchId === sketchId)) {
    throw Error('A feature is built on this sketch.');
  }
  return editDocument(part, draft => { draft.features = draft.features.filter(feature => feature.id !== sketchId); });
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
    // A sketch is shown until a feature is built from it.
    sketch: (id: string): boolean => typeof sketches[id] === 'boolean' ? sketches[id] as boolean : openSketch(part)?.id === id,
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
