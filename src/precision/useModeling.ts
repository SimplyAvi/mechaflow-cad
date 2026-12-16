import { useEffect, useMemo, useState } from 'react';
import { lengthFromMm } from '../lib/visualAuthoring';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from './commandStack';
import type { AuthoringUnit } from '../types';
import { documentSolids } from './documentAdapter';
import type { PartDocument } from './documents';
import { featureSize, type SketchPlane, type SolidPart } from './model';
import {
  extrudeSketch, extrusionOf, partVisibility, setExtrusionDepth, setPartVisibility, sketchOf, type VisibilityTarget,
} from './partAuthoring';
import type { UV } from './profile';
import type { DimensionContent } from './ProjectedDimensions';
import { constraintProblem, measureDimension, sameDimension, withConstraint, withDimension } from './sketchConstraints';
import {
  addPoint, closeLoop, deleteElements, endShape, finishSketch, newDraft, newSketch, removeItem, snapPoint, type Draft, type SketchTool,
} from './sketchDraft';
import { elementAt, elementKind, pointUv } from './sketchGeometry';
import { sketchLabels } from './sketchLabels';
import { emptyPresentation, type SketchPresentation } from './SketchScene';
import type { ConstraintKind, SketchDimension } from './documents';
import { loadedSolver, loadSketchSolver, type SketchAnalysis, type SketchSolver } from './sketchSolver';
import type { SelectionFilter } from './SceneController';
import { solidTopology } from './topology';
import type { Documents } from './useDocuments';

export const sketchPlanes: SketchPlane[] = ['XY', 'XZ', 'YZ'];

/** `element` narrows a selected solid to one of its faces or edges. */
export type Selection = { kind: 'solid' | 'sketch' | 'plane'; id: string; element?: string } | null;
/** One undoable moment of a sketch. The tool travels with it, because the clicks of
 * an unfinished shape only mean something to the tool that took them. */
interface SketchState { draft: Draft; tool: SketchTool }
/** A sketch in progress. Without a plane the user is still choosing one. */
export interface SketchSession {
  plane: SketchPlane | null; draft: Draft | null; editing: boolean;
  /** Undo inside the sketch. Finishing turns the whole sketch into one document step. */
  history: CommandStack<SketchState>;
}
export type FeaturePanel = 'depth' | 'dimension' | null;

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
export const lengthText = (valueMm: number, units: AuthoringUnit) => format(lengthFromMm(valueMm, units));
export const sizeText = (part: SolidPart, units: AuthoringUnit) =>
  `${featureSize(part.feature).map(value => lengthText(value, units)).join(' × ')} ${units}`;

