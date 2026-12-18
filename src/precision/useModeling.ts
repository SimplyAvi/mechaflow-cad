import { useEffect, useMemo, useState } from 'react';
import { typedLength } from '../units/typedLength';
import type { GeometryKernel } from '../kernel/client';
import { edgeKey, faceKey, fromFaceUV } from '../kernel/references';
import { kernelPart, type KernelSolid } from '../kernel/types';
import { lengthFromMm } from '../lib/visualAuthoring';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from './commandStack';
import { placesOn, useConnectorEditor } from './useConnectorEditor';
import type { AuthoringUnit } from '../types';
import { documentSolids, needsKernel } from './documentAdapter';
import { sharedView, type LibraryView } from '../library/view';
import { isSwept, resolvePart, type FaceReference, type ModifierFeature, type PartDocument, type SweptFeature, isStandardPart } from './documents';
import { mateTree } from './mates';
import { featureSize, type SketchPlane, type SolidPart } from './model';
import {
  extrudeSketch, modeledBase, openSketch, partVisibility, removeSketch, setExtrusionDepth, setPartVisibility, sketchOf, sketchesOf,
  type VisibilityTarget,
} from './partAuthoring';
import { axisChoices, revolveAxis, revolveSweep, sweepGuide } from './revolve';
import { datumFrame, faceFrame, sketchFrame, type SketchFrame } from './sketchFrame';
import type { UV } from './profile';
import { kernelEdge, kernelFace, preselect, type Preselection } from './preselection';
import type { DimensionContent } from './ProjectedDimensions';
import { constraintProblem, measureDimension, sameDimension, withConstraint, withDimension } from './sketchConstraints';
import {
  addPoint, closeLoop, deleteElements, endShape, finishSketch, newDraft, newSketch, removeItem, snapPoint, type Draft, type SketchTool,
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
import { effectiveLengthUnit, type UnitSystem } from '../units/units';
import type { Documents } from './useDocuments';
import { partBefore, useFeatureEditor, type DraftKind } from './useFeatureEditor';
import { useKernel, type KernelJob } from './useKernel';
import type { StudyFaces } from '../solver/spec';

export const sketchPlanes: SketchPlane[] = ['XY', 'XZ', 'YZ'];

/** `element` narrows a selected solid to one of its faces or edges. */
export type Selection = { kind: 'solid' | 'sketch' | 'plane' | 'feature' | 'mate' | 'port'; id: string; element?: string } | null;
/** One undoable moment of a sketch. The tool travels with it, because the clicks of
 * an unfinished shape only mean something to the tool that took them. */
interface SketchState { draft: Draft; tool: SketchTool }
/** Where a sketch is drawn: a datum plane or a face of the solid, under the name shown for it. */
export interface SketchPlace { plane: SketchPlane | null; frame: SketchFrame; name: string }
/** A sketch in progress. Without a place the user is still choosing one. */
export interface SketchSession {
  place: SketchPlace | null; draft: Draft | null; editing: boolean;
  /** Started by Cut, so finishing it asks how far to cut. */
  forCut: boolean;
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
export function featureDetail(feature: ModifierFeature | SweptFeature, units: AuthoringUnit): string {
  const length = (valueMm: number) => `${lengthText(valueMm, units)} ${units}`;
  if (feature.kind === 'extrude') return length(feature.depthMm);
  if (feature.kind === 'revolve') return `${feature.angleDeg}°`;
  if (feature.kind === 'fillet' || feature.kind === 'chamfer') {
    const edges = `${feature.edges.length} ${feature.edges.length === 1 ? 'edge' : 'edges'}`;
    return feature.kind === 'fillet' ? `R ${length(feature.radiusMm)}, ${edges}` : `${length(feature.distanceMm)}, ${edges}`;
  }
  const depth = feature.depthMm === null ? 'through' : `${length(feature.depthMm)} deep`;
  return feature.kind === 'hole' ? `⌀ ${length(feature.diameterMm)}, ${depth}` : depth.replace(/^t/, 'T');
}

const planeOf = (part: PartDocument, planeId: string | null): SketchPlane | null => part.datumPlanes.find(plane => plane.id === planeId)?.plane ?? null;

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
  /** Sketch elements chosen for the next constraint or dimension. */
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<SketchDimension | null>(null);
  // The planes carry no labels, so pointing at a plane button lights up its plane.
  const [previewPlane, setPreviewPlane] = useState<SketchPlane | null>(null);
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

  // Parts with cuts, holes or blends are rebuilt by the geometry kernel.
  const picking = editor.draft && editor.draft.kind !== 'cut' && editor.draft.kind !== 'revolve' ? editor.draft : null;
  // A study binds to named faces and process rules are checked on them, so those parts are built by the kernel too.
  const studied = studying?.instanceId;
  const jobs = useMemo(() => {
    const list: KernelJob[] = [];
    const exact = (used: PartDocument, instanceId: string | null) => needsKernel(used)
      || (used.features.some(isSwept) && !isStandardPart(used)
        && (Boolean(used.manufacturing) || Boolean(document && (studyFor(document, instanceId) || studied === instanceId))));
    if (part && exact(part, null)) list.push({ id: part.id, part: kernelPart(part) });
    if (document?.kind === 'assembly') {
      for (const instance of document.instances) {
        const used = resolvePart(document, instance.reference);
        if (exact(used, instance.id) && !list.some(job => job.id === used.versionId)) list.push({ id: used.versionId, part: kernelPart(used) });
      }
    }
    return list;
  }, [document, part, studied]);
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

  // Meshes are compared by identity, so the list only changes when a solid does.
  const exactKey = exactSolids.map(solid => solid ? revisionOf(solid) : '').join() + (topology ? revisionOf(topology) : '');
  // A sketch other than the first is drawn against the solid there is.
  const drawingOnSolid = Boolean(part?.body && session && session.draft?.sketch.id !== sketchOf(part)?.id);
  // Where each sketch of the open part lies; some faces only the kernel can place.
  const builtFrames = own ? solidFrom(own)?.sketchFrames : undefined;
  const frameOf = (item: SketchFeature) => part ? sketchFrame(part, item, builtFrames) : null;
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
    attempt,
    rebuilt,
    selectSolid: id => select(id ? { kind: 'solid', id } : null),
    selectMate: id => select(id ? { kind: 'mate', id } : null),
  });
  // A joint being dragged is shown before it is recorded.
  const displayed = assembling.shown ?? document;
  const solids = useMemo(() => {
    if (!displayed) return [];
    // While a profile is drawn the solid would cover it: hide it, or ghost it to place a cut.
    if (sketching && !drawingOnSolid) return [];
    if (displayed.kind === 'part' && !editor.draft && !connector.draft && !sketching && !partVisibility(displayed).body) return [];
    const shown = documentSolids(displayed, rebuilt);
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
    const draft = editor.draft;
    if (choosingFace) return { faces: preview.faces, edges: [] };
    if (draft?.kind === 'hole') {
      const face = draft.face && topology?.faces.find(item => faceKey(item.ref) === faceKey(draft.face!));
      const [u, v, diameter] = [draft.u, draft.v, draft.diameter].map(value => typedLength(value, units));
      return {
        faces: [...draft.face ? [faceKey(draft.face)] : [], ...preview.faces],
        edges: [],
        circle: face?.normal && [u, v].every(Number.isFinite) && diameter > 0 && diameter <= 100000
          ? { center: fromFaceUV([u, v], face.normal, face.center), normal: face.normal, radius: diameter / 2 } : undefined,
      };
    }
    if (draft?.kind === 'fillet' || draft?.kind === 'chamfer') return { faces: [], edges: [...draft.edges.map(edgeKey), ...preview.edges] };
    const chosen = connector.draft && places.find(place => place.key === connector.draft!.place);
    if (chosen?.ref) {
      const at = [connector.draft!.u, connector.draft!.v].map(value => typedLength(value, units));
      return { faces: [chosen.key], edges: [], circle: at.every(Number.isFinite) ? { center: fromFaceUV(at as [number, number], chosen.normal, chosen.center), normal: chosen.normal, radius: 2.5 } : undefined };
    }
    return noHighlight;
  }, [editor.draft, connector.draft, places, preview, topology, units, choosingFace]);
  const draft = session?.draft ?? null;

  useEffect(() => {
    if (!preselected || !exactTopology) return;
    // A face that was selected when the sketch was started is where it goes.
    if (choosingFace && !session!.place) {
      setPreselected(null);
      const face = preselected.type === 'face' && kernelFace(exactTopology, preselected.key);
      if (face && face.normal) pickFace(face.ref);
      return;
    }
    if (!editor.draft) return;
    setPreselected(null);
    if (preselected.type === 'face') {
      const face = kernelFace(exactTopology, preselected.key);
      if (face?.normal) editor.chooseFace(face);
    } else {
      const edge = kernelEdge(exactTopology, preselected.edge);
      if (edge?.ref) editor.toggleEdge(edge.ref);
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

  /** Open the cut, hole, fillet or chamfer panel, for a new feature or an existing one. */
  const openFeature = (kind: DraftKind, featureId?: string | null) => {
    if (kind === 'revolve') {
      openRevolve(featureId);
      return;
    }
    const picked = !featureId && base && selected && element ? preselect(selected.feature, element.key, base.id) : null;
    setPreselected(picked?.type === (kind === 'hole' ? 'face' : 'edge') && kind !== 'cut' ? picked : null);
    setPanel(null);
    setProblem('');
    setPreview(noHighlight);
    if (!featureId) setSelection(null);
    connector.close();
    editor.open(kind, featureId);
    kernel.retry();
  };

  /** The revolve panel turns the waiting sketch, or reopens a revolve already made. */
  const openRevolve = (featureId?: string | null) => {
    if (!part) return;
    const made = part.features.find((item): item is RevolveFeature => item.id === featureId && item.kind === 'revolve');
    const source = made ? part.features.find((item): item is SketchFeature => item.id === made.sketchId && item.kind === 'sketch') : openOne;
    if (!source) return;
    const frame = frameOf(source);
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
    const id = await editor.submit(kernel);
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
      startSketch('line', true);
      documents.announce('Pick a datum plane and draw the area to remove.');
    }
  };

  const discardSketch = () => attempt(() => {
    if (!part || !openOne) return;
    documents.apply(removeSketch(part, openOne.id), 'Discard sketch', 'Sketch discarded.');
    setSelection(null);
    editor.close();
  });

  const startSketch = (first: SketchTool = 'line', forCut = false) => {
    const chosen = base && selected && element?.type === 'face' ? preselect(selected.feature, element.key, base.id) : null;
    editor.close();
    connector.close();
    setPreviewPlane(null);
    setPreview(noHighlight);
    setSelection(null);
    resetSketching();
    setTool(first);
    setPreselected(chosen);
    setSession({ place: null, draft: null, editing: false, forCut, history: emptyStack() });
    documents.announce(base ? 'Pick a datum plane or a flat face to sketch on.' : 'Pick a datum plane to sketch on.');
  };

  /** Reopen one finished sketch, named by id; a dimension to edit may be named. */
  const editSketchOf = (sketchId: string | undefined, dimensionId?: string) => {
    const sketch = part && sketchesOf(part).find(item => item.id === sketchId);
    if (!part || !sketch) return;
    const frame = frameOf(sketch);
    if (!frame) {
      setProblem(`The face ${sketch.name} is drawn on cannot be placed yet.`);
      documents.announce(`The face ${sketch.name} is drawn on is missing or still being rebuilt.`);
      return;
    }
    const plane = planeOf(part, sketch.planeId);
    const solved = solver?.analyze(sketch).sketch ?? sketch;
    editor.close();
    connector.close();
    setSelection({ kind: 'sketch', id: sketch.id });
    resetSketching();
    setTool('select');
    const onFace = sketch.face && topology && faceLabels(topology, part).find(item => item.key === faceKey(sketch.face!));
    setSession({ place: { plane, frame, name: plane ?? (onFace ? onFace.label : 'a face') }, draft: newDraft(solved), editing: true, forCut: false, history: emptyStack() });
    const wanted = solved.dimensions.find(item => item.id === dimensionId);
    if (wanted) {
      setTarget(wanted);
      setPanel('dimension');
    }
    documents.announce('Editing the sketch. Finish applies it; Cancel keeps the original.');
  };
  const editSketch = (dimensionId?: string) => editSketchOf(sketch?.id, dimensionId);

  /** Start the drawing where it was asked for, while nothing has been placed yet. */
  const place = (on: string | FaceReference, at: SketchPlace) => {
    // Points belong to their plane, so the plane is fixed once one is placed.
    if (!part || !session || session.editing || session.draft?.sketch.points.length || session.draft?.pending.length) return;
    const fresh = newSketch(on), count = sketchesOf(part).length;
    setSession({ ...session, place: at, history: emptyStack(), draft: newDraft(count ? { ...fresh, name: `Sketch ${count + 1}` } : fresh) });
    setPreview(noHighlight);
    setProblem('');
    documents.announce(`Sketching on the ${at.name}.`);
  };

  const pickPlane = (plane: SketchPlane) => {
    if (!part) return;
    place(part.datumPlanes.find(item => item.plane === plane)!.id, { plane, frame: datumFrame(plane), name: `${plane} plane` });
  };

  const pickFace = (ref: FaceReference) => {
    const face = exactTopology && kernelFace(exactTopology, faceKey(ref));
    if (!face || !part) return;
    if (!face.normal) {
      setProblem('A sketch is drawn on a flat face.');
      return;
    }
    const name = faceLabels(exactTopology, part).find(item => item.key === faceKey(ref))!.label;
    place(face.ref, { plane: null, frame: faceFrame({ point: face.center, normal: face.normal }), name });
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
    if (tool !== 'select') changeDraft('Add point', current => addPoint(current, uv, tool));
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
    } else changeDraft('Add point', current => addPoint(current, snapPoint(current, uv, tolerance), tool));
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
    const name = { body: 'solid', planes: 'datum planes', sketch: 'sketch' }[visibilityTarget.kind];
    if (part) documents.apply(setPartVisibility(part, visibilityTarget, visible), `${visible ? 'Show' : 'Hide'} ${name}`);
  });

  const setUnits = (next: AuthoringUnit) => attempt(() => {
    if (document) documents.apply({ ...document, units: next }, 'Change units');
  });

  const revolveDraft = editor.draft?.kind === 'revolve' ? editor.draft : null;
  /** What the open revolve panel offers to turn about, and the swept shape shown before it is made. */
  const revolving = useMemo(() => {
    const source = part?.features.find((item): item is SketchFeature => item.id === revolveDraft?.sketchId && item.kind === 'sketch');
    const frame = source && frameOf(source);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- frameOf reads only the part and the built frames.
  }, [part, builtFrames, revolveDraft?.sketchId, revolveDraft?.axisId, revolveDraft?.angle]);

  /** What the scene draws over the solids. */
  const presentation = useMemo((): SketchPresentation => {
    if (!part) return emptyPresentation;
    const states = Object.fromEntries(analysis?.elements ?? []);
    if (session) {
      if (!session.place || !session.draft) return { ...emptyPresentation, mode: 'pick-plane', planes: sketchPlanes, activePlane: previewPlane };
      const { sketch: drawn, chain, pending } = session.draft;
      const from = chain && (tool === 'line' || tool === 'arc') ? [pointUv(drawn, chain.last)] : [];
      const { plane, frame } = session.place;
      return {
        mode: 'draw', planes: plane ? [plane] : [], activePlane: plane, drawing: frame,
        sketches: [{ frame, sketch: drawn, highlighted: false, states }],
        selection: picked,
        pending: tool === 'select' ? null : { tool, anchors: [...from, ...pending] },
      };
    }
    const chosen = selection?.kind === 'plane' ? part.datumPlanes.find(plane => plane.id === selection.id)?.plane ?? null : null;
    const shown = partVisibility(part);
    // Picking faces and edges needs an uncluttered model.
    const sketches = picking ? [] : sketchesOf(part).flatMap(item => {
      const highlighted = (selection?.kind === 'sketch' && selection.id === item.id) || revolveDraft?.sketchId === item.id;
      if (!highlighted && !shown.sketch(item.id)) return [];
      const frame = frameOf(item);
      return frame ? [{ frame, sketch: item, highlighted, states: Object.fromEntries(analyses.get(item.id)?.elements ?? []) }] : [];
    });
    return {
      ...emptyPresentation,
      planes: shown.planes ? sketchPlanes : chosen ? [chosen] : [],
      activePlane: chosen,
      sketches,
      selection: revolveDraft ? [revolveDraft.axisId] : [],
    };
  }, [part, session, selection, previewPlane, analysis, analyses, picked, tool, picking === null, builtFrames, revolveDraft?.sketchId, revolveDraft?.axisId]); // eslint-disable-line react-hooks/exhaustive-deps -- only whether picking matters.

  /** Dimension values shown on the sketch itself. */
  const labels = useMemo(() => {
    const onSketch = presentation.sketches.find(item => presentation.mode === 'draw' || item.highlighted);
    return onSketch && !revolveDraft ? sketchLabels(onSketch.frame, onSketch.sketch, units, analysis) : [];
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
    assembling, selectedMate, highlighted,
    document, part, units, solids, sketch, openSketch: openOne, extrusion, visibility,
    studying, setStudying, newStudy, facesOf, exportSolid: kernel.exportSolid, meshSolid: kernel.meshSolid, drawSolid: kernel.drawSolid, packetSolid: kernel.packetSolid, evaluateAssembly: kernel.evaluateAssembly,
    /** Build a candidate solid without touching the document, to compare options. */
    evaluate: kernel.check,
    selection, selected, element, select, filter, setFilter, feature,
    editor, openFeature, closeFeature, submitFeature, removeFeature, startCut, discardSketch,
    connector, openConnector, places,
    topology, highlight, setPreview, building, kernelError, failure, retryKernel: kernel.retry,
    session, sketching, draft, tool, chooseTool,
    picked, toggle, constrain, target, openDimension, applyDimension,
    constraintReason: (kind: ConstraintKind) => draft ? constraintProblem(draft.sketch, kind, picked) : undefined,
    canDimension: Boolean(draft && measureDimension(draft.sketch, picked)),
    analysis, sketchState, solverStatus, retrySolver,
    startSketch, editSketch, editSketchOf, editDepth, pickPlane, pickFace, choosingFace, faceChoices, revolving, base, setPreviewPlane, point, click, closeProfile, remove, deletePicked, cancel, escape, finish,
    undo, redo, undoLabel, redoLabel,
    panel, openPanel, extrude, setVisible, setUnits,
    problem, presentation, labels, dimension,
  };
}
export type Modeling = ReturnType<typeof useModeling>;
