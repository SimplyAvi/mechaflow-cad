import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Vector3 } from 'three';
import { pendingProposals } from './proposals';
import { lengthFieldText, typedLength } from '../units/typedLength';
import { pinGradeName, pinTypes } from '../library/pinStandards';
import { standardName, seatMade } from '../library/standards';
import { fittingDesignation } from '../library/fittingStandards';
import { keyStandardNames, ringStandardNames } from '../library/shaftStandards';
import { sealLabel } from '../library/seals';
import type { GeometryKernel } from '../kernel/client';
import { edgeKey, faceKey, fromFaceUV, heldPositions, holdCenter, sameDirection, type EdgeDatum } from '../kernel/references';
import { kernelPart, type KernelFace, type KernelPart, type KernelSolid } from '../kernel/types';
import { lengthFromMm } from '../lib/visualAuthoring';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from './commandStack';
import { placesOn, useConnectorEditor } from './useConnectorEditor';
import type { AuthoringUnit } from '../types';
import { documentSolids, needsKernel } from './documentAdapter';
import { sharedView, type LibraryView } from '../library/view';
import { isBoss, resolvePart, type FaceReference, type LoftFeature, type ModifierFeature, type PartDocument, type BossFeature, isStandardPart, identity } from './documents';
import type { DraftKind } from './featureDraft';
import { featurePreview } from './featurePreview';
import { freedomMarks, withSuggestion, type Suggestion } from './fullyDefine';
import { useFullyDefine } from './useFullyDefine';
import { partMiddle } from './partSolid';
import { loftOrder } from './loft';
import { normalFrame, planeFramesOf, planeKeyOf, squareOver } from './planes';
import { mateTree } from './mates';
import { featureSize, type PlaneFrame, type SketchPlane, type SolidFeature, type SolidPart, type Vec3 } from './model';
import {
  extrudeSketch, modeledBase, openSketch, partVisibility, profileChoices, putModifier, removeSketch, setExtrusionDepth, setPartVisibility, settleHoles, sketchOf, sketchesOf, waitingSketches, isPlaced,
  type VisibilityTarget,
} from './partAuthoring';
import { axisChoices, revolveAxis, revolveSweep, sweepGuide } from './revolve';
import type { UV } from './profile';
import { kernelEdge, kernelFace, preselect, type Preselection } from './preselection';
import type { DimensionContent } from './ProjectedDimensions';
import { constraintProblem, dimensionValue, measureDimension, sameDimension, withConstraint, withDimension } from './sketchConstraints';
import {
  addPoint, closeLoop, deleteElements, endShape, finishSketch, heldRelations, HEXAGON, inferRelations, isDrawTool, isRim, newDraft, newSketch, removeItem, sizedShape, snapClick,
  tieRelations, withHeldRelations, withJoins,
  type Draft, type PolygonShape, type SketchTool,
} from './sketchDraft';
import { elementAt, elementKind, elementNames, entityOf, entityPoints, pointUv, profileOf } from './sketchGeometry';
import { closedProfile } from './profile';
import { facing, relationMarks, sketchLabel, sketchLabels, withPlacement } from './sketchLabels';
import { emptyPresentation, planePoint, type SketchPresentation } from './SketchScene';
import { ORIGIN, type ConstraintKind, type EdgeReference, type RevolveFeature, type SketchDimension, type SketchFeature } from './documents';
import { loadedSolver, loadSketchSolver, type Pull, type SketchAnalysis, type SketchSolver } from './sketchSolver';
import type { SelectionFilter } from './SceneController';
import { solidTopology } from './topology';
import { noHighlight, type Highlight } from './TopologyScene';
import { faceLabels } from './topologyLabels';
import { createStudy, studyFor, subjectOf } from './studies';
import { useAssembly } from './useAssembly';
import { DEFAULT_UNIT_SYSTEM, effectiveLengthUnit, unitsFor, type UnitSystem } from '../units/units';
import type { Documents } from './useDocuments';
import { atRisk } from './documentTab';
import { featureFrom, isPlacedDraft, type AuthoredFeature } from './featureDraft';
import { edgeDistance, partBefore, useFeatureEditor } from './useFeatureEditor';
import { useKernel, type KernelJob } from './useKernel';
import { joinSaid, seatTrials, type WithFitNote } from '../library/holeFit';
import { usePlacement, type PlaceVia } from './usePlacement';
import type { PlaceSource } from './placeSources';
import type { StudyFaces } from '../solver/spec';

/** `element` narrows a selected solid to one of its faces or edges. */
export type Selection = { kind: 'solid' | 'sketch' | 'plane' | 'feature' | 'mate' | 'port'; id: string; element?: string } | null;
/** One undoable moment of a sketch. The tool travels with it, because the clicks of
 * an unfinished shape only mean something to the tool that took them. */
interface SketchState { draft: Draft; tool: SketchTool }
/** A sketch in progress. Without a place the user is still choosing one. */
export interface SketchSession {
  /** What the plane is known by: a datum plane's or plane feature's id, or the sketch's own for
   * one on a face. */
  planeId: string | null; draft: Draft | null; editing: boolean;
  /** Started by Cut, so finishing it asks how far to cut. */
  forCut: boolean;
  /** For a sketch on a face: where it lies and what the face is called. */
  face?: { frame: PlaneFrame; name: string };
  /** Undo inside the sketch. Finishing turns the whole sketch into one document step. */
  history: CommandStack<SketchState>;
}
/** `extrude` makes one from the waiting sketch; `depth` changes one already made. */
export type FeaturePanel = 'depth' | 'extrude' | 'dimension' | null;

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
export const lengthText = (valueMm: number, units: AuthoringUnit) => format(lengthFromMm(valueMm, units));
export const sizeText = (part: SolidPart, units: AuthoringUnit) =>
  `${featureSize(part.feature).map(value => lengthText(value, units)).join(' × ')} ${units}`;

/** A feature's size in one line. */
export function featureDetail(feature: AuthoredFeature | BossFeature, units: AuthoringUnit): string {
  const length = (valueMm: number) => `${lengthText(valueMm, units)} ${units}`;
  if (feature.kind === 'extrude') return length(feature.depthMm);
  if (feature.kind === 'revolve') return `${feature.angleDeg}°`;
  if (feature.kind === 'loft') return `${feature.sketchIds.length} profiles`;
  if (feature.kind === 'fastener') {
    const { standard } = feature;
    if (standard.component === 'pin') return `${pinTypes[standard.type].standard}, ${pinGradeName(standard.grade)}`;
    if (standard.component !== 'screw') return fittingDesignation(standard);
    return `${standardName(standard.type, standard.thread)}, ${standard.grade === 'tapping' ? 'hardened' : standard.grade}`;
  }
  if (feature.kind === 'seal-groove') return `${sealLabel(feature.seal)}, ${feature.placement.on === 'face' ? 'face groove' : 'groove round a shaft or bore'}`;
  if (feature.kind === 'plane') return feature.definition.kind === 'offset' ? `Offset ${length(feature.definition.offsetMm)}` : 'Through 3 points';
  if (feature.kind === 'thread') return `${feature.designation}, ${feature.lengthMm === null ? 'full length' : `${length(feature.lengthMm)} long`}`;
  // The tree shows what comes before the comma, so that is the short of it.
  if (feature.kind === 'keyway') return `${length(feature.standard.lengthMm)} key, ${keyStandardNames[feature.standard.standard]} form ${feature.standard.form}`;
  if (feature.kind === 'ring-groove') return `${ringStandardNames[feature.standard.standard]}, groove ${length(feature.atMm)} from the end`;
  if (feature.kind === 'coupling-seat') return `${length(feature.standard.boreMm)} end, for a ${length(feature.standard.sizeMm)} coupling`;
  if (feature.kind === 'bearing-seat') {
    // The design tree shows what is before the first comma, beside a name that already says it is a seat.
    return `${feature.standard.designation}, ${feature.seat === 'bore' ? 'in a bore' : `on a shaft, ${feature.atMm > 0 ? `${length(feature.atMm)} from the end` : 'at the end'}`}`;
  }
  if (feature.kind === 'pattern') {
    const { layout } = feature;
    if (layout.kind === 'mirror') return 'Mirrored';
    if (layout.kind === 'circular') return `${layout.count} copies, ${format(layout.angleDeg)}°`;
    return `${layout.count}${layout.second ? ` × ${layout.second.count}` : ''} copies, ${length(layout.spacingMm)}`;
  }
  if (feature.kind === 'fillet' || feature.kind === 'chamfer') {
    const edges = `${feature.edges.length} ${feature.edges.length === 1 ? 'edge' : 'edges'}`;
    return feature.kind === 'fillet' ? `R ${length(feature.radiusMm)}, ${edges}` : `${length(feature.distanceMm)}, ${edges}`;
  }
  const depth = feature.depthMm === null ? 'through' : `${length(feature.depthMm)} deep`;
  if (feature.kind !== 'hole') return depth.replace(/^t/, 'T');
  const seat = seatMade(feature.diameterMm, feature.standard);
  return `⌀ ${length(feature.diameterMm)}, ${depth}${seat ? `, ${seat.kind}` : ''}`;
}

/** Short identities for kernel solids, so the scene can tell when one has changed. */
const revisions = new WeakMap<KernelSolid, string>();
let revision = 0;
const revisionOf = (solid: KernelSolid) => {
  if (!revisions.has(solid)) revisions.set(solid, `solid-${++revision}`);
  return revisions.get(solid)!;
};

/** Why two picks make no dimension. */
function noDimension(sketch: SketchFeature, a: string, b: string): string {
  const round = [a, b].some(id => ['circle', 'arc'].includes(elementKind(sketch, id) ?? ''));
  return round ? 'A distance to the edge of a circle or arc is not supported yet. Pick its center instead.'
    : 'These already touch, so there is no distance between them.';
}

/** What dragging `id` to `to`, grabbed at `from`, pulls on. A circle's edge sets its size, unless
 * that is among the `sized`; everything else is carried along. */
function pullOn(sketch: SketchFeature, id: string, from: UV, to: UV, sized: ReadonlySet<string>): Pull {
  const entity = entityOf(sketch, id);
  if (entity?.kind === 'circle' && !sized.has(id)) {
    const [u, v] = pointUv(sketch, entity.center);
    return { radius: [entity.id, Math.max(0.1, Math.round(Math.hypot(to[0] - u, to[1] - v)))] };
  }
  const by = [to[0] - from[0], to[1] - from[1]];
  // A point lands on the grid; a curve moves by whole steps, which keeps its size.
  if (!entity) {
    const [u, v] = pointUv(sketch, id);
    return { points: [[id, [Math.round(u + by[0]), Math.round(v + by[1])]]] };
  }
  return { points: entityPoints(entity).map(point => {
    const [u, v] = pointUv(sketch, point);
    return [point, [u + Math.round(by[0]), v + Math.round(by[1])]];
  }) };
}

