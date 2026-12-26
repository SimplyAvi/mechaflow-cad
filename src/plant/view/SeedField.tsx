/* The seed the shift's chance runs from. The same seed replays the same shift, fault for fault; another seed gives
 * another shift. Starting from a seed begins the shift again. */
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
  return <form className="plant-seed" onSubmit={submit}>
    <label>
      <span>Seed</span>
      <input type="text" inputMode="numeric" value={typed} aria-invalid={refused} aria-describedby="plant-seed-says"
        onChange={event => { setTyped(event.target.value); setRefused(false); }} />
    </label>
    {typed.trim() !== String(seed) && <button type="submit" className="plant-tool">
      <RotateCcw size={18} aria-hidden="true" /><span>Restart from this seed</span>
    </button>}
    {refused
      ? <span id="plant-seed-says" role="alert" className="plant-seed-refused">A seed is a whole number from 1 to {HIGHEST.toLocaleString('en')}. The shift keeps seed {seed}.</span>
      : <span id="plant-seed-says" className="plant-muted plant-seed-hint">Same seed, same shift</span>}
  </form>;
}
