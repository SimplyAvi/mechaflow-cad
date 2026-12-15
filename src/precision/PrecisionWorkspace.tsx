import { useCallback, useEffect, useRef, useState } from 'react';
import { SceneController, type ViewOrientation } from './SceneController';
import ViewCube from './ViewCube';
import type { StandardView } from './camera';
import { featureSize, volumeMm3, type SolidPart } from './model';
import { sampleAssembly } from './sampleAssembly';
import { cockpitHref } from './route';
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
const format = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
const sizeText = (part: SolidPart) => `${featureSize(part.feature).map(format).join(' × ')} mm`;
const sizeNames = (part: SolidPart) => part.feature.kind === 'extrusion' || part.feature.kind === 'profile-extrusion'
  ? ['Size U', 'Size V', 'Depth']
  : ['Local X', 'Local Y', 'Local Z'];

export default function PrecisionWorkspace() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SceneController | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const [parts, setParts] = useState<SolidPart[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exploded, setExploded] = useState(false);
  const [error, setError] = useState('');
  const [orientation, setOrientation] = useState<ViewOrientation | null>(null);
  const selected = parts.find(part => part.id === selectedId);
  const unavailable = error !== '' || parts.length === 0;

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
    scene.current?.setParts(parts);
    if (parts.length) scene.current?.setView('isometric');
  }, [parts]);

  // After the selection panel has mounted, so the callout can avoid it.
  useEffect(() => {
    scene.current?.setSelected(selected?.id ?? null);
    scene.current?.setDimensions(selected ? { owner: selected.id, text: sizeText(selected) } : null);
  }, [selected]);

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

    <div className="precision-ribbon" role="group" aria-label="View tools">
      <div className="ribbon-group">
        <label className="component-picker">
          <span>Component</span>
          <select disabled={unavailable} value={selectedId ?? ''} onChange={event => setSelectedId(event.target.value || null)}>
            <option value="">{parts.length ? `All ${parts.length} solids` : 'No solids'}</option>
            {parts.map(part => <option key={part.id} value={part.id}>{part.name}</option>)}
          </select>
        </label>
      </div>
      <div className="ribbon-group">
        <button type="button" disabled={unavailable} onClick={() => scene.current?.fit()}>Fit</button>
        <button type="button" disabled={unavailable} aria-pressed={exploded} onClick={toggleExploded}>Explode</button>
      </div>
      <div className="ribbon-group" role="group" aria-label="Standard views">
        {views.map(({ view, label }) => <button type="button" key={view} disabled={error !== ''} onClick={() => showView(view)}>{label}</button>)}
      </div>
    </div>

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
      {!parts.length && !error && <section className="precision-empty" data-workspace-overlay="true" aria-labelledby="empty-title">
        <h2 id="empty-title">No solids yet</h2>
        <p>This preview renders and navigates 3D solids. Modeling, saving and opening documents are not available here yet.</p>
        <button type="button" onClick={() => { setParts(sampleAssembly()); canvas.current?.focus(); }}>Show sample assembly</button>
      </section>}
      {selected && !error && <section className="precision-selection" data-workspace-overlay="true" aria-label="Selected solid">
        <div className="selection-heading">
          <h2>{selected.name}</h2>
          <button type="button" aria-label="Clear selection" onClick={() => { setSelectedId(null); canvas.current?.focus(); }}>×</button>
        </div>
        <dl>
          {featureSize(selected.feature).map((value, i) => <div key={i}><dt>{sizeNames(selected)[i]}</dt><dd>{format(value)} mm</dd></div>)}
          <div><dt>Volume</dt><dd>{format(volumeMm3(selected.feature))} mm³</dd></div>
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
      <span>{parts.length ? 'Sample assembly · read only' : 'Millimeters · Z up'}</span>
    </footer>
    <p className="sr-only" role="status">{selected ? `Selected ${selected.name}, ${sizeText(selected)}` : ''}</p>

    <dialog ref={help} className="precision-help" aria-labelledby="help-title">
      <h2 id="help-title">Viewport controls</h2>
      <dl>
        <dt>Pointer</dt>
        <dd>Drag orbits, Shift-drag or right-drag pans, scroll zooms, click selects. Click a cube face for that view.</dd>
        <dt>Keyboard, with the viewport focused</dt>
        <dd>Arrows pan, Shift + arrows orbit, + and - zoom, F fits, [ and ] step through solids, Escape clears the selection.</dd>
        <dt>What you are seeing</dt>
        <dd>Display meshes in millimeters, not exact B-rep solids. The sample is not a solved assembly.</dd>
      </dl>
      <form method="dialog"><button type="submit">Close</button></form>
    </dialog>
  </div>;
}
