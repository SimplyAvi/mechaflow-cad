/* A pick list for the plant's narrow side column that shows the chosen option whole. */
import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import './pick.css';

export interface PickOption {
  value: string;
  label: string;
}

/** A failure or drill, named after its station and machine, often runs past the side column's width, and a closed list
 * draws one line only: the list lies unseen over a face that draws the chosen option whole, on as many lines as it
 * needs. The list is named by the caption alone, since the label also holds the face's words. */
export function PickList({ caption, value, options, onChange }: {
  caption: string;
  value: string;
  options: PickOption[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  const chosen = options.find(option => option.value === value);
  return <label className="plant-pick-field"><span id={id}>{caption}</span>
    <span className="plant-pick">
      <select aria-labelledby={id} value={value} onChange={event => onChange(event.target.value)}>
        <option value="">Choose</option>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <span className="plant-pick-face" aria-hidden="true"><span>{chosen?.label ?? 'Choose'}</span><ChevronDown size={14} /></span>
    </span>
  </label>;
}
