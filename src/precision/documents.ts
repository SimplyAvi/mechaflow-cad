import { carryMarks, withoutMark } from '../measure/share';
import type { AuthoringUnit } from '../types';
import type { SolveResult } from '../solver/api';
import type { ManagedReference } from './managedPaths';
import type { SketchPlane, PrimitiveFeature, Vec3 } from './model';

/** Native canonical data only. No camera, mesh, exploded placement or React state.
 * These types mirror the backend models in `backend/mechaflow_api/documents.py`, from
 * which `schema/document.schema.json` is generated. See docs/document-schema.md. */
export const DOCUMENT_SCHEMA_VERSION = '2.55';
export type Metadata = Record<string, unknown>;
export interface DatumPlane { id: string; name: string; plane: SketchPlane }
export interface SketchPoint { id: string; uv: [number, number] }
export type SketchEntity =
  // A construction line (a centerline) guides the sketch or is a revolve's axis; it is never part of the profile.
  | { id: string; kind: 'line'; start: string; end: string; construction?: true }
  | { id: string; kind: 'arc'; start: string; end: string; center: string; clockwise: boolean }
  /** A construction circle guides other geometry, as a polygon's does, and is never part of the profile. */
  | { id: string; kind: 'circle'; center: string; radius: number; construction?: boolean };
/** The sketch plane's origin: a fixed point every sketch has and none stores. */
export const ORIGIN = 'origin';
export type ConstraintKind = 'coincident' | 'horizontal' | 'vertical' | 'parallel' | 'perpendicular' | 'equal' | 'tangent';
/** `refs` name points and entities in the order the kind reads them. */
export interface SketchConstraint { id: string; kind: ConstraintKind; refs: string[] }
export type SketchAxis = 'u' | 'v';
/** Driving dimensions: the solver moves geometry to honour them. */
export type SketchDimension =
  // With an axis, only across (`u`) or up (`v`) the sketch: `end` stands `valueMm` further along it than `start`.
  | { id: string; kind: 'distance'; start: string; end: string; valueMm: number; axis?: SketchAxis }
  // From a point to the nearest point of a line, run on past its ends if need be (2.44).
  | { id: string; kind: 'point-line'; point: string; line: string; valueMm: number }
  // Between two parallel lines; `b` is held parallel to `a` (2.44).
  | { id: string; kind: 'line-line'; a: string; b: string; valueMm: number }
  | { id: string; kind: 'diameter'; entityId: string; valueMm: number }
  // From line a to line b, each read start to end unless flipped. `sign` is the turn direction.
  | { id: string; kind: 'angle'; a: string; b: string; flipA: boolean; flipB: boolean; sign: 1 | -1; valueDeg: number };
export interface SketchFeature {
  id: string; kind: 'sketch'; name: string;
  /** The datum plane of the part, or the earlier plane feature, drawn on; null for a sketch on a face of the solid. */
  planeId: string | null;
  /** The flat face drawn on, as it is where this sketch comes in the history. Set exactly when `planeId` is null. */
  face?: FaceReference;
  points: SketchPoint[]; entities: SketchEntity[]; dimensions: SketchDimension[];
  // Connected edges share point identities; constraints join or relate what is separate.
  constraints: SketchConstraint[];
  metadata: Metadata;
}
/** The kinds of screw and bolt a design can reference (2.30). */
export type ScrewType = 'socket-head' | 'button-head' | 'countersunk' | 'hex' | 'pan-head' | 'set' | 'self-tapping';
export type ScrewGrade = '4.6' | '4.8' | '5.8' | '8.8' | '10.9' | '12.9' | 'A2-70' | 'A4-80' | 'A574' | '18-8' | '45H' | 'tapping'
  | 'J429-2' | 'J429-5' | 'J429-8' | 'F912';
/** An industry-standard screw: what it is and its size. Its dimensions and strength come from the
 * standard's table (`library/standards.ts`), never from the document. */
export interface ScrewReference {
  component: 'screw';
  type: ScrewType;
  /** A standard thread designation, `M5x0.8` or `1/4-20 UNC`, or `ST4.2` for a tapping screw. */
  thread: string;
  lengthMm: number;
  grade: ScrewGrade;
}
/** The kinds of pin a design can reference (2.39): an ISO 8734 hardened dowel pin, an ISO 2338 dowel pin and an ISO 2341 clevis pin. */
export type PinType = 'dowel-hardened' | 'dowel' | 'clevis';
export type PinGrade = 'hardened' | 'St' | 'A1';
/** An industry-standard pin: what it is and its size. Its dimensions and strength come from the
 * standard's table (`library/pinStandards.ts`), never from the document. */
export interface PinReference {
  component: 'pin';
  type: PinType;
  /** The nominal diameter. */
  diameterMm: number;
  lengthMm: number;
  grade: PinGrade;
}
/** How a hole takes its screw: a clearance fit it passes through, or a hole it threads into. */
export type HoleFit = 'close' | 'normal' | 'loose' | 'tapped' | 'pilot';
/** The load across a screw that the designer states for a hole, to check the screw in shear. */
export interface ShearCheck {
  shearN: number;
  /** How many planes cut the screw; null counts the walls the hole passes through. */
  planes: number | null;
  through: 'threads' | 'shank';
}
/** Where a screw's head is sunk into the face its hole starts on (2.34): a counterbore or a countersink. */
export type HoleSeat = 'counterbore' | 'countersink';
/** The screw a hole is made for. The hole's diameter follows it, and a tapped hole carries its thread. */
export interface ScrewHoleStandard extends Omit<ScrewReference, 'lengthMm'> {
  /** Null is whatever length reaches through what the screw holds. */
  lengthMm: number | null;
  fit: HoleFit;
  /** Its sizes come from the screw's table, as the diameter does. */
  seat?: HoleSeat;
  check?: ShearCheck;
}
/** How a hole takes its pin: an H7 hole an m6 dowel is pressed into, an E7 hole it slides into, or an H11 hole a clevis pin turns in. */
export type PinFit = 'press' | 'slip' | 'clearance';
/** The load across a pin that the designer states for a hole. */
export interface PinShearCheck {
  shearN: number;
  /** How many planes cut the pin; null counts the walls the hole passes through. */
  planes: number | null;
  /** The shear strength of the pin's steel, where the designer has a better figure than the table's. */
  strengthMpa?: number;
}
/** The pin a hole is made for (2.39). The hole's diameter is the pin's nominal one, and its fit sets the tolerance. */
export interface PinHoleStandard extends Omit<PinReference, 'lengthMm'> {
  /** Null is whatever length suits what the pin joins. */
  lengthMm: number | null;
  fit: PinFit;
  check?: PinShearCheck;
}
/** A heat-set threaded insert (2.43), by the thread it gives and its length. Its sizes and the hole to leave for
 * it come from the cited maker's table (`library/fittingStandards.ts`): no ISO standard covers it. */
export interface InsertReference { component: 'insert'; thread: string; lengthMm: number }
/** An open end blind rivet with a protruding head, AlA/St, to ISO 15977 (2.43). L and H are its property classes. */
export interface RivetReference { component: 'rivet'; diameterMm: number; lengthMm: number; strengthClass: 'L' | 'H' }
export type SpringSeries = 'light' | 'medium' | 'heavy' | 'extra-heavy';
/** A die spring to ISO 10243 (2.43), by its load series, the hole it sits in and its free length. */
export interface SpringReference { component: 'spring'; series: SpringSeries; holeMm: number; lengthMm: number }
export type SpiderGrade = '92Y' | '98R';
/** A jaw coupling (2.43): two hubs of one outside diameter, with the bores of the two shafts, and the spider
 * between them. No standard covers small couplings; the sizes and ratings are the cited maker's. */
