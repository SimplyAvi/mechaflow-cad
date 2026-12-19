/* The small fields of the Layout panel: a value applies on Enter or on leaving the field. */
import { Trash2 } from 'lucide-react';
import { useId, type KeyboardEvent, type ReactNode } from 'react';
import type { Quantity, Units } from '../units/units';

/** A figure typed into the drawing. It applies on Enter or on leaving the field, and shows the stored value again when refused. */
export function Figure({ label, quantity, value, units, disabled, empty, onApply }: {
  label: string; quantity: Quantity; value: number | null; units: Units; disabled: boolean;
  /** What an empty field says, and lets the value be cleared. */
  empty?: string; onApply: (value: number | null) => void;
}) {
  const shown = value === null ? '' : units.value(quantity, value);
  return <Entry label={`${label} (${units.unit(quantity)})`} shown={shown} disabled={disabled} empty={empty} onTyped={typed => {
    const read = units.read(quantity, typed, value ?? undefined);
    if (!typed && empty !== undefined) onApply(null);
    else if (read.ok) onApply(read.value);
  }} />;
}

/** A number with no unit of its own, such as a factor or a percentage. */
export function Plain({ label, value, min, max, disabled, empty, onApply }: {
  label: string; value: number | null; min: number; max: number; disabled: boolean; empty?: string; onApply: (value: number | null) => void;
}) {
  const shown = value === null ? '' : String(Number(value.toFixed(3)));
  return <Entry label={label} shown={shown} disabled={disabled} empty={empty} onTyped={typed => {
    const read = Number(typed);
    if (!typed) onApply(null);
    else if (read >= min && read <= max) onApply(read);
  }} />;
}

function Entry({ label, shown, disabled, empty, onTyped }: { label: string; shown: string; disabled: boolean; empty?: string; onTyped: (typed: string) => void }) {
  const id = useId();
  const apply = (field: HTMLInputElement) => {
    const typed = field.value.trim();
    if (typed === shown) return;
    onTyped(typed);
    field.value = shown;
  };
  return <label className="layout-field" htmlFor={id}>
    <span>{label}</span>
    <input key={shown} id={id} inputMode="decimal" autoComplete="off" defaultValue={shown} placeholder={empty} disabled={disabled}
      onBlur={event => apply(event.currentTarget)}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') { event.preventDefault(); apply(event.currentTarget); }
        // Escape takes back what was typed before anything else reads it.
        if (event.key === 'Escape' && event.currentTarget.value !== shown) { event.stopPropagation(); event.currentTarget.value = shown; }
      }} />
  </label>;
}

export function Name({ label, value, disabled, onApply }: { label: string; value: string; disabled: boolean; onApply: (value: string) => void }) {
  const id = useId();
  const apply = (field: HTMLInputElement) => {
    const typed = field.value.trim();
    if (typed && typed !== value) onApply(typed);
    field.value = value;
  };
  return <label className="layout-field is-wide" htmlFor={id}>
    <span>{label}</span>
    <input key={value} id={id} type="text" autoComplete="off" defaultValue={value} disabled={disabled}
      onBlur={event => apply(event.currentTarget)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); apply(event.currentTarget); } }} />
  </label>;
}

export function Selected({ title, removeLabel, locked, onRemove, children }: { title: string; removeLabel: string; locked: boolean; onRemove: () => void; children: ReactNode }) {
  return <section className="layout-selected" aria-label={title}>
    <header>
      <h3>{title}</h3>
      <button type="button" className="layout-icon" aria-label={removeLabel} disabled={locked} onClick={onRemove}><Trash2 aria-hidden="true" /></button>
    </header>
    {children}
  </section>;
}
