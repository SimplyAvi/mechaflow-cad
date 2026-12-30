/* The side of the arms, or of the legs, a design is for: left, right or both. A fieldset of radios as the measure page's Which arm. */
import type { SideChoice } from './sides';

const CHOICES = [['left', 'Left'], ['right', 'Right'], ['both', 'Both']] as const;

export function SideChoose({ id, legend, value, onChange, disabled }: { id: string; legend: string; value: SideChoice; onChange: (side: SideChoice) => void; disabled?: boolean }) {
  return <fieldset className="person-side" disabled={disabled}>
    <legend>{legend}</legend>
    {CHOICES.map(([choice, label]) => <label key={choice}>
      <input type="radio" name={id} value={choice} checked={value === choice} onChange={() => onChange(choice)} />
      {label}
    </label>)}
  </fieldset>;
}
