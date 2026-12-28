/* The quality and safety panels: a batch's sample, results and decision, the control chart and where a code on an
 * item came from; the emergency stops, readings and trips, permits, bypasses and spills. Each button shows to the
 * role that may press it (roles.ts); a role that may not sees whom to ask instead. */
import { useState } from 'react';
import {
  advice, amountIn, anyOf, measureUnits, reported, reworkPlan, can, personOf, readingNow, rolesFor, RULES, standardError, stationDef, traceCode, deliveries, within,
  type ActionId, type BatchQc, type Simulation, type Target,
} from '../sim';
import { clockAt, inSentence, span } from './words';
import { HeldList } from './Panels';

interface ActProps {
  sim: Simulation;
  person: string;
  onAct: (action: ActionId, target: Target) => void;
}

const askWho = (action: ActionId): string => `Ask ${anyOf(rolesFor(action))}.`;

const STATUS_WORDS: Readonly<Record<BatchQc['status'], string>> = {
  quarantined: 'Held: not sampled', 'in-lab': 'In the laboratory', results: 'Results in: waiting for a decision', released: 'Released',
  reworked: 'Reworked', rejected: 'Rejected',
};

/** The plot ends at 290; its limit labels start at 292, and one such as UCL 522.3 at size 9 needs about 48 more. */
const CHART_WIDTH = 345;

/** The control chart: the mean of each subgroup against its centre line and its three-sigma limits. */
function Chart({ sim }: { sim: Simulation }) {
  const chart = sim.def.assurance?.chart;
  if (!chart) return null;
  const error = standardError(chart);
  const points = sim.quality.chart;
  const low = chart.target - 4 * error;
  const high = chart.target + 4 * error;
  const x = (index: number): number => 10 + (index / Math.max(points.length - 1, 11)) * 280;
  const y = (value: number): number => 110 - ((Math.min(high, Math.max(low, value)) - low) / (high - low)) * 100;
  const line = (value: number, label: string, dash?: string) => <g key={label}>
    <line x1="10" x2="290" y1={y(value)} y2={y(value)} stroke="currentColor" strokeOpacity={dash ? 0.5 : 0.8} strokeDasharray={dash} />
    <text x="292" y={y(value) + 3} fontSize="9">{label}</text>
  </g>;
  const last = points[points.length - 1];
  const broke = (ids: string[]): string[] => ids.map(id => inSentence(RULES.find(rule => rule.id === id)?.name ?? id));
  return <section className="plant-subsection" aria-label={chart.name}>
    <h3>{chart.name}</h3>
    <p className="plant-muted">Mean of {chart.subgroup} {sim.def.assurance!.words.items} every {span(chart.everySeconds)}, against {chart.target} {chart.unit} with limits at three standard errors.</p>
    <svg viewBox={`0 0 ${CHART_WIDTH} 120`} width="100%" role="img" aria-label={`${chart.name}: ${points.length} subgroups${last?.broke.length ? `, the last broke the rule of ${broke(last.broke).join(' and ')}` : ''}`}>
      {line(chart.target + 3 * error, `UCL ${(chart.target + 3 * error).toFixed(1)}`, '4 3')}
      {line(chart.target, `${chart.target} ${chart.unit}`)}
      {line(chart.target - 3 * error, `LCL ${(chart.target - 3 * error).toFixed(1)}`, '4 3')}
      <polyline fill="none" stroke="var(--accent, #3b82f6)" strokeWidth="1.5" points={points.map((point, index) => `${x(index)},${y(point.mean)}`).join(' ')} />
      {points.map((point, index) => <circle key={point.at} cx={x(index)} cy={y(point.mean)} r={point.broke.length ? 3.5 : 2} fill={point.broke.length ? 'var(--danger, #dc2626)' : 'var(--accent, #3b82f6)'} />)}
    </svg>
    {last ? <p>Last subgroup {clockAt(sim, last.at)}: {last.mean.toFixed(1)} {chart.unit}. {last.broke.length ? `Broke the rule of ${broke(last.broke).join('; and of ')}.` : 'No rule broken.'}</p>
      : <p className="plant-muted">No subgroup has been weighed yet.</p>}
  </section>;
}

