/* What a feature panel holds while a feature is being defined, and the feature it describes.
 * Values are typed text in display units. No React here. */
import { edgeKey, faceKey, heldPositions, toFaceUV, unsplit, type HeldPosition } from '../kernel/references';
import type { KernelFace, KernelSolid } from '../kernel/types';
import type { AuthoringUnit } from '../types';
import { lengthFieldText, typedLength } from '../units/typedLength';
import {
  type FastenerReference, type HoleCheck, type BearingSeatCheck, type BearingSeatFeature, type BearingTurns, type EdgeReference, type FaceReference, type GroovePlacement, type HoleStandard, type KeyCheck, type KeyForm, type KeyStandard, type KeySteel, type KeywayFeature, type LoftFeature, type ModifierFeature, type PartDocument,
  type PartFeature, type PatternLayout, type PlaneBase, type PlaneFeature, type PlanePoint, type RevolveFeature, type RingCheck, type RingGrooveFeature,
  type SealGrooveFeature, type SealReference, type ShearCheck, type WorldAxis,
} from './documents';
import { cordSections, grooveProblem, metricSections, sealForSurface, type SealSurface } from '../library/seals';
import { followsStandard, holeDiameterMm, referenceName } from '../library/standards';
import { bearingSeatSize, bearingSeatSizes } from '../library/bearingSeats';
import { bearingLengthMm, keyLengthsMm, keySeat, ringMarginsMm, ringSize, ringStandardFor } from '../library/shaftStandards';
import { couplingHub, couplingSizes } from '../library/fittingStandards';
import { LOFT_PROFILES } from './documents';
import type { PlaneFrame, Vec3 } from './model';
import { cutsSeat, materialAlong, roundSurfaces, shaftFrame, surfaceRef, type RoundSurface } from './shaftSeat';
import { featureName, openSketch } from './partAuthoring';
import { partMiddle } from './partSolid';
import { checkCopies, copiesOf, edgeDirection, toolCount } from './patterns';
import { planeKeyOf } from './planes';
import { fittingThreads, threadSize } from './threads';

export type FastenerFeature = Extract<PartFeature, { kind: 'fastener' }>;
export type FeatureKind = ModifierFeature['kind'] | 'plane' | 'fastener';
export type AuthoredFeature = ModifierFeature | PlaneFeature | RevolveFeature | LoftFeature | FastenerFeature;
/** What the panel can be opened for from the solid. A pattern is opened by the layout it starts with. */
export type OpenKind = FeatureKind | PatternLayout['kind'];
/** Everything a panel can be defining. A revolve and a loft start from sketches, not from the solid. */
export type DraftKind = OpenKind | 'revolve' | 'loft';
/** What the next click in the view picks for a pattern. */
export type Aim = 'source' | 'along' | 'along2' | 'around' | 'about';

export interface PatternDraft {
  id: string | null; kind: 'pattern'; layout: PatternLayout['kind']; sources: string[]; aim: Aim;
  along: WorldAxis | EdgeReference; spacing: string; count: string;
  second: boolean; along2: WorldAxis | EdgeReference; spacing2: string; count2: string;
  around: WorldAxis | FaceReference; turns: string; angle: string;
  about: PlaneBase | null;
}
/** A seal groove being defined. A groove size left blank follows the seal's published groove. */
export interface GrooveDraft {
  id: string | null; kind: 'seal-groove'; face: FaceReference | null;
  /** A flat face, or round a shaft or bore: whichever the chosen face is. */
  on: GroovePlacement['on'];
  series: SealReference['series']; dash: string; section: string; inside: string;
  /** Whether the designer chose the ring, so a shaft or bore no longer picks one for them. */
  sized: boolean;
  u: string; v: string; shape: 'circle' | 'rectangle'; diameter: string; length: string; rectWidth: string; corner: string;
  pressure: 'internal' | 'external'; offset: string; fromFarEnd: boolean;
  depth: string; grooveWidth: string; gap: string; squeezeMin: string; squeezeMax: string;
}
export type FeatureDraft = { id: string | null } & (
  | GrooveDraft
  | { kind: 'revolve'; sketchId: string; axisId: string; angle: string }
  | { kind: 'loft'; sketchIds: string[] }
  | { kind: 'cut'; sketchId: string | null; through: boolean; depth: string; reversed: boolean | null }
  // `held` are the edges that hold the hole, and `replaced` whether the last one took the place of another;
  // `measuring` is an edge picked to, until its distance is accepted.
  | { kind: 'hole'; face: FaceReference | null; u: string; v: string; diameter: string; through: boolean; depth: string; held: HeldPosition[]; replaced: boolean; measuring: EdgeReference | null; standard: HoleStandard | null; check: HoleCheck | null }
  | { kind: 'fastener'; screw: FastenerReference }
  // A null bore takes the size nearest the shaft picked.
  | { kind: 'coupling-seat'; face: FaceReference | null; sizeMm: number; boreMm: number | null; fromFarEnd: boolean }
  | { kind: 'fillet' | 'chamfer'; edges: EdgeReference[]; size: string }
  | { kind: 'plane'; mode: 'offset' | 'points'; from: PlaneBase | null; offset: string; points: (PlanePoint | null)[] }
  | PatternDraft
  | { kind: 'thread'; face: FaceReference | null; designation: string; full: boolean; length: string; fromFarEnd: boolean }
  | { kind: 'keyway'; face: FaceReference | null; bore: boolean; keyStandard: KeyStandard; form: KeyForm; grade: KeySteel; length: string; at: string; fromFarEnd: boolean; angle: string; keyCheck: KeyCheck | null }
  | { kind: 'ring-groove'; face: FaceReference | null; bore: boolean; at: string; fromFarEnd: boolean; ringCheck: RingCheck | null }
  // A bore is placed on a flat face as a hole is; a journal is measured from an end of a shaft. The face picked says which.
  | { kind: 'bearing-seat'; seat: 'bore' | 'shaft'; face: FaceReference | null; designation: string; rotating: BearingTurns; u: string; v: string; through: boolean; depth: string; held: HeldPosition[]; replaced: boolean; measuring: EdgeReference | null; at: string; fromFarEnd: boolean; seatCheck: BearingSeatCheck | null }
);
/** A draft placed at a point of a flat face, which edges can hold there: a hole, or a bearing's bore. */
export type PlacedDraft = Extract<FeatureDraft, { kind: 'hole' | 'bearing-seat' }>;
export const isPlacedDraft = (draft: FeatureDraft | null | undefined): draft is PlacedDraft => draft?.kind === 'hole' || (draft?.kind === 'bearing-seat' && draft.seat === 'bore');
/** The fields a panel changes. */
export type DraftPatch = Partial<
  Record<'through' | 'reversed' | 'second' | 'full' | 'fromFarEnd' | 'sized', boolean>
  & Record<'depth' | 'u' | 'v' | 'diameter' | 'size' | 'axisId' | 'offset' | 'spacing' | 'count' | 'spacing2' | 'count2' | 'turns' | 'angle' | 'length' | 'designation' | 'at'
    | 'dash' | 'section' | 'inside' | 'rectWidth' | 'corner' | 'grooveWidth' | 'gap' | 'squeezeMin' | 'squeezeMax', string>
  & Pick<GrooveDraft, 'series' | 'shape' | 'pressure'>
  & { keyStandard: KeyStandard; form: KeyForm; grade: KeySteel; keyCheck: KeyCheck; ringCheck: RingCheck; rotating: BearingTurns; seatCheck: BearingSeatCheck }
  & { sketchIds: string[]; standard: HoleStandard; check: HoleCheck | null; screw: FastenerReference; sizeMm: number; boreMm: number | null; mode: 'offset' | 'points'; from: PlaneBase; points: (PlanePoint | null)[]; along: WorldAxis | EdgeReference; along2: WorldAxis | EdgeReference; around: WorldAxis | FaceReference; about: PlaneBase; sources: string[]; aim: Aim; face: FaceReference }
