/* From the model to a printer: the part's mesh, what was checked about it, the 3MF and
 * STL to save, and, where PrusaSlicer is installed beside the local service, opening or
 * slicing it there. */

import { useUnits } from '../units/UnitsContext';
import type { ExportNote } from '../checks/exportNotes';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { isPrintSetup, type PartDocument } from '../precision/documents';
import { directionText, estimatePrint, hoursText } from '../precision/printing';
import { kernelPart, type KernelEvaluation, type KernelPart, type MeshTolerance } from '../kernel/types';
import { stlBytes, threeMfBytes } from './formats';
import { printable } from './mesh';
import { exportMesh, fileStem, meshTolerance, printFile, type PrintFile } from './printFile';
import { saveFile } from './saveFile';
import { WORN_HEADER, WORN_NOTE, wornGcode, type WornGate } from '../measure/worn';
import { WornCheck } from '../measure/WornCheck';
import { createSlicerApi, sliceSettings, SlicerUnreachable, type SliceResult, type SliceSettings, type SlicerApi, type SlicerStatus } from './slicerApi';
import './print.css';

type Built =
  | { state: 'building' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; file: PrintFile; settings: SliceSettings | null };

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const short = (value: number) => Number(value.toPrecision(3));
type Exported = Awaited<ReturnType<typeof exportMesh>>;
const count = (value: number, one: string, many = `${one}s`) => `${value.toLocaleString('en-US')} ${value === 1 ? one : many}`;

/** The part's print file. Only what decides the triangles meshes it again: its name, and how it is to be printed
 * otherwise, are read from the mesh already made. */
