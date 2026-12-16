import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { IntentFrontDoor } from '../intent/IntentFrontDoor';
import { RequirementList } from '../intent/RequirementList';
import { linksFor } from '../references/links';
import { indexView, ReferencesPanel, type ReferencesView } from '../references/ReferencesPanel';
import { useReferences } from '../references/useReferences';
import { SceneController, type ViewOrientation } from './SceneController';
import ViewCube from './ViewCube';
import type { StandardView } from './camera';
import type { SketchPlane, SolidPart } from './model';
import { cockpitHref } from './route';
import { openBrowserProject } from './browserProjectDirectory';
import { openDesktopProject } from './desktopProjectDirectory';
import type { ProjectDirectory } from './projectDirectory';
import { atRisk, saveState, useDocuments } from './useDocuments';
import { DiscardDialog, DocumentCard, DocumentTabs, OpenDialog } from './DocumentDialogs';
import { FeatureTree } from './FeatureTree';
import { SketchBrowser } from './SketchBrowser';
import { Ribbon } from './Ribbon';
import type { SketchPresentation } from './SketchScene';
import { TaskPanel } from './TaskPanel';
import { sizeText, useModeling } from './useModeling';
import type { AuthoringUnit } from '../types';
import type { DesignBrief } from './documents';
import './precision.css';

const views: { view: StandardView; label: string }[] = [
  { view: 'isometric', label: 'Iso' },
  { view: 'front', label: 'Front' },
  { view: 'back', label: 'Back' },
  { view: 'left', label: 'Left' },
  { view: 'right', label: 'Right' },
  { view: 'top', label: 'Top' },
  { view: 'bottom', label: 'Bottom' },
];
/** Looking straight at a plane puts its U axis to the right and V up. */
const planeViews: Record<SketchPlane, StandardView> = { XY: 'top', XZ: 'front', YZ: 'right' };
const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };

/** The tree stays open where there is room beside the canvas. */
const roomForTree = () => !window.matchMedia?.('(max-width: 760px)').matches;

const defaultProject = () => window.mechaflowProject ? openDesktopProject() : openBrowserProject();

