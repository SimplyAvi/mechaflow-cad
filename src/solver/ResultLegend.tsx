/* The color key on the viewport, and the value under the pointer. */

import { useEffect, useState } from 'react';
import type { SolveResult } from './api';
import { useUnits } from '../units/UnitsContext';
import { ABOVE_SCALE, aboveScale, convergenceText, fieldNames, fieldUnit, materialText, quantity, RAMP, safetyBands, scaleFigure, scaleTop, type Field, type Verdict } from './field';
import { markLines, type StudyMark } from './studyMarks';
import './solver.css';

export interface Probe { x: number; y: number; value: number; nearHeldEdge: boolean }

/** Carries the value under the pointer from the viewport to its label, so that
 * moving the pointer redraws the label and not the workspace. */
export function probeChannel() {
  let listener: ((probe: Probe | null) => void) | null = null;
  return {
    publish: (probe: Probe | null) => listener?.(probe),
    subscribe(next: (probe: Probe | null) => void) {
      listener = next;
      return () => { if (listener === next) listener = null; };
    },
  };
}
export type ProbeChannel = ReturnType<typeof probeChannel>;

export function ResultLegend({ result, name, field, deform, required, verdict, marks, probes, onClose }: {
  result: SolveResult;
  /** The part or component solved. */
  name: string;
  field: Field;
  deform: number;
  /** The safety factor the project asks for, which the safety bands follow. */
  required: number;
  /** Whether the part holds, or null while it cannot be told. */
  verdict: Verdict | null;
  /** What is held and what loads the part, as drawn on it. */
  marks: StudyMark[];
  probes: ProbeChannel;
  onClose: () => void;
}) {
  const units = useUnits();
  const [probe, setProbe] = useState<Probe | null>(null);
  useEffect(() => probes.subscribe(setProbe), [probes]);
  // Stress past the top of the scale has a color and a row of its own, and the marker is where it peaks.
  const above = field === 'stress' ? aboveScale(result) : null;
  const peak = field === 'stress' ? above?.max ?? result.summary.max_von_mises_mpa : field === 'displacement' ? result.summary.max_displacement_mm : result.summary.min_safety_factor!;
  // Displacement has no singularity at a held edge; stress and safety factor do.
  const edge = field === 'displacement' ? null : result.summary.held_edge;
  const atEdge = field === 'stress' ? edge?.max_von_mises_mpa : edge?.min_safety_factor;
  // Only worth saying where the colors there run past the figure reported. Stress above the
  // scale is already said in its own row.
  const past = !above && atEdge != null && (field === 'stress' ? atEdge > peak : atEdge < peak);
  const lines = markLines(marks);
  return <>
    <section className="result-legend" aria-label={`Color key: ${fieldNames[field]}`} data-workspace-overlay="true">
      <div className="result-legend-head">
        <h2>{fieldNames[field]}{field !== 'safety' && <span> ({fieldUnit(field, units)})</span>}</h2>
        <button type="button" aria-label="Hide result colors" onClick={onClose}>×</button>
      </div>
      {verdict && <p className={`result-verdict${verdict.holds === null ? '' : verdict.holds ? ' is-holds' : ' is-fails'}`}>{verdict.text}</p>}
      <p className="result-legend-source"><strong>Solver result</strong> · {name}</p>
      <p className="result-material"><span>Material</span> {materialText(result)}</p>
      {field === 'safety' ? <ul className="result-bands">
        {safetyBands(required).map(band => <li key={band.label}>
          <span style={{ background: band.color }} />
          {/* A printed part does not yield first: it can crack between layers. */}
          {result.material.layers && band.below === 1 ? 'Below 1: over strength' : band.label}
        </li>)}
      </ul> : <>
        <div className="result-ramp" style={{ background: `linear-gradient(to right, ${RAMP.join(', ')})` }} />
        <div className="result-ticks"><span>0</span><span>{scaleFigure(scaleTop(result, field) / 2, field, units)}</span><span>{scaleFigure(scaleTop(result, field), field, units)}</span></div>
        {above && <ul className="result-bands result-above">
          <li><span style={{ background: ABOVE_SCALE }} />Above {quantity(scaleTop(result, field), field, units)}: up to {quantity(above.max, field, units)}{above.nearHeldEdge && ', at a held edge (a singularity)'}</li>
        </ul>}
      </>}
      <p className="result-peak"><span aria-hidden="true" />{field === 'safety' ? 'Lowest' : 'Highest'} {quantity(peak, field, units)}{edge && !above && ' away from held edges'}, marked on the part</p>
      {above && <p className="result-peak-note">The scale ends at the highest stress away from held edges, {quantity(result.summary.max_von_mises_mpa, 'stress', units)}.</p>}
      {past && <p className="result-peak">Colors at held edges include the singularity: {field === 'safety' ? 'down' : 'up'} to {quantity(atEdge, field, units)}</p>}
      {field !== 'displacement' && result.convergence.converged !== true && <p className="result-unsettled">{convergenceText(result)}</p>}
      {field !== 'displacement' && result.summary.held_face?.possibly_optimistic && <p className="result-unsettled">Possibly optimistic at the held face</p>}
      {deform > 0 && <p className="result-peak">Movement drawn ×{deform}</p>}
      {lines.length > 0 && <ul className="result-loads" aria-label="Held and loaded">
        {lines.map(line => <li key={line.text} className={`is-${line.kind}`}>{line.text}</li>)}
      </ul>}
    </section>
    {probe && <div className="result-probe" style={{ left: probe.x, top: probe.y }} aria-hidden="true">{quantity(probe.value, field, units)}{probe.nearHeldEdge && field !== 'displacement' && ' · held edge, singular'}</div>}
  </>;
}
