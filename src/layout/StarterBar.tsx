/* A starter drawing in hand: what it is, how to put it down, and how to let it go. */

export function StarterBar({ name, onPlace, onCancel }: { name: string; onPlace: () => void; onCancel: () => void }) {
  return <section className="placement-bar" aria-label={`Placing the ${name} starter`} data-workspace-overlay="true">
    <p className="placement-what"><span>Placing</span> <strong title={name}>{name}</strong></p>
    <p className="starter-bar-hint">Click the floor where it goes, or move it with the arrow keys and press Enter.</p>
    <div className="placement-actions">
      <button type="button" className="is-primary" onClick={onPlace}>Place</button>
      <button type="button" onClick={onCancel}>Cancel<kbd aria-hidden="true">Esc</kbd></button>
    </div>
  </section>;
}