>;

type Verbs = { title: string; create: string; done: string };
const verbs: Record<Exclude<DraftKind, 'pattern'>, Verbs> = {
  revolve: { title: 'Revolve', create: 'Create revolve', done: 'Revolved' },
  loft: { title: 'Loft', create: 'Create loft', done: 'Lofted' },
  cut: { title: 'Cut', create: 'Create cut', done: 'Cut made' },
  hole: { title: 'Hole', create: 'Create hole', done: 'Hole made' },
  fillet: { title: 'Fillet', create: 'Create fillet', done: 'Edges filleted' },
  chamfer: { title: 'Chamfer', create: 'Create chamfer', done: 'Edges chamfered' },
  plane: { title: 'Plane', create: 'Create plane', done: 'Plane made' },
  thread: { title: 'Thread', create: 'Add thread', done: 'Thread added' },
  fastener: { title: 'Standard screw', create: 'Create screw', done: 'Screw made' },
  keyway: { title: 'Keyway', create: 'Cut keyway', done: 'Keyway cut' },
  'ring-groove': { title: 'Retaining ring groove', create: 'Cut groove', done: 'Groove cut' },
  'seal-groove': { title: 'Seal groove', create: 'Cut groove', done: 'Groove cut' },
  'bearing-seat': { title: 'Bearing seat', create: 'Cut seat', done: 'Seat cut' },
  'coupling-seat': { title: 'Coupling shaft end', create: 'Cut shaft end', done: 'Shaft end cut' },
  linear: { title: 'Linear pattern', create: 'Create pattern', done: 'Pattern made' },
  circular: { title: 'Circular pattern', create: 'Create pattern', done: 'Pattern made' },
  mirror: { title: 'Mirror', create: 'Create mirror', done: 'Mirrored' },
};
const partVerbs: Record<Exclude<FastenerReference['component'], 'screw'>, Verbs> = {
  pin: { title: 'Standard pin', create: 'Create pin', done: 'Pin made' },
  insert: { title: 'Threaded insert', create: 'Create insert', done: 'Insert made' },
  rivet: { title: 'Blind rivet', create: 'Create rivet', done: 'Rivet made' },
  spring: { title: 'Die spring', create: 'Create spring', done: 'Spring made' },
  coupling: { title: 'Shaft coupling', create: 'Create coupling', done: 'Coupling made' },
};
export const verbsFor = (draft: FeatureDraft): Verbs => draft.kind === 'fastener' && draft.screw.component !== 'screw' ? partVerbs[draft.screw.component] : verbs[draft.kind === 'pattern' ? draft.layout : draft.kind];

/** The features a pattern can copy: cuts, holes and other patterns. */
export const copyable = (feature: PartFeature): boolean => feature.kind === 'cut' || feature.kind === 'hole' || feature.kind === 'pattern';
/** The chosen features and everything a chosen pattern copies, which goes with it. */
export function copiedWith(part: PartDocument, sources: string[]): Set<string> {
  const all = new Set<string>();
  const include = (id: string) => {
    if (all.has(id)) return;
    all.add(id);
    const feature = part.features.find(item => item.id === id);
    if (feature?.kind === 'pattern') feature.sources.forEach(include);
  };
  sources.forEach(include);
  return all;
}
/** The features before the one being edited, or all of them: what a draft can be built on. */
export function earlier(part: PartDocument, featureId: string | null): PartFeature[] {
  const index = featureId ? part.features.findIndex(feature => feature.id === featureId) : -1;
  return index < 0 ? part.features : part.features.slice(0, index);
}

/** The hole with the load stated across its screw or pin, in the shape that kind of part records. */
function withCheck(standard: HoleStandard, check: HoleCheck | null): HoleStandard {
  const { check: _, ...bare } = standard;
  const strengthMpa = check && 'strengthMpa' in check ? check.strengthMpa : undefined;
  const shear = check && 'shearN' in check ? check as Partial<ShearCheck> & { shearN: number } : null, axialN = check && 'axialN' in check ? check.axialN : 0;
  if (bare.component === 'insert') return { ...bare, ...(axialN > 0 || strengthMpa !== undefined) && { check: { axialN, ...strengthMpa !== undefined && { strengthMpa } } } };
  if (bare.component === 'spring') return { ...bare, ...axialN > 0 && { check: { axialN } } };
  if (bare.component === 'rivet') return { ...bare, ...shear && shear.shearN > 0 && { check: { shearN: shear.shearN } } };
  const planes = shear?.planes ?? null;
  const stated = shear && (shear.shearN > 0 || planes !== null || strengthMpa !== undefined);
  if (bare.component === 'pin') return { ...bare, ...stated && { check: { shearN: shear.shearN, planes, ...strengthMpa !== undefined && { strengthMpa } } } };
  return { ...bare, ...shear && (shear.shearN > 0 || planes !== null) && { check: { shearN: shear.shearN, planes, through: shear.through ?? 'threads' } } };
}