export default function PrecisionWorkspace({ openProject = defaultProject }: { openProject?: () => Promise<ProjectDirectory> }) {
  const documents = useDocuments(openProject);
  const references = useReferences(openProject);
  const { active, storage } = documents;
  const modeling = useModeling(documents);
  const { document: activeDocument, solids, units, session, sketching, selected, presentation, dimension } = modeling;

  const openDialog = useRef<HTMLDialogElement>(null);
  const designDialog = useRef<HTMLDialogElement>(null);
  const [designing, setDesigning] = useState(false);
  const [statement, setStatement] = useState('');
  const discardDialog = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState<{ id: string; name: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SceneController | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const [treeOpen, setTreeOpen] = useState(roomForTree);
  const [referencesOpen, setReferencesOpen] = useState(false);
  const [referencesView, setReferencesView] = useState<ReferencesView>(indexView);
  /** Where focus was, so closing the references panel puts it back. */
  const referencesOpener = useRef<HTMLElement | null>(null);
  const [exploded, setExploded] = useState(false);
  const [error, setError] = useState('');
  const [orientation, setOrientation] = useState<ViewOrientation | null>(null);

  // Renaming or saving must not rebuild the meshes, so the scene follows the geometry only.
  const solidKey = JSON.stringify({ document: activeDocument?.id, parts: solids.map(part => ({ ...part, name: '' })) });
  const sketchKey = JSON.stringify(presentation);
  // The camera moves only when the step changes: a new document, a plane, a first sketch or solid.
  const part = modeling.part;
  const frameKey = JSON.stringify([activeDocument?.id, sketching, session?.plane, part ? Boolean(part.body) : solids.length > 0, Boolean(modeling.sketch)]);
  const view: StandardView = session?.plane ? planeViews[session.plane] : 'isometric';
  const hasContent = solids.length > 0 || presentation.sketches.length > 0 || presentation.planes.length > 0;

  const [shownDocument, setShownDocument] = useState(activeDocument?.id);
  if (shownDocument !== activeDocument?.id) {
    setShownDocument(activeDocument?.id);
    setExploded(false);
  }

  const onPlanePick = useEffectEvent(modeling.pickPlane);
  const onSketchPoint = useEffectEvent(modeling.click);
  const onLabel = useEffectEvent(modeling.openDimension);
  const onPick = useEffectEvent((id: string | null) => modeling.select(id ? { kind: 'solid', id } : null));

  // A ref callback, so the scene exists before the effects below and leaves with its canvas.
  const attachScene = useCallback((node: HTMLCanvasElement) => {
    canvas.current = node;
    try {
      scene.current = new SceneController(node, {
        onSelect: id => onPick(id), onError: setError, onViewChange: setOrientation,
        onPlanePick: plane => onPlanePick(plane), onSketchPoint: (uv, tolerance) => onSketchPoint(uv, tolerance),
        onLabel: id => onLabel(id),
      });
    } catch {
      setError('This browser could not start WebGL. Turn on hardware acceleration or use another browser, then reload.');
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
      canvas.current = null;
    };
  }, []);

  useEffect(() => {
    const { parts: next } = JSON.parse(solidKey) as { parts: SolidPart[] };
    scene.current?.setParts(next);
    setExploded(false);
  }, [solidKey]);

  useEffect(() => {
    scene.current?.setSketch(JSON.parse(sketchKey) as SketchPresentation);
  }, [sketchKey]);

  const labelKey = JSON.stringify(modeling.labels);
  useEffect(() => {
    scene.current?.setSketchLabels(JSON.parse(labelKey) as typeof modeling.labels);
  }, [labelKey]);

  // After the two effects above, so Fit sees what is now on screen.
  useEffect(() => {
    if (hasContent) scene.current?.setView(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the camera follows the step, not the content.
  }, [frameKey]);

  // After the panels have mounted, so the callout can avoid them.
  useEffect(() => {
    scene.current?.setSelected(selected?.id ?? null);
    scene.current?.setDimensions(dimension);
  }, [selected, dimension, solidKey]);

  const saveActive = useEffectEvent(() => {
    if (sketching) documents.announce('Finish or cancel the sketch before saving.');
    else void documents.save();
  });
  const escape = useEffectEvent(() => {
    if (modeling.panel) modeling.openPanel(null);
    else if (sketching) modeling.escape();
  });
  /** Undo and delete while sketching; a text field keeps its own keys. */
  const edit = useEffectEvent((event: KeyboardEvent) => {
    if (!sketching || (event.target instanceof HTMLElement && event.target.matches('input, select, textarea'))) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && !event.shiftKey && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      modeling.undo();
    } else if (!command && (event.key === 'Delete' || event.key === 'Backspace') && modeling.picked.length) {
      event.preventDefault();
      modeling.deletePicked();
    }
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (window.document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') { escape(); return; }
      edit(event);
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault(); // never the browser's "save page"
      // Commit a name still being typed before saving it.
      if (window.document.activeElement instanceof HTMLInputElement) window.document.activeElement.blur();
      setTimeout(() => saveActive(), 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  const startDesign = (brief: DesignBrief) => {
    designDialog.current?.close();
    documents.startDesign(brief);
    setStatement('');
    setTreeOpen(roomForTree());
  };
  const frontDoor = <IntentFrontDoor statement={statement} onStatementChange={setStatement} onCreate={startDesign} submitLabel="Continue" />;

  const openReferences = (view: ReferencesView) => {
    if (!referencesOpen) referencesOpener.current = window.document.activeElement as HTMLElement | null;
    setReferencesView(view);
    setReferencesOpen(true);
    // On a small screen the two panels would cover each other.
    if (!roomForTree()) setTreeOpen(false);
  };
  const closeReferences = () => {
    setReferencesOpen(false);
    const opener = referencesOpener.current;
    if (opener?.isConnected) opener.focus();
    else focusViewport();
  };
  const design = activeDocument?.kind === 'assembly' ? activeDocument : null;

  const toggleExploded = () => {
    scene.current?.setExploded(!exploded);
    setExploded(!exploded);
  };
  const showView = (next: StandardView) => scene.current?.setView(next);
  const focusViewport = () => canvas.current?.focus({ preventScroll: true });
  const emptyPart = part && !part.features.length && !sketching;

  const instructions = error ? '3D view unavailable'
    : presentation.mode === 'pick-plane' ? 'Click a datum plane, or use XY, XZ or YZ · Drag to orbit'
      : presentation.mode === 'draw' ? `${modeling.tool === 'select' ? 'Click geometry to select it' : 'Click to place points'} · Escape steps back · Drag to orbit · Scroll to zoom`
        : 'Drag to orbit · Shift-drag to pan · Scroll to zoom · Click a solid to select';

  return <div className="precision-app" data-mode={sketching ? 'sketch' : 'model'}>
    <header className="precision-header">
      <div className="precision-brand">
        <span className="brand-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>3D workspace</span></h1>
      </div>
      <nav className="header-actions" aria-label="Workspace">
        {/* Focus starts on Close, not on the first link in the text. */}
        <button type="button" onClick={() => { help.current?.showModal(); help.current?.querySelector('button')?.focus(); }}>Help</button>
        <a href={cockpitHref(window.location)}>Classic cockpit</a>
      </nav>
    </header>

    <Ribbon documents={documents} modeling={modeling} sceneError={error !== ''} treeOpen={treeOpen} exploded={exploded}
      onOpen={() => openDialog.current?.showModal()} onNewDesign={() => setDesigning(true)} onToggleTree={() => setTreeOpen(open => !open)}
      referencesOpen={referencesOpen} onToggleReferences={() => referencesOpen ? closeReferences() : openReferences({ ...referencesView, focus: 'search' })}
      onToggleExploded={toggleExploded} onFit={() => scene.current?.fit()} />

    <DocumentTabs documents={documents} locked={sketching} onClose={closeDocument} />

    <main className={`precision-stage${treeOpen ? ' has-dock' : ''}${referencesOpen ? ' has-references' : ''}`} aria-label="3D workspace">
      {treeOpen && <aside className="precision-dock" aria-label="Model">
        {sketching ? <SketchBrowser modeling={modeling} /> : <>
          <DocumentCard documents={documents} />
          {design?.brief && <RequirementList brief={design.brief} references={{
            links: requirementId => linksFor(design, requirementId),
            onAdd: requirement => openReferences({ view: 'index', requirementId: requirement.id, focus: 'search' }),
            onOpen: link => openReferences({ view: 'design', requirementId: link.requirementId, focus: { linkId: link.id } }),
          }} />}
          <FeatureTree modeling={modeling} />
        </>}
      </aside>}
      <div className="precision-viewport">
        <canvas
          ref={attachScene}
          className="precision-canvas"
          tabIndex={error ? -1 : 0}
          role="application"
          aria-label="3D viewport"
          aria-describedby="viewport-instructions"
          data-selected-id={selected?.id ?? ''}
        />
        {orientation && !error && <ViewCube orientation={orientation} onView={showView} />}
        <div className="view-bar" role="group" aria-label="Standard views" data-workspace-overlay="true">
          {views.map(({ view: item, label }) => <button type="button" key={item} disabled={error !== ''} onClick={() => showView(item)}>{label}</button>)}
        </div>
        {storage === 'opening' && !error && <section className="precision-empty" data-workspace-overlay="true" aria-busy="true">
          <p>Opening saved documents…</p>
        </section>}
        {storage !== 'opening' && !active && !error && <section className="precision-empty is-front-door" data-workspace-overlay="true" aria-label="Start a design">
          {!designing && frontDoor}
          <p className="empty-or">Or start with a document</p>
          <div className="empty-actions">
            <button type="button" onClick={() => documents.create('part')}>New part</button>
            <button type="button" onClick={() => documents.create('assembly')}>New assembly</button>
            <button type="button" onClick={() => { documents.openSample(); focusViewport(); }}>Sample assembly</button>
          </div>
        </section>}
        {emptyPart && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
          <h2 id="empty-title">This part has no solid yet</h2>
          <p>Pick a datum plane, draw a closed profile, then extrude it.</p>
          <div className="empty-actions">
            <button type="button" onClick={() => { modeling.startSketch(); focusViewport(); }}>New sketch</button>
          </div>
        </section>}
        {activeDocument?.kind === 'assembly' && activeDocument.brief && !solids.length && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
          <h2 id="empty-title">Blank design</h2>
          <p>Its requirements are recorded. Parts are modeled as their own documents; inserting them here is not in this workspace yet.</p>
          <div className="empty-actions">
            <button type="button" onClick={() => documents.create('part')}>New part</button>
          </div>
        </section>}
        {activeDocument?.kind === 'assembly' && !activeDocument.brief && !solids.length && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
          <h2 id="empty-title">This assembly is empty</h2>
          <p>It can be named and saved. Inserting parts is not in this workspace yet.</p>
        </section>}
        {documents.error && <div className="precision-notice" data-workspace-overlay="true" role="alert">
          <p>{documents.error}</p>
          <button type="button" onClick={documents.dismissError}>Dismiss</button>
        </div>}
        {!error && <TaskPanel modeling={modeling} onDone={focusViewport} />}
        {error && <section className="precision-error" role="alert">
          <h2>3D view unavailable</h2>
          <p>{error}</p>
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
        </section>}
      </div>
      <ReferencesPanel references={references} documents={documents} request={referencesView} open={referencesOpen}
        onChange={setReferencesView} onClose={closeReferences} onNewDesign={() => setDesigning(true)} />
    </main>

    <footer className="precision-status">
      <span id="viewport-instructions">{instructions}</span>
      <span className="status-document">
        <span role="status">{documents.notice}</span>
        <span>{storage === 'unavailable' ? 'Not saving in this browser' : active ? saveState(active) : ''}</span>
        <span>{unitNames[units]} · Z up</span>
      </span>
    </footer>
    <p className="sr-only" role="status">{selected ? `Selected ${selected.name}, ${sizeText(selected, units)}` : ''}</p>

    <OpenDialog documents={documents} dialog={openDialog} />
    <dialog ref={designDialog} className="precision-dialog" aria-labelledby="design-title" onClose={() => setDesigning(false)}>
      <h2 id="design-title">New design</h2>
      {designing && frontDoor}
      <div className="dialog-actions">
        <button type="button" className="dialog-cancel" onClick={() => designDialog.current?.close()}>Cancel</button>
      </div>
    </dialog>
    <DiscardDialog name={closing?.name ?? ''} dialog={discardDialog} onDiscard={() => { if (closing) documents.close(closing.id); }} />

    <dialog ref={help} className="precision-help" aria-labelledby="help-title">
      <h2 id="help-title">Using the workspace</h2>
      <dl>
        <dt>Start a design</dt>
        <dd>New design asks what you are building and records the requirements on a blank assembly, each marked as yours, inferred or assumed.</dd>
        <dt>Cross-reference requirements</dt>
        <dd>References searches standards, regulations, datasheets and library parts you import, plus the built-in advisory rules. Link one to a requirement, record whether it is met and why. The judgement is yours; nothing here certifies compliance.</dd>
        <dt>Model a part</dt>
        <dd>New part, New sketch, pick a datum plane, draw one closed loop or a circle, Finish, then Extrude.</dd>
        <dt>Constrain a sketch</dt>
        <dd>Choose Select, pick geometry in the view or the list, then a constraint or Dimension. Blue can still move, dark is fully defined, dashed red is over-defined. Ctrl or ⌘ + Z undoes, Delete removes the selection.</dd>
        <dt>Pointer</dt>
        <dd>Drag orbits, Shift-drag or right-drag pans, scroll zooms, click selects. Click a cube face for that view, or an on-model value to edit it.</dd>
        <dt>Keyboard, with the viewport focused</dt>
        <dd>Arrows pan, Shift + arrows orbit, + and - zoom, F fits, [ and ] step through solids, Escape clears the selection.</dd>
        <dt>Keyboard, elsewhere</dt>
        <dd>Left and Right move along the ribbon, Up and Down through the tree. Escape closes an editor.</dd>
        <dt>Documents</dt>
        <dd>Ctrl or ⌘ + S saves to this browser's private storage, which clearing site data removes. Download keeps a copy as a file.</dd>
        <dt>What you are seeing</dt>
        <dd>Display meshes in millimeters, not exact B-rep solids. The sample is not a solved assembly.</dd>
        <dt>Constraint solver</dt>
        <dd>FreeCAD's PlaneGCS through <a href="https://github.com/Salusoft89/planegcs" target="_blank" rel="noreferrer">planegcs</a>, LGPL 2.0 or later. <a href="/licenses/planegcs.txt" target="_blank" rel="noreferrer">License and notices</a>.</dd>
      </dl>
      <form method="dialog"><button type="submit">Close</button></form>
    </dialog>
  </div>;
}
