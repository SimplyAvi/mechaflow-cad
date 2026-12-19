import { useEffect, useMemo, useState } from 'react';
import type { AuthoredFeature } from './featureDraft';
import { pinGrades, pinTypes } from '../library/pinStandards';
import { standardName } from '../library/standards';
import { typedLength } from '../units/typedLength';
import type { GeometryKernel } from '../kernel/client';
import { faceKey, fromFaceUV } from '../kernel/references';
import { kernelPart, type KernelSolid } from '../kernel/types';
import { lengthFromMm } from '../lib/visualAuthoring';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from './commandStack';
import { placesOn, useConnectorEditor } from './useConnectorEditor';
import type { AuthoringUnit } from '../types';
import { documentSolids, needsKernel } from './documentAdapter';
import { sharedView, type LibraryView } from '../library/view';
import { isSwept, resolvePart, type FaceReference, type PartDocument, type SweptFeature, isStandardPart } from './documents';
import type { DraftKind } from './featureDraft';
import { featurePreview } from './featurePreview';
import { partMiddle } from './partSolid';
import { normalFrame, planeFramesOf, planeKeyOf, squareOver } from './planes';
import { mateTree } from './mates';
import { featureSize, type PlaneFrame, type SketchPlane, type SolidPart } from './model';
import {
  extrudeSketch, modeledBase, openSketch, partVisibility, removeSketch, setExtrusionDepth, setPartVisibility, sketchOf, sketchesOf,
  type VisibilityTarget,
} from './partAuthoring';
import { axisChoices, revolveAxis, revolveSweep, sweepGuide } from './revolve';
import type { UV } from './profile';
import { kernelEdge, kernelFace, preselect, type Preselection } from './preselection';
import type { DimensionContent } from './ProjectedDimensions';
import { constraintProblem, measureDimension, sameDimension, withConstraint, withDimension } from './sketchConstraints';
import {
  addPoint, closeLoop, deleteElements, endShape, finishSketch, HEXAGON, newDraft, newSketch, removeItem, snapPoint, type Draft, type PolygonShape, type SketchTool,
} from './sketchDraft';
import { elementAt, elementKind, elementNames, pointUv } from './sketchGeometry';
import { sketchLabels } from './sketchLabels';
import { emptyPresentation, type SketchPresentation } from './SketchScene';
import type { ConstraintKind, RevolveFeature, SketchDimension, SketchFeature } from './documents';
import { loadedSolver, loadSketchSolver, type SketchAnalysis, type SketchSolver } from './sketchSolver';
import type { SelectionFilter } from './SceneController';
import { solidTopology } from './topology';
import { noHighlight, type Highlight } from './TopologyScene';
import { faceLabels } from './topologyLabels';
import { createStudy, studyFor, subjectOf } from './studies';
import { useAssembly } from './useAssembly';
import { DEFAULT_UNIT_SYSTEM, effectiveLengthUnit, unitsFor, type UnitSystem } from '../units/units';
import type { Documents } from './useDocuments';
import { partBefore, useFeatureEditor } from './useFeatureEditor';
import { useKernel, type KernelJob } from './useKernel';
import { joinSaid, type WithFitNote } from '../library/holeFit';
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
export function featureDetail(feature: AuthoredFeature | SweptFeature, units: AuthoringUnit): string {
  const length = (valueMm: number) => `${lengthText(valueMm, units)} ${units}`;
  if (feature.kind === 'extrude') return length(feature.depthMm);
  if (feature.kind === 'revolve') return `${feature.angleDeg}°`;
  if (feature.kind === 'fastener') {
    const { standard } = feature;
    if (standard.component === 'pin') return `${pinTypes[standard.type].standard}, ${pinGrades[standard.grade].label.toLowerCase()}`;
    return `${standardName(standard.type, standard.thread)}, ${standard.grade === 'tapping' ? 'hardened' : standard.grade}`;
  }
  if (feature.kind === 'plane') return feature.definition.kind === 'offset' ? `Offset ${length(feature.definition.offsetMm)}` : 'Through 3 points';
  if (feature.kind === 'thread') return `${feature.designation}, ${feature.lengthMm === null ? 'full length' : `${length(feature.lengthMm)} long`}`;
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
  return feature.kind === 'hole' ? `⌀ ${length(feature.diameterMm)}, ${depth}` : depth.replace(/^t/, 'T');
}

/** Short identities for kernel solids, so the scene can tell when one has changed. */
const revisions = new WeakMap<KernelSolid, string>();
let revision = 0;
const revisionOf = (solid: KernelSolid) => {
  if (!revisions.has(solid)) revisions.set(solid, `solid-${++revision}`);
  return revisions.get(solid)!;
};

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