export interface CouplingReference { component: 'coupling'; sizeMm: number; boreMm: number; matingBoreMm: number; spider: SpiderGrade }
/** The load that would pull an insert out, stated on its hole; `strengthMpa` is the yield strength of the part
 * it is pressed into, in place of its material's. */
export interface InsertCheck { axialN: number; strengthMpa?: number }
/** The load across a rivet, stated on its hole. */
export interface RivetCheck { shearN: number }
/** The force that presses on a spring, stated on its hole. */
export interface SpringCheck { axialN: number }
export type InsertHoleStandard = InsertReference & { check?: InsertCheck };
/** A null length is whatever grips what the rivet joins. */
export type RivetHoleStandard = Omit<RivetReference, 'lengthMm'> & { lengthMm: number | null; check?: RivetCheck };
export type SpringHoleStandard = SpringReference & { check?: SpringCheck };
/** A hole made for a part that is placed in it and is neither a screw nor a pin (2.43). */
export type FittingHoleStandard = InsertHoleStandard | RivetHoleStandard | SpringHoleStandard;
export type HoleStandard = ScrewHoleStandard | PinHoleStandard | FittingHoleStandard;
export type HoleCheck = NonNullable<HoleStandard['check']>;
export const isPinHole = (standard: HoleStandard | undefined): standard is PinHoleStandard => standard?.component === 'pin';
export const isScrewHole = (standard: HoleStandard | undefined): standard is ScrewHoleStandard => standard?.component === 'screw';
export const isInsertHole = (standard: HoleStandard | undefined): standard is InsertHoleStandard => standard?.component === 'insert';
export const isRivetHole = (standard: HoleStandard | undefined): standard is RivetHoleStandard => standard?.component === 'rivet';
export const isSpringHole = (standard: HoleStandard | undefined): standard is SpringHoleStandard => standard?.component === 'spring';
export const isFittingHole = (standard: HoleStandard | undefined): standard is FittingHoleStandard => isInsertHole(standard) || isRivetHole(standard) || isSpringHole(standard);
/** Every standard part a `fastener` feature can be. */
export type FittingReference = InsertReference | RivetReference | SpringReference | CouplingReference;
export type FastenerReference = ScrewReference | PinReference | FittingReference;
/** The standard a parallel key and its keyseats are sized by: DIN 6885 (metric) or ASME B17.1 (inch). */
export type KeyStandard = 'din6885' | 'asme-b17.1';
export type KeyForm = 'A' | 'B';
export type KeySteel = 'C45+C' | 'E295GC+C' | 'S235JRC+C';
/** A standard parallel key (2.35). Its section and keyseat depths come from the standard's table by the
 * diameter of the shaft or bore it is cut in (`library/shaftStandards.ts`), never from the document. */
export interface KeyReference {
  component: 'key';
  standard: KeyStandard;
  /** A has rounded ends, B square ones. */
  form: KeyForm;
  lengthMm: number;
  grade: KeySteel;
}
/** The torque stated across a key, with any strength the designer knows better than the default. */
export interface KeyCheck {
  torqueNm: number;
  keyStrengthMpa?: number;
  /** Yield strength of the part the keyway is cut in, in place of its material's. */
  strengthMpa?: number;
  /** Yield strength of the hub on a shaft's keyway, or of the shaft in a bore's. */
  matingStrengthMpa?: number;
}
/** A standard retaining ring (2.35), sized by the diameter its groove is cut in: DIN 471 round a shaft, DIN 472
 * (2.43) in a bore. */
export interface RingReference { component: 'retaining-ring'; standard: 'din471' | 'din472' }
/** The axial load stated against a retaining ring. */
export interface RingCheck {
  axialN: number;
  /** Whether what presses on the ring has a sharp edge or a chamfer at it. */
  abutment: 'sharp' | 'chamfered';
  /** Yield strength of the shaft, in place of its material's. */
  strengthMpa?: number;
}
/** The O-ring or cord a groove is made for (2.38). Its size and the groove it wants come from the
 * cited tables (`library/seals.ts`), never from the document. */
export type SealReference =
  | { series: 'as568'; dash: string }
  | { series: 'metric'; crossSectionMm: number; insideDiameterMm: number }
  /** A gasket made of O-ring cord, cut to the length of its groove. */
  | { series: 'cord'; crossSectionMm: number };
/** The center line of a groove on a flat face. A circle with no diameter takes the one its ring wants. */
export type SealPath =
  | { shape: 'circle'; diameterMm?: number }
  | { shape: 'rectangle'; lengthMm: number; widthMm: number; cornerRadiusMm: number };
export type GroovePlacement =
  | { on: 'face'; at: [number, number]; path: SealPath; pressure: 'internal' | 'external' }
  /** Round a shaft or bore: `offsetMm` from an end of the round face to the middle of the groove. */
  | { on: 'round'; offsetMm: number; fromFarEnd?: boolean };
/** An O-ring or gasket groove. What is left out follows the seal's published groove. */
export interface SealGrooveFeature {
  id: string; kind: 'seal-groove'; name: string; face: FaceReference; seal: SealReference; placement: GroovePlacement;
  depthMm?: number; widthMm?: number;
  /** The room between this part and the one it seals against. */
  gapMm?: number;
  squeeze?: { minPercent?: number; maxPercent?: number };
  metadata: Metadata;
}

/** A standard deep groove ball bearing (2.42), by the basic designation its shield and seal variants share:
 * "608". Its sizes and the seat's come from the cited tables (`library/bearingSeats.ts`), never from the document. */
export interface BearingReference { component: 'bearing'; designation: string }
/** Which ring turns under the load, which decides how tight each side of the bearing is fitted. */
export type BearingTurns = 'shaft' | 'housing';
/** The loads stated on a bearing seat, with a housing or shaft strength where the material's is not wanted. */
export interface BearingSeatCheck {
  radialN: number;
  axialN: number;
  /** Yield strength of the part the seat is in, in place of its material's. */
  strengthMpa?: number;
}
/** The end of a round shaft turned to take one hub of a jaw coupling (2.43): its bore, over the depth the shaft
 * goes into the hub. `boreMm` is which of the coupling's two bores this shaft goes in. */
export interface CouplingSeatFeature {
  id: string; kind: 'coupling-seat'; name: string; face: FaceReference;
  standard: { component: 'coupling'; sizeMm: number; boreMm: number };
  fromFarEnd?: boolean;
  metadata: Metadata;
}
export type PartFeature = SketchFeature
  | { id: string; kind: 'extrude'; name: string; sketchId: string; depthMm: number; metadata: Metadata }
  | { id: string; kind: 'imported-primitive'; name: string; primitive: PrimitiveFeature; metadata: Metadata }
  | RevolveFeature
  | LoftFeature
  | PlaneFeature
  | { id: string; kind: 'fastener'; name: string; standard: FastenerReference; metadata: Metadata }
  | ModifierFeature;
export type ExtrudeFeature = Extract<PartFeature, { kind: 'extrude' }>;
/** A sketch turned about one of its own lines, counter to nothing stored: it sweeps out of the
 * sketch plane toward the side an extrusion would go. */
