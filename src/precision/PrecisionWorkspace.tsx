import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { SceneController, type ViewOrientation } from './SceneController';
import ViewCube from './ViewCube';
import type { StandardView } from './camera';
import { featureSize, volumeMm3, type SolidPart } from './model';
import { cockpitHref } from './route';
import { documentSolids } from './documentAdapter';
import { openBrowserProject } from './browserProjectDirectory';
import type { ProjectDirectory } from './projectDirectory';
import { atRisk, saveState, useDocuments } from './useDocuments';
import { DiscardDialog, DocumentCard, DocumentTabs, OpenDialog } from './DocumentDialogs';
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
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
const unitNames: Record<AuthoringUnit, string> = { mm: 'Millimeters', cm: 'Centimeters', m: 'Meters', in: 'Inches' };
const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
const length = (valueMm: number, units: AuthoringUnit) => format(lengthFromMm(valueMm, units));
const volume = (valueMm3: number, units: AuthoringUnit) => format(valueMm3 * lengthFromMm(1, units) ** 3);
const sizeText = (part: SolidPart, units: AuthoringUnit) => `${featureSize(part.feature).map(value => length(value, units)).join(' × ')} ${units}`;
const sizeNames = (part: SolidPart) => part.feature.kind === 'extrusion' || part.feature.kind === 'profile-extrusion'
  ? ['Size U', 'Size V', 'Depth']
  : ['Local X', 'Local Y', 'Local Z'];

