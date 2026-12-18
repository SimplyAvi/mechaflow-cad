import { editDocument } from './documentFile';
import { identity, isModifier, isSwept, sketchUsedBy, type ModifierFeature, type PartDocument, type PartFeature, type SketchFeature, type SweptFeature } from './documents';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';

/* Part authoring commands. Each returns a validated, detached copy of the part;
 * saving and versioning are separate. */

export const sketchesOf = (part: PartDocument): SketchFeature[] =>
  part.features.filter((feature): feature is SketchFeature => feature.kind === 'sketch');

/** The part's first sketch, which its solid starts from. */
export const sketchOf = (part: PartDocument): SketchFeature | undefined => sketchesOf(part)[0];

/** A sketch no feature has been built from yet, waiting for an extrude, a revolve or a cut. */
export function openSketch(part: PartDocument): SketchFeature | undefined {
  const used = new Set(part.features.map(sketchUsedBy));
  return sketchesOf(part).find(sketch => !used.has(sketch.id));
}

/** The first extrusion. */
export const extrusionOf = (part: PartDocument) =>
  part.features.find((feature): feature is Extract<PartDocument['features'][number], { kind: 'extrude' }> => feature.kind === 'extrude');

/** The feature that makes the solid from a sketch: what cuts, holes and blends change, and
 * later bosses add to. Undefined for a part with no solid or an imported one. */
export const modeledBase = (part: PartDocument): SweptFeature | undefined =>
  part.features.find((feature): feature is SweptFeature => feature.id === part.body?.featureId && isSwept(feature));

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

/** Add an extrude or a revolve, or replace the one with the same identity. The first makes the
 * solid, and each later one adds to it. */
export function putBoss(part: PartDocument, feature: SweptFeature): PartDocument {
  return editDocument(part, draft => {
    const at = draft.features.findIndex(item => item.id === feature.id);
    if (at >= 0) {
      draft.features[at] = structuredClone(feature);
      return;
    }
    if (draft.body && !modeledBase(draft)) throw Error('An imported solid cannot be added to.');
    const source = sketchIn(draft, feature.sketchId);
    const user = draft.features.find(item => sketchUsedBy(item) === source.id);
    if (user) throw Error(`${source.name} is already used by ${user.name}.`);
    closedProfile(profileOf(source));
    draft.features.push(structuredClone(feature));
    draft.body ??= { id: identity(), featureId: feature.id, color: '#356caa' };
  });
}

export const extrudeSketch = (part: PartDocument, sketchId: string, depthMm: number): PartDocument =>
  putBoss(part, { id: identity(), kind: 'extrude', name: featureName(part, 'extrude'), sketchId, depthMm, metadata: {} });

export const revolveSketch = (part: PartDocument, sketchId: string, axisId: string, angleDeg: number): PartDocument =>
  putBoss(part, { id: identity(), kind: 'revolve', name: featureName(part, 'revolve'), sketchId, axisId, angleDeg, metadata: {} });

export function setExtrusionDepth(part: PartDocument, featureId: string, depthMm: number): PartDocument {
  return editDocument(part, draft => {
    const feature = draft.features.find(item => item.id === featureId);
    if (feature?.kind !== 'extrude') throw Error('Choose an existing extrusion feature.');
    feature.depthMm = depthMm;
  });
}

const featureNames: Record<ModifierFeature['kind'] | SweptFeature['kind'], string> = { extrude: 'Extrude', revolve: 'Revolve', cut: 'Cut', hole: 'Hole', fillet: 'Fillet', chamfer: 'Chamfer' };

/** "Hole 2": numbered past the highest one so far, so a removed name is not reused. The
 * first extrusion is plain "Extrude". */
export function featureName(part: PartDocument, kind: keyof typeof featureNames): string {
  const label = featureNames[kind];
  const used = part.features.map(feature => feature.name === 'Extrude' && kind === 'extrude' ? 1
    : Number(new RegExp(`^${label} (\\d+)$`).exec(feature.name)?.[1] ?? 0));
  const next = Math.max(0, ...used) + 1;
  return kind === 'extrude' && next === 1 ? label : `${label} ${next}`;
}

/** Append a feature that changes the solid, or replace the one with the same identity. */
export function putModifier(part: PartDocument, feature: ModifierFeature): PartDocument {
  return editDocument(part, draft => {
    const next = structuredClone(feature) as PartFeature;
    if (draft.features.some(item => item.id === feature.id)) draft.features = draft.features.map(item => item.id === feature.id ? next : item);
    else draft.features.push(next);
  });
}

/** Whether a feature can be taken out on its own: everything but the sketches and the first solid. */
export const isRemovable = (part: PartDocument, feature: PartFeature): boolean =>
  isModifier(feature) || (isSwept(feature) && feature.id !== part.body?.featureId);

/** Take a feature out again, with the sketch only it used. Refused while a later one
 * stands on one of its faces. */
export function removeFeature(part: PartDocument, featureId: string): PartDocument {
  const feature = part.features.find(item => item.id === featureId);
  if (!feature || !isRemovable(part, feature)) throw Error('Choose a cut, hole, fillet, chamfer or added boss to remove.');
  const stands = (item: PartFeature) => (item.kind === 'sketch' && item.face?.featureId === featureId)
    || (item.kind === 'hole' && item.face.featureId === featureId)
    || ((item.kind === 'fillet' || item.kind === 'chamfer') && item.edges.some(edge => edge.faces.some(face => face.featureId === featureId)));
  const dependent = part.features.find(stands);
  if (dependent) {
    // A sketch is named by what was made from it, which is what can be removed.
    const made = part.features.find(item => sketchUsedBy(item) === dependent.id);
    throw Error(`Remove ${(made ?? dependent).name} first: it is built on ${feature.name}.`);
  }
  return editDocument(part, draft => {
    const sketchId = sketchUsedBy(feature);
    draft.features = draft.features.filter(item => item.id !== featureId && item.id !== sketchId);
  });
}

/** Drop a sketch that nothing has been built from. */
export function removeSketch(part: PartDocument, sketchId: string): PartDocument {
  if (part.features.some(feature => sketchUsedBy(feature) === sketchId)) {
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
