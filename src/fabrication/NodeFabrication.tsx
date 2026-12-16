import { useId, useState } from 'react';
import { BasisList } from './BasisList';
import { nodeAdvice } from './nodeAdvice';

/** Ask how a part of the system tree might be made, before there is a model of it. */
export function NodeFabrication({ name, modeled }: { name: string; modeled: boolean }) {
  const id = useId();
  const [asked, setAsked] = useState(false);
  const advice = asked ? nodeAdvice(name) : null;
  return <div className="node-fabrication">
    <button type="button" aria-expanded={asked} aria-controls={asked ? id : undefined} onClick={() => setAsked(!asked)}>Recommend fabrication</button>
    {asked && (advice ? <article id={id} aria-label={`${advice.title}: ${name}`}>
      <h3>{advice.title}</h3>
      <p>Because {advice.because}</p>
      <BasisList basis={advice.basis} />
      <p className="system-note">This decides nothing: the process stays not decided. {modeled
        ? 'Solve a study of its part to get a recommendation, or choose the process on it.'
        : 'Model the part, give it a material and solve a study of it to get a recommendation.'}</p>
    </article> : <p id={id} role="status" className="system-note">
      Its name does not say how it is loaded or shaped. Model the part and solve a study of it to get a recommendation.
    </p>)}
  </div>;
}
