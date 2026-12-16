import { useEffect, useMemo, useState } from 'react';
import { lengthFromMm } from '../lib/visualAuthoring';
import { emptyStack, record, redoStep, undoStep, type CommandStack } from './commandStack';
import type { AuthoringUnit } from '../types';
import { documentSolids } from './documentAdapter';
import type { PartDocument, SketchFeature } from './documents';
import { featureSize, type SketchPlane, type SolidPart } from './model';
import {
  extrudeSketch, extrusionOf, partVisibility, setExtrusionDepth, setPartVisibility, sketchOf, type VisibilityTarget,
} from './partAuthoring';
import type { DimensionContent } from './ProjectedDimensions';
import { addPoint, closeLoop, finishSketch, newSketch, profileDimension, resizeSketch, undoPoint, type SketchTool } from './sketchDraft';
import { emptyPresentation, planePoint, type SketchPresentation } from './SketchScene';
import type { SelectionFilter } from './SceneController';
import { solidTopology } from './topology';
import type { Documents } from './useDocuments';

export const sketchPlanes: SketchPlane[] = ['XY', 'XZ', 'YZ'];

/** `element` narrows a selected solid to one of its faces or edges. */
export type Selection = { kind: 'solid' | 'sketch' | 'plane'; id: string; element?: string } | null;
/** A sketch in progress. Without a plane the user is still choosing one. */
export interface SketchSession {
  plane: SketchPlane | null; draft: SketchFeature | null; editing: boolean;
  /** Undo inside the sketch. Finishing turns the whole sketch into one document step. */
  history: CommandStack<SketchFeature>;
}
export type FeaturePanel = 'depth' | 'dimension' | null;

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
export const lengthText = (valueMm: number, units: AuthoringUnit) => format(lengthFromMm(valueMm, units));
export const sizeText = (part: SolidPart, units: AuthoringUnit) =>
  `${featureSize(part.feature).map(value => lengthText(value, units)).join(' × ')} ${units}`;

