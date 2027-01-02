import {
  Activity, Anchor, Bolt, BookMarked, Box, Boxes, Cable, CarFront, Check, Circle, CircleQuestionMark, DraftingCompass, Drill, Download, Equal, Expand, Eye,
  Factory, FileJson, FilePlus, FileText, FlaskConical, FlipHorizontal2, FolderOpen, Gauge, Hand, Hexagon, Inbox, LibraryBig, Link2, ListChecks, ListOrdered, ListTree, LocateFixed, Maximize2, MousePointer2,
  MoveVertical, OctagonX, PackageMinus, PackagePlus, PanelLeft, Plug, RectangleHorizontal, Redo2, Rotate3d, RotateCcw, Ruler, RulerDimensionLine, Save, Scale, ScanLine, Sheet,
  Slash, Spline, Square, SquareArrowOutUpRight, SquareDashed, SquarePen, SquareRoundCorner, Store, Trash2, Undo2, VectorSquare, WandSparkles, Waypoints, X, type LucideIcon,
} from 'lucide-react';
import { analysisProblem } from '../analysis/run';
import { carLabProblem } from '../car/lab';
import {
  ArcIcon, CenterlineIcon, ChamferIcon, CircularPatternIcon, CloseProfileIcon, CoincidentIcon, CutIcon, DatumPlaneIcon, ExtrudeIcon, HorizontalIcon,
  LayoutLinkIcon, LinearPatternIcon, LoftIcon, ParallelIcon, PerpendicularIcon, RevolveIcon, PinIcon, ScrewIcon, SealGrooveIcon, TangentIcon, TensionCableIcon, ThreadIcon, KeywayIcon, RingGrooveIcon, BearingSeatIcon, ShaftIcon, VerticalIcon, FittingIcon, CouplingEndIcon,
} from './cadIcons';
import type { StandardView } from './camera';
import { isStandardPart, type ConstraintKind } from './documents';
import { isRemovable, profileChoices } from './partAuthoring';
import type { Shortcut } from './keyboard';
import type { SelectionFilter } from './SceneController';
import { constraintKinds } from './sketchConstraints';
import { canCloseLoop, isDrawTool, type SketchTool } from './sketchDraft';
import { analysisRefusal, subjectOf } from './studies';
import { systemTreeProblem } from './systemTree';
import type { Documents } from './useDocuments';
import type { LayoutTool } from '../layout/useLayout';
import { copyable, type OpenKind } from './featureDraft';
import type { Modeling } from './useModeling';
import type { Projects } from '../workspace/useWorkspace';

/* Every command the workspace offers, once. The ribbon, the viewport bars, their
 * tooltips, the hotkeys and the help dialog all read this. */

export interface Command {
  label: string;
  icon: LucideIcon;
  run: () => void;
  /** Why it cannot run now. */
  reason?: string | false;
  /** Nothing is open for it to act on, so the ribbon leaves it out rather than greying it. */
  absent?: boolean;
  shortcuts?: Shortcut[];
  /** Tooltip text where the label alone does not say what will happen. */
  hint?: string;
  pressed?: boolean;
  expanded?: boolean;
  primary?: boolean;
  /** It draws, constrains, or makes or changes solid geometry, so its icon is blue. */
  geometry?: boolean;
  /** A count of things waiting, shown beside the label. */
  badge?: { count: number; label: string };
}

export const constraintLabels: Record<ConstraintKind, string> = {
  coincident: 'Coincident', horizontal: 'Horizontal', vertical: 'Vertical', parallel: 'Parallel',
  perpendicular: 'Perpendicular', equal: 'Equal', tangent: 'Tangent',
};

const constraintIcons: Record<ConstraintKind, LucideIcon> = {
  coincident: CoincidentIcon, horizontal: HorizontalIcon, vertical: VerticalIcon, parallel: ParallelIcon,
  perpendicular: PerpendicularIcon, equal: Equal, tangent: TangentIcon,
};

/** Commands on the open document. With none open they are absent. */
const onDocument = [
  'save', 'download', 'partTree', 'drawing', 'newSketch', 'editSketch', 'startLine', 'startRectangle', 'startCircle', 'startArc', 'startPolygon',
  'extrude', 'revolve', 'loft', 'editDepth', 'cut', 'hole', 'thread', 'keyway', 'ringGroove', 'sealGroove', 'bearingSeat', 'couplingSeat', 'linearPattern', 'circularPattern', 'mirror', 'fillet', 'chamfer', 'datumPlane', 'connector',
  'fasteners', 'study', 'decisions', 'analyses', 'carLab', 'checks', 'fit', 'measure',
] as const;

export const standardViews: { view: StandardView; label: string; key: string }[] = [
  { view: 'front', label: 'Front', key: '1' },
  { view: 'back', label: 'Back', key: '2' },
  { view: 'left', label: 'Left', key: '3' },
  { view: 'right', label: 'Right', key: '4' },
  { view: 'top', label: 'Top', key: '5' },
  { view: 'bottom', label: 'Bottom', key: '6' },
  { view: 'isometric', label: 'Iso', key: '7' },
];