export interface RevolveFeature { id: string; kind: 'revolve'; name: string; sketchId: string; axisId: string; angleDeg: number; metadata: Metadata }
/** A smooth blend through two or more closed sketches on separate planes, in the order listed. */
export interface LoftFeature { id: string; kind: 'loft'; name: string; sketchIds: string[]; metadata: Metadata }
/** The most profiles one loft blends through. */
export const LOFT_PROFILES = 50;
/** A feature that adds material from sketches: the part's solid starts with one, and each later one adds to it. */
export type BossFeature = ExtrudeFeature | RevolveFeature | LoftFeature;
export const isBoss = (feature: PartFeature): feature is BossFeature =>
  feature.kind === 'extrude' || feature.kind === 'revolve' || feature.kind === 'loft';
/** The sketches a feature is built from: none, one, or a loft's profiles in order. */
export const sketchesUsedBy = (feature: PartFeature): string[] =>
  feature.kind === 'extrude' || feature.kind === 'revolve' || feature.kind === 'cut' ? [feature.sketchId]
    : feature.kind === 'loft' ? feature.sketchIds : [];

/** What a plane is offset from: a datum plane or earlier plane feature, or a flat face. */
export type PlaneBase = { kind: 'plane'; planeId: string } | { kind: 'face'; face: FaceReference };
/** A point a plane goes through: a corner of the solid, or a point of an earlier sketch. */
export type PlanePoint =
  | { kind: 'corner'; faces: FaceReference[]; index: number }
  | { kind: 'sketch-point'; sketchId: string; pointId: string };
export type PlaneDefinition =
  | { kind: 'offset'; from: PlaneBase; offsetMm: number }
  | { kind: 'points'; points: [PlanePoint, PlanePoint, PlanePoint] };
/** A datum plane of the user's own, to sketch on or mirror about. */
export interface PlaneFeature { id: string; kind: 'plane'; name: string; definition: PlaneDefinition; metadata: Metadata }

export type WorldAxis = 'x' | 'y' | 'z';
/** One direction of a linear pattern: `count` includes the original, and a negative spacing runs backwards. */
export interface PatternRun { along: WorldAxis | EdgeReference; spacingMm: number; count: number }
export type PatternLayout =
  | ({ kind: 'linear'; second?: PatternRun } & PatternRun)
  /** `around` is a part axis through the origin, or the axis of a round face. 360 degrees spaces the copies all the way round. */
  | { kind: 'circular'; around: WorldAxis | FaceReference; count: number; angleDeg: number }
  | { kind: 'mirror'; about: PlaneBase };
/** A cosmetic thread on a hole or a shaft: recorded and drawn, never cut into the solid.
 * `designation` names the standard size ("M5x0.8", "1/4-20 UNC"). A null length runs the whole face,
 * and `fromFarEnd` measures a shorter one from the other end. */
export interface ThreadFeature {
  id: string; kind: 'thread'; name: string; face: FaceReference;
  designation: string; diameterMm: number; pitchMm: number; lengthMm: number | null; fromFarEnd?: boolean; metadata: Metadata;
}
/** A feature that changes or annotates the solid made before it. `depthMm: null` is through all.
 * A blind cut runs along its plane's normal, or into the part from a face it is sketched on; `reversed` turns it round. */
export type ModifierFeature =
  | { id: string; kind: 'cut'; name: string; sketchId: string; depthMm: number | null; reversed?: boolean; metadata: Metadata }
  | { id: string; kind: 'hole'; name: string; face: FaceReference; at: [number, number]; diameterMm: number; depthMm: number | null; standard?: HoleStandard; metadata: Metadata }
  | { id: string; kind: 'fillet'; name: string; edges: EdgeReference[]; radiusMm: number; metadata: Metadata }
  | { id: string; kind: 'chamfer'; name: string; edges: EdgeReference[]; distanceMm: number; metadata: Metadata }
  /** Copies of earlier cuts, holes and patterns. */
  | { id: string; kind: 'pattern'; name: string; sources: string[]; layout: PatternLayout; metadata: Metadata }
  | ThreadFeature
  | KeywayFeature
  | RingGrooveFeature
  | SealGrooveFeature | BearingSeatFeature | CouplingSeatFeature;
/** A keyseat for a standard key, cut in a round shaft or along a round bore (2.35). On a shaft it starts
 * `atMm` from an end of the round face, measured like a thread's length; along a bore it runs the whole
 * face. `angleDeg` turns it about the axis from the top. */
export interface KeywayFeature {
  id: string; kind: 'keyway'; name: string; face: FaceReference;
  /** Cut in a bore: a hub's keyseat, whose key comes with the shaft's keyway. */
  bore?: true;
  atMm: number; fromFarEnd?: boolean; angleDeg: number; standard: KeyReference; check?: KeyCheck; metadata: Metadata;
}
/** A groove for a standard retaining ring round a shaft (2.35). `atMm` is the edge margin: from an end
 * of the round face to the groove. */
export interface RingGrooveFeature {
  id: string; kind: 'ring-groove'; name: string; face: FaceReference;
  atMm: number; fromFarEnd?: boolean; standard: RingReference; check?: RingCheck; metadata: Metadata;
}
/** The seat a standard bearing sits in (2.42): a bore with a shoulder in a flat face, or a journal turned
 * on the end of a round shaft, whose step is the shoulder. */
export type BearingSeatFeature = {
  id: string; kind: 'bearing-seat'; name: string; face: FaceReference;
  rotating: BearingTurns; standard: BearingReference; check?: BearingSeatCheck; metadata: Metadata;
} & (
  /** `at` is the centre on the flat face, as a hole's is. The bore through the shoulder goes right through,
   * or to `depthMm` from the face. */
  | { seat: 'bore'; at: [number, number]; depthMm?: number }
  /** `atMm` is how far the journal runs past the bearing, from an end of the round face, measured as a keyway's is. */
  | { seat: 'shaft'; atMm: number; fromFarEnd?: boolean }
);
const modifierKinds: ReadonlySet<PartFeature['kind']> = new Set<ModifierFeature['kind']>(['cut', 'hole', 'fillet', 'chamfer', 'pattern', 'thread', 'keyway', 'ring-groove', 'seal-groove', 'bearing-seat', 'coupling-seat']);
export const isModifier = (feature: PartFeature): feature is ModifierFeature => modifierKinds.has(feature.kind);