function grooveDraft(feature: SealGrooveFeature | undefined, units: AuthoringUnit): GrooveDraft {
  const text = (valueMm: number | undefined) => valueMm === undefined ? '' : lengthFieldText(valueMm, units);
  const seal = feature?.seal ?? (units === 'mm' || units === 'cm' || units === 'm'
    ? { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 } as const : { series: 'as568', dash: '114' } as const);
  const face = feature?.placement.on === 'face' ? feature.placement : undefined, round = feature?.placement.on === 'round' ? feature.placement : undefined;
  const rectangle = face?.path.shape === 'rectangle' ? face.path : undefined;
  return {
    kind: 'seal-groove', id: feature?.id ?? null, face: feature?.face ?? null, on: feature?.placement.on ?? 'face',
    series: seal.series, dash: seal.series === 'as568' ? seal.dash : '114', section: String(seal.series === 'as568' ? 2.65 : seal.crossSectionMm),
    inside: text(seal.series === 'metric' ? seal.insideDiameterMm : 20), sized: Boolean(feature),
    u: text(face?.at[0] ?? 0), v: text(face?.at[1] ?? 0), shape: face?.path.shape ?? 'circle', diameter: text(face?.path.shape === 'circle' ? face.path.diameterMm : undefined),
    length: text(rectangle?.lengthMm ?? 40), rectWidth: text(rectangle?.widthMm ?? 30), corner: text(rectangle?.cornerRadiusMm ?? 6),
    pressure: face?.pressure ?? 'internal', offset: text(round?.offsetMm ?? 5), fromFarEnd: round?.fromFarEnd === true,
    depth: text(feature?.depthMm), grooveWidth: text(feature?.widthMm), gap: text(feature?.gapMm),
    squeezeMin: String(feature?.squeeze?.minPercent ?? ''), squeezeMax: String(feature?.squeeze?.maxPercent ?? ''),
  };
}

/** The seal the panel describes. */
export function draftSeal(draft: GrooveDraft, units: AuthoringUnit, original?: SealReference): SealReference {
  if (draft.series === 'as568') return { series: 'as568', dash: draft.dash };
  const offered = draft.series === 'cord' ? cordSections : metricSections;
  const wanted = Number(draft.section);
  // Changing between cord and rings keeps the nearest section the other comes in.
  const crossSectionMm = offered.reduce((best, item) => Math.abs(item - wanted) < Math.abs(best - wanted) ? item : best);
  return draft.series === 'cord' ? { series: 'cord', crossSectionMm }
    : { series: 'metric', crossSectionMm, insideDiameterMm: typedLength(draft.inside, units, original?.series === 'metric' ? original.insideDiameterMm : undefined) };
}

/** The ring that fits a shaft or bore in the groove as it is typed so far. */
export function fittingSeal(draft: GrooveDraft, units: AuthoringUnit, surface: SealSurface): SealReference {
  const typed = (value: string) => {
    const mm = typedLength(value, units);
    return value.trim() && Number.isFinite(mm) && mm >= 0 ? mm : undefined;
  };
  return sealForSurface(draftSeal(draft, units), surface, { depthMm: typed(draft.depth), gapMm: typed(draft.gap) });
}

/** The groove the panel describes, whether or not a face is chosen yet. Throws what is missing or wrong. */
export function grooveSpec(draft: GrooveDraft, units: AuthoringUnit, held?: SealGrooveFeature) {
  const length = (value: string, what: string, original?: number, allowZero = false) => {
    const result = typedLength(value, units, original);
    if (!Number.isFinite(result) || result > 100000 || result < 0 || (!allowZero && !result)) throw Error(`Enter ${what}${allowZero ? ' of zero or more' : ' greater than zero'}.`);
    return result;
  };
  const optional = <Key extends string>(key: Key, value: string, what: string, original?: number, allowZero = false) =>
    value.trim() ? { [key]: length(value, what, original, allowZero) } as Record<Key, number> : {};
  const seal = draftSeal(draft, units, held?.seal);
  if (seal.series === 'metric') length(draft.inside, 'the ring inside diameter', held?.seal.series === 'metric' ? held.seal.insideDiameterMm : undefined);
  const face = held?.placement.on === 'face' ? held.placement : undefined, round = held?.placement.on === 'round' ? held.placement : undefined;
  let placement: GroovePlacement;
  if (draft.on === 'round') {
    placement = { on: 'round', offsetMm: length(draft.offset, 'a distance from the end', round?.offsetMm, true), ...draft.fromFarEnd && { fromFarEnd: true } };
  } else {
    const at = [draft.u, draft.v].map((value, i) => typedLength(value, units, face?.at[i])) as [number, number];
    if (at.some(value => !Number.isFinite(value))) throw Error('Enter both center coordinates.');
    const rectangle = face?.path.shape === 'rectangle' ? face.path : undefined;
    placement = {
      on: 'face', at, pressure: draft.pressure,
      path: draft.shape === 'rectangle' && seal.series === 'cord' ? {
        shape: 'rectangle', lengthMm: length(draft.length, 'a length', rectangle?.lengthMm), widthMm: length(draft.rectWidth, 'a width', rectangle?.widthMm),
        cornerRadiusMm: length(draft.corner, 'a corner radius', rectangle?.cornerRadiusMm),
      } : { shape: 'circle', ...optional('diameterMm', draft.diameter, 'a groove diameter', face?.path.shape === 'circle' ? face.path.diameterMm : undefined) },
    };
  }
  const percent = <Key extends 'minPercent' | 'maxPercent'>(key: Key, value: string) => {
    if (!value.trim()) return {};
    if (!(Number(value) >= 0 && Number(value) <= 100)) throw Error('Enter the squeeze limits in percent, the least under the most.');
    return { [key]: Number(value) } as Record<Key, number>;
  };
  const squeeze: NonNullable<SealGrooveFeature['squeeze']> = { ...percent('minPercent', draft.squeezeMin), ...percent('maxPercent', draft.squeezeMax) };
  return {
    seal, placement, ...Object.keys(squeeze).length > 0 && { squeeze },
    ...optional('depthMm', draft.depth, 'a groove depth', held?.depthMm), ...optional('widthMm', draft.grooveWidth, 'a groove width', held?.widthMm),
    ...optional('gapMm', draft.gap, 'a gap', held?.gapMm, true),
  };
}
/** The bearing a new seat starts with: the one most often reached for. */
const DEFAULT_BEARING = '608';

