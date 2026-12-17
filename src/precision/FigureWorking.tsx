/* A figure's working, one click away: where it comes from on the ladder a learner climbs (analysis
 * result, hand calculation, rule of thumb, your word) and the steps it took, one each. A figure
 * never appears here without its source, in the project's units. */
import type { Units } from '../units/units';

export function FigureWorking({ source, steps, units }: { source: string; steps: string[]; units: Units }) {
  if (!steps.length) return null;
  return <details className="figure-working">
    <summary>How it was worked out</summary>
    <p className="figure-source"><span>Source</span> {source}</p>
    <ol>{steps.map((step, index) => <li key={index}>{units.prose(step)}</li>)}</ol>
  </details>;
}