const planeBaseRefs = (base: PlaneBase): string[] => [base.kind === 'face' ? base.face.featureId : base.planeId];
/** The faces a feature is placed on or built from. */
export function featureFaces(feature: PartFeature): FaceReference[] {
  const of = (base: PlaneBase) => base.kind === 'face' ? [base.face] : [];
  switch (feature.kind) {
    case 'sketch': return feature.face ? [feature.face] : [];
    case 'hole': case 'thread': case 'keyway': case 'ring-groove': case 'seal-groove': case 'bearing-seat': case 'coupling-seat': return [feature.face];
    case 'fillet': case 'chamfer': return feature.edges.flatMap(edge => edge.faces);
    case 'plane': return feature.definition.kind === 'offset' ? of(feature.definition.from)
      : feature.definition.points.flatMap(point => point.kind === 'corner' ? point.faces : []);
    case 'pattern': {
      const { layout } = feature;
      if (layout.kind === 'mirror') return of(layout.about);
      if (layout.kind === 'circular') return typeof layout.around === 'string' ? [] : [layout.around];
      return [layout.along, layout.second?.along].flatMap(along => !along || typeof along === 'string' ? [] : along.faces);
    }
    default: return [];
  }
}
/** Every id of what a feature is built on: features, and datum planes. */
export function featureRefs(feature: PartFeature): string[] {
  const refs = featureFaces(feature).map(face => face.featureId);
  if (feature.kind === 'sketch' && feature.planeId !== null) refs.push(feature.planeId);
  refs.push(...sketchesUsedBy(feature));
  if (feature.kind === 'pattern') {
    refs.push(...feature.sources);
    if (feature.layout.kind === 'mirror') refs.push(...planeBaseRefs(feature.layout.about));
  }
  if (feature.kind === 'plane') {
    const { definition } = feature;
    if (definition.kind === 'offset') refs.push(...planeBaseRefs(definition.from));
    else refs.push(...definition.points.flatMap(point => point.kind === 'sketch-point' ? [point.sketchId] : []));
  }
  return refs;
}
/** One input of a recipe, and where its value came from. Lengths are millimetres, forces newtons and torques
 * newton-metres (2.54), whatever the project's units. */
export interface ProposalParameter {
  name: string; label: string; value: number | string; unit: 'mm' | 'N' | 'N·m' | null;
  basis: 'stated' | 'defaulted' | 'edited';
}
/** What produced a proposal. Proposals sharing `groupId` came from one request. */
export interface ProposalSource {
  recipeId: string; recipeVersion: number; groupId: string; prompt: string | null; parameters: ProposalParameter[];
}
/** One record added (no `before`), removed (no `after`) or replaced. */
export type Delta<C extends string, T> = { collection: C; before: T | null; after: T | null };
/** One load or fixture of one study, so each can be decided on its own. */
export type StudyChange =
  | (Delta<'studyLoads', StudyLoad> & { studyId: string })
  | (Delta<'studyFixtures', StudyFixture> & { studyId: string });
export type PartChange = Delta<'features', PartFeature> | Delta<'ports', Port> | Delta<'body', NonNullable<PartDocument['body']>>
  | Delta<'manufacturing', ManufacturingSetup> | Delta<'fabrication', FabricationStep> | Delta<'decisions', Decision>
  | StudyChange;
export type AssemblyChange = Delta<'parts', PartDocument> | Delta<'instances', AssemblyInstance> | Delta<'mates', Mate>
  | Delta<'nodes', SystemNode> | StudyChange;
/** An automated change waiting for the user's decision. It changes nothing until accepted. */
export interface Proposal<C = PartChange | AssemblyChange> {
  id: string; title: string; status: 'pending' | 'accepted' | 'rejected';
  source: ProposalSource; rationale: string[];
  /** Earlier proposals that must be accepted first. */
  requires: string[];
  changes: C[];
}
/** How a typed width was taken. A typed way round is always a tape. */
export type ReadingMethod = 'calipers' | 'books' | 'ruler' | 'estimate';
/** What photos made of one line, kept beside the reading so the tape can be checked against it
 * (2.41). The photos themselves are never kept. */
export interface PhotoReading {
  /** The line the photos were measured at: the numbers say nothing about any other. */
  distanceMm: number; circumferenceMm: number; widthMm: number;
  /** Which of the reading's two sizes are the photos'; the others were typed. */
  used: ('around' | 'width')[];
}
/** One cross-section of a limb, as measured. A value not measured yet is null. */
export interface BodyReading {
  id: string;
  /** Along the arm from the wrist crease. */
  distanceMm: number | null;
  circumferenceMm: number | null;
  widthMm: number | null;
  method: ReadingMethod | null;
  photo?: PhotoReading;
}
export type BodyPointKind = 'bony' | 'sore' | 'scar' | 'other';
/** Where round the arm, with the palm down: `top` is the back of the forearm. */
export type AroundArm = 'top' | 'top-thumb' | 'thumb' | 'under-thumb' | 'underneath' | 'under-little' | 'little' | 'top-little';
export interface BodyPoint {
  id: string; kind: BodyPointKind; name: string;
  distanceMm: number | null; around: AroundArm;
}
/** A limb as measured, to design around (2.37). It is drawn see-through and is never a part: it has
 * no weight, is not printed and is not on a parts list. It is health information, so a shared or
 * exported file leaves it out unless the user includes it (`measure/share.ts`). */
export interface MeasuredReference {
  id: string; kind: 'forearm';
  arm: 'left' | 'right' | null;
  readings: BodyReading[];
  points: BodyPoint[];
  posture: string;
  /** The day the readings were taken, as YYYY-MM-DD, or empty. */
  takenOn: string;
  notes: string;
  /** The hand past the wrist crease, for a hand assist (2.51). */
  hand?: HandMeasure;
  /** The forearm's own length from the wrist crease to the elbow, mm (2.53), where it is known: a simulated arm's. Left out, the
   * forearm is a share of the person's standing height. */
  forearmLengthMm?: number;
}
/** A hand's two sizes by ruler, each null until typed: from the wrist crease to the tip of the middle finger, and
 * across the knuckles of the four fingers. */
export interface HandMeasure { lengthMm: number | null; breadthMm: number | null }
interface DocumentBase {
  id: string; name: string; revision: number; versionId: string;
  units: AuthoringUnit; metadata: Metadata;
  managedDependencies?: ManagedReference[];
  measuredReference?: MeasuredReference;
}
/** A face named relative to the feature that makes it. */
export interface FaceReference { featureId: string; face: string }
/** The edge between two faces. `index` tells apart edges the same two faces share. */
export interface EdgeReference { faces: [FaceReference, FaceReference]; index: number }

export interface Frame { originMm: Vec3; zAxis: Vec3; xAxis: Vec3 }
/** A connection point on a part. `frame` is null while its position is not modeled. */
export interface Port {
  id: string; name: string; kind: 'mechanical' | 'electrical';
  frame: Frame | null;
  face: FaceReference | null;
  pins: string[];
  /** The connector fitted here, for the harness bill of materials. */
  connector?: string;
  metadata: Metadata;
}
export interface MaterialReference { materialId: string; name: string }
/** A library part is pinned to one version of the library item. */
export type PartSource = { kind: 'custom' } | { kind: 'library'; libraryId: string; itemId: string; version: string };
/** Where a load or fixture came from. `estimated` is computed from the modeled geometry. */
export type StudyProvenance = Provenance | 'estimated';
/** A face of the part, or the connector the component has on one of its mates. A target
 * that no longer exists is kept, so the study can say which binding broke. */
export type StudyTarget = { kind: 'face'; face: FaceReference } | { kind: 'mate'; mateId: string };
interface StudyRecord { id: string; name: string; provenance: StudyProvenance; reason: string }
export type StudyFixture = StudyRecord & { target: StudyTarget };
/** Vectors are in the coordinates of the document that holds the study. A null value has not been decided. */
export type StudyLoad = StudyRecord & (
  | { kind: 'gravity'; accelerationMS2: Vec3 }
  | { kind: 'force'; target: StudyTarget; forceN: Vec3 | null }
  | { kind: 'moment'; target: StudyTarget; momentNm: Vec3 | null });