function Batch({ sim, person, qc, onAct }: ActProps & { qc: BatchQc }) {
  const me = personOf(sim, person);
  const def = sim.def.assurance!.batch!;
  const station = qc.station;
  const target = { station };
  const advised = advice(sim, qc);
  const button = (action: ActionId, label: string) => can(me.role, action)
    ? <button type="button" onClick={() => onAct(action, target)}>{label}</button> : null;
  const mine = can(me.role, 'sample');
  return <li aria-label={qc.batch}>
    <p><strong>{qc.batch}</strong> · {STATUS_WORDS[qc.status]}{qc.rounds ? ` · reworked ${qc.rounds} time${qc.rounds > 1 ? 's' : ''}` : ''}</p>
    {qc.sample && <p className="plant-muted">Sample {qc.sample.id} drawn {clockAt(sim, qc.sample.at)}; the laboratory takes {def.labMinutes} minutes.</p>}
    {qc.results && <table className="plant-permissions">
      <caption>Results of {qc.sample?.id}</caption>
      <thead><tr><th scope="col">Test</th><th scope="col">Result</th><th scope="col">Limits</th><th scope="col">Verdict</th></tr></thead>
      <tbody>{qc.results.map(result => {
        const check = def.checks.find(item => item.id === result.check)!;
        return <tr key={result.check}>
          <th scope="row">{check.name}</th><td>{reported(check, result.value)} {check.unit}</td>
          <td>{check.low !== undefined && check.high !== undefined ? `${check.low} to ${check.high}` : check.low !== undefined ? `at least ${check.low}` : `at most ${check.high}`}</td>
          <td>{within(check, result.value) ? 'Pass' : 'Fail'}</td>
        </tr>;
      })}</tbody>
    </table>}
    {qc.decided && <p>{qc.decided.action === 'release' ? 'Released' : qc.decided.action === 'rework' ? 'Sent for rework' : 'Rejected'} by {personOf(sim, qc.decided.by).name} {clockAt(sim, qc.decided.at)}: {qc.decided.reason}</p>}
    {(qc.status === 'quarantined' || qc.status === 'in-lab' || qc.status === 'results') && <div role="group" aria-label={`Decide ${qc.batch}`}>
      {qc.status === 'quarantined' && button('sample', 'Draw a sample')}
      {qc.status === 'in-lab' && button('enter-results', 'Enter the results')}
      {qc.status === 'results' && <>
        {advised && mine && <p className="plant-muted">The results call for: {advised === 'release' ? 'release' : advised === 'rework' ? `rework (${reworkPlan(sim, qc).trims.map(trim => `${amountIn(sim, trim.buffer, trim.quantity)} of ${trim.what}`).join(' and ')})` : 'rejection'}.</p>}
        {button('release-hold', 'Release the batch')}{button('rework-batch', 'Send for rework')}{button('reject-batch', 'Reject the batch')}
      </>}
      {!mine && <p className="plant-muted">Only quality tests and decides a batch. {askWho('sample')}</p>}
    </div>}
  </li>;
}

function Trace({ sim }: { sim: Simulation }) {
  const [code, setCode] = useState('');
  const [asked, setAsked] = useState('');
  const trace = asked ? traceCode(sim, asked) : null;
  const known = Object.keys(sim.quality.codes);
  return <section className="plant-subsection" aria-label="Trace a code">
    <h3>Trace a code</h3>
    <form onSubmit={event => { event.preventDefault(); setAsked(code); }}>
      <label>Code on the {sim.def.assurance!.words.item}
        <input type="text" list="plant-codes" value={code} onChange={event => setCode(event.target.value)} placeholder={known[known.length - 1] ?? 'No code printed yet'} />
      </label>
      <datalist id="plant-codes">{known.map(item => <option key={item} value={item} />)}</datalist>
      <button type="submit" disabled={!code.trim()}>Trace</button>
    </form>
    {asked && !trace && <p role="status">No {sim.def.assurance!.words.item} carries {asked}.</p>}
    {trace && <div role="status">
      <p><strong>{trace.code}</strong> comes from {trace.lot}; {trace.count.toLocaleString('en')} {sim.def.assurance!.words.items} carry it.</p>
      {trace.qc ? <p>{trace.qc.status === 'released' ? 'Tested and released' : STATUS_WORDS[trace.qc.status]}{trace.qc.sample ? `, sample ${trace.qc.sample.id}` : ''}.</p>
        : <p className="plant-muted">Made before the shift started: it has no test record here.</p>}
      <p>Raw material deliveries: {deliveries(trace.tree).length
        ? [...deliveries(trace.tree).reduce((all, item) => all.set(item.lot, (all.get(item.lot) ?? 0) + item.quantity), new Map<string, number>())].map(([lot, quantity]) => `${lot} (${`${Math.round(quantity)} ${sim.def.balance ? measureUnits[sim.def.balance] : ''}`.trim()})`).join(', ')
        : 'none recorded: the stock was already there'}.</p>
      <p>{trace.finished.length ? `On ${trace.finished.map(unit => `${unit.name} (${unit.count})`).join(', ')}.` : `Not yet on a finished ${sim.def.product.unit}.`}</p>
    </div>}
  </section>;
}

