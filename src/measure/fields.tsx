/* What the sections of the Measure panel share. */
import { useEffect, useId, useRef, useState } from 'react';
import type { Units } from '../units/units';

/** A length typed into a cell, stored in millimetres as it is typed. What cannot be read stays in
 * the field, marked, and is not stored. */
export function LengthField({ label, value, units, disabled, invalid, placeholder, describedBy, onType, onRefused, onLeave }: {
  label: string; value: number | null; units: Units; disabled: boolean; invalid?: boolean; placeholder?: string; describedBy?: string;
  onType: (mm: number | null) => void;
  /** Whether the field now holds text that was not stored. */
  onRefused?: (refused: boolean) => void; onLeave?: () => void;
}) {
  /** What is in the field while it differs from the stored number as written. */
  const [draft, setDraft] = useState<{ text: string; stored: number | null } | null>(null);
  // The stored number changing under the field, by Undo or a new unit, replaces what was typed.
  if (draft && draft.stored !== value) setDraft(null);
  // No finer than a tape reads, so a reading taken in the other unit is not a string of figures.
  const text = draft?.text ?? (value === null ? '' : String(Number(Number(units.value('length', value)).toFixed(units.system === 'us' ? 3 : 1))));
  const read = text.trim() ? units.parse('length', text) : null;
  const unreadable = read !== null && (!read.ok || read.value < 0);
  return <input type="text" inputMode="decimal" autoComplete="off" aria-label={label} value={text} placeholder={placeholder} disabled={disabled}
    aria-invalid={invalid || unreadable || undefined} aria-describedby={describedBy}
    onChange={event => {
      const typed = event.target.value;
      const next = typed.trim() ? units.parse('length', typed) : null;
      const refused = next !== null && !(next.ok && next.value >= 0 && next.value <= 100000);
      const stored = refused ? value : next?.ok ? next.value : null;
      setDraft({ text: typed, stored });
      if (stored !== value) onType(stored);
      onRefused?.(refused);
    }}
    onBlur={() => { if (!unreadable) { setDraft(null); onRefused?.(false); } onLeave?.(); }} />;
}

/** Before anything edited by hand is replaced. The answer is null to change nothing. */
export function AskReplace({ question, onAnswer }: { question: string; onAnswer: (replaceEdited: boolean | null) => void }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('button')?.focus(); }, []);
  return <div ref={box} className="measure-ask" role="group" aria-labelledby={id}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onAnswer(null); } }}>
    <p id={id}>{question}</p>
    <div className="measure-actions">
      <button type="button" onClick={() => onAnswer(false)}>Keep my edits</button>
      <button type="button" onClick={() => onAnswer(true)}>Replace them too</button>
      <button type="button" onClick={() => onAnswer(null)}>Cancel</button>
    </div>
  </div>;
}