export default function PrecisionWorkspace({ openProject = openBrowserProject }: { openProject?: () => Promise<ProjectDirectory> }) {
  const documents = useDocuments(openProject);
  const { active, storage, busy } = documents;
  const openDialog = useRef<HTMLDialogElement>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState<{ id: string; name: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SceneController | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const activeDocument = active?.file.document;
  const units = activeDocument?.units ?? 'mm';
  const parts = useMemo(() => activeDocument ? documentSolids(activeDocument) : [], [activeDocument]);
  // Renaming or saving must not reset the camera, so the scene follows the geometry only.
  const sceneKey = JSON.stringify({ document: activeDocument?.id, parts: parts.map(part => ({ ...part, name: '' })) });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exploded, setExploded] = useState(false);
  const [error, setError] = useState('');
  const [orientation, setOrientation] = useState<ViewOrientation | null>(null);
  const selected = parts.find(part => part.id === selectedId);
  const unavailable = error !== '' || parts.length === 0;
  // Selection and explode belong to what is on screen, not to the next document.
  const [shownKey, setShownKey] = useState(sceneKey);
  if (shownKey !== sceneKey) {
    setShownKey(sceneKey);
    setSelectedId(null);
    setExploded(false);
  }

  // A ref callback, so the scene exists before the effects below and leaves with its canvas.
  const attachScene = useCallback((node: HTMLCanvasElement) => {
    canvas.current = node;
    try {
      scene.current = new SceneController(node, { onSelect: setSelectedId, onError: setError, onViewChange: setOrientation });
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
    const { parts: next } = JSON.parse(sceneKey) as { parts: SolidPart[] };
    scene.current?.setParts(next);
    if (next.length) scene.current?.setView('isometric');
  }, [sceneKey]);

  // After the selection panel has mounted, so the callout can avoid it.
  useEffect(() => {
    scene.current?.setSelected(selected?.id ?? null);
    scene.current?.setDimensions(selected ? { owner: selected.id, text: sizeText(selected, units) } : null);
  }, [selected, units]);

  const saveActive = useEffectEvent(() => void documents.save());
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault(); // never the browser's "save page"
      // Commit a name still being typed before saving it.
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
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

  const toggleExploded = () => {
    scene.current?.setExploded(!exploded);
    setExploded(!exploded);
  };
  const showView = (view: StandardView) => scene.current?.setView(view);

  return <div className="precision-app">
    <header className="precision-header">
      <div className="precision-brand">
        <span className="brand-symbol" aria-hidden="true">M</span>
        <h1>MechaFlow <span>3D workspace</span></h1>
        <span className="preview-badge">Preview</span>
      </div>
      <nav className="header-actions" aria-label="Workspace">
        <button type="button" onClick={() => help.current?.showModal()}>Help</button>
        <a href={cockpitHref(window.location)}>Back to cockpit</a>
      </nav>
    </header>

    <div className="precision-ribbon">
      <div className="ribbon-group ribbon-file" role="group" aria-label="Document">
        <button type="button" disabled={storage === 'opening' || busy} onClick={() => documents.create('part')}>New part</button>
        <button type="button" disabled={storage === 'opening' || busy} onClick={() => documents.create('assembly')}>New assembly</button>
        <button type="button" disabled={storage === 'opening' || busy} onClick={() => openDialog.current?.showModal()}>Open…</button>
        <button type="button" disabled={!active || storage !== 'ready' || busy} title={storage === 'unavailable' ? 'Browser storage is unavailable. Use Download.' : undefined} onClick={() => void documents.save()}>Save</button>
        <button type="button" disabled={!active || busy} onClick={documents.download}>Download</button>
      </div>
      <div className="ribbon-group ribbon-component">
        <label className="component-picker">
          <span>Component</span>
          <select name="component" disabled={unavailable} value={selectedId ?? ''} onChange={event => setSelectedId(event.target.value || null)}>
            <option value="">{parts.length > 1 ? `All ${parts.length} solids` : parts.length ? '1 solid' : 'No solids'}</option>
            {parts.map(part => <option key={part.id} value={part.id}>{part.name}</option>)}
          </select>
        </label>
      </div>
      <div className="ribbon-group ribbon-display">
        <button type="button" disabled={unavailable} onClick={() => scene.current?.fit()}>Fit</button>
        <button type="button" disabled={unavailable || parts.length < 2} aria-pressed={exploded} onClick={toggleExploded}>Explode</button>
      </div>
      <div className="ribbon-group ribbon-views" role="group" aria-label="Standard views">
        {views.map(({ view, label }) => <button type="button" key={view} disabled={error !== ''} onClick={() => showView(view)}>{label}</button>)}
      </div>
    </div>

    <DocumentTabs documents={documents} onClose={closeDocument} />

    <main className="precision-stage" aria-label="3D workspace">
      <canvas
        ref={attachScene}
        className="precision-canvas"
        tabIndex={error ? -1 : 0}
        role="application"
        aria-label="3D viewport"
        aria-describedby="viewport-instructions"
        data-selected-id={selectedId ?? ''}
      />
      {orientation && !error && <ViewCube orientation={orientation} onView={showView} />}
      {!error && <DocumentCard documents={documents} />}
      {storage === 'opening' && !error && <section className="precision-empty" data-workspace-overlay="true" aria-busy="true">
        <p>Opening saved documents…</p>
      </section>}
      {storage !== 'opening' && !active && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
        <h2 id="empty-title">No document open</h2>
        <p>Start a part or an assembly, or open one you saved. Sketch, extrude and insert tools are not in this preview yet.</p>
        <div className="empty-actions">
          <button type="button" onClick={() => documents.create('part')}>New part</button>
          <button type="button" onClick={() => documents.create('assembly')}>New assembly</button>
          <button type="button" onClick={() => { documents.openSample(); canvas.current?.focus(); }}>Sample assembly</button>
        </div>
      </section>}
      {active && !parts.length && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
        <h2 id="empty-title">{activeDocument!.kind === 'part' ? 'This part has no solid yet' : 'This assembly is empty'}</h2>
        <p>{activeDocument!.kind === 'part'
          ? 'Its origin and three datum planes are ready to save. Sketch and extrude tools are not in this preview yet.'
          : 'It can be named and saved. Inserting parts is not in this preview yet.'}</p>
      </section>}
      {documents.error && <div className="precision-notice" data-workspace-overlay="true" role="alert">
        <p>{documents.error}</p>
        <button type="button" onClick={documents.dismissError}>Dismiss</button>
      </div>}
      {selected && !error && <section className="precision-selection" data-workspace-overlay="true" aria-label="Selected solid">
        <div className="selection-heading">
          <h2>{selected.name}</h2>
          <button type="button" aria-label="Clear selection" onClick={() => { setSelectedId(null); canvas.current?.focus(); }}>×</button>
        </div>
        <dl>
          {featureSize(selected.feature).map((value, i) => <div key={i}><dt>{sizeNames(selected)[i]}</dt><dd>{length(value, units)} {units}</dd></div>)}
          <div><dt>Volume</dt><dd>{volume(volumeMm3(selected.feature), units)} {units}³</dd></div>
        </dl>
      </section>}
      {error && <section className="precision-error" role="alert">
        <h2>3D view unavailable</h2>
        <p>{error}</p>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
      </section>}
    </main>

    <footer className="precision-status">
      <span id="viewport-instructions">{error ? '3D view unavailable' : 'Drag to orbit · Shift-drag to pan · Scroll to zoom · Click a solid to select'}</span>
      <span className="status-document">
        <span role="status">{documents.notice}</span>
        <span>{storage === 'unavailable' ? 'Not saving in this browser' : active ? saveState(active) : ''}</span>
        <span>{unitNames[units]} · Z up</span>
      </span>
    </footer>
    <p className="sr-only" role="status">{selected ? `Selected ${selected.name}, ${sizeText(selected, units)}` : ''}</p>

    <OpenDialog documents={documents} dialog={openDialog} />
    <DiscardDialog name={closing?.name ?? ''} dialog={discardDialog} onDiscard={() => { if (closing) documents.close(closing.id); }} />

    <dialog ref={help} className="precision-help" aria-labelledby="help-title">
      <h2 id="help-title">Viewport controls</h2>
      <dl>
        <dt>Pointer</dt>
        <dd>Drag orbits, Shift-drag or right-drag pans, scroll zooms, click selects. Click a cube face for that view.</dd>
        <dt>Keyboard, with the viewport focused</dt>
        <dd>Arrows pan, Shift + arrows orbit, + and - zoom, F fits, [ and ] step through solids, Escape clears the selection.</dd>
        <dt>Documents</dt>
        <dd>Ctrl or ⌘ + S saves to this browser's private storage, which clearing site data removes. Download keeps a copy as a file.</dd>
        <dt>What you are seeing</dt>
        <dd>Display meshes in millimeters, not exact B-rep solids. The sample is not a solved assembly.</dd>
      </dl>
      <form method="dialog"><button type="submit">Close</button></form>
    </dialog>
  </div>;
}
