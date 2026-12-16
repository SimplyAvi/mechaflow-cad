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
      <p className="system-note">{modeled
        ? 'Its modeled part gets fuller recommendations: open the part and choose Recommend fabrication.'
        : 'Model the part and give it a material for process, heat treatment, finish and marking.'}</p>
    </article> : <p id={id} role="status" className="system-note">
      Its name does not say how it is loaded or shaped. Model the part and give it a material to get a recommendation.
    </p>)}
  </div>;
}
