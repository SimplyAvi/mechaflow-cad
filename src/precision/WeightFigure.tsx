/* How a weight is shown: the figure, what it rests on, and what is not counted. A weight
 * never appears without its basis, and a total never reads as the whole when planned parts
 * are not in it. The figures go through the project's unit system (src/units). */

import { useId } from 'react';
import { type MassRollUp, type Weight, weightBasisNames } from './massProperties';
import { type Units } from '../units/units';
import { FDM_SHELL_MM } from './printedMaterial';
import { FigureWorking } from './FigureWorking';

const grams = (kg: number, units: Units) => units.text('mass', kg, { digits: 4 });

/** The line under a weight that says what it rests on. */
export function weightNote(weight: Weight, units: Units): string {
  const { beside } = weight;
  if (weight.basis === 'printed') {
    return `${weight.infillPercent}% infill inside a ${units.text('length', FDM_SHELL_MM)} shell${beside ? '' : ', which is as heavy as solid'}.`;
  }
  if (weight.basis === 'measured') {
    return beside ? `You weighed it. The model calculates ${grams(beside.kg, units)} (${beside.basis === 'printed' ? 'printed estimate' : 'solid'}).` : 'You weighed it.';
  }
  if (weight.basis === 'published') return 'What the library publishes for this part.';
  if (weight.basis === 'estimated') return 'Estimated by the library from its size as solid steel. No mass is published for it.';
  return 'Solid material, the part’s volume times its density.';
}

/** A weight and its basis, on one row of a list of facts. */
export function WeightValue({ weight, units }: { weight: Weight; units: Units }) {
  return <>
    {grams(weight.kg, units)}
    <span className="weight-basis" data-basis={weight.basis}>{weightBasisNames[weight.basis]}</span>
    {weight.beside?.basis === 'solid' && weight.basis === 'printed' && <span className="weight-beside">{grams(weight.beside.kg, units)} if solid</span>}
  </>;
}

/** Says how many planned parts a total counts, and which it leaves out. */
export function PlanCoverageNote({ rollUp }: { rollUp: MassRollUp }) {
  const { plan } = rollUp, id = useId();
  if (!plan) return null;
  if (!plan.notCounted.length) return <p className="weight-coverage" role="status">Counts all {plan.planned} planned {plan.planned === 1 ? 'part' : 'parts'}.</p>;
  return <div className="weight-coverage is-partial">
    <p role="status" id={id}>Counts {plan.counted} of {plan.planned} planned parts. {plan.notCounted.length} not counted yet: not placed, or no weight known.</p>
    <details>
      <summary aria-describedby={id}>Which parts</summary>
      <ul>{plan.notCounted.map((name, index) => <li key={`${name}:${index}`}>{name}</li>)}</ul>
    </details>
  </div>;
}

/** What a total rests on: how many components on each basis. */
export function basisSummary(rollUp: MassRollUp): string {
  const parts = (Object.keys(weightBasisNames) as (keyof typeof weightBasisNames)[])
    .filter(basis => rollUp.bases[basis].count)
    .map(basis => `${rollUp.bases[basis].count} ${weightBasisNames[basis].toLowerCase()}`);
  return parts.length ? `Counted: ${parts.join(', ')}.` : '';
}

/** The steps a weight was worked out in, under the source that says what kind of figure it is. */
export function WeightWorking({ weight, units }: { weight: Weight; units: Units }) {
  const source = weight.basis === 'measured' ? 'Your word' : weight.basis === 'published' ? 'Published by the library' : weight.basis === 'estimated' ? 'Estimated by the library' : 'Hand calculation';
  const steps = weight.basis === 'published' || weight.basis === 'estimated' ? [weightNote(weight, units)] : weight.steps;
  return <FigureWorking source={source} steps={steps} units={units} />;
}