export function draftOf(kind: OpenKind, part: PartDocument, feature: AuthoredFeature | undefined, units: AuthoringUnit, selected?: string): FeatureDraft {
  const id = feature?.id ?? null;
  const text = (valueMm: number) => lengthFieldText(valueMm, units);
  const datum = (plane: 'XY' | 'YZ'): PlaneBase => ({ kind: 'plane', planeId: part.datumPlanes.find(item => item.plane === plane)!.id });
  if (kind === 'cut') {
    const cut = feature?.kind === 'cut' ? feature : undefined;
    return { kind, id, sketchId: cut?.sketchId ?? selected ?? openSketch(part)?.id ?? null, through: cut ? cut.depthMm === null : true, depth: text(cut?.depthMm ?? 5), reversed: cut ? cut.reversed === true : null };
  }
  if (kind === 'coupling-seat') {
    const seat = feature?.kind === 'coupling-seat' ? feature : undefined;
    return { kind, id, face: seat?.face ?? null, sizeMm: seat?.standard.sizeMm ?? 19.1, boreMm: seat?.standard.boreMm ?? null, fromFarEnd: seat?.fromFarEnd === true };
  }
  if (kind === 'hole') {
    const hole = feature?.kind === 'hole' ? feature : undefined;
    const { check, ...standard } = hole?.standard ?? {};
    return {
      kind, id, through: hole ? hole.depthMm === null : true, depth: text(hole?.depthMm ?? 5), face: hole?.face ?? null, u: text(hole?.at[0] ?? 0), v: text(hole?.at[1] ?? 0), diameter: text(hole?.diameterMm ?? 5),
      standard: hole?.standard ? standard as HoleStandard : null, check: check ?? null, held: hole ? heldPositions(hole.metadata) : [], replaced: false, measuring: null,
    };
  }
  if (kind === 'fastener') {
    return { kind, id, screw: (feature as FastenerFeature).standard };
  }
  if (kind === 'seal-groove') return grooveDraft(feature?.kind === 'seal-groove' ? feature : undefined, units);
  if (kind === 'fillet' || kind === 'chamfer') {
    const blend = feature?.kind === 'fillet' || feature?.kind === 'chamfer' ? feature : undefined;
    return { kind, id, edges: blend?.edges ?? [], size: text(blend ? (blend.kind === 'fillet' ? blend.radiusMm : blend.distanceMm) : 2) };
  }
  if (kind === 'plane') {
    const definition = feature?.kind === 'plane' ? feature.definition : undefined;
    return {
      kind, id, mode: definition?.kind ?? 'offset',
      from: definition?.kind === 'offset' ? definition.from : datum('XY'),
      offset: text(definition?.kind === 'offset' ? definition.offsetMm : 10),
      points: definition?.kind === 'points' ? [...definition.points] : [null, null, null],
    };
  }
  if (kind === 'thread') {
    const thread = feature?.kind === 'thread' ? feature : undefined;
    return {
      kind, id, face: thread?.face ?? null, designation: thread?.designation ?? '', full: thread ? thread.lengthMm === null : true,
      length: text(thread?.lengthMm ?? 10), fromFarEnd: thread?.fromFarEnd === true,
    };
  }
  if (kind === 'keyway') {
    const keyway = feature?.kind === 'keyway' ? feature : undefined;
    return {
      kind, id, face: keyway?.face ?? null, bore: keyway?.bore === true, keyStandard: keyway?.standard.standard ?? (units === 'in' ? 'asme-b17.1' : 'din6885'), form: keyway?.standard.form ?? 'A',
      grade: keyway?.standard.grade ?? 'C45+C', length: keyway ? text(keyway.standard.lengthMm) : '', at: keyway ? text(keyway.atMm) : text(units === 'in' ? 3.175 : 3),
      fromFarEnd: keyway?.fromFarEnd === true, angle: String(keyway?.angleDeg ?? 0), keyCheck: keyway?.check ?? null,
    };
  }
  if (kind === 'ring-groove') {
    const groove = feature?.kind === 'ring-groove' ? feature : undefined;
    return { kind, id, face: groove?.face ?? null, bore: groove?.standard.standard === 'din472', at: groove ? text(groove.atMm) : '', fromFarEnd: groove?.fromFarEnd === true, ringCheck: groove?.check ?? null };
  }
  if (kind === 'bearing-seat') {
    const made = feature?.kind === 'bearing-seat' ? feature : undefined;
    const bore = made?.seat === 'bore' ? made : undefined, shaft = made?.seat === 'shaft' ? made : undefined;
    return {
      kind, id, seat: made?.seat ?? 'bore', face: made?.face ?? null, designation: made?.standard.designation ?? DEFAULT_BEARING, rotating: made?.rotating ?? 'shaft',
      u: text(bore?.at[0] ?? 0), v: text(bore?.at[1] ?? 0), through: bore?.depthMm === undefined, depth: text(bore?.depthMm ?? (bearingSeatSize(made?.standard.designation ?? DEFAULT_BEARING)?.widthMm ?? 7) + 3),
      held: bore ? heldPositions(bore.metadata) : [], replaced: false, measuring: null,
      at: text(shaft?.atMm ?? 0), fromFarEnd: shaft?.fromFarEnd === true, seatCheck: made?.check ?? null,
    };
  }
  const pattern = feature?.kind === 'pattern' ? feature : undefined;
  const layout = pattern?.layout;
  const linear = layout?.kind === 'linear' ? layout : undefined, circular = layout?.kind === 'circular' ? layout : undefined;
  // What is selected is copied, else the newest thing that can be.
  const sources = earlier(part, id).filter(copyable);
  const suggested = sources.find(item => item.id === selected) ?? sources.at(-1);
  return {
    kind: 'pattern', id, layout: layout?.kind ?? (kind === 'pattern' ? 'linear' : kind), aim: 'source',
    sources: pattern?.sources ?? (suggested ? [suggested.id] : []),
    along: linear?.along ?? 'x', spacing: text(linear?.spacingMm ?? 10), count: String(linear?.count ?? 3),
    second: Boolean(linear?.second), along2: linear?.second?.along ?? 'y', spacing2: text(linear?.second?.spacingMm ?? 10), count2: String(linear?.second?.count ?? 2),
    around: circular?.around ?? 'z', turns: String(circular?.count ?? 4), angle: String(circular?.angleDeg ?? 360),
    about: layout?.kind === 'mirror' ? layout.about : datum('YZ'),
  };
}

/** Whether a blind cut on a plane starts out reversed, so that it goes toward the solid: against
 * the plane's normal when the solid lies that way. A sketch on a face cuts into the part already. */
export function cutsBackward(part: PartDocument, sketch: PartFeature | undefined, frames: ReadonlyMap<string, PlaneFrame>): boolean {
  if (sketch?.kind !== 'sketch' || sketch.face || !part.body) return false;
  const frame = frames.get(planeKeyOf(sketch)), middle = partMiddle(part);
  if (!frame || !middle) return false;
  return [0, 1, 2].reduce((sum, i) => sum + (middle[i] - frame.origin[i]) * frame.n[i], 0) < -1e-6;
}

/** The diameter a hole panel holds, in millimetres. Left as the named screw filled it in, it is that screw's
 * exact size, whatever the display rounded it to. */
export function draftDiameter({ diameter, standard }: Pick<Extract<FeatureDraft, { kind: 'hole' }>, 'diameter' | 'standard'>, units: AuthoringUnit, original?: number): number {
  const wanted = standard ? holeDiameterMm(standard) : undefined;
  return typedLength(diameter, units, wanted !== undefined && diameter.trim() === lengthFieldText(wanted, units) ? wanted : original);
}