const planeOf = (part: PartDocument, planeId: string): SketchPlane => part.datumPlanes.find(plane => plane.id === planeId)!.plane;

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
export function useModeling(documents: Documents) {
  const document = documents.active?.file.document;
  const documentId = document?.id ?? '';
  const part = document?.kind === 'part' ? document : undefined;
  const units = document?.units ?? 'mm';
  const sketch = part && sketchOf(part);
  const extrusion = part && extrusionOf(part);
  const visibility = useMemo(() => part && partVisibility(part), [part]);
  const [selection, setSelection] = useState<Selection>(null);
  const [session, setSession] = useState<SketchSession | null>(null);
  const sketching = session !== null;
  const solids = useMemo(() => {
    // While sketching, the solid would cover the profile being drawn.
    if (!document || sketching || (document.kind === 'part' && !partVisibility(document).body)) return [];
    return documentSolids(document);
  }, [document, sketching]);
  const [panel, setPanel] = useState<FeaturePanel>(null);
  const [tool, setTool] = useState<SketchTool>('line');
  const [filter, setFilterState] = useState<SelectionFilter>('body');
  /** Sketch elements chosen for the next constraint or dimension. */
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<SketchDimension | null>(null);
  const [problem, setProblem] = useState('');
  // The planes carry no labels, so pointing at a plane button lights up its plane.
  const [previewPlane, setPreviewPlane] = useState<SketchPlane | null>(null);
  const { solver, solverStatus, retrySolver } = useSolver();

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
  }

  const selected = selection?.kind === 'solid' ? solids.find(solid => solid.id === selection.id) : undefined;
  const element = useMemo(() => {
    if (!selected || !selection?.element) return undefined;
    const { faces, edges } = solidTopology(selected.feature);
    const face = faces.find(item => item.key === selection.element);
    if (face) return { key: face.key, type: 'face' as const, label: face.label, value: face.areaMm2 };
    const edge = edges.find(item => item.key === selection.element);
    return edge && { key: edge.key, type: 'edge' as const, label: edge.label, value: edge.lengthMm };
  }, [selected, selection]);
  const draft = session?.draft ?? null;
  const unsavedDrawing = Boolean(draft && (draft.sketch.points.length || draft.pending.length));
  const shownSketch = session ? draft?.sketch : sketch;
  const analysis: SketchAnalysis | null = useMemo(
    () => solver && shownSketch ? solver.analyze(shownSketch) : null,
    [solver, shownSketch],
  );

  useEffect(() => {
    if (!unsavedDrawing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedDrawing]);

  /** Run an authoring step; a refused one leaves everything as it was and says why. */
  const attempt = (step: () => void) => {
    try {
      step();
      setProblem('');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const select = (next: Selection) => {
    setSelection(next);
    if (next?.id !== selection?.id) setPanel(null);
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
    if (next !== 'dimension') setTarget(null);
    setProblem('');
  };

  const resetSketching = () => {
    setPanel(null);
    setPicked([]);
    setTarget(null);
    setProblem('');
  };

  const end = (message: string) => {
    setSession(null);
    resetSketching();
    documents.announce(message);
  };

  const startSketch = () => {
    setPreviewPlane(null);
    setSelection(null);
    resetSketching();
    setTool('line');
    setSession({ plane: null, draft: null, editing: false, history: emptyStack() });
    documents.announce('Pick a datum plane to sketch on.');
  };

  /** Reopen the finished sketch; a dimension to edit may be named. */
  const editSketch = (dimensionId?: string) => {
    if (!part || !sketch) return;
    const solved = solver?.analyze(sketch).sketch ?? sketch;
    setSelection({ kind: 'sketch', id: sketch.id });
    resetSketching();
    setTool('select');
    setSession({ plane: planeOf(part, sketch.planeId), draft: newDraft(solved), editing: true, history: emptyStack() });
    const wanted = solved.dimensions.find(item => item.id === dimensionId);
    if (wanted) {
      setTarget(wanted);
      setPanel('dimension');
    }
    documents.announce('Editing the sketch. Finish applies it; Cancel keeps the original.');
  };

  const pickPlane = (plane: SketchPlane) => {
    // Points belong to their plane, so the plane is fixed once one is placed.
    if (!part || !session || session.editing || session.draft?.sketch.points.length || session.draft?.pending.length) return;
    const planeId = part.datumPlanes.find(item => item.plane === plane)!.id;
    setSession({ plane, editing: false, history: emptyStack(), draft: newDraft(newSketch(planeId)) });
    setProblem('');
    documents.announce(`Sketching on the ${plane} plane.`);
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
    setSelection({ kind: next.body ? 'solid' : 'sketch', id: next.body?.id ?? settled.id });
    end(next.body ? 'Sketch updated and the solid rebuilt.' : 'Sketch finished. Extrude it to make a solid.');
  });

  const extrude = (depthMm: number) => attempt(() => {
    if (!part) return;
    if (extrusion) {
      documents.apply(setExtrusionDepth(part, extrusion.id, depthMm), 'Edit depth', 'Extrusion depth updated.');
    } else {
      if (!sketch) throw Error('Finish a closed sketch first.');
      const result = solver?.analyze(sketch);
      if (result && (result.conflicting.length || result.problem)) throw Error('The sketch is over-defined. Edit it and remove the conflict first.');
      const next = extrudeSketch(part, sketch.id, depthMm);
      documents.apply(next, 'Extrude', 'Extruded. Save the part to keep it.');
      setSelection({ kind: 'solid', id: next.body!.id });
    }
    setPanel(null);
  });

  const setVisible = (visibilityTarget: VisibilityTarget, visible: boolean) => attempt(() => {
    const name = { body: 'solid', planes: 'datum planes', sketch: 'sketch' }[visibilityTarget.kind];
    if (part) documents.apply(setPartVisibility(part, visibilityTarget, visible), `${visible ? 'Show' : 'Hide'} ${name}`);
  });

  const setUnits = (next: AuthoringUnit) => attempt(() => {
    if (document) documents.apply({ ...document, units: next }, 'Change units');
  });

  /** What the scene draws over the solids. */
  const presentation = useMemo((): SketchPresentation => {
    if (!part) return emptyPresentation;
    const states = Object.fromEntries(analysis?.elements ?? []);
    if (session) {
      if (!session.plane || !session.draft) return { ...emptyPresentation, mode: 'pick-plane', planes: sketchPlanes, activePlane: previewPlane };
      const { sketch: drawn, chain, pending } = session.draft;
      const from = chain && (tool === 'line' || tool === 'arc') ? [pointUv(drawn, chain.last)] : [];
      return {
        mode: 'draw', planes: [session.plane], activePlane: session.plane,
        sketches: [{ plane: session.plane, sketch: drawn, highlighted: false, states }],
        selection: picked,
        pending: tool === 'select' ? null : { tool, anchors: [...from, ...pending] },
      };
    }
    const chosen = selection?.kind === 'plane' ? part.datumPlanes.find(plane => plane.id === selection.id)?.plane ?? null : null;
    const shown = partVisibility(part);
    const feature = sketchOf(part);
    const highlighted = selection?.kind === 'sketch' && selection.id === feature?.id;
    return {
      ...emptyPresentation,
      planes: shown.planes ? sketchPlanes : chosen ? [chosen] : [],
      activePlane: chosen,
      sketches: feature && (highlighted || shown.sketch(feature.id)) ? [{ plane: planeOf(part, feature.planeId), sketch: feature, highlighted, states }] : [],
    };
  }, [part, session, selection, previewPlane, analysis, picked, tool]);

  /** Dimension values shown on the sketch itself. */
  const labels = useMemo(() => {
    const onSketch = presentation.sketches.find(item => presentation.mode === 'draw' || item.highlighted);
    return onSketch ? sketchLabels(onSketch.plane, onSketch.sketch, units, analysis) : [];
  }, [presentation, units, analysis]);

  /** The size shown on the selected solid. */
  const dimension = useMemo((): DimensionContent | null => {
    // A face or edge is measured in the selection panel, not by the body's callout.
    if (presentation.mode !== 'view' || !selected || element || labels.length) return null;
    return { owner: selected.id, text: sizeText(selected, units), onActivate: extrusion ? () => openPanel('depth') : undefined };
  }, [presentation, selected, element, units, extrusion, labels]);

  return {
    document, part, units, solids, sketch, extrusion, visibility,
    selection, selected, element, select, filter, setFilter,
    session, sketching, draft, tool, chooseTool,
    picked, toggle, constrain, target, openDimension, applyDimension,
    constraintReason: (kind: ConstraintKind) => draft ? constraintProblem(draft.sketch, kind, picked) : undefined,
    canDimension: Boolean(draft && measureDimension(draft.sketch, picked)),
    analysis, solverStatus, retrySolver,
    startSketch, editSketch, pickPlane, setPreviewPlane, point, click, closeProfile, remove, deletePicked, cancel, escape, finish,
    undo, redo, undoLabel, redoLabel,
    panel, openPanel, extrude, setVisible, setUnits,
    problem, presentation, labels, dimension,
  };
}
export type Modeling = ReturnType<typeof useModeling>;