function useBuilt(part: PartDocument, meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>) {
  const shape = JSON.stringify([part.id, kernelPart(part), part.body, meshTolerance(part)]);
  const key = JSON.stringify([part.id, part.name, part.features, part.body, part.manufacturing, part.material?.materialId ?? null]);
  const [attempt, setAttempt] = useState(0);
  const [meshed, setMeshed] = useState<{ shape: string; exported?: Exported; failure?: string } | null>(null);
  useEffect(() => {
    let live = true;
    const record = (found: { exported?: Exported; failure?: string }) => { if (live) setMeshed({ shape: `${attempt}${shape}`, ...found }); };
    exportMesh(part, meshSolid)
      .then(exported => record({ exported }))
      .catch((cause: unknown) => record({ failure: message(cause) }));
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by what decides the mesh.
  }, [shape, attempt]);
  const current = meshed?.shape === `${attempt}${shape}` ? meshed : null;
  const built = useMemo((): Built => {
    if (!current) return { state: 'building' };
    if (!current.exported) return { state: 'failed', message: current.failure! };
    try {
      return { state: 'ready', file: printFile(part, current.exported), settings: sliceSettings(part, current.exported.mesh) };
    } catch (cause) {
      return { state: 'failed', message: message(cause) };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by what decides the file.
  }, [current, key]);
  return { built, key, retry: () => setAttempt(value => value + 1) };
}

function MeshChecks({ file }: { file: PrintFile }) {
  const units = useUnits();
  const { check, exactVolumeMm3, tolerance } = file;
  const faults = [
    !check.watertight && `It is not watertight: ${count(check.openEdges, 'edge')} ${check.openEdges === 1 ? 'borders' : 'border'} a hole.`,
    check.branchingEdges > 0 && `${count(check.branchingEdges, 'edge')} ${check.branchingEdges === 1 ? 'joins' : 'join'} more than two triangles.`,
    check.pinchedVertices > 0 && `Surfaces touch at ${count(check.pinchedVertices, 'point')} without joining.`,
    check.flippedEdges > 0 && `Triangles face opposite ways across ${count(check.flippedEdges, 'edge')}.`,
    check.watertight && check.flippedEdges === 0 && check.volumeMm3 <= 0 && 'The surface is inside out.',
  ].filter((fault): fault is string => typeof fault === 'string');
  const gap = exactVolumeMm3 ? Math.abs(check.volumeMm3 - exactVolumeMm3) / exactVolumeMm3 * 100 : null;
  return <>
    <div className={`study-state ${printable(check) ? 'is-defined' : 'is-unresolved'}`} role="status">
      <p><strong>{printable(check) ? 'Watertight and manifold' : 'Not a closed solid'}</strong></p>
      {printable(check) ? <p>Every edge joins exactly two triangles, and they all face out.</p>
        : <><ul>{faults.map(fault => <li key={fault}>{fault}</li>)}</ul><p>A slicer may fill or drop parts of it. Check it there before printing.</p></>}
    </div>
    <dl className="study-facts">
      <div><dt>Triangles</dt><dd>{check.triangles.toLocaleString('en-US')}</dd></div>
      <div><dt>Closed surfaces</dt><dd>{check.shells}</dd></div>
      <div><dt>Volume</dt><dd>{units.text('volume', check.volumeMm3)}</dd></div>
      {gap !== null && <div><dt>Off the exact solid</dt><dd>{gap < 0.01 ? 'under 0.01' : short(gap)}%</dd></div>}
      {tolerance && <div><dt>Curves within</dt><dd>{units.text('length', tolerance.linearMm)}</dd></div>}
    </dl>
    <p className="study-reason">Surfaces that pass through each other are not looked for.</p>
  </>;
}

function EstimateReference({ part, file }: { part: PartDocument; file: PrintFile }) {
  const estimate = estimatePrint(part, { mesh: { positions: file.mesh.positions, indices: file.mesh.triangles }, faces: [] });
  if (!estimate) return null;
  return <div><dt>MechaFlow estimate</dt><dd>{hoursText(estimate.hours[0])} to {hoursText(estimate.hours[1])}</dd></div>;
}

type Service = { state: 'checking' } | { state: 'unreachable'; message: string } | { state: 'answered'; status: SlicerStatus };
type Run = { key: string } & (
  | { phase: 'slicing' } | { phase: 'opening' } | { phase: 'opened' }
  | { phase: 'failed'; message: string } | { phase: 'sliced'; result: SliceResult; noteLeftOut?: boolean });

function Slicer({ api, part, name, file, settings, fileKey, process, announce, worn, blockedBy }: {
  api: SlicerApi;
  part: PartDocument;
  name: string;
  file: PrintFile;
  settings: SliceSettings | null;
  fileKey: string;
  process: string | undefined;
  announce: (text: string) => void;
  worn: boolean;
  /** The line saying why no file leaves yet, when a worn part is not ticked. */
  blockedBy?: string;
}) {
  const units = useUnits();
  const [service, setService] = useState<Service>({ state: 'checking' });
  const [run, setRun] = useState<Run | null>(null);
  const abort = useRef<AbortController | null>(null);
  const check = useCallback(() => api.status().then(
    status => setService({ state: 'answered', status }),
    (cause: unknown) => setService({ state: 'unreachable', message: message(cause) }),
  ), [api]);
  useEffect(() => { void check(); }, [check]);
  useEffect(() => () => abort.current?.abort(), [fileKey]);
  // A result for the part as it was is not a result for the part as it is.
  const shown = run?.key === fileKey ? run : null;
  const busy = shown?.phase === 'slicing' || shown?.phase === 'opening';

  const stl = () => stlBytes(file.mesh, file.placement, name, worn ? WORN_HEADER : undefined);
  const act = async (start: Run, work: (signal: AbortSignal) => Promise<Run>) => {
    abort.current?.abort();
    const controller = abort.current = new AbortController();
    setRun(start);
    try {
      const done = await work(controller.signal);
      if (!controller.signal.aborted) setRun(done);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setRun({ key: fileKey, phase: 'failed', message: message(cause) });
      if (cause instanceof SlicerUnreachable) void check();
    }
  };
  const open = () => act({ key: fileKey, phase: 'opening' }, async () => {
    await api.open(name, stl());
    return { key: fileKey, phase: 'opened' };
  });
  const slice = () => act({ key: fileKey, phase: 'slicing' }, async signal => ({
    key: fileKey, phase: 'sliced', result: await api.slice(name, stl(), settings!, signal),
  }));
  const download = async (result: SliceResult) => {
    try {
      const gcode = await api.file(result.gcode_url!), noted = worn ? wornGcode(gcode) : gcode;
      const done = await saveFile(fileStem(name) + '.gcode', noted ?? gcode, 'text/plain');
      if (!done) return;
      announce(done);
      setRun({ key: fileKey, phase: 'sliced', result, noteLeftOut: noted === null });
    } catch (cause) {
      setRun({ key: fileKey, phase: 'failed', message: message(cause) });
    }
  };

  const again = <button type="button" onClick={() => { setService({ state: 'checking' }); void check(); }}>Check again</button>;
  if (service.state === 'checking') return <p className="study-empty" role="status">Looking for PrusaSlicer…</p>;
  if (service.state === 'unreachable') return <div className="print-unavailable">
    <p><strong>The local slicing service is not available.</strong> {service.message}</p>
    <p><code>npm start</code> runs it once the Python backend is installed with <code>pip install -e .</code>. The files above open in any slicer without it.</p>
    {again}
  </div>;
  const { status } = service;
  if (!status.available) return <div className="print-unavailable">
    <p><strong>PrusaSlicer is not installed.</strong> Nothing here can open or slice the part for you.</p>
    <p>{status.install}</p>
    <p>The files above open in any slicer.</p>
    {again}
  </div>;

  const result = shown?.phase === 'sliced' ? shown.result : null;
  const cannotSlice = !settings && (process ? 'Slicing from here is for FDM filament printing. Open it in PrusaSlicer for other printers.'
    : 'The process is not decided. Choose FDM 3D printing under Manufacturing process to slice it from here.');
  return <>
    <p className="print-program">PrusaSlicer {status.version ?? ''} on this computer</p>
    {status.config_problem && <p className="study-problem" role="alert">{status.config_problem}</p>}
    <div className="print-actions">
      <button type="button" disabled={busy || Boolean(blockedBy)} aria-describedby={blockedBy} onClick={() => void open()}>Open in PrusaSlicer</button>
      <button type="button" disabled={busy || !settings || Boolean(blockedBy)} aria-describedby={blockedBy ?? (cannotSlice ? 'print-slice-reason' : undefined)} onClick={() => void slice()}>Slice</button>
    </div>
    {cannotSlice && <p id="print-slice-reason" className="study-reason">{cannotSlice}</p>}
    <div role="status">
      {shown?.phase === 'slicing' && <p className="print-working">Slicing… a large part can take minutes.</p>}
      {shown?.phase === 'opening' && <p className="print-working">Opening PrusaSlicer…</p>}
      {shown?.phase === 'opened' && <p className="study-reason">Sent to PrusaSlicer. Pick your printer and filament there before slicing.</p>}
    </div>
    {shown?.phase === 'failed' && <p className="study-problem" role="alert">{shown.message}</p>}
    {result && <section className="print-result" aria-label="Slicing result">
      <h4>Sliced by {result.slicer} {result.version ?? ''}</h4>
      <dl className="study-facts print-ranges">
        <EstimateReference part={part} file={file} />
        <div><dt>Print time</dt><dd>{result.print_time ?? 'Not stated'}</dd></div>
        <div><dt>Filament</dt><dd>{[
          result.filament_mm !== null && units.text('length', result.filament_mm),
          result.filament_g !== null ? units.text('mass', result.filament_g / 1000) : result.filament_cm3 !== null && units.text('volume', result.filament_cm3 * 1000),
        ].filter(Boolean).join(', ') || 'Not stated'}</dd></div>
        <div><dt>Layers</dt><dd>{result.layers.toLocaleString('en-US')}</dd></div>
      </dl>
      <h5>Passed from this part</h5>
      <dl className="study-facts">
        {result.settings.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{units.prose(item.value)}</dd></div>)}
      </dl>
      {result.gcode_url ? <>
        <p className="study-reason">Printer and filament settings come from your file {result.config}. Check they are for this printer and material.</p>
        <div className="print-actions"><button type="button" disabled={Boolean(blockedBy)} aria-describedby={blockedBy} onClick={() => void download(result)}>Download G-code</button></div>
        {shown?.phase === 'sliced' && shown.noteLeftOut && <p className="study-problem" role="alert">This is binary G-code, which has no room for the clinician note. Pass the note on with the file.</p>}
      </> : <p className="study-reason">
        An estimate with PrusaSlicer’s default speeds, not your printer’s. No G-code is offered: it would have no start code or temperatures for your printer. Open it in PrusaSlicer to print, or set <code>MECHAFLOW_SLICER_CONFIG</code> to a configuration you exported from it.
      </p>}
    </section>}
  </>;
}