/** What one part is to be analyzed under: a definition, never a result. */
export interface Study {
  id: string; name: string;
  /** The component analyzed, in an assembly. Null in a part document. */
  instanceId: string | null;
  fixtures: StudyFixture[]; loads: StudyLoad[]; metadata: Metadata;
  /** The latest solver result, retained with the study so reports survive reopening. */
  solvedResult?: {
    fingerprint: string; documentRevision: number; geometryRevision: string;
    result: SolveResult; notes: string[];
  };
}
/** Only a solver run makes a `result`; everything else, catalog values included, is an `estimate`. */
export type MetricBasis = 'result' | 'estimate';
export interface DecisionMetric {
  key: string; label: string; value: number | string | null; unit: string | null;
  basis: MetricBasis;
  /** How the figure was obtained, in words. */
  method: string;
  /** The run a result came from. Null for an estimate. */
  source: string | null;
}
export interface DecisionOption {
  id: string; label: string;
  material: MaterialReference | null; process: string | null; valueMm: number | null;
  metrics: DecisionMetric[];
  /** Why it was not chosen. Null on the chosen option. */
  rejectedReason: string | null;
}
export type ParameterField = 'depthMm' | 'diameterMm' | 'radiusMm' | 'distanceMm';
export interface DecisionRequirement { documentId: string; requirementId: string; label: string; value: string }
export type DecisionAuthor = 'user' | 'automation';
export interface DecisionEvent { at: string; chosen: string; reason: string; author: DecisionAuthor }
/** What a fabrication recommendation rests on. A rule of thumb says so, and `your-choice`
 * is the user's own pick in place of the recommended one. */
export interface DecisionBasis {
  kind: 'process-rule' | 'material-data' | 'standard' | 'published' | 'rule-of-thumb' | 'your-choice';
  text: string;
  source: LimitSource | null;
}
/** What a decision rests on besides your word, which is its `reason`. The kinds are the ladder a
 * learner sees: an analysis result, a hand calculation shown step by step, a rule of thumb, and
 * your word. */
export type EvidenceKind = 'analysis' | 'hand-calculation' | 'rule-of-thumb' | 'your-word';
/** One thing a decision rests on. An analysis names the Checks entry that judges it (a study's
 * is `study:<id>`) and its state is read from there, never stored. A hand calculation shows its
 * working in `steps`. The user's word is the decision's `reason` and is not stored here. */
export interface DecisionEvidence {
  id: string; kind: Exclude<EvidenceKind, 'your-word'>;
  /** The Checks entry an analysis is read from. Null for the other kinds. */
  check: string | null;
  /** The check as titled when linked, what was calculated, or the rule. */
  title: string;
  /** The working of a hand calculation, one step each. Empty for the other kinds. */
  steps: string[];
}
/** What fabrication decides about a part besides its material. */
export type FabricationAspect = 'process' | StepAspect;
/** A design choice: what was chosen, what else was considered and why not. */
export interface Decision {
  id: string; kind: 'material-process' | 'parameter' | 'fabrication' | 'other'; question: string;
  /** The component decided about, in an assembly. Null for the document itself. */
  instanceId: string | null;
  /** The subject's name, so a record still reads after its component is removed. */
  subject: string;
  parameter: { featureId: string; field: ParameterField; label: string } | null;
  options: DecisionOption[]; chosenId: string; reason: string;
  requirements: DecisionRequirement[];
  references: CitedReference[];
  author: DecisionAuthor; history: DecisionEvent[];
  /** Fingerprints the geometry and study the figures were worked out from. */
  inputs: string | null;
  /** Only a fabrication decision has these. */
  aspect?: FabricationAspect;
  basis?: DecisionBasis[];
  /** What it rests on besides your word. Absent when nothing is linked. */
  evidence?: DecisionEvidence[];
  metadata: Metadata;
}
/** The library holding the user's own reusable custom parts, shared by every project. */
export const USER_LIBRARY_ID = 'mechaflow-user';
/** Bought off the shelf: a standard library part, or one a template still wants chosen. */
export const isStandardPart = (part: { source: PartSource }): boolean =>
  part.source.kind === 'library' && part.source.libraryId !== USER_LIBRARY_ID;
/** Bought rather than made: a standard part, or a standard screw modeled as its own part. */
export const isBought = (part: Pick<PartDocument, 'source' | 'features'>): boolean =>
  isStandardPart(part) || part.features.some(feature => feature.kind === 'fastener');
export type PrintProcess = 'fdm' | 'sla' | 'sls';
export type MachinedProcess = 'cnc-milling' | 'sheet-metal';
export type MoldProcess = 'sand-casting' | 'injection-molding';
export type ProcessId = PrintProcess | MachinedProcess | MoldProcess;
/** The processes a machine or shop profile can be for. */
export type ProfileProcess = PrintProcess | MachinedProcess;
/** The published page a limit was read from. */
export interface LimitSource { title: string; url: string }
/** One thing a machine or process cannot go beyond. A null source was entered by the user. */
export interface Limit<T> { value: T; source: LimitSource | null; note?: string }
/** What one machine or shop can make. A limit it does not state is not checked.
 * Lengths are millimetres. A null overhang needs no support. */
export interface MachineLimits {
  buildVolumeMm?: Limit<Vec3>;
  nozzleMm?: Limit<number>;
  xyResolutionMm?: Limit<number>;
  layerHeightMm?: Limit<[number, number]>;
  minWallMm?: Limit<number>;
  maxOverhangDeg?: Limit<number | null>;
  minHoleMm?: Limit<number>;
  minWallMetalMm?: Limit<number>;
  minWallPlasticMm?: Limit<number>;
  maxHoleDepthRatio?: Limit<number>;
  cornerRadiusDepthRatio?: Limit<number>;
  thicknessMm?: Limit<[number, number]>;
  minHoleThicknessRatio?: Limit<number>;
  minFlangeThicknessRatio?: Limit<number>;
  bendRadiusMm?: Limit<number>;
}
export interface MachineProfile { id: string; name: string; process: ProfileProcess; limits: MachineLimits; materials: string[] }
/** `buildDirection` is the part's own direction the process works along: up from the print
 * bed, toward the cutting tool, out of the sheet, or the way the mold pulls. `machine` is a
 * copy of the profile chosen; without one the process's generic profile applies. */
type MachineSetup = { buildDirection: Vec3; machine?: MachineProfile };
/** How a custom part is to be 3D printed. Findings and estimates are computed, never stored. */
export type PrintSetup = MachineSetup & { layerHeightMm: number }
  & ({ process: 'fdm'; infillPercent: number } | { process: 'sla' } | { process: 'sls' });
export type MoldSetup = { process: MoldProcess; buildDirection: Vec3; feedstock: string };
/** How a custom part is to be made. */
export type ManufacturingSetup = PrintSetup | (MachineSetup & { process: MachinedProcess }) | MoldSetup;
export const isMoldSetup = (setup: ManufacturingSetup): setup is MoldSetup =>
  setup.process === 'sand-casting' || setup.process === 'injection-molding';
export const isPrintSetup = (setup: ManufacturingSetup | undefined): setup is PrintSetup =>
  setup?.process === 'fdm' || setup?.process === 'sla' || setup?.process === 'sls';
export type StepAspect = 'heat-treatment' | 'finish' | 'marking';
/** One thing done to the part besides forming it, identified by which aspect it decides.
 * The choices are named in data/fabrication.seed.json. */
