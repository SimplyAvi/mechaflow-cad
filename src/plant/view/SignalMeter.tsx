/* One wear signal: a meter from a fresh machine's value to its limit, with the warning level and the limit marked by
 * name and number, and its recent trend. The fill says the zone it is in, in words as well as colour. */
import type { SignalDef } from '../sim';

interface Props {
  signal: SignalDef;
  value: number;
  trend: Array<[number, number]>;
}

const zoneOf = (signal: SignalDef, value: number): 'normal' | 'warning' | 'limit' =>
  value >= signal.limit ? 'limit' : value >= signal.warn ? 'warning' : 'normal';

const ZONE_WORDS = { normal: 'Normal', warning: 'Past its warning level', limit: 'At its limit' } as const;

export function SignalMeter({ signal, value, trend }: Props) {
  const zone = zoneOf(signal, value);
  const low = Math.min(signal.start, ...trend.map(([, reading]) => reading));
  const span = signal.limit - low || 1;
  const share = (reading: number) => Math.max(0, Math.min(1, (reading - low) / span));
  const recent = trend.slice(-40);
  const W = 220;
  const H = 34;
  const points = recent.map(([, reading], index) => `${(index / Math.max(1, recent.length - 1)) * W},${H - share(reading) * H}`).join(' ');
  const round = (reading: number) => Math.round(reading * 100) / 100;
  return <div className={`plant-signal zone-${zone}`}>
    <div className="plant-signal-head">
      <span>{signal.name}</span>
      <strong>{round(value)} {signal.unit}</strong>
    </div>
    <svg viewBox={`0 0 ${W} 30`} width="100%" role="img"
      aria-label={`${signal.name} ${round(value)} ${signal.unit}: ${ZONE_WORDS[zone].toLowerCase()}; warning at ${signal.warn}, limit ${signal.limit}`}>
      <rect x={0} y={8} width={W} height={8} rx={4} className="plant-meter-track" />
      <rect x={0} y={8} width={Math.max(8, share(value) * W)} height={8} rx={4} className="plant-meter-fill" />
      <line x1={share(signal.warn) * W} x2={share(signal.warn) * W} y1={3} y2={21} className="plant-meter-mark" />
      <text x={share(signal.warn) * W} y={30} textAnchor="middle" className="plant-meter-label">warn {signal.warn}</text>
      <line x1={W - 1} x2={W - 1} y1={3} y2={21} className="plant-meter-mark" />
      <text x={W - 1} y={30} textAnchor="end" className="plant-meter-label">limit {signal.limit}</text>
    </svg>
    <p className="plant-signal-zone">{ZONE_WORDS[zone]}</p>
    {recent.length > 1 && <svg viewBox={`-4 -4 ${W + 8} ${H + 8}`} width="100%" className="plant-spark" role="img"
      aria-label={`${signal.name} over its last ${recent.length} cycles, from ${round(recent[0][1])} to ${round(recent[recent.length - 1][1])} ${signal.unit}`}>
      <line x1={0} x2={W} y1={H - share(signal.warn) * H} y2={H - share(signal.warn) * H} className="plant-spark-warn" />
      <polyline points={points} className="plant-spark-line" />
      <circle cx={W} cy={H - share(recent[recent.length - 1][1]) * H} r={4} className="plant-spark-now">
        <title>{`${round(recent[recent.length - 1][1])} ${signal.unit} now`}</title>
      </circle>
    </svg>}
    {signal.basis && <p className="plant-basis">{signal.basis.estimate ? 'Estimate: ' : 'Basis: '}{signal.basis.text}</p>}
  </div>;
}
