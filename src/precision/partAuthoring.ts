import type { KernelEvaluation } from '../kernel/types';
import { editDocument } from './documentFile';
import { materialOptions } from './massProperties';
import { ORIGIN, featureRefs, identity, isModifier, isBoss, newPart, sketchesUsedBy, type ModifierFeature, type PartDocument, type PartFeature, type PatternLayout, type PlaneFeature, type FastenerReference, type FittingReference, type PinReference, type ScrewReference, type SketchFeature, type BossFeature, type LoftFeature } from './documents';
import { newFitting } from '../library/fittingStandards';
import { referenceName } from '../library/standards';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';

/* Part authoring commands. Each returns a validated, detached copy of the part;
 * saving and versioning are separate. */

export const sketchesOf = (part: PartDocument): SketchFeature[] =>
  part.features.filter((feature): feature is SketchFeature => feature.kind === 'sketch');

/** The part's first sketch, which its solid starts from. */
export const sketchOf = (part: PartDocument): SketchFeature | undefined => sketchesOf(part)[0];

/** The sketches nothing has been built from yet, in the order they were drawn. */
export function waitingSketches(part: PartDocument): SketchFeature[] {
  // A sketch a plane goes through has done its job too.
  const used = new Set(part.features.flatMap(featureRefs));
  return sketchesOf(part).filter(sketch => !used.has(sketch.id));
}

/** The newest waiting sketch: the one an extrude, a revolve or a cut takes when none is selected. */
export const openSketch = (part: PartDocument): SketchFeature | undefined => waitingSketches(part).at(-1);

/** The sketches a loft can blend through: those no other feature is built from. */
export function profileChoices(part: PartDocument, loftId: string | null): SketchFeature[] {
  const taken = new Set(part.features.flatMap(feature => feature.id === loftId ? [] : sketchesUsedBy(feature)));
  return sketchesOf(part).filter(sketch => !taken.has(sketch.id));
}

/** The first extrusion. */
export const extrusionOf = (part: PartDocument) =>
  part.features.find((feature): feature is Extract<PartDocument['features'][number], { kind: 'extrude' }> => feature.kind === 'extrude');

/** The feature that makes the solid from a sketch: what cuts, holes and blends change, and
 * later bosses add to. Undefined for a part with no solid or an imported one. */
export const modeledBase = (part: PartDocument): BossFeature | undefined =>
  part.features.find((feature): feature is BossFeature => feature.id === part.body?.featureId && isBoss(feature));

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

/** A loft can take a sketch drawn after it was made, as a section added to it is. Its history
 * then needs that sketch, and the planes it is drawn on, moved up to come before the loft. */
function bringForward(part: PartDocument, loft: LoftFeature): void {
  const place = (id: string) => part.features.findIndex(item => item.id === id);
  const at = place(loft.id);
  const later = new Set<string>();
  const need = (id: string, profile: PartFeature) => {
    const feature = part.features[place(id)];
    // Datum planes are no feature, and whatever comes first already is in order.
    if (!feature || (place(id) < at && id !== loft.id)) return;
    if (feature.kind !== 'sketch' && feature.kind !== 'plane') {
      throw Error(`${profile.name} is built on ${feature.name}, which does not come before ${loft.name}, so the loft cannot blend through it.`);
    }
    later.add(id);
    featureRefs(feature).forEach(ref => need(ref, profile));
  };
  loft.sketchIds.forEach(id => need(id, sketchIn(part, id)));
  if (!later.size) return;
  const moved = part.features.filter(item => later.has(item.id));
  const rest = part.features.filter(item => !later.has(item.id));
  rest.splice(rest.findIndex(item => item.id === loft.id), 0, ...moved);
  part.features = rest;
}

/** Add an extrude, a revolve or a loft, or replace the one with the same identity. The first makes
 * the solid, and each later one adds to it. */