export interface FabricationStep { id: StepAspect; choice: string }
export type ProjectionConvention = 'first-angle' | 'third-angle';
export type SheetSize = 'A4' | 'A3';
/** An ISO 2768-1 general tolerance class. The standard is referenced by name, not reproduced. */
export type ToleranceClass = 'f' | 'm' | 'c' | 'v';
export type DrawingAxis = 'x' | 'y' | 'z';
/** A dimension the user added between two positions along one axis of the part. */
export interface DrawingExtraDimension { axis: DrawingAxis; start: string; end: string }
/** What the user decided about a part's 2D drawing. Views and dimensions are generated from
 * the solid and never stored. */
export interface DrawingSetup {
  projection: ProjectionConvention;
  sheet: 'auto' | SheetSize;
  generalTolerance: ToleranceClass | null;
  surfaceFinish: string;
  finish: string;
  heatTreatment: string;
  notes: string;
  /** Generated dimensions left off the sheet, by id. */
  hidden: string[];
  added: DrawingExtraDimension[];
  /** A tolerance or fit written after one dimension, such as "H7". */
  tolerances: { dimension: string; text: string }[];
}
export interface PartDocument extends DocumentBase {
  kind: 'part'; definitionId: string; origin: Vec3; datumPlanes: DatumPlane[];
  features: PartFeature[]; body: { id: string; featureId: string; color: string } | null;
  ports: Port[]; material: MaterialReference | null; source: PartSource;
  proposals: Proposal<PartChange>[];
  studies?: Study[];
  /** Absent while no process has been chosen. */
  manufacturing?: ManufacturingSetup;
  /** Heat treatment, finish and marking, each absent until decided. */
  fabrication?: FabricationStep[];
  decisions?: Decision[];
  /** Absent until the user changes something about the drawing. */
  drawing?: DrawingSetup;
  /** Present when the user requires the part to be made in one piece, so it is never to
   * be split to fit a machine. The reason may be empty. */
  onePiece?: { reason: string };
  /** Present when the user weighed the real part: its mass in kilograms. A part's weight counts this before any estimate. */
  measuredMassKg?: number;
}
export interface PartReference {
  documentId: string; definitionId: string; revision: number; versionId: string;
  // Optional project-local backing; embedded snapshots remain exact, never latest-version links.
  managed?: ManagedReference;
}
/** What the design asks of a placed library part (a load, a speed or a temperature; the electrical ratings are not stated as a demand), as its author states it. The margin
 * against the part's rating is computed, never stored. A quantity left out is not checked. */
export interface InstanceDemand {
  axialN?: number; shearN?: number; radialN?: number; torqueNm?: number; speedRpm?: number; temperatureC?: number;
  /** The demand is multiplied by this before it is compared with the rating. */
  safetyFactor: number;
}
/** The places in the wiring plan a placed part or a plan node can be tagged for (2.26). The plan finds parts by these and nothing else. */
export const WIRING_ROLES = [
  'controller', 'yaw-driver', 'elbow-driver', 'supply', 'converter', 'fuse', 'stop', 'relay',
  'yaw-end-stop', 'elbow-end-stop', 'yaw-motor', 'elbow-motor', 'servo',
  // The two motion sensors of a wrist control (2.46).
  'hand-sensor', 'forearm-sensor',
] as const;
export type WiringRole = typeof WIRING_ROLES[number];
export interface ShearPlane {
  /** How many planes cut the screw or pin; null counts the parts it holds. */
  count: number | null;
  through: 'threads' | 'shank';
  /** A pin's shear strength, where the designer has a better figure than the table's (2.39). */
  strengthMpa?: number;
}
export interface AssemblyInstance {
  id: string; name: string; reference: PartReference;
  positionMm: Vec3; rotationRad: Vec3; grounded: boolean; demand?: InstanceDemand; metadata: Metadata;
  /** What this component is in the wiring (2.26). Its plan node's tag applies when it has none of its own. */
  wiringRole?: WiringRole;
  /** How a screw or pin is loaded across, where that differs from what its joint shows (2.30). */
  shearPlane?: ShearPlane;
}
/** `static` holds a joint where it is, `driven` is moved by an actuator, `free` moves passively. */
export type MateMotion = 'static' | 'driven' | 'free';
/** What a driven joint has to do, which a motor that drives it is checked against. Null means not stated. */
export interface MateDrive {
  rotationRadPerS: number | null; translationMmPerS: number | null;
  rotationRad: [number, number] | null; translationMm: [number, number] | null;
}
/** A slider that rides a rack turned by a pinion: its travel is the pinion's turn times its radius.
 * `mateId` is the revolute mate of the pinion. `opposite` slides the other way, so the two jaws of a
 * parallel gripper open and close together on one pinion. */
export interface MateCoupling { mateId: string; pinionRadiusMm: number; opposite?: boolean }
/** A joint between two instances, solved by `mates.ts`. */
export interface Mate {
  id: string; name: string;
  kind: 'fastened' | 'revolute' | 'slider' | 'cylindrical' | 'planar' | 'unspecified';
  ends: [MateEnd, MateEnd];
  /** How the joint's freedom is used. Null is not declared and reads as free. */
  motion: MateMotion | null;
  limits: { translationMm: [number, number] | null; rotationRad: [number, number] | null } | null;
  /** Only a driven mate carries one. */
  drive?: MateDrive;
  /** Only a slider carries one: it follows the turn of another mate instead of being moved on its own. */
  coupling?: MateCoupling;
  metadata: Metadata;
}
/** `frame` is in part coordinates. Null takes the port's frame, or keeps the saved placement. */
export interface MateEnd { instanceId: string; portId: string | null; frame: Frame | null }
/** An electrical port on one instance. */
export interface PortEnd { instanceId: string; portId: string }
export interface NetPin extends PortEnd { pin: string }
export type SignalType = 'power' | 'ground' | 'signal' | 'data';
/** Pins that are electrically one. With more than two, each is wired from the first. */
export interface Net {
  id: string; name: string; signal: SignalType; gaugeAwg: number; pins: NetPin[];
  /** What each wire of the net carries, in amperes, as the user entered it. Absent until they do: a wire with none has not been checked for heat. */
  currentA?: number;
  /** The temperature rating of the wire's insulation, in degrees Celsius, when it is not the lowest the ampacity table lists. */
  insulationC?: number;
  metadata: Metadata;
}
/** A pin the design leaves unconnected on purpose, with the reason: it is neither floating nor forgotten. */
export interface UnusedPin extends NetPin { reason: string }
/** A point the wire passes, in one instance's part coordinates, so it moves with it. */
export interface RouteWaypoint { instanceId: string; atMm: Vec3 }
/** What the user decided about the wires between two connectors. A null field is automatic. */
export interface CableRoute {
  id: string; ends: [PortEnd, PortEnd];
  via: RouteWaypoint[] | null;
  /** The length every wire of the run is cut to. */
  lengthMm: number | null;
  /** From the cable's datasheet. Null uses an estimate from the wire gauges. */
  minBendRadiusMm: number | null;
  metadata: Metadata;
}
/** How far a node is meant to be modeled. */
export type Fidelity = 'placeholder' | 'approximate' | 'detailed';
/** One entry of the system tree: a subassembly, or a part pinned in the assembly's `parts`.
 * A part may still have no solid. The tree says what the design is made of, not how it is mated. */
