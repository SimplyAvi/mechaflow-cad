/* One choice out of a few, shown side by side and read as a radio group: arrow keys move
 * within it, and a screen reader hears its name and the option that is on. */

import { useId } from 'react';
import './shopParts.css';

export function ChoiceSwitch<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return <fieldset className="shop-switch">
    <legend>{label}</legend>
    <div className="shop-switch-options">
      {options.map(option => <label key={option.value}>
        <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
        {option.label}
      </label>)}
    </div>
  </fieldset>;
}
