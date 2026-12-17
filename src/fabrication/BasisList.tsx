import { useUnits } from '../units/UnitsContext';
import type { DecisionBasis } from '../precision/documents';
import { basisKinds } from './basisKinds';
import './fabrication.css';

/** What a fabrication choice rests on, each kind named, with its source where it has one. */
export function BasisList({ basis }: { basis: DecisionBasis[] }) {
  const units = useUnits();
  return <ul className="basis-list">
    {basis.map((item, i) => <li key={i}>
      <span className={`basis-kind is-${item.kind}`}>{basisKinds[item.kind]}</span> {units.prose(item.text)}
      {item.source && <> <a href={item.source.url} target="_blank" rel="noreferrer">{item.source.title}</a></>}
    </li>)}
  </ul>;
}