/** Selection, sketching and feature editing for the active document. No rendering. */
export function useModeling(documents: Documents, createKernel?: () => GeometryKernel, library: LibraryView = sharedView, system?: UnitSystem) {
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

  /** Run an authoring step; a refused one leaves everything as it was and says why. */
  const attempt = (step: () => void) => {
    try {
      step();
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const [panel, setPanel] = useState<FeaturePanel>(null);
  const [tool, setTool] = useState<SketchTool>('line');
  const [filter, setFilterState] = useState<SelectionFilter>('body');
  const [polygon, setPolygon] = useState<PolygonShape>(HEXAGON);
  /** Sketch elements chosen for the next constraint or dimension. */
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<SketchDimension | null>(null);
  // The planes carry no labels, so pointing at a plane button lights up its plane.
  const [previewPlane, setPreviewPlane] = useState<string | null>(null);
  const { solver, solverStatus, retrySolver } = useSolver();
  // The edge or face under the pointer or focus in a list, marked on the model.
  const [preview, setPreview] = useState<Highlight>(noHighlight);
  const editor = useFeatureEditor(documents, part, units);
  const connector = useConnectorEditor(documents, part, units);
  /** The face or edge a new hole or blend starts with, until the kernel can name it. */
  const [preselected, setPreselected] = useState<Preselection | null>(null);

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
    setProblem('');
    setPreview(noHighlight);
    connector.close();
    setStudying(null);
    setPreselected(null);
  }

  // The sketch commands act on: the one picked, else one waiting to be used, else the first.
  const openOne = part && openSketch(part);
  // What cuts, holes, blends and face sketches work on: the solid's first feature, if modeled here.
  const base = part && modeledBase(part);
  // Choosing where to draw, and there is a solid with faces to draw on.
  const choosingFace = Boolean(base && session && !session.editing && !session.draft?.sketch.points.length && !session.draft?.pending.length);
  const sketch = part && (sketchesOf(part).find(item => selection?.kind === 'sketch' && item.id === selection.id) ?? openOne ?? sketchOf(part));

  const withFitNote: WithFitNote = (made, said) => joinSaid(made, said, library, rebuilt, unitsFor(system ?? DEFAULT_UNIT_SYSTEM));
  const placement = usePlacement(documents, { attempt, withFitNote, onPlaced: id => select({ kind: 'solid', id }), onAbandon: (owner, back) => documents.discardStarted(owner, back), locked: sketching });
  // A part in hand is drawn, and built, as though it were already in the assembly.
  const holding = placement.assembly;

  // Parts with cuts, holes or blends are rebuilt by the geometry kernel.
  const picking = editor.draft && editor.draft.kind !== 'cut' && editor.draft.kind !== 'revolve' && editor.draft.kind !== 'fastener' ? editor.draft : null;
  // A study binds to named faces and process rules are checked on them, so those parts are built by the kernel too.
  const studied = studying?.instanceId;
  const jobs = useMemo(() => {
    const list: KernelJob[] = [];
    const exact = (used: PartDocument, instanceId: string | null) => needsKernel(used)
      || (used.features.some(isSwept) && !isStandardPart(used)
        && (Boolean(used.manufacturing) || Boolean(document && (studyFor(document, instanceId) || studied === instanceId))));
    if (part && exact(part, null)) list.push({ id: part.id, part: kernelPart(part) });
    if (document?.kind === 'assembly') {
      const assembly = holding ?? document;
      for (const instance of assembly.instances) {
        const used = resolvePart(assembly, instance.reference);
        if (exact(used, instance.id) && !list.some(job => job.id === used.versionId)) list.push({ id: used.versionId, part: kernelPart(used) });
      }
    }
    return list;
  }, [document, holding, part, studied]);
  // A connector sits on a face of the finished solid; an imported solid has no exact faces.
  const placing = connector.draft !== null && Boolean(base);
  const pickJob = useMemo(() => part && (picking || placing || choosingFace) ? { id: `${part.id}:pick`, part: picking ? partBefore(part, picking.id) : kernelPart(part) } : null, [part, picking?.id, picking?.kind, placing, choosingFace]); // eslint-disable-line react-hooks/exhaustive-deps -- typing in the panel changes nothing the kernel reads.
  const kernel = useKernel(pickJob ? [...jobs, pickJob] : jobs, createKernel);

  const rebuilds = jobs.map(job => kernel.rebuild(job));
  const pickRebuild = pickJob && kernel.rebuild(pickJob);
  const solidFrom = (rebuild: ReturnType<typeof kernel.rebuild>) => rebuild.status === 'ready' ? rebuild.evaluation.solid
    : rebuild.status === 'building' ? rebuild.previous?.solid : null;
  const topology = pickRebuild ? solidFrom(pickRebuild) ?? null : null;
  // Not from the solid of an earlier panel, which is shown while this one builds.
  const exactTopology = pickRebuild?.status === 'ready' ? topology : null;
  const exactSolids = rebuilds.map(rebuild => solidFrom(rebuild) ?? null);
  const all = [...rebuilds, ...pickRebuild ? [pickRebuild] : []];
  const building = all.some(rebuild => rebuild.status === 'building');
  const kernelError = all.flatMap(rebuild => rebuild.status === 'unavailable' ? [rebuild.message] : [])[0] ?? '';
  // The first feature of the open part that no longer rebuilds.
  const own = part && jobs.some(job => job.id === part.id) ? rebuilds[jobs.findIndex(job => job.id === part.id)] : null;
  const failure = own?.status === 'ready' ? own.evaluation.failure : null;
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
    const job = jobs.findIndex(item => item.id === (document?.kind === 'part' ? used.id : used.versionId));
    const solid = document?.kind === 'part' && topology ? topology : exactSolids[job];
    return solid ? { solid, revision: revisionOf(solid) } : null;
  };
  /** A part's named faces, and whether they are known yet, for binding and checking studies. */
  const facesOf = (used: PartDocument): StudyFaces => {
    // An imported primitive has no named faces to lose.
    if (!used.features.some(isSwept)) return { faces: [], known: { keys: new Set() }, solid: null };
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
  const solids = useMemo(() => {
    if (!displayed) return [];
    // While a profile is drawn the solid would cover it: hide it, or ghost it to place a cut.
    if (sketching && !drawingOnSolid) return [];
    if (displayed.kind === 'part' && !editor.draft && !connector.draft && !sketching && !partVisibility(displayed).body) return [];
    const shown = documentSolids(displayed, rebuilt);
    const inHand = placement.carried?.instanceId;
    if (inHand) return shown.map(item => item.id === inHand ? { ...item, carried: true } : item);
    // Solid while its faces are there to be chosen, see-through once something is drawn over it.
    return sketching && session.draft ? shown.map(item => ({ ...item, ghost: true })) : shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- exactKey stands for the kernel's solids.
  }, [displayed, sketching, drawingOnSolid, Boolean(session?.draft), exactKey, editor.draft === null, connector.draft === null]);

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

  /** Faces and edges marked on the model for the open panel. */
  const highlight = useMemo((): Highlight => {
    if (choosingFace) return { faces: preview.faces, edges: [] };
    if (editor.draft && part) return featurePreview(editor.draft, { part, solid: topology, frames, units }, preview);
    const chosen = connector.draft && places.find(place => place.key === connector.draft!.place);
    if (chosen?.ref) {
      const at = [connector.draft!.u, connector.draft!.v].map(value => typedLength(value, units));
      return { faces: [chosen.key], edges: [], circle: at.every(Number.isFinite) ? { center: fromFaceUV(at as [number, number], chosen.normal, chosen.center), normal: chosen.normal, radius: 2.5 } : undefined };
    }
    return noHighlight;
  }, [editor.draft, part, frames, connector.draft, places, preview, topology, units, choosingFace]);
  const draft = session?.draft ?? null;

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
      // Only a face the feature can start from: round for a thread, flat for the others.
      if (face && (editor.draft.kind === 'thread' ? face.cylinder : face.normal)) editor.chooseFace(face, undefined, exactTopology);
    } else {
      const edge = kernelEdge(exactTopology, preselected.edge);
      if (edge?.ref) editor.toggleEdge(edge.ref, exactTopology);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applied once, when the kernel has the solid.
  }, [preselected, exactTopology]);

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

  const openPanel = (next: FeaturePanel) => {
    setPanel(next);
    editor.close();
    connector.close();
    if (next !== 'dimension') setTarget(null);
    setProblem('');
  };

  /** Open a feature's panel, for a new feature or an existing one. */
  const openFeature = (kind: DraftKind, featureId: string | null = null) => {
    if (kind === 'revolve') {
      openRevolve(featureId);
      return;
    }
    const picked = !featureId && base && selected && element ? preselect(selected.feature, element.key, base.id) : null;
    const wants = kind === 'hole' || kind === 'plane' || kind === 'thread' ? 'face' : kind === 'fillet' || kind === 'chamfer' ? 'edge' : null;
    setPreselected(picked?.type === wants ? picked : null);
    const chosen = selection?.kind === 'feature' ? selection.id : undefined;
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
    editor.openRevolve({
      kind: 'revolve', id: made?.id ?? null, sketchId: source.id,
      axisId: made?.axisId ?? (frame && axisChoices(source, frame)[0]) ?? '', angle: String(made?.angleDeg ?? 360),
    });
    kernel.retry();
  };

  /** Change the depth of one extrusion, picked by its row. */
  const editDepth = (featureId: string) => {
    openPanel('depth');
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
    editor.close();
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
    setProblem('');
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

  const point = (uv: UV) => {
    if (tool !== 'select') changeDraft('Add point', current => addPoint(current, uv, tool, polygon));
  };

  const toggle = (id: string) => {
    setPicked(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    setProblem('');
  };

  /** A pointer click on the sketch plane. */
  const click = (uv: UV, tolerance: number) => {
    if (!draft) return;
    if (tool === 'select') {
      const hit = elementAt(draft.sketch, uv, tolerance);
      if (hit) toggle(hit);
      else setPicked([]);
    } else changeDraft('Add point', current => addPoint(current, snapPoint(current, uv, tolerance), tool, polygon));
  };

  const chooseTool = (next: SketchTool) => {
    setTool(next);
    setPanel(null);
    setTarget(null);
    setProblem('');
    if (next !== 'select') setPicked([]);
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
    setPanel('dimension');
    setProblem('');
  };

  /** `value` is millimetres, or degrees for an angle. */
  const applyDimension = (value: number) => {
    if (!target) return;
    if (changeDraft('Dimension', current => ({ ...endShape(current), sketch: withDimension(endShape(current).sketch, target, value) }))) {
      setPanel(null);
      setTarget(null);
      setPicked([]);
    }
  };

  const closeProfile = () => { changeDraft('Close profile', closeLoop); };
  const remove = (id: string) => { changeDraft('Remove relation', current => removeItem(current, id)); };
  const deletePicked = () => { if (picked.length) changeDraft('Delete', current => deleteElements(current, picked)); };

  const travelDraft = (step: typeof undoStep<SketchState>, verb: string) => {
    const move = session?.draft ? step(session.history, { draft: session.draft, tool }) : null;
    if (!move) return;
    const { draft: restored } = move.state;
    setSession({ ...session!, draft: restored, history: move.stack });
    if (restored.pending.length) setTool(move.state.tool);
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
      closeFeature();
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
    if (draft && (draft.chain || draft.pending.length)) endRun();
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
    const waiting = openSketch(next)?.id === settled.id;
    setSelection(next.body && !waiting ? { kind: 'solid', id: next.body.id } : { kind: 'sketch', id: settled.id });
    end(!next.body ? 'Sketch finished. Extrude it to make a solid, or revolve it.'
      : !waiting ? 'Sketch updated and the solid rebuilt.'
        : session!.forCut ? 'Sketch finished. Set how far to cut.' : 'Sketch finished. Extrude it to add material, revolve it or cut it.');
    if (next.body && waiting && session!.forCut) editor.open('cut');
  });

  /** Create the waiting sketch's extrusion, or change the depth of one already made. A
   * solid the kernel builds is applied only once the kernel has built it. */
  const extrude = async (depthMm: number) => {
    if (!part || editor.checking) return;
    try {
      const edited = panel === 'depth' ? extrusion : undefined;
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
        if (!await editor.commit(kernel, next, made.id, label, done)) return;
      } else documents.apply(next, label, done);
      select();
      setPanel(null);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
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
      if (!session.planeId || !session.draft || !(session.face || frames.has(session.planeId))) {
        return { ...blank, mode: 'pick-plane', planes: planes.map(item => item.key), activePlane: previewPlane };
      }
      const { sketch: drawn, chain, pending } = session.draft;
      const from = chain && (tool === 'line' || tool === 'arc') ? [pointUv(drawn, chain.last)] : [];
      const key = keyOf(session.planeId);
      return {
        ...blank, mode: 'draw',
        // A face is its own plane: nothing is drawn for it but the sketch.
        ...session.face ? { planes: [], frames: { ...blank.frames, [key]: session.face.frame } } : { planes: [key] },
        activePlane: key,
        sketches: [{ plane: key, sketch: drawn, highlighted: false, states }],
        selection: picked,
        pending: tool === 'select' ? null : { tool, anchors: [...from, ...pending], ...tool === 'polygon' ? { polygon } : {} },
      };
    }
    const datums = part.datumPlanes.map(plane => plane.plane as string);
    const chosen = selection?.kind === 'plane' ? keyOf(selection.id)
      : selection?.kind === 'feature' && selection.id in placed ? selection.id : null;
    const shown = partVisibility(part);
    // A plane that nothing is drawn on yet stays in view. Choosing faces needs an uncluttered model.
    const own = editor.draft ? [] : Object.keys(placed).filter(id => id !== chosen && shown.plane(id));
    // Picking faces and edges needs an uncluttered model.
    const sketches = picking ? [] : sketchesOf(part).flatMap(item => {
      const highlighted = (selection?.kind === 'sketch' && selection.id === item.id) || revolveDraft?.sketchId === item.id;
      const key = planeKeyOf(item);
      if (!frames.has(key) || (!highlighted && !shown.sketch(item.id))) return [];
      return [{ plane: keyOf(key), sketch: item, highlighted, states: Object.fromEntries(analyses.get(item.id)?.elements ?? []) }];
    });
    return {
      ...blank,
      planes: [...shown.planes ? datums : [], ...chosen && !(shown.planes && datums.includes(chosen)) ? [chosen] : [], ...own],
      activePlane: chosen,
      sketches,
      selection: revolveDraft ? [revolveDraft.axisId] : [],
    };
  }, [part, session, selection, previewPlane, analysis, analyses, picked, tool, polygon, frames, planes, editor.draft === null, picking === null, revolveDraft?.sketchId, revolveDraft?.axisId]); // eslint-disable-line react-hooks/exhaustive-deps -- only whether picking matters.

  /** Dimension values shown on the sketch itself. */
  const labels = useMemo(() => {
    const onSketch = presentation.sketches.find(item => presentation.mode === 'draw' || item.highlighted);
    return onSketch && !revolveDraft ? sketchLabels(presentation.frames?.[onSketch.plane] ?? onSketch.plane as SketchPlane, onSketch.sketch, units, analysis) : [];
  }, [presentation, units, analysis, revolveDraft === null]); // eslint-disable-line react-hooks/exhaustive-deps -- only whether revolving matters.

  /** The size shown on the selected solid. */
  const dimension = useMemo((): DimensionContent | null => {
    // A face or edge is measured in the selection panel, not by the body's callout.
    if (editor.draft || connector.draft || presentation.mode !== 'view' || !selected || element || labels.length) return null;
    return { owner: selected.id, text: sizeText(selected, units), onActivate: extrusion ? () => openPanel('depth') : undefined };
  }, [presentation, selected, element, units, extrusion, labels, editor.draft, connector.draft]); // eslint-disable-line react-hooks/exhaustive-deps -- openPanel only sets state.

  const selectedMate = selection?.kind === 'mate' ? assembling.shown?.mates.find(mate => mate.id === selection.id) : undefined;
  /** The solid drawn as selected: for a mate, the component it moves. */
  const highlighted = selectedMate
    ? mateTree(assembling.shown!).joints.find(joint => joint.mate.id === selectedMate.id)?.childId ?? selectedMate.ends[1].instanceId
    : selected?.id ?? null;

  return {
    finished, assembling, selectedMate, highlighted, placement, place,
    document, part, units, solids, sketch, openSketch: openOne, extrusion, visibility,
    studying, setStudying, newStudy, facesOf, exportSolid: kernel.exportSolid, meshSolid: kernel.meshSolid, drawSolid: kernel.drawSolid, packetSolid: kernel.packetSolid, evaluateAssembly: kernel.evaluateAssembly,
    /** Build a candidate solid without touching the document, to compare options. */
    evaluate: kernel.check,
    selection, selected, element, select, filter, setFilter, feature,
    editor, openFeature, newScrew, newPin, closeFeature, submitFeature, removeFeature, startCut, discardSketch,
    connector, openConnector, places,
    topology, highlight, setPreview, building, kernelError, failure, retryKernel: kernel.retry,
    session, sketching, draft, tool, chooseTool,
    picked, toggle, constrain, target, openDimension, applyDimension,
    constraintReason: (kind: ConstraintKind) => draft ? constraintProblem(draft.sketch, kind, picked) : undefined,
    canDimension: Boolean(draft && measureDimension(draft.sketch, picked)),
    analysis, sketchState, solverStatus, retrySolver,
    planes, frames, polygon, setPolygon, startSketch, editSketch, editSketchOf, editDepth, pickPlane, pickFace, choosingFace, faceChoices, revolving, base, setPreviewPlane, point, click, closeProfile, remove, deletePicked, cancel, escape, finish,
    undo, redo, undoLabel, redoLabel,
    panel, openPanel, extrude, setVisible, setUnits,
    attempt, problem, presentation, labels, dimension,
  };
}
export type Modeling = ReturnType<typeof useModeling>;
