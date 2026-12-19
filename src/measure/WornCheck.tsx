/* The note on a worn part and the box that has to be ticked before a file of it is made. */
import { useId } from 'react';
import './measure.css';
import { WORN_NOTE, WORN_TICK, type WornGate } from './worn';

/** `reasonId` names the line saying why the file buttons are off, for their `aria-describedby`. */
export function WornCheck({ gate, reasonId, disabled }: { gate: WornGate; reasonId: string; disabled?: boolean }) {
  const title = useId();
  return <section className="worn-check" aria-labelledby={title}>
    <h3 id={title}>Before anyone wears this</h3>
    <p>{WORN_NOTE}</p>
    <label>
      <input type="checkbox" checked={gate.checked} disabled={disabled} onChange={event => gate.onChange(event.target.checked)} />
      {WORN_TICK}
    </label>
    {!gate.checked && <p id={reasonId} className="worn-reason">Tick this to make the file.</p>}
  </section>;
}