/** A typed length, in millimetres. Left as it was stored, or as a standard value is filled in, it is that
 * exact value, whatever the display rounded it to. */
const standardLength = (text: string, units: AuthoringUnit, standard: number[], original?: number) =>
  typedLength(text, units, [...original === undefined ? [] : [original], ...standard].find(value => text.trim() === lengthFieldText(value, units)));
export const draftKeyLength = ({ length, keyStandard }: Pick<Extract<FeatureDraft, { kind: 'keyway' }>, 'length' | 'keyStandard'>, units: AuthoringUnit, original?: number): number =>
  standardLength(length, units, keyLengthsMm(keyStandard), original);
export const draftGrooveAt = ({ at }: Pick<Extract<FeatureDraft, { kind: 'ring-groove' }>, 'at'>, units: AuthoringUnit, original?: number): number =>
  standardLength(at, units, ringMarginsMm, original);

/** A feature's metadata with the edges that hold its position, or without any. */
const positioned = (metadata: Record<string, unknown>, held: HeldPosition[]) => held.length
  ? { ...metadata, holePosition: held.length === 1 ? held[0] : held }
  : Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== 'holePosition'));

/** The feature a complete draft describes. Throws what is still missing. */
export function featureFrom(draft: FeatureDraft, part: PartDocument, units: AuthoringUnit, frames: ReadonlyMap<string, PlaneFrame>): AuthoredFeature {
  const existing = part.features.find((feature): feature is AuthoredFeature => feature.id === draft.id);
  const base = {
    id: draft.id ?? crypto.randomUUID(),
    name: existing?.name ?? featureName(part, draft.kind === 'pattern' ? draft.layout : draft.kind),
    metadata: existing?.metadata ?? {},
  };
  // A value left as it was shown stays the stored number, whatever the display rounded it to.
  const length = (value: string, original?: number) => typedLength(value, units, original);
  if (draft.kind === 'revolve') {
    const angleDeg = draft.angle.trim() ? Number(draft.angle) : NaN;
    if (!draft.axisId) throw Error('Choose the line to turn about.');
    if (!(angleDeg >= 1 && angleDeg <= 360)) throw Error('Enter an angle from 1 to 360 degrees.');
    return { ...base, kind: 'revolve', sketchId: draft.sketchId, axisId: draft.axisId, angleDeg };
  }
  if (draft.kind === 'loft') {
    if (draft.sketchIds.length < 2) throw Error('Choose at least two profiles.');
    if (draft.sketchIds.length > LOFT_PROFILES) throw Error(`A loft blends through at most ${LOFT_PROFILES} profiles.`);
    return { ...base, kind: 'loft', sketchIds: draft.sketchIds };
  }
  const within = (result: number, what: string) => {
    if (!Number.isFinite(result) || result <= 0 || result > 100000) throw Error(`Enter ${what} greater than zero.`);
    return result;
  };
  const positive = (value: string, what: string, original?: number) => within(length(value, original), what);
  const finite = (result: number, what: string) => {
    if (!Number.isFinite(result) || Math.abs(result) > 100000) throw Error(`Enter ${what}.`);
    return result;
  };
  const signed = (value: string, what: string, original?: number) => finite(length(value, original), what);
  if (draft.kind === 'cut') {
    const { sketchId } = draft;
    if (!sketchId) throw Error('Sketch the area to remove first.');
    const sketch = part.features.find(item => item.id === sketchId);
    const reversed = draft.reversed ?? cutsBackward(part, sketch, frames);
    return {
      ...base, kind: 'cut', sketchId, ...(reversed ? { reversed } : {}),
      depthMm: draft.through ? null : positive(draft.depth, 'a depth', existing?.kind === 'cut' && existing.depthMm !== null ? existing.depthMm : undefined),
    };
  }
  if (draft.kind === 'hole') {
    if (!draft.face) throw Error('Choose the flat face the hole starts on.');
    const held = existing?.kind === 'hole' ? existing : undefined;
    const at = [draft.u, draft.v].map((value, i) => length(value, held?.at[i])) as [number, number];
    if (at.some(value => !Number.isFinite(value))) throw Error('Enter both center coordinates.');
    const metadata = positioned(base.metadata, draft.held);
    const diameterMm = within(draftDiameter(draft, units, held?.diameterMm), 'a diameter');
    // A diameter typed by hand is its own size, and names no screw.
    const standard = draft.standard && followsStandard(diameterMm, draft.standard) ? withCheck(draft.standard, draft.check) : undefined;
    return { ...base, metadata, kind: 'hole', face: draft.face, at, diameterMm, depthMm: draft.through ? null : positive(draft.depth, 'a depth', held?.depthMm ?? undefined), ...standard && { standard } };
  }
  if (draft.kind === 'seal-groove') {
    if (!draft.face) throw Error('Choose the flat face, shaft or bore the groove goes in.');
    const spec = grooveSpec(draft, units, existing?.kind === 'seal-groove' ? existing : undefined);
    const problem = grooveProblem(spec);
    if (problem) throw Error(problem);
    return { ...base, kind: 'seal-groove', face: draft.face, ...spec };
  }
  if (draft.kind === 'fastener') {
    const name = referenceName(draft.screw);
    // Named for its size until the designer names it.
    const renamed = existing?.kind === 'fastener' && existing.name.toLowerCase() !== referenceName(existing.standard).toLowerCase();
    return { ...base, ...!renamed && { name: name.charAt(0).toUpperCase() + name.slice(1) }, kind: 'fastener', standard: draft.screw };
  }
  if ('edges' in draft) {
    if (!draft.edges.length) throw Error('Choose at least one edge.');
    return draft.kind === 'fillet'
      ? { ...base, kind: 'fillet', edges: draft.edges, radiusMm: positive(draft.size, 'a radius', existing?.kind === 'fillet' ? existing.radiusMm : undefined) }
      : { ...base, kind: 'chamfer', edges: draft.edges, distanceMm: positive(draft.size, 'a distance', existing?.kind === 'chamfer' ? existing.distanceMm : undefined) };
  }
  if (draft.kind === 'plane') {
    if (draft.mode === 'offset') {
      if (!draft.from) throw Error('Choose the plane or face to offset from.');
      const held = existing?.kind === 'plane' && existing.definition.kind === 'offset' ? existing.definition.offsetMm : undefined;
      return { ...base, kind: 'plane', definition: { kind: 'offset', from: draft.from, offsetMm: signed(draft.offset, 'an offset distance', held) } };
    }
    const [a, b, c] = draft.points;
    if (!a || !b || !c) throw Error('Choose three points for the plane to go through.');
    return { ...base, kind: 'plane', definition: { kind: 'points', points: [a, b, c] } };
  }
  if (draft.kind === 'thread') {
    if (!draft.face) throw Error('Choose the hole or shaft the thread goes on.');
    const held = existing?.kind === 'thread' ? existing : undefined;
    // A thread keeps the size it was saved with, even one this list no longer offers.
    const size = held?.designation === draft.designation ? held : threadSize(draft.designation);
    if (!size) throw Error('Choose a thread size.');
    return {
      ...base, kind: 'thread', face: draft.face, designation: draft.designation, diameterMm: size.diameterMm, pitchMm: size.pitchMm,
      lengthMm: draft.full ? null : positive(draft.length, 'a thread length', held?.lengthMm ?? undefined),
      ...(!draft.full && draft.fromFarEnd ? { fromFarEnd: true } : {}),
    };
  }
  if (draft.kind === 'coupling-seat') {
    if (!draft.face) throw Error('Click the round shaft the coupling goes on.');
    if (draft.boreMm === null) throw Error('Choose the bore this shaft goes in.');
    return { ...base, kind: 'coupling-seat', face: draft.face, standard: { component: 'coupling', sizeMm: draft.sizeMm, boreMm: draft.boreMm }, ...draft.fromFarEnd && { fromFarEnd: true } };
  }
  if (draft.kind === 'keyway' || draft.kind === 'ring-groove') {
    if (!draft.face) throw Error(draft.kind === 'keyway' ? 'Choose the shaft or bore the keyway goes in.' : 'Choose the shaft or bore the groove goes in.');
    const held = existing?.kind === draft.kind ? existing as KeywayFeature | RingGrooveFeature : undefined;
    const atMm = finite(draft.kind === 'ring-groove' ? draftGrooveAt(draft, units, held?.atMm) : length(draft.at, held?.atMm), 'a distance from the end');
    if (atMm < 0) throw Error('Enter a distance from the end of zero or more.');
    const placed = { ...base, face: draft.face, atMm, ...(draft.fromFarEnd ? { fromFarEnd: true } : {}) };
    if (draft.kind === 'ring-groove') {
      const check = draft.ringCheck;
      const stated = check && (check.axialN > 0 || check.strengthMpa !== undefined || check.abutment === 'chamfered');
      return { ...placed, kind: 'ring-groove', standard: { component: 'retaining-ring', standard: ringStandardFor(draft.bore) }, ...stated && { check } };
    }
    const angleDeg = draft.angle.trim() ? Number(draft.angle) : NaN;
    if (!(angleDeg >= -360 && angleDeg <= 360)) throw Error('Enter an angle from -360 to 360 degrees.');
    const check = draft.keyCheck;
    const stated = check && (check.torqueNm > 0 || [check.keyStrengthMpa, check.strengthMpa, check.matingStrengthMpa].some(value => value !== undefined));
    const lengthMm = within(draftKeyLength(draft, units, (held as KeywayFeature | undefined)?.standard.lengthMm), 'a key length');
    return { ...placed, kind: 'keyway', ...(draft.bore ? { bore: true as const } : {}), angleDeg, standard: { component: 'key', standard: draft.keyStandard, form: draft.form, lengthMm, grade: draft.grade }, ...stated && { check } };
  }
  if (draft.kind === 'bearing-seat') {
    if (!draft.face) throw Error('Click the flat face the bearing goes into, or the round shaft it goes onto.');
    const held = existing?.kind === 'bearing-seat' ? existing as BearingSeatFeature : undefined;
    const check = draft.seatCheck;
    const stated = check && (check.radialN > 0 || check.axialN > 0 || check.strengthMpa !== undefined);
    const common = { ...base, kind: 'bearing-seat' as const, face: draft.face, rotating: draft.rotating, standard: { component: 'bearing' as const, designation: draft.designation }, ...stated && { check } };
    if (draft.seat === 'shaft') {
      const atMm = finite(length(draft.at, held?.seat === 'shaft' ? held.atMm : undefined), 'how far the journal runs past the bearing');
      if (atMm < 0) throw Error('Enter a length past the bearing of zero or more.');
      // A journal is not placed by edges, so none that held it as a bore stay.
      return { ...common, metadata: positioned(base.metadata, []), seat: 'shaft', atMm, ...(draft.fromFarEnd ? { fromFarEnd: true } : {}) };
    }
    const bore = held?.seat === 'bore' ? held : undefined;
    const at = [draft.u, draft.v].map((value, i) => length(value, bore?.at[i])) as [number, number];
    if (at.some(value => !Number.isFinite(value))) throw Error('Enter both center coordinates.');
    return { ...common, metadata: positioned(base.metadata, draft.held), seat: 'bore', at, ...!draft.through && { depthMm: positive(draft.depth, 'a depth', bore?.depthMm) } };
  }
  if (!draft.sources.length) throw Error('Choose a cut, hole or pattern to copy.');
  const count = (value: string) => {
    const result = value.trim() ? Number(value) : NaN;
    if (!Number.isInteger(result) || result < 2 || result > 200) throw Error('Enter a whole number of copies from 2 to 200, counting the original.');
    return result;
  };
  const held = existing?.kind === 'pattern' ? existing.layout : undefined;
  const run = (along: WorldAxis | EdgeReference, spacing: string, copies: string, original?: number) => {
    const spacingMm = signed(spacing, 'a spacing', original);
    if (!spacingMm) throw Error('Enter a spacing other than zero.');
    return { along, spacingMm, count: count(copies) };
  };
  let layout: PatternLayout;
  if (draft.layout === 'mirror') {
    if (!draft.about) throw Error('Choose the plane or face to mirror about.');
    layout = { kind: 'mirror', about: draft.about };
  } else if (draft.layout === 'circular') {
    const angleDeg = draft.angle.trim() ? Number(draft.angle) : NaN;
    if (!(angleDeg > 0 && angleDeg <= 360)) throw Error('Enter an angle above 0 and at most 360 degrees.');
    layout = { kind: 'circular', around: draft.around, count: count(draft.turns), angleDeg };
  } else {
    const linear = held?.kind === 'linear' ? held : undefined;
    layout = {
      kind: 'linear', ...run(draft.along, draft.spacing, draft.count, linear?.spacingMm),
      ...(draft.second ? { second: run(draft.along2, draft.spacing2, draft.count2, linear?.second?.spacingMm) } : {}),
    };
  }
  checkCopies(toolCount(part.features, draft.sources), copiesOf(layout));
  return { ...base, kind: 'pattern', sources: draft.sources, layout };
}