export interface SystemNode {
  id: string; parentId: string | null; kind: 'subassembly' | 'part'; name: string; role: string;
  fidelity: Fidelity; fidelitySource: 'template' | 'user';
  part: PartReference | null;
  origin: { templateId: string; templateVersion: number; nodeKey: string; requirementIds: string[] } | null;
  metadata: Metadata;
  /** What the part that stands for this node is in the wiring (2.26). */
  wiringRole?: WiringRole;
}
/** Where a requirement's value came from. */
export type Provenance = 'user-stated' | 'inferred' | 'defaulted';
export interface Requirement {
  id: string; label: string; value: number | string; unit: string | null; provenance: Provenance;
}
/** What the user said they are building, and the requirements recorded from it. */
export interface DesignBrief {
  /** Empty when nothing was said: a starter taken as it is, or requirements added by hand (2.28). */
  statement: string;
  /** The domain template that asked the questions. Null when none applies. */
  templateId: string | null;
  requirements: Requirement[];
}
export type ReferenceKind = 'standard' | 'regulation' | 'datasheet' | 'library-part' | 'advisory-rule';
export type ComplianceState = 'not-checked' | 'meets' | 'does-not-meet' | 'not-applicable';
/** What a link points at, copied from the index entry so the design stays readable
 * on a computer whose index does not have it, and stays pinned to that edition. */
export interface CitedReference {
  entryId: string; kind: ReferenceKind; issuingBody: string; identifier: string;
  edition: string | null; title: string; url: string | null;
}
/** One requirement cross-referenced against one reference, with the recorded judgement. */
export interface ReferenceLink {
  id: string; requirementId: string; reference: CitedReference;
  state: ComplianceState;
  /** Why the state holds. Empty only while the link is not checked. */
  reason: string;
}
/** A value an analysis rests on that the user set, in place of the built-in one. */
export interface Assumption { id: string; label: string; value: number; unit: string | null; reason: string }
/** Where a gripper holds what it picks up, in one instance's part coordinates, so it moves with it. */
export interface GraspPoint { instanceId: string; atMm: Vec3; basis: 'between-jaws' | 'entered' }
/** What meets at a layout point moves about, or along, this unit axis. */
export interface LayoutJoint { kind: 'turns' | 'slides'; axis: Vec3 }
/** A point of the layout, in assembly coordinates and millimetres. */
export interface LayoutPoint {
  id: string; name: string; atMm: Vec3;
  /** Held by the ground or the machine's frame. */
  fixed?: boolean;
  joint?: LayoutJoint;
}
/** A round tube along a link: its outside diameter and its wall. A wall of half the diameter is a solid rod (2.47). */
export interface HollowSection { outerMm: number; wallMm: number }
/** A link between two points, or an envelope standing centred on one. */
export type LayoutShape =
  | { kind: 'link'; from: string; to: string; widthMm: number; thicknessMm: number; hollow?: HollowSection }
  | { kind: 'box'; atId: string; sizeMm: Vec3 };
/** A named part of the plan, drawn before it is designed. */
export interface StandIn {
  id: string; name: string; shape: LayoutShape;
  /** What the user says it weighs. Without one a link is weighed from `kgPerMetre`, else as solid PLA, and a box is left out. */
  massKg?: number;
  /** A link's mass for each metre of its length, from the material it is made of, such as a carbon tube (2.49). */
  kgPerMetre?: number;
  /** The stated mass is a guess to keep room for something not chosen yet, not a part chosen (2.49). */
  allowance?: boolean;
  /** The part designed for it, once one has been started. */
  partId?: string;
  /** The group of the system tree it stands for, which its part is planned under. */
  nodeId?: string;
  /** What a link is made of, from the material table (2.47). Without one it is taken as printed PLA. */
  materialId?: string;
}
/** What a cable is made of. `construction` decides which published pulley sizes and friction apply. */
export type CableConstruction = 'steel-7x7' | 'steel-7x19' | 'hmpe' | 'other';
/** The cable chosen for a tendon. The figures are copied from the library item when it is chosen, so a
 * later library revision does not change them, and the user may type over them. */
export interface CableRope {
  itemId?: string; itemVersion?: string;
  construction?: CableConstruction;
  diameterMm?: number;
  /** The maker's breaking strength, N. */
  breakingN?: number;
}
/** What a cable runs over, or is held by, at one of its points. Ends are anchors and use `holdsN` only. */
export interface CableFitting {
  pointId: string;
  /** A pulley on ball bearings (the default), one on a plain bushing, or a fixed guide the cable slides over. */
  kind?: 'bearing' | 'bushed' | 'guide';
  /** The diameter the cable bends round, mm. Without one the point is taken as it is. */
  diameterMm?: number;
  /** Pass the other side of the pulley than the bend of the drawing suggests. */
  otherSide?: boolean;
  /** The share of the tension a pulley passes on. */
  efficiency?: number;
  /** The friction coefficient of a fixed guide. */
  friction?: number;
  /** What the pulley or anchor holds, N. */
  holdsN?: number;
}
/** A cable wound on a drum at its first point by the motor of a turning joint: the tension then follows what that joint holds. */
export interface CableDrive {
  /** The turning joint whose motor winds the cable. */
  pointId: string;
  /** The drum the cable winds on at its first point, mm. */
  drumDiameterMm: number;
}
/** A tensioned cable from its first point, over the pulleys between, to its last. */
export interface LayoutCable {
  id: string; name: string; via: string[];
  /** The tension at the first point. A cable with a `drive` has none of its own: the motor sets it. */
  tensionN: number;
  drive?: CableDrive;
  rope?: CableRope;
  /** The share of the cable's breaking strength its end fittings hold. */
  terminationShare?: number;
  /** The design factor on the cable's strength. */
  safetyFactor?: number;
  fittings?: CableFitting[];
  /** The cable's mass for each metre of its length, so that its run is weighed (2.49). */
  kgPerMetre?: number;
}
export interface Layout {
  points: LayoutPoint[]; standIns: StandIn[]; cables: LayoutCable[];
  /** What the whole machine may weigh, kg, where the design states no weight limit (2.49). */
  massTargetKg?: number;
}
export interface AssemblyDocument extends DocumentBase {
  /** The other arm's reference where a design holds both arms (2.55): `measuredReference` is the first one measured, and each says which arm it is in `arm`. */
  otherReference?: MeasuredReference;
  brief?: DesignBrief;
  referenceLinks?: ReferenceLink[];
  assumptions?: Assumption[];
  kind: 'assembly'; parts: PartDocument[]; instances: AssemblyInstance[]; mates: Mate[];
  // Wiring: nets say what is connected, routes say where the wire runs.
  nets: Net[]; routes: CableRoute[];
  /** Pins left unconnected on purpose (2.25). A pin is on a net or here, never both. */
  unusedPins?: UnusedPin[];
  // Parents come before their children.
  nodes: SystemNode[];
  // Informational relationship records, never a claim of solved assembly constraints.
  relationships: { id: string; kind: 'reference'; instanceIds: string[]; metadata: Metadata }[];
  proposals: Proposal<AssemblyChange>[];
  studies?: Study[];
  decisions?: Decision[];
  /** The machine drawn as joint points, stand-ins and tension cables (2.31). */
  layout?: Layout;
  /** Where the gripper holds a part: what the motor check reads the payload lever from. */
  graspPoint?: GraspPoint;
  /** The person's wrist opens and closes the gripper (2.46). */
  wristControl?: WristControl;
  /** The person this is designed for, and the part of their body, when it was started from the body outline (2.50). */
  person?: PersonBrief;
  /** The load a person holds in the hand when the motors of an arm are checked for lifting, kg (2.52). Left out, it is 25 lb. */
  liftLoadKg?: number;
}
/** The main regions of the body the outline offers, each one a place to design for. */
export const BODY_REGIONS = ['head-neck', 'shoulder', 'upper-arm', 'elbow', 'forearm', 'wrist', 'hand', 'trunk', 'hip', 'thigh', 'knee', 'lower-leg', 'foot'] as const;
export type BodyRegionId = typeof BODY_REGIONS[number];
/** The regions there is one of: every other has a left and a right. */
export const UNPAIRED_REGIONS: readonly BodyRegionId[] = ['head-neck', 'trunk'];
/** The regions that are an arm and those that are a leg: each group takes its own side. */
export const ARM_REGIONS: readonly BodyRegionId[] = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'wrist', 'hand'];
export const LEG_REGIONS: readonly BodyRegionId[] = ['hip', 'thigh', 'knee', 'lower-leg', 'foot'];
/** Which side of the body: one, or both. */
export type BodySide = 'left' | 'right' | 'both';
/** What a design for a person starts from: the regions picked on the body outline, each once and from the head down, the side
 * of the arms when any region is an arm region and the side of the legs when any is a leg region (each null where none is),
 * and the standing height the standard proportions are scaled to, in millimetres. The head and neck and the chest and back
 * have no side. Before 2.55 one `side` served both. */
