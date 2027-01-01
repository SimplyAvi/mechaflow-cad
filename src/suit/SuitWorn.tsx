/* What a suit is made of, as the picker and the suit standard both list it: the core, each module and the battery, each
 * with its weight, and the three figures that sum a suit up. */

export type Swatch = 'core' | 'arm' | 'leg' | 'battery';
export interface WornRow { id: string; swatch: Swatch; name: string; code: string | null; text: string; kg: number | null }

export function WornList({ rows, labelledBy, about = false }: { rows: readonly WornRow[]; labelledBy: string; /** Whether the weights are typical ones. */ about?: boolean }) {
  return <ul className="suit-worn" aria-labelledby={labelledBy}>
    {rows.map(row => <li key={row.id} data-part={row.id}>
      <span className="suit-swatch" data-swatch={row.swatch} aria-hidden="true" />
      <div>
        <strong>{row.name}{row.code && <span className="suit-code"> · {row.code}</span>}</strong>
        <p>{row.text}</p>
      </div>
      <span className="suit-kg">{row.kg === null ? 'Not sized' : `${about ? 'about ' : ''}${row.kg.toFixed(2)} kg`}</span>
    </li>)}
  </ul>;
}

export function Tiles({ motors, weight, stop }: { motors: number; weight: string; stop: string }) {
  return <dl className="suit-tiles">
    <div><dt>Motors</dt><dd>{motors}</dd></div>
    <div><dt>Weight</dt><dd>{weight}</dd></div>
    <div><dt>Wearer’s stop</dt><dd>{stop}</dd></div>
  </dl>;
}
