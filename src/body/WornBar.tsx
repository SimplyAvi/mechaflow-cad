import { Backpack, PersonStanding, PersonWalking, type LucideIcon } from 'lucide-react';
import type { PersonSide } from './lifelike/joints';
import './body.css';

const TURNS: readonly { side: PersonSide; label: string; icon: LucideIcon }[] = [
  { side: 'front', label: 'Front', icon: PersonStanding },
  { side: 'side', label: 'Side', icon: PersonWalking },
  { side: 'back', label: 'Back', icon: Backpack },
];

/** Under the view cube while a person stands in the view wearing something: the way to turn them, since half of what
 * is worn is on their back. Each button says whose side it is, so it is not taken for the view's own Front and Back,
 * which are the drawing's axes. */
export function WornBar({ onTurn }: { onTurn: (side: PersonSide) => void }) {
  return <div className="worn-turn" role="group" aria-label="Turn the person" data-workspace-overlay="true">
    <span aria-hidden="true">Turn the person</span>
    {TURNS.map(({ side, label, icon: Icon }) => <button key={side} type="button" aria-label={`${label} of the person`} onClick={() => onTurn(side)}>
      <Icon aria-hidden="true" />{label}
    </button>)}
  </div>;
}
