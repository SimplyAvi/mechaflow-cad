/* The ways up a print was compared in, best first, each with what it costs. */

import { useState } from 'react';
import type { Vec3 } from '../precision/model';
import { hoursText } from '../precision/printing';
import { orientationAdvice, type Orientation } from './orientation';
import './print.css';

const short = (value: number) => Number(value.toPrecision(3));
/** Ways shown before asking for the rest. */
const SHOWN = 3;

export function OrientationList({ options, needsSupport, locked, onUse }: {
  options: Orientation[];
  /** False for a process that needs no support, such as printing in powder. */
  needsSupport: boolean;
  locked: boolean;
  onUse: (direction: Vec3) => void;
}) {
  const [all, setAll] = useState(false);
  // The current way is always in sight.
  const shown = all ? options : options.filter((option, index) => index < SHOWN || option.current);
  return <>
    <p className="print-advice">{orientationAdvice(options)}</p>
    <ul className="print-ways" aria-label="Ways up">{shown.map(option => <li key={option.name} className={option.current ? 'is-current' : undefined} aria-current={option.current || undefined}>
      <h4>{option.name}{option.current && ' · now'}</h4>
      {!option.fits ? <p>Does not fit the printer.</p> : <>
        <p>{!needsSupport ? 'No support needed' : option.supportMm2 > 0.5 ? `Support under ${short(option.supportMm2)} mm²` : 'No support'}, {short(option.bedMm2)} mm² on the bed</p>
        <p>{short(option.sizeMm[2])} mm tall, {option.layers} {option.layers === 1 ? 'layer' : 'layers'}{option.estimate && `, ${hoursText(option.estimate.hours[0])} to ${hoursText(option.estimate.hours[1])}`}</p>
      </>}
      {!option.current && option.fits && <button type="button" disabled={locked} aria-label={`Print ${option.name}`} onClick={() => onUse(option.direction)}>Use</button>}
    </li>)}</ul>
    {options.length > shown.length && <button type="button" className="print-more" onClick={() => setAll(true)}>Show all {options.length} ways</button>}
    <p className="study-reason">A print is weaker across its layers than along them, so check a loaded part in its study before turning it.</p>
  </>;
}