export interface PersonBrief {
  regions: BodyRegionId[];
  arms: BodySide | null;
  legs: BodySide | null;
  heightMm: number;
}
/** Two motion sensors, one on the back of the hand and one on the forearm, whose angle between them is the wrist's.
 * A wrist raised to `openAboveRad` for `openHoldS` opens the gripper, one lowered to `closeBelowRad` closes it, and
 * between the two the gripper stays as it is. The angle is up (back of the hand toward the forearm) when positive. */
export interface WristControl {
  handSensorId: string;
  forearmSensorId: string;
  openAboveRad: number;
  closeBelowRad: number;
  openHoldS: number;
}
export type CadDocument = PartDocument | AssemblyDocument;
export interface DocumentFile {
  format: 'mechaflow-cad.document'; schema_version: typeof DOCUMENT_SCHEMA_VERSION; document: CadDocument;
  metadata: Metadata; extensions: Metadata;
}
export const nativeExtension = (document: CadDocument): string => document.kind === 'part' ? '.mfpart.json' : '.mfassembly.json';
export const identity = (): string => crypto.randomUUID();
export function newPart(name = 'Untitled part'): PartDocument {
  return { kind: 'part', id: identity(), definitionId: identity(), revision: 1, versionId: identity(), name, units: 'mm', metadata: {}, origin: [0, 0, 0],
    datumPlanes: (['XY', 'XZ', 'YZ'] as const).map(plane => ({ id: identity(), name: plane, plane })), features: [], body: null, ports: [], material: null, source: { kind: 'custom' }, proposals: [] };
}
export function newAssembly(name = 'Untitled assembly'): AssemblyDocument {
  return { kind: 'assembly', id: identity(), revision: 1, versionId: identity(), name, units: 'mm', metadata: {}, parts: [], instances: [], mates: [], nets: [], routes: [], nodes: [], relationships: [], proposals: [] };
}
export function referenceTo(part: PartDocument): PartReference {
  return { documentId: part.id, definitionId: part.definitionId, revision: part.revision, versionId: part.versionId };
}
export function sameReference(a: PartReference, b: PartReference): boolean {
  return a.documentId === b.documentId && a.definitionId === b.definitionId && a.revision === b.revision && a.versionId === b.versionId;
}
export function resolvePart(assembly: AssemblyDocument, reference: PartReference): PartDocument {
  const candidates = assembly.parts.filter(p => p.id === reference.documentId);
  const exact = candidates.find(p => sameReference(referenceTo(p), reference));
  if (exact) return exact;
  throw Error(candidates.length ? `Outdated/version-mismatched part reference: ${reference.documentId} revision ${reference.revision}.` : `Missing part reference: ${reference.documentId}.`);
}

export function insertPart(assembly: AssemblyDocument, part: PartDocument, positionMm: Vec3 = [0, 0, 0], rotationRad: Vec3 = [0, 0, 0]): AssemblyDocument {
  if (!part.body) throw Error('Insert requires a saved part with a solid body.');
  const next = structuredClone(assembly), snapshot = structuredClone(part);
  const existing = next.parts.find(p => p.id === part.id && p.versionId === part.versionId);
  if (existing && !sameDocument(existing, snapshot)) throw Error('Conflicting content for the same pinned part version.');
  if (!existing) next.parts.push(snapshot);
  next.instances.push({ id: identity(), name: part.name, reference: referenceTo(part), positionMm: [...positionMm], rotationRad: [...rotationRad], grounded: false, metadata: {} });
  next.revision++; next.versionId = identity();
  return carryMarks(next, snapshot);
}
export interface PartEdit {
  assemblyId: string; assemblyVersionId: string; instanceId: string;
  base: PartReference; draft: PartDocument;
}
export function beginPartEdit(assembly: AssemblyDocument, instanceId: string): PartEdit {
  const instance = assembly.instances.find(i => i.id === instanceId);
  if (!instance) throw Error('Select an assembly instance to open its part.');
  return { assemblyId: assembly.id, assemblyVersionId: assembly.versionId, instanceId, base: structuredClone(instance.reference), draft: structuredClone(resolvePart(assembly, instance.reference)) };
}
/** Explicit apply boundary. Updates all instances of exactly the edited pinned version, only in this assembly. */
export function applyPartEdit(assembly: AssemblyDocument, edit: PartEdit, savedPart: PartDocument): AssemblyDocument {
  const instance = assembly.instances.find(i => i.id === edit.instanceId);
  if (assembly.id !== edit.assemblyId || assembly.versionId !== edit.assemblyVersionId || !instance || !sameReference(instance.reference, edit.base)) throw Error('The originating assembly changed; reopen the part before applying.');
  if (savedPart.id !== edit.base.documentId || savedPart.definitionId !== edit.base.definitionId || savedPart.revision !== edit.base.revision + 1 || savedPart.versionId === edit.base.versionId || !savedPart.body) throw Error('Save-return requires the next saved version of the edited solid part.');
  const next = structuredClone(assembly);
  next.parts = next.parts.filter(p => !sameReference(referenceTo(p), edit.base));
  next.parts.push(structuredClone(savedPart));
  next.instances = next.instances.map(i => sameReference(i.reference, edit.base) ? { ...i, reference: referenceTo(savedPart) } : i);
  next.revision++; next.versionId = identity();
  return next;
}
export function saveRevision<T extends CadDocument>(draft: T): T {
  const next = structuredClone(draft); next.revision++; next.versionId = identity(); return next;
}
/** Whether two copies hold the same thing. One may be marked as worn and the other not. */
export const sameDocument = (a: CadDocument, b: CadDocument): boolean => canonicalJson(withoutMark(a)) === canonicalJson(withoutMark(b));
// Object-key ordering must not turn identical imported metadata into a false version conflict.
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
}
