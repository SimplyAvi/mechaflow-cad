/* The color key on the viewport, and the value under the pointer. */

import { useEffect, useState } from 'react';
import type { SolveResult } from './api';
import { fieldNames, quantity, RAMP, SAFETY_BANDS, scaleTop, type Field } from './field';
import './solver.css';

export interface Probe { x: number; y: number; value: number }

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

export function ResultLegend({ result, name, field, deform, probes, onClose }: {
  result: SolveResult;
  /** The part or component solved. */
  name: string;
  field: Field;
  deform: number;
  probes: ProbeChannel;
  onClose: () => void;
}) {
  const [probe, setProbe] = useState<Probe | null>(null);
  useEffect(() => probes.subscribe(setProbe), [probes]);
  const peak = field === 'stress' ? result.summary.max_von_mises_mpa : field === 'displacement' ? result.summary.max_displacement_mm : result.summary.min_safety_factor!;
  return <>
    <section className="result-legend" aria-label={`Color key: ${fieldNames[field]}`} data-workspace-overlay="true">
      <div className="result-legend-head">
        <h2>{fieldNames[field]}{field !== 'safety' && <span> ({field === 'stress' ? 'MPa' : 'mm'})</span>}</h2>
        <button type="button" aria-label="Hide result colors" onClick={onClose}>×</button>
      </div>
      <p className="result-legend-source"><strong>Solver result</strong> · {name}</p>
      {field === 'safety' ? <ul className="result-bands">
        {SAFETY_BANDS.map(band => <li key={band.label}>
          <span style={{ background: band.color }} />
          {/* A printed part does not yield first: it can crack between layers. */}
          {result.material.layers && band.below === 1 ? 'Below 1: over strength' : band.label}
        </li>)}
      </ul> : <>
        <div className="result-ramp" style={{ background: `linear-gradient(to right, ${RAMP.join(', ')})` }} />
        <div className="result-ticks"><span>0</span><span>{quantity(scaleTop(result, field) / 2, field).split(' ')[0]}</span><span>{quantity(scaleTop(result, field), field).split(' ')[0]}</span></div>
      </>}
      <p className="result-peak"><span aria-hidden="true" />{field === 'safety' ? 'Lowest' : 'Highest'} {quantity(peak, field)}, marked on the part</p>
      {deform > 0 && <p className="result-peak">Movement drawn ×{deform}</p>}
    </section>
    {probe && <div className="result-probe" style={{ left: probe.x, top: probe.y }} aria-hidden="true">{quantity(probe.value, field)}</div>}
  </>;
}
