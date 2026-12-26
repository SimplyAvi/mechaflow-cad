/* One condition reading: a meter from a healthy machine's value to its limit, with the warning level, the alarm
 * level where it has one and the limit marked and named with their numbers, and its recent trend against the same
 * levels. A reading that falls toward trouble fills the same way: the bar is how far it has gone toward its limit.
 * The zone it is in is said in words as well as colour. */
import { past, type SignalDef } from '../sim';

interface Props {
  signal: SignalDef;
  value: number;
  trend: Array<[number, number]>;
}

type Zone = 'normal' | 'warning' | 'alarm' | 'limit';

export const zoneOf = (signal: SignalDef, value: number): Zone =>
  past(signal, value, signal.limit) ? 'limit' : signal.alarm !== undefined && past(signal, value, signal.alarm) ? 'alarm' : past(signal, value, signal.warn) ? 'warning' : 'normal';

export const ZONE_WORDS: Readonly<Record<Zone, string>> = {
  normal: 'Normal', warning: 'Past its warning level', alarm: 'Past its alarm level', limit: 'At its limit',
};

const round = (reading: number): number => Math.round(reading * 100) / 100;

/** The levels in words: warning at 4.5, alarm at 5.6, limit 8.9. */
export const levelsOf = (signal: SignalDef): string =>
  `warning at ${signal.warn}, ${signal.alarm === undefined ? '' : `alarm at ${signal.alarm}, `}limit ${signal.limit}`;

export function SignalMeter({ signal, value, trend }: Props) {
  const zone = zoneOf(signal, value);
  const recent = trend.slice(-40);
  const readings = [signal.start, ...recent.map(([, reading]) => reading)];
  // The healthy end of the scale: the lowest value seen for a reading that rises, the highest for one that falls.
  const healthy = signal.falls ? Math.max(...readings) : Math.min(...readings);
  const range = signal.limit - healthy || 1;
  const share = (reading: number) => Math.max(0, Math.min(1, (reading - healthy) / range));
  const W = 220;
  const H = 34;
  const marks: Array<{ at: number; name: string }> = [
    { at: signal.warn, name: 'warning' },
    ...(signal.alarm === undefined ? [] : [{ at: signal.alarm, name: 'alarm' }]),
    { at: signal.limit, name: 'limit' },
  ];
  const points = recent.map(([, reading], index) => `${(index / Math.max(1, recent.length - 1)) * W},${H - share(reading) * H}`).join(' ');
  return <div className={`plant-signal zone-${zone}`}>
    <div className="plant-signal-head">
      <span>{signal.name}</span>
      <strong>{round(value)} {signal.unit}</strong>
    </div>
    <svg viewBox={`0 0 ${W} 24`} width="100%" role="img"
      aria-label={`${signal.name} ${round(value)} ${signal.unit}: ${ZONE_WORDS[zone].toLowerCase()}; ${levelsOf(signal)}`}>
      <rect x={0} y={8} width={W} height={8} rx={4} className="plant-meter-track" />
      <rect x={0} y={8} width={Math.max(8, share(value) * W)} height={8} rx={4} className="plant-meter-fill" />
      {marks.map(mark => <line key={mark.name} x1={Math.min(W - 1, share(mark.at) * W)} x2={Math.min(W - 1, share(mark.at) * W)} y1={3} y2={21}
        className={`plant-meter-mark is-${mark.name}`}><title>{`${mark.name} ${mark.at} ${signal.unit}`}</title></line>)}
    </svg>
    <p className="plant-signal-levels">
      {signal.falls ? 'Falls toward trouble. ' : ''}Warning {signal.warn}{signal.alarm === undefined ? '' : ` · Alarm ${signal.alarm}`} · Limit {signal.limit} {signal.unit}
    </p>
    <p className="plant-signal-zone">{ZONE_WORDS[zone]}</p>
    {recent.length > 1 && <svg viewBox={`-4 -4 ${W + 8} ${H + 8}`} width="100%" className="plant-spark" role="img"
      aria-label={`${signal.name} over its last ${recent.length} readings, from ${round(recent[0][1])} to ${round(recent[recent.length - 1][1])} ${signal.unit}`}>
      {marks.slice(0, -1).map(mark => <line key={mark.name} x1={0} x2={W} y1={H - share(mark.at) * H} y2={H - share(mark.at) * H} className={`plant-spark-warn is-${mark.name}`} />)}
      <polyline points={points} className="plant-spark-line" />
      <circle cx={W} cy={H - share(recent[recent.length - 1][1]) * H} r={4} className="plant-spark-now">
        <title>{`${round(recent[recent.length - 1][1])} ${signal.unit} now`}</title>
      </circle>
    </svg>}
    {signal.basis && <p className="plant-basis">{signal.basis.estimate ? 'Estimate: ' : 'Basis: '}{signal.basis.text}</p>}
  </div>;
}