/* What a click in the view does to a draft. Each returns the new draft, or what was wrong
 * with the click. */

const straightEnds = (points: Float32Array): [Vec3, Vec3] | null => {
  const at = (i: number) => [points[i], points[i + 1], points[i + 2]] as Vec3;
  const first = at(0), last = at(points.length - 3);
  const along = last.map((value, i) => value - first[i]), length = Math.hypot(...along);
  if (length < 1e-6) return null;
  for (let i = 3; i < points.length - 3; i += 3) {
    const to = at(i).map((value, k) => value - first[k]);
    const t = to.reduce((sum, value, k) => sum + value * along[k], 0) / length ** 2;
    if (Math.hypot(...to.map((value, k) => value - along[k] * t)) > 1e-3) return null;
  }
  return [first, last];
};
/** The direction a pattern runs along this edge of the solid; null when it is not straight. */
export function straightDirection(solid: KernelSolid, edge: EdgeReference): Vec3 | null {
  const found = solid.edges.find(item => item.ref && edgeKey(item.ref) === edgeKey(edge));
  const ends = found && straightEnds(found.points);
  return ends ? edgeDirection(...ends) : null;
}

type Picked = { draft: FeatureDraft } | { problem: string };

/** The bore of this coupling size for a shaft this thick: the one held where it suits, else the largest no
 * wider than the shaft, or null where every bore is wider. */