export interface CommandContext {
  documents: Documents;
  modeling: Modeling;
  /** Opening and closing projects undo here while it is the last thing done. */
  projects: Pick<Projects, 'busy' | 'undoLabel' | 'redoLabel' | 'undo' | 'redo'>;
  /** The scene could not start, so nothing that needs the canvas can run. */
  sceneError: boolean;
  treeOpen: boolean;
  referencesOpen: boolean;
  partsOpen: boolean;
  onSourcing: () => void;
  exploded: boolean;
  /** Whether the motors' solids are left out of the view, the person being shown wearing the motors instead. */
  motorsWorn: boolean;
  /** Whether any joint of the assembly can move. */
  canMove: boolean;
  onToggleMotion: () => void;
  wristOpen: boolean;
  onToggleWrist: () => void;
  studyOpen: boolean;
  decisionsOpen: boolean;
  analysesOpen: boolean;
  onToggleAnalyses: () => void;
  onCarLab: () => void;
  /** What the Car lab ribbon tab does, while the car lab's tab is the one shown; null otherwise, which leaves its commands out. */
  carLab: {
    /** Its steps and the model beside them are shown. */
    rail: boolean;
    onRail: () => void;
    onRestart: () => void;
    onDownload: (extension: 'csv' | 'json') => void;
    onDecisions: () => void;
  } | null;
  checksOpen: boolean;
  /** Checks that fail or are out of date, across the open design. */
  toFix: number;
  onToggleChecks: () => void;
  /** The assembly fit panel is open. */
  fitOpen: boolean;
  onToggleFit: () => void;
  onToggleDecisions: (instanceId: string | null) => void;
  onFabrication: () => void;
  onReport: () => void;
  onDrawing: () => void;
  onToggleReferences: () => void;
  onToggleParts: () => void;
  /** Open the library to insert from it. */
  onProposeFasteners: () => void;
  onSizeFasteners: () => void;
  onToggleWiring: () => void;
  wiringOpen: boolean;
  layoutOpen: boolean;
  /** The design is for a forearm, wrist or hand, which shows the body and not the arm layout. */
  layoutHidden: boolean;
  /** The design has no motor (a design for the forearm, wrist or hand), so Wrist control, which drives a gripper's servo, is left off the ribbon. */
  noMotors: boolean;
  onToggleLayout: () => void;
  /** The layout tool in hand, while the layout is being worked on. */
  layoutTool: LayoutTool | null;
  onDrawLayout: (tool: LayoutTool) => void;
  /** Something of the layout is selected, which Delete then takes. */
  layoutSelection: boolean;
  onDeleteLayout: () => void;
  onOpen: () => void;
  /** Write a copy of the document out, asking first if it holds body measurements. */
  onDownload: () => void;
  measureOpen: boolean;
  onToggleMeasure: () => void;
  /** The hand assist standard, for a design for a person's hand or wrist; absent for any other design. */
  standardOpen: boolean;
  onToggleStandard: (() => void) | null;
  /** The arm assist standard, for a design for a person's whole arm; absent for any other design. */
  armStandardOpen: boolean;
  onToggleArmStandard: (() => void) | null;
  /** The hip assist standard, for a design for a person's hips and legs; absent for any other design. */
  hipsStandardOpen: boolean;
  onToggleHipsStandard: (() => void) | null;
  /** The suit standard, for a design for a person with an arm or a leg a module is made for; absent for any other design. */
  suitStandardOpen: boolean;
  onToggleSuitStandard: (() => void) | null;
  suitInUseOpen: boolean;
  onToggleSuitInUse: (() => void) | null;
  onNewDesign: () => void;
  onInsert: () => void;
  /** Opens the part behind the selected component or tree node, when one is selected. */
  onOpenPart?: () => void;
  /** Why the selection has no part to open. */
  openPartReason?: string;
  onHelp: () => void;
  onToggleTree: () => void;
  onToggleExploded: () => void;
  onFit: () => void;
  onView: (view: StandardView) => void;
  /** Whether the view holds anything, proposed geometry included. */
  hasContent: boolean;
  onPropose: () => void;
  onProposeTree: () => void;
  onToggleProposals: () => void;
  proposalsOpen: boolean;
  /** Proposals still to review in the active document. */
  waiting: number;
}