export function QualityPanel({ sim, person, onAct }: ActProps) {
  const batches = Object.values(sim.quality.batches).reverse();
  const me = personOf(sim, person);
  return <section className="plant-panel" aria-labelledby="plant-quality-title">
    <h2 id="plant-quality-title">Quality</h2>
    <p>A batch waits in quarantine until quality has sampled it, entered the laboratory's results and released it. Only a released batch reaches {sim.def.assurance!.words.next}.</p>
    {batches.length === 0 ? <p className="plant-muted">No batch has reached its test yet.</p> : <ul>{batches.map(qc => <Batch key={qc.batch} sim={sim} person={person} qc={qc} onAct={onAct} />)}</ul>}
    <Chart sim={sim} />
    {sim.def.assurance?.chart && can(me.role, 'adjust-process') && sim.quality.chart.length > 0 && <button type="button"
      onClick={() => onAct('adjust-process', { station: sim.def.assurance!.chart!.station })}>Adjust {sim.def.assurance!.words.adjusted}</button>}
    <Trace sim={sim} />
    <HeldList sim={sim} person={person} onAct={onAct} />
  </section>;
}

export function SafetyPanel({ sim, person, onAct }: ActProps) {
  const me = personOf(sim, person);
  const a = sim.def.assurance;
  const zones = a?.estops ?? [];
  const readings = sim.def.stations.flatMap(station => (station.readings ?? []).map(reading => ({ station, reading })));
  const permits = sim.safety.permits.filter(permit => permit.closedAt === null);
  const spills = sim.safety.spills.filter(spill => spill.cleanedAt === null);
  const [bypass, setBypass] = useState({ station: '', reason: '', minutes: '10' });
  const guarded = sim.def.stations.filter(station => station.cell);
  return <section className="plant-panel" aria-labelledby="plant-safety-title">
    <h2 id="plant-safety-title">Safety</h2>
    <p>An emergency stop needs a person to reset it and then to restart each station: nothing starts by itself. Lockout, protective equipment and permits are asked for at the step that needs them.</p>
    {zones.length > 0 && <section className="plant-subsection" aria-label="Emergency stops">
      <h3>Emergency stops</h3>
      <ul>{zones.map(zone => {
        const pressed = sim.safety.pressed[zone.id];
        return <li key={zone.id} aria-label={zone.name}>
          <p><strong>{zone.name}</strong> · {zone.stations.length} stations · {pressed ? `pressed by ${personOf(sim, pressed.by).name} ${clockAt(sim, pressed.at)}` : 'ready'}</p>
          {pressed ? (can(me.role, 'reset') ? <button type="button" onClick={() => onAct('reset', { station: zone.stations[0] })}>Reset {zone.name}</button> : <p className="plant-muted">{askWho('reset')}</p>)
            : can(me.role, 'emergency-stop') ? <button type="button" onClick={() => onAct('emergency-stop', { station: zone.stations[0] })}>Press the emergency stop</button>
              : <p className="plant-muted">Only people on the floor press it. {askWho('emergency-stop')}</p>}
        </li>;
      })}</ul>
    </section>}
    {readings.length > 0 && <section className="plant-subsection" aria-label="Readings with a trip">
      <h3>Readings with a trip</h3>
      <ul>{readings.map(({ station, reading }) => {
        const value = readingNow(sim, station.id, reading);
        const state = value >= reading.highHigh ? 'at its trip limit' : value >= reading.high ? 'high' : 'normal';
        return <li key={`${station.id}/${reading.id}`}>
          <strong>{reading.name}</strong> at {station.name}: {value.toFixed(1)} {reading.unit} · {state} · high {reading.high}, trips at {reading.highHigh}
          {sim.stations[station.id].tripped ? ' · tripped: waits for a restart' : ''}
        </li>;
      })}</ul>
    </section>}
    <section className="plant-subsection" aria-label="Permits">
      <h3>Permits</h3>
      {permits.length === 0 ? <p className="plant-muted">No permit is open. Work inside a vessel or with hot work needs one before the lockout.</p>
        : <ul>{permits.map(permit => {
          const def = a?.permits?.find(item => item.id === permit.def);
          return <li key={permit.id} aria-label={permit.id}>
            <p><strong>{permit.id}</strong> · {permit.def === 'interlock-bypass' ? 'Interlock bypass' : def?.name ?? permit.def} · {stationDef(sim, permit.station).name} · asked by {personOf(sim, permit.requestedBy).name}
              {permit.issuedBy ? ` · signed by ${personOf(sim, permit.issuedBy).name}${permit.expiresAt ? `, to ${clockAt(sim, permit.expiresAt)}` : ''}` : ' · waiting for a signature'}</p>
            {permit.reason && <p className="plant-muted">Why: {permit.reason}{permit.minutes ? `, for ${permit.minutes} minutes once signed` : ''}.</p>}
            {!permit.issuedBy && (can(me.role, 'issue-permit') ? <button type="button" onClick={() => onAct('issue-permit', { station: permit.station, permit: permit.id })}>Sign {permit.id}</button> : <p className="plant-muted">{askWho('issue-permit')}</p>)}
            {can(me.role, 'close-permit') && <button type="button" onClick={() => onAct('close-permit', { station: permit.station, permit: permit.id })}>Close {permit.id}</button>}
          </li>;
        })}</ul>}
    </section>
    <section className="plant-subsection" aria-label="Interlock bypass">
      <h3>Interlock bypass</h3>
      {can(me.role, 'bypass-interlock') ? <form onSubmit={event => {
        event.preventDefault();
        onAct('bypass-interlock', { station: bypass.station, reason: bypass.reason, minutes: Number(bypass.minutes) });
      }}>
        <label>Cell
          <select value={bypass.station} onChange={event => setBypass({ ...bypass, station: event.target.value })}>
            <option value="">Choose</option>
            {guarded.map(station => <option key={station.id} value={station.id}>{station.name}</option>)}
          </select>
        </label>
        <label>Reason<input type="text" value={bypass.reason} onChange={event => setBypass({ ...bypass, reason: event.target.value })} /></label>
        <label>Minutes, {a?.bypassMinutes ?? 30} at most<input type="number" min={1} max={a?.bypassMinutes ?? 30} value={bypass.minutes} onChange={event => setBypass({ ...bypass, minutes: event.target.value })} /></label>
        <button type="submit" disabled={!bypass.station}>Ask for the bypass</button>
      </form> : <p className="plant-muted">A bypass lets a guard stay open while the machine runs, for a short time and with a reason; a supervisor signs it as a permit below. {askWho('bypass-interlock')}</p>}
    </section>
    {spills.length > 0 && <section className="plant-subsection" aria-label="Spills">
      <h3>Spills</h3>
      <ul>{spills.map(spill => <li key={spill.id}>
        <strong>{spill.id}</strong> · {amountIn(sim, spill.tank, spill.quantity)} from {spill.tank.toUpperCase()} into its bund at {stationDef(sim, spill.station).name}, {clockAt(sim, spill.at)}
        {can(me.role, 'clean-spill') ? <button type="button" onClick={() => onAct('clean-spill', { station: spill.station })}>Clean up {spill.id}</button> : <span className="plant-muted"> {askWho('clean-spill')}</span>}
      </li>)}</ul>
    </section>}
  </section>;
}