export function couplingBoreFor(sizeMm: number, diameterMm: number, heldMm: number | null): number | null {
  const bores = couplingHub(sizeMm)?.boresMm.filter(bore => bore <= diameterMm + 0.01) ?? [];
  if (heldMm !== null && bores.includes(heldMm)) return heldMm;
  return bores.length ? Math.max(...bores) : null;
}

/** The coupling size and bore for a shaft this thick, in the chosen size or the nearest with a bore for it. */
function couplingFor(diameterMm: number, { sizeMm, boreMm }: { sizeMm: number; boreMm: number | null }): { sizeMm: number; boreMm: number | null } {
  const size = [...couplingSizes].sort((a, b) => Math.abs(a - sizeMm) - Math.abs(b - sizeMm)).find(item => couplingBoreFor(item, diameterMm, null) !== null) ?? sizeMm;
  return { sizeMm: size, boreMm: couplingBoreFor(size, diameterMm, boreMm) };
}

export function pickedFace(draft: FeatureDraft, part: PartDocument, solid: KernelSolid | null, face: KernelFace, units: AuthoringUnit, point?: Vec3): Picked {
  if (draft.kind === 'hole') {
    if (!face.normal) return { problem: 'A hole starts on a flat face.' };
    // At the clicked point to the nearest millimetre, or the face's middle.
    const [u, v] = toFaceUV(point ?? face.center, face.normal).map(value => point ? Math.round(value) + 0 : value);
    return { draft: { ...draft, face: face.ref, u: lengthFieldText(u, units), v: lengthFieldText(v, units), held: [], replaced: false, measuring: null } };
  }
  if (draft.kind === 'plane') {
    if (draft.mode === 'offset') {
      return face.normal ? { draft: { ...draft, from: { kind: 'face', face: face.ref } } } : { problem: 'A plane is offset from a flat face.' };
    }
    // The corner of this face nearest the click.
    const key = faceKey(face.ref), at = point ?? face.center;
    const corner = solid?.corners.filter(item => item.faces.some(ref => faceKey(ref) === key))
      .sort((a, b) => Math.hypot(...a.point.map((value, i) => value - at[i])) - Math.hypot(...b.point.map((value, i) => value - at[i])))[0];
    if (!corner) return { problem: 'That face has no corner. Choose a point from the list.' };
    const chosen: PlanePoint = { kind: 'corner', faces: corner.faces, index: corner.index };
    const free = draft.points.indexOf(null);
    if (draft.points.some(item => item && samePoint(item, chosen))) return { draft };
    return { draft: { ...draft, points: draft.points.map((item, i) => i === (free < 0 ? 2 : free) ? chosen : item) } };
  }
  if (draft.kind === 'seal-groove') {
    if (face.cylinder) {
      if (draft.series === 'cord') return { problem: 'A cord gasket sits on a flat face. Choose an O-ring first to groove a shaft or bore.' };
      const { radiusMm, fromMm, toMm, internal } = face.cylinder;
      const moved = !draft.face || faceKey(draft.face) !== faceKey(face.ref);
      const next: GrooveDraft = { ...draft, face: face.ref, on: 'round', ...moved && { offset: lengthFieldText((toMm - fromMm) / 2, units) } };
      // A new groove takes the ring that fits this shaft or bore, until one is chosen.
      if (draft.sized) return { draft: next };
      const seal = fittingSeal(next, units, { diameterMm: radiusMm * 2, internal });
      return { draft: { ...next, ...seal.series === 'as568' && { dash: seal.dash }, ...seal.series === 'metric' && { inside: lengthFieldText(seal.insideDiameterMm, units) } } };
    }
    if (!face.normal) return { problem: 'A seal groove goes in a flat face, or round a shaft or bore.' };
    const [u, v] = toFaceUV(point ?? face.center, face.normal).map(value => point ? Math.round(value) + 0 : value);
    return { draft: { ...draft, face: face.ref, on: 'face', u: lengthFieldText(u, units), v: lengthFieldText(v, units) } };
  }
  if (draft.kind === 'thread') {
    if (!face.cylinder) return { problem: 'A thread goes on a round hole or shaft.' };
    const fits = fittingThreads(face.cylinder.radiusMm * 2, face.cylinder.internal);
    const kept = fits.find(size => size.designation === draft.designation);
    return { draft: { ...draft, face: face.ref, designation: (kept ?? fits[0])?.designation ?? '' } };
  }
  if (draft.kind === 'keyway' || draft.kind === 'ring-groove') {
    const maker = part.features.find(item => item.id === face.ref.featureId);
    if (maker && cutsSeat(maker)) return { problem: 'Click the round surface of the shaft or bore itself.' };
    // A surface an earlier groove split is picked whole.
    const surfaces = solid ? roundSurfaces(solid, part) : [];
    const whole = surfaces.find(item => item.key === faceKey(surfaceRef(face.ref)));
    const ref = surfaceRef(face.ref), surface = whole ?? (face.cylinder && { cylinder: face.cylinder, pieces: [face.cylinder] });
    if (!face.cylinder || !surface) return { problem: draft.kind === 'keyway' ? 'A keyway goes in a round shaft or bore.' : 'A ring groove goes round a shaft, or in a bore.' };
    if (draft.kind === 'ring-groove') {
      const bore = surface.cylinder.internal;
      // Blank, or still the margin of the surface picked before: the standard's least for this one.
      const before = draft.face && surfaces.find(item => item.key === faceKey(draft.face!))?.cylinder;
      const untouched = !draft.at.trim() || Boolean(before && draft.at === lengthFieldText(ringSize(before.radiusMm * 2, ringStandardFor(before.internal))?.edgeMarginMm ?? NaN, units));
      const margin = ringSize(surface.cylinder.radiusMm * 2, ringStandardFor(bore))?.edgeMarginMm;
      return { draft: { ...draft, face: ref, bore, at: untouched && margin !== undefined ? lengthFieldText(margin, units) : draft.at } };
    }
    return { draft: withKeyLength({ ...draft, face: ref, bore: surface.cylinder.internal }, surface, units) };
  }
  if (draft.kind === 'coupling-seat') {
    if (!face.cylinder || face.cylinder.internal) return { problem: 'Click a round shaft for the coupling to go on.' };
    const maker = part.features.find(item => item.id === face.ref.featureId);
    if (maker && (cutsSeat(maker) || (maker.kind === 'bearing-seat' && unsplit(face.ref.face) !== 'journal'))) return { problem: 'Click the round surface of the shaft itself.' };
    return { draft: { ...draft, face: surfaceRef(face.ref), ...couplingFor(face.cylinder.radiusMm * 2, draft) } };
  }
  if (draft.kind === 'bearing-seat') {
    const maker = part.features.find(item => item.id === face.ref.featureId);
    if (face.normal) {
      const [u, v] = toFaceUV(point ?? face.center, face.normal).map(value => point ? Math.round(value) + 0 : value);
      return { draft: { ...draft, seat: 'bore', face: face.ref, u: lengthFieldText(u, units), v: lengthFieldText(v, units), held: [], replaced: false, measuring: null } };
    }
    if (!face.cylinder || face.cylinder.internal) return { problem: 'Click the flat face a bore goes into, or a round shaft for a journal.' };
    if (maker && (cutsSeat(maker) || (maker.kind === 'bearing-seat' && unsplit(face.ref.face) !== 'journal'))) return { problem: 'Click the round surface of the shaft itself.' };
    const diameterMm = face.cylinder.radiusMm * 2;
    // A bearing that cannot sit on this shaft gives way to the largest that can, with a shoulder to spare.
    const current = bearingSeatSize(draft.designation);
    const fits = current && current.boreMm < diameterMm && current.shaftShoulderMinMm <= diameterMm + 0.01;
    const designation = fits ? draft.designation
      : [...bearingSeatSizes].reverse().find(size => size.boreMm < diameterMm && size.shaftShoulderMinMm <= diameterMm + 0.01)?.designation ?? draft.designation;
    return { draft: { ...draft, seat: 'shaft', face: surfaceRef(face.ref), designation, held: [], replaced: false, measuring: null } };
  }
  if (draft.kind !== 'pattern') return { draft };
  if (draft.aim === 'around') {
    return face.cylinder ? { draft: { ...draft, around: face.ref, aim: 'source' } } : { problem: 'Choose a round face to turn about.' };
  }
  if (draft.aim === 'about') {
    return face.normal ? { draft: { ...draft, about: { kind: 'face', face: face.ref }, aim: 'source' } } : { problem: 'Choose a flat face to mirror about.' };
  }
  const source = earlier(part, draft.id).find(item => item.id === face.ref.featureId && copyable(item));
  if (!source) return { problem: 'Click a face of a cut, hole or pattern to copy it.' };
  return { draft: { ...draft, sources: draft.sources.includes(source.id) ? draft.sources.filter(item => item !== source.id) : [...draft.sources, source.id] } };
}