export function workspaceCommands({ fitOpen, onToggleFit, documents, modeling, projects, sceneError, treeOpen, referencesOpen, partsOpen, onSourcing, exploded, motorsWorn, studyOpen, decisionsOpen, onToggleDecisions, onFabrication, analysesOpen, onToggleAnalyses, onCarLab, carLab, checksOpen, toFix, onToggleChecks, onReport, onDrawing, canMove, onToggleMotion, wristOpen, onToggleWrist, onToggleReferences, onToggleWiring, wiringOpen, layoutOpen, layoutHidden, noMotors, onToggleLayout, layoutTool, onDrawLayout, layoutSelection, onDeleteLayout, onToggleParts, onInsert, onProposeFasteners, onSizeFasteners, onOpen, onDownload, measureOpen, onToggleMeasure, standardOpen, onToggleStandard, armStandardOpen, onToggleArmStandard, hipsStandardOpen, onToggleHipsStandard, suitStandardOpen, onToggleSuitStandard, suitInUseOpen, onToggleSuitInUse, onNewDesign, onOpenPart, openPartReason, onHelp, onToggleTree, onToggleExploded, onFit, onView, hasContent, onPropose, onProposeTree, onToggleProposals, proposalsOpen, waiting }: CommandContext) {
  const { active, storage, busy } = documents;
  const { part, sketch, openSketch, extrusion, base, feature, session, sketching, draft, tool, panel, filter, selection, visibility, assembling, selected, selectedMate } = modeling;

  const unready = storage === 'opening' || busy || projects.busy ? 'Working…' : false;
  const locked = unready || (sketching && 'Finish or cancel the sketch first.');
  const noDocument = !active && 'Open or create a document first.';
  const noScene = sceneError && 'The 3D view is unavailable.';
  // Inside a sketch the keys walk its own edits.
  const undo = !sketching && projects.undoLabel ? { label: projects.undoLabel, run: () => void projects.undo() } : { label: modeling.undoLabel, run: modeling.undo };
  const redo = !sketching && projects.redoLabel ? { label: projects.redoLabel, run: () => void projects.redo() } : { label: modeling.redoLabel, run: modeling.redo };
  const needPart = noDocument || (!part && 'Sketches and features belong to parts.');
  /** A standard screw's or pin's shape comes from its size, so nothing is drawn on it. */
  const fastener = part?.features.find(item => item.kind === 'fastener')?.standard.component;
  /** Cuts, holes, patterns, blends, threads and planes change a solid modeled here. */
  const needSolid = needPart || locked || noScene
    || (!base && (fastener ? `A standard ${fastener} is changed by its size. Edit it in the tree.` : part!.body ? 'This imported solid has no exact geometry to change yet.' : 'Extrude a sketch first.'));
  const imported = Boolean(part?.body) && !base && !fastener;
  /** Extrude, revolve and loft add material: to nothing, or to a solid modeled here. */
  const needAddable = needPart || locked || (fastener && `A standard ${fastener} cannot be added to.`) || (imported && 'An imported solid cannot be added to yet.');
  /** Extrude and revolve take a finished sketch nothing has used. */
  const needSketch = needAddable || (!openSketch && (base ? 'Draw another sketch first, on a plane or a face.' : 'Finish a closed sketch first.'));
  const open = modeling.editor.draft;
  const editing = open?.kind === 'pattern' ? open.layout : open?.kind;
  /** A selected feature that Delete and its summary act on. */
  const removable = feature && part && isRemovable(part, feature) ? feature : null;
  const onSolid = (label: string, icon: LucideIcon, kind: OpenKind, hint: string, run: () => void): Command => ({ label, icon, hint, geometry: true, expanded: editing === kind, reason: needSolid, run });
  const drawing = session?.draft ?? null;
  const notDrawing = !sketching ? 'Start a sketch first.' : !drawing && 'Pick a plane first.';
  const noEdges = notDrawing || (!draft!.sketch.entities.length && 'Add an edge first.');
  const solverDown = modeling.solverStatus === 'failed' ? 'The constraint solver could not start.'
    : modeling.solverStatus === 'loading' && 'The constraint solver is still loading.';
  const toolIcons: Record<SketchTool, LucideIcon> = { select: MousePointer2, line: Slash, rectangle: RectangleHorizontal, circle: Circle, arc: ArcIcon, centerline: CenterlineIcon, polygon: Hexagon, dimension: RulerDimensionLine };
  const drawTool = (name: SketchTool, label: string, key: string): Command => ({
    label, icon: toolIcons[name], shortcuts: [{ key }], hint: name === 'select' ? 'Select geometry' : `Draw with ${label.toLowerCase()}`,
    geometry: name !== 'select', pressed: Boolean(drawing) && tool === name, reason: notDrawing, run: () => modeling.chooseTool(name),
  });
  // A sketch waiting to be used does not stop another: a loft takes several.
  const sketchRefused = needPart || unready || noScene || (fastener && `A standard ${fastener} cannot be sketched on.`)
    || (imported && 'Imported solids cannot be sketched on yet.');
  // A sketch tool picked outside a sketch starts one, with that tool in hand.
  const startWith = (name: SketchTool, label: string): Command => ({
    label, icon: toolIcons[name], hint: `Start a sketch with the ${label.toLowerCase()} tool`, geometry: true,
    reason: (sketching && 'Finish or cancel the sketch first.') || sketchRefused, run: () => modeling.startSketch(name),
  });
  const constraints = Object.fromEntries(constraintKinds.map(kind => [kind, {
    label: constraintLabels[kind], icon: constraintIcons[kind], geometry: true, reason: notDrawing || solverDown || modeling.constraintReason(kind), run: () => modeling.constrain(kind),
  }])) as Record<ConstraintKind, Command>;
  const components = assembling.assembly?.instances ?? [];
  const component = components.find(item => item.id === selected?.id);
  const needComponent = unready || (!component && 'Select a component first.');
  // Undo under a joint that is still being moved would be overwritten when it is let go.
  const held = assembling.moving && 'Release the joint first.';
  const nothingTo = (verb: string) => sketching ? `Nothing to ${verb} in this sketch.` : `Nothing to ${verb}.`;
  const selectFilter = (next: SelectionFilter, label: string, icon: LucideIcon, key: string): Command => ({
    label, icon, pressed: filter === next, shortcuts: [{ key, shift: true }],
    hint: `Select ${label.toLowerCase()}`,
    reason: (sketching && 'Finish or cancel the sketch first.') || (editing && editing !== 'cut' && 'Close the feature panel first.'),
    run: () => modeling.setFilter(next),
  });
  // What the show/hide hotkey acts on: the selected sketch, plane or solid of a part.
  const hideable = !sketching && part
    ? selection?.kind === 'sketch' ? { kind: 'sketch' as const, id: selection.id }
      : feature?.kind === 'plane' ? { kind: 'plane' as const, id: feature.id }
        : selection?.kind === 'solid' ? { kind: 'body' as const } : null
    : null;
  /** Mirrors and patterns copy what a cut or hole removes. */
  const needCopyable = needSolid || (!part!.features.some(copyable) && 'Make a cut or hole first: patterns and mirrors copy them.');
  const patterned = (label: string, icon: LucideIcon, kind: 'linear' | 'circular' | 'mirror', hint: string): Command => ({
    label, icon, hint, geometry: true, expanded: editing === kind, reason: needCopyable, run: () => modeling.openFeature(kind),
  });

  // A study is of one part: the open one, or the selected component.
  const studySubject = active && subjectOf(active.file.document, assembling.assembly ? component?.id ?? null : null);

  const view = Object.fromEntries(standardViews.map(({ view, label, key }) =>
    [`view-${view}`, { label, icon: Box, shortcuts: [{ key }], hint: `${label} view`, reason: noScene, run: () => onView(view) }]),
  ) as Record<`view-${StandardView}`, Command>;

  const hiddenLayoutReason = 'A design for a forearm, wrist or hand shows the body and what it wears, without the arm layout.';
  const drawLayout = (tool: LayoutTool, label: string, icon: LucideIcon, hint: string): Command => ({
    label, icon, hint, pressed: layoutTool === tool, geometry: true,
    reason: locked || noDocument || (layoutHidden && hiddenLayoutReason) || (!assembling.assembly && 'A layout belongs to an assembly.'), run: () => onDrawLayout(tool),
  });

  const commands = {
    newDesign: { icon: FilePlus, label: 'New design…', reason: locked, run: onNewDesign },
    newPart: { icon: Box, label: 'New part', reason: locked, run: () => documents.create('part') },
    newScrew: { icon: ScrewIcon, label: 'New screw', hint: 'A standard screw or bolt as a part of its own', reason: locked, run: modeling.newScrew },
    newPin: { icon: PinIcon, label: 'New pin', hint: 'A standard dowel or clevis pin as a part of its own', reason: locked, run: modeling.newPin },
    newFitting: { icon: FittingIcon, label: 'New fitting', hint: 'A threaded insert, blind rivet, die spring or shaft coupling as a part of its own', reason: locked, run: modeling.newFitting },
    newShaft: { icon: ShaftIcon, label: 'New shaft', hint: 'A round steel shaft as a part of its own, for keyways and ring grooves', reason: locked, run: modeling.newShaft },
    newAssembly: { icon: Boxes, label: 'New assembly', reason: locked, run: () => documents.create('assembly') },
    open: { icon: FolderOpen, label: 'Open…', shortcuts: [{ key: 'o', mod: true }], reason: locked, run: onOpen },
    save: {
      icon: Save, label: 'Save', shortcuts: [{ key: 's', mod: true }],
      reason: noDocument || unready || (sketching && 'Finish or cancel the sketch before saving.') || (storage === 'unavailable' && `Storage is unavailable. Use ${window.mechaflowProject ? 'Export' : 'Download'}.`),
      run: () => modeling.write('save'),
    },
    // The desktop app writes a copy wherever the user chooses; a browser downloads it.
    download: window.mechaflowProject
      ? { icon: Download, label: 'Export…', reason: noDocument || locked, run: onDownload }
      : { icon: Download, label: 'Download', reason: noDocument || locked, run: onDownload },
    measure: {
      icon: Ruler, label: 'Measure arm', hint: 'Tape readings of a forearm, drawn as a reference to design around', expanded: measureOpen,
      reason: noDocument || locked, run: onToggleMeasure,
    },
    handStandard: {
      icon: ListOrdered, label: 'Hand standard', hint: 'The hand assist standard: seven steps from the hand’s measurements to its parts', expanded: standardOpen,
      reason: noDocument || (!standardOpen && locked), run: onToggleStandard ?? (() => undefined), absent: !onToggleStandard,
    },
    armStandard: {
      icon: ListOrdered, label: 'Arm standard', hint: 'The arm assist standard: nine steps from the person’s sizes to a rating, a motor check and the parts', expanded: armStandardOpen,
      reason: noDocument || (!armStandardOpen && locked), run: onToggleArmStandard ?? (() => undefined), absent: !onToggleArmStandard,
    },
    hipsStandard: {
      icon: ListOrdered, label: 'Hip standard', hint: 'The hip assist standard: ten steps from a simulated wearer to an elastic suit that helps them stand, with its controls and drills', expanded: hipsStandardOpen,
      reason: noDocument || (!hipsStandardOpen && locked), run: onToggleHipsStandard ?? (() => undefined), absent: !onToggleHipsStandard,
    },
    suitStandard: {
      icon: ListOrdered, label: 'Suit standard', hint: 'The suit standard: one suit for the limbs picked, each module by its own standard, then the suit checked as one thing', expanded: suitStandardOpen,
      reason: noDocument || (!suitStandardOpen && locked), run: onToggleSuitStandard ?? (() => undefined), absent: !onToggleSuitStandard,
    },
    suitInUse: {
      icon: OctagonX, label: 'Suit in use', hint: 'The suit in use on the simulated wearer: its stops, its one alert list and who may do what', expanded: suitInUseOpen,
      reason: noDocument || (!suitInUseOpen && locked), run: onToggleSuitInUse ?? (() => undefined), absent: !onToggleSuitInUse,
    },

    undo: {
      icon: Undo2, label: 'Undo', shortcuts: [{ key: 'z', mod: true }],
      hint: undo.label && `Undo ${undo.label}`,
      reason: unready || held || (!undo.label && nothingTo('undo')),
      run: undo.run,
    },
    redo: {
      icon: Redo2, label: 'Redo', shortcuts: [{ key: 'z', mod: true, shift: true }, { key: 'y', mod: true }],
      hint: redo.label && `Redo ${redo.label}`,
      reason: unready || held || (!redo.label && nothingTo('redo')),
      run: redo.run,
    },

    propose: { icon: WandSparkles, label: 'Propose…', reason: locked, run: onPropose },
    partTree: {
      icon: ListTree, label: 'Part tree', hint: 'Propose a part tree from the requirements',
      reason: locked || systemTreeProblem(active?.file.document), run: onProposeTree,
    },
    proposals: {
      icon: Inbox, label: 'Proposals', expanded: proposalsOpen, run: onToggleProposals,
      badge: waiting ? { count: waiting, label: `${waiting} to review` } : undefined,
    },

    newSketch: {
      // While a proposal waits, deciding it is the next step rather than drawing.
      // S draws the first sketch; after that it edits, so a second sketch for a cut takes no hotkey.
      icon: VectorSquare, label: 'New sketch', shortcuts: part?.features.length ? [] : [{ key: 's' }], primary: part?.features.length === 0 && !waiting,
      geometry: true, reason: sketchRefused,
      run: () => modeling.startSketch(),
    },
    editSketch: {
      icon: SquarePen, label: 'Edit sketch', shortcuts: [{ key: 's' }], geometry: true,
      reason: needPart || unready || noScene || (!sketch && 'This part has no sketch yet.'),
      run: () => modeling.editSketch(),
    },
    select: drawTool('select', 'Select', 'v'),
    line: drawTool('line', 'Line', 'l'),
    rectangle: drawTool('rectangle', 'Rectangle', 'r'),
    circle: drawTool('circle', 'Circle', 'c'),
    arc: drawTool('arc', 'Arc', 'a'),
    centerline: {
      icon: toolIcons.centerline, label: 'Centerline', hint: 'Draw a construction line to turn a revolve about', geometry: true, pressed: Boolean(drawing) && tool === 'centerline',
      reason: notDrawing, run: () => modeling.chooseTool('centerline'),
    },
    polygon: drawTool('polygon', 'Polygon', 'g'),
    startLine: startWith('line', 'Line'),
    startRectangle: startWith('rectangle', 'Rectangle'),
    startCircle: startWith('circle', 'Circle'),
    startArc: startWith('arc', 'Arc'),
    startPolygon: startWith('polygon', 'Polygon'),
    ...constraints,
    dimension: {
      icon: RulerDimensionLine, label: 'Dimension', shortcuts: [{ key: 'd' }], geometry: true,
      pressed: Boolean(drawing) && tool === 'dimension', expanded: panel === 'dimension',
      hint: 'Put a dimension on the drawing',
      reason: (!sketching ? 'Dimensions belong to a sketch. Use Edit sketch.' : notDrawing) || solverDown,
      run: modeling.dimensionTool,
    },
    fullyDefine: {
      icon: LocateFixed, label: 'Fully define', shortcuts: [{ key: 'd', shift: true }], geometry: true,
      pressed: modeling.defining.open, hint: 'Show what is still free, and finish it if you want to',
      reason: (!sketching ? 'Fully define works in a sketch. Use Edit sketch.' : noEdges) || solverDown,
      run: modeling.toggleDefine,
    },
    coordinates: {
      icon: ScanLine,
      label: 'Enter coordinates', shortcuts: [{ key: 'u' }],
      reason: notDrawing || (!isDrawTool(tool) && 'Pick a drawing tool first.'), run: modeling.enterCoordinates,
    },
    delete: {
      icon: Trash2, label: 'Delete', shortcuts: [{ key: 'Delete' }, { key: 'Backspace' }],
      hint: assembling.assembly ? 'Delete the selected component or mate' : 'Delete the selected geometry or feature',
      reason: sketching ? !modeling.picked.length && 'Select geometry to delete.'
        : layoutSelection ? unready : assembling.assembly ? unready || held || (!component && !selectedMate && 'Select a component or mate to delete.')
          : !removable && 'Only sketch geometry, added bosses, cuts, holes, patterns, threads, grooves, blends and planes can be deleted. Undo takes back a step.',
      run: () => {
        if (sketching) modeling.deletePicked();
        else if (layoutSelection) onDeleteLayout();
        else if (removable) modeling.removeFeature(removable.id);
        else if (selectedMate) assembling.deleteMate(selectedMate.id);
        else assembling.remove(component!.id);
      },
    },
    closeProfile: {
      icon: CloseProfileIcon, label: 'Close profile', shortcuts: [{ key: 'c', shift: true }], geometry: true,
      reason: notDrawing || (!canCloseLoop(session!.draft!) && 'Draw an open run of edges first.'),
      run: modeling.closeProfile,
    },
    finishSketch: { icon: Check, label: 'Finish sketch', shortcuts: [{ key: 'Enter', viewport: true }], primary: true, geometry: true, reason: noEdges, run: modeling.finish },
    cancelSketch: { icon: X, label: 'Cancel', hint: 'Discard this sketch', reason: !sketching && 'No sketch is open.', run: modeling.cancel },

    extrude: {
      icon: ExtrudeIcon, label: 'Extrude', hint: 'Add material along a finished sketch', shortcuts: [{ key: 'e' }], geometry: true, primary: Boolean(sketch) && !part?.body && !editing, expanded: panel === 'extrude',
      reason: needSketch,
      run: () => modeling.openPanel('extrude'),
    },
    revolve: {
      icon: RevolveIcon, label: 'Revolve', hint: 'Add material by turning a finished sketch about a line in it', geometry: true, expanded: editing === 'revolve',
      reason: needSketch || noScene,
      run: () => modeling.openFeature('revolve'),
    },
    loft: {
      icon: LoftIcon, label: 'Loft', hint: 'Add material by blending closed sketches drawn on spaced planes', geometry: true, expanded: editing === 'loft',
      reason: needAddable || noScene || (profileChoices(part!, null).length < 2 && 'A loft blends two or more profiles: draw closed sketches on spaced planes first.'),
      run: () => modeling.openFeature('loft'),
    },
    editDepth: {
      // E extrudes a waiting sketch; otherwise it edits the depth.
      icon: MoveVertical, label: 'Edit depth', shortcuts: openSketch ? [] : [{ key: 'e' }], geometry: true, expanded: panel === 'depth',
      reason: needPart || locked || (!extrusion && 'Extrude a sketch first.'),
      run: () => modeling.openPanel('depth'),
    },
    cut: onSolid('Cut', CutIcon, 'cut', 'Extruded cut: sketch an area, then remove it through all or to a depth', modeling.startCut),
    hole: onSolid('Hole', Drill, 'hole', 'A round hole on a flat face, sized for a screw or by diameter', () => modeling.openFeature('hole')),
    fillet: onSolid('Fillet', SquareRoundCorner, 'fillet', 'Round the selected edges', () => modeling.openFeature('fillet')),
    chamfer: onSolid('Chamfer', ChamferIcon, 'chamfer', 'Bevel the selected edges', () => modeling.openFeature('chamfer')),
    datumPlane: {
      icon: DatumPlaneIcon, label: 'Datum plane', hint: 'A new plane: offset from a plane or flat face, or through three points', expanded: editing === 'plane',
      reason: needPart || locked || noScene, run: () => modeling.openFeature('plane'),
    },
    thread: onSolid('Thread', ThreadIcon, 'thread', 'A cosmetic thread on a hole or shaft, recorded with its standard size', () => modeling.openFeature('thread')),
    keyway: onSolid('Keyway', KeywayIcon, 'keyway', 'A seat for a standard parallel key in a shaft or bore, with a key shear check', () => modeling.openFeature('keyway')),
    ringGroove: onSolid('Ring groove', RingGrooveIcon, 'ring-groove', 'A groove for a standard retaining ring round a shaft or in a bore, with an axial load check', () => modeling.openFeature('ring-groove')),
    sealGroove: onSolid('Seal groove', SealGrooveIcon, 'seal-groove', 'An O-ring or gasket groove sized from its standard, on a face, shaft or bore', () => modeling.openFeature('seal-groove')),
    bearingSeat: onSolid('Bearing seat', BearingSeatIcon, 'bearing-seat', 'A seat for a standard ball bearing: a bore with a shoulder, or a journal on a shaft, with a load check', () => modeling.openFeature('bearing-seat')),
    couplingSeat: onSolid('Coupling end', CouplingEndIcon, 'coupling-seat', 'Turn the end of a round shaft to the bore of a jaw coupling, the depth it goes into the hub', () => modeling.openFeature('coupling-seat')),
    linearPattern: patterned('Linear pattern', LinearPatternIcon, 'linear', 'Copy cuts and holes along one or two directions'),
    circularPattern: patterned('Circular pattern', CircularPatternIcon, 'circular', 'Copy cuts and holes around an axis'),
    mirror: patterned('Mirror', FlipHorizontal2, 'mirror', 'Copy cuts and holes to the other side of a plane or face'),
    connector: {
      icon: Plug, label: 'Connector', hint: 'Add an electrical connector to a face, for wiring', expanded: Boolean(modeling.connector.draft),
      reason: needPart || locked || noScene || (!part!.body && 'Extrude a sketch first.'),
      run: () => modeling.openConnector(),
    },

    study: {
      icon: FlaskConical, label: 'Study', expanded: studyOpen, hint: 'Say what holds and loads a part, ready for analysis',
      reason: locked || noDocument || (!studySubject ? 'Select a component first.' : analysisRefusal(studySubject.part)),
      run: () => modeling.newStudy(studySubject!.instanceId),
    },
    decisions: {
      icon: Scale, label: 'Decisions', expanded: decisionsOpen, hint: 'Record what was considered, chosen and rejected',
      reason: locked || noDocument,
      run: () => onToggleDecisions(assembling.assembly ? component?.id ?? null : null),
    },
    analyses: {
      icon: Activity, label: 'Analyses', expanded: analysesOpen, hint: 'Screen the targets of a car design, and see what is not analyzed',
      reason: locked || noDocument || analysisProblem(assembling.assembly ?? null),
      run: onToggleAnalyses,
    },
    carLab: {
      icon: CarFront, label: 'Car lab', hint: 'The MF-1 car: its parts list, engine design, controls and warning lights',
      reason: locked || noDocument || carLabProblem(assembling.assembly ?? null),
      run: onCarLab,
    },
    labSteps: {
      icon: ListOrdered, label: 'Steps', pressed: carLab?.rail ?? false, hint: 'Show or hide the six steps and the model of the car beside them',
      absent: !carLab, run: () => carLab?.onRail(),
    },
    labRestart: {
      icon: RotateCcw, label: 'Restart', hint: 'Start the car lab again at step 1, with no step done and no Try this item ticked',
      absent: !carLab, run: () => carLab?.onRestart(),
    },
    labPartsCsv: {
      icon: Sheet, label: 'Parts CSV', hint: 'Download the MF-1 parts list as CSV, one row a line',
      absent: !carLab, run: () => carLab?.onDownload('csv'),
    },
    labPartsJson: {
      icon: FileJson, label: 'Parts JSON', hint: 'Download the MF-1 parts list as JSON, with the design’s name and version',
      absent: !carLab, run: () => carLab?.onDownload('json'),
    },
    labDecisions: {
      icon: Scale, label: 'Decisions', hint: 'Why the MF-1 is built the way it is, and what else was weighed',
      absent: !carLab, run: () => carLab?.onDecisions(),
    },
    checks: {
      icon: ListChecks, label: 'Checks', expanded: checksOpen, hint: 'Every need you stated and every check, each passing, failing, not checked or out of date',
      reason: locked || noDocument, run: onToggleChecks,
      badge: toFix ? { count: toFix, label: `${toFix} to fix` } : undefined,
    },
    assemblyFit: {
      icon: ScanLine, label: 'Check fit', expanded: fitOpen,
      hint: 'Find parts that share material and holes that miss, mark them in the assembly, and export the assembly as a STEP file',
      reason: locked || noDocument || (modeling.document?.kind !== 'assembly' && 'Fit is checked in an assembly.') || ((assembling.shown?.instances.length ?? 0) < 2 && 'Fit needs two components.'),
      run: onToggleFit,
    },
    fabrication: {
      icon: Factory, label: 'Fabrication lookup', hint: 'Every custom part by its process label: what each code means and why it was chosen',
      reason: unready, run: onFabrication,
    },
    drawing: {
      icon: DraftingCompass, label: '2D drawing', hint: 'Dimensioned views of this part for a machinist, as PDF, DXF or SVG',
      reason: noDocument || locked
        || (!part ? 'A drawing is of one part. Open the part, or use Open part on a component.'
          : isStandardPart(part) ? 'A standard part is bought, not drawn.'
            : fastener ? `A standard ${fastener} is bought, not drawn.`
              : !base && (part.body ? 'This imported solid has no exact geometry to draw yet.' : 'Extrude a sketch first.')),
      run: onDrawing,
    },
    report: {
      icon: FileText, label: 'Report', hint: 'Design rationale: the choices of this project and why, as Markdown or PDF',
      reason: unready || (sketching && 'Finish or cancel the sketch first.'),
      run: onReport,
    },

    insert: {
      icon: PackagePlus, label: 'Insert component', hint: 'Insert a standard part or a saved part',
      primary: Boolean(assembling.assembly) && !components.length, reason: locked, run: onInsert,
    },
    parts: {
      icon: LibraryBig, label: 'Standard parts', shortcuts: [{ key: 'p' }], hint: `Find an existing screw, bearing or ${noMotors ? 'spring' : 'motor'}, check it and price the design`,
      expanded: partsOpen, run: onToggleParts,
    },
    sourcing: {
      icon: Store, label: 'Sourcing', hint: 'Which of your shops could make the parts, what to buy instead, and quote packets',
      reason: unready || (sketching && 'Finish or cancel the sketch first.'), run: onSourcing,
    },
    fasteners: {
      // On a part this standardizes hole sizes; on an assembly it fastens the holes.
      icon: Bolt, label: assembling.assembly ? 'Add fasteners' : 'Standard holes',
      hint: assembling.assembly ? 'Propose library screws, washers and nuts for the clearance holes' : 'Propose standard sizes for holes that are close to one',
      geometry: !assembling.assembly, reason: noDocument || locked, run: onProposeFasteners,
    },
    sizing: {
      icon: Gauge, label: 'Size fasteners', hint: 'Compare the load on each screwed joint with the screws’ ratings',
      reason: noDocument || locked || (modeling.document?.kind !== 'assembly' && 'Joints are sized in an assembly.'), run: onSizeFasteners,
    },
    mate: {
      icon: Link2, label: 'Mate', expanded: Boolean(assembling.mating), reason: locked || (components.length < 2 && 'A mate needs two components.'),
      run: () => assembling.startMate(component?.id),
    },
    ground: {
      icon: Anchor, label: 'Anchor', pressed: Boolean(component?.grounded), reason: needComponent,
      hint: 'Anchor the selected component where it is, so other parts are dragged to it, or let it move again', run: () => assembling.ground(component!.id, !component!.grounded),
    },
    removeComponent: { icon: PackageMinus, label: 'Remove', reason: needComponent || held, run: () => assembling.remove(component!.id) },
    openPart: {
      icon: SquareArrowOutUpRight, label: 'Open part', hint: 'Open the selected component or tree node to model it',
      reason: locked || (!onOpenPart && (openPartReason ?? 'Select a component or a part in the system tree first.')), run: () => onOpenPart?.(),
    },
    layout: {
      icon: Waypoints, label: 'Layout', hint: 'Plan the machine as links, joints and envelopes, and see what each joint needs', expanded: layoutOpen,
      reason: locked || noDocument || (layoutHidden && hiddenLayoutReason) || (!assembling.assembly && 'A layout belongs to an assembly.'), run: onToggleLayout,
    },
    drawLink: drawLayout('link', 'Link', LayoutLinkIcon, 'Draw links end to end; joints go where they meet'),
    drawBox: drawLayout('box', 'Envelope', SquareDashed, 'Stand a box for something that takes up room'),
    drawCable: drawLayout('cable', 'Cable', TensionCableIcon, 'Run a tension cable between points, over pulleys'),
    wiring: {
      icon: Cable, label: 'Wiring', shortcuts: [{ key: 'w' }], hint: 'Connect pins, route cables and list what to buy', expanded: wiringOpen,
      reason: noDocument || (!assembling.assembly && 'Wiring belongs to assemblies.'), run: onToggleWiring,
    },
    explode: {
      icon: Expand, label: 'Explode', shortcuts: [{ key: 'x' }], pressed: exploded,
      reason: noScene || (motorsWorn && 'The motors are drawn where the person wears them. Open the layout to explode their solids.')
        || (modeling.solids.length < 2 && 'Exploding needs at least two components.'),
      run: onToggleExploded,
    },
    previewMotion: {
      icon: Rotate3d, label: 'Preview motion', pressed: Boolean(assembling.motion),
      hint: 'Sweep every driven and free joint through its range. Nothing is saved.',
      reason: locked || noScene || (!canMove && 'No joint can move. Add a revolute or slider mate, or set a static one to Driven or Free.'),
      run: onToggleMotion,
    },
    wristControl: {
      icon: Hand, label: 'Wrist control', expanded: wristOpen,
      hint: 'The wrist opens and closes the gripper: add its motion sensors and try it',
      reason: noDocument || (!assembling.assembly && 'A wrist control belongs to an assembly.') || (!wristOpen && locked), run: onToggleWrist,
      absent: noMotors,
    },

    tree: { icon: PanelLeft, label: 'Tree', shortcuts: [{ key: 't' }], hint: 'Show or hide the model tree', expanded: treeOpen, run: onToggleTree },
    references: {
      icon: BookMarked, label: 'References', shortcuts: [{ key: 'i' }], hint: 'Cross-reference requirements against standards and datasheets',
      expanded: referencesOpen, run: onToggleReferences,
    },
    fit: {
      icon: Maximize2, label: 'Fit', shortcuts: [{ key: 'f' }], hint: 'Fit everything in view',
      reason: noScene || (!hasContent && 'Nothing to fit yet.'),
      run: onFit,
    },
    visibility: {
      icon: Eye, label: 'Hide or show the selection', shortcuts: [{ key: 'h' }],
      reason: !hideable && 'Select a sketch, plane or solid of a part first.',
      run: () => {
        if (!hideable) return;
        const shown = hideable.kind === 'body' ? visibility!.body : visibility![hideable.kind](hideable.id);
        modeling.setVisible(hideable, !shown);
      },
    },
    filterBody: selectFilter('body', 'Bodies', Box, 'b'),
    filterFace: selectFilter('face', 'Faces', Square, 'f'),
    filterEdge: selectFilter('edge', 'Edges', Spline, 'e'),
    help: { icon: CircleQuestionMark, label: 'Help', shortcuts: [{ key: '?' }], hint: 'Help and keyboard shortcuts', run: onHelp },
    ...view,
  } satisfies Record<string, Command>;

  if (!active) {
    const every: Record<keyof typeof commands, Command> = commands;
    for (const id of onDocument) every[id].absent = true;
    // Undo still reopens or closes a project with nothing open.
    if (!undo.label) every.undo.absent = true;
    if (!redo.label) every.redo.absent = true;
  }
  return commands;
}
export type Commands = ReturnType<typeof workspaceCommands>;
export type CommandId = keyof Commands;
