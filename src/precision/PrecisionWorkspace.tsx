import { useCallback, useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { flushSync } from 'react-dom';
import { starterBrief, withRequirement } from '../intent/brief';
import { IntentFrontDoor } from '../intent/IntentFrontDoor';
import { AddRequirement, RequirementList } from '../intent/RequirementList';
import { proposeStandardParts } from '../library/fasteners';
import { proposeThreadChange } from '../library/joints';
import { holesRefused, proposePinSize, resizePins } from '../library/pinCheck';
import { kernelPart } from '../kernel/types';
import { proposeFit, seatTrials, type FitOffer } from '../library/holeFit';
import { SafetyFactorContext } from './safetyFactorContext';
import { proposeFastenerSizing } from '../library/sizing';
import { choosePart, partsFitting, templateItemOf } from '../library/breakdown';
import { itemById, LIBRARY_ID, type Category } from '../library/catalog';
import { downloadBundle } from '../library/bundleFiles';
import { isLibraryPart } from '../library/part';
import { ProjectBrowser } from '../library/ProjectBrowser';
import { localDay } from '../shops/estimate';
import { SourcingView } from '../sourcing/SourcingView';
import { UpgradeDialog } from '../library/UpgradeDialog';
import { useProjectLibrary } from '../library/useProjectLibrary';
import { StandardPartsPanel, type Choosing, type PartsView } from '../library/StandardPartsPanel';
import { linksFor } from '../references/links';
import { indexView, ReferencesPanel, type ReferencesView } from '../references/ReferencesPanel';
import { useReferences } from '../references/useReferences';
import { Vector3 } from 'three';
import { SceneController, type ViewOrientation, type WiringOverlay } from './SceneController';
import ViewCube from './ViewCube';
import { CanvasEditors } from './CanvasEditors';
import { CommandButton } from './CommandButton';
import { AssemblySummary, InsertDialog } from './AssemblyPanels';
import { graspWorld } from './grasp';
import { ComponentMenu } from './ComponentMenu';
import { JointChip, RangeBar } from './JointChip';
import type { GhostPose } from './jointRange';
import { targetKey } from './snap';
import { anchorRefusal } from './mates';
import type { Point } from './jointDrag';
import { massRollUp } from './massProperties';
import { componentMotions, movingJoints } from './motion';
import type { MotionGlyph } from './MotionGlyphLayer';
import { MotionPreviewBar } from './MotionPreviewBar';
import { WristPanel } from './WristPanel';
import { PersonPanel } from '../body/PersonPanel';
import type { BodySkin } from '../body/lifelike/body';
import { bodySurface } from '../body/bodySurface';
import { personFrom, type ArmPose, type PersonSide } from '../body/lifelike/joints';
import { WornBar } from '../body/WornBar';
import { ActivityBar, nearestAt, nearestNote, useActivityPlay } from '../measure/arm/ActivityBar';
import { activityBounds, carriedByTheArm, everydayPose, standingPose } from '../measure/arm/everyday';
import { inUseBounds, InUseBar, litParts, useInUse } from '../measure/arm/InUseBar';
import { useEveryday, type EverydayInput } from '../measure/arm/useEveryday';
import type { WornView } from '../body/WornLayer';
import type { Surroundings } from '../body/surroundings';
import type { SizeHow } from '../body/PersonStart';
import { hasNoMotors, hidesArmLayout, personOf, personTitle, withPerson } from '../body/person';
import { leadsToArmStandard, leadsToHandStandard, leadsToHipsStandard, regionsNoun } from '../body/regions';
import type { PersonBrief } from './documents';
import { facingDirection, type StandardView } from './camera';
import type { PlaneFrame, SolidPart, Vec3 } from './model';
import type { EdgeReference, FaceReference } from './documents';
import { faceKey } from '../kernel/references';
import { cockpitHref, plantHref } from './route';
import type { ProjectDirectory } from './projectDirectory';
import { atRisk, saveState, useDocuments, type DocumentSession } from './useDocuments';
import { AutosaveStatus } from './AutosaveStatus';
import { RecoveryNotice } from './RecoveryNotice';
import { NoProject } from '../workspace/NoProject';
import { ProjectCharter } from '../workspace/ProjectCharter';
import { ProjectSwitcher } from '../workspace/ProjectSwitcher';
import { budgetRateFor, intentDefaults, newCharter, pendingSuggestions, requiredSafetyFactorOf, withBudgetRate, withRequiredSafetyFactor } from '../workspace/charter';
import { useWorkspace, type Projects } from '../workspace/useWorkspace';
import { openDefaultWorkspace, type WorkspaceDirectory } from '../workspace/workspaceDirectory';
import { DiscardDialog, DocumentCard, DocumentTabs, OpenDialog } from './DocumentDialogs';
import { documentSolids } from './documentAdapter';
import type { DragJoint } from './jointDrag';
import { ProposalPanel } from './ProposalPanel';
import { FabricationView } from '../fabrication/FabricationView';
import { proposeFabrication } from '../fabrication/propose';
import { awaitsAnalysis } from '../fabrication/recommend';
import { processes } from './processRules';
import { chosenFor, takesChoice, withChoice } from '../fabrication/userChoice';
import { StudyPanel } from './StudyPanel';
import { studiesOf, studyFor, subjectOf } from './studies';
import type { SolverApi } from '../solver/api';
import { exaggeration, fieldsOf } from '../solver/field';
import { resultVerdict, studyMarks } from '../solver/studyMarks';
import type { ResultView } from '../solver/overlay';
import { probeChannel, ResultLegend } from '../solver/ResultLegend';
import type { ResultDisplay } from '../solver/SolveSection';
import { prepareStudy } from '../solver/spec';
import { solveKey, useSolver } from '../solver/useSolver';
import { ChecksPanel } from '../checks/ChecksPanel';
import { assemblyNotes, exportNotes } from '../checks/exportNotes';
import { FitPanel } from './FitPanel';
import { fitStanding, useFit } from './useFit';
import { useWireFit } from './useWireFit';
import { crossingIn, proposePassage } from './wirePassage';
import { heatAllowance } from './wireHeat';
import type { FitView } from './fitMarkers';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { markedComponents, narrowChecks, runChecks } from '../checks/run';
import type { CheckMarkData } from '../checks/CheckMark';
import type { CheckedPart, ShowTarget, StatedNeed } from '../checks/types';
import { ProcessPanel } from './ProcessPanel';
import { PrintFilePanel } from '../print/PrintFilePanel';
import type { SlicerApi } from '../print/slicerApi';
import { ProfilesDialog } from './ProfilesDialog';
import { useChecks } from './useChecks';
import { useMachineProfiles } from './useMachineProfiles';
import { DecisionPanel } from './DecisionPanel';
import { editDocument } from './documentFile';
import { projectDocuments } from './decisions';
import { DrawingView } from '../drawing/DrawingView';
import { withExport } from './exports';
import { acceptedFacts, ReportView } from '../report/ReportView';
import { AnalysisPanel } from '../analysis/AnalysisPanel';
import { CarLab, type CarLabHandle } from '../car/CarLab';
import { mf1 } from '../car/design';
import { ProposeForm } from './ProposeForm';
import { addsGeometry, pendingProposals, previewDocument } from './proposals';
import { NodeInspector } from './NodeInspector';
import { UsedByDesign } from './UsedByDesign';
import { designOf, nodeModel, nodeProgress, type NodeModel } from './nodeParts';
import { builtTree, SYSTEM_TREE_RECIPE, systemTreeProblem } from './systemTree';
import type { RecipeId } from './recipes';
import { DesignTree, type DesignTab } from './DesignTree';
import { SketchBrowser } from './SketchBrowser';
import { HelpDialog } from './HelpDialog';
import { isTextEntry, matchesShortcut, type Shortcut } from './keyboard';
import { Ribbon } from './Ribbon';
import { StartChoices } from './StartChoices';
import { sampleArm as sampleArmById, SAMPLE_ARMS, type SampleArm } from '../measure/sample/arms';
import { sampleReference } from '../measure/sample/reference';
import { SampleArmDialog } from '../measure/sample/SampleArmDialog';
import { workspaceCommands, type Command } from './commands';
import { UnitSelects } from './UnitSelects';
import { SelectionFilterBar, ViewBar } from './ViewportBars';
import type { SketchPresentation } from './SketchScene';
import { TaskPanel } from './TaskPanel';
import type { GeometryKernel } from '../kernel/client';
import { sizeText, useModeling } from './useModeling';

import { PlacementBar } from './PlacementBar';
import { bodyOf } from '../layout/mounts';
import { LayoutPanel } from '../layout/LayoutPanel';
import { STARTER_DRAG, starterFrame, starterLayouts } from '../layout/starter';
import { StarterBar } from '../layout/StarterBar';
import { chipText, MeasurePanel } from '../measure/MeasurePanel';
import { newReference, withReference } from '../measure/reference';
import { ShareDialog, type ShareQuestion } from '../measure/ShareDialog';
import { holdsMeasurements } from '../measure/share';
import { makeRings, ringRecord } from '../measure/testRings';
import { useMeasure } from '../measure/useMeasure';
import { measureView } from '../measure/view';
import { partsOf, WORN_NOTE, wornGate, wornIn } from '../measure/worn';
import { cuffRecord, placedCuff, proposeCuff, updateCuff, type CuffSettings } from '../measure/cuff';
import type { HandAssistSettings } from '../measure/hand/assist';
import { HandAssistBar } from '../measure/hand/HandAssistBar';
import { handModel, handSizesOf } from '../measure/hand/handShape';
import { assistFor, assistLayoutFor, handAssistSettingsOf, placedHandAssist, placeOf, proposeHandAssist, updateHandAssist, withHandAssistSettings } from '../measure/hand/parts';
import { StandardPanel, type StandardExport } from '../measure/hand/StandardPanel';
import { madeParts, standardFiles } from '../measure/hand/standardExport';
import { fitCuff, makeStep, stepInfo, updateToStandard, type StandardDesign } from '../measure/hand/standard';
import { ArmStandardPanel, type ArmExport } from '../measure/arm/ArmStandardPanel';
import { armMerge, armSlot, armView, referenceFor, withArmsChosen, withoutReferenceFor, withReferenceFor, workedArm } from '../measure/arm/arms';
import { armSides, type Side } from '../body/sides';
import { armDesignOf, drawArm, savedOf, simulatedReference, withClinicianCheck, withHandEnd, withSimulatedArm } from '../measure/arm/progress';
import type { HipsBody } from '../measure/hips/HipsLayer';
import { HipsSimBar } from '../measure/hips/HipsSimBar';
import { HipsStandardPanel } from '../measure/hips/HipsStandardPanel';
import { SuitInUseBar, useSuitInUse } from '../suit/SuitInUseBar';
import { SuitStandardPanel } from '../suit/SuitStandardPanel';
import { configOf, newSuit, suitInputsOf, withSuitConfig, withSuitWearer } from '../suit/progress';
import { suitFileName, suitFiles } from '../suit/export';
import { suitName, type StepId as SuitStepId, type SuitDesign, type TogetherId } from '../suit/standard';
import { useSuitStandard } from '../suit/useSuit';
import { suitInUseWorn } from '../suit/wornInUse';
import { bodyFor, suitWorn } from '../suit/worn';
import { nearestWearer, savedOf as hipsSavedOf, wearerOf as hipsWearerOf, withCleared, withWearer } from '../measure/hips/progress';
import { scenariosOf } from '../measure/hips/scenarios';
import { useHipsRun, useHipsStandard } from '../measure/hips/useHipsRun';
import { wornAt } from '../measure/hips/worn';
import { STAIR } from '../measure/hips/stairs';
import type { ArmDesign } from '../measure/arm/standard';
import { BODY_FOREARM_KEPT_MM, wearerOf } from '../measure/arm/wearer';
import { wornArm } from '../measure/arm/worn';
import { standardFiles as armFiles } from '../measure/arm/standardExport';
import { sampleOf } from '../measure/sample/reference';
import { saveFile } from '../print/saveFile';
import { zip } from '../print/zip';
import { handScene } from '../measure/hand/sim';
import { forearmSections, restView, simFrame, simView } from '../measure/hand/view';
import { useLayout, type LayoutTool } from '../layout/useLayout';
import { nodeChoiceSource, PART_DRAG, type PlaceSource } from './placeSources';
import { nodeInstanceId } from '../library/breakdown';
import { componentBounds } from './useAssembly';
import { UnitsProvider } from '../units/UnitsContext';
import { DEFAULT_UNIT_SYSTEM, unitsFor, type UnitSystem } from '../units/units';
import { isPrintSetup, newAssembly, type ProfileProcess, type Study, isBought, isStandardPart, resolvePart, type AssemblyDocument, type CadDocument, type DesignBrief, type PartDocument, type Requirement, type SystemNode } from './documents';
import { wireLength, WiringPanel } from './WiringPanel';
import { portFrame } from './portFrames';
import { checkHarness, filletPath, routeLines } from './routing';
import { cableRuns, connectorsOf } from './wiring';
import { poseMatrix } from './mates';
import { relationOf, type RelationView } from './relations';
import { clickTarget, isPlacedDraft } from './featureDraft';
import { clickHint } from './FeatureDraftFields';
import './precision.css';
import '../library/library.css';

/** The view head-on to a plane. Square to an axis it is a named one, which puts its U axis to the
 * right and V up. */
const planeView = ({ n, v }: PlaneFrame): StandardView | Vec3 => {
  if (!n.some(value => Math.abs(value) > 1 - 1e-9)) return facingDirection(n, v);
  const views = ['right', 'left', 'back', 'front', 'top', 'bottom'] as const;
  const toward = [n[0], -n[0], n[1], -n[1], n[2], -n[2]];
  return views[toward.indexOf(Math.max(...toward))];
};

const SINGLE_KEYS = 'mechaflow.single-key-shortcuts';
/** Whether the tools shown as icons alone also show their labels. Like the shortcuts, a setting of the person. */
const TOOL_LABELS = 'mechaflow.tool-labels';
const storedSingleKeys = () => {
  try { return window.localStorage.getItem(SINGLE_KEYS) !== 'off'; } catch { return true; }
};
/** The tree stays open where there is room beside the canvas. */
const roomForTree = () => !window.matchMedia?.('(max-width: 760px)').matches;
const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** A chip for every component whose motion role is known. */
function glyphsOf(assembly: AssemblyDocument | undefined): MotionGlyph[] {
  if (!assembly) return [];
  const motions = componentMotions(assembly);
  return assembly.instances.flatMap(instance => {
    const { id, name, reference } = instance;
    const { role } = motions.get(id)!;
    // A test ring, a cuff or a hand assist piece is anchored where it sits on the arm, which needs no label of its own.
    const part = resolvePart(assembly, reference);
    return role && !(role === 'ground' && (ringRecord(part) || cuffRecord(part) || placeOf(instance))) ? [{ id, name, role }] : [];
  });
}

const unsavedIn = (session: DocumentSession) => session.tabs.some(atRisk);

interface WorkspaceProps {
  openWorkspace?: () => Promise<WorkspaceDirectory>;
  /** How to start the geometry kernel; by default in its own worker. */
  createKernel?: () => GeometryKernel;
  createSolver?: () => SolverApi;
  createSlicer?: () => SlicerApi;
}

/** The workspace: which project is on screen, and what the others are holding. */
export default function PrecisionWorkspace({ openWorkspace = openDefaultWorkspace, createKernel, createSolver, createSlicer }: WorkspaceProps) {
  const projects = useWorkspace(openWorkspace);
  // Unsaved tabs and undo history stay with their project while another is shown.
  const [sessions] = useState(() => new Map<string, DocumentSession>());
  const [shown, setShown] = useState<string | null>(null);
  const { status, active } = projects;

  // The page on screen warns for itself; this also covers the projects that are not on it.
  useEffect(() => {
    // Work a recovery copy holds does not need the warning; the page on screen says for itself.
    const warn = (event: BeforeUnloadEvent) => { if ([...sessions.values()].some(session => session.unprotected ?? unsavedIn(session))) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sessions]);

  const key = status === 'opening' ? null : active?.id ?? status;
  if (key && shown === null) setShown(key);

  if (status === 'opening') return <main className="workspace-bootstrap" aria-label="Opening workspace" aria-busy="true">
    <section role="status"><p>Opening saved documents…</p></section>
  </main>;
  if (status === 'ready' && !active) return <NoProject projects={projects} />;
  return <ProjectWorkspace key={key} projects={projects} sessions={sessions} switched={shown !== null && shown !== key} createKernel={createKernel} createSolver={createSolver} createSlicer={createSlicer} />;
}

interface ProjectWorkspaceProps {
  createKernel?: () => GeometryKernel;
  createSolver?: () => SolverApi;
  createSlicer?: () => SlicerApi;
  projects: Projects;
  sessions: Map<string, DocumentSession>;
  /** This replaced another project's page, so focus returns to the switcher. */
  switched: boolean;
}

/** Everything that belongs to one project. Remounted for each, so nothing carries over. */
function ProjectWorkspace({ projects, sessions, switched, createKernel, createSolver, createSlicer }: ProjectWorkspaceProps) {
  const id = projects.active?.id ?? '';
  const [openProject] = useState(() => {
    const directory = projects.active ? projects.directory(id) : null;
    const unavailable = projects.unavailable;
    return async (): Promise<ProjectDirectory> => {
      if (!directory) throw Error(unavailable);
      return directory;
    };
  });
  const documents = useDocuments(openProject, {
    session: sessions.get(id),
    onSessionChange: session => { if (id) sessions.set(id, session); },
    onUserChange: projects.yieldHistory,
  });
  const references = useReferences(openProject);
  const { active, storage } = documents;
  const [sharedDirectory] = useState(() => projects.status === 'ready' ? projects.shared : null);
  const library = useProjectLibrary({ projectId: id, openProject, shared: sharedDirectory, documents });
  const upgradeDialog = useRef<HTMLDialogElement>(null);
  const reviewUpdates = () => upgradeDialog.current?.showModal();
  /** The left dock shows the open document's model or the whole project's files. */
  const [dock, setDock] = useState<'model' | 'project'>('model');
  // The project's own choice; one that has not chosen shows inches where its document is in inches, as before the choice existed.
  const documentUnits = documents.active?.file.document.units;
  const system: UnitSystem = projects.unitSystems[id] ?? (documentUnits === 'in' ? 'us' : DEFAULT_UNIT_SYSTEM);
  /** The tab of the design tree each document was left on. */
  const [treeTabs, setTreeTabs] = useState<Record<string, DesignTab>>({});
  /** The project's unit system, which what a result says is shown in (`units` below is the length the view is drawn in). */
  // Memoised: a fresh object each render would remake `wornView`, and the view with it, on every render.
  const quantities = useMemo(() => unitsFor(system), [system]);
  /** The parts the checks ask to have built, to tell which changes they can offer. */
  const [checkTrials, setCheckTrials] = useState<PartDocument[]>([]);
  const modeling = useModeling(documents, createKernel, library.view, system, checkTrials);
  const activeId = modeling.document?.id ?? '';
  const { document: activeDocument, solids, units, session, sketching, selected, presentation, dimension, highlight, building, kernelError, assembling, highlighted, placement } = modeling;
  const carried = placement.carried;
  const drafted = modeling.editor.draft;
  // Set while the kernel still builds the solid too, so a click then is the tool's and not a selection.
  // A new sketch takes its datum planes meanwhile, and faces once they are known.
  const picking = !modeling.picksTopology ? null
    : modeling.choosingFace ? modeling.topology ? 'face' : null
      : modeling.connector.draft ? 'face'
        // A placed hole also takes an edge, to dimension its position from.
        : isPlacedDraft(drafted) && drafted.face ? 'face-or-edge' : drafted ? clickTarget(drafted) : null;

  const openDialog = useRef<HTMLDialogElement>(null);
  const designDialog = useRef<HTMLDialogElement>(null);
  const [designing, setDesigning] = useState(false);
  const [statement, setStatement] = useState('');
  const insertDialog = useRef<HTMLDialogElement>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState<{ id: string; name: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SceneController | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const [treeOpen, setTreeOpen] = useState(roomForTree);
  const [referencesView, setReferencesView] = useState<ReferencesView>(indexView);
  /** Where focus was, so closing the references panel puts it back. */
  const referencesOpener = useRef<HTMLElement | null>(null);
  const [exploded, setExploded] = useState(false);
  const [error, setError] = useState('');
  const [orientation, setOrientation] = useState<ViewOrientation | null>(null);
  const [singleKeys, setSingleKeys] = useState(storedSingleKeys);
  const [toolLabels, setToolLabels] = useState(() => {
    try { return window.localStorage.getItem(TOOL_LABELS) === 'on'; } catch { return false; }
  });
  const [showGlyphs, setShowGlyphs] = useState(true);
  const focused = useRef<Element | null>(null);
  const charter = projects.active ? projects.charters[id] : undefined;
  /** Null is a project with no charter yet, which the first setting makes. Undefined could not be read, and is left alone. */
  const canSetProject = Boolean(projects.active) && charter !== undefined;
  const suggested = pendingSuggestions(charter).length;
  /** The safety factor this project asks of its parts, which a result is judged against. */
  const required = requiredSafetyFactorOf(charter);
  /** Proposals, references, standard parts, a study, wiring, decisions, analyses and a print setup
   * share the right edge, so one shows at a time. A project made just now opens on what was read from its purpose. */
  const [side, setSide] = useState<'proposals' | 'references' | 'parts' | 'study' | 'wiring' | 'decisions' | 'analyses' | 'process' | 'print-file' | 'checks' | 'fit' | 'use' | 'layout' | 'measure' | 'wrist' | 'person' | 'standard' | 'arm-standard' | 'hips-standard' | 'suit-standard' | 'suit-in-use' | null>(() => projects.createdId === id && suggested ? 'proposals' : null);
  const queueOpen = side === 'proposals';
  const referencesOpen = side === 'references';
  const partsOpen = side === 'parts';
  const [partsView, setPartsView] = useState<PartsView>('library');
  const [partsRequest, setPartsRequest] = useState(0);
  /** A kind of part a check asked to be shown, so the library opens on it. */
  const [partsAsk, setPartsAsk] = useState<{ category: Category; request: number } | null>(null);
  /** The system tree node a library part is being chosen for. */
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const partsOpener = useRef<HTMLElement | null>(null);
  // Asking for a study, from the tree or the model, brings it to the right edge.
  const [askedStudy, setAskedStudy] = useState(modeling.studying);
  if (askedStudy !== modeling.studying) {
    setAskedStudy(modeling.studying);
    if (modeling.studying) setSide('study');
  }
  const studyOpen = side === 'study' && modeling.studying !== null;
  const solver = useSolver(modeling.exportSolid, createSolver);
  const checkSolver = useEffectEvent(() => void solver.check());
  // Asked again each time a study is opened, so a solver installed meanwhile is found.
  useEffect(() => { if (studyOpen) checkSolver(); }, [studyOpen]);
  /** How each solved study is drawn on its part, by its solve key. */
  const [displays, setDisplays] = useState<ReadonlyMap<string, ResultDisplay>>(() => new Map());
  /** The study whose colors are on the model: the one asked for last. */
  const [painted, setPainted] = useState<string | null>(null);
  const displayOf = (key: string): ResultDisplay => {
    const chosen = displays.get(key);
    return chosen ? { ...chosen, shown: chosen.shown && painted === key } : { shown: false, field: 'safety', deformed: false };
  };
  const setDisplay = (key: string, display: ResultDisplay) => {
    setDisplays(current => new Map(current).set(key, display));
    if (display.shown) setPainted(key);
    else if (painted === key) setPainted(null);
  };
  const [probes] = useState(probeChannel);
  // A result is shown only while it is of the study and part as they are now.
  const solvedStudies = !activeDocument ? [] : studiesOf(activeDocument).flatMap(study => {
    const key = solveKey(activeDocument.id, study.id), state = solver.states.get(key);
    const subject = state?.phase === 'solved' ? subjectOf(activeDocument, study.instanceId) : null;
    if (state?.phase !== 'solved' || !subject) return [];
    const prepared = prepareStudy(activeDocument, study, modeling.facesOf(subject.part));
    return prepared && 'spec' in prepared && prepared.spec.fingerprint === state.fingerprint ? [{ study, key, subject, result: state.result }] : [];
  });
  const solvedParts = new Set(solvedStudies.map(item => item.study.instanceId));
  const onResult = sketching || modeling.editor.draft ? undefined : solvedStudies.find(item => item.key === painted && displayOf(item.key).shown);
  const resultSolid = onResult && (onResult.study.instanceId ?? onResult.subject.part.body?.id);
  const resultView: ResultView | null = onResult && resultSolid ? {
    id: resultSolid, result: onResult.result,
    // Safety factor is what is shown first; a material with no strength has none, and shows stress.
    field: fieldsOf(onResult.result).includes(displayOf(onResult.key).field) ? displayOf(onResult.key).field : fieldsOf(onResult.result)[0],
    deform: displayOf(onResult.key).deformed ? exaggeration(onResult.result) : 0,
    required,
  } : null;
  const resultKey = JSON.stringify(resultView && [resultView.id, resultView.result.solved_at, resultView.field, resultView.deform, resultView.required, onResult!.key]);
  // What holds and what loads the part is drawn on it while its study is open or its result shown.
  const markedStudy = sketching || modeling.editor.draft ? undefined : onResult?.study ?? (studyOpen && activeDocument ? studyFor(activeDocument, modeling.studying!.instanceId) : undefined);
  const markedSubject = markedStudy && activeDocument ? subjectOf(activeDocument, markedStudy.instanceId) : null;
  const markedBuilt = markedSubject ? modeling.facesOf(markedSubject.part) : null;
  const markedSolid = markedStudy && markedSubject && (markedStudy.instanceId ?? markedSubject.part.body?.id);
  const marked = markedSolid && markedBuilt?.solid && activeDocument
    ? { id: markedSolid, marks: studyMarks(activeDocument, markedStudy!, markedBuilt.solid, markedBuilt.faces, quantities) } : null;
  const marksKey = JSON.stringify(marked && [marked.id, quantities.system, marked.marks.map(mark => [mark.kind, mark.text, mark.origin, 'direction' in mark ? mark.direction : null])]);
  /** The component whose decisions are shown, or null for the document itself. */
  const [deciding, setDeciding] = useState<string | null>(null);
  const decisionsOpen = side === 'decisions' && activeDocument !== undefined;
  /** The component of the open assembly whose library part's page is shown: a bought part has no document to open, so its page is read from the design. */
  const [usedBy, setUsedBy] = useState<string | null>(null);
  const usedPart = side === 'use' && usedBy && activeDocument?.kind === 'assembly'
    ? (() => {
      const instance = activeDocument.instances.find(item => item.id === usedBy);
      return instance ? resolvePart(activeDocument, instance.reference) : null;
    })() : null;
  /** How the design uses the open part, or the library part of the chosen component, beside it. */
  const usePart = side === 'use' ? (activeDocument?.kind === 'part' ? activeDocument : usedPart) : null;
  const useOpen = usePart !== null;
  // Analyses belong to a design, so the panel waits while a part is on screen.
  const analyzed = side === 'analyses' && activeDocument?.kind === 'assembly' ? activeDocument : null;
  /** The full-screen view over the workspace: the rationale report, sourcing, the fabrication
   * lookup, or a part's drawing by its id. */
  const [overlay, setOverlay] = useState<'report' | 'sourcing' | 'fabrication' | { drawing: string } | null>(null);
  const drawn = overlay !== null && typeof overlay === 'object' && modeling.part?.id === overlay.drawing ? modeling.part : null;
  const covered = overlay === 'report' || overlay === 'sourcing' || overlay === 'fabrication' || drawn !== null;
  /** The car lab, open in a document tab of its own: whether its tab is the one shown, whether its steps are, and how
   * many times it was restarted, which starts it afresh. */
  const [lab, setLab] = useState<{ shown: boolean; rail: boolean; run: number } | null>(null);
  const labShown = lab?.shown ?? false;
  const labHandle = useRef<CarLabHandle>(null);
  // Where the status line's words go while the lab is shown; the lab writes them itself, as they change with each frame of its drive.
  const [labStatus, setLabStatus] = useState<HTMLElement | null>(null);
  /** Where focus was, so closing the view puts it back. */
  const overlayOpener = useRef<HTMLElement | null>(null);
  const setQueueOpen = (open: boolean) => setSide(current => open ? 'proposals' : current === 'proposals' ? null : current);
  const [preview, setPreview] = useState(true);
  const proposeDialog = useRef<HTMLDialogElement>(null);
  const [proposing, setProposing] = useState(false);
  /** Set when a request was just made, so focus moves on to reviewing it: to one
   * suggestion where it is known which. */
  const reviewNext = useRef<boolean | string>(false);
  const waiting = (activeDocument ? pendingProposals(activeDocument).length : 0) + suggested;
  // Wiring belongs to an assembly, so the panel waits while a part is on screen.
  const wired = activeDocument?.kind === 'assembly' ? activeDocument : null;
  const wiringOpen = side === 'wiring' && wired !== null;
  /** The cable run marked in the panel and the view. */
  const [runKey, setRunKey] = useState<string | null>(null);
  const runs = useMemo(() => wiringOpen ? cableRuns(wired) : [], [wiringOpen, wired]);
  // Checked against the recorded joints and their travel, not a drag in progress.
  const checks = useMemo(() => wiringOpen ? checkHarness(wired, runs, mm => wireLength(mm, units)) : [], [wiringOpen, wired, runs, units]);
  // Drawn where the components are shown, so wires follow a joint as it is dragged.
  const markedPort = modeling.selection?.kind === 'port' ? modeling.selection.id : null;
  const connectorPart = sketching || modeling.connector.draft ? undefined : modeling.part;
  const wiringOverlay = useMemo((): WiringOverlay => {
    // A part marks where its connectors are; the one picked in the tree stands out.
    if (connectorPart) return {
      wires: [],
      connectors: connectorPart.ports.flatMap(port => {
        const frame = port.kind === 'electrical' ? portFrame(connectorPart, port) : null;
        return frame ? [{ origin: frame.originMm, axis: frame.zAxis, tone: port.id === markedPort ? 'selected' as const : 'rest' as const }] : [];
      }),
    };
    const assembly = assembling.shown;
    if (!wiringOpen || !assembly || exploded) return { wires: [], connectors: [] };
    const problem = new Set(checks.filter(check => check.findings.some(item => item.severity === 'problem')).map(check => check.run.key));
    const tone = (key: string) => key === runKey ? 'selected' as const : problem.has(key) ? 'problem' as const : 'rest' as const;
    const marked = new Set(runs.find(run => run.key === runKey)?.ends.map(end => JSON.stringify([end.instanceId, end.portId])));
    return {
      wires: routeLines(assembly, cableRuns(assembly)).map(line => ({ points: filletPath(line.points, line.bundleMm * 2), bundleMm: line.bundleMm, tone: tone(line.key) })),
      connectors: connectorsOf(assembly).flatMap(connector => {
        const frame = portFrame(connector.part, connector.port);
        if (!frame) return [];
        const pose = poseMatrix(assembly.instances.find(item => item.id === connector.instanceId)!);
        return [{
          origin: new Vector3(...frame.originMm).applyMatrix4(pose).toArray(),
          axis: new Vector3(...frame.zAxis).transformDirection(pose).toArray(),
          tone: marked.has(JSON.stringify([connector.instanceId, connector.portId])) ? 'selected' as const : 'rest' as const,
        }];
      }),
    };
  }, [wiringOpen, assembling.shown, exploded, checks, runs, runKey, connectorPart, markedPort]);

  // What the undecided proposals would add, drawn beside what is built.
  const previewing = queueOpen && preview && !sketching && activeDocument !== undefined && pendingProposals(activeDocument).some(addsGeometry);
  const previewed = useMemo(() => previewing && activeDocument ? previewDocument(activeDocument) : null, [previewing, activeDocument]);
  // A proposed part the kernel has to build appears once it has.
  const previewBuilt = previewed?.kind === 'assembly' ? previewed.parts.map(part => assembling.rebuilt(part)?.revision ?? '').join() : '';
  const proposed = useMemo((): SolidPart[] => {
    if (!previewed || !activeDocument) return [];
    const built = new Set(documentSolids(activeDocument, assembling.rebuilt).map(solid => solid.id));
    return documentSolids(previewed, assembling.rebuilt).filter(solid => !built.has(solid.id))
      .map(solid => ({ ...solid, proposed: true }));
  }, [previewed, previewBuilt, activeDocument]); // eslint-disable-line react-hooks/exhaustive-deps -- the kernel's solids are told apart by revision.
  // A drafted extrusion is drawn like a proposal: see-through, and never picked.
  const drafting = modeling.depthPreview?.solids ?? [];
  const shown = proposed.length || drafting.length ? [...solids, ...drafting, ...proposed] : solids;
  // A part still in hand is not the model yet: the camera and what counts as content leave it out.
  // A first extrusion counts from when its panel opens, whatever its depth box holds meanwhile.
  const extruding = modeling.panel === 'extrude' && modeling.depthPreview !== null && !modeling.part?.body;
  const settled = shown.filter(part => !part.carried);
  const person = personOf(activeDocument);
  /* A design for both arms is worked one arm at a time: `armDoc` is the design as that arm sees it (its own person, measured
   * reference and arm standard record, and its machine alone in the layout), and an edit made on it is merged back into the
   * design. A design for one arm is its own view. */
  const [armAsked, setArmAsked] = useState<Side | null>(null);
  const bothArms = activeDocument?.kind === 'assembly' && armSides(person).length > 1;
  const workArm = bothArms ? workedArm(activeDocument as AssemblyDocument, armAsked) : null;
  const armDoc = activeDocument?.kind === 'assembly' && workArm ? armView(activeDocument, workArm) : activeDocument;
  const forHips = !!person && leadsToHipsStandard(person.regions);
  const hipsOpen = side === 'hips-standard' && forHips && activeDocument?.kind === 'assembly' && !sketching;
  const forSuit = activeDocument?.kind === 'assembly' && configOf(activeDocument) !== null;
  const suitOpen = side === 'suit-standard' && forSuit && !sketching;
  /** A standard's simulated wearer is in the view, alone: the hip assist's, or the suit's. */
  /** The suit in use, on the same wearer: its card takes the standard panel's place. */
  const suitUsed = side === 'suit-in-use' && forSuit && !sketching;
  const suitShown = suitOpen || suitUsed;
  const bodyShown = hipsOpen || suitShown;
  // The hip assist standard's wearer sits at the floor's origin, where a design for an arm and the hips also draws the
  // measured arm and the arm's layout. While the standard is open its wearer is alone in the view: the design's parts
  // and their labels, its layout, the measured arm and the hand beside it give way, with their names, until it closes.
  // A part in hand is still drawn, so it can be put down.
  const staged = bodyShown ? shown.filter(part => part.carried) : shown;

  // Renaming or saving must not rebuild the meshes, so the scene follows the geometry only,
  // and moving a joint only moves them. A kernel solid is told apart by its revision, not
  // by its megabytes of mesh.
  const solidKey = JSON.stringify({ document: activeDocument?.id, parts: staged.map(part => ({ id: part.id, feature: part.feature, color: part.color, proposed: part.proposed, ghost: part.ghost, carried: part.carried, rebuilding: part.rebuilding })) }, (key, value: unknown) => key === 'solid' ? undefined : value);
  const poseKey = JSON.stringify(staged.map(({ id, position, rotation, separation }) => ({ id, position, rotation, separation })));
  const jointKey = JSON.stringify(bodyShown ? null : assembling.marker(modeling.selection));
  const wiringKey = JSON.stringify(wiringOverlay);
  const centerKey = JSON.stringify(assembling.shown && assembling.showCenterOfMass && !bodyShown ? massRollUp(assembling.shown, assembling.rebuilt, assembling.library).centerMm : null);
  const graspKey = JSON.stringify(assembling.shown && !bodyShown ? graspWorld(assembling.shown) : null);
  const glyphKey = JSON.stringify(glyphsOf(showGlyphs && !sketching && !bodyShown ? assembling.shown : undefined));
  const sketchKey = JSON.stringify(presentation);
  // How the part or mate looked at relates to the rest. Not while the parts are off their joints, show a
  // result, or clicks are choosing something else.
  const relation = assembling.shown && assembling.related && !sketching && !exploded && !resultView && !assembling.mating && !carried && !bodyShown
    ? relationOf(assembling.shown, assembling.related, modeling.units) : null;
  const relationKey = JSON.stringify(relation && { moves: relation.moves, freedom: relation.freedom, links: relation.links } satisfies RelationView);
  // The camera moves only when the step changes: a new document, a plane, a first sketch or solid.
  const part = modeling.part;
  // Accepting what is already previewed changes none of these, so the view stays put.
  const frameKey = JSON.stringify([activeDocument?.id, sketching, session?.planeId,
    proposed.length > 0 || (part ? Boolean(part.body) || extruding : solids.some(solid => !solid.carried)), extruding || settled.length > 0, Boolean(modeling.sketch) && !part?.body && !extruding]);
  // A face being sketched on for the first time is not part of the document yet.
  const sketchFrame = modeling.sessionFrame;
  const view: StandardView | Vec3 = sketchFrame ? planeView(sketchFrame) : 'isometric';
  const drawnLayout = activeDocument?.kind === 'assembly' && Boolean(activeDocument.layout);
  const measure = useMeasure(documents, workArm);
  const measuredFocus = side === 'measure' ? measure.focused : null;
  const measuredView = useMemo(() => measure.reference && !measure.hidden && !sketching && !bodyShown ? measureView(measure.reference, measuredFocus, unitsFor(system)) : null,
    [measure.reference, measure.hidden, sketching, bodyShown, measuredFocus, system]);
  const measuredArm = Boolean(measuredView?.bounds);
  // The person a whole-arm design is for, standing in the view, sized from the measured arm: with the hand drawn, it is
  // joined at the designed arm's wrist. A design can be for an arm and the hips together. With the hip assist standard
  // open its own wearer is in the view, sat and stood through each scenario, so this person gives way until it closes,
  // and with them what they wear and the bar that turns them: two bodies would stand through each other.
  const wearer = useMemo(() => {
    if (armDoc?.kind !== 'assembly' || measure.hidden || sketching || bodyShown) return null;
    return wearerOf(armDoc, measure.reference);
  }, [armDoc, measure.reference, measure.hidden, sketching, bodyShown]);
  const hasContent = extruding || settled.length > 0 || drawnLayout || measuredArm || Boolean(wearer) || presentation.sketches.length > 0 || presentation.planes.length > 0;

  // A selected system tree node, kept until something else is selected.
  const [nodeId, setNodeId] = useState<string | null>(null);
  if (nodeId && (modeling.selection || assembling.mating)) setNodeId(null);
  const node = activeDocument?.kind === 'assembly' ? builtTree(activeDocument).find(entry => entry.node.id === nodeId) : undefined;
  const briefed = activeDocument?.kind === 'assembly' && activeDocument.brief ? activeDocument : undefined;
  /** Started from a starter or a purpose, not only told its requirements by hand. */
  const started = briefed && (briefed.brief!.templateId || briefed.brief!.statement.trim()) ? briefed : undefined;
  const treePending = briefed?.proposals.some(item => item.status === 'pending' && item.source.recipeId === SYSTEM_TREE_RECIPE);

  // How far each node of the design on screen has come, from its part's documents.
  const savedParts = new Map(documents.savedDocuments.map(item => [item.file.document.id, item.file.document]));
  const partState = (partId: string) => ({
    saved: savedParts.get(partId),
    // Opened from the design and untouched, a tab holds nothing the design does not.
    unsaved: documents.tabs.some(tab => tab.file.document.id === partId && atRisk(tab)),
  });
  const assembly = modeling.assembling.assembly;
  const treeParts = !assembly ? [] : builtTree(assembly).flatMap(entry => {
    const model = nodeModel(assembly, entry.node, partState);
    return model ? [{ entry, model }] : [];
  });
  const progress = new Map(treeParts.flatMap(({ entry, model }) => {
    const reached = nodeProgress(model);
    return reached ? [[entry.node.id, reached] as const] : [];
  }));
  const nodePart = treeParts.find(item => item.entry.node.id === node?.node.id)?.model ?? null;
  const nothingToModel = 'A library part is bought as it is, so there is nothing to model.';
  const openNodePart = (model: NodeModel) => {
    if (model.library) documents.announce(nothingToModel);
    else void documents.openPart(model.pinned);
  };
  // What to do next while nothing is placed: place what is modeled, else model something.
  const toPlace = treeParts.find(({ model }) => model.placeable && !model.instances.length);
  const toModel = treeParts.find(({ entry }) => entry.item === null) ?? treeParts[0];

  // The part behind what is selected, for the ribbon.
  const component = assembly?.instances.find(item => item.id === selected?.id);
  const behind: PartDocument | undefined = nodePart ? nodePart.pinned : component && resolvePart(assembly!, component.reference);
  const bought = behind !== undefined && isLibraryPart(behind);
  const openable = bought ? undefined : behind;

  // A part of a design says so, and leads back to its node.
  const home = activeDocument?.kind === 'part'
    ? designOf(activeDocument.id, [...documents.tabs.map(tab => tab.file.document), ...savedParts.values()]) : undefined;
  const [returnTo, setReturnTo] = useState<{ documentId: string; nodeId: string } | null>(null);
  const backToDesign = home && {
    design: home.design.name,
    onBack: () => {
      setReturnTo({ documentId: home.design.id, nodeId: home.node.id });
      void documents.openSaved(home.design.id);
    },
  };

  const [shownDocument, setShownDocument] = useState(activeDocument?.id);
  if (shownDocument !== activeDocument?.id) {
    setShownDocument(activeDocument?.id);
    setExploded(false);
    // A study, decisions, analyses, process setup or print file belong to the document being left; references, parts and checks do not.
    setSide(current => waiting > suggested ? 'proposals' : current === 'proposals' || current === 'study' || current === 'decisions' || current === 'analyses' || current === 'process' || current === 'print-file' || current === 'fit' || current === 'use' || current === 'wrist' ? null : current);
    setNodeId(returnTo && returnTo.documentId === activeDocument?.id ? returnTo.nodeId : null);
    setReturnTo(null);
  }

  const onPlanePick = useEffectEvent(modeling.pickPlane);
  const onSketchPoint = useEffectEvent(modeling.click);
  const onLabel = useEffectEvent(modeling.activateLabel);
  const onLabelMove = useEffectEvent(modeling.moveDimension);
  const onSketchDragStart = useEffectEvent(modeling.sketchDragStart);
  const onSketchDragHover = useEffectEvent(modeling.sketchDragHover);
  const onSketchDrag = useEffectEvent(modeling.sketchDrag);
  const onSketchDragEnd = useEffectEvent(modeling.sketchDragEnd);
  const onPick = useEffectEvent((id: string | null, element?: string) => modeling.select(id ? { kind: 'solid', id, element } : null));
  const onPickEdge = useEffectEvent((edge: EdgeReference) => {
    if (isPlacedDraft(modeling.editor.draft)) modeling.measureHoleFrom(edge);
    else modeling.editor.toggleEdge(edge, modeling.topology);
  });
  const onPickFace = useEffectEvent((ref: FaceReference, point: Vec3) => {
    const face = modeling.topology?.faces.find(item => faceKey(item.ref) === faceKey(ref));
    if (!face) return;
    if (modeling.sketching) modeling.pickFace(ref);
    else if (modeling.connector.draft) modeling.connector.clickFace(face, point, modeling.places);
    else modeling.editor.chooseFace(face, point, modeling.topology);
  });
  const onHoverFace = useEffectEvent((ref: FaceReference | null) => {
    const key = ref && faceKey(ref);
    modeling.setPreview(current => current.faces.length === (key ? 1 : 0) && (!key || current.faces[0] === key) ? current : { faces: key ? [key] : [], edges: [] });
  });
  const onRevolveAngle = useEffectEvent((degrees: number) => modeling.editor.change({ angle: String(degrees) }));
  const onRevolveAxis = useEffectEvent((axisId: string) => {
    if (modeling.revolving?.choices.some(choice => choice.id === axisId)) modeling.editor.change({ axisId });
    else modeling.editor.setProblem('The profile is on both sides of that line, so it cannot turn about it.');
  });
  const pickReady = modeling.topology !== null;
  const showPicking = useEffectEvent(() => scene.current?.setPicking(picking, highlight, pickReady));

  const onDragStart = useEffectEvent(assembling.dragStart);
  const onDragHover = useEffectEvent(assembling.dragHover);
  const onDrag = useEffectEvent(assembling.drag);
  const onFreeDrag = useEffectEvent(assembling.freeDrag);
  const onDragEnd = useEffectEvent(assembling.dragEnd);
  const onHover = useEffectEvent(assembling.hover);
  const onMatePick = useEffectEvent(assembling.pickMate);
  /** The empty assembly a part was just pointed into, so the camera does not jump from where it was put. */
  const pointedInto = useRef<string | null>(null);
  const dropAt = (aim?: Parameters<typeof placement.drop>[0]) => {
    if (assembling.assembly && !assembling.assembly.instances.length) pointedInto.current = assembling.assembly.id;
    placement.drop(aim);
    focusViewport();
  };
  const onPlaceAim = useEffectEvent(placement.aim);
  const onPlaceDrop = useEffectEvent(dropAt);
  const onLayoutClick = useEffectEvent((hit: Parameters<typeof drawing.click>[0]) => drawing.click(hit));
  const onLayoutHover = useEffectEvent((hit: Parameters<typeof drawing.hover>[0]) => drawing.hover(hit));
  const onFloorAim = useEffectEvent((at: Vec3) => drawing.aimStarter(at));
  const onFloorPick = useEffectEvent((at: Vec3) => drawing.putStarter(at));
  const onLayoutDrag = useEffectEvent((pointId: string, atMm: Vec3) => drawing.drag(pointId, atMm));
  const onLayoutDragEnd = useEffectEvent((commit: boolean) => drawing.dragEnd(commit));
  const onPin = useEffectEvent((found: { instanceId: string; at: Vec3; normal: Vec3 }) => {
    if (!wired) return;
    setPin({ docId: wired.id, ...found });
    setPinning(false);
  });
  const [menu, setMenu] = useState<{ id: string; at: Point } | null>(null);
  // A part is picked up by its own menu too: right-click, or the menu key on the selected part.
  const onContextMenu = useEffectEvent((id: string, at: Point) => {
    if (!assembling.assembly || sketching) return false;
    modeling.select({ kind: 'solid', id });
    setMenu({ id, at });
    return true;
  });
  const onProbe = useEffectEvent(probes.publish);

  // What the scene was last told is worn. A scene starts with nothing worn, so one made again is told again.
  const wornShown = useRef<WornView | null>(null);
  const surroundingsShown = useRef<Surroundings['slabs'] | null>(null);
  // The first effect, so the scene exists for the ones below. A hot update runs them all
  // again in order, which refills the scene it recreates.
  useEffect(() => {
    try {
      scene.current = new SceneController(canvas.current!, {
        onSelect: (id, element) => onPick(id, element), onError: setError, onViewChange: setOrientation,
        onPlanePick: plane => onPlanePick(plane), onSketchPoint: (uv, tolerance) => flushSync(() => onSketchPoint(uv, tolerance)),
        onLabel: id => onLabel(id), onLabelMove: (id, uv, done) => onLabelMove(id, uv, done),
        onSketchDragStart: (uv, tolerance) => onSketchDragStart(uv, tolerance), onSketchDragHover: (uv, tolerance) => onSketchDragHover(uv, tolerance),
        onSketchDrag: uv => onSketchDrag(uv), onSketchDragEnd: commit => onSketchDragEnd(commit),
        onPickFace: (face, point) => onPickFace(face, point), onPickEdge: edge => onPickEdge(edge),
        onHoverFace: face => onHoverFace(face), onRevolveAngle: degrees => onRevolveAngle(degrees), onRevolveAxis: id => onRevolveAxis(id),
        onProbe: probe => onProbe(probe),
        onDragStart: (id, jointsShown) => onDragStart(id, jointsShown), onDragHover: (id, jointsShown) => onDragHover(id, jointsShown), onDrag: (id, moved) => onDrag(id, moved),
        onFreeDrag: (id, move) => onFreeDrag(id, move), onDragEnd: (commit, at) => onDragEnd(commit, at),
        onHover: id => onHover(id), onMatePick: (target, at) => onMatePick(target, at), onContextMenu: (id, at) => onContextMenu(id, at), onPin: found => onPin(found),
        onPlaceAim: aim => onPlaceAim(aim), onPlaceDrop: aim => onPlaceDrop(aim),
        onFloorAim: at => onFloorAim(at), onFloorPick: at => onFloorPick(at),
        onLayoutClick: hit => onLayoutClick(hit), onLayoutHover: hit => onLayoutHover(hit), onLayoutDrag: (id, at) => onLayoutDrag(id, at), onLayoutDragEnd: commit => onLayoutDragEnd(commit),
        onHipsBody: setHipsBody,
      });
    } catch {
      setError('This browser could not start WebGL. Turn on hardware acceleration or use another browser, then reload.');
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
      wornShown.current = null;
    };
  }, []);

  // The document's solids that the worn picture draws in another place, by id: the scene is not handed them.
  const leftOut = useRef<readonly string[]>([]);
  const showSolids = useEffectEvent(() => scene.current?.setParts(leftOut.current.length ? staged.filter(part => !leftOut.current.includes(part.id)) : staged));
  const poseSolids = useEffectEvent(() => scene.current?.setPoses(staged));

  useEffect(() => {
    showSolids();
    setExploded(false);
  }, [solidKey]);

  const showResult = useEffectEvent(() => scene.current?.setResult(resultView));
  useEffect(() => {
    showResult();
  }, [resultKey]);

  const showMarks = useEffectEvent(() => scene.current?.setStudyMarks(marked));
  useEffect(() => {
    showMarks();
  }, [marksKey, solidKey]);

  const highlightKey = JSON.stringify(highlight);
  useEffect(() => {
    showPicking();
  }, [picking, pickReady, highlightKey, solidKey]);

  useEffect(() => {
    poseSolids();
  }, [poseKey]);

  // After the two above, so the part in hand is in the scene.
  const showPlacing = useEffectEvent(() => scene.current?.setPlacing(carried && { id: carried.instanceId, turn: carried.turn, snap: carried.snap, aimed: carried.aimed, mounts: carried.mounts }));
  const snapKey = carried?.snap && [carried.snap.moving, carried.snap.base].map(target => `${target.instanceId}:${target.triangles[0]}`).join();
  const placingKey = carried ? `${carried.instanceId}|${carried.turn.join()}|${snapKey}|${carried.mounts}` : 'off';
  useEffect(() => {
    showPlacing();
  }, [placingKey, solidKey]);

  useEffect(() => {
    scene.current?.setJoint(JSON.parse(jointKey));
  }, [jointKey]);

  // While a mate is being made, clicks choose faces, holes and edges, and the first one stays marked.
  const showMatePick = useEffectEvent(() => scene.current?.setMatePicking(assembling.matePick));
  const matePick = assembling.matePick;
  const matePickKey = matePick === undefined ? 'off' : matePick ? targetKey(matePick) : 'on';
  useEffect(() => {
    showMatePick();
  }, [matePickKey, solidKey]);

  // On a phone the inspector covers the bottom of the view, so a joint picked there is brought above it.
  const pickedMate = modeling.selection?.kind === 'mate' ? modeling.selection.id : null;
  // Once per pick: the joint moving afterwards must not move the view.
  const uncoverJoint = useEffectEvent(() => {
    const joint = JSON.parse(jointKey) as DragJoint | null;
    if (joint) scene.current?.uncover(joint.origin);
  });
  useEffect(() => {
    if (pickedMate) uncoverJoint();
  }, [pickedMate]);

  const ghostKey = JSON.stringify(assembling.ghosts);
  useEffect(() => {
    scene.current?.setGhosts(JSON.parse(ghostKey) as GhostPose[]);
  }, [ghostKey]);

  useEffect(() => {
    scene.current?.setRelations(JSON.parse(relationKey) as RelationView | null);
  }, [relationKey]);

  useEffect(() => {
    scene.current?.setCenterOfMass(JSON.parse(centerKey));
  }, [centerKey]);

  useEffect(() => {
    scene.current?.setGraspPoint(JSON.parse(graspKey));
  }, [graspKey]);

  useEffect(() => {
    scene.current?.setWiring(JSON.parse(wiringKey) as WiringOverlay);
  }, [wiringKey]);

  useEffect(() => {
    scene.current?.setGlyphs(JSON.parse(glyphKey) as MotionGlyph[]);
  }, [glyphKey]);

  useEffect(() => {
    scene.current?.setSketch(JSON.parse(sketchKey) as SketchPresentation);
  }, [sketchKey]);

  const revolvePreview = modeling.revolving?.preview ?? null;
  useEffect(() => {
    scene.current?.setRevolve(revolvePreview);
  }, [revolvePreview]);

  const labelKey = JSON.stringify(modeling.labels);
  useEffect(() => {
    scene.current?.setSketchLabels(JSON.parse(labelKey) as typeof modeling.labels);
  }, [labelKey]);

  // Components arriving or being brought together can end up out of view. Opening a document
  // is framed above; only changes to the one on screen are followed here.
  const assemblyId = assembling.assembly?.id;
  const layout = `${assembling.assembly?.instances.length}:${assembling.assembly?.mates.length}:${extruding ? 0 : settled.length}`;
  const lastLayout = useRef({ assemblyId, layout });
  useEffect(() => {
    const last = lastLayout.current;
    lastLayout.current = { assemblyId, layout };
    if (last.assemblyId === assemblyId && last.layout !== layout) scene.current?.reveal();
  }, [assemblyId, layout]);

  // In the cup grab the arm moves, so the measured arm gives way to the person the simulation draws.
  const handRun = assembling.hand;
  const simulating = handRun !== null;
  const showMeasured = useEffectEvent(() => scene.current?.setMeasure(simulating ? null : measuredView));
  useEffect(() => {
    showMeasured();
  }, [measuredView, simulating]);
  // The hand beside a design that has its sizes, see-through as the measured arm is, with the assist's cables once it
  // is placed; and in the cup grab the whole person, solid.
  const restHand = useMemo(() => {
    const reference = measure.reference, sizes = handSizesOf(reference ?? undefined);
    if (!reference || !sizes || measure.hidden || sketching || bodyShown) return null;
    const assembly = activeDocument?.kind === 'assembly' ? activeDocument : null;
    let layout = null;
    try {
      if (assembly && placedHandAssist(assembly, reference.id, projectWide()).length) layout = assistLayoutFor(assembly, projectWide()).layout;
    } catch {
      // The assist cannot be worked out as it is: its panel says why, and the hand is drawn without it.
    }
    const model = layout?.model ?? handModel(sizes, reference), toMm = wearer?.forearmToMm;
    return restView(model, layout, measure.showBones, toMm ? forearmSections(model, reference, toMm) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the design; the project's other files do not move the hand.
  }, [measure.reference, measure.hidden, measure.showBones, sketching, bodyShown, activeDocument, wearer?.forearmToMm]);
  const handSceneNow = handRun?.scene;
  const forearm = useMemo(() => handSceneNow && measure.reference ? forearmSections(handSceneNow.model, measure.reference) : null, [handSceneNow, measure.reference]);
  const handView = handRun && forearm ? simView(handRun.scene, handRun.state, forearm, measure.showBones) : restHand;
  // In the cup grab the person sits at the table the simulation draws, so the standing body gives way.
  const standing = useMemo(() => wearer && !simulating ? {
    body: { posed: wearer.posed, side: wearer.side, trim: wearer.forearmToMm !== null ? { side: wearer.side, keepMm: BODY_FOREARM_KEPT_MM } : null },
    armFrame: wearer.armFrame,
  } : null, [wearer, simulating]);
  // Playing an everyday activity, the person goes through it with their measured forearm and hand, and what they wear.
  const showHand = useEffectEvent(() => {
    const moving = activityPose ?? inUsePose;
    scene.current?.setHand(handView, moving && standing ? { body: { ...standing.body, posed: moving.posed }, armFrame: moving.armFrame } : standing);
  });
  useEffect(() => {
    showHand();
  }, [handView, standing]);
  // Each step looks from where what it shows is in sight, framing it from start to end.
  const handStep = handRun?.state.step.id;
  const lookAtStep = useEffectEvent(() => {
    if (!handRun || !forearm) return;
    const { min, max, direction } = simFrame(handRun.scene, handRun.state.step, forearm);
    scene.current?.frameBox({ min, max }, direction);
  });
  useEffect(() => {
    if (handStep) lookAtStep();
  }, [handStep, handSceneNow]);
  const revealMeasured = useEffectEvent(() => scene.current?.reveal());
  // Also when it grows past the view as more readings are typed.
  const measuredTo = measuredView?.bounds?.[1][0];
  useEffect(() => {
    if (measuredTo !== undefined) revealMeasured();
  }, [measuredTo]);
  // A hand drawn for the first time, or for new sizes, is brought into view.
  const handSized = restHand && `${restHand.model.sizes.lengthMm} ${restHand.model.sizes.breadthMm}`;
  useEffect(() => {
    if (handSized) revealMeasured();
  }, [handSized]);

  // After the two effects above, so Fit sees what is now on screen.
  const framedId = useRef<string>(undefined);
  useEffect(() => {
    const stayed = framedId.current === activeDocument?.id;
    framedId.current = activeDocument?.id;
    if (pointedInto.current && pointedInto.current === activeDocument?.id) { pointedInto.current = null; return; }
    // A drawn layout is already being looked at: the first part that goes on it moves no camera.
    if (stayed && drawnLayout) return;
    if (hasContent) scene.current?.setView(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the camera follows the step, not the content.
  }, [frameKey]);

  // A standard part remade as another kind can be many times its size, so it is framed again, from where it was looked at.
  // Another size, length or grade of the same kind leaves the camera where the user put it.
  // The kernel builds it after the document has changed: what is watched is the solid on screen.
  const alone = part?.features.length === 1 && part.features[0].kind === 'fastener' ? part.features[0] : undefined;
  const only = alone && settled[0]?.feature;
  const standardSolid = only?.kind === 'mesh' ? only.revision : undefined;
  const framedPart = useRef<{ document?: string; kind: string }>(undefined);
  useEffect(() => {
    if (!standardSolid || !alone) return;
    const last = framedPart.current, kind = alone.standard.component;
    framedPart.current = { document: activeDocument?.id, kind };
    // Another document is framed by the effect above.
    if (last && last.document === activeDocument?.id && last.kind !== kind) scene.current?.fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new solid alone moves the camera.
  }, [standardSolid]);

  useEffect(() => {
    scene.current?.setFilter(modeling.filter);
  }, [modeling.filter]);

  // After the panels have mounted, so the callout can avoid them.
  useEffect(() => {
    scene.current?.setSelected(highlighted, modeling.element?.key);
    scene.current?.setDimensions(dimension);
  }, [highlighted, modeling.element, dimension, solidKey, poseKey]);

  const focusViewport = () => canvas.current?.focus({ preventScroll: true });
  // The keyboard's next step is in the view, not where the part was asked for.
  const inHand = carried?.via === 'insert' ? carried.key : null;
  useEffect(() => {
    if (inHand) focusViewport();
  }, [inHand]);
  const stopMotion = () => { assembling.stopMotion(); focusViewport(); };
  const wristOpen = side === 'wrist' && assembling.wrist !== null;
  const closeWrist = () => { setSide(null); assembling.closeWrist(); focusViewport(); };
  const openWrist = () => {
    // An exploded view puts the parts off their joints.
    scene.current?.setExploded(false);
    setExploded(false);
    assembling.openWrist(prefersReducedMotion());
    setSide('wrist');
    if (!roomForTree()) setTreeOpen(false);
  };
  // Another panel took the column, or the view was exploded: the wrist lets go of the gripper.
  const releaseWrist = assembling.closeWrist;
  useEffect(() => {
    if (side !== 'wrist') releaseWrist();
  }, [side, releaseWrist]);
  const toggleMotion = () => {
    if (assembling.motion) { stopMotion(); return; }
    if (wristOpen) closeWrist();
    // The preview moves the design's parts, which the hip assist standard's view leaves out.
    if (bodyShown) setSide(null);
    // An exploded view puts the parts off their joints.
    scene.current?.setExploded(false);
    setExploded(false);
    assembling.startMotion(!prefersReducedMotion());
  };
  // A control that removes or disables itself would drop focus on the page.
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || (last.isConnected && !last.matches(':disabled'))) return;
    focused.current = null;
    if (window.document.activeElement !== window.document.body && window.document.activeElement !== last) return;
    // The car lab's tab hides the viewport, so focus stays in the lab.
    if (labShown) labHandle.current?.focus(); else focusViewport();
  });

  const closeDocument = (id: string) => {
    const tab = documents.tabs.find(item => item.file.document.id === id);
    if (!tab) return;
    if (!atRisk(tab)) { documents.close(id); return; }
    setClosing({ id, name: tab.file.document.name });
    discardDialog.current?.showModal();
  };

  // Opened after its content has mounted, so focus lands in the question.
  useEffect(() => {
    if (designing) designDialog.current?.showModal();
  }, [designing]);

  /** The part opened to be sketched on, until its sketch has started. */
  const [toSketch, setToSketch] = useState<string | null>(null);
  /** The assembly just made to lay a machine out in, until its drawing tool is in hand. */
  const [layoutId, setLayoutId] = useState<string | null>(null);
  const sketchNewPart = useEffectEvent(() => {
    setToSketch(null);
    modeling.startSketch();
  });
  useEffect(() => {
    if (toSketch && modeling.part?.id === toSketch) sketchNewPart();
  }, [toSketch, modeling.part?.id]);

  const startDesign = (brief: DesignBrief, options?: { drawn?: boolean }) => {
    designDialog.current?.close();
    const documentId = documents.startDesign(brief, options);
    setStatement('');
    setTreeOpen(roomForTree());
    return documentId;
  };
  const [charterAsked, setCharterAsked] = useState(false);
  const reviewCharter = () => {
    designDialog.current?.close();
    setCharterAsked(true);
    setQueueOpen(true);
  };
  const describe = <IntentFrontDoor statement={statement} onStatementChange={setStatement} onCreate={startDesign} submitLabel="Continue"
    scope={projects.active ? { project: projects.active.name, purpose: charter?.purpose, defaults: intentDefaults(charter), waiting: suggested, onReview: reviewCharter } : undefined} />;
  const startChoices = <StartChoices describe={describe}
    onSketch={() => { designDialog.current?.close(); setToSketch(documents.create('part')); }}
    onLayout={() => { designDialog.current?.close(); setLayoutId(documents.create('assembly')); focusViewport(); }}
    onMeasure={() => { designDialog.current?.close(); startMeasuring(); }}
    onPerson={(person, how) => startPerson(person, how)}
    onSuit={(config, wearer) => {
      designDialog.current?.close();
      const name = documents.freeName(suitName(config));
      setSuitStartId(documents.startAssembly(blank => newSuit(blank, config, wearer, name), 'Start a suit on a simulated wearer', `Designing the ${suitName(config).toLowerCase()} for the simulated ${wearer} wearer.`));
    }}
    onStarter={starter => {
      const brief = starterBrief(starter.domain.id, starter.kind.id, intentDefaults(charter));
      const documentId = startDesign(brief, { drawn: true });
      if (documentId && starterLayouts.some(item => item.templateId === brief.templateId)) setStartedWith({ documentId, templateId: brief.templateId! });
      focusViewport();
    }}
    suggested={new Set(charter?.suggestions.flatMap(item => item.field === 'template' && item.status !== 'rejected' ? [item.value] : []))} />;

  const [sharing, setSharing] = useState<ShareQuestion | null>(null);
  const download = () => {
    const write = (include: boolean) => modeling.write(window.mechaflowProject ? 'exportDevice' : 'download', include);
    if (activeDocument && holdsMeasurements(activeDocument)) {
      const verb = window.mechaflowProject ? 'Export' : 'Download';
      setSharing({ title: `${verb} ${activeDocument.name}`, confirm: verb, run: write });
    } else write(false);
  };

  const measureOpen = side === 'measure' && measure.reference !== null && !sketching;
  const showMeasure = () => {
    setSide('measure');
    measure.setHidden(false);
    // On a small screen the two panels would cover each other.
    if (!roomForTree()) setTreeOpen(false);
  };
  /* Switching to the other arm of a design for both while the table is open, when that arm has no readings yet, opens it empty. */
  const beginMeasure = useEffectEvent(() => measure.begin(localDay()));
  useEffect(() => {
    if (side === 'measure' && workArm && measure.reference === null) beginMeasure();
  }, [side, workArm, measure.reference]);
  const closeMeasure = () => { setSide(null); measure.setFocused(null); focusViewport(); };
  /** The person a design is for, picked on the body outline, and the design that was just made for one, until its panel is open. */
  const [personId, setPersonId] = useState<string | null>(null);
  /** The person whose simulated arm is being chosen. */
  const [samplePerson, setSamplePerson] = useState<PersonBrief | null>(null);
  /** The arm whose simulated arm is being chosen, and whether it is the second of a design for both arms, put into the design just made. */
  const [sampleSide, setSampleSide] = useState<Side | null>(null);
  const [sampleSecond, setSampleSecond] = useState(false);
  const personOpen = side === 'person' && person !== null && !sketching;
  /** Whether the Checks panel lists every check, not only the ones that matter on the person's part of the body. */
  const [allChecks, setAllChecks] = useState(false);
  const openPerson = () => {
    setSide('person');
    if (!roomForTree()) setTreeOpen(false);
  };
  const closePerson = () => { setSide(null); focusViewport(); };
  const showPerson = useEffectEvent(() => { setPersonId(null); openPerson(); });
  useEffect(() => {
    if (personId && activeDocument?.id === personId) showPerson();
  }, [personId, activeDocument?.id]);
  /** Open the measurement of the document on screen, or an empty table when it has none. */
  const openMeasure = () => {
    if (!activeDocument) return;
    measure.begin(localDay());
    showMeasure();
  };
  /** A new design that begins with the arm to make it around. */
  const startMeasuring = (person?: PersonBrief) => {
    setMeasureId(documents.startAssembly(blank => withReference(person ? withPerson(blank, person, documents.freeName(personTitle(person))) : blank,
      { ...newReference(localDay()), arm: armSides(person)[0] ?? null }), 'Add measurements', ''));
  };
  const startPerson = (person: PersonBrief, how: SizeHow) => {
    designDialog.current?.close();
    if (how === 'photos') startMeasuring(person);
    else if (how === 'sample') { setSamplePerson(person); setSampleSide(armSides(person)[0] ?? null); setSampleSecond(false); setTrying(true); }
    else if (how === 'wearer') {
      const wearer = nearestWearer(person.heightMm);
      setHipsStartId(documents.startAssembly(blank => withWearer(withPerson(blank, person, documents.freeName(personTitle(person))), wearer),
        'Start a hip assist on a simulated wearer', `Designing the hip assist for the simulated ${wearer} wearer.`));
    }
    else setPersonId(documents.startAssembly(blank => withPerson(blank, person, documents.freeName(personTitle(person))), 'Start a design for a person', `Designing for the ${personTitle(person).toLowerCase()}.`));
  };
  /** The assembly just made to measure in, until its panel is open. */
  const [measureId, setMeasureId] = useState<string | null>(null);
  /** Whether a sample arm is being chosen, the arm each design of this session was started from, and the design whose photos are still to open. */
  const [trying, setTrying] = useState(false);
  const [sampled, setSampled] = useState<ReadonlyMap<string, string>>(new Map());
  const [photosFor, setPhotosFor] = useState<string | null>(null);
  const startSample = (arm: SampleArm) => {
    setTrying(false);
    const person = samplePerson, wholeArm = person !== null && leadsToArmStandard(person.regions);
    const sides = armSides(person);
    // The second arm of a design for both goes into the design the first made: its own simulated arm, its own reference.
    if (person && sampleSecond && activeDocument?.kind === 'assembly') {
      const second = wholeArm ? simulatedReference(arm) : sampleReference(arm, localDay());
      documents.apply(withReferenceFor(activeDocument, arm.side, second), 'Take the simulated arm', `The ${arm.side} arm is measured from simulated arm ${arm.id.slice(4)}.`);
      setSamplePerson(null); setSampleSide(null); setSampleSecond(false);
      return;
    }
    const name = documents.freeName(person ? `${personTitle(person)}, sample arm ${arm.id.slice(4)}` : `Sample arm ${arm.id.slice(4)}`);
    const askNext = () => {
      if (!person || sides.length < 2) { setSamplePerson(null); setSampleSide(null); return; }
      setSampleSide(sides.find(side => side !== arm.side) ?? null); setSampleSecond(true); setTrying(true);
    };
    // A whole arm is taken at once, at the simulated arm's true sizes, and goes straight to the arm assist standard.
    if (person && wholeArm) {
      const armId = documents.startAssembly(blank => withSimulatedArm(withPerson({ ...blank, name }, person), arm), 'Take the simulated arm', `Measured from simulated arm ${arm.id.slice(4)}.`);
      setSampled(current => new Map(current).set(armId, arm.id));
      setArmStartId(armId);
      askNext();
      return;
    }
    const documentId = documents.startAssembly(blank => {
      const measured = withReference({ ...blank, name }, sampleReference(arm, localDay()));
      return person ? withPerson(measured, person) : measured;
    }, 'Add measurements', '');
    setSampled(current => new Map(current).set(documentId, arm.id));
    setPhotosFor(documentId);
    setMeasureId(documentId);
    askNext();
  };
  /* A design for both arms reads each arm's sample from that arm's own reference, since taking one arm's readings off can make the other the main one. */
  const sampledArm = armSides(person).length > 1 ? sampleOf(measure.reference)?.id : activeDocument && sampled.get(activeDocument.id);
  const [armStartId, setArmStartId] = useState<string | null>(null);
  const beginArmStandard = useEffectEvent(() => { setArmStartId(null); openArmStandard(); });
  useEffect(() => {
    if (armStartId && activeDocument?.id === armStartId) beginArmStandard();
  }, [armStartId, activeDocument?.id]);
  const photosOpened = useCallback(() => setPhotosFor(null), []);
  const beginMeasuring = useEffectEvent(() => {
    setMeasureId(null);
    showMeasure();
    // Room for a forearm, seen from a little above and to the side.
    scene.current?.setView('isometric');
    scene.current?.showArea([100, 0, 60], 320);
  });
  useEffect(() => {
    if (measureId && activeDocument?.id === measureId) beginMeasuring();
  }, [measureId, activeDocument?.id]);

  const makeTestRings = (replaceEdited: boolean) => {
    const reference = measure.reference;
    if (!activeDocument || !reference) return;
    const length = (mm: number) => unitsFor(system).text('length', mm);
    if (activeDocument.kind === 'assembly') {
      documents.apply(makeRings(activeDocument, reference, projectWide(), length, replaceEdited), 'Make test rings', 'Test rings match the table. Open one to print it.');
    } else {
      // A part holds one solid, so its rings go in a design of their own with a copy of the measurement.
      const made = makeRings(withReference(newAssembly(`${activeDocument.name} test rings`), structuredClone(reference)), reference, [], length);
      documents.spawn(activeDocument, 'Make test rings', `Made test rings in a new design, ${made.name}. Save to keep it.`, made);
      setMeasureId(made.id);
    }
    measure.endField();
  };
  const reviewCuff = () => {
    reviewNext.current = true;
    setPreview(true);
    setQueueOpen(true);
  };
  const proposeForearmCuff = () => {
    const reference = measure.reference;
    if (!activeDocument || !reference) return;
    const waiting = 'A forearm cuff is waiting in Proposals. Nothing is made until you accept.';
    // A hand design's cuff opens along the palm side, as the hand assist's forearm piece carries its springs on the back.
    const stated = forHand ? { openOn: 'palm' as const } : {};
    try {
      if (activeDocument.kind === 'assembly') documents.apply(proposeCuff(activeDocument, stated), 'Propose forearm cuff', waiting);
      else {
        // A part holds one solid, so its cuff goes in a design of its own with a copy of the measurement.
        const made = proposeCuff(withReference(newAssembly(`${activeDocument.name} forearm cuff`), structuredClone(reference)), stated);
        documents.spawn(activeDocument, 'Propose forearm cuff', `${waiting} It is in a new design, ${made.name}.`, made);
      }
      measure.endField();
      reviewCuff();
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const updateForearmCuff = (settings: CuffSettings, replaceEdited: boolean) => {
    const reference = measure.reference;
    if (activeDocument?.kind !== 'assembly' || !reference) return;
    try {
      const next = updateCuff(activeDocument, reference, projectWide(), settings, replaceEdited);
      const kept = placedCuff(next, reference.id, projectWide()).filter(item => item.edited);
      documents.apply(next, 'Update forearm cuff', kept.length ? `Cuff updated. ${kept.map(item => item.instance.name).join(', ')} kept as edited by hand.` : 'Cuff updated.');
      measure.endField();
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const proposeHand = (settings: HandAssistSettings) => {
    if (activeDocument?.kind !== 'assembly') return;
    try {
      documents.apply(proposeHandAssist(activeDocument, settings), 'Propose hand assist', 'A hand assist is waiting in Proposals. Nothing is made until you accept.');
      measure.endField();
      reviewCuff();
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const updateHand = (settings: HandAssistSettings, replaceEdited: boolean) => {
    const reference = measure.reference;
    if (activeDocument?.kind !== 'assembly' || !reference) return;
    try {
      const next = updateHandAssist(activeDocument, projectWide(), settings, replaceEdited);
      const kept = placedHandAssist(next, reference.id, projectWide()).filter(item => item.edited);
      documents.apply(next, 'Update hand assist', kept.length ? `Hand assist updated. ${kept.map(item => item.instance.name).join(', ')} kept as edited by hand.` : 'Hand assist updated.');
      measure.endField();
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  /** The cup grab, played on the person wearing the assist as it is in the design. */
  const playHand = (settings: HandAssistSettings) => {
    if (activeDocument?.kind !== 'assembly') return;
    try {
      const { layout, tables, figures } = assistFor(armDoc as AssemblyDocument, settings, projectWide());
      if (wristOpen) closeWrist();
      // An exploded view puts the parts off the hand.
      scene.current?.setExploded(false);
      setExploded(false);
      assembling.startHand(handScene(layout.model, layout, tables, figures, settings), !prefersReducedMotion());
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const removeMeasured = () => {
    if (!activeDocument) return;
    documents.apply(activeDocument.kind === 'assembly' && workArm ? withoutReferenceFor(activeDocument, workArm) : withReference(activeDocument, null), 'Remove measurements', 'Removed the measurements. Undo brings them back.');
    closeMeasure();
  };

  /* The hand assist standard: a design for a person's hand or wrist, taken step by step from its measurements to its
   * parts. See docs/hand-assist-standard.md. */
  const forHand = !!person && leadsToHandStandard(person.regions);
  const standardOpen = side === 'standard' && forHand && activeDocument?.kind === 'assembly' && !sketching;
  const openStandard = () => {
    setSide('standard');
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeStandard = () => { setSide(null); focusViewport(); };
  /** Measuring from the standard: the table, and the photos at once when asked. */
  const measureForStandard = (photos: boolean) => {
    if (!activeDocument) return;
    if (photos) setPhotosFor(activeDocument.id);
    openMeasure();
  };
  /** Typing a figure is one Undo step, as typing a reading is. */
  const typingFigure = useRef<{ field: string; made: CadDocument } | null>(null);
  const setStandardFigures = (settings: HandAssistSettings, field: string) => {
    if (activeDocument?.kind !== 'assembly') return;
    const next = workOn(activeDocument, assembly => withHandAssistSettings(assembly, settings));
    const same = typingFigure.current?.field === field && typingFigure.current.made === activeDocument;
    const made = same ? documents.amend(activeDocument, next, '') : documents.apply(next, 'Edit the wearer’s figures');
    typingFigure.current = made ? { field, made } : null;
  };
  /** A step of the standard, done as one Undo step, or what stopped it said. */
  const standardStep = (label: string, said: string, work: (assembly: AssemblyDocument) => AssemblyDocument) => {
    if (activeDocument?.kind !== 'assembly') return;
    try {
      documents.apply(workOn(activeDocument, work), label, said);
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const STEP_SAID = {
    rings: 'The rings and their linings are on the hand. Next: the cables.',
    cables: 'The back-of-hand piece is on and the cables are routed. Next: the springs.',
    springs: 'The forearm piece and its springs are on. Next: the checks.',
  } as const;
  /** How the last export of a design's parts went, for that design only. */
  const [standardExport, setStandardExport] = useState<(StandardExport & { documentId: string }) | null>(null);
  const exportStandard = async (design: StandardDesign) => {
    if (activeDocument?.kind !== 'assembly') return;
    // The files are of the arm the standard was worked on, so they are made from that arm's view of the design.
    const assembly = armDoc as AssemblyDocument;
    try {
      const entries = await standardFiles(design, assembly, projectWide(), modeling.meshSolid, (done, of) => setStandardExport({ documentId: assembly.id, done, of }));
      const said = await saveFile(`hand-assist-${design.code}.zip`, zip(entries), 'application/zip');
      setStandardExport(current => ({ documentId: assembly.id, done: current?.of ?? 0, of: current?.of ?? 0, file: said ? `${said}: the print files and the design sheet.` : 'Export cancelled.' }));
      if (said) documents.announce(said);
    } catch (cause) {
      setStandardExport(current => ({ documentId: assembly.id, done: current?.done ?? 0, of: current?.of ?? 0, problem: cause instanceof Error ? cause.message : String(cause) }));
    }
  };
  /* The hip assist standard: an elastic suit for a person's hips and legs, taken step by step on a lifelike simulated
   * wearer, whom the overseer's tablet shows in the view going through each scenario. See docs/hips-assist-standard.md. */
  const [hipsTablet, setHipsTablet] = useState(true);
  const [hipsSeeThrough, setHipsSeeThrough] = useState(false);
  const [hipsBody, setHipsBody] = useState<HipsBody>('loading');
  const openHipsStandard = () => {
    // A cup grab or motion preview would go on drawing the arm, its hand or the parts over the wearer, and turning the
    // camera to each of its steps.
    assembling.stopMotion();
    setSide('hips-standard');
    setHipsTablet(true);
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeHipsStandard = () => { setSide(null); focusViewport(); };
  const hipsWearer = hipsOpen ? hipsWearerOf(activeDocument as AssemblyDocument) : null;
  // The suit has a cord on each leg the design is for: one leg's, or both.
  const hips = useHipsStandard(hipsWearer, person?.legs ?? 'both');
  const hipsDesign = hips.standard?.design ?? null;
  const hipsRun = useHipsRun(hipsDesign);
  const hipsShown = hipsRun.shown;
  const hipsView = useMemo(() => hipsDesign && hipsShown ? {
    size: { heightMm: hipsDesign.wearer.heightMm, massKg: hipsDesign.wearer.massKg },
    suit: wornAt(hipsDesign, hipsShown.sample, hipsShown.tension, hipsShown.state, hipsRun.played?.scenario ?? { chair: true, suit: true }, unitsFor(system)),
    opacity: hipsSeeThrough ? 0.35 : 1,
  } : null, [hipsDesign, hipsShown, hipsRun.played, hipsSeeThrough, system]);
  const showHips = useEffectEvent(() => scene.current?.setHips(hipsView));
  useEffect(() => {
    showHips();
  }, [hipsView]);
  // A wearer shown for the first time, or another wearer, is looked at from in front and to their left, chair and all. The
  // box holds the chair's back and arms behind and beside them, and the head leaning forward to stand, for the middling
  // wearer, scaled by height. On the stairs it holds the whole stair and the wearer standing at its top, looked at from
  // their left side, so they climb across the view.
  const hipsStairs = hipsRun.played?.scenario.stairs ?? null;
  const hipsFramed = hipsDesign && `${hipsDesign.wearer.heightMm} ${hipsDesign.wearer.massKg} ${hipsStairs ?? 'chair'}`;
  const frameHips = useEffectEvent(() => {
    if (!hipsDesign) return;
    const k = hipsDesign.wearer.heightMm / 1700;
    const { rises, rise, going } = STAIR;
    if (hipsStairs) scene.current?.frameBox({ min: [-700, -500, 0], max: [(rises - 1) * going * 1000 + 700, 500, rises * rise * 1000 + hipsDesign.wearer.heightMm] }, [0.35, 1, 0.25]);
    else scene.current?.frameBox({ min: [-620 * k, -330 * k, 0], max: [420 * k, 330 * k, hipsDesign.wearer.heightMm] }, [0.78, 0.55, 0.3]);
  });
  useEffect(() => {
    if (hipsFramed) frameHips();
  }, [hipsFramed]);
  const hipsStep = (label: string, said: string, work: (assembly: AssemblyDocument) => AssemblyDocument) => {
    if (activeDocument?.kind === 'assembly') documents.apply(work(activeDocument), label, said);
  };
  const [hipsStartId, setHipsStartId] = useState<string | null>(null);
  const beginHipsStandard = useEffectEvent(() => { setHipsStartId(null); openHipsStandard(); });
  useEffect(() => {
    if (hipsStartId && activeDocument?.id === hipsStartId) beginHipsStandard();
  }, [hipsStartId, activeDocument?.id]);

  /** The simulated arm the design was started from, this session or as its notes say, whose hand's sizes can be taken. */
  const standardArm = (sampledArm && sampleArmById(sampledArm)) || sampleOf(armDoc?.measuredReference);

  /* The arm assist standard: a design for a person's shoulder, upper arm, elbow and forearm, taken step by step from their
   * sizes to a rating, a check of its motors and its parts. See docs/arm-assist-standard.md. */
  const forArm = !!person && leadsToArmStandard(person.regions);
  const armOpen = side === 'arm-standard' && forArm && activeDocument?.kind === 'assembly' && !sketching;
  const openArmStandard = () => {
    setSide('arm-standard');
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeArmStandard = () => { setSide(null); setActivitiesOpen(false); setInUseAt(null); focusViewport(); };
  /** A step worked on the arm being worked on, and put back into the design. */
  const workOn = (assembly: AssemblyDocument, work: (assembly: AssemblyDocument) => AssemblyDocument): AssemblyDocument =>
    workArm ? armMerge(assembly, workArm, work(armView(assembly, workArm))) : work(assembly);
  const armStep = (label: string, said: string, work: (assembly: AssemblyDocument) => AssemblyDocument) => {
    if (activeDocument?.kind !== 'assembly') return;
    try {
      documents.apply(workOn(activeDocument, work), label, said);
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const [armExport, setArmExport] = useState<(ArmExport & { documentId: string }) | null>(null);
  const exportArm = async (design: ArmDesign) => {
    if (activeDocument?.kind !== 'assembly') return;
    const documentId = activeDocument.id;
    try {
      const entries = await armFiles(design, modeling.meshSolid, (done, of) => setArmExport({ documentId, done, of }));
      const said = await saveFile(`arm-assist-${design.code}.zip`, zip(entries), 'application/zip');
      setArmExport(current => ({ documentId, done: current?.of ?? 0, of: current?.of ?? 0, file: said ? `${said}: the print files and the design sheet.` : 'Export cancelled.' }));
      if (said) documents.announce(said);
    } catch (cause) {
      setArmExport(current => ({ documentId, done: current?.done ?? 0, of: current?.of ?? 0, problem: cause instanceof Error ? cause.message : String(cause) }));
    }
  };

  const openReferences = (view: ReferencesView) => {
    if (!referencesOpen) referencesOpener.current = window.document.activeElement as HTMLElement | null;
    setReferencesView(view);
    setSide('references');
    // On a small screen the two panels would cover each other.
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeReferences = () => {
    // Focus moves back only if it would vanish with the panel, not from the canvas or ribbon.
    const inside = window.document.activeElement?.closest('.references-panel');
    setSide(null);
    if (!inside) return;
    const opener = referencesOpener.current;
    if (opener?.isConnected) opener.focus();
    else focusViewport();
  };
  /** Put a part on the cursor. Without an assembly on screen, one is started to take it. */
  const takeInHand = (source: PlaceSource) => {
    // On a small screen a panel would cover the view the part is to be put in.
    if (!roomForTree()) { setSide(null); setTreeOpen(false); }
    modeling.place(source);
  };
  /** What is being dragged toward the view from a panel. */
  const dragged = useRef<PlaceSource | null>(null);
  const [receiving, setReceiving] = useState<PlaceSource | null>(null);
  const stopReceiving = () => {
    setReceiving(null);
    if (carried?.via === 'drag') placement.abandon();
  };
  /** The starter layout being dragged toward the view from the Layout panel. */
  const draggedStarter = useRef<string | null>(null);
  const [startedWith, setStartedWith] = useState<{ documentId: string; templateId: string } | null>(null);
  const dragStarter = (templateId: string | null) => {
    draggedStarter.current = templateId;
    if (!templateId && drawing.carried?.via === 'drag') drawing.cancelStarter();
  };
  const takesStarter = (event: DragEvent) => !sketching && draggedStarter.current !== null && event.dataTransfer.types.includes(STARTER_DRAG);
  /** Show a starter whole, from the front, when nothing else is drawn to keep in view. */
  const frameStarter = (templateId: string) => {
    const frame = assembling.shown && !assembling.shown.layout?.points.length ? starterFrame(assembling.shown, templateId) : null;
    if (!frame) return;
    scene.current?.setView('front');
    scene.current?.showArea(frame.center, frame.heightMm);
  };
  const addStarterLayout = (templateId: string) => {
    if (!roomForTree()) setTreeOpen(false);
    frameStarter(templateId);
    drawing.carryStarter(templateId, 'add');
    focusViewport();
  };
  const dragPart = (source: PlaceSource | null) => {
    dragged.current = source;
    if (!source) stopReceiving();
  };
  const takes = (event: DragEvent) => !sketching && dragged.current !== null && event.dataTransfer.types.includes(PART_DRAG);
  const dragOver = (event: DragEvent) => {
    if (takesStarter(event)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      const at = scene.current?.floorAt(event.clientX, event.clientY);
      if (drawing.carried?.via !== 'drag') drawing.carryStarter(draggedStarter.current!, 'drag');
      else if (at) drawing.aimStarter(at);
      return;
    }
    if (!takes(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setReceiving(dragged.current);
    if (!assembling.assembly) return;
    if (carried?.via !== 'drag') modeling.place(dragged.current!, 'drag');
    else scene.current?.aimClient(event.clientX, event.clientY, !event.altKey);
  };
  const dragLeave = (event: DragEvent) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    if (drawing.carried?.via === 'drag') drawing.cancelStarter();
    stopReceiving();
  };
  const drop = (event: DragEvent) => {
    if (takesStarter(event)) {
      event.preventDefault();
      draggedStarter.current = null;
      // It lands where it was let go.
      if (drawing.carried) drawing.putStarter(scene.current?.floorAt(event.clientX, event.clientY) ?? undefined);
      focusViewport();
      return;
    }
    if (!takes(event)) return;
    event.preventDefault();
    const source = dragged.current!;
    dragged.current = null;
    setReceiving(null);
    if (assembling.assembly) {
      if (carried?.via !== 'drag') return;
      dropAt(scene.current?.aimClient(event.clientX, event.clientY, !event.altKey) ?? undefined);
      // The node has its part, so the panel stops asking for one.
      if (source.keepsSelection) { setChoosing(null); closeParts(); }
      return;
    }
    // Nothing to point into: the assembly the drop starts takes the part at its origin.
    let added = '';
    modeling.attempt(() => documents.startAssembly(blank => {
      const made = source.build(blank);
      added = made.instanceId;
      return made.assembly;
    }, source.label, `Started an assembly with ${source.name}. Save to keep it.`));
    if (added) modeling.select({ kind: 'solid', id: added });
    focusViewport();
  };
  /** The keys of a part in hand, taken before anything else would read them. */
  const onPlacingKey = useEffectEvent((event: KeyboardEvent) => {
    if (covered || labShown || window.document.querySelector('dialog[open]')) return;
    if (drawing.carried?.via === 'add') { onStarterKey(event, drawing.carried.atMm); return; }
    if (carried?.via !== 'insert') return;
    const target = event.target as HTMLElement;
    const inView = target === canvas.current || target === window.document.body;
    const inBar = Boolean(target.closest?.('.placement-bar'));
    const run = (step: () => void) => { event.preventDefault(); event.stopPropagation(); step(); };
    // A field elsewhere, such as the parts search, keeps its own Escape.
    if (event.key === 'Escape') {
      if (inBar || !isTextEntry(target)) run(() => { placement.dropAtOrigin(); focusViewport(); });
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || isTextEntry(target) || !(inView || inBar)) return;
    const axis = (['x', 'y', 'z'] as const).find(item => item === event.key.toLowerCase());
    if (axis) { if (singleKeys) run(() => placement.turn(axis, event.shiftKey ? -1 : 1)); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { run(() => { placement.abandon(); focusViewport(); }); return; }
    // A focused button keeps its own Enter; arrows move the part only from the view.
    if (!inView) return;
    const step = event.shiftKey ? 1 : 10;
    const nudges: Record<string, Vec3> = { ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0], PageUp: [0, 0, step], PageDown: [0, 0, -step] };
    if (nudges[event.key]) run(() => placement.nudge(nudges[event.key]));
    else if (event.key === 'Enter') run(() => placement.drop());
  });
  /** The keys of a starter in hand: arrows move it over the floor, Enter puts it down, Escape lets it go. */
  function onStarterKey(event: KeyboardEvent, atMm: Vec3) {
    const target = event.target as HTMLElement;
    const inView = target === canvas.current || target === window.document.body;
    const inBar = Boolean(target.closest?.('.placement-bar'));
    const run = (step: () => void) => { event.preventDefault(); event.stopPropagation(); step(); };
    if (event.ctrlKey || event.metaKey || event.altKey || isTextEntry(target)) return;
    if (event.key === 'Escape' || (event.key === 'Delete' || event.key === 'Backspace') && (inView || inBar)) { run(() => { drawing.cancelStarter(); focusViewport(); }); return; }
    // A focused button keeps its own Enter; arrows move it only from the view.
    if (!inView) return;
    const step = event.shiftKey ? 1 : 10;
    const nudges: Record<string, Vec3> = { ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0] };
    const by = nudges[event.key];
    if (by) run(() => drawing.aimStarter([atMm[0] + by[0], atMm[1] + by[1], atMm[2] + by[2]]));
    else if (event.key === 'Enter') run(() => drawing.putStarter());
  }
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onPlacingKey(event);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);
  const openParts = (view: PartsView = partsView, choice: Choosing | null = null) => {
    if (!partsOpen) partsOpener.current = window.document.activeElement as HTMLElement | null;
    setChoosing(choice);
    setPartsView(view);
    if (view === 'library') setPartsRequest(count => count + 1);
    setSide('parts');
    if (!roomForTree()) setTreeOpen(false);
  };
  /** Only while its node is still in the design on screen. */
  const choice = activeDocument?.kind === 'assembly' && activeDocument.nodes.some(item => item.id === choosing?.nodeId) ? choosing : null;
  const chooseFor = (target: SystemNode) => openParts('library', {
    nodeId: target.id, name: target.name, itemIds: partsFitting(templateItemOf(target)!).map(item => item.itemId),
  });
  const applyChoice = (itemId: string) => {
    if (activeDocument?.kind !== 'assembly' || !choice) return;
    const name = itemById(itemId)!.name, pinned = library.projectPart(LIBRARY_ID, itemId);
    // A node not yet placed has its part put where the user points; a placed one keeps its place.
    const placed = activeDocument.instances.some(instance => instance.id === nodeInstanceId(choice.nodeId));
    if (!placed) takeInHand(nodeChoiceSource(choice.nodeId, choice.name, itemId, name, pinned));
    else documents.apply(choosePart(activeDocument, choice.nodeId, itemId, pinned), 'Choose standard part', `${name} is now the part for ${choice.name}.`);
    setChoosing(null);
    closeParts();
  };
  const closeParts = () => {
    const inside = window.document.activeElement?.closest('.parts-panel');
    setSide(null);
    setChoosing(null);
    if (!inside) return;
    const opener = partsOpener.current;
    if (opener?.isConnected) opener.focus();
    else focusViewport();
  };
  const queueStandard = (label: string, propose: (document: CadDocument) => CadDocument) => {
    if (!activeDocument) return;
    try {
      const next = propose(activeDocument);
      const count = pendingProposals(next).length - waiting;
      documents.apply(next, label, `${count} ${count === 1 ? 'proposal' : 'proposals'} added. Nothing is applied until you accept.`);
      reviewNext.current = true;
      setPreview(true);
      setQueueOpen(true);
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const proposeFasteners = () => queueStandard('Propose standard parts', document => proposeStandardParts(document, assembling.rebuilt));
  const changeScrews = (jointIds: string[], thread: string) => queueStandard('Change screw size', document => proposeThreadChange(document, jointIds, thread, assembling.library, assembling.rebuilt));
  const checkingPins = useRef(false);
  /** A pin size is put up for review only once every part it would change can take its holes. */
  const changePins = async (jointIds: string[], diameterMm: number) => {
    const asked = activeDocument;
    if (checkingPins.current) return;
    if (asked?.kind === 'assembly') {
      checkingPins.current = true;
      try {
        for (const revision of resizePins(asked, jointIds, diameterMm, assembling.library, assembling.rebuilt).revised.values()) {
          documents.announce(quantities.prose(`Checking that ${revision.after.name} can take a Ø${diameterMm} mm hole…`));
          let made: Awaited<ReturnType<typeof modeling.evaluate>>;
          try {
            made = await modeling.evaluate(kernelPart(revision.after));
          } catch (cause) {
            return documents.announce(`The pin size could not be checked because the geometry kernel is not running. ${cause instanceof Error ? cause.message : String(cause)} Nothing was changed.`);
          }
          const refused = holesRefused(revision, diameterMm, { solid: made.solid, failure: made.failure?.message ?? null }, assembling.rebuilt);
          if (refused) return documents.announce(quantities.prose(`${refused} Nothing was changed.`));
        }
      } catch (cause) {
        return documents.announce(cause instanceof Error ? cause.message : String(cause));
      } finally {
        checkingPins.current = false;
      }
      if (latestDocument.current !== asked) return documents.announce('The design changed while the pin size was being checked. Ask for it again.');
    }
    queueStandard('Change pin size', document => proposePinSize(document, jointIds, diameterMm, assembling.library, assembling.rebuilt));
  };
  const changeHole = (offer: FitOffer) => queueStandard('seat' in offer ? 'Change bearing seat' : 'Change hole size', document => proposeFit(document, offer));
  const sizeFasteners = () => queueStandard('Size fasteners', document => proposeFastenerSizing(document as AssemblyDocument, assembling.rebuilt, assembling.library));
  const design = activeDocument?.kind === 'assembly' ? activeDocument : null;
  /** Any design can be told what it has to meet, however it was started. */
  const recordRequirement = (requirement: Requirement) => {
    if (!design) return;
    const known = design.brief?.requirements.some(item => item.id === requirement.id);
    documents.apply(editDocument(design, draft => { draft.brief = withRequirement(draft.brief, requirement); }),
      known ? 'Change requirement' : 'Add requirement', `${requirement.label} ${known ? 'changed' : 'added'}. Undo takes it back.`);
    setTreeTabs(current => ({ ...current, [design.id]: 'requirements' }));
  };
  // Mounted only while open, like the design dialog, so it starts empty and focused.
  useEffect(() => {
    if (proposing) proposeDialog.current?.showModal();
  }, [proposing]);

  const propose = (recipe: RecipeId, request: string) => {
    documents.propose(recipe, request);
    proposeDialog.current?.close();
    reviewNext.current = true;
    setPreview(true);
    setQueueOpen(true);
  };
  // The one asked for, or what is still to review, and the document's own proposals before the charter's.
  const focusReview = (proposalId?: string) => {
    const asked = proposalId ? [...window.document.querySelectorAll<HTMLElement>('.precision-queue [data-proposal]')].find(card => card.dataset.proposal === proposalId) : undefined;
    if (asked) {
      asked.focus({ preventScroll: true });
      asked.scrollIntoView?.({ block: 'start' });
      return;
    }
    const next = window.document.querySelector<HTMLElement>('.precision-queue :is(.proposal.is-pending, [role="treeitem"][tabindex="0"]):not(.charter-queue *)')
      ?? window.document.querySelector<HTMLElement>('.precision-queue .proposal');
    next?.focus({ preventScroll: true });
    next?.scrollIntoView?.({ block: 'nearest' });
  };
  useEffect(() => {
    const next = reviewNext.current;
    if (!next) return;
    reviewNext.current = false;
    focusReview(typeof next === 'string' ? next : undefined);
  });

  const proposeTree = () => {
    documents.proposeTree();
    reviewNext.current = true;
    setQueueOpen(true);
  };

  const toggleExploded = () => {
    placement.cancel();
    assembling.stopMotion();
    if (wristOpen) setSide(null);
    scene.current?.setExploded(!exploded);
    setExploded(!exploded);
  };
  // Only while the open part still has a process; clearing it or undoing it closes the panel.
  const setupPart = side === 'process' && part?.manufacturing ? part : undefined;
  const closeSetup = () => { setSide(null); focusViewport(); };
  const openSetup = () => { setSide('process'); if (!roomForTree()) setTreeOpen(false); };
  // A bought part is not printed.
  const exported = side === 'print-file' && part?.body && !isStandardPart(part) ? part : undefined;
  const openPrintFile = () => { setSide('print-file'); if (!roomForTree()) setTreeOpen(false); };

  // The parts of your own on screen, once each, for the Checks panel and its count.
  const shownAssembly = assembling.assembly;
  const onScreen: CheckedPart[] = part ? isBought(part) ? [] : [{ part, instanceId: null }] : (shownAssembly?.instances ?? []).flatMap(instance => {
    const used = resolvePart(shownAssembly!, instance.reference);
    return isBought(used) ? [] : [{ part: used, instanceId: instance.id }];
  });
  const distinct = onScreen.filter((item, index) => onScreen.findIndex(other => other.part.versionId === item.part.versionId) === index);
  const checkable = distinct.filter(item => item.part.manufacturing);
  const machineProfiles = useMachineProfiles(sharedDirectory);
  const processChecks = useChecks(checkable.map(item => item.part), assembling.rebuilt, machineProfiles.own);
  const checksOpen = side === 'checks' && activeDocument !== undefined;
  // How the parts of the open assembly fit, worked out when asked and read against the assembly as it is.
  const fitKernel = { evaluateAssembly: modeling.evaluateAssembly };
  const fit = useFit(fitKernel, assembling.rebuilt);
  const fitAssembly = activeDocument?.kind === 'assembly' ? activeDocument : undefined;
  const fitState = fitAssembly ? fit.stateOf(fitAssembly) : undefined;
  const fitOpen = side === 'fit' && fitAssembly !== undefined;
  // How the cables stand against the solids, worked out while Wiring is open and read against the wiring as it is.
  const wireFit = useWireFit(fitKernel, assembling.rebuilt);
  const wireState = fitAssembly ? wireFit.stateOf(fitAssembly) : undefined;
  /** The crossing on show in the assembly, if any. */
  const [wireFocus, setWireFocus] = useState<string | null>(null);
  /** A point pinned on a part, to give a cable a way through it, and whether the next click pins one. */
  const [pin, setPin] = useState<{ docId: string; instanceId: string; at: Vec3; normal: Vec3 } | null>(null);
  const [pinning, setPinning] = useState(false);
  /** The finding on show in the assembly, if any. */
  const [fitFocus, setFitFocus] = useState<string | null>(null);
  /** How the open part, or a part about to be exported, was checked. */
  const checkedPart = part ? processChecks.get(part.versionId) : undefined;
  /** The profile the editor opens on, or the printer it is to add, while it is open. */
  const [editingProfile, setEditingProfile] = useState<{ id: string; add?: ProfileProcess } | null>(null);
  const showView = (next: StandardView) => scene.current?.setView(next);
  const emptyPart = part && !part.features.length && !sketching;
  // A part with a solid and nothing on screen would look like a failure.
  const allHidden = part?.body && !sketching && !building && !solids.length && !presentation.sketches.length && !presentation.planes.length;

  // What happened to the projects is said on the page that follows it.
  const { announcement } = projects;
  const announceArrival = useEffectEvent((text: string) => documents.announce(text));
  useEffect(() => {
    if (announcement) announceArrival(announcement.text);
  }, [announcement]);
  // A newly chosen folder is said again once its documents have opened, whose own message
  // replaces it. In the layout phase, so it is there as soon as the page is ready.
  const opened = storage !== 'opening';
  const announceFolder = useEffectEvent(() => {
    if (projects.arrival && projects.arrival === announcement) documents.announce(announcement.text);
  });
  useLayoutEffect(() => {
    if (opened) announceFolder();
  }, [opened]);

  const unsaved = new Set([...sessions].filter(([project, session]) => project !== id && unsavedIn(session)).map(([project]) => project));
  if (documents.tabs.some(atRisk)) unsaved.add(id);

  const closeStudy = () => { setSide(null); modeling.setStudying(null); focusViewport(); };
  const toggleDecisions = (instanceId: string | null) => {
    setDeciding(instanceId);
    setSide(current => current === 'decisions' && deciding === instanceId ? null : 'decisions');
    if (!roomForTree()) setTreeOpen(false);
  };
  const openOverlay = (next: NonNullable<typeof overlay>) => {
    overlayOpener.current = window.document.activeElement as HTMLElement | null;
    setOverlay(next);
  };
  const closeOverlay = () => setOverlay(null);
  /** The solve made of a study this session, else the one saved with it. */
  const solvedRun = (documentId: string, study: Study) => {
    const state = solver.states.get(solveKey(documentId, study.id));
    return state?.phase === 'solved' ? state : study.solvedResult;
  };
  const safetyFactor = requiredSafetyFactor(charter);
  // Every provider reads the open design; the answer is kept until something it reads changes.
  const checkStamp = activeDocument ? [
    ...[...distinct.map(item => item.part), ...activeDocument.kind === 'assembly' ? seatTrials(activeDocument, library.view) : []].map(item => assembling.rebuilt(item)?.revision ?? ''),
    ...studiesOf(activeDocument).map(study => {
      const studied = subjectOf(activeDocument, study.instanceId);
      return studied ? Object.keys(modeling.facesOf(studied.part).known)[0] : '';
    }),
    ...[...processChecks.values()].map(item => item.state === 'checked' ? `${item.findings.map(finding => finding.state).join('')}${item.size?.check?.status ?? ''}` : item.state),
    ...[...distinct.map(item => item.part), ...checkTrials].map(item => {
      const made = modeling.builds(item);
      return `${item.versionId} ${!made ? '' : 'unavailable' in made ? `unavailable ${made.unavailable}` : made.failure ?? 'built'}`;
    }),
  ].join() : '';
  const statedFor = useMemo(() => activeDocument ? statedNeeds(activeDocument, charter) : new Map<string, StatedNeed>(), [activeDocument, charter]);
  const layoutHidden = hidesArmLayout(person);
  const layoutOpen = side === 'layout' && assembling.assembly !== undefined && !sketching && !layoutHidden;
  // One command has the pointer: the layout gives way to a part in hand, a mate being picked and a range being set.
  const yielding = Boolean(carried || assembling.mating || (assembling.ranging && assembling.ranging.stops.length < 2));
  const drawing = useLayout({
    documents, shown: assembling.shown, preview: assembling.showChange, attempt: modeling.attempt, needs: statedFor, rebuilt: assembling.rebuilt,
    library: assembling.library, safetyFactor: safetyFactor.value, units: quantities, open: layoutOpen, interrupted: yielding || exploded || assembling.motion !== null,
    onSelect: () => modeling.select(null),
    onTool: () => { if (exploded) toggleExploded(); placement.cancel(); assembling.stopMotion(); assembling.cancelMate(); assembling.cancelRange(); },
  });
  /* The arm assist as the person wears it: every part of the standard's design on the standing body, from the first
   * sizes on. The standard's design is worked out for the document as it settles, as its panel does; the parts follow
   * the layout's points as they are now, the ones the body's arm is posed along. See docs/arm-assist-standard.md,
   * "Worn on the body". */
  const armDocument = useDeferredValue(forArm && wearer?.armFrame && armDoc?.kind === 'assembly' ? armDoc : null);
  const wornDesign = useMemo(() => {
    if (!armDocument) return null;
    try {
      return armDesignOf(armDocument, safetyFactor.value);
    } catch {
      // The standard's panel says why the design cannot be worked out; the person stands without it.
      return null;
    }
  }, [armDocument, safetyFactor.value]);

  /* The suit standard: one suit for the limbs the design names, each module by its own standard and the suit checked as
   * one thing, drawn worn on the standing simulated wearer. See docs/suit-standard.md. */
  const [suitStep, setSuitStep] = useState<SuitStepId>('limbs');
  const [suitCheck, setSuitCheck] = useState<TogetherId | null>(null);
  const [suitFacing, setSuitFacing] = useState<'front' | 'back'>('front');
  const [suitExported, setSuitExported] = useState<{ code: string; said: string } | null>(null);
  const suitDocument = suitShown ? activeDocument as AssemblyDocument : null;
  const suitInputs = useMemo(() => suitDocument ? suitInputsOf(suitDocument, safetyFactor.value) : null, [suitDocument, safetyFactor.value]);
  const suit = useSuitStandard(suitInputs);
  const suitMarks = suitOpen && suitStep === 'together';
  const [suitInUseAt, setSuitInUseAt] = useState<number | null>(null);
  const suitInUse = useSuitInUse(suitUsed ? suit.design : null, suitUsed ? suitInUseAt : null, prefersReducedMotion());
  // Arm poses can be newly allocated on each tick even with the same angles; avoid redrawing when only the clock changes.
  const usedArm = suitInUse ? JSON.stringify(suitInUse.arm) : null, usedLight = suitInUse?.light.colour, usedOff = suitInUse?.state.session.off, usedStop = suitInUse?.state.picked ?? null;
  const usedBody = suitInUse?.chair.frame, usedCords = suitInUse?.state.session.cords, changingPosture = Boolean(suitInUse?.changingPosture);
  // A check picked in one suit is not picked in another that has no such check: after the limbs change, or in another design.
  const suitPicked = suitCheck && suit.design?.checks.some(check => check.id === suitCheck && check.state !== 'not-part') ? suitCheck : null;
  const suitView = useMemo(() => suit.design ? {
    size: (({ heightMm, massKg }) => ({ heightMm, massKg }))(bodyFor(suit.design).wearer),
    suit: usedArm && usedLight && usedBody && usedCords ? suitInUseWorn(suit.design, unitsFor(system), {
      arm: JSON.parse(usedArm) as ArmPose, body: usedBody, cords: usedCords, light: usedLight, off: Boolean(usedOff), selected: usedStop, changingPosture,
    }) : suitWorn(suit.design, unitsFor(system), suitMarks, suitPicked),
    opacity: 1,
  } : null, [suit.design, suitMarks, suitPicked, system, usedArm, usedLight, usedOff, usedStop, usedBody, usedCords, changingPosture]);
  // The hip assist's own effect clears the wearer when its standard closes; the suit's is drawn after it, and leaves the
  // view alone when it is the hip standard that has just opened.
  const showSuit = useEffectEvent(() => { if (suitShown || !hipsOpen) scene.current?.setHips(suitView ?? (hipsOpen ? hipsView : null)); });
  useEffect(() => {
    showSuit();
  }, [suitView]);
  // Frame the chair and the entire rise once, so the camera neither cuts off the chair nor follows the wearer upward.
  const suitFramed = suit.design && `${suit.design.inputs.wearer} ${suitFacing} ${suitUsed}`;
  const frameSuit = useEffectEvent(() => {
    if (!suit.design) return;
    const { heightMm } = bodyFor(suit.design).wearer, k = heightMm / 1700, facing = suitFacing === 'front' ? 1 : -1;
    const box: { min: Vec3; max: Vec3 } = suitUsed ? { min: [-650 * k, -320 * k, 0], max: [470 * k, 320 * k, heightMm + 230 * k] }
      : { min: [-200 * k, -300 * k, 0], max: [200 * k, 300 * k, heightMm] };
    scene.current?.frameBox(box, [facing, suitUsed ? 1 : 0.25, 0.12]);
  });
  useEffect(() => {
    if (suitFramed) frameSuit();
  }, [suitFramed]);
  const openSuitStandard = () => {
    assembling.stopMotion();
    setSide('suit-standard');
    setSuitFacing('front');
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeSuitStandard = () => { setSide(null); focusViewport(); };
  const openSuitInUse = () => {
    assembling.stopMotion();
    setSide('suit-in-use');
    setSuitFacing('front');
    setSuitInUseAt(performance.now());
  };
  const suitChange = (label: string, said: string, work: (assembly: AssemblyDocument) => AssemblyDocument) => {
    if (activeDocument?.kind !== 'assembly') return;
    try {
      documents.apply(work(activeDocument), label, said);
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const exportSuit = async (design: SuitDesign) => {
    if (activeDocument?.kind !== 'assembly') return;
    try {
      const said = await saveFile(suitFileName(design), zip(suitFiles(design)), 'application/zip');
      setSuitExported({ code: design.code, said: said ? `${said}: the suit sheet, the parts list and the suit as data.` : 'Export cancelled.' });
      if (said) documents.announce(said);
    } catch (cause) {
      setSuitExported({ code: design.code, said: cause instanceof Error ? cause.message : String(cause) });
    }
  };
  const [suitStartId, setSuitStartId] = useState<string | null>(null);
  const beginSuitStandard = useEffectEvent(() => { setSuitStartId(null); setSuitStep('limbs'); setSuitCheck(null); openSuitStandard(); });
  useEffect(() => {
    if (suitStartId && activeDocument?.id === suitStartId) beginSuitStandard();
  }, [suitStartId, activeDocument?.id]);
  const wornInput = useMemo((): (EverydayInput & { drawn: boolean }) | null => {
    if (!wornDesign || !wearer?.armFrame || armDoc?.kind !== 'assembly' || simulating) return null;
    const ids = savedOf(armDoc).made?.ids;
    const drawn = ids && [ids.shoulder, ids.elbow, ids.hook].every(id => armDoc.layout?.points.some(point => point.id === id));
    // Before the arm is drawn in the design, the machine the standard would draw.
    const reference = measure.reference;
    return drawn ? { design: wornDesign, wearer, machine: armDoc, ids, reference, drawn } : { design: wornDesign, wearer, machine: wornDesign.machine, ids: wornDesign.ids, reference, drawn: false };
  }, [wornDesign, wearer, armDoc, simulating, measure.reference]);
  const wornParts = useMemo(() => {
    if (!wornInput) return null;
    const { design, wearer, machine, ids, drawn } = wornInput;
    return {
      parts: (skin: BodySkin) => wornArm({ machine, ids, design, wearer, surface: bodySurface(skin, wearer.posed) }).parts,
      // The layout mounts each motor on the joint it turns; worn, each is drawn at the back, at the drum it winds.
      motors: drawn ? [ids.elbowMotor, ids.shoulderMotor] : [],
    };
  }, [wornInput]);
  /* The everyday step's checks, worked out on the person wearing the design once the body is loaded, and the activities
   * played on them in the view from that step. Only the arm assist standard's panel and the activity bar it opens read
   * them, so they are worked out only while it is open. See docs/arm-assist-standard.md, "Out of the wearer's way". */
  const everyday = useEveryday(armOpen ? wornInput : null);
  const everydayReady = everyday?.status === 'ready' ? everyday.everyday : null;
  const [activitiesOpen, setActivitiesOpen] = useState(false);
  // The bar belongs to the design it was opened on; another document starts without it.
  useEffect(() => setActivitiesOpen(false), [activeDocument?.id]);
  const activities = useActivityPlay(everydayReady);
  const acting = activitiesOpen && armOpen && !layoutOpen && everydayReady && activities.play && activities.reading ? { everyday: everydayReady, play: activities.play, reading: activities.reading } : null;
  /* The arm assist in use, from the same step: the person standing, the arm held out, lifted, stopped and lowered as
   * the session has it, the light on the shoulder strap in its colour. It and the activities take turns at the view's left.
   * See docs/arm-assist-standard.md, "In use: faults, stop, repair and who may do what". */
  const [inUseAt, setInUseAt] = useState<number | null>(null);
  useEffect(() => setInUseAt(null), [activeDocument?.id]);
  const inUse = useInUse(everydayReady, wornDesign, inUseAt !== null && armOpen && !layoutOpen && !acting ? inUseAt : null);
  const inUseShown = inUse.open && everydayReady ? everydayReady : null;
  const inUseArm = inUse.arm, inUseFree = inUse.free, inUseLight = inUse.alert.colour, inUseOff = inUse.state.session.harnessOff;
  const inUsePose = useMemo(() => inUseShown ? standingPose(inUseShown.prep, inUseArm, inUseFree) : null, [inUseShown, inUseArm, inUseFree]);
  const overBar = Boolean(acting || inUsePose);
  const actingId = acting?.play.activity, actingShare = acting?.play.share, actingPrep = acting?.everyday.prep, actingReading = acting?.reading;
  const activityPose = useMemo(() => actingPrep && actingReading && actingShare !== undefined ? everydayPose(actingPrep, actingReading.activity, actingShare) : null,
    [actingPrep, actingReading, actingShare]);
  const activityNear = acting ? nearestAt(acting.reading, acting.play.share) : null;
  const wornSide = wearer?.side;
  // With the layout open its own names are over the person, so what is worn goes unnamed until it closes.
  const nearId = activityNear?.partId, nearGap = activityNear?.gapMm;
  const wornView = useMemo(() => activityPose ? { parts: () => activityPose.parts, named: false, follow: true, marked: nearId !== undefined && nearGap !== undefined ? { id: nearId, note: nearestNote(nearGap, quantities) } : null }
    // Taken off the trunk, the person still wears what is strapped on the arm. The freed cables hang loose from it and
    // go undrawn: their drawn runs end at drums that went with the frame.
    : inUsePose ? { parts: () => inUseOff ? inUsePose.parts.filter(part => carriedByTheArm(part.id)) : litParts(inUsePose.parts, inUseLight), named: true, follow: true }
      : wornParts && wornSide && { parts: wornParts.parts, named: !layoutOpen, from: personFrom(wornSide, 'front') }, [activityPose, nearId, nearGap, quantities, inUsePose, inUseLight, inUseOff, wornParts, wornSide, layoutOpen]);
  const showWorn = useEffectEvent(() => {
    const next = wornView || null;
    if (next === wornShown.current) return;
    wornShown.current = next;
    scene.current?.setWorn(next);
  });
  useEffect(() => {
    showWorn();
  }, [wornView]);
  useEffect(() => {
    showHand();
  }, [activityPose, inUsePose]);
  const showInUse = useEffectEvent(() => {
    const shown = canvas.current?.dataset;
    if (!shown) return;
    if (inUsePose) Object.assign(shown, { inUsePhase: inUse.phase, inUseShoulder: String(Math.round(inUseArm.flexionDeg)), inUseLight, inUseRole: inUse.state.role });
    else { delete shown.inUsePhase; delete shown.inUseShoulder; delete shown.inUseLight; delete shown.inUseRole; }
  });
  useEffect(() => {
    showInUse();
  }, [inUsePose, inUseLight, inUse.phase, inUse.state.role]);
  // Opened, the person is seen from in front and a little to the side of the worn arm, where the light on the shoulder
  // strap faces the eye and the arm held out and lowered is in sight.
  const lookAtInUse = useEffectEvent(() => {
    if (!inUseShown) return;
    scene.current?.frameBox(inUseBounds(inUseShown.prep), [0.9, inUseShown.prep.side === 'left' ? 0.45 : -0.45, 0.2]);
  });
  useEffect(() => {
    lookAtInUse();
  }, [inUseShown]);
  const showSurroundings = useEffectEvent(() => {
    const slabs = acting ? acting.reading.surroundings.slabs : null;
    if (slabs !== surroundingsShown.current) {
      surroundingsShown.current = slabs;
      scene.current?.setSurroundings(slabs);
    }
    const shown = canvas.current?.dataset;
    if (!shown) return;
    if (acting) Object.assign(shown, { activityShown: acting.reading.activity.id, activityShare: acting.play.share.toFixed(2) });
    else { delete shown.activityShown; delete shown.activityShare; }
  });
  useEffect(() => {
    showSurroundings();
  }, [actingId, actingShare]);
  // Each activity is looked at from where its motion is in sight (the doorway from in front, the bed from above, a hand
  // reaching behind the person from behind them), the person and what is round them framed whole.
  const lookAtActivity = useEffectEvent(() => {
    if (!acting) return;
    const side = acting.everyday.prep.side, out = side === 'left' ? 1 : -1, posture = acting.reading.activity.posture;
    const id = acting.reading.activity.id, behind = id === 'behind' || id === 'coat';
    const direction: [number, number, number] = id === 'doorway' ? personFrom(side, 'front') as [number, number, number]
      : posture === 'lying' ? [0.25, out, 0.9] : [behind ? -0.45 : 0.45, out, 0.25];
    scene.current?.frameBox(activityBounds(acting.everyday.prep, acting.reading), direction);
  });
  useEffect(() => {
    lookAtActivity();
  }, [actingId]);
  const worn = Boolean(wornParts);
  // While the worn picture is the one on show, the motors' own solids, which the document keeps at the joints inside
  // the person's arm, are left out of the view: each motor would otherwise be seen twice. They are back with the
  // layout open, where they are the ones moved.
  const stoodFor = wornParts && !layoutOpen ? wornParts.motors : [];
  const stoodKey = stoodFor.join();
  const leaveOut = useEffectEvent(() => {
    if (leftOut.current.join() === stoodKey) return;
    leftOut.current = stoodFor;
    showSolids();
    setExploded(false);
  });
  useEffect(() => {
    leaveOut();
  }, [stoodKey]);
  const turnPerson = (to: PersonSide) => {
    if (!wearer) return;
    scene.current?.lookAtWorn(personFrom(wearer.side, to));
    canvas.current?.focus({ preventScroll: true });
  };

  const layoutKey = JSON.stringify([drawing.view, layoutOpen, drawing.drawing, drawing.through, drawing.carried?.via ?? null]);
  const showLayout = useEffectEvent(() => {
    // Where the arm assist is drawn worn, the layout's lines and names are over it only while the layout is open.
    const view = sketching || exploded || layoutHidden || bodyShown || (worn && !layoutOpen) ? null : drawing.view, worked = layoutOpen && view !== null && !yielding && !drawing.carried;
    scene.current?.setLayout(view && yielding ? { ...view, preview: null } : view, { editable: worked, drawing: worked && drawing.drawing, through: drawing.through });
    scene.current?.setFloorPlacing(drawing.carried?.via === 'add' && !sketching && !yielding && !exploded);
  });
  useEffect(() => {
    showLayout();
  }, [layoutKey, sketching, exploded, yielding, layoutHidden, bodyShown, worn]);
  // Picking a part or a mate lets go of what was selected in the layout, so Delete takes the newer pick.
  const releaseLayout = useEffectEvent(() => drawing.select(null));
  useEffect(() => {
    if (modeling.selection) releaseLayout();
  }, [modeling.selection]);
  const openLayout = (tool?: LayoutTool) => {
    if (layoutHidden) return;
    setSide('layout');
    if (tool) drawing.chooseTool(tool);
    // On a small screen the two panels would cover each other.
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeLayout = () => { setSide(null); focusViewport(); };
  // Laying out a new machine starts with the link tool in hand, seen from the front, where up is up.
  const startLayout = useEffectEvent(() => {
    setLayoutId(null);
    openLayout('link');
    scene.current?.setView('front');
    // Room for a machine about a metre across, with the ground near the bottom.
    scene.current?.showArea([0, 0, 250], 700);
    focusViewport();
  });
  useEffect(() => {
    if (layoutId && activeDocument?.id === layoutId) startLayout();
  }, [layoutId, activeDocument?.id]);
  // A design started from a starter shows its drawing whole, beside the plan waiting for review.
  const showStarted = useEffectEvent((templateId: string) => {
    setStartedWith(null);
    const frame = assembling.shown && starterFrame(assembling.shown, templateId);
    if (frame) { scene.current?.setView('front'); scene.current?.showArea(frame.center, frame.heightMm); }
    focusViewport();
  });
  useEffect(() => {
    if (startedWith && activeDocument?.id === startedWith.documentId) showStarted(startedWith.templateId);
  }, [startedWith, activeDocument?.id]);
  // A budget in a currency other than US dollars needs a rate, which the user enters in the Checks panel.
  const statedBudget = useMemo(() => {
    const need = statedFor.get('budget'), currency = need?.unit?.trim().toUpperCase();
    return need && currency && currency !== 'USD' && /^[A-Z]{3}$/.test(currency) ? { currency, amount: Number(need.value) } : null;
  }, [statedFor]);
  const fitStamp = fitState ? `${fitState.current}|${fitState.run?.fingerprint ?? ''}|${fitState.run?.findings.length ?? ''}|${fitState.running}|${fitState.error ?? ''}` : '';
  const wireStamp = wireState ? `${wireState.current}|${wireState.run?.fingerprint ?? ''}|${wireState.running}|${wireState.error ?? ''}` : '';
  const checkReport = useMemo(() => activeDocument ? runChecks({
    document: activeDocument, units: quantities, library: library.view, rebuilt: assembling.rebuilt, builds: modeling.builds, safetyFactor,
    stated: statedFor, facesOf: modeling.facesOf, parts: distinct, partChecks: processChecks,
    unchosen: distinct.filter(item => !item.part.manufacturing && item.part.body).length,
    solvedRun: study => solvedRun(activeDocument.id, study), fit: fitState, wires: wireState, budgetRate: charter?.budgetRate ?? null,
  }) : null,
  // checkStamp stands for the kernel's solids, the studies' faces and the process rules.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [activeDocument, charter, statedFor, system, library.view, safetyFactor.value, solver.states, checkStamp, fitStamp, wireStamp]);
  const shownChecks = useMemo(() => checkReport && person && !allChecks ? narrowChecks(checkReport, person.regions) : checkReport, [checkReport, person, allChecks]);
  const trialsWanted = checkReport?.checks.flatMap(entry => entry.trials ?? []) ?? [];
  const trialsKey = trialsWanted.map(part => part.versionId).join();
  useEffect(() => setCheckTrials(trialsWanted), [trialsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- a trial is named for what is in it.
  const componentChecks = useMemo(() => checkReport ? markedComponents(checkReport) : new Map<string, CheckMarkData>(), [checkReport]);
  // A node stands for the components placed for it; it is marked as the worst of them.
  const nodeChecks = new Map(treeParts.flatMap(({ entry, model }) => {
    const found = model.instances.flatMap(instance => componentChecks.get(instance.id) ?? []);
    if (!found.length) return [];
    return [[entry.node.id, { state: found.some(mark => mark.state === 'fail') ? 'fail' as const : 'out-of-date' as const, titles: found.flatMap(mark => mark.titles) }] as const];
  }));
  const projectWide = () => projectDocuments(documents.savedDocuments.map(item => item.file.document), documents.tabs.map(tab => tab.file.document));
  const isWorn = wornIn(projectWide());
  // A part is exported before anyone may know it fits: say what is unchecked or failing, about it and the assemblies that use it.
  const printNotes = exported ? [
    ...assemblyNotes(projectWide().flatMap(item => item.kind === 'assembly' && item.instances.some(instance => instance.reference.documentId === exported.id)
      ? [{ name: item.name, standing: fitStanding(item, fit.runs.get(item.id)) }] : [])),
    ...exportNotes(checkReport),
  ] : [];
  const fitEntries = checkReport?.checks.filter(entry => entry.id.startsWith('fit:')) ?? [];
  const wireEntries = checkReport?.checks.filter(entry => entry.id.startsWith('wires:') || entry.id.startsWith('wire-heat:')) ?? [];
  // Looked at while Wiring is open, so the cables are never left unchecked against a part that is in their way. It
  // asks again when the wiring or a part changes, and when a solid that was still being built has arrived.
  const wireSolids = useRef('');
  const checkWiresNow = useEffectEvent(() => {
    if (!fitAssembly || !wireState || wireState.running || wireState.error) return;
    const found = wireState.run;
    const settled = found && found.fingerprint === wireState.current && (!found.holesSkipped.length || wireSolids.current === solidKey);
    if (settled) return;
    wireSolids.current = solidKey;
    void wireFit.check(fitAssembly);
  });
  const wiredRuns = runs.length;
  useEffect(() => {
    if (wiringOpen && wiredRuns) checkWiresNow();
  }, [wiringOpen, wiredRuns, wireState?.current, wireState?.running, solidKey]);
  /** Open the fit panel, with one finding on show: marked in the assembly and brought into view. */
  const openFit = (findingId: string | null = null) => {
    setSide('fit');
    if (!roomForTree()) setTreeOpen(false);
    setFitFocus(findingId);
    const finding = findingId ? fitState?.run?.findings.find(item => item.id === findingId) : undefined;
    if (!finding) return;
    const reach = finding.kind === 'overlap' ? 0 : Math.max(...finding.diametersMm) / 2 + 3;
    const [x, y, z] = finding.kind === 'overlap' ? [0, 0, 0] : finding.at;
    scene.current?.frameRegion(finding.kind === 'overlap' ? finding.bounds : [[x - reach, y - reach, z - reach], [x + reach, y + reach, z + reach]]);
  };
  const closeFit = () => { setSide(null); setFitFocus(null); focusViewport(); };
  /** Open Wiring on one cable, with the place it meets a part on show: marked in the assembly and brought into view. */
  const openWire = (runKeyToShow: string | null, crossingId: string | null) => {
    setSide('wiring');
    if (!roomForTree()) setTreeOpen(false);
    setRunKey(runKeyToShow);
    setWireFocus(crossingId);
    const crossing = crossingId ? wireState?.run?.runs.flatMap(item => item.crossings).find(item => item.id === crossingId) : undefined;
    if (!crossing) return;
    const [x, y, z] = crossing.kind === 'blocked' ? crossing.entryMm : crossing.atMm;
    const reach = crossing.kind === 'blocked' ? 0 : crossing.opening.diameterMm / 2 + 3;
    scene.current?.frameRegion(crossing.kind === 'blocked' ? crossing.region.bounds : [[x - reach, y - reach, z - reach], [x + reach, y + reach, z + reach]]);
  };
  /** The fit marked in the assembly: what is wrong, only while the panel is open and the result still stands. */
  const run = fitState?.run;
  // While Wiring is open the same marks show the material a cable goes through.
  const wireRun = wiringOpen && wireState && wireState.run?.fingerprint === wireState.current ? wireState.run : undefined;
  // A pin belongs to the assembly it was made in, and to the time Wiring is open.
  const pinned = wiringOpen && pin && pin.docId === wired.id ? pin : null;
  const pinnedAt = pinned?.at.join(',');
  const pinNow = useEffectEvent(() => {
    scene.current?.setPinning(wiringOpen && pinning);
    scene.current?.setPin(pinned && { at: pinned.at, normal: pinned.normal });
  });
  useEffect(() => {
    pinNow();
  }, [wiringOpen, pinning, pinnedAt, solidKey]);
  /** The open assembly as the review of an opening for a cable last saw it, so a change made while it was prepared is not overwritten. */
  const latestDocument = useRef(activeDocument);
  useEffect(() => {
    latestDocument.current = activeDocument;
  });
  /** Put a hole or groove for a cable in the review queue. Throws what stops it. */
  const proposeOpening = async (crossingId: string, kind: 'hole' | 'groove') => {
    if (!wired || !wireRun) throw Error('The cables have not been checked against the parts since the wiring last changed.');
    const place = crossingIn(wireRun, crossingId);
    // How warm the wires are, from the currents entered, asks the opening for more room in a part that cannot take the heat.
    const allowance = place ? heatAllowance(wired, place.runKey, place.crossing.instanceId, quantities) : undefined;
    const next = await proposePassage(wired, wireRun, crossingId, kind, { evaluate: part => modeling.evaluate(part), wires: { kernel: fitKernel, rebuilt: assembling.rebuilt } }, allowance);
    if (latestDocument.current !== wired) throw Error('The assembly changed while this was being prepared. Pin the point again.');
    documents.apply(next, 'Review an opening for a cable', '1 proposal added. Nothing is applied until you accept.');
    reviewNext.current = true;
    setPreview(true);
    setQueueOpen(true);
  };
  const fitView = useMemo((): FitView | null => {
    if (wireRun) {
      const blocked = wireRun.runs.flatMap(item => item.crossings).filter(crossing => crossing.kind === 'blocked');
      return blocked.length ? { overlaps: blocked.map(crossing => ({ id: crossing.id, ...crossing.region })), holes: [], focus: wireFocus } : null;
    }
    return !fitOpen || !run?.findings.length || run.fingerprint !== fitState?.current ? null : {
      overlaps: run.findings.flatMap(finding => finding.kind === 'overlap' ? [{ id: finding.id, ...finding.mesh }] : []),
      holes: run.findings.flatMap(finding => finding.kind === 'holes' ? [{ id: finding.id, at: finding.at, axis: finding.axis, radiusMm: Math.max(...finding.diametersMm) / 2 }] : []),
      focus: fitFocus,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the result and what it was of decide it.
  }, [fitOpen, run, fitState?.current, fitFocus, wireRun, wireFocus]);
  const fitDrawn = useRef(false);
  const showFit = useEffectEvent(() => {
    // Nothing is drawn, or cleared, until there is a fit to draw.
    if (!fitView && !fitDrawn.current) return;
    fitDrawn.current = fitView !== null;
    scene.current?.setFit(fitView);
  });
  const fitViewKey = !fitView ? 'off' : wireRun ? `wires|${wireRun.fingerprint}|${wireFocus ?? ''}` : `${run!.fingerprint}|${fitFocus ?? ''}`;
  useEffect(() => {
    showFit();
  }, [fitViewKey, solidKey]);
  /** Take the user to what a check is about. */
  const showFace = (subject: CheckedPart, element: string) => modeling.select({ kind: 'solid', id: subject.instanceId ?? subject.part.body!.id, element });
  const showCheck = (target: ShowTarget) => {
    switch (target.kind) {
      case 'component': modeling.select({ kind: 'solid', id: target.instanceId }); break;
      case 'face': {
        const subject = distinct.find(item => item.part.id === target.partId && item.instanceId === target.instanceId);
        if (subject) showFace(subject, target.faceKey);
        break;
      }
      case 'study':
        if (target.instanceId) modeling.select({ kind: 'solid', id: target.instanceId });
        modeling.setStudying({ instanceId: target.instanceId });
        break;
      case 'ratings':
        openParts('check');
        break;
      case 'library':
        setPartsAsk(last => ({ category: target.category, request: (last?.request ?? 0) + 1 }));
        openParts('library');
        break;
      case 'motor':
      case 'driver':
        modeling.select({ kind: 'solid', id: target.instanceId });
        openParts('check');
        break;
      case 'setup': {
        const subject = distinct.find(item => item.part.id === target.partId && item.instanceId === target.instanceId);
        if (!subject) break;
        if (subject.instanceId) void documents.openPart(subject.part);
        else openSetup();
        break;
      }
      case 'design':
        setDock('model');
        setTreeOpen(true);
        break;
      case 'fit':
        openFit(target.findingId);
        break;
      case 'wire':
        openWire(target.runKey, target.crossingId);
        break;
      case 'layout':
        openLayout('select');
        drawing.select(target.itemId);
        break;
    }
  };
  /** Put fabrication recommendations in the part's own queue, opening the part if need be. */
  const recommendFabrication = (target: PartDocument) => {
    const all = projectWide();
    const latest = all.find((item): item is PartDocument => item.id === target.id && item.kind === 'part') ?? target;
    try {
      const { document, count, problem } = proposeFabrication(latest, all, new Date().toISOString());
      if (problem) { documents.announce(problem); return; }
      documents.change(latest, document, 'Recommend fabrication', count
        ? `${count} fabrication ${count === 1 ? 'proposal' : 'proposals'} for ${latest.name}. Nothing is applied until you accept.`
        : `Nothing new to recommend for ${latest.name}: what is decided still stands.`);
      closeOverlay();
      if (!count) return;
      reviewNext.current = true;
      setPreview(true);
      setQueueOpen(true);
      if (!roomForTree()) setTreeOpen(false);
    } catch (cause) {
      documents.announce(cause instanceof Error ? cause.message : String(cause));
    }
  };
  // A part the user has already said they will 3D print gets that process when it is opened,
  // as a step of its own that Undo takes back. Nothing else sets a process by itself.
  const openPartNow = activeDocument?.kind === 'part' ? activeDocument : null;
  const chosen = openPartNow && takesChoice(openPartNow) ? chosenFor(openPartNow, charter, projectWide()) : null;
  const applied = useRef(new Set<string>());
  const applyChosen = useEffectEvent(() => {
    if (!openPartNow || !chosen || applied.current.has(openPartNow.id)) return;
    applied.current.add(openPartNow.id);
    documents.apply(withChoice(openPartNow, chosen), 'Use your 3D printing choice',
      `${openPartNow.name} is set to ${processes[chosen.process].name}, your choice from ${chosen.from}.`);
  });
  const chosenKey = chosen && !sketching && !documents.busy ? `${openPartNow!.id}:${chosen.process}` : null;
  useEffect(() => { if (chosenKey) applyChosen(); }, [chosenKey]);
  // Focus goes back once the workspace can take it again.
  useEffect(() => {
    if (covered || !overlayOpener.current) return;
    // Unless what closed the view has already sent focus on to the review queue.
    if (overlayOpener.current.isConnected && !window.document.activeElement?.closest('.precision-queue')) overlayOpener.current.focus();
    overlayOpener.current = null;
  }, [covered]);
  const commands = workspaceCommands({
    documents, modeling, projects, sceneError: error !== '', treeOpen, referencesOpen, partsOpen, exploded, motorsWorn: stoodFor.length > 0, studyOpen, wiringOpen,
    layoutOpen, layoutHidden, noMotors: hasNoMotors(person), onToggleLayout: () => layoutOpen ? closeLayout() : openLayout(), layoutTool: layoutOpen ? drawing.tool : null,
    onDrawLayout: tool => openLayout(tool), layoutSelection: layoutOpen && Boolean(drawing.selected), onDeleteLayout: drawing.remove,
    decisionsOpen, onToggleDecisions: toggleDecisions, onReport: () => openOverlay('report'), onFabrication: () => openOverlay('fabrication'), onDrawing: () => {
      if (!modeling.part) return;
      // The bar over the drawing announces only what happens while it is open.
      documents.announce('');
      openOverlay({ drawing: modeling.part.id });
    },
    fitOpen, onToggleFit: () => {
      // What was last found stands only while nothing has changed since; asking again, with it open, works it out again.
      const stands = fitState?.run !== undefined && fitState.run.fingerprint === fitState.current;
      if (fitOpen && stands) { closeFit(); return; }
      if (!fitOpen) openFit();
      if (fitAssembly && !stands && !fitState?.running) void fit.check(fitAssembly);
    },
    checksOpen, toFix: checkReport?.toFix ?? 0, onToggleChecks: () => {
      setSide(checksOpen ? null : 'checks');
      if (!roomForTree()) setTreeOpen(false);
    },
    analysesOpen: analyzed !== null, onToggleAnalyses: () => {
      setSide(analyzed ? null : 'analyses');
      // On a small screen the two panels would cover each other.
      if (!analyzed && !roomForTree()) setTreeOpen(false);
    },
    onSourcing: () => openOverlay('sourcing'),
    onCarLab: () => setLab(now => ({ shown: true, rail: now?.rail ?? true, run: now?.run ?? 0 })),
    carLab: lab && labShown ? {
      rail: lab.rail,
      onRail: () => setLab(now => now && { ...now, rail: !now.rail }),
      onRestart: () => setLab(now => now && { ...now, run: now.run + 1 }),
      onDownload: extension => void labHandle.current?.download(extension),
      onDecisions: () => labHandle.current?.decisions(),
    } : null,
    onToggleParts: () => partsOpen ? closeParts() : openParts(), onProposeFasteners: proposeFasteners, onSizeFasteners: sizeFasteners,
    onToggleWiring: () => {
      setSide(wiringOpen ? null : 'wiring');
      // On a small screen the two panels would cover each other.
      if (!wiringOpen && !roomForTree()) setTreeOpen(false);
    },
    onToggleReferences: () => referencesOpen ? closeReferences() : openReferences({ ...referencesView, focus: 'search' }),
    onOpen: () => openDialog.current?.showModal(), onNewDesign: () => setDesigning(true), onHelp: () => help.current?.showModal(),
    onDownload: download, wristOpen, onToggleWrist: () => wristOpen ? closeWrist() : openWrist(), measureOpen, onToggleMeasure: () => measureOpen ? closeMeasure() : openMeasure(),
    standardOpen, onToggleStandard: forHand && activeDocument?.kind === 'assembly' ? () => standardOpen ? closeStandard() : openStandard() : null,
    armStandardOpen: armOpen, onToggleArmStandard: forArm && activeDocument?.kind === 'assembly' ? () => armOpen ? closeArmStandard() : openArmStandard() : null,
    suitStandardOpen: suitOpen, onToggleSuitStandard: forSuit ? () => suitOpen ? closeSuitStandard() : openSuitStandard() : null,
    suitInUseOpen: suitUsed, onToggleSuitInUse: forSuit ? () => suitUsed ? closeSuitStandard() : openSuitInUse() : null,
    hipsStandardOpen: hipsOpen, onToggleHipsStandard: forHips && activeDocument?.kind === 'assembly' ? () => hipsOpen ? closeHipsStandard() : openHipsStandard() : null,
    onInsert: () => insertDialog.current?.showModal(),
    onOpenPart: openable && (() => void documents.openPart(openable)), openPartReason: bought ? nothingToModel : undefined,
    onToggleTree: () => setTreeOpen(open => !open), onToggleExploded: toggleExploded,
    onFit: () => scene.current?.fit(), onView: showView, hasContent,
    canMove: Boolean(assembling.assembly && movingJoints(assembling.assembly).length), onToggleMotion: toggleMotion,
    onPropose: () => setProposing(true), onProposeTree: proposeTree, onToggleProposals: () => setSide(current => current === 'proposals' ? null : 'proposals'), proposalsOpen: queueOpen, waiting,
  });
  const explain = documents.announce;
  const bar = { commands, singleKeys, onExplain: explain };
  const chooseSystem = (next: UnitSystem) => { if (id) void projects.changeUnitSystem(id, next); };

  const chooseSingleKeys = (on: boolean) => {
    setSingleKeys(on);
    try { window.localStorage.setItem(SINGLE_KEYS, on ? 'on' : 'off'); } catch { /* kept for this visit */ }
  };

  const chooseToolLabels = (on: boolean) => {
    setToolLabels(on);
    try { window.localStorage.setItem(TOOL_LABELS, on ? 'on' : 'off'); } catch { /* kept for this visit */ }
  };

  /** Escape backs out one thing at a time, and never throws away drawn geometry. */
  const escape = () => {
    if (modeling.connector.draft) { modeling.connector.close(); focusViewport(); }
    else if (assembling.motion) stopMotion();
    else if (wristOpen) closeWrist();
    else if (modeling.holeEdge) modeling.editor.measureFrom(null);
    else if (modeling.editor.draft) { modeling.closeFeature(); focusViewport(); }
    else if (assembling.ranging) { assembling.cancelRange(); focusViewport(); }
    else if (assembling.joined) { assembling.closeJoin(); focusViewport(); }
    else if (assembling.mating) { assembling.cancelMate(); focusViewport(); }
    else if (modeling.panel) { modeling.openPanel(null); focusViewport(); }
    else if (layoutOpen && drawing.escape()) focusViewport();
    else if (sketching) modeling.escape();
    else if (modeling.selection) modeling.select(null);
    else if (nodeId) { setNodeId(null); focusViewport(); }
  };
  const saveLatest = useEffectEvent(() => {
    const { save } = commands;
    if (save.reason) explain(save.reason);
    else save.run();
  });
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || window.document.querySelector('dialog[open]')) return;
    // The car lab's tab has no keys of the design's; Escape still leaves a field being typed in.
    if (labShown && !covered) {
      if (event.key === 'Escape' && isTextEntry(event.target as HTMLElement)) (event.target as HTMLElement).blur();
      return;
    }
    // A view over the workspace has its own keys.
    if (covered) {
      const typing = isTextEntry(event.target as HTMLElement);
      if (event.key === 'Escape') {
        // A first Escape keeps what is being typed by leaving the field.
        if (typing) (event.target as HTMLElement).blur();
        else closeOverlay();
        return;
      }
      // A drawing is edited, so it can still be saved and its edits undone.
      const command = drawn && !typing && [commands.undo, commands.redo, commands.save].find(item => item.shortcuts?.some(shortcut => matchesShortcut(event, shortcut)));
      if (!command) return;
      event.preventDefault();
      if (command.reason) explain(command.reason);
      else command.run();
      return;
    }
    if (event.key === 'Escape') { escape(); return; }
    const target = event.target as HTMLElement;
    if (event.key === 'Enter' && layoutOpen && drawing.via.length && (target === canvas.current || target === window.document.body)) {
      event.preventDefault();
      if (drawing.via.length > 1) drawing.finishCable();
      else explain('A cable runs between at least two points.');
      return;
    }
    // With a shape under way, a number typed over the drawing is its size, not a view.
    if (modeling.canType && /^[0-9.]$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey && (target === canvas.current || target === window.document.body)) {
      event.preventDefault();
      modeling.setEntry(event.key);
      return;
    }
    const applies = (shortcut: Shortcut) => {
      if (!matchesShortcut(event, shortcut)) return false;
      if (shortcut.viewport && target !== canvas.current && target !== window.document.body) return false;
      // A field being typed into keeps its own undo.
      if (shortcut.mod) return !['z', 'y'].includes(shortcut.key) || !isTextEntry(target) || target.dataset.appUndo !== undefined;
      return singleKeys && !event.repeat && !isTextEntry(target) && !(target instanceof HTMLSelectElement);
    };
    const matches = (Object.values(commands) as Command[]).filter(command => command.shortcuts?.some(applies));
    if (!matches.length) return;
    event.preventDefault(); // never the browser's "save page" or "open file"
    if (matches[0] === commands.save) {
      // Commit a name still being typed before saving it.
      if (window.document.activeElement instanceof HTMLInputElement || window.document.activeElement instanceof HTMLTextAreaElement) window.document.activeElement.blur();
      setTimeout(() => saveLatest(), 0);
      return;
    }
    const ready = matches.find(command => !command.reason);
    if (ready) ready.run();
    else explain(matches[0].reason as string);
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  // The filter outlives a document, but its bar is hidden until there is something to pick.
  const picks = { body: 'a solid', face: 'a face', edge: 'an edge' }[solids.length ? modeling.filter : 'body'];
  const instructions = error ? '3D view unavailable'
    : carried?.via === 'drag' ? 'Drop to place · Point at a face or hole to mate · Alt places without mating'
    : carried ? 'Click to place · Point at a face or hole to mate · Alt places without mating · X, Y, Z turn · Arrows nudge · Escape puts it at the origin'
    : presentation.mode === 'draw' && modeling.defining.open ? (modeling.defining.suggestions.length ? 'Keep, type or skip each suggested value · Drag blue geometry to move it · Escape closes Fully define' : 'Escape closes Fully define')
    : presentation.mode === 'pick-plane' ? modeling.choosingFace ? 'Click a datum plane or a flat face of the solid · Drag to orbit' : 'Click a datum plane, or use XY, XZ or YZ · Drag to orbit'
      : presentation.mode === 'draw'
        ? modeling.tool === 'select' ? 'Click geometry to select it · Drag blue geometry to move it · Escape steps back · Drag the background to orbit'
          : modeling.tool === 'dimension' ? 'Click geometry, then where its value goes · Escape steps back · Drag to orbit'
            : `Click or drag to draw${modeling.canType ? ' · Type a size for an exact one' : ''} · Escape steps back · Alt-drag to orbit · Scroll to zoom`
        : picking === 'face' ? `${modeling.connector.draft || !modeling.editor.draft ? 'Click a flat face to place the connector' : clickHint(modeling.editor.draft)} · Drag to orbit`
          : picking === 'face-or-edge' ? `Click a face to move the ${modeling.editor.draft?.kind === 'bearing-seat' ? 'seat' : 'hole'}, or an edge to dimension it from · Drag to orbit`
          : picking === 'edge' ? `${modeling.editor.draft ? clickHint(modeling.editor.draft) : 'Click edges to add or remove them'} · Drag to orbit`
            : assembling.matePick !== undefined
              ? `${assembling.matePick ? 'Now click a face, hole or edge on the part it joins to' : 'Click a face, hole or edge on the part that moves'} · Escape cancels · Drag to orbit`
              : assembling.ranging && assembling.ranging.stops.length < 2 ? `Drag ${assembling.ranging.partName} to an end stop · Escape cancels · Drag the background to orbit`
              : worn && layoutOpen ? 'Drag a point of the layout to move it: what the person wears follows when you let go · Drag the background to orbit'
              : worn ? 'The arm assist as the person wears it: names mark the parts facing you · Turn the person to see their back · Drag to orbit · Scroll to zoom'
              : suitUsed ? 'The suit in use on the simulated wearer · nothing is saved · Drag to orbit · Scroll to zoom'
              : assembling.shown?.instances.length && !bodyShown ? 'Drag a part to move it, or drop it onto another to join them · Alt-drag moves without joining · Right-click a part to anchor it · Drag the background to orbit'
                : `Drag to orbit · Shift-drag to pan · Scroll to zoom · Click ${picks} to select`;

  return <UnitsProvider system={system}><div className={toolLabels ? 'precision-app shows-tool-labels' : 'precision-app'} data-mode={sketching ? 'sketch' : 'model'} inert={covered} onFocus={event => { focused.current = event.target; }}>
    <header className="precision-header">
      <div className="precision-brand">
        <span className="brand-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>3D workspace</span></h1>
      </div>
      <div className="header-project">
        <ProjectSwitcher projects={projects} unsaved={unsaved} focusOnMount={switched} onExplain={explain}
          blocked={(sketching && 'Finish or cancel the sketch before switching projects.') || (documents.busy && 'Working…') || (storage === 'opening' && 'Saved documents are still opening.')} />
        <ProjectCharter projects={projects} onReview={reviewCharter} />
      </div>
      {/* The whole project's, not the open document's, so it sits apart from the ribbon. */}
      <div className="header-lookup">
        <CommandButton command={commands.fabrication} size="medium" singleKeys={singleKeys} onExplain={explain} />
      </div>
      <nav className="header-actions" aria-label="Workspace">
        <CommandButton command={commands.help} size="medium" singleKeys={singleKeys} onExplain={explain} />
        <a href={plantHref(window.location)}>Plant simulation</a>
        <a href={cockpitHref(window.location)}>Classic cockpit</a>
      </nav>
    </header>

    <Ribbon {...bar} modeling={modeling} lab={labShown} />

    {/* One row of the page. The question sits in the flow, under the tabs, so it never covers the model or its controls. */}
    <div className="precision-tabs-area">
      <DocumentTabs documents={documents} locked={sketching} onClose={closeDocument} lab={lab && {
        shown: labShown,
        onShow: () => setLab(now => now && { ...now, shown: true }),
        onHide: () => setLab(now => now && { ...now, shown: false }),
        onClose: () => setLab(null),
      }} />
      {documents.recovery && <RecoveryNotice {...documents.recovery} onRestore={documents.restoreRecovery} onDiscard={documents.discardRecovery} />}
      {activeDocument && isWorn(activeDocument) && <p className="worn-strip" role="note" aria-label="Before anyone wears this">{WORN_NOTE}</p>}
    </div>

    <main className={`precision-stage${treeOpen ? ' has-dock' : ''}${queueOpen || studyOpen || decisionsOpen || useOpen || analyzed || setupPart || exported || checksOpen || fitOpen || layoutOpen ? ' has-queue' : ''}${referencesOpen ? ' has-references' : ''}${partsOpen ? ' has-parts' : ''}${wiringOpen ? ' has-queue has-wiring' : ''}${wristOpen ? ' has-queue' : ''}${personOpen ? ' has-queue has-person' : ''}${measureOpen ? ' has-queue has-measure' : ''}${standardOpen || armOpen || hipsOpen || suitOpen ? ' has-queue has-standard' : ''}${labShown ? ' is-behind-lab' : ''}`} aria-label="3D workspace">
      {treeOpen && <aside className="precision-dock" aria-label="Model">
        {!sketching && <div className="dock-views" role="group" aria-label="Browse">
          <button type="button" aria-pressed={dock === 'model'} onClick={() => setDock('model')}>Model</button>
          <button type="button" aria-pressed={dock === 'project'} onClick={() => setDock('project')}>Files</button>
        </div>}
        {sketching ? <SketchBrowser modeling={modeling} /> : dock === 'project' ? <ProjectBrowser library={library} documents={documents}
          project={projects.active} locked={sketching} exportBlocked={unsaved.has(id) && 'Save your documents before exporting.'}
          onExport={() => void projects.exportBundle(projects.active!, downloadBundle)} onImport={file => void projects.importBundle(file)}
          onReview={reviewUpdates} onDragPart={dragPart} /> : <>
          <DocumentCard documents={documents} home={backToDesign} rebuilt={assembling.rebuilt} size={checkedPart?.state === 'checked' ? checkedPart.size : null} setupOpen={Boolean(setupPart)} onProcessSetup={() => setupPart ? closeSetup() : openSetup()}
            printOpen={Boolean(exported)} onPrintFile={() => exported ? closeSetup() : openPrintFile()}
            onRecommend={sketching ? undefined : recommendFabrication}
            awaitingAnalysis={openPartNow !== null && awaitsAnalysis(openPartNow, projectWide())}
            partRollup={activeDocument?.kind === 'part'
              ? <button type="button" className="document-print" aria-expanded={useOpen} onClick={() => setSide(current => current === 'use' ? null : 'use')}>How the design uses this part</button> : undefined} />
          <DesignTree modeling={modeling} loading={storage === 'opening'} busy={documents.busy} nodeId={node?.node.id ?? null} treeParts={treeParts} progress={progress} solved={solvedParts} checks={componentChecks} nodeChecks={nodeChecks}
            tab={treeTabs[activeId] ?? 'tree'} onTab={tab => setTreeTabs(current => ({ ...current, [activeId]: tab }))}
            onSelectNode={id => { assembling.cancelMate(); modeling.select(null); setNodeId(id); }}
            onOpenNode={id => {
              const found = treeParts.find(item => item.entry.node.id === id);
              if (found) openNodePart(found.model);
            }}
            requirements={design?.brief ? <RequirementList key={design.id} brief={design.brief} references={{
              links: requirementId => linksFor(design, requirementId),
              onAdd: requirement => openReferences({ view: 'index', requirementId: requirement.id, focus: 'search' }),
              onOpen: link => openReferences({ view: 'design', requirementId: link.requirementId, focus: { linkId: link.id } }),
            }} onRecord={recordRequirement} /> : null}
            summary={<>
              {assembling.shown && assembling.shown.instances.length > 0 && <AssemblySummary assembling={assembling} units={units} building={building}
                showMotionLabels={showGlyphs} onShowMotionLabels={setShowGlyphs} />}
              {design && !design.brief && <div key={design.id} className="intent-requirements is-first"><AddRequirement onRecord={recordRequirement} /></div>}
            </>} />
        </>}
      </aside>}
      <div className={`precision-viewport${receiving ? ' is-receiving' : ''}`} onDragEnter={dragOver} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}>
        <canvas
          ref={canvas}
          className="precision-canvas"
          tabIndex={error ? -1 : 0}
          role="application"
          aria-label="3D viewport"
          aria-describedby="viewport-instructions viewport-keys"
          data-selected-id={selected?.id ?? ''}
          data-selected-element={modeling.element?.key ?? ''}
        />
        <span id="viewport-keys" className="sr-only">Arrows pan, Shift and arrows orbit, plus and minus zoom, left and right bracket step through what can be selected, Escape clears.</span>
        {orientation && !error && <ViewCube orientation={orientation} onView={showView} />}
        {/* While an activity plays or the arm assist is in use, it chooses where the person is seen from, and its bar takes
          * the view's left, where the chips about the person would be half covered. */}
        {worn && !error && !overBar && <WornBar onTurn={turnPerson} />}
        {!error && acting && <ActivityBar everyday={acting.everyday} play={acting.play} units={quantities} reducedMotion={prefersReducedMotion()}
          onChoose={id => activities.choose(id, !prefersReducedMotion())} onPlay={activities.setPlaying} onSeek={activities.seek}
          onClose={() => { setActivitiesOpen(false); focusViewport(); }} />}
        {!error && inUsePose && inUseShown && wornDesign && <InUseBar inUse={inUse} everyday={inUseShown} design={wornDesign} units={quantities} reducedMotion={prefersReducedMotion()}
          onClose={() => { setInUseAt(null); focusViewport(); }} />}
        {(carried?.snapping ?? assembling.snapping) && <p className="snap-chip" role="status" aria-label="Mate preview">{carried?.snapping ?? assembling.snapping}</p>}
        {relation && !assembling.snapping && !assembling.ranging && !error && <p className="relation-chip" role="status" aria-label="Relationship">
          <strong>{relation.text}</strong>{relation.hint && <span>{relation.hint}</span>}
        </p>}
        {assembling.joined && !error && <JointChip assembling={assembling} onUndo={() => { documents.undo(); focusViewport(); }}
          onClose={() => { assembling.closeJoin(); focusViewport(); }} />}
        {assembling.ranging && !error && <RangeBar assembling={assembling} units={units} onClose={() => { assembling.cancelRange(); focusViewport(); }} />}
        {drawing.carried?.via === 'add' && <StarterBar name={drawing.carried.name} onPlace={() => { drawing.putStarter(); focusViewport(); }}
          onCancel={() => { drawing.cancelStarter(); focusViewport(); }} />}
        {drawing.carried?.via === 'drag' && <p className="drop-hint" data-workspace-overlay="true">Drop to place the {drawing.carried.name} starter</p>}
        {receiving && <p className="drop-hint" data-workspace-overlay="true">{assembling.assembly ? `Drop to place ${receiving.name}` : `Drop to start an assembly with ${receiving.name}`}</p>}
        {carried?.via === 'insert' && <PlacementBar carried={carried} unit={units} onTurn={placement.turn} onMove={placement.moveTo}
          onPlace={() => { placement.drop(); focusViewport(); }} onOrigin={() => { placement.dropAtOrigin(); focusViewport(); }}
          onCancel={() => { placement.abandon(); focusViewport(); }} />}
        {menu && assembling.assembly?.instances.some(item => item.id === menu.id) && (() => {
          const assembly = assembling.assembly!, instance = assembly.instances.find(item => item.id === menu.id)!;
          return <ComponentMenu name={instance.name} anchored={instance.grounded} anchorProblem={anchorRefusal(assembly, instance.id)} at={menu.at}
            onAnchor={() => assembling.ground(instance.id, !instance.grounded)} onMate={() => assembling.startMate(instance.id)}
            onClose={() => { setMenu(null); focusViewport(); }} />;
        })()}
        {solids.length > 0 && !error && <SelectionFilterBar {...bar} />}
        {person && !personOpen && !error && !overBar && !suitShown && <button type="button" className="person-chip" aria-label={`Designing for a person: ${personTitle(person)}. Open details`} onClick={openPerson}>
          <span>{personTitle(person)}</span><small>for a person</small>
        </button>}
        {measuredArm && !error && !relation && !simulating && !overBar && <p className="measure-chip">{chipText(measuredView!.shape!, quantities)}</p>}
        {storage === 'opening' && !active && !error && <section className="precision-empty" data-workspace-overlay="true" aria-busy="true">
          <p>Opening saved documents…</p>
        </section>}
        {storage !== 'opening' && !active && !error && <section className="precision-empty is-front-door" data-workspace-overlay="true" aria-label="Start a design">
          <h2>How do you want to start?</h2>
          {!designing && startChoices}
          <div className="empty-actions">
            <button type="button" onClick={() => { documents.openSample(); focusViewport(); }}>Sample assembly</button>
            <button type="button" onClick={() => setTrying(true)}>Try with a sample arm</button>
            <button type="button" onClick={() => setProposing(true)}>Propose…</button>
          </div>
        </section>}
        {emptyPart && !proposed.length && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
          <h2 id="empty-title">This part has no solid yet</h2>
          <p>Pick a datum plane, draw a closed profile, then extrude or revolve it.</p>
          <div className="empty-actions">
            <button type="button" onClick={() => { modeling.startSketch(); focusViewport(); }}>New sketch</button>
          </div>
        </section>}
        {allHidden && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
          <h2 id="empty-title">Everything is hidden</h2>
          <p>The solid is still part of this document.</p>
          <div className="empty-actions">
            <button type="button" onClick={() => modeling.setVisible({ kind: 'body' }, true)}>Show solid</button>
          </div>
        </section>}
        {activeDocument?.kind === 'assembly' && !settled.length && !carried && !receiving && !node && !activeDocument.layout && !activeDocument.measuredReference && !measureOpen && !layoutOpen && !bodyShown && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
          {briefed?.nodes.length ? <>
            <h2 id="empty-title">Nothing is placed yet</h2>
            <p>Model a custom part from the system tree, or choose a standard one, then place it here. Mates make placed parts move.</p>
            <div className="empty-actions">
              {toPlace ? <button type="button" onClick={() => { assembling.insert(toPlace.model.placeable!, toPlace.entry.node.id); focusViewport(); }}>Place {toPlace.entry.node.name}</button>
                : toModel && <button type="button" onClick={() => openNodePart(toModel.model)}>Model {toModel.entry.node.name}</button>}
              <button type="button" onClick={() => insertDialog.current?.showModal()}>Insert component…</button>
            </div>
          </> : <>
            <h2 id="empty-title">{person ? `Designing for the ${personTitle(person).toLowerCase()}` : started ? 'Blank design' : 'This assembly is empty'}</h2>
            <p>{person ? `Add the parts it is made of: draw a part, take a standard one${layoutHidden ? '' : ', or draw the layout'}. The body sizes are in the panel.` : treePending ? 'Its requirements are recorded and a part tree is proposed. Nothing is added until you accept.'
              : `${started ? 'Its requirements are recorded. ' : ''}Add parts you draw, saved parts or standard ones, then mate them to make them move. Or draw the machine first as links and joints.`}</p>
            <div className="empty-actions">
              {treePending ? <button type="button" onClick={() => {
                if (queueOpen) focusReview();
                else { reviewNext.current = true; setQueueOpen(true); }
              }}>Review part tree</button>
                : started && !systemTreeProblem(started) ? <button type="button" onClick={proposeTree}>Propose part tree</button> : null}
              {!layoutHidden && <button type="button" onClick={() => openLayout('link')}>Draw the layout</button>}
              <button type="button" onClick={() => openParts('library')}>Insert a standard part</button>
              {started && <button type="button" onClick={() => documents.create('part')}>New part</button>}
              <button type="button" onClick={() => insertDialog.current?.showModal()}>Insert component…</button>
              {started && <button type="button" onClick={() => setProposing(true)}>Propose…</button>}
            </div>
          </>}
        </section>}
        {kernelError && !error && !modeling.editor.draft && <section className="precision-empty" data-workspace-overlay="true" role="alert">
          <h2>This solid cannot be built</h2>
          <p>The geometry kernel is not running, so cuts, holes and fillets cannot be shown. The document is unchanged. {kernelError}</p>
          <div className="empty-actions">
            <button type="button" onClick={modeling.retryKernel}>Retry</button>
          </div>
        </section>}
        {/* A failure just now is said first; the folder's notice returns once it is dismissed. */}
        {(documents.error || projects.folderNotice) && <div className="precision-notice" data-workspace-overlay="true" role="alert">
          <p>{documents.error || projects.folderNotice}</p>
          <button type="button" onClick={documents.error ? documents.dismissError : projects.dismissFolderNotice}>Dismiss</button>
        </div>}
        {resultView && !error && <ResultLegend result={resultView.result} name={onResult!.subject.name} field={resultView.field} deform={resultView.deform}
          required={required} verdict={resultVerdict(resultView.result, required, markedBuilt ?? { solid: null, faces: [] }, quantities)} marks={marked?.marks ?? []}
          probes={probes} onClose={() => { setPainted(null); focusViewport(); }} />}
        {proposed.length > 0 && !error && <p className="proposed-legend" data-workspace-overlay="true">
          <span aria-hidden="true" /> Dashed blue is proposed, not built
        </p>}
        {!error && <MotionPreviewBar assembling={assembling} reducedMotion={prefersReducedMotion()} onStop={stopMotion} />}
        {!error && handRun && <HandAssistBar run={{ seconds: handRun.seconds, playing: handRun.playing, steps: handRun.scene.steps, durationS: handRun.scene.durationS, step: handRun.state.step }}
          showBones={measure.showBones} onShowBones={measure.setShowBones}
          reducedMotion={prefersReducedMotion()} onPlay={assembling.playHand} onSeek={assembling.seekHand}
          onClose={() => { assembling.stopHand(); scene.current?.setView('isometric'); focusViewport(); }} />}
        {!error && hipsOpen && hipsTablet && hipsDesign && hipsRun.played && hipsShown && hipsRun.run && <HipsSimBar fitted={hipsDesign.fitted} scenarios={scenariosOf(hipsDesign)} played={hipsRun.played} shown={hipsShown}
          seconds={hipsRun.run.seconds} playing={hipsRun.run.playing} open={hipsRun.open} body={hipsBody} units={quantities} reducedMotion={prefersReducedMotion()} seeThrough={hipsSeeThrough} onSeeThrough={setHipsSeeThrough}
          onChoose={id => hipsRun.choose(id)} onPlay={hipsRun.setPlaying} onSeek={hipsRun.seek} onPress={hipsRun.press} onClose={() => { setHipsTablet(false); focusViewport(); }} />}
        {!error && suitUsed && suitInUse && <SuitInUseBar inUse={suitInUse} units={quantities} reducedMotion={prefersReducedMotion()} onClose={closeSuitStandard} />}
        {!error && suitShown && suit.design && <div className={`suit-bar${suitUsed ? ' is-beside-card' : ''}`} data-workspace-overlay="true" role="group" aria-label="The suit on the wearer">
          <span className="suit-bar-chip">{suitUsed ? suit.design.name : suitMarks ? 'Whole-suit checks · numbers match the list' : `${suit.design.name} · simulated ${suit.design.inputs.wearer} wearer`}</span>
          <span className="suit-bar-turn">Turn the person
            <button type="button" aria-pressed={suitFacing === 'front'} onClick={() => setSuitFacing('front')}>Front</button>
            <button type="button" aria-pressed={suitFacing === 'back'} onClick={() => setSuitFacing('back')}>Back</button>
          </span>
        </div>}
        {!error && <CanvasEditors modeling={modeling} scene={scene} onDone={focusViewport} />}
        {!error && <SafetyFactorContext.Provider value={safetyFactor.value}><TaskPanel modeling={modeling} documents={documents} onDone={focusViewport} onResize={changeHole} onUsedBy={instanceId => { setUsedBy(instanceId); setSide('use'); }} /></SafetyFactorContext.Provider>}
        {node && !modeling.panel && !carried && design && <NodeInspector documents={documents} document={design} entry={node}
          model={nodePart} assembling={assembling} onChoose={chooseFor}
          onOpenPart={() => openNodePart(nodePart!)}
          onSelectComponent={instanceId => { modeling.select({ kind: 'solid', id: instanceId }); focusViewport(); }}
          onClose={() => { setNodeId(null); focusViewport(); }} />}
        {error && <section className="precision-error" role="alert">
          <h2>3D view unavailable</h2>
          <p>{error}</p>
          {documents.tabs.some(atRisk) && <p>There are unsaved changes. Save or download them before reloading.</p>}
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
        </section>}
        {/* Above the view buttons, where on a wide view no chip, bar or panel of the design sits. */}
        <ViewBar {...bar}>
          {building && !kernelError && !error && !modeling.editor.draft && <p className="precision-building" data-workspace-overlay="true" role="status">
            Building the solid…{modeling.buildingNames.length > 0 && <> <strong>{modeling.buildingNames[0]}{modeling.buildingNames.length > 1 && ` and ${modeling.buildingNames.length - 1} more`}</strong></>}
          </p>}
        </ViewBar>
      </div>
      <ReferencesPanel references={references} documents={documents} request={referencesView} open={referencesOpen}
        onChange={setReferencesView} onClose={closeReferences} onNewDesign={() => setDesigning(true)} />
      <StandardPartsPanel documents={documents} worn={Boolean(activeDocument && isWorn(activeDocument))} noMotors={hasNoMotors(person)} open={partsOpen} view={partsView} onView={setPartsView} request={partsRequest} ask={partsAsk}
        selectedId={selected?.id ?? null} onSelect={id => modeling.select({ kind: 'solid', id })} onClose={closeParts} locked={sketching}
        choosing={choice} onChoose={applyChoice} onBrowse={() => setChoosing(null)} library={library} onReview={reviewUpdates} onChangeScrews={changeScrews} onChangePins={changePins} onPlace={takeInHand} onDragPart={dragPart}
        motor={{ needs: statedFor, rebuilt: assembling.rebuilt, safetyFactor: safetyFactor.value }} />
      {queueOpen && <ProposalPanel documents={documents} projects={projects} charterAsked={charterAsked} onCharterAsked={() => setCharterAsked(false)} units={units} locked={sketching} preview={preview} onPreview={setPreview}
        onPropose={() => setProposing(true)} onProposeTree={proposeTree}
        onClose={() => { setQueueOpen(false); focusViewport(); }} />}
      {wiringOpen && <WiringPanel key={wired.id} documents={documents} assembly={wired} worn={isWorn(wired)} library={library.view} checks={checks} units={units} selected={runKey} onSelect={setRunKey}
        against={{ entries: wireEntries, running: wireState?.running ?? false, onCheck: () => { wireSolids.current = solidKey; void wireFit.check(wired); }, onShow: showCheck }}
        openings={{ result: wireRun, pinning, pin: pinned, onPinning: setPinning, onClear: () => { setPin(null); setPinning(false); },
          onPinPart: instanceId => {
            const middle = componentBounds(wired, instanceId, assembling.rebuilt).getCenter(new Vector3());
            setPin({ docId: wired.id, instanceId, at: middle.toArray(), normal: [0, 0, 1] });
            setPinning(false);
          }, evaluate: part => modeling.evaluate(part), onPropose: proposeOpening }}
        onUpdate={(instanceId, saved) => assembling.update(instanceId, saved)}
        onOpenPart={instanceId => void documents.openPart(resolvePart(wired, wired.instances.find(item => item.id === instanceId)!.reference))}
        onClose={() => { setSide(null); focusViewport(); }} />}
      {studyOpen && <StudyPanel key={`${activeDocument?.id}:${modeling.studying!.instanceId}`} modeling={modeling} documents={documents}
        instanceId={modeling.studying!.instanceId} locked={sketching} onClose={closeStudy}
        solver={solver} display={displayOf} onDisplay={setDisplay} onRecommend={sketching ? undefined : recommendFabrication}
        required={required} onRequired={canSetProject ? value => projects.changeCharter(id, 'Required safety factor', `The project now asks for a safety factor of ${value}.`,
          current => withRequiredSafetyFactor(current ?? newCharter('', 'typed'), value)) : undefined}
        onReview={proposalId => { reviewNext.current = proposalId; setQueueOpen(true); }} />}
      {setupPart && <ProcessPanel key={setupPart.id} modeling={modeling} documents={documents} part={setupPart} profiles={machineProfiles} locked={sketching}
        context={{ documents: projectWide, facesOf: modeling.facesOf, solved: solvedRun, shared: sharedDirectory }}
        onEditProfiles={() => setEditingProfile({ id: setupPart.manufacturing && 'machine' in setupPart.manufacturing ? setupPart.manufacturing.machine?.id ?? '' : '' })}
        onAddPrinter={() => setEditingProfile({ id: '', add: isPrintSetup(setupPart.manufacturing) ? setupPart.manufacturing.process : 'fdm' })}
        onSourcing={() => openOverlay('sourcing')}
        onPrintFile={openPrintFile} onClose={closeSetup} />}
      {exported && <PrintFilePanel key={exported.id} notes={printNotes} worn={wornGate(exported, [exported].filter(isWorn), next => documents.apply(next, 'Clinician check'))}
        part={checkedPart?.state === 'checked' && part?.id === exported.id ? checkedPart.part : exported} meshSolid={modeling.meshSolid} locked={sketching} createApi={createSlicer}
        announce={documents.announce} onExported={(kind, file) => documents.apply(withExport(exported, kind, file, new Date().toISOString()), 'Note download', `Downloaded ${file}.`)}
        onSetup={openSetup} onClose={closeSetup} />}
      {fitOpen && fitState && fitAssembly && <FitPanel assembly={fitAssembly} worn={isWorn(fitAssembly)} gate={wornGate(fitAssembly, partsOf(fitAssembly).filter(isWorn), next => documents.apply(next, 'Clinician check'))} state={fitState} entries={fitEntries} report={checkReport} focus={fitFocus}
        kernel={fitKernel} announce={documents.announce} onCheck={() => void fit.check(fitAssembly)} onShow={openFit} onClose={closeFit} />}
      {checksOpen && shownChecks && <ChecksPanel report={shownChecks} parts={distinct} partChecks={processChecks} assembly={activeDocument.kind === 'assembly'}
        safetyFactor={safetyFactor} canSetSafetyFactor={canSetProject} forPerson={person ? { noun: regionsNoun(person.regions, null), showAll: allChecks, onShowAll: setAllChecks } : undefined}
        budget={statedBudget ? { ...statedBudget, rate: budgetRateFor(charter, statedBudget.currency) } : null}
        onBudgetRate={rate => statedBudget && void projects.changeCharter(id, 'Budget rate', rate === null ? `The rate for ${statedBudget.currency} was cleared.` : `1 ${statedBudget.currency} is now ${rate} US dollars in this project.`,
          current => withBudgetRate(current ?? newCharter('', 'typed'), statedBudget.currency, rate))}
        onSafetyFactor={value => void projects.changeCharter(id, 'Required safety factor', `The project now asks for a safety factor of ${value}.`,
          current => withRequiredSafetyFactor(current ?? newCharter('', 'typed'), value))}
        onShow={showCheck} onShowFace={showFace} onRemedy={({ action }) => action.kind === 'hole-size' ? changeHole(action.offer) : action.kind === 'pin-size' ? changePins(action.jointIds, action.diameterMm) : changeScrews(action.jointIds, action.thread)}
        onOpenPart={subject => { if (subject.instanceId) void documents.openPart(subject.part); else openSetup(); }}
        onClose={() => { setSide(null); focusViewport(); }} />}
      {wristOpen && assembling.assembly && <WristPanel key={assembling.assembly.id} assembly={assembling.assembly} assembling={assembling}
        onSelect={instanceId => modeling.select({ kind: 'solid', id: instanceId })}
        onWiring={() => { setSide('wiring'); if (!roomForTree()) setTreeOpen(false); }} onClose={closeWrist} />}
      {personOpen && person && <PersonPanel key={activeDocument!.id} person={person} hidden={shownChecks?.narrowedTo?.hidden ?? 0} showAll={allChecks} onShowAll={setAllChecks}
        hasMeasurements={Boolean(activeDocument!.measuredReference)} onOpenMeasure={openMeasure} onClose={closePerson}
        onOpenStandard={forHand && activeDocument!.kind === 'assembly' ? openStandard : undefined}
        onOpenArmStandard={forArm && activeDocument!.kind === 'assembly' ? openArmStandard : undefined}
        onOpenHipsStandard={forHips && activeDocument!.kind === 'assembly' ? openHipsStandard : undefined}
        onSides={sides => documents.apply(sides.legs !== undefined ? withPerson(activeDocument as AssemblyDocument, { ...person, legs: sides.legs }) : withArmsChosen(activeDocument as AssemblyDocument, sides.arms ?? null),
          'Choose the sides', `Designing for the ${personTitle({ ...person, ...sides }).toLowerCase()}.`)}
        onHeight={heightMm => documents.apply(withPerson(activeDocument as AssemblyDocument, { ...person, heightMm }), 'Set standing height', `Standing height is now ${(heightMm / 10).toFixed(0)} cm.`)} />}
      {measureOpen && <MeasurePanel session={measure} document={activeDocument!} documents={projectWide()} units={quantities} locked={sketching} safetyFactor={safetyFactor.value} rebuilt={assembling.rebuilt}
        armTabs={workArm ? { sides: armSides(person), active: workArm, onChange: setArmAsked, readingsOnly: armSlot(activeDocument as AssemblyDocument, workArm) === 'other', held: referenceFor(activeDocument as AssemblyDocument, workArm) !== null } : undefined}
        onMakeRings={makeTestRings} onOpenRing={part => void documents.openPart(part)}
        onProposeCuff={proposeForearmCuff} onReviewCuff={reviewCuff} onUpdateCuff={updateForearmCuff}
        onProposeHand={proposeHand} onUpdateHand={updateHand} onPlayHand={playHand} onRemove={removeMeasured} onClose={closeMeasure}
        sample={sampledArm ? { armId: sampledArm, open: photosFor === activeDocument!.id, onOpened: photosOpened } : undefined}
        askPhotos={{ open: !sampledArm && photosFor === activeDocument!.id, onOpened: photosOpened }}
        onStandard={forHand && activeDocument!.kind === 'assembly' ? openStandard : undefined} />}
      {armOpen && <ArmStandardPanel key={`${activeDocument!.id}-${workArm}`} document={armDoc as AssemblyDocument} units={quantities} locked={sketching}
        title={(armDoc as AssemblyDocument).person ? personTitle((armDoc as AssemblyDocument).person!) : activeDocument!.name}
        armTabs={workArm ? { sides: armSides(person), active: workArm, onChange: setArmAsked } : undefined}
        arms={SAMPLE_ARMS.filter(arm => arm.side === (workArm ?? armSides(person)[0]))} safetyFactor={safetyFactor.value}
        exporting={armExport?.documentId === activeDocument!.id ? armExport : null}
        cleared={savedOf(armDoc as AssemblyDocument).cleared ?? null}
        onClinician={(code, ticked) => armStep('Clinician check', ticked ? 'A clinician will check this design before anyone wears it.' : 'The clinician check is cleared.', assembly => withClinicianCheck(assembly, code, ticked))}
        onSimulated={armId => { const arm = sampleArmById(armId); if (arm) armStep('Take the simulated arm', `Measured from simulated arm ${armId.slice(4)}. Every check is worked again.`, assembly => withSimulatedArm(assembly, arm)); }}
        onMeasure={measureForStandard} onSettings={setStandardFigures} onEndField={() => { typingFigure.current = null; }}
        onHandEnd={handEnd => armStep('Choose the hand end', 'The hand end is chosen. Every check is worked again.', assembly => withHandEnd(assembly, handEnd))}
        onDraw={() => armStep('Draw the arm', 'The arm is drawn: open the layout to drag any point of it.', assembly => drawArm(assembly, safetyFactor.value))}
        onOpenLayout={() => openLayout()}
        onExport={design => void exportArm(design)} onClose={closeArmStandard}
        everyday={everyday} activitiesOpen={Boolean(acting)} onActivities={() => { setInUseAt(null); setActivitiesOpen(true); }}
        inUseOpen={Boolean(inUsePose)} onInUse={() => { setActivitiesOpen(false); setInUseAt(performance.now()); }} />}
      {suitOpen && suitInputs && <SuitStandardPanel key={activeDocument!.id} units={quantities} locked={sketching} config={suitInputs.config} wearer={suitInputs.wearer}
        design={suit.design} working={suit.working} problem={suit.problem} viewing={suitStep} onView={step => { setSuitStep(step); if (step !== 'together') setSuitCheck(null); }}
        selected={suitPicked} onSelect={setSuitCheck}
        onWearer={wearer => suitChange('Choose the simulated wearer', `The suit is for the simulated ${wearer} wearer.`, assembly => withSuitWearer(assembly, wearer))}
        onLimbs={config => suitChange('Change the suit’s limbs', `The suit is now the ${suitName(config).toLowerCase()}.`, assembly => withSuitConfig(assembly, config))}
        onArmStandard={forArm ? openArmStandard : undefined} onHipsStandard={forHips ? openHipsStandard : undefined}
        onExport={design => void exportSuit(design)} exported={suitExported && suitExported.code === suit.design?.code ? suitExported.said : ''}
        onClose={closeSuitStandard} />}
      {hipsOpen && <HipsStandardPanel key={activeDocument!.id} units={quantities} locked={sketching} title={person ? personTitle(person) : activeDocument!.name}
        wearer={hipsWearer} standard={hips.standard} working={hips.working} problem={hips.problem}
        cleared={hipsSavedOf(activeDocument as AssemblyDocument).cleared ?? null}
        playing={hipsTablet && hipsRun.run ? hipsRun.run.scenario : null}
        onWearer={wearer => hipsStep('Choose the simulated wearer', `The hip assist is worked out for the simulated ${wearer} wearer. Every check is worked again.`, assembly => withWearer(assembly, wearer))}
        onClinician={(code, ticked) => hipsStep('Clinician check', ticked ? 'A clinician will fit this design and check the technique before anyone wears it.' : 'The clinician check is cleared.', assembly => withCleared(assembly, ticked ? code : null))}
        onShow={scenario => { setHipsTablet(true); hipsRun.choose(scenario, !prefersReducedMotion()); }}
        onClose={closeHipsStandard} />}
      {standardOpen && <StandardPanel key={`${activeDocument!.id}-${workArm}`} document={armDoc as AssemblyDocument} documents={projectWide()} session={measure} units={quantities}
        locked={sketching} title={(armDoc as AssemblyDocument).person ? personTitle((armDoc as AssemblyDocument).person!) : activeDocument!.name}
        armTabs={workArm ? { sides: armSides(person), active: workArm, onChange: setArmAsked } : undefined}
        sampleHand={standardArm ? { lengthMm: standardArm.handLengthMm, breadthMm: standardArm.handBreadthMm } : null}
        exporting={standardExport?.documentId === activeDocument!.id ? standardExport : null}
        worn={wornGate(armDoc as AssemblyDocument, madeParts(armDoc as AssemblyDocument, projectWide()).map(item => item.part), next => documents.apply(workArm ? armMerge(activeDocument as AssemblyDocument, workArm, next) : next, 'Clinician check'))}
        cupGrab={handRun && { playing: handRun.playing, seconds: handRun.seconds, durationS: handRun.scene.durationS }}
        onMeasure={measureForStandard} onSettings={setStandardFigures} onEndField={() => { typingFigure.current = null; }}
        onFitCuff={() => standardStep('Fit forearm cuff', 'The forearm cuff is in the design. Next: the finger rings and linings.', fitCuff)}
        onMake={step => standardStep(stepInfo(step).title, STEP_SAID[step], assembly => makeStep(assembly, step))}
        onUpdate={() => standardStep('Update to these measurements', 'Made again to these measurements and figures.', assembly => updateToStandard(assembly, projectWide()))}
        onPlay={() => { if (armDoc?.kind === 'assembly') playHand(handAssistSettingsOf(armDoc)); }}
        onExport={design => void exportStandard(design)} onClose={closeStandard} />}
      {trying && <SampleArmDialog units={quantities} side={sampleSide} onChoose={startSample} onClose={() => { setTrying(false); setSamplePerson(null); setSampleSide(null); setSampleSecond(false); }} />}
      {layoutOpen && <LayoutPanel session={drawing} assembly={assembling.shown!} units={quantities} locked={sketching} onClose={closeLayout}
        onDragStarter={dragStarter} onAddStarter={addStarterLayout}
        onBrowseMotors={() => openParts('library')}
        onOpenPart={standInId => {
          const body = bodyOf(assembling.shown!, standInId);
          if (body) void documents.openPart(resolvePart(assembling.shown!, body.reference));
        }} />}
      {usePart && <UsedByDesign key={usePart.id} part={usePart} documents={documents} checks={checkReport} openAssembly={activeDocument?.kind === 'assembly' ? activeDocument.id : undefined}
        onOpenAssembly={id => void documents.openSaved(id)} onShow={showCheck} onClose={() => { setSide(null); focusViewport(); }} />}
      {decisionsOpen && <DecisionPanel key={`${activeDocument.id}:${deciding}`} modeling={modeling} documents={documents}
        checks={checkReport} onShow={showCheck} instanceId={deciding} locked={sketching} onClose={() => { setSide(null); focusViewport(); }} />}
      {analyzed && <AnalysisPanel key={analyzed.id} documents={documents} assembly={analyzed} rebuilt={assembling.rebuilt} library={assembling.library}
        locked={sketching} onReport={() => openOverlay('report')} onClose={() => { setSide(null); focusViewport(); }} />}
    </main>

    {lab && <CarLab key={lab.run} ref={labHandle} design={mf1} shown={labShown} rail={lab.rail} statusLine={labStatus} />}

    <footer className="precision-status">
      {labShown ? <span ref={setLabStatus} className="car-lab-status-slot" /> : <span id="viewport-instructions" title={instructions}>{instructions}</span>}
      <span className="status-document">
        {/* The line speaks for the tab shown: the design's notices and save state are its own, and the lab's progress is
            not saved, so they wait for the design's tab, which leaves the lab's line the room to say where it is. A notice
            is still read out while the lab is shown, from a live region kept in place: one added with its words already in
            it is not read. */}
        <span role="status" className={labShown ? 'sr-only' : undefined}>{documents.notice}</span>
        {!labShown && <>
          <AutosaveStatus autosave={documents.autosave} storage={storage} />
          <span>{storage === 'unavailable' ? projects.folder ? 'Not saving' : 'Not saving in this browser' : active ? saveState(active) : ''}</span>
        </>}
        <UnitSelects modeling={modeling} system={system} onSystem={chooseSystem} />
      </span>
    </footer>
    <p className="sr-only" role="status">{selected ? `Selected ${selected.name}, ${sizeText(selected, units)}` : ''}</p>

    <OpenDialog documents={documents} dialog={openDialog} />
    <UpgradeDialog dialog={upgradeDialog} updates={library.updates} onUpgrade={library.upgrade} />
    <dialog ref={designDialog} className="precision-dialog" aria-labelledby="design-title" onClose={() => setDesigning(false)}>
      <h2 id="design-title">New design</h2>
      {designing && startChoices}
      <div className="dialog-actions">
        <button type="button" onClick={() => { designDialog.current?.close(); setTrying(true); }}>Try with a sample arm</button>
        <button type="button" className="dialog-cancel" onClick={() => designDialog.current?.close()}>Cancel</button>
      </div>
    </dialog>
    <dialog ref={proposeDialog} className="precision-dialog" aria-labelledby="propose-title" onClose={() => setProposing(false)}>
      <h2 id="propose-title">Propose a part or joint</h2>
      <p>This starts a new document. You review every change before it is applied.</p>
      {proposing && <ProposeForm onPropose={propose} />}
      <div className="dialog-actions">
        <button type="button" className="dialog-cancel" onClick={() => proposeDialog.current?.close()}>Cancel</button>
      </div>
    </dialog>
    <InsertDialog documents={documents} assembling={assembling} dialog={insertDialog} onStandard={() => openParts('library')} />
    <ShareDialog question={sharing} onClose={() => setSharing(null)} />
    <DiscardDialog name={closing?.name ?? ''} dialog={discardDialog} onDiscard={() => { if (closing) documents.close(closing.id); }} />

    {editingProfile !== null && <ProfilesDialog initialId={editingProfile.id} add={editingProfile.add} boxUnit={units === 'in' ? 'in' : 'mm'}
      profiles={machineProfiles} onClose={() => setEditingProfile(null)} />}
    <HelpDialog commands={commands} dialog={help} singleKeys={singleKeys} onSingleKeys={chooseSingleKeys} toolLabels={toolLabels} onToolLabels={chooseToolLabels} />
  </div>
    {drawn && <DrawingView part={drawn} worn={wornGate(drawn, [drawn].filter(isWorn), next => documents.apply(next, 'Clinician check'))} draw={modeling.drawSolid} onClose={closeOverlay} notice={documents.notice} date={new Date().toISOString().slice(0, 10)}
      undo={commands.undo} redo={commands.redo} saveDocument={commands.save} onExplain={explain} singleKeys={singleKeys}
      onChange={(drawing, label) => documents.apply(editDocument(drawn, next => { next.drawing = drawing; }), label, `${label}.`)}
      onExported={(kind, file) => documents.apply(withExport(drawn, kind, file, new Date().toISOString()), 'Note download', `Downloaded ${file}.`)} />}
    {overlay === 'fabrication' && <FabricationView documents={projectWide()} evaluate={modeling.evaluate} locked={sketching} onClose={closeOverlay}
      onRecommend={recommendFabrication} printers={machineProfiles.own} onOpen={target => { closeOverlay(); void documents.openPart(target); }} />}
    {overlay === 'report' && <ReportView evaluate={modeling.evaluate} onClose={closeOverlay} shared={sharedDirectory} input={{
      solvedRun: (documentId, studyId) => {
        const document = projectWide().find(item => item.id === documentId);
        const study = document && studiesOf(document).find(item => item.id === studyId);
        return study && solvedRun(documentId, study);
      },
      printers: machineProfiles.own, checks: checkReport ?? undefined,
      project: projects.active?.name ?? 'Unsaved project', purpose: charter?.purpose ?? '', ...acceptedFacts(charter), library: library.view,
      documents: projectWide(), date: new Date().toISOString().slice(0, 10), units: unitsFor(system),
    }} />}
    {overlay === 'sourcing' && <SourcingView
      documents={projectDocuments(documents.savedDocuments.map(item => item.file.document), documents.tabs.map(tab => tab.file.document))}
      activeId={activeDocument?.id ?? null} openProject={openProject} shared={sharedDirectory} library={library.view} rebuilt={assembling.rebuilt}
      evaluate={modeling.evaluate} packetSolid={modeling.packetSolid} meshSolid={modeling.meshSolid}
      onWornCheck={next => documents.revise([next], 'Clinician check', '')}
      onOpenPart={target => { closeOverlay(); void documents.openPart(target); }} onClose={closeOverlay} today={localDay()} />}
  </UnitsProvider>;
}
