/* The seed the shift's chance runs from. The same seed replays the same shift, fault for fault; another seed gives
 * another shift. Starting from a seed begins the shift again. What typing brings up, the restart and why a seed was
 * refused, hangs under the field, so the toolbar it stands in keeps its row while a person types. */
import { useState, type FormEvent } from 'react';
import { RotateCcw } from 'lucide-react';

const HIGHEST = 999_999;

/** The seed a person typed: a whole number from 1 to 999,999, or null for anything else. */
export function seedFrom(typed: string): number | null {
  const text = typed.trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= 1 && value <= HIGHEST ? value : null;
}

export function SeedField({ seed, onRestart }: { seed: number; onRestart: (seed: number) => void }) {
  const [typed, setTyped] = useState(String(seed));
  const [refused, setRefused] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = seedFrom(typed);
    setRefused(next === null);
    if (next === null) return;
    setTyped(String(next));
    onRestart(next);
  };
  const changed = typed.trim() !== String(seed);
  return <form className="plant-seed" onSubmit={submit}>
    <label>
      <span>Seed</span>
      <input type="text" inputMode="numeric" value={typed} aria-invalid={refused} aria-describedby={refused ? 'plant-seed-refused' : 'plant-seed-hint'}
        onChange={event => { setTyped(event.target.value); setRefused(false); }} />
    </label>
    <span id="plant-seed-hint" className="plant-muted plant-seed-hint">Same seed, same shift</span>
    {(changed || refused) && <div className="plant-seed-below">
      {refused
        ? <span id="plant-seed-refused" role="alert" className="plant-seed-refused">A seed is a whole number from 1 to {HIGHEST.toLocaleString('en')}. The shift keeps seed {seed}.</span>
        : <button type="submit" className="plant-tool"><RotateCcw size={18} aria-hidden="true" /><span>Restart from this seed</span></button>}
    </div>}
  </form>;
}