export function PrintFilePanel({ part, worn = null, notes = [], meshSolid, locked, createApi = createSlicerApi, announce, onExported, onSetup, onClose }: {
  part: PartDocument;
  /** For a worn part: no file is made until it is ticked. */
  worn?: WornGate | null;
  /** What is unchecked or failing about the part and the assemblies that use it. The file is made regardless. */
  notes?: ExportNote[];
  meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>;
  /** A sketch is in progress, so the part is between shapes. */
  locked: boolean;
  createApi?: () => SlicerApi;
  announce: (text: string) => void;
  /** A print file was saved, so the part can say when it goes out of date. */
  onExported?: (kind: '3mf' | 'stl', file: string) => void;
  /** Open the print setup, to change how the part stands. */
  onSetup: () => void;
  onClose: () => void;
}) {
  const units = useUnits();
  const panel = useRef<HTMLElement>(null);
  const [api] = useState(createApi);
  const [problem, setProblem] = useState('');
  const { built, key, retry } = useBuilt(part, meshSolid);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const setup = part.manufacturing;
  const stem = fileStem(part.name);
  const wornReason = useId();
  const blockedBy = worn && !worn.checked ? wornReason : undefined;
  const save = async (kind: '3mf' | 'stl', file: PrintFile) => {
    setProblem('');
    try {
      const bytes = kind === 'stl' ? stlBytes(file.mesh, file.placement, part.name, worn ? WORN_HEADER : undefined)
        : threeMfBytes(file.mesh, file.placement, part.name, worn ? WORN_NOTE : undefined);
      const done = await saveFile(`${stem}.${kind}`, bytes, kind === 'stl' ? 'model/stl' : 'model/3mf');
      if (done) {
        announce(done);
        onExported?.(kind, `${stem}.${kind}`);
      }
    } catch (cause) {
      setProblem(`Could not save the file. ${message(cause)}`);
    }
  };
  const verb = window.mechaflowProject ? 'Save' : 'Download';

  const title = `Print file of ${part.name}`;
  return <section ref={panel} className="precision-queue study-panel print-panel" aria-label={title} tabIndex={-1}>
    <div className="queue-heading">
      <h2>{title}</h2>
      <button type="button" className="panel-close" aria-label="Close print file" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      {built.state === 'building' ? <p className="study-empty" role="status">Making the mesh…</p>
        : built.state === 'failed' ? <div className="print-unavailable" role="alert">
          <p><strong>There is no file to make.</strong> {built.message}</p>
          <button type="button" onClick={retry}>Try again</button>
        </div>
          : <>
            <p className="print-stands">
              {isPrintSetup(setup) ? `Stands as set for printing, ${directionText(setup.buildDirection)} up:` : 'Stands as modeled, Z up:'}
              {' '}<strong>{units.prose(`${built.file.sizeMm.map(short).join(' × ')} mm`)}</strong>.
            </p>
            {isPrintSetup(setup) && <button type="button" className="print-link" onClick={onSetup}>Change which way up</button>}
            {locked && <p className="study-reason">Finish the sketch to see its change here.</p>}

            {notes.length > 0 && <section className="export-notes" aria-label="Before you print" role="status">
              <h3>Before you print</h3>
              <ul>{notes.map(note => <li key={note.text} className={`is-${note.state}`}>{note.text}</li>)}</ul>
              <p className="study-reason">{worn ? 'None of these stops the file.' : 'The file is still made.'} This only says what has not been shown to be right.</p>
            </section>}

            <h3>Mesh check</h3>
            <MeshChecks file={built.file} />

            {worn && <WornCheck gate={worn} reasonId={wornReason} disabled={locked} />}

            <h3>{verb} the mesh</h3>
            <div className="print-actions">
              <button type="button" className="is-primary" disabled={Boolean(blockedBy)} aria-describedby={blockedBy} onClick={() => void save('3mf', built.file)}>{verb} 3MF</button>
              <button type="button" disabled={Boolean(blockedBy)} aria-describedby={blockedBy} onClick={() => void save('stl', built.file)}>{verb} STL</button>
            </div>
            <p className="study-reason">3MF states millimetres and keeps which way up the part stands. STL has no unit: it is written in millimetres, already standing.</p>
            {problem && <p className="study-problem" role="alert">{problem}</p>}

            <h3>Slicer</h3>
            <Slicer api={api} part={part} name={part.name} file={built.file} settings={built.settings} fileKey={key} process={setup?.process} announce={announce} worn={worn !== null} blockedBy={blockedBy} />
          </>}
    </div>
  </section>;
}