/** The edges of the prism a sketch would make at this depth, as polylines. */
function prismOutline(sketch: SketchFeature, plane: PlaneFrame, depthMm: number): { lines: Vec3[][]; middle: Vec3 } | null {
  try {
    const outline = closedProfile(profileOf(sketch));
    const at = ([u, v]: readonly [number, number], depth: number): Vec3 => planePoint(plane, u, v).addScaledVector(new Vector3(...plane.n), depth).toArray();
    const rings = [outline.points, ...outline.holes];
    const corners = new Set(sketch.entities.flatMap(entity => entity.kind === 'circle' ? [] : [entity.start, entity.end]));
    const lines = rings.flatMap(ring => [0, depthMm].map(depth => [...ring, ring[0]].map(point => at(point, depth))));
    for (const point of sketch.points) if (corners.has(point.id)) lines.push([at(point.uv, 0), at(point.uv, depthMm)]);
    const points = outline.points;
    const middle: [number, number] = [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
    return { lines, middle: at(middle, depthMm) };
  } catch {
    return null;
  }
}

/** The part a half-typed feature would make, once the typing pauses. */
function useDrafted(candidate: KernelPart | null): KernelPart | null {
  const [drafted, setDrafted] = useState<{ key: string; part: KernelPart } | null>(null);
  const key = candidate ? JSON.stringify(candidate) : '';
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => setDrafted({ key, part: JSON.parse(key) as KernelPart }), 200);
    return () => clearTimeout(timer);
  }, [key]);
  return key && drafted?.key === key ? drafted.part : null;
}