const planeOf = (part: PartDocument, planeId: string): SketchPlane => part.datumPlanes.find(plane => plane.id === planeId)!.plane;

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
  /** Null after Escape: the sketch stays open but clicks place nothing. */
  const [tool, setTool] = useState<SketchTool | null>('line');
  const [filter, setFilterState] = useState<SelectionFilter>('body');
  const [clockwise, setClockwise] = useState(false);
  const [problem, setProblem] = useState('');
  // The planes carry no labels, so pointing at a plane button lights up its plane.
  const [previewPlane, setPreviewPlane] = useState<SketchPlane | null>(null);

  // Selection, drafts and editors belong to one document.
  const [owner, setOwner] = useState(documentId);
  if (owner !== documentId) {
    setOwner(documentId);
    setSelection(null);
    setSession(null);
    setPanel(null);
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
  const unsavedDrawing = Boolean(draft?.points.length);

  useEffect(() => {
    if (!unsavedDrawing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedDrawing]);

  /** Run an authoring step; a refused one leaves everything as it was and says why. */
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
    setProblem('');
  };

  const end = (message: string) => {
    setSession(null);
    setPanel(null);
    setProblem('');
    documents.announce(message);
  };

  const startSketch = () => {
    setPreviewPlane(null);
    setSelection(null);
    setPanel(null);
    setProblem('');
    setTool('line');
    setSession({ plane: null, draft: null, editing: false, history: emptyStack() });
    documents.announce('Pick a datum plane to sketch on.');
  };

  const editSketch = () => {
    if (!part || !sketch) return;
    setSelection({ kind: 'sketch', id: sketch.id });
    setPanel(null);
    setProblem('');
    setTool('line');
    setSession({ plane: planeOf(part, sketch.planeId), draft: structuredClone(sketch), editing: true, history: emptyStack() });
    documents.announce('Editing the sketch. Finish applies it; Cancel keeps the original.');
  };

  const pickPlane = (plane: SketchPlane) => {
    // Points belong to their plane, so the plane is fixed once one is placed.
    if (!part || !session || session.editing || session.draft?.points.length) return;
    setSession({ plane, editing: false, history: emptyStack(), draft: newSketch(part.datumPlanes.find(item => item.plane === plane)!.id) });
    setTool(current => current ?? 'line');
    setProblem('');
    documents.announce(`Sketching on the ${plane} plane.`);
  };

  const changeDraft = (label: string, change: (current: SketchFeature) => SketchFeature) => attempt(() => {
    if (!session?.draft) return;
    const next = change(session.draft);
    if (next !== session.draft) setSession({ ...session, draft: next, history: record(session.history, label, session.draft) });
  });

  /** A point typed into the panel. It picks the line tool up again if none is active. */
  const point = (uv: [number, number]) => {
    if (!tool) setTool('line');
    changeDraft('Add point', current => addPoint(current, uv, tool ?? 'line', clockwise));
  };
  /** A click on the plane, which places nothing without an active tool. */
  const clickPoint = (uv: [number, number]) => { if (tool) point(uv); };
  const closeProfile = () => changeDraft('Close profile', closeLoop);
  const removePoint = () => changeDraft('Remove point', undoPoint);

  const stopTool = () => {
    setTool(null);
    documents.announce('Drawing tool off. Press L or A to draw again.');
  };

  const travelDraft = (step: typeof undoStep<SketchFeature>, verb: string) => {
    const move = session?.draft ? step(session.history, session.draft) : null;
    if (!move) return false;
    setSession({ ...session!, draft: move.state, history: move.stack });
    setProblem('');
    documents.announce(`${verb} ${move.label}.`);
    return true;
  };
  /** Undo and redo act on the sketch while one is open, else on the document. */
  const travel = (step: typeof undoStep<SketchFeature>, verb: string, onDocument: () => boolean) => {
    if (sketching) return travelDraft(step, verb);
    if (!onDocument()) return false;
    // An open editor would still show the value from before.
    setPanel(null);
    setProblem('');
    return true;
  };
  const undo = () => travel(undoStep, 'Undid', documents.undo);
  const redo = () => travel(redoStep, 'Redid', documents.redo);
  const undoLabel = sketching ? session.history.past.at(-1)?.label : documents.undoLabel;
  const redoLabel = sketching ? session.history.future.at(-1)?.label : documents.redoLabel;

  const cancel = () => end('Sketch cancelled. The part is unchanged.');

  const finish = () => attempt(() => {
    if (!part || !draft) return;
    const next = finishSketch(part, draft);
    documents.apply(next, session!.editing ? 'Edit sketch' : 'Sketch');
    setSelection({ kind: next.body ? 'solid' : 'sketch', id: next.body?.id ?? draft.id });
    end(next.body ? 'Sketch updated and the solid rebuilt.' : 'Sketch finished. Extrude it to make a solid.');
  });

  const extrude = (depthMm: number) => attempt(() => {
    if (!part) return;
    if (extrusion) {
      documents.apply(setExtrusionDepth(part, extrusion.id, depthMm), 'Edit depth', 'Extrusion depth updated.');
    } else {
      if (!sketch) throw Error('Finish a closed sketch first.');
      const next = extrudeSketch(part, sketch.id, depthMm);
      documents.apply(next, 'Extrude', 'Extruded. Save the part to keep it.');
      setSelection({ kind: 'solid', id: next.body!.id });
    }
    setPanel(null);
  });

  const resize = (valueMm: number) => attempt(() => {
    if (!part) return;
    if (draft) {
      const next = sketchOf(resizeSketch(part, draft, valueMm))!;
      setSession({ ...session!, draft: next, history: record(session!.history, 'Scale profile', draft) });
    } else {
      if (!sketch) throw Error('Finish a closed sketch first.');
      documents.apply(resizeSketch(part, sketch, valueMm), 'Scale profile', 'Profile scaled to the dimension.');
    }
    setPanel(null);
  });

  const setVisible = (target: VisibilityTarget, visible: boolean) => attempt(() => {
    const name = { body: 'solid', planes: 'datum planes', sketch: 'sketch' }[target.kind];
    if (part) documents.apply(setPartVisibility(part, target, visible), `${visible ? 'Show' : 'Hide'} ${name}`);
  });

  const setUnits = (next: AuthoringUnit) => attempt(() => {
    if (document) documents.apply({ ...document, units: next }, 'Change units');
  });

  /** What the scene draws over the solids. */
  const presentation = useMemo((): SketchPresentation => {
    if (!part) return emptyPresentation;
    if (session) {
      return session.plane && session.draft
        ? { mode: 'draw', idle: tool === null, planes: [session.plane], activePlane: session.plane, sketches: [{ plane: session.plane, sketch: session.draft, highlighted: false }] }
        : { mode: 'pick-plane', planes: sketchPlanes, activePlane: previewPlane, sketches: [] };
    }
    const chosen = selection?.kind === 'plane' ? part.datumPlanes.find(plane => plane.id === selection.id)?.plane ?? null : null;
    const shown = partVisibility(part);
    const feature = sketchOf(part);
    const highlighted = selection?.kind === 'sketch' && selection.id === feature?.id;
    return {
      mode: 'view',
      planes: shown.planes ? sketchPlanes : chosen ? [chosen] : [],
      activePlane: chosen,
      sketches: feature && (highlighted || shown.sketch(feature.id)) ? [{ plane: planeOf(part, feature.planeId), sketch: feature, highlighted }] : [],
    };
  }, [part, session, selection, previewPlane, tool]);

  /** The value shown on the model itself. */
  const dimension = useMemo((): DimensionContent | null => {
    const onSketch = presentation.sketches.find(item => presentation.mode === 'draw' || item.highlighted);
    if (onSketch) {
      const measured = profileDimension(onSketch.sketch);
      if (!measured) return null;
      const [u, v] = [0, 1].map(axis => (measured.start[axis] + measured.end[axis]) / 2);
      return {
        owner: onSketch.sketch.id,
        text: `${lengthText(measured.valueMm, units)} ${units}`,
        anchor: planePoint(onSketch.plane, u, v).toArray(),
        onActivate: () => openPanel('dimension'),
      };
    }
    // A face or edge is measured in the selection panel, not by the body's callout.
    if (presentation.mode !== 'view' || !selected || element) return null;
    return { owner: selected.id, text: sizeText(selected, units), onActivate: extrusion ? () => openPanel('depth') : undefined };
  }, [presentation, selected, element, units, extrusion]);

  return {
    document, part, units, solids, sketch, extrusion, visibility,
    selection, selected, element, select, filter, setFilter,
    session, sketching, draft, tool, setTool, stopTool, clockwise, setClockwise,
    startSketch, editSketch, pickPlane, setPreviewPlane, point, clickPoint, closeProfile, removePoint, cancel, finish,
    undo, redo, undoLabel, redoLabel,
    panel, openPanel, extrude, resize, setVisible, setUnits,
    problem, presentation, dimension,
  };
}
export type Modeling = ReturnType<typeof useModeling>;
