/* The parts of a panel's "will it hold" question: asked only when wanted, typed values kept as typed, and
 * the verdict. */
import { useState, type ReactNode } from 'react';
import type { Judgement } from '../library/shaftCheck';
import { useUnits } from '../units/UnitsContext';
import type { Quantity } from '../units/units';

/** A typed value of the check, kept as typed. Blank is not stated. */
export function Stated({ label, quantity, value, placeholder, onChange }: {
  label: string; quantity: Quantity; value: number | undefined; placeholder: string; onChange: (value: number | undefined) => void;
}) {
  const units = useUnits();
  const [text, setText] = useState(value ? units.value(quantity, value) : '');
  const read = text.trim() ? units.read(quantity, text, value) : null;
  const usable = (result: typeof read) => result?.ok && result.value > 0 && result.value <= 1e9 ? result.value : undefined;
  return <label className="panel-field">{label} ({units.unit(quantity)})
    <input value={text} inputMode="decimal" autoComplete="off" placeholder={placeholder} aria-invalid={read && usable(read) === undefined ? true : undefined}
      onChange={event => {
        setText(event.target.value);
        onChange(usable(event.target.value.trim() ? units.read(quantity, event.target.value, undefined) : null));
      }} />
  </label>;
}

/** The questions asked only when wanted: it opens itself where a load is already stated. */
export function Asked({ question, open, children }: { question: string; open: boolean; children: ReactNode }) {
  const [asked, setAsked] = useState(open);
  return <details className="panel-shear" open={asked} onToggle={event => {
    const opened = event.currentTarget.open;
    if (opened && !asked) event.currentTarget.scrollIntoView?.({ block: 'nearest' });
    setAsked(opened);
  }}>
    <summary>{question}</summary>
    {children}
  </details>;
}

export function Verdict({ result }: { result: Judgement | undefined }) {
  if (!result) return null;
  return <p className={result.state === 'fail' ? 'panel-problem' : 'panel-note'} role="status">
    {result.state === 'pass' ? 'Pass. ' : result.state === 'fail' ? 'Fail. ' : 'Not checked. '}{[result.why, result.caution].filter(Boolean).join(' ')}
  </p>;
}