export function putBoss(part: PartDocument, feature: BossFeature): PartDocument {
  return editDocument(part, draft => {
    const at = draft.features.findIndex(item => item.id === feature.id);
    if (at < 0) {
      const fastener = draft.features.find(item => item.kind === 'fastener');
      if (fastener) throw Error(`A standard ${fastener.standard.component} cannot be added to.`);
      if (draft.body && !modeledBase(draft)) throw Error('An imported solid cannot be added to.');
    }
    for (const sketchId of sketchesUsedBy(feature)) {
      const source = sketchIn(draft, sketchId);
      const user = draft.features.find(item => item.id !== feature.id && sketchesUsedBy(item).includes(source.id));
      if (user) throw Error(`${source.name} is already used by ${user.name}.`);
      closedProfile(profileOf(source));
    }
    if (at >= 0) draft.features[at] = structuredClone(feature);
    else {
      draft.features.push(structuredClone(feature));
      draft.body ??= { id: identity(), featureId: feature.id, color: '#356caa' };
    }
    if (feature.kind === 'loft') bringForward(draft, feature);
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

type AuthoredKind = ModifierFeature['kind'] | BossFeature['kind'] | 'plane' | 'fastener';
const kindNames: Record<AuthoredKind, string> = { extrude: 'Extrude', revolve: 'Revolve', loft: 'Loft', cut: 'Cut', hole: 'Hole', fillet: 'Fillet', chamfer: 'Chamfer', plane: 'Plane', thread: 'Thread', pattern: 'Pattern', fastener: 'Screw', keyway: 'Keyway', 'ring-groove': 'Ring groove', 'seal-groove': 'Seal groove', 'bearing-seat': 'Bearing seat', 'coupling-seat': 'Shaft end' };
export const patternNames: Record<PatternLayout['kind'], string> = { linear: 'Linear pattern', circular: 'Circular pattern', mirror: 'Mirror' };

/** "Hole 2": numbered past the highest one so far, so a removed name is not reused. The
 * first extrusion is plain "Extrude". */
export function featureName(part: PartDocument, kind: AuthoredKind | PatternLayout['kind']): string {
  const label = kind === 'linear' || kind === 'circular' || kind === 'mirror' ? patternNames[kind] : kindNames[kind];
  const used = part.features.map(feature => feature.name === 'Extrude' && kind === 'extrude' ? 1
    : Number(new RegExp(`^${label} (\\d+)$`).exec(feature.name)?.[1] ?? 0));
  const next = Math.max(0, ...used) + 1;
  return kind === 'extrude' && next === 1 ? label : `${label} ${next}`;
}

/** The screw the New screw command starts with, the pin New pin does and the part New fitting does. Its feature panel opens to change it. */
export const firstScrew: ScrewReference = { component: 'screw', type: 'socket-head', thread: 'M5x0.8', lengthMm: 16, grade: '8.8' };
export const firstPin: PinReference = { component: 'pin', type: 'dowel-hardened', diameterMm: 6, lengthMm: 20, grade: 'hardened' };
export const firstFitting: FittingReference = newFitting('insert');

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A standard part modeled as a part of its own: one feature, sized by its standard. */
export function newFastenerPart(standard: FastenerReference): PartDocument {
  const name = capitalized(referenceName(standard)), featureId = identity();
  return editDocument(newPart(name), draft => {
    draft.features = [{ id: featureId, kind: 'fastener', name, standard: { ...standard }, metadata: {} }];
    draft.body = { id: identity(), featureId, color: '#8a9099' };
  });
}

/** An ordinary part to put keyways and ring grooves in: a 20 mm steel shaft 100 mm long, lying along X.
 * Its diameter is a sketch dimension and its length an extrusion, both changed like any other. */
export function newShaftPart(name: string): PartDocument {
  const steel = materialOptions.find(item => item.materialId === 'mat-low-carbon-steel')!;
  return editDocument(newPart(name), draft => {
    const plane = draft.datumPlanes.find(item => item.plane === 'YZ')!.id;
    const sketchId = identity(), circleId = identity(), centerId = identity(), featureId = identity();
    draft.material = { materialId: steel.materialId, name: steel.name };
    draft.features = [
      { id: sketchId, kind: 'sketch', name: 'Sketch', planeId: plane, points: [{ id: centerId, uv: [0, 0] }], entities: [{ id: circleId, kind: 'circle', center: centerId, radius: 10 }],
        dimensions: [{ id: identity(), kind: 'diameter', entityId: circleId, valueMm: 20 }],
        // Held on the origin, so changing the diameter leaves the axis where it is.
        constraints: [{ id: identity(), kind: 'coincident', refs: [centerId, ORIGIN] }], metadata: {} },
      { id: featureId, kind: 'extrude', name: 'Extrude', sketchId, depthMm: 100, metadata: {} },
    ];
    draft.body = { id: identity(), featureId, color: '#8a9099' };
  });
}

/** Append a feature, or replace the one with the same identity, keeping its place in the history. */
export function putModifier(part: PartDocument, feature: ModifierFeature | PlaneFeature | Extract<PartFeature, { kind: 'fastener' }>): PartDocument {
  return editDocument(part, draft => {
    const next = structuredClone(feature) as PartFeature;
    // A screw or pin modeled as its own part is named for its size until the designer names it.
    if (next.kind === 'fastener' && draft.features.some(item => item.id === next.id && item.name === draft.name)) draft.name = next.name;
    if (draft.features.some(item => item.id === feature.id)) draft.features = draft.features.map(item => item.id === feature.id ? next : item);
    else draft.features.push(next);
  });
}

/** A feature placed at a point of a flat face, which edges can hold there: a hole, or a bearing's bore. */
export type PlacedFeature = Extract<PartFeature, { kind: 'hole' }> | Extract<PartFeature, { seat: 'bore' }>;
export const isPlaced = (feature: PartFeature): feature is PlacedFeature => feature.kind === 'hole' || (feature.kind === 'bearing-seat' && feature.seat === 'bore');

/** The part with each hole that an edge holds recorded where the kernel built it, so whatever
 * reads its position finds the hole there. The part itself when they already agree, to what a
 * length field can show. */
export function settleHoles(part: PartDocument, holes: KernelEvaluation['holes']): PartDocument {
  const moved = (feature: PartFeature) => isPlaced(feature) && Boolean(holes[feature.id]?.some((value, i) => Math.abs(value - feature.at[i]) > 1e-4));
  if (!part.features.some(moved)) return part;
  return editDocument(part, draft => {
    for (const feature of draft.features) if (isPlaced(feature) && moved(feature)) feature.at = [...holes[feature.id]];
  });
}

/** The first feature built on this one: on one of its faces, on the plane, or copying it. */
export const dependentOf = (part: PartDocument, featureId: string): PartFeature | undefined =>
  part.features.find(item => item.id !== featureId && featureRefs(item).includes(featureId));

/** Whether a feature can be taken out on its own: everything but the sketches and the first solid. */
export const isRemovable = (part: PartDocument, feature: PartFeature): boolean =>
  isModifier(feature) || feature.kind === 'plane' || (isBoss(feature) && feature.id !== part.body?.featureId);

/** Take a feature out again, with the sketches only it used. Refused while a later one is built on it. */
export function removeFeature(part: PartDocument, featureId: string): PartDocument {
  const feature = part.features.find(item => item.id === featureId);
  if (!feature || !isRemovable(part, feature)) throw Error('Choose a cut, hole, pattern, thread, groove, blend, plane or added boss to remove.');
  const dependent = dependentOf(part, featureId);
  if (dependent) {
    // A sketch is named by what was made from it, which is what can be removed.
    const made = dependent.kind === 'sketch' ? part.features.find(item => sketchesUsedBy(item).includes(dependent.id)) : undefined;
    throw Error(`Remove ${(made ?? dependent).name} first: it is built on ${feature.name}.`);
  }
  return editDocument(part, draft => {
    const rest = draft.features.filter(item => item.id !== featureId);
    // A sketch a plane goes through stays for the plane.
    const needed = new Set(rest.flatMap(featureRefs));
    const gone = new Set(sketchesUsedBy(feature).filter(id => !needed.has(id)));
    draft.features = rest.filter(item => !gone.has(item.id));
  });
}

/** Drop a sketch that nothing has been built from. */
export function removeSketch(part: PartDocument, sketchId: string): PartDocument {
  if (dependentOf(part, sketchId)) {
    throw Error('A feature is built on this sketch.');
  }
  return editDocument(part, draft => { draft.features = draft.features.filter(feature => feature.id !== sketchId); });
}

/* Show/hide choices are saved with the part, beside its geometry and never in it. */

export type VisibilityTarget = { kind: 'body' } | { kind: 'planes' } | { kind: 'sketch' | 'plane'; id: string };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function partVisibility(part: PartDocument) {
  const value = record(part.metadata.precision_view), sketches = record(value.sketches), planes = record(value.planeFeatures);
  return {
    body: value.body !== false,
    planes: value.planes === true,
    // A sketch is shown until a feature is built from it.
    sketch: (id: string): boolean => typeof sketches[id] === 'boolean' ? sketches[id] as boolean : waitingSketches(part).some(item => item.id === id),
    // A plane is shown until something is drawn on it.
    plane: (id: string): boolean => typeof planes[id] === 'boolean' ? planes[id] as boolean : !part.features.some(feature => feature.kind === 'sketch' && feature.planeId === id),
  };
}

export function setPartVisibility(part: PartDocument, target: VisibilityTarget, visible: boolean): PartDocument {
  return editDocument(part, draft => {
    const value = record(draft.metadata.precision_view);
    if (target.kind === 'sketch') {
      sketchIn(draft, target.id);
      draft.metadata.precision_view = { ...value, sketches: { ...record(value.sketches), [target.id]: visible } };
    } else if (target.kind === 'plane') {
      draft.metadata.precision_view = { ...value, planeFeatures: { ...record(value.planeFeatures), [target.id]: visible } };
    } else draft.metadata.precision_view = { ...value, [target.kind]: visible };
  });
}
