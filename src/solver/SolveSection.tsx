/* The solving half of a study: whether the solver can run, a run's progress, and
 * what it found, with the inputs and versions behind every number. Only CalculiX
 * output is shown here; nothing in this section is estimated by the app. */

import { useEffect, useState } from 'react';
import { useUnits } from '../units/UnitsContext';
import type { Quantity } from '../units/units';
import type { MeshDensity, SolveLoad, SolveResult } from './api';
import { saveFile } from '../print/saveFile';
import { directionText } from '../precision/printing';
import { caveats, convergenceText, exaggeration, fieldNames, fieldsOf, heldEdgeText, heldFaceText, provenanceWords, readWhere, safetyBasis, safetyText, valueText, type Field } from './field';
import type { Prepared } from './spec';
import type { Solver, SolveState } from './useSolver';
import './solver.css';

/** How the result is drawn on the part. */
export interface ResultDisplay { shown: boolean; field: Field; deformed: boolean }

const STAGES = [
  ['exporting', 'Exporting the exact geometry'],
  ['meshing', 'Meshing with Gmsh'],
  ['solving', 'Solving with CalculiX'],
  ['checking', 'Checking against coarser meshes'],
  ['reading', 'Reading the results'],
] as const;
const densities: [MeshDensity, string][] = [['coarse', 'Coarse (quicker)'], ['medium', 'Medium'], ['fine', 'Fine (slower)']];
const loadQuantity: Record<SolveLoad['kind'], Quantity> = { force: 'force', moment: 'torque', gravity: 'acceleration' };
const INSTALL = 'pip install -e .';
const START = 'python -m mechaflow_api';