/** A key length to start from: of those the standard makes that fit the surface and are no more than one and
 * a half diameters, the shortest that bears on as much of it as any. The length is kept when the one typed already fits. */
export function withKeyLength(draft: Extract<FeatureDraft, { kind: 'keyway' }>, { cylinder, pieces }: Pick<RoundSurface, 'cylinder' | 'pieces'>, units: AuthoringUnit): Extract<FeatureDraft, { kind: 'keyway' }> {
  const diameterMm = cylinder.radiusMm * 2, seat = keySeat(draft.keyStandard, diameterMm);
  if (!seat) return draft;
  const at = typedLength(draft.at, units), room = cylinder.toMm - cylinder.fromMm - (!cylinder.internal && at > 0 ? at : 0);
  const fits = (length: number) => length <= room + 1e-6 && (!seat.lengthsMm || length >= seat.lengthsMm[0] - 1e-6 && length <= seat.lengthsMm.at(-1)! + 1e-6);
  const typed = draftKeyLength(draft, units);
  if (typed > 0 && (cylinder.internal || fits(typed))) return draft;
  const most = Math.min(room, diameterMm * 1.5);
  // Inch keys are cut from stock: an eighth of an inch at a time.
  const offered = seat.lengthsMm?.filter(item => item <= most + 1e-6) ?? Array.from({ length: Math.floor(most / 3.175 + 1e-6) }, (_, i) => (i + 1) * 3.175);
  const place = { internal: cylinder.internal, atMm: at > 0 ? at : 0, material: materialAlong(shaftFrame(cylinder, draft.fromFarEnd), pieces) };
  const bears = (lengthMm: number) => bearingLengthMm({ form: draft.form, lengthMm }, seat.widthMm, place);
  const length = offered.reduce((best, item) => bears(item) > bears(best) + 1e-6 ? item : best, offered[0] ?? seat.lengthsMm?.[0] ?? 3.175);
  return { ...draft, length: lengthFieldText(length, units) };
}

export const samePoint = (a: PlanePoint, b: PlanePoint): boolean => JSON.stringify(pointKey(a)) === JSON.stringify(pointKey(b));
export const pointKey = (point: PlanePoint): string => point.kind === 'sketch-point'
  ? `sketch:${point.sketchId}:${point.pointId}` : `corner:${point.faces.map(faceKey).sort().join('|')}:${point.index}`;

export function pickedEdge(draft: FeatureDraft, solid: KernelSolid | null, edge: EdgeReference): Picked {
  if (draft.kind === 'fillet' || draft.kind === 'chamfer') {
    const rest = draft.edges.filter(item => edgeKey(item) !== edgeKey(edge));
    return { draft: { ...draft, edges: rest.length < draft.edges.length ? rest : [...draft.edges, edge] } };
  }
  if (draft.kind !== 'pattern' || (draft.aim !== 'along' && draft.aim !== 'along2')) return { draft };
  if (!solid || !straightDirection(solid, edge)) return { problem: 'Choose a straight edge to run along.' };
  return { draft: { ...draft, [draft.aim]: edge, aim: 'source' } };
}

/** Whether clicks in the view choose faces or edges for this draft. */
export function clickTarget(draft: FeatureDraft): 'face' | 'edge' | null {
  if (draft.kind === 'cut' || draft.kind === 'revolve' || draft.kind === 'loft' || draft.kind === 'fastener') return null;
  if (draft.kind === 'fillet' || draft.kind === 'chamfer') return 'edge';
  return draft.kind === 'pattern' && (draft.aim === 'along' || draft.aim === 'along2') ? 'edge' : 'face';
}