/** The solver loads once, on first use of the workspace, and may fail to. */
function useSolver() {
  const [solver, setSolver] = useState<SketchSolver | null>(loadedSolver);
  const [failed, setFailed] = useState(false);
  const [attempts, setAttempts] = useState(0);
  useEffect(() => {
    let live = true;
    loadSketchSolver().then(
      ready => { if (live) setSolver(() => ready); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [attempts]);
  const retry = () => { setFailed(false); setAttempts(count => count + 1); };
  return { solver, solverStatus: solver ? 'ready' as const : failed ? 'failed' as const : 'loading' as const, retrySolver: retry };
}

/** A copy of the active document to make. Body measurements leave only when chosen. */
interface Write { how: 'save' | 'download' | 'exportDevice'; includeMeasurements: boolean }

/** Selection, sketching and feature editing for the active document. No rendering. */
export function useModeling(documents: Documents, createKernel?: () => GeometryKernel, library: LibraryView = sharedView, system?: UnitSystem, checkTrials: PartDocument[] = []) {
  const document = documents.active?.file.document;
  const documentId = document?.id ?? '';
  const part = document?.kind === 'part' ? document : undefined;
  // What lengths are shown in: the document's own choice, or the project's system's usual one when the system does not have it.
  const units = system && document ? effectiveLengthUnit(system, document.units) : document?.units ?? 'mm';
  const visibility = useMemo(() => part && partVisibility(part), [part]);
  const [selection, setSelection] = useState<Selection>(null);
  const [session, setSession] = useState<SketchSession | null>(null);
  const sketching = session !== null;
  const [problem, setProblem] = useState('');

  /** Run an authoring step; a refused one leaves everything as it was, says why and returns false. */
  const attempt = (step: () => void): boolean => {
    try {
      step();
      setProblem('');
      return true;
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };

  const [panel, setPanel] = useState<FeaturePanel>(null);
  const [tool, setTool] = useState<SketchTool>('line');
  const [filter, setFilterState] = useState<SelectionFilter>('body');
  const [polygon, setPolygon] = useState<PolygonShape>(HEXAGON);
  /** Sketch elements chosen for the next constraint or dimension. */
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<SketchDimension | null>(null);
  /** Where on the sketch a new dimension was put. */
  const [placed, setPlaced] = useState<UV | null>(null);
  /** The sketch as a drag shows it, before it is let go. */
  const [dragged, setDragged] = useState<SketchFeature | null>(null);
  const drag = useRef<{ id: string; from: UV; base: SketchFeature; moved: SketchFeature | null } | null>(null);
  /** The first character of a size being typed over the drawing. */
  const [entry, setEntry] = useState<string | null>(null);
  /** Whether the typed-coordinate form is out. It stays out once asked for. */
  const [coordinates, setCoordinates] = useState(false);
  const [coordinatesAsked, setCoordinatesAsked] = useState(0);
  const enterCoordinates = () => {
    setCoordinates(true);
    setCoordinatesAsked(count => count + 1);
  };
  const [depthText, setDepthText] = useState('');
  // The planes carry no labels, so pointing at a plane button lights up its plane.
  const [previewPlane, setPreviewPlane] = useState<string | null>(null);
  const { solver, solverStatus, retrySolver } = useSolver();
  /** Fully define, asked for on the sketch being drawn. */
  const defining = useFullyDefine(solver, session?.draft?.sketch);
  // The edge or face under the pointer or focus in a list, marked on the model.
  const [preview, setPreview] = useState<Highlight>(noHighlight);
  const editor = useFeatureEditor(documents, part, units);
  const connector = useConnectorEditor(documents, part, units);
  /** The face or edge a new hole or blend starts with, until the kernel can name it. */
  const [preselected, setPreselected] = useState<Preselection | null>(null);
  /** A write asked for while the part was still rebuilding. */
  const [writing, setWriting] = useState<Write | null>(null);

  /** Whose study the study panel shows: a component, or the part itself (null). */
  const [studying, setStudying] = useState<{ instanceId: string | null } | null>(null);

  // Selection, drafts and editors belong to one document.
  const [owner, setOwner] = useState(documentId);
  if (owner !== documentId) {
    setOwner(documentId);
    setSelection(null);
    setSession(null);
    setPanel(null);
    setPicked([]);
    setTarget(null);
    setPlaced(null);
    setDragged(null);
    setEntry(null);
    setProblem('');
    setPreview(noHighlight);
    connector.close();
    setStudying(null);
    setPreselected(null);
    setWriting(null);
    defining.reset();
  }

  // The waiting sketch an extrude, revolve or cut takes: the one picked, else the newest.
  const openOne = part && ((selection?.kind === 'sketch' ? waitingSketches(part).find(item => item.id === selection.id) : undefined) ?? openSketch(part));
  // What cuts, holes, blends and face sketches work on: the solid's first feature, if modeled here.
  const base = part && modeledBase(part);
  // Choosing where to draw, and there is a solid with faces to draw on.
  const choosingFace = Boolean(base && session && !session.editing && !session.draft?.sketch.points.length && !session.draft?.pending.length);
  // The sketch commands act on: the one picked, else one waiting to be used, else the first.
  const sketch = part && (sketchesOf(part).find(item => selection?.kind === 'sketch' && item.id === selection.id) ?? openOne ?? sketchOf(part));

  const withFitNote: WithFitNote = (made, said) => joinSaid(made, said, library, rebuilt, unitsFor(system ?? DEFAULT_UNIT_SYSTEM));
  const placement = usePlacement(documents, { attempt, withFitNote, onPlaced: id => select({ kind: 'solid', id }), onAbandon: (owner, back) => documents.discardStarted(owner, back), locked: sketching });
  // A part in hand is drawn, and built, as though it were already in the assembly.
  const holding = placement.assembly;

  // Parts with cuts, holes or blends are rebuilt by the geometry kernel.
  const picking = editor.draft && editor.draft.kind !== 'cut' && editor.draft.kind !== 'revolve' && editor.draft.kind !== 'loft' && editor.draft.kind !== 'fastener' ? editor.draft : null;
  // A study binds to named faces and process rules are checked on them, so those parts are built by the kernel too.
  const studied = studying?.instanceId;
  const jobs = useMemo(() => {
    const list: KernelJob[] = [];
    const exact = (used: PartDocument, instanceId: string | null) => needsKernel(used)
      || (used.features.some(isBoss) && !isStandardPart(used)
        && (Boolean(used.manufacturing) || Boolean(document && (studyFor(document, instanceId) || studied === instanceId))));
    if (part && exact(part, null)) list.push({ id: part.id, part: kernelPart(part) });
    if (document?.kind === 'assembly') {
      const assembly = holding ?? document;
      for (const instance of assembly.instances) {
        const used = resolvePart(assembly, instance.reference);
        if (exact(used, instance.id) && !list.some(job => job.id === used.versionId)) list.push({ id: used.versionId, part: kernelPart(used) });
      }
      // What a waiting proposal would add is drawn before it is accepted, so it is built too.
      for (const used of pendingProposals(document).flatMap(proposal => proposal.changes)
        .flatMap(change => 'collection' in change && change.collection === 'parts' && !change.before && change.after ? [change.after] : [])) {
        if (needsKernel(used) && !list.some(job => job.id === used.versionId)) list.push({ id: used.versionId, part: kernelPart(used) });
      }
    }
    return list;
  }, [document, holding, part, studied]);
  // A seat is offered to the bearing joined to it only once the part is built that way.
  const trials = useMemo(() => document?.kind === 'assembly' ? seatTrials(holding ?? document, library).map((made): KernelJob => ({ id: made.versionId, part: kernelPart(made) })) : [], [document, holding, library]);
  // A check offers a change only once the parts it would make are built that way.
  const trialJobs = useMemo(() => checkTrials.map((made): KernelJob => ({ id: made.versionId, part: kernelPart(made) })), [checkTrials]);
  // A connector sits on a face of the finished solid; an imported solid has no exact faces.
  const placing = connector.draft !== null && Boolean(base);
  const pickJob = useMemo(() => part && (picking || placing || choosingFace) ? { id: `${part.id}:pick`, part: picking ? partBefore(part, picking.id) : kernelPart(part) } : null, [part, picking?.id, picking?.kind, placing, choosingFace]); // eslint-disable-line react-hooks/exhaustive-deps -- typing in the panel changes nothing the kernel reads.
  // A hole, seat or blend is built as it is being sized, so it is seen before it is made.
  const candidate = useMemo(() => {
    // Planes, patterns and threads show themselves as outlines; only these are built ahead.
    if (!part || (picking?.kind !== 'hole' && picking?.kind !== 'bearing-seat' && picking?.kind !== 'fillet' && picking?.kind !== 'chamfer')) return null;
    try {
      const id = picking.id ?? `preview-${picking.kind}`;
      // None of them reads a plane's frame.
      return { id, part: kernelPart(putModifier(part, { ...featureFrom(picking, part, units, new Map()) as ModifierFeature, id })) };
    } catch {
      return null;
    }
  }, [part, picking, units]);
  const drafted = useDrafted(candidate?.part ?? null);
  const previewJob = useMemo(() => part && drafted ? { id: `${part.id}:preview`, part: drafted } : null, [part?.id, drafted]); // eslint-disable-line react-hooks/exhaustive-deps -- only the part's identity names the job.
  const kernel = useKernel([...jobs, ...pickJob ? [pickJob] : [], ...previewJob ? [previewJob] : [], ...trials, ...trialJobs], createKernel);

  const rebuilds = jobs.map(job => kernel.rebuild(job));
  const pickRebuild = pickJob && kernel.rebuild(pickJob);
  const solidFrom = (rebuild: ReturnType<typeof kernel.rebuild>) => rebuild.status === 'ready' ? rebuild.evaluation.solid
    : rebuild.status === 'building' ? rebuild.previous?.solid : null;
  const topology = pickRebuild ? solidFrom(pickRebuild) ?? null : null;
  // Not from the solid of an earlier panel, which is shown while this one builds.
  const exactTopology = pickRebuild?.status === 'ready' ? topology : null;
  const exactSolids = rebuilds.map(rebuild => solidFrom(rebuild) ?? null);
  const tried = trials.map(job => ({ id: job.id, rebuild: kernel.rebuild(job) }));
  const checked = trialJobs.map(job => ({ id: job.id, rebuild: kernel.rebuild(job) }));
  const all = [...rebuilds, ...pickRebuild ? [pickRebuild] : []];
  const building = all.some(rebuild => rebuild.status === 'building');
  // The parts the kernel is building now, by their jobs' ids.
  const underway = jobs.filter((_, i) => rebuilds[i].status === 'building').map(job => job.id);
  const kernelError = all.flatMap(rebuild => rebuild.status === 'unavailable' ? [rebuild.message] : [])[0] ?? '';
  // The first feature of the open part that no longer rebuilds.
  const own = part && jobs.some(job => job.id === part.id) ? rebuilds[jobs.findIndex(job => job.id === part.id)] : null;
  const failure = own?.status === 'ready' ? own.evaluation.failure : null;
  // A hole held off edges moves when they do. Its recorded position follows once the part
  // is rebuilt, and the part is written out only then. One that is as it was saved is left so.
  const held = Boolean(part?.features.some(item => isPlaced(item) && heldPositions(item.metadata).length));
  const unsaved = Boolean(documents.active && atRisk(documents.active));
  const settled = useMemo(() => part && unsaved && own?.status === 'ready' ? settleHoles(part, own.evaluation.holes) : part, [part, unsaved, own]);
  const settling = held && unsaved && (own?.status === 'building' || settled !== part);
  useEffect(() => {
    // A feature being checked is applied to the part it was checked on.
    if (settled && settled !== part && !editor.checking) documents.settle(settled);
  }, [settled, part, editor.checking]); // eslint-disable-line react-hooks/exhaustive-deps -- settling replaces the active document's content only.
  const send = ({ how, includeMeasurements }: Write) => void (how === 'save' ? documents.save() : documents[how](includeMeasurements));
  const write = (how: Write['how'], includeMeasurements = false) => {
    if (settling) {
      setWriting({ how, includeMeasurements });
      documents.announce('Finishing the rebuild first…');
    } else send({ how, includeMeasurements });
  };
  useEffect(() => {
    if (!writing || settling) return;
    setWriting(null);
    send(writing);
  }, [writing, settling]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once the part has settled, on the document as it is then.
  // The open part with every feature, which `topology` is not while one is being edited.
  const finished = own ? solidFrom(own) ?? null : null;
  // Where each plane is: worked out here where it can be, else where the kernel last put it.
  const evaluated = (rebuild: typeof own) => rebuild?.status === 'ready' ? rebuild.evaluation.planes
    : rebuild?.status === 'building' ? rebuild.previous?.planes : undefined;
  const ownPlanes = evaluated(own), pickPlanes = evaluated(pickRebuild);
  const frames = useMemo(() => part ? planeFramesOf(part, { ...pickPlanes, ...ownPlanes }) : new Map<string, PlaneFrame>(), [part, ownPlanes, pickPlanes]);
  /** Every plane that can be drawn on: the datum planes, then the part's own. `key` is what the
   * scene calls it, which for a datum plane is its name. */
  const planes = useMemo(() => !part ? [] : [
    ...part.datumPlanes.map(plane => ({ key: plane.plane as string, planeId: plane.id, label: plane.plane as string })),
    ...part.features.flatMap(item => item.kind === 'plane' && frames.has(item.id) ? [{ key: item.id, planeId: item.id, label: item.name }] : []),
  ], [part, frames]);

  // Meshes are compared by identity, so the list only changes when a solid does.
  const exactKey = exactSolids.map(solid => solid ? revisionOf(solid) : '').join() + (topology ? revisionOf(topology) : '');
  // A sketch other than the first is drawn against the solid there is.
  const drawingOnSolid = Boolean(part?.body && session && session.draft?.sketch.id !== sketchOf(part)?.id);
  /** The kernel's solid for a part of this document, once it has one. */
  const rebuilt = (used: PartDocument) => {
    const trial = tried.find(item => item.id === used.versionId)?.rebuild;
    if (trial) return trial.status === 'ready' && trial.evaluation.solid ? { solid: trial.evaluation.solid, revision: revisionOf(trial.evaluation.solid), failure: trial.evaluation.failure } : null;
    const job = jobs.findIndex(item => item.id === (document?.kind === 'part' ? used.id : used.versionId));
    const solid = document?.kind === 'part' && topology ? topology : exactSolids[job];
    return solid ? { solid, revision: revisionOf(solid) } : null;
  };
  /** How the kernel's build of a part ended, once it has. */
  const builds = (used: PartDocument) => {
    const rebuild = checked.find(item => item.id === used.versionId)?.rebuild
      ?? rebuilds[jobs.findIndex(item => item.id === (document?.kind === 'part' ? used.id : used.versionId))];
    if (rebuild?.status === 'unavailable') return { unavailable: rebuild.message };
    if (rebuild?.status !== 'ready') return null;
    const { solid, failure } = rebuild.evaluation;
    return { solid, failure: failure?.message ?? null };
  };
  /** A part's named faces, and whether they are known yet, for binding and checking studies. */
  const facesOf = (used: PartDocument): StudyFaces => {
    // An imported primitive has no named faces to lose.
    if (!used.features.some(isBoss)) return { faces: [], known: { keys: new Set() }, solid: null };
    const rebuild = rebuilds[jobs.findIndex(item => item.id === (document?.kind === 'part' ? used.id : used.versionId))];
    if (!rebuild || rebuild.status === 'building') return { faces: [], known: { building: true }, solid: null };
    if (rebuild.status === 'unavailable') return { faces: [], known: { problem: 'Faces cannot be read because the geometry kernel is not running.' }, solid: null };
    const { solid, failure: broken } = rebuild.evaluation;
    const faces = solid ? faceLabels(solid, used) : [];
    return { faces, solid: broken ? null : solid, known: solid && !broken ? { keys: new Set(faces.map(face => face.key)) } : { problem: `${used.name} does not rebuild, so its faces cannot be checked.` } };
  };

  /** Add the study of a part, or open the one it has. */
  const newStudy = (instanceId: string | null) => attempt(() => {
    if (!document) return;
    const made = createStudy(document, instanceId);
    const name = subjectOf(document, instanceId)!.name;
    if (made.document !== document) documents.apply(made.document, 'New study', `Study of ${name} added. Say what holds it and what loads it.`);
    setStudying({ instanceId });
  });

  const assembling = useAssembly(documents, {
    library,
    withFitNote,
    attempt,
    rebuilt,
    selectSolid: id => select(id ? { kind: 'solid', id } : null),
    selectMate: id => select(id ? { kind: 'mate', id } : null),
    place: source => place(source),
    cancelPlacement: placement.cancel,
  });
  /** Take a part in hand. The view is cleared of what would be in its way. */
  const place = (source: PlaceSource, via: PlaceVia = 'insert') => {
    assembling.stopMotion();
    assembling.cancelMate();
    assembling.closeJoin();
    assembling.cancelRange();
    select(null);
    placement.start(source, via);
  };
  // A joint being dragged is shown before it is recorded.
  const displayed = holding ?? assembling.shown ?? document;
  // What each component of the displayed document was last drawn as. A new version of a part has
  // no earlier solid in the kernel, so its component keeps this one on screen while it is built.
  const drawnAs = useRef<{ document: string; features: Map<string, SolidFeature> }>({ document: '', features: new Map() });
  const solids = useMemo(() => {
    if (!displayed) return [];
    // While a profile is drawn the solid would cover it: hide it, or ghost it to place a cut.
    if (sketching && !drawingOnSolid) return [];
    if (displayed.kind === 'part' && !editor.draft && !connector.draft && !sketching && !partVisibility(displayed).body) return [];
    const earlier = drawnAs.current.document === displayed.id ? drawnAs.current.features : new Map<string, SolidFeature>();
    // Only while it is being built: a part the kernel could not build is left out, so its old shape never hides the failure.
    const shown = documentSolids(displayed, rebuilt, (instanceId, used) => underway.includes(used.versionId) ? earlier.get(instanceId) ?? null : null);
    const inHand = placement.carried?.instanceId;
    if (inHand) return shown.map(item => item.id === inHand ? { ...item, carried: true } : item);
    // Solid while its faces are there to be chosen, see-through once something is drawn over it,
    // or while a loft's profiles are chosen from inside it.
    return (sketching && session.draft) || editor.draft?.kind === 'loft' ? shown.map(item => ({ ...item, ghost: true })) : shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- exactKey stands for the kernel's solids.
  }, [displayed, sketching, drawingOnSolid, Boolean(session?.draft), exactKey, underway.join(), editor.draft === null, editor.draft?.kind === 'loft', connector.draft === null]);
  useLayoutEffect(() => {
    if (!displayed) return;
    const features = drawnAs.current.document === displayed.id ? drawnAs.current.features : new Map<string, SolidFeature>();
    for (const solid of solids) if (!solid.proposed) features.set(solid.id, solid.feature);
    drawnAs.current = { document: displayed.id, features };
  }, [displayed, solids]);
  /** What the kernel is building now, by name: the components whose parts are being built, else the open part. */
  const buildingNames = !building ? [] : displayed?.kind === 'assembly'
    ? [...new Set(displayed.instances.filter(instance => underway.includes(resolvePart(displayed, instance.reference).versionId)).map(instance => instance.name))]
    : part ? [part.name] : [];

  const selected = selection?.kind === 'solid' ? solids.find(solid => solid.id === selection.id) : undefined;
  const element = useMemo(() => {
    if (!selected || !selection?.element) return undefined;
    const { faces, edges } = solidTopology(selected.feature);
    const face = faces.find(item => item.key === selection.element);
    if (face) return { key: face.key, type: 'face' as const, label: face.label, value: face.areaMm2, flat: Boolean(face.flat) };
    const edge = edges.find(item => item.key === selection.element);
    return edge && { key: edge.key, type: 'edge' as const, label: edge.label, value: edge.lengthMm };
  }, [selected, selection]);
  const feature = selection?.kind === 'feature' ? part?.features.find(item => item.id === selection.id) : undefined;
  /** The extrusion Edit depth changes: the one selected, else the first. */
  const extrusion = feature?.kind === 'extrude' ? feature : base?.kind === 'extrude' ? base : undefined;
  /** The flat faces a sketch can be drawn on, once the kernel has named them. */
  const faceChoices = useMemo(() => choosingFace && exactTopology && part ? faceLabels(exactTopology, part).filter(face => face.item.normal) : null, [choosingFace, exactTopology, part]);

  /** Where the open connector panel can put it. */
  const places = useMemo(() => connector.draft && part ? placesOn(part, topology) : [], [connector.draft === null, part, topology]); // eslint-disable-line react-hooks/exhaustive-deps -- typing changes no face.

  /** What the drafted depth would make, shown before it is confirmed. */
  const resized = panel === 'depth' ? extrusion : undefined;
  const depthMm = typedLength(depthText, units, resized?.depthMm ?? 10);
  const depthPreview = useMemo(() => {
    if ((panel !== 'depth' && panel !== 'extrude') || !part) return null;
    const id = resized ? resized.sketchId : openOne?.id;
    const drawn = sketchesOf(part).find(item => item.id === id);
    if (!drawn) return null;
    const plane = frames.get(planeKeyOf(drawn));
    if (!plane) return null;
    const valid = Number.isFinite(depthMm) && depthMm > 0 && depthMm <= 100000;
    const outline = prismOutline(drawn, plane, valid ? depthMm : resized?.depthMm ?? 10);
    if (!outline) return null;
    let solids: SolidPart[] = [];
    // A boss added to a solid shows its outline until the kernel joins it.
    if (!resized && valid) {
      try {
        solids = documentSolids(extrudeSketch(part, drawn.id, depthMm)).map(item => ({ ...item, id: 'extrude-preview', proposed: true }));
      } catch {
        solids = [];
      }
    }
    return { ...outline, solids, normal: plane.n, depthMm: valid ? depthMm : null };
  }, [panel, part, resized, openOne, depthMm, frames]);

  // The new edges of the drafted hole or blend, and why it cannot be built.
  const previewed = previewJob && kernel.rebuild(previewJob);
  const fresh = previewed?.status === 'ready' && previewed.evaluation.failure?.featureId !== candidate?.id ? previewed.evaluation.solid : null;
  const previewProblem = previewed?.status === 'ready' && previewed.evaluation.failure?.featureId === candidate?.id ? previewed.evaluation.failure!.message : '';
  /** The bearing seat being drafted, as the kernel cut it, for its load check before it is made. */
  const previewSeat = fresh?.seats?.find(seat => seat.featureId === candidate?.id);
  const newEdges = useMemo(() => {
    if (!fresh || !topology) return [];
    const had = new Set(topology.edges.flatMap(edge => edge.ref ? [edgeKey(edge.ref)] : []));
    return fresh.edges.filter(edge => edge.ref && !had.has(edgeKey(edge.ref))).map(edge =>
      Array.from({ length: edge.points.length / 3 }, (_, i): Vec3 => [edge.points[i * 3], edge.points[i * 3 + 1], edge.points[i * 3 + 2]]));
  }, [fresh, topology]);

  /** The hole's distance from the edge its position is being dimensioned from. */
  const holeEdge = useMemo(() => {
    const drafted = editor.draft;
    if (!isPlacedDraft(drafted) || !drafted.measuring || !drafted.face || !topology) return null;
    const face = topology.faces.find(item => faceKey(item.ref) === faceKey(drafted.face!));
    const edge = topology.edges.find(item => item.ref && edgeKey(item.ref) === edgeKey(drafted.measuring!));
    const center = [drafted.u, drafted.v].map(value => typedLength(value, units)) as [number, number];
    if (!face?.normal || !edge || !center.every(Number.isFinite)) return null;
    const measured = edgeDistance(edge, face.normal, center, face.ref);
    if (!measured) return null;
    const line = [measured.foot, center].map(uv => fromFaceUV(uv, face.normal!, face.center));
    return { ...measured, key: edgeKey(drafted.measuring), from: drafted.measuring, face, center, line, at: line[0].map((value, i) => (value + line[1][i]) / 2) as unknown as Vec3 };
  }, [editor.draft, topology, units]);

  /** A straight edge of the hole's face that its position can be dimensioned from; null when it is not one. */
  const datumOf = (ref: EdgeReference, face: KernelFace): EdgeDatum | null => {
    const edge = topology?.edges.find(item => item.ref && edgeKey(item.ref) === edgeKey(ref));
    return edge && face.normal ? edgeDistance(edge, face.normal, [0, 0], face.ref)?.datum ?? null : null;
  };

  useEffect(() => {
    const drafted = editor.draft;
    if (!isPlacedDraft(drafted) || !drafted.held.length || !drafted.face || !topology) return;
    const face = topology.faces.find(item => faceKey(item.ref) === faceKey(drafted.face!));
    if (!face) return;
    const holds = drafted.held.flatMap(({ edge, distanceMm }) => {
      const datum = datumOf(edge, face);
      return datum ? [{ ...datum, distanceMm }] : [];
    });
    const center = [drafted.u, drafted.v].map(value => typedLength(value, units)) as [number, number];
    const at = holds.length === drafted.held.length ? holdCenter(center, holds) : null;
    if (!at) return;
    const [u, v] = at;
    const next = [lengthFieldText(u, units), lengthFieldText(v, units)] as const;
    if (next[0] !== drafted.u || next[1] !== drafted.v) editor.setCenter(next[0], next[1]);
  }, [editor.draft, topology, units]); // eslint-disable-line react-hooks/exhaustive-deps -- editor's setters only set state.

  /** The edges that go on holding the hole beside one at `datum`: not those that run the same way or are gone. */
  const heldBeside = (datum: EdgeDatum, face: KernelFace) => (isPlacedDraft(editor.draft) ? editor.draft.held : []).flatMap(held => {
    const other = datumOf(held.edge, face);
    return other && !sameDirection(other, datum) ? [{ held, datum: other }] : [];
  });

  /** Start dimensioning the hole's position from an edge of the part. */
  const measureHoleFrom = (ref: EdgeReference) => {
    const drafted = editor.draft, what = drafted?.kind === 'bearing-seat' ? 'seat' : 'hole';
    const face = isPlacedDraft(drafted) && drafted.face && topology?.faces.find(item => faceKey(item.ref) === faceKey(drafted.face!));
    const placed = isPlacedDraft(drafted) && [drafted.u, drafted.v].every(value => Number.isFinite(typedLength(value, units)));
    if (!face || !placed) {
      editor.setProblem(`Place the ${what} on a face before dimensioning it from an edge.`);
      return;
    }
    const datum = datumOf(ref, face);
    if (!datum) {
      editor.setProblem(`Dimension a ${what} from a straight edge that runs along its face.`);
      return;
    }
    if (heldBeside(datum, face).length > 1) {
      editor.setProblem(`Two edges already hold this ${what}. Choose one parallel to either to replace it, or move the ${what} to release both.`);
      return;
    }
    editor.measureFrom(ref);
  };

  /** Move the hole to stand `distanceMm` off the edge it is dimensioned from, on the side it is on, and
   * hold it there. Another edge that holds it goes on doing so, unless the two run the same way. */
  const placeHole = (distanceMm: number) => {
    if (!holeEdge || !isPlacedDraft(editor.draft)) return;
    if (!Number.isFinite(distanceMm) || distanceMm < 0 || distanceMm > 100000) {
      editor.setProblem('Enter a distance of zero or more, up to 100,000 mm.');
      return;
    }
    const signedMm = holeEdge.signedDistanceMm < 0 ? -distanceMm : distanceMm;
    const kept = heldBeside(holeEdge.datum, holeEdge.face);
    const at = holdCenter(holeEdge.center, [...kept.map(item => ({ ...item.datum, distanceMm: item.held.distanceMm })), { ...holeEdge.datum, distanceMm: signedMm }]);
    if (!at) return;
    const others = editor.draft.held.filter(item => edgeKey(item.edge) !== holeEdge.key);
    editor.positionHole([...kept.map(item => item.held), { edge: holeEdge.from, distanceMm: signedMm }], others.length > kept.length, lengthFieldText(at[0], units), lengthFieldText(at[1], units));
  };

  /** Faces and edges marked on the model for the open panel. */
  const highlight = useMemo((): Highlight => {
    if (choosingFace) return { faces: preview.faces, edges: [] };
    if (depthPreview) return { ...noHighlight, preview: depthPreview.lines };
    if (editor.draft && part) {
      const made = featurePreview(editor.draft, { part, solid: topology, frames, units }, preview);
      // The new edges of the drafted feature, and the edge a hole is being dimensioned from.
      const measured = isPlacedDraft(editor.draft) ? holeEdge : null;
      return {
        ...made,
        preview: measured ? [...newEdges, measured.line] : newEdges,
        edges: measured ? [measured.key, ...made.edges] : made.edges,
      };
    }
    const chosen = connector.draft && places.find(place => place.key === connector.draft!.place);
    if (chosen?.ref) {
      const at = [connector.draft!.u, connector.draft!.v].map(value => typedLength(value, units));
      return { faces: [chosen.key], edges: [], circle: at.every(Number.isFinite) ? { center: fromFaceUV(at as [number, number], chosen.normal, chosen.center), normal: chosen.normal, radius: 2.5 } : undefined };
    }
    return noHighlight;
  }, [editor.draft, part, frames, connector.draft, places, preview, topology, units, depthPreview, newEdges, holeEdge, choosingFace]);
  const draft = session?.draft ?? null;
  /** Where the sketch being drawn lies: on its face, or on its plane. */
  const sessionFrame = session?.face?.frame ?? (session?.planeId ? frames.get(session.planeId) : undefined);

  /** Where the size of the hole or blend being drafted is shown, on the model. */
  const onModel = useMemo(() => {
    const edited = editor.draft;
    if (!edited || !topology) return null;
    if (isPlacedDraft(edited)) {
      const face = edited.face && topology.faces.find(item => faceKey(item.ref) === faceKey(edited.face!));
      const at = [edited.u, edited.v].map(value => typedLength(value, units)) as [number, number];
      return face?.normal && at.every(Number.isFinite)
        ? { at: fromFaceUV(at, face.normal, face.center), face: { normal: face.normal, center: face.center } } : null;
    }
    if ((edited.kind !== 'fillet' && edited.kind !== 'chamfer') || !edited.edges.length) return null;
    const edge = topology.edges.find(item => item.ref && edgeKey(item.ref) === edgeKey(edited.edges[0]));
    return edge ? { at: edge.midpoint, face: null } : null;
  }, [editor.draft, topology, units]);

  useEffect(() => {
    if (!preselected || !exactTopology) return;
    // A face that was selected when the sketch was started is where it goes.
    if (choosingFace && !session!.planeId) {
      setPreselected(null);
      const face = preselected.type === 'face' && kernelFace(exactTopology, preselected.key);
      if (face && face.normal) pickFace(face.ref);
      return;
    }
    if (!editor.draft) return;
    setPreselected(null);
    if (preselected.type === 'face') {
      const face = kernelFace(exactTopology, preselected.key);
      // Only a face the feature can start from: round for a thread or a shaft's features, either for a seal groove or
      // a bearing seat, flat for the others.
      const { kind } = editor.draft;
      const either = kind === 'seal-groove' || kind === 'bearing-seat', round = kind === 'thread' || kind === 'keyway' || kind === 'ring-groove' || kind === 'coupling-seat';
      if (face && (either ? face.normal || face.cylinder : round ? face.cylinder : face.normal)) editor.chooseFace(face, undefined, exactTopology);
    } else {
      const edge = kernelEdge(exactTopology, preselected.edge);
      if (edge?.ref) editor.toggleEdge(edge.ref, exactTopology);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applied once, when the kernel has the solid.
  }, [preselected, exactTopology]);

  // Relations drawn into before the solver was ready are tied once it is, also ones Undo brings back.
  useLayoutEffect(() => {
    if (!solver || !session?.draft) return;
    const sketch = tieRelations(solver, session.draft.sketch);
    if (sketch !== session.draft.sketch) setSession({ ...session, draft: { ...session.draft, sketch } });
  }, [solver, session]);

  const unsavedDrawing = Boolean(draft && (draft.sketch.points.length || draft.pending.length));
  const shownSketch = session ? draft?.sketch : sketch;
  const analysis: SketchAnalysis | null = useMemo(
    () => solver && shownSketch ? solver.analyze(shownSketch) : null,
    [solver, shownSketch],
  );

  // Each finished sketch keeps its own definition state in the tree and the view.
  const analyses = useMemo(() => new Map(solver && part ? sketchesOf(part).map(item => [item.id, solver.analyze(item)]) : []), [solver, part]);
  const sketchState = (id: string) => (id === draft?.sketch.id ? analysis : analyses.get(id))?.state;

  useEffect(() => {
    if (!unsavedDrawing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedDrawing]);

  /** A dimension picked and waiting to be put somewhere. */
  const unplaced = useMemo(() => {
    if (tool !== 'dimension' || !draft || panel === 'dimension') return null;
    const measured = measureDimension(draft.sketch, picked);
    return measured && (sameDimension(draft.sketch, measured) ?? measured);
  }, [tool, draft, panel, picked]);

  const select = (next: Selection) => {
    setSelection(next);
    if (next?.id !== selection?.id) {
      setPanel(null);
      editor.close();
      connector.close();
    }
    setProblem('');
  };

  const setFilter = (next: SelectionFilter) => {
    setFilterState(next);
    // A face stays selected only while faces are what a pick selects.
    if (selection?.element) setSelection({ kind: selection.kind, id: selection.id });
    documents.announce({ body: 'Selecting bodies.', face: 'Selecting faces.', edge: 'Selecting edges.' }[next]);
  };

  const openPanel = (next: FeaturePanel, sized = extrusion) => {
    setPanel(next);
    // Closing a panel cancels what it is checking; opening another leaves it to finish.
    if (next === null) editor.cancel();
    else editor.close();
    connector.close();
    if (next !== 'dimension') { setTarget(null); setPlaced(null); }
    if (next === 'depth' || next === 'extrude') setDepthText(lengthFieldText((next === 'depth' && sized?.depthMm) || 10, units));
    setProblem('');
  };

  /** Open a feature's panel, for a new feature or an existing one. */
  const openFeature = (kind: DraftKind, featureId: string | null = null) => {
    if (kind === 'revolve') {
      openRevolve(featureId);
      return;
    }
    if (kind === 'loft') {
      openLoft(featureId);
      return;
    }
    const picked = !featureId && base && selected && element ? preselect(selected.feature, element.key, base.id) : null;
    const wants = kind === 'hole' || kind === 'plane' || kind === 'thread' || kind === 'keyway' || kind === 'ring-groove' || kind === 'seal-groove' || kind === 'bearing-seat' || kind === 'coupling-seat' ? 'face' : kind === 'fillet' || kind === 'chamfer' ? 'edge' : null;
    setPreselected(picked?.type === wants ? picked : null);
    const chosen = kind === 'cut' ? openOne?.id : selection?.kind === 'feature' ? selection.id : undefined;
    setPanel(null);
    setProblem('');
    setPreview(noHighlight);
    if (!featureId) setSelection(null);
    connector.close();
    editor.open(kind, featureId, chosen);
    kernel.retry();
  };

  /** A standard screw as a new part, with its panel open to size it. */
  const newScrew = () => editor.openFastener(documents.createFastener('screw'));
  const newPin = () => editor.openFastener(documents.createFastener('pin'));
  const newFitting = () => editor.openFastener(documents.createFastener('fitting'));
  const newShaft = () => documents.createShaft();
  /** The revolve panel turns the waiting sketch, or reopens a revolve already made. */
  const openRevolve = (featureId?: string | null) => {
    if (!part) return;
    const made = part.features.find((item): item is RevolveFeature => item.id === featureId && item.kind === 'revolve');
    const source = made ? part.features.find((item): item is SketchFeature => item.id === made.sketchId && item.kind === 'sketch') : openOne;
    if (!source) return;
    const frame = frames.get(planeKeyOf(source));
    setPanel(null);
    setProblem('');
    setPreview(noHighlight);
    if (!featureId) setSelection(null);
    connector.close();
    editor.openFrom({
      kind: 'revolve', id: made?.id ?? null, sketchId: source.id,
      axisId: made?.axisId ?? (frame && axisChoices(source, frame)[0]) ?? '', angle: String(made?.angleDeg ?? 360),
    });
    kernel.retry();
  };

  /** The loft panel blends the waiting sketches, or reopens a loft already made. */
  const openLoft = (featureId?: string | null) => {
    if (!part) return;
    const made = part.features.find((item): item is LoftFeature => item.id === featureId && item.kind === 'loft');
    setPanel(null);
    setProblem('');
    setPreview(noHighlight);
    if (!featureId) setSelection(null);
    connector.close();
    editor.openFrom({ kind: 'loft', id: made?.id ?? null, sketchIds: made?.sketchIds ?? loftOrder(waitingSketches(part), frames) });
    kernel.retry();
  };

  /** Change the depth of one extrusion, picked by its row. */
  const editDepth = (featureId: string) => {
    const sized = part?.features.find(item => item.id === featureId);
    openPanel('depth', sized?.kind === 'extrude' ? sized : undefined);
    setSelection({ kind: 'feature', id: featureId });
  };

  /** Open the connector panel, for a new connector or an existing one. */
  const openConnector = (portId?: string) => {
    setPanel(null);
    setProblem('');
    editor.close();
    setSelection(portId ? { kind: 'port', id: portId } : null);
    connector.open(portId);
    kernel.retry();
  };

  const closeFeature = () => {
    setPreview(noHighlight);
    editor.cancel();
  };

  const submitFeature = async () => {
    const id = await editor.submit(kernel, frames);
    if (id) setSelection({ kind: 'feature', id });
    return Boolean(id);
  };

  const removeFeature = (featureId: string) => {
    if (editor.remove(featureId)) setSelection(null);
  };

  const resetSketching = () => {
    setPanel(null);
    setPicked([]);
    setTarget(null);
    setPlaced(null);
    setDragged(null);
    setEntry(null);
    drag.current = null;
    setProblem('');
    defining.reset();
  };

  const end = (message: string) => {
    setSession(null);
    setPreselected(null);
    setPreview(noHighlight);
    resetSketching();
    documents.announce(message);
  };

  /** Cut the waiting sketch, or draw one first. */
  const startCut = () => {
    if (openOne) openFeature('cut');
    else {
      startSketch('line', undefined, true);
      documents.announce('Pick a datum plane and draw the area to remove.');
    }
  };

  const discardSketch = () => attempt(() => {
    if (!part || !openOne) return;
    documents.apply(removeSketch(part, openOne.id), 'Discard sketch', 'Sketch discarded.');
    setSelection(null);
    editor.close();
  });

  /** A new sketch on a plane of the part, or null when there is no such plane. */
  const sketchOn = (key: string): SketchSession | null => {
    const plane = planes.find(item => item.key === key);
    if (!part || !plane) return null;
    const { planeId, label } = plane;
    const fresh = newSketch(planeId), count = sketchesOf(part).length;
    documents.announce(`Sketching on ${key === planeId ? label : `the ${label} plane`}.`);
    return { planeId, editing: false, forCut: false, history: emptyStack(), draft: newDraft(count ? { ...fresh, name: `Sketch ${count + 1}` } : fresh) };
  };

  /** Start a sketch. A selected plane of the part's own is sketched on at once, and a
   * selected face once the kernel has named it. */
  const startSketch = (first: SketchTool = 'line', planeId?: string, forCut = false) => {
    const picked = base && selected && element?.type === 'face' ? preselect(selected.feature, element.key, base.id) : null;
    editor.close();
    connector.close();
    setPreviewPlane(null);
    setPreview(noHighlight);
    setSelection(null);
    resetSketching();
    setTool(first);
    const chosen = planeId ?? (selection?.kind === 'feature' && feature?.kind === 'plane' ? feature.id : undefined);
    const session = chosen ? sketchOn(chosen) : null;
    if (session) setSession({ ...session, forCut });
    else {
      setPreselected(picked);
      setSession({ planeId: null, draft: null, editing: false, forCut, history: emptyStack() });
      documents.announce(base ? 'Pick a plane or a flat face to sketch on.' : 'Pick a plane to sketch on.');
    }
  };

  /** Reopen one finished sketch, named by id; a dimension to edit may be named. */
  const editSketchOf = (sketchId: string | undefined, dimensionId?: string) => {
    const sketch = part && sketchesOf(part).find(item => item.id === sketchId);
    if (!part || !sketch) return;
    const key = planeKeyOf(sketch), frame = frames.get(key);
    if (!frame) {
      const missing = sketch.face ? `The face ${sketch.name} is drawn on is missing or still being rebuilt.` : 'The sketch’s plane is still being placed. Try again in a moment.';
      if (sketch.face) setProblem(`The face ${sketch.name} is drawn on cannot be placed yet.`);
      documents.announce(missing);
      return;
    }
    const solved = solver?.analyze(sketch).sketch ?? sketch;
    editor.close();
    connector.close();
    setSelection({ kind: 'sketch', id: sketch.id });
    resetSketching();
    setTool('select');
    const onFace = sketch.face && topology && faceLabels(topology, part).find(item => item.key === faceKey(sketch.face!));
    const face = sketch.face ? { frame, name: onFace ? onFace.label : 'a face' } : undefined;
    setSession({ planeId: key, face, draft: newDraft(solved), editing: true, forCut: false, history: emptyStack() });
    const wanted = solved.dimensions.find(item => item.id === dimensionId);
    if (wanted) {
      setPlaced(null);
      setTarget(wanted);
      setPanel('dimension');
    }
    documents.announce('Editing the sketch. Finish applies it; Cancel keeps the original.');
  };
  const editSketch = (dimensionId?: string) => editSketchOf(sketch?.id, dimensionId);

  /** Points belong to their plane, so the plane is fixed once one is placed. */
  const canPlace = () => Boolean(part && session && !session.editing && !session.draft?.sketch.points.length && !session.draft?.pending.length);

  const pickPlane = (key: string) => {
    if (!canPlace()) return;
    const next = sketchOn(key);
    if (!next) return;
    setSession({ ...next, forCut: session!.forCut });
    setPreview(noHighlight);
    setProblem('');
  };

  const pickFace = (ref: FaceReference) => {
    const face = exactTopology && kernelFace(exactTopology, faceKey(ref));
    if (!face || !part || !canPlace()) return;
    if (!face.normal) {
      setProblem('A sketch is drawn on a flat face.');
      return;
    }
    const name = faceLabels(exactTopology, part).find(item => item.key === faceKey(ref))!.label;
    const fresh = newSketch(face.ref), count = sketchesOf(part).length;
    const draft = newDraft(count ? { ...fresh, name: `Sketch ${count + 1}` } : fresh);
    setSession({ planeId: fresh.id, face: { frame: normalFrame(face.normal, face.center), name }, draft, editing: false, forCut: session!.forCut, history: emptyStack() });
    setPreview(noHighlight);
    setProblem('');
    documents.announce(`Sketching on the ${name}.`);
  };

  /** Apply one edit, let the solver settle the geometry, and remember it for Undo.
   * Returns false when the edit was refused. */
  const changeDraft = (label: string, change: (current: Draft) => Draft): boolean => {
    let done = false;
    attempt(() => {
      if (!session?.draft) return;
      const previous = session.draft;
      let next = change(previous);
      if (next === previous) return;
      if (solver && next.sketch !== previous.sketch) {
        const result = solver.analyze(next.sketch);
        // A sketch that already could not be solved can still be edited towards one that can.
        if (result.problem && !solver.analyze(previous.sketch).problem) throw Error(`${result.problem} The sketch is unchanged.`);
        next = { ...next, sketch: result.sketch };
      }
      setSession({ ...session, draft: next, history: record(session.history, label, { draft: previous, tool }) });
      setPicked(current => current.filter(id => elementKind(next.sketch, id)));
      done = true;
    });
    return done;
  };

  /** Tie new geometry to what it was drawn into, keeping only relations the solver accepts. */
  const related = (before: Draft, drawn: Draft): Draft => {
    const after = withJoins(before, drawn);
    if (after.sketch === before.sketch) return after;
    const inferred = inferRelations(before.sketch, after.sketch);
    if (!inferred.length) return after;
    const sketch = withHeldRelations(after.sketch, [...heldRelations(after.sketch), ...inferred]);
    return { ...after, sketch: solver ? tieRelations(solver, sketch) : sketch };
  };

  /** A point typed as coordinates, taken exactly. */
  const point = (uv: UV) => {
    if (isDrawTool(tool)) changeDraft('Add point', current => addPoint(current, uv, tool, polygon));
  };

  const toggle = (id: string) => {
    setPicked(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    setProblem('');
  };

  /** Pick what to dimension, extend the pick with a second item, or put the value down. */
  const dimensionClick = (uv: UV, tolerance: number) => {
    const sketch = draft!.sketch;
    if (panel === 'dimension') {
      setPanel(null);
      setTarget(null);
      setPlaced(null);
    }
    const held = panel === 'dimension' ? [] : picked;
    const hit = elementAt(sketch, uv, tolerance);
    if (hit && held.length === 1 && held[0] !== hit) {
      // A pair with no dimension of its own is refused, and the first pick stays in hand.
      if (!measureDimension(sketch, [held[0], hit])) {
        setProblem(`${noDimension(sketch, held[0], hit)} Your first pick is kept; press Esc to clear it.`);
        return;
      }
      setPicked([held[0], hit]);
    } else if (unplaced && (!hit || held.includes(hit))) {
      setTarget(facing(sketch, unplaced, uv));
      setPlaced(uv);
      setPanel('dimension');
    } else setPicked(hit ? [hit] : []);
    setProblem('');
  };

  /** A pointer click on the sketch plane. */
  const click = (uv: UV, tolerance: number) => {
    if (!draft) return;
    setEntry(null);
    if (tool === 'dimension') dimensionClick(uv, tolerance);
    else if (tool === 'select') {
      const hit = elementAt(draft.sketch, uv, tolerance);
      if (hit) toggle(hit);
      else setPicked([]);
    } else {
      const rim = isRim(tool, draft.pending.length + (tool === 'arc' && draft.chain ? 1 : 0));
      const anchor = tool === 'line' && draft.chain ? pointUv(draft.sketch, draft.chain.last) : tool === 'centerline' ? draft.pending[0] ?? null : null;
      const snap = snapClick(draft.sketch, anchor, uv, tolerance, rim);
      changeDraft('Add point', current => related(current, addPoint(current, snap.uv, tool, polygon)));
    }
  };

  /** Whether typing a number would size the shape being drawn. */
  const canType = Boolean(draft && isDrawTool(tool) && tool !== 'arc' && tool !== 'polygon' && tool !== 'centerline' && (draft.pending.length || (tool === 'line' && draft.chain)));
  /** Finish the shape at the typed size, and hold it there with dimensions. Returns whether it was. */
  const submitEntry = (first: number, second: number | null, pointer: UV | null): boolean => {
    if (!isDrawTool(tool)) return false;
    const done = changeDraft('Add shape', current => {
      const made = sizedShape(current, tool, pointer, first, second);
      const next = related(current, made.draft);
      let sketch = next.sketch;
      for (const dimension of made.dimensions) {
        const tried = withDimension(sketch, dimension, dimensionValue(dimension));
        const result = solver?.analyze(tried);
        if (!result || (!result.problem && !result.conflicting.length && !result.redundant.length)) sketch = tried;
      }
      return { ...next, sketch };
    });
    if (done) setEntry(null);
    return done;
  };

  const grabbed = (uv: UV, tolerance: number) =>
    draft && solver && tool === 'select' && panel !== 'dimension' ? elementAt(draft.sketch, uv, tolerance) : null;
  const sketchDragStart = (uv: UV, tolerance: number) => {
    const id = grabbed(uv, tolerance);
    drag.current = id && id !== ORIGIN ? { id, from: uv, base: draft!.sketch, moved: null } : null;
    return drag.current !== null;
  };
  const sketchDragHover = (uv: UV, tolerance: number) => {
    const id = grabbed(uv, tolerance);
    return Boolean(id && id !== ORIGIN && analysis?.elements.get(id) !== 'full');
  };
  const sketchDrag = (uv: UV) => {
    const held = drag.current;
    if (!held || !solver) return;
    const next = solver.drag(held.base, pullOn(held.base, held.id, held.from, uv, solver.analyze(held.base).sized));
    if (next) {
      held.moved = next;
      setDragged(next);
    }
  };
  const sketchDragEnd = (commit: boolean) => {
    const held = drag.current;
    drag.current = null;
    setDragged(null);
    if (!held || !commit) return;
    if (analysis?.elements.get(held.id) === 'full') documents.announce('Fully defined geometry does not move.');
    else if (held.moved && JSON.stringify([held.moved.points, held.moved.entities]) !== JSON.stringify([held.base.points, held.base.entities])) {
      const moved = held.moved;
      changeDraft('Drag', current => ({ ...current, sketch: moved }));
    }
  };
  /** A dimension's value dragged somewhere else on the drawing. */
  const moveDimension = (id: string, uv: UV | null, done: boolean) => {
    if (!draft) return;
    if (!done) {
      if (uv) setDragged(withPlacement(draft.sketch, id, uv));
      return;
    }
    setDragged(null);
    if (uv && draft.sketch.dimensions.some(item => item.id === id)) changeDraft('Move dimension', current => ({ ...current, sketch: withPlacement(current.sketch, id, uv) }));
  };

  const chooseTool = (next: SketchTool) => {
    setTool(next);
    setPanel(null);
    setTarget(null);
    setPlaced(null);
    setEntry(null);
    setProblem('');
    // Drawing or dimensioning by hand takes over from Fully define; selecting and dragging do not.
    if (next !== 'select') defining.close();
    if (isDrawTool(next)) setPicked([]);
    // Line and arc continue the same run of edges; anything else ends it.
    if (next === 'line' || next === 'arc') {
      if (session?.draft) setSession({ ...session, draft: { ...session.draft, pending: [] } });
    } else endRun();
  };

  /** Abandon the unfinished shape. Dropping a lone start point is an edit that Undo reverses. */
  const endRun = () => {
    if (!session?.draft) return;
    const ended = endShape(session.draft);
    const dropped = ended.sketch !== session.draft.sketch;
    setSession({ ...session, draft: ended, history: dropped ? record(session.history, 'End shape', { draft: session.draft, tool }) : session.history });
  };

  const constrain = (kind: ConstraintKind) => {
    const added = changeDraft(`${kind[0].toUpperCase()}${kind.slice(1)} constraint`, current => ({ ...endShape(current), sketch: withConstraint(endShape(current).sketch, kind, picked) }));
    if (added) setPicked([]);
  };

  const openDimension = (dimensionId?: string) => {
    if (!draft) {
      editSketch(dimensionId);
      return;
    }
    const measured = dimensionId
      ? draft.sketch.dimensions.find(item => item.id === dimensionId)
      : measureDimension(draft.sketch, picked);
    if (!measured) return;
    setTarget(sameDimension(draft.sketch, measured) ?? measured);
    setPlaced(null);
    setEntry(null);
    defining.typing(null);
    setPanel('dimension');
    setProblem('');
  };

  /** Open Fully define on the sketch as it is drawn, or close it. */
  const toggleDefine = () => {
    if (!draft) return;
    if (defining.open) {
      defining.close();
      return;
    }
    // Selecting and dragging stay in hand, so free geometry can be tried out while it is open.
    endRun();
    setTool('select');
    setPanel(null);
    setTarget(null);
    setPlaced(null);
    setEntry(null);
    setPicked([]);
    setProblem('');
    defining.show();
  };

  /** Take suggestions at their drawn values, as one step. */
  const keepSuggestions = (label: string, chosen: Suggestion[]) => changeDraft(label, current => ({
    ...current,
    sketch: chosen.reduce((sketch, item) => withSuggestion(sketch, item, identity(), defining.at.get(item.key)), current.sketch),
  }));
  const keepAll = () => keepSuggestions('Keep all as drawn', defining.suggestions.filter(item => !defining.skipped.has(item.key)));

  /** Type a suggestion's value in the box beside its dimension. */
  const typeSuggestion = ({ key, add }: Suggestion) => {
    if (!('dimension' in add)) return;
    setTarget({ ...add.dimension, id: identity() });
    setPlaced(defining.at.get(key) ?? null);
    setEntry(null);
    setPanel('dimension');
    setProblem('');
    defining.typing(key);
  };

  /** A value on the drawing was clicked: a suggestion's finds its row, a dimension's opens it. */
  const activateLabel = (id: string) => {
    if (id.startsWith('ghost:')) defining.find(id.slice('ghost:'.length));
    else openDimension(id);
  };

  /** The Dimension command: dimension what is picked, or take up the tool to pick on the drawing. */
  const dimensionTool = () => {
    if (!draft) return;
    if (unplaced) {
      setTarget(unplaced);
      setPlaced(null);
      setPanel('dimension');
    } else if (tool !== 'dimension' && measureDimension(draft.sketch, picked)) openDimension();
    else chooseTool('dimension');
  };

  /** `value` is millimetres, or degrees for an angle. Returns whether it was taken. */
  const applyDimension = (value: number): boolean => {
    if (!target) return false;
    const applied = changeDraft('Dimension', current => {
      const ended = endShape(current);
      let next = withDimension(ended.sketch, target, value);
      if (placed) next = withPlacement(next, sameDimension(next, target)!.id, placed);
      return { ...ended, sketch: next };
    });
    if (applied) {
      setPanel(null);
      setTarget(null);
      setPlaced(null);
      setPicked([]);
    }
    return applied;
  };

  const closeProfile = () => { changeDraft('Close profile', closeLoop); };
  const remove = (id: string) => { changeDraft('Remove relation', current => removeItem(current, id)); };
  const deletePicked = () => { if (picked.length) changeDraft('Delete', current => deleteElements(current, picked)); };

  const travelDraft = (step: typeof undoStep<SketchState>, verb: string) => {
    const move = session?.draft ? step(session.history, { draft: session.draft, tool }) : null;
    if (!move) return;
    const { draft: restored } = move.state;
    setSession({ ...session!, draft: restored, history: move.stack });
    if (restored.pending.length) {
      setTool(move.state.tool);
      defining.close();
    }
    setPicked(current => current.filter(id => elementKind(restored.sketch, id)));
    setPanel(null);
    setTarget(null);
    setProblem('');
    documents.announce(`${verb} ${move.label}.`);
  };
  /** Undo and redo act on the sketch while one is open, else on the document. */
  const travel = (step: typeof undoStep<SketchState>, verb: string, onDocument: () => boolean) => {
    if (sketching) travelDraft(step, verb);
    else if (onDocument()) {
      // An open editor would still show the value from before.
      setPanel(null);
      setPreview(noHighlight);
      editor.close();
      connector.close();
      assembling.cancelMate();
      setProblem('');
    }
  };
  const undo = () => travel(undoStep, 'Undid', documents.undo);
  const redo = () => travel(redoStep, 'Redid', documents.redo);
  const undoLabel = sketching ? session.history.past.at(-1)?.label : documents.undoLabel;
  const redoLabel = sketching ? session.history.future.at(-1)?.label : documents.redoLabel;

  const cancel = () => end('Sketch cancelled. The part is unchanged.');

  /** Back out one level: the unfinished shape, the tool, the selection, then an empty sketch. */
  const escape = () => {
    if (entry !== null) setEntry(null);
    else if (defining.open) {
      if (picked.length) setPicked([]);
      else defining.close();
    } else if (tool === 'dimension') {
      setProblem('');
      if (picked.length) setPicked([]);
      else chooseTool(draft?.sketch.entities.length ? 'select' : 'line');
    } else if (draft && (draft.chain || draft.pending.length)) endRun();
    else if (tool !== 'select' && draft?.sketch.entities.length) chooseTool('select');
    else if (picked.length) setPicked([]);
    // Escape never throws away geometry that is already drawn.
    else if (!draft?.sketch.points.length) cancel();
    else documents.announce('The drawing is kept. Finish the sketch, or use Cancel sketch to discard it.');
  };

  const finish = () => attempt(() => {
    if (!part || !draft) return;
    const settled = endShape(draft).sketch;
    const result = solver?.analyze(settled);
    // A saved sketch always matches its dimensions, so a contradiction is settled first.
    if (result && (result.conflicting.length || result.problem)) {
      throw Error('The sketch is over-defined. Remove a conflicting constraint, then finish.');
    }
    const next = finishSketch(part, settled);
    documents.apply(next, session!.editing ? 'Edit sketch' : 'Sketch');
    const waiting = waitingSketches(next).some(item => item.id === settled.id);
    setSelection(next.body && !waiting ? { kind: 'solid', id: next.body.id } : { kind: 'sketch', id: settled.id });
    end(!next.body ? waitingSketches(next).length > 1 ? 'Sketch finished. Loft blends the waiting profiles, or extrude or revolve this one.'
      : 'Sketch finished. Extrude it to make a solid, or revolve it.'
      : !waiting ? 'Sketch updated and the solid rebuilt.'
        : session!.forCut ? 'Sketch finished. Set how far to cut.' : 'Sketch finished. Extrude it to add material, revolve it or cut it.');
    // `part` does not hold the sketch yet, so the panel is told which it is.
    if (next.body && waiting && session!.forCut) editor.open('cut', null, settled.id);
  });

  /** Create the waiting sketch's extrusion, or change the depth of one already made. A
   * solid the kernel builds is applied only once the kernel has built it. Returns whether it was,
   * with the panel that asked still open. */
  const extrude = async (depthMm: number): Promise<boolean> => {
    if (!part) return false;
    if (editor.checking) {
      setProblem('The last change is still being checked. Try again in a moment.');
      return false;
    }
    try {
      if (!Number.isFinite(depthMm) || depthMm <= 0 || depthMm > 100000) throw Error('Depth must be greater than zero and at most 100,000 mm.');
      const edited = resized;
      let next: PartDocument;
      if (edited) next = setExtrusionDepth(part, edited.id, depthMm);
      else {
        if (!openOne) throw Error('Finish a closed sketch first.');
        const result = solver?.analyze(openOne);
        if (result && (result.conflicting.length || result.problem)) throw Error('The sketch is over-defined. Edit it and remove the conflict first.');
        next = extrudeSketch(part, openOne.id, depthMm);
      }
      const made = edited ?? next.features.at(-1)!;
      const label = edited ? 'Edit depth' : 'Extrude';
      const done = edited ? 'Extrusion depth updated.' : 'Extruded. Save the part to keep it.';
      const select = () => { if (!edited) setSelection(part.body ? { kind: 'feature', id: made.id } : { kind: 'solid', id: next.body!.id }); };
      setProblem('');
      if (needsKernel(next)) {
        if (await editor.commit(kernel, next, made.id, label, done) !== 'here') return false;
      } else documents.apply(next, label, done);
      select();
      setPanel(null);
      return true;
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };

  const setVisible = (visibilityTarget: VisibilityTarget, visible: boolean) => attempt(() => {
    const name = { body: 'solid', planes: 'datum planes', sketch: 'sketch', plane: 'plane' }[visibilityTarget.kind];
    if (part) documents.apply(setPartVisibility(part, visibilityTarget, visible), `${visible ? 'Show' : 'Hide'} ${name}`);
  });

  const setUnits = (next: AuthoringUnit) => attempt(() => {
    if (document) documents.apply({ ...document, units: next }, 'Change units');
  });

  const revolveDraft = editor.draft?.kind === 'revolve' ? editor.draft : null;
  /** What the open revolve panel offers to turn about, and the swept shape shown before it is made. */
  const revolving = useMemo(() => {
    const source = part?.features.find((item): item is SketchFeature => item.id === revolveDraft?.sketchId && item.kind === 'sketch');
    const frame = source && frames.get(planeKeyOf(source));
    if (!revolveDraft || !source || !frame) return null;
    const names = elementNames(source);
    const choices = axisChoices(source, frame).map(id => ({ id, name: names.get(id)! }));
    const angle = revolveDraft.angle.trim() ? Number(revolveDraft.angle) : NaN;
    const angleDeg = angle > 0 && angle <= 360 ? angle : 360;
    let preview = null;
    if (choices.some(choice => choice.id === revolveDraft.axisId)) {
      const axis = revolveAxis(source, revolveDraft.axisId, frame);
      preview = { frame, sketch: source, axis, angleDeg, sweep: revolveSweep(source, frame, axis, angleDeg), guide: sweepGuide(source, frame, axis) };
    }
    return { sketch: source, choices, preview };
  }, [part, frames, revolveDraft?.sketchId, revolveDraft?.axisId, revolveDraft?.angle]); // eslint-disable-line react-hooks/exhaustive-deps -- only these of the draft matter.

  /** The geometry of the suggestion pointed at, lit with it. */
  const pointed = useMemo(() => defining.suggestions.find(item => item.key === defining.active)?.subjects ?? [], [defining.suggestions, defining.active]);
  const loftDraft = editor.draft?.kind === 'loft' ? editor.draft : null;

  /** What the scene draws over the solids. */
  const presentation = useMemo((): SketchPresentation => {
    if (!part) return emptyPresentation;
    const states = Object.fromEntries(analysis?.elements ?? []);
    const keyOf = (planeId: string) => part.datumPlanes.find(plane => plane.id === planeId)?.plane ?? planeId;
    const middle = partMiddle(part);
    const placed = Object.fromEntries(part.features.flatMap(item => item.kind === 'plane' && frames.has(item.id) ? [[item.id, squareOver(frames.get(item.id)!, middle)]] : []));
    const onFaces = Object.fromEntries(sketchesOf(part).flatMap(item => item.face && frames.has(item.id) ? [[item.id, frames.get(item.id)!]] : []));
    const squares = { ...placed, ...onFaces };
    const blank = { ...emptyPresentation, ...Object.keys(squares).length ? { frames: squares } : {} };
    if (session) {
      if (!session.planeId || !session.draft || !sessionFrame) {
        return { ...blank, mode: 'pick-plane', planes: planes.map(item => item.key), activePlane: previewPlane };
      }
      const { sketch: kept, chain, pending } = session.draft;
      const drawn = dragged ?? kept;
      const from = chain && (tool === 'line' || tool === 'arc') ? [pointUv(drawn, chain.last)] : [];
      const key = keyOf(session.planeId);
      return {
        ...blank, mode: 'draw',
        // A face is its own plane: nothing is drawn for it but the sketch.
        ...session.face ? { planes: [], frames: { ...blank.frames, [key]: session.face.frame } } : { planes: [key] },
        activePlane: key,
        sketches: [{ plane: key, sketch: drawn, highlighted: false, states }],
        selection: pointed.length ? [...picked, ...pointed] : picked,
        glow: defining.open,
        pending: isDrawTool(tool) ? { tool, anchors: [...from, ...pending], ...tool === 'polygon' ? { polygon } : {} } : null,
        relations: [...relationMarks(sessionFrame!, drawn, solver ? heldRelations(drawn) : []), ...defining.open && analysis?.state === 'under' && !dragged ? freedomMarks(sessionFrame!, drawn, analysis.loose) : []],
        placing: unplaced, units, tool,
      };
    }
    const datums = part.datumPlanes.map(plane => plane.plane as string);
    const chosen = selection?.kind === 'plane' ? keyOf(selection.id)
      : selection?.kind === 'feature' && selection.id in placed ? selection.id : null;
    const shown = partVisibility(part);
    // A plane that nothing is drawn on yet stays in view. Choosing faces needs an uncluttered model.
    const own = editor.draft ? [] : Object.keys(placed).filter(id => id !== chosen && shown.plane(id));
    // Picking faces and edges needs an uncluttered model.
    // While a loft is set up its chosen profiles are lit, and the others it could take are in view.
    const offered = new Set(loftDraft ? profileChoices(part, loftDraft.id).map(item => item.id) : []);
    const sketches = picking ? [] : sketchesOf(part).flatMap(item => {
      const highlighted = loftDraft ? loftDraft.sketchIds.includes(item.id)
        : (selection?.kind === 'sketch' && selection.id === item.id) || revolveDraft?.sketchId === item.id;
      const key = planeKeyOf(item);
      if (!frames.has(key) || (!highlighted && !offered.has(item.id) && !shown.sketch(item.id))) return [];
      return [{ plane: keyOf(key), sketch: item, highlighted, states: Object.fromEntries(analyses.get(item.id)?.elements ?? []) }];
    });
    return {
      ...blank,
      planes: [...shown.planes ? datums : [], ...chosen && !(shown.planes && datums.includes(chosen)) ? [chosen] : [], ...own],
      activePlane: chosen,
      sketches,
      selection: revolveDraft ? [revolveDraft.axisId] : [],
    };
  }, [part, session, selection, previewPlane, analysis, analyses, picked, tool, polygon, frames, planes, dragged, unplaced, units, solver, editor.draft === null, picking === null, revolveDraft?.sketchId, revolveDraft?.axisId, loftDraft?.sketchIds, defining.open, pointed]); // eslint-disable-line react-hooks/exhaustive-deps -- only whether picking matters.

  /** The dimension being entered, as it is drawn. One that is new or put somewhere else waits
   * where it was put until its value is taken. */
  const editing = useMemo(() => {
    if (panel !== 'dimension' || !target || !sessionFrame || !draft) return null;
    const label = sketchLabel(sessionFrame, draft.sketch, target, units, 'full', placed ?? undefined);
    const waiting = Boolean(placed) || !draft.sketch.dimensions.some(item => item.id === target.id);
    return { target, at: label.anchor, waiting: waiting ? { ...label, waiting } : null };
  }, [panel, target, sessionFrame, draft, units, placed]);

  /** Dimension values shown on the sketch itself. */
  const labels = useMemo(() => {
    const onSketch = presentation.sketches.find(item => presentation.mode === 'draw' || item.highlighted);
    const kept = onSketch && !revolveDraft && !loftDraft ? sketchLabels(presentation.frames?.[onSketch.plane] ?? onSketch.plane as SketchPlane, onSketch.sketch, units, analysis) : [];
    const waiting = editing?.waiting;
    // Suggested values, drawn dashed. A drag shows the shape as it would be, without them.
    const ghosts = !draft || !sessionFrame || dragged ? [] : defining.suggestions.flatMap(({ key, add }) => {
      if (!('dimension' in add) || defining.skipped.has(key) || (waiting && defining.editing === key)) return [];
      const label = sketchLabel(sessionFrame, draft.sketch, { ...add.dimension, id: `ghost:${key}` }, units, 'under', defining.at.get(key));
      return [{ ...label, ghost: true, active: defining.active === key }];
    });
    return [...waiting ? [...kept.filter(label => label.id !== waiting.id), waiting] : kept, ...ghosts];
  }, [presentation, units, analysis, editing, revolveDraft === null, loftDraft === null, dragged, defining.suggestions, defining.skipped, defining.active, defining.editing]); // eslint-disable-line react-hooks/exhaustive-deps -- only whether revolving or lofting matters.

  /** The size shown on the selected solid. */
  const dimension = useMemo((): DimensionContent | null => {
    // A face or edge is measured in the selection panel, not by the body's callout.
    if (editor.draft || connector.draft || panel === 'depth' || panel === 'extrude' || presentation.mode !== 'view' || !selected || element || labels.length) return null;
    return { owner: selected.id, text: sizeText(selected, units), onActivate: extrusion ? () => openPanel('depth') : undefined };
  }, [presentation, selected, element, units, extrusion, labels, editor.draft, connector.draft, panel]); // eslint-disable-line react-hooks/exhaustive-deps -- openPanel only sets state.

  const selectedMate = selection?.kind === 'mate' ? assembling.shown?.mates.find(mate => mate.id === selection.id) : undefined;
  /** The solid drawn as selected: for a mate, the component it moves. */
  const highlighted = selectedMate
    ? mateTree(assembling.shown!).joints.find(joint => joint.mate.id === selectedMate.id)?.childId ?? selectedMate.ends[1].instanceId
    : selected?.id ?? null;

  return {
    finished, assembling, selectedMate, highlighted, placement, place,
    document, part, units, solids, sketch, openSketch: openOne, extrusion, visibility,
    studying, setStudying, newStudy, facesOf, builds, exportSolid: kernel.exportSolid, meshSolid: kernel.meshSolid, drawSolid: kernel.drawSolid, packetSolid: kernel.packetSolid, evaluateAssembly: kernel.evaluateAssembly,
    /** Build a candidate solid without touching the document, to compare options. */
    evaluate: kernel.check,
    write,
    selection, selected, element, select, filter, setFilter, feature,
    editor, openFeature, newScrew, newPin, newFitting, newShaft, closeFeature, submitFeature, removeFeature, startCut, discardSketch,
    connector, openConnector, places,
    /** Whether the open panel takes faces or edges of the exact solid, which is `topology` once built. */
    picksTopology: pickJob !== null,
    topology, highlight, setPreview, building, buildingNames, kernelError, failure, retryKernel: kernel.retry,
    session, sessionFrame, sketching, draft, tool, chooseTool,
    picked, toggle, constrain, target, openDimension, applyDimension, dimensionTool, unplaced, editing, moveDimension,
    defining, toggleDefine, keepSuggestions, keepAll, typeSuggestion, activateLabel,
    canType, entry, setEntry, submitEntry, coordinates, setCoordinates, coordinatesAsked, enterCoordinates,
    sketchDragStart, sketchDragHover, sketchDrag, sketchDragEnd,
    depthText, setDepthText, depthPreview, resized, onModel, previewProblem, previewSeat, holeEdge, measureHoleFrom, placeHole,
    constraintReason: (kind: ConstraintKind) => draft ? constraintProblem(draft.sketch, kind, picked) : undefined,
    analysis, sketchState, solverStatus, retrySolver,
    planes, frames, polygon, setPolygon, startSketch, editSketch, editSketchOf, editDepth, pickPlane, pickFace, choosingFace, faceChoices, revolving, base, setPreviewPlane, point, click, closeProfile, remove, deletePicked, cancel, escape, finish,
    undo, redo, undoLabel, redoLabel,
    panel, openPanel, extrude, setVisible, setUnits,
    attempt, problem, presentation, labels, dimension,
  };
}
export type Modeling = ReturnType<typeof useModeling>;