function Progress({ state, onCancel }: { state: Extract<SolveState, { phase: 'running' }>; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // A queued run waits for the one before it, between export and meshing.
  const at = state.stage === 'queued' ? 1 : STAGES.findIndex(([stage]) => stage === state.stage);
  return <div className="solve-progress">
    <ol>
      {STAGES.map(([stage, label], i) => <li key={stage} className={i < at ? 'is-done' : i === at ? 'is-current' : undefined} aria-current={i === at ? 'step' : undefined}>
        {state.stage === 'queued' && i === at ? 'Waiting for another solve to finish' : label}
      </li>)}
    </ol>
    <div className="solve-progress-foot">
      <span aria-hidden="true">{Math.max(0, Math.round((now - state.startedAt) / 1000))} s</span>
      <button type="button" onClick={onCancel}>Cancel solve</button>
    </div>
  </div>;
}

function Unavailable({ solver }: { solver: Solver }) {
  const { availability } = solver;
  if (availability.state === 'checking') return <p className="solve-note">Looking for the solver…</p>;
  if (availability.state === 'answered' && availability.status.available) return null;
  const missing = availability.state === 'answered' ? availability.status.tools.filter(tool => !tool.available) : [];
  return <div className="solve-unavailable">
    {availability.state === 'unreachable' ? <>
      <p><strong>The solver service is not running.</strong> {availability.message}</p>
      <p><code>npm start</code> runs it once the Python backend is installed with <code>{INSTALL}</code>. Or start it yourself with <code>{START}</code> and set <code>VITE_SOLVER_API_URL</code>. See docs/part-solver.md.</p>
    </> : <>
      <p><strong>{missing.map(tool => tool.name).join(' and ')} {missing.length === 1 ? 'is' : 'are'} not installed.</strong> No solve can run, and nothing is estimated in its place.</p>
      <ul>{missing.map(tool => <li key={tool.name}>{tool.name}: {tool.install}</li>)}</ul>
    </>}
    <button type="button" onClick={() => void solver.check()}>Check again</button>
  </div>;
}

/** The figure on each mesh, beside what the held edge computed on it. */
function Convergence({ result }: { result: SolveResult }) {
  const { convergence, summary } = result;
  const { levels, converged, note } = convergence;
  const units = useUnits();
  const bySafety = summary.min_safety_factor !== null;
  const text = (value: number | null) => value === null ? '-' : bySafety ? safetyText(value) : units.fixed('stress', value);
  const edged = summary.held_edge !== null;
  return <div className="solve-convergence">
    <p className={converged ? 'is-settled' : 'is-unsettled'}><span aria-hidden="true">{converged ? '✓' : '!'}</span>{convergenceText(result)}</p>
    {note && <p className="solve-note">{note}</p>}
    {levels.length > 1 && <table>
      <caption>{bySafety ? 'Lowest safety factor' : 'Highest von Mises stress'} on each mesh</caption>
      <thead><tr><th scope="col">Elements</th><th scope="col">{edged ? 'Reported' : 'Whole part'}</th>{edged && <th scope="col">At held edges</th>}</tr></thead>
      <tbody>{levels.map((level, i) => <tr key={i} className={i === levels.length - 1 ? 'is-result' : undefined}>
        <th scope="row">{level.elements.toLocaleString('en-US')}{i === levels.length - 1 && <span> (this result)</span>}</th>
        <td>{text(bySafety ? level.min_safety_factor : level.max_von_mises_mpa)}</td>
        {edged && <td>{text(bySafety ? level.held_edge_min_safety_factor : level.held_edge_max_von_mises_mpa)}</td>}
      </tr>)}</tbody>
    </table>}
  </div>;
}

function Result({ state, stale, display, onDisplay, file }: {
  state: Extract<SolveState, { phase: 'solved' }>;
  stale: boolean;
  display: ResultDisplay;
  onDisplay: (display: ResultDisplay) => void;
  file: (path: string) => Promise<Uint8Array<ArrayBuffer>>;
}) {
  const [saved, setSaved] = useState('');
  const { result } = state;
  const { summary, material, mesh } = result;
  const { layers } = material;
  const units = useUnits();
  const basis = safetyBasis(result, units);
  const where = readWhere(result, units);
  const edge = heldEdgeText(result, units);
  const face = heldFaceText(result, units);
  const mpa = (value: number | null) => value === null ? 'Not recorded' : units.fixed('stress', value);
  const factor = exaggeration(result);
  const vector = (load: SolveLoad) => `(${load.vector.map(value => units.figure(loadQuantity[load.kind], value)).join(', ')}) ${units.unit(loadQuantity[load.kind])}`;
  return <article className={`solve-result${stale ? ' is-stale' : ''}`} aria-label={stale ? 'Out of date solver result' : 'Solver result'}>
    <div className="solve-result-head">
      <h4>{stale ? 'Out of date solver result' : 'Solver result'}</h4>
      <span>{result.solver} {result.solver_version}</span>
    </div>
    <dl className="solve-summary">
      <div><dt>Max von Mises stress</dt><dd>{units.fixed('stress', summary.max_von_mises_mpa)}</dd></div>
      <div><dt>Max displacement</dt><dd>{units.fixed('length', summary.max_displacement_mm)}</dd></div>
      <div><dt>Min safety factor</dt><dd>{summary.min_safety_factor === null ? 'No strength recorded' : safetyText(summary.min_safety_factor)}</dd></div>
    </dl>
    {face?.optimistic && <div className="solve-optimistic">
      <p><span aria-hidden="true">!</span><strong>Possibly optimistic at the held face</strong></p>
      <p>{face.text}</p>
    </div>}
    {where && <p className="solve-note">{where}</p>}
    {face && !face.optimistic && <p className="solve-note">{face.text}</p>}
    {basis && <p className="solve-note">{basis}</p>}
    {edge && <div className="solve-singular">
      <p><strong>Singularity at held edges:</strong> {edge}</p>
      <p>From CalculiX. It rises as the mesh is refined, so it is not a figure to design to.</p>
    </div>}
    <Convergence result={result} />

    {!stale && <fieldset className="solve-display">
      <legend>Show on the part</legend>
      <label><input type="checkbox" checked={display.shown} onChange={event => onDisplay({ ...display, shown: event.target.checked })} /> Color the part by result</label>
      <div className="solve-fields">
        {fieldsOf(result).map(field => <label key={field}>
          <input type="radio" name="solve-field" checked={display.field === field} disabled={!display.shown} onChange={() => onDisplay({ ...display, field })} />
          {fieldNames[field]}
        </label>)}
      </div>
      {factor > 1 && <label><input type="checkbox" checked={display.deformed} disabled={!display.shown} onChange={event => onDisplay({ ...display, deformed: event.target.checked })} /> Exaggerate movement ×{factor}</label>}
    </fieldset>}

    <ul className="solve-warnings">
      {caveats(result, state.notes).map(caveat => <li key={caveat}>{caveat}</li>)}
    </ul>

    <details className="solve-inputs">
      <summary>Solver inputs and versions</summary>
      <dl>
        <div><dt>Analysis</dt><dd>{result.analysis}</dd></div>
        <div><dt>Solver</dt><dd>{result.solver} {result.solver_version}</dd></div>
        <div><dt>Mesher</dt><dd>{result.mesher} {result.mesher_version}</dd></div>
        <div><dt>Mesh</dt><dd>{mesh.density}, {units.text('length', mesh.element_size_mm)}: {mesh.elements.toLocaleString('en-US')} elements, {mesh.nodes.toLocaleString('en-US')} nodes, {mesh.element_type}</dd></div>
        <div><dt>Material</dt><dd>{material.name} ({material.confidence.replaceAll('_', ' ')} values)</dd></div>
        {layers && <div><dt>Printing</dt><dd>{layers.process}, layers stacked toward {directionText(layers.build_direction)}{layers.infill_percent !== null && `, ${layers.infill_percent}% infill (solved as solid)`}</dd></div>}
        <div><dt>Young’s modulus</dt><dd>{units.text('stress', material.elastic_modulus_mpa)}{layers && ` within a layer, ${units.text('stress', layers.across_modulus_mpa)} across`}</dd></div>
        <div><dt>Poisson ratio</dt><dd>{material.poisson_ratio}</dd></div>
        <div><dt>Density</dt><dd>{units.text('density', material.density_kg_m3, { digits: 4 })}</dd></div>
        {layers
          ? <div><dt>Strength</dt><dd>{mpa(layers.in_layer_strength_mpa)} within a layer, {mpa(layers.across_strength_mpa)} across (assumed)</dd></div>
          : <div><dt>Yield strength</dt><dd>{mpa(material.yield_strength_mpa)}</dd></div>}
        <div><dt>Solved</dt><dd>{new Date(result.solved_at).toLocaleString()} in {valueText(result.duration_s)} s</dd></div>
      </dl>
      <h5>Held still (all directions)</h5>
      <ul>{result.fixtures.map(fixture => <li key={fixture.face_key}>{fixture.face_label}: {fixture.name}</li>)}</ul>
      <h5>Loads, in the part’s axes</h5>
      <ul>{result.loads.map(load => <li key={load.name + vector(load)}>{load.name}: {vector(load)}, {load.face_label ? `spread over the ${load.face_label.toLowerCase()}` : 'on the whole part'} ({provenanceWords[load.provenance]})</li>)}</ul>
      {material.notes.length > 0 && <><h5>Material notes</h5><ul>{material.notes.map(note => <li key={note}>{note}</li>)}</ul></>}
      {result.files.length > 0 && <p className="solve-files">
        {result.files.map(kept => <button key={kept.name} type="button" className="solve-file" onClick={() => {
          setSaved('');
          file(kept.url).then(bytes => saveFile(kept.name, bytes, 'application/octet-stream'))
            .then(message => setSaved(message ?? ''), (error: Error) => setSaved(`Could not save ${kept.name}: ${error.message}`));
        }}>Save {kept.name}</button>)}
        <span aria-live="polite">{saved}</span>
      </p>}
    </details>
  </article>;
}

export function SolveSection({ solver, prepared, state, density, onDensity, locked, onSolve, onCancel, display, onDisplay }: {
  solver: Solver;
  /** Null while the study is not a complete definition. */
  prepared: Prepared | null;
  state: SolveState | undefined;
  density: MeshDensity;
  onDensity: (density: MeshDensity) => void;
  locked: boolean;
  onSolve: () => void;
  onCancel: () => void;
  display: ResultDisplay;
  onDisplay: (display: ResultDisplay) => void;
}) {
  const spec = prepared && 'spec' in prepared ? prepared.spec : null;
  const running = state?.phase === 'running';
  const solved = state?.phase === 'solved' ? state : null;
  const stale = Boolean(solved) && solved!.fingerprint !== spec?.fingerprint;
  const ready = solver.availability.state === 'answered' && solver.availability.status.available;
  // A failure of an earlier definition says nothing about this one.
  const failure = state?.phase === 'failed' && state.fingerprint === spec?.fingerprint ? state : null;
  if (!prepared && !solved && !running) return null;

  return <section className="solve-section" aria-label="Solve">
    <h3>Solve</h3>
    {prepared && !running && <Unavailable solver={solver} />}
    {prepared && 'blocker' in prepared && <p className="study-problem">{prepared.blocker}</p>}
    {running ? <Progress state={state} onCancel={onCancel} /> : spec && ready && <div className="solve-start">
      <label>Mesh
        <select value={density} onChange={event => onDensity(event.target.value as MeshDensity)}>
          {densities.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button type="button" disabled={locked} onClick={onSolve}>{solved ? 'Solve again' : 'Solve'}</button>
    </div>}
    {failure && <div className="solve-error" role="alert">
      <p><strong>No result.</strong> {failure.message}</p>
      {failure.detail && <details><summary>Solver log</summary><pre>{failure.detail}</pre></details>}
    </div>}
    {solved && !running && <Result state={solved} stale={stale} display={display} onDisplay={onDisplay} file={solver.file} />}
  </section>;
}
