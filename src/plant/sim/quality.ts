/* Quality: a batch is sampled, the laboratory's results are entered, and a quality inspector releases, reworks or
 * rejects it; a chart watches a measured weight for drift; and every unit's code leads back to its batch and the
 * deliveries it was made from. The draws that give a batch its true values and the laboratory's error come from a
 * source of their own, seeded from the run's seed and the batch's number, so they never move the failures and
 * defects the main source draws, and a batch is always the same batch for a seed. */
import { amountIn, clearAlarm, level, log, raiseAlarm, schedule, stationDef, takeFromBuffer, unload } from './engine';
import type { BatchCheckDef, BatchQc, BatchTrimDef, ChartDef, Result } from './assurance';
import type { PersonDef } from './model';
import { seeded, type Random } from './random';
import type { BatchRecord, Simulation, Unit } from './state';

const gauss = (random: Random): number => Math.sqrt(-2 * Math.log(1 - random.next())) * Math.cos(2 * Math.PI * random.next());

/** A test's name inside a sentence: its first letter is lower case, so "pH" stays as it is. */
const inSentence = (text: string): string => text[0].toLowerCase() + text.slice(1);

const plan = (sim: Simulation) => sim.def.assurance?.batch;

/** A result as the laboratory writes it, to its test's places: a pH of 7 reads 7.0. */
export const reported = (check: BatchCheckDef, value: number): string => value.toFixed(check.decimals ?? 3);

/** A value kept inside the ends of its test's scale. */
const onScale = (check: BatchCheckDef, value: number): number => Math.min(check.most ?? Infinity, Math.max(check.least ?? -Infinity, value));

/** The values a batch truly has, drawn once when it is made. */
function drawTruth(sim: Simulation, number: number, checks: BatchCheckDef[]): Record<string, number> {
  const random = seeded(sim.seed * 7919 + number * 104729);
  return Object.fromEntries(checks.map(check => [check.id, onScale(check, check.mean + check.sd * gauss(random))]));
}

/** A batch has been made and waits in quarantine for its tests. */
export function openBatchQc(sim: Simulation, station: string, unit: Unit): void {
  const quality = plan(sim);
  if (!quality || quality.station !== station) return;
  const number = Number(unit.name.match(/(\d+)$/)?.[1] ?? 0);
  sim.quality.batches[unit.name] = {
    batch: unit.name, station, status: 'quarantined', truth: drawTruth(sim, number, quality.checks), sample: null, results: null,
    enteredBy: null, decided: null, rounds: 0,
  };
}

/** The quality record of the batch a station holds for its tests, if it holds one. A batch already released or
 * rejected is decided: a hold put on it afterwards is ordinary held work, which a plain release lifts. */
export const heldBatch = (sim: Simulation, station: string): BatchQc | undefined => {
  const run = sim.stations[station];
  const unit = run?.held ? run.out.find(item => !item.side)?.unit : undefined;
  const qc = unit ? sim.quality.batches[unit.name] : undefined;
  return qc && (qc.status === 'quarantined' || qc.status === 'in-lab' || qc.status === 'results') ? qc : undefined;
};

export const checkOf = (sim: Simulation, id: string): BatchCheckDef => plan(sim)!.checks.find(check => check.id === id)!;

/** Whether a value is inside a check's limits. */
export const within = (check: BatchCheckDef, value: number): boolean =>
  (check.low === undefined || value >= check.low) && (check.high === undefined || value <= check.high);

const failing = (sim: Simulation, qc: BatchQc): Result[] => (qc.results ?? []).filter(result => result.verdict === 'fail');

/** The correction a failed result calls for, or null when that side of that test has none and the batch can only be rejected. */
export function correctionFor(sim: Simulation, result: Result): BatchTrimDef | null {
  const check = checkOf(sim, result.check);
  if (check.fix === 'reject') return null;
  const side = check.low !== undefined && result.value < check.low ? check.fix.below : check.fix.above;
  return plan(sim)!.trims.find(trim => trim.id === side) ?? null;
}

/** The corrections a batch's failed results call for, one per correction however many tests it mends, with whether the buffers hold enough. */
export function reworkPlan(sim: Simulation, qc: BatchQc): { trims: BatchTrimDef[]; unfixable: Result | null; short: BatchTrimDef | null } {
  const trims: BatchTrimDef[] = [];
  for (const result of failing(sim, qc)) {
    const trim = correctionFor(sim, result);
    if (!trim) return { trims, unfixable: result, short: null };
    if (!trims.includes(trim)) trims.push(trim);
  }
  const need: Record<string, number> = {};
  for (const trim of trims) need[trim.buffer] = (need[trim.buffer] ?? 0) + trim.quantity;
  return { trims, unfixable: null, short: trims.find(trim => level(sim, trim.buffer) < need[trim.buffer]) ?? null };
}

/** What a set of results calls for: release, rework, or reject when anything failed that no correction can fix. */
export function advice(sim: Simulation, qc: BatchQc): 'release' | 'rework' | 'reject' | null {
  if (qc.status !== 'results') return null;
  const bad = failing(sim, qc);
  if (!bad.length) return 'release';
  const quality = plan(sim)!;
  if (qc.rounds >= quality.maxRounds) return 'reject';
  const fix = reworkPlan(sim, qc);
  return fix.unfixable || fix.short ? 'reject' : 'rework';
}

type Outcome = { ok: true; text: string } | { ok: false; reason: string };
const no = (reason: string): Outcome => ({ ok: false, reason });

export function sampleBatch(sim: Simulation, person: PersonDef, station: string): Outcome {
  const quality = plan(sim);
  const qc = heldBatch(sim, station);
  if (!quality || !qc) return no('no batch waits here for a sample.');
  if (qc.status === 'in-lab') return no(`${qc.batch} is in the laboratory already.`);
  if (qc.status !== 'quarantined') return no(`${qc.batch} has been sampled; its results are in.`);
  sim.quality.samples += 1;
  qc.sample = { id: `S-${String(sim.quality.samples).padStart(3, '0')}`, at: sim.now, by: person.id, readyAt: sim.now + quality.labMinutes * 60 };
  qc.status = 'in-lab';
  qc.results = null;
  schedule(sim, { at: qc.sample.readyAt, kind: 'lab', station });
  return { ok: true, text: `drew sample ${qc.sample.id} of ${qc.batch} and sent it to the laboratory (results in ${quality.labMinutes} min).` };
}

export function enterResults(sim: Simulation, person: PersonDef, station: string): Outcome {
  const quality = plan(sim);
  const qc = heldBatch(sim, station);
  if (!quality || !qc) return no('no batch waits here for results.');
  if (qc.status === 'quarantined') return no(`${qc.batch} has not been sampled yet.`);
  if (qc.status !== 'in-lab') return no(`${qc.batch} already has its results.`);
  const left = qc.sample!.readyAt - sim.now;
  if (left > 0) return no(`the laboratory needs ${Math.ceil(left / 60)} more minutes for ${qc.sample!.id}.`);
  // The laboratory's own error is a tenth of the spread between batches. It reports to its test's decimal places and
  // judges the reported figure against the limits, the rounding method of ASTM E29, so a result never reads as a pass
  // that its own figure fails.
  const random = seeded(sim.seed * 15485863 + Number(qc.batch.match(/(\d+)$/)?.[1] ?? 0) * 7 + qc.rounds);
  qc.results = quality.checks.map((check): Result => {
    const places = 10 ** (check.decimals ?? 3);
    const value = Math.round(onScale(check, qc.truth[check.id] + 0.1 * check.sd * gauss(random)) * places) / places;
    return { check: check.id, value, verdict: within(check, value) ? 'pass' : 'fail' };
  });
  qc.enteredBy = person.id;
  qc.status = 'results';
  const bad = failing(sim, qc).map(result => inSentence(checkOf(sim, result.check).name));
  return { ok: true, text: bad.length ? `entered the results for ${qc.batch}: ${bad.join(' and ')} outside the limits.` : `entered the results for ${qc.batch}: every test is inside its limits.` };
}

const heldAlarms = (sim: Simulation, station: string) => sim.alarms.filter(alarm => alarm.station === station && alarm.kind === 'hold' && alarm.active);

export function releaseBatch(sim: Simulation, person: PersonDef, station: string, reason: string): Outcome {
  const qc = heldBatch(sim, station);
  if (!qc) return no('nothing is held here.');
  if (qc.status !== 'results') return no(qc.status === 'in-lab' ? `${qc.batch} waits for the laboratory's results; it cannot be released unseen.` : `${qc.batch} has not been sampled; take a sample first.`);
  const bad = failing(sim, qc);
  if (bad.length) return no(`${qc.batch} failed ${bad.map(result => inSentence(checkOf(sim, result.check).name)).join(' and ')}; rework or reject it. A failed batch is never released.`);
  qc.status = 'released';
  qc.decided = { action: 'release', by: person.id, at: sim.now, reason };
  sim.stations[station].held = false;
  for (const alarm of heldAlarms(sim, station)) clearAlarm(sim, alarm);
  unload(sim, station);
  return { ok: true, text: `released ${qc.batch} to ${sim.def.assurance!.words.released}: ${reason}` };
}

export function reworkBatch(sim: Simulation, person: PersonDef, station: string, reason: string): Outcome {
  const quality = plan(sim);
  const qc = heldBatch(sim, station);
  if (!quality || !qc) return no('nothing is held here.');
  if (qc.status !== 'results') return no(`${qc.batch} has no results to decide on.`);
  const bad = failing(sim, qc);
  if (!bad.length) return no(`${qc.batch} passed every test; release it.`);
  const failedNames = failedChecks(sim, qc).map(check => inSentence(check.name)).join(' and ');
  const fix = reworkPlan(sim, qc);
  if (fix.unfixable) {
    const check = checkOf(sim, fix.unfixable.check);
    return no(`${check.name} read ${reported(check, fix.unfixable.value)}${check.unit ? ` ${check.unit}` : ''}, which no correction here mends: reject the batch.`);
  }
  if (qc.rounds >= quality.maxRounds) return no(`${qc.batch} was reworked ${qc.rounds} times already: reject it.`);
  if (fix.short) return no(`there is not ${amountIn(sim, fix.short.buffer, fix.short.quantity)} of ${fix.short.what} to correct it with.`);
  const unit = sim.stations[station].out.find(item => !item.side)!.unit;
  const record = sim.batches.find(candidate => candidate.made === unit.name);
  for (const trim of fix.trims) {
    for (const lot of takeFromBuffer(sim, trim.buffer, trim.quantity)) {
      unit.quantity += lot.quantity;
      // The correction's own lot goes onto the batch's record, so a trace reaches it.
      if (record) record.lots[lot.name] = (record.lots[lot.name] ?? 0) + lot.quantity;
    }
  }
  for (const result of bad) qc.truth[result.check] = checkOf(sim, result.check).mean;
  qc.rounds += 1;
  qc.status = 'quarantined';
  qc.sample = null;
  qc.results = null;
  qc.decided = null;
  const added = fix.trims.map(trim => `${amountIn(sim, trim.buffer, trim.quantity)} of ${trim.what}`).join(' and ');
  return { ok: true, text: `sent ${qc.batch} for rework: ${added} stirred in; it is sampled again. ${reason || `It failed ${failedNames}.`}` };
}

export function rejectBatch(sim: Simulation, person: PersonDef, station: string, reason: string): Outcome {
  const quality = plan(sim);
  const qc = heldBatch(sim, station);
  if (!quality || !qc) return no('nothing is held here.');
  if (qc.status !== 'results') return no(`${qc.batch} has no results to decide on.`);
  if (!failing(sim, qc).length) return no(`${qc.batch} passed every test: a good batch is released, not rejected.`);
  const run = sim.stations[station];
  const index = run.out.findIndex(item => !item.side);
  const { unit } = run.out[index];
  run.out.splice(index, 1);
  sim.buffers[quality.reject].units.push(unit);
  qc.status = 'rejected';
  qc.decided = { action: 'reject', by: person.id, at: sim.now, reason };
  run.held = false;
  for (const alarm of heldAlarms(sim, station)) clearAlarm(sim, alarm);
  unload(sim, station);
  const why = reason || `It failed ${failedChecks(sim, qc).map(check => inSentence(check.name)).join(' and ')}.`;
  return { ok: true, text: `rejected ${qc.batch}: ${amountIn(sim, quality.reject, unit.quantity)} go to ${stationName(sim, quality.reject)}. ${why}` };
}

const stationName = (sim: Simulation, buffer: string): string => sim.def.buffers.find(item => item.id === buffer)?.name ?? buffer;

/** The test the batch has not passed, for a refusal or a line on a screen. */
export const failedChecks = (sim: Simulation, qc: BatchQc): BatchCheckDef[] => failing(sim, qc).map(result => checkOf(sim, result.check));

// ---- the control chart ----

export const RULES = [
  { id: 'beyond-3', name: 'One mean beyond three standard errors' },
  { id: 'two-of-three', name: 'Two of three means beyond two standard errors, on one side' },
  { id: 'four-of-five', name: 'Four of five means beyond one standard error, on one side' },
  { id: 'eight-one-side', name: 'Eight means in a row on one side of the target' },
] as const;

/** The standard error of a subgroup mean the chart's limits rest on: fixed from the spread at the start of the run. */
export const standardError = (chart: ChartDef): number => chart.sd / Math.sqrt(chart.subgroup);

/** The spread of single units now: the station's own signal when the chart names one. */
export function spreadOf(sim: Simulation, chart: ChartDef): number {
  const value = chart.spreadSignal ? sim.stations[chart.station]?.signals[chart.spreadSignal] : undefined;
  return value ?? chart.sd;
}

/** Which rules the latest means break, with the target and the standard error of a mean. */
export function brokenRules(means: number[], target: number, error: number): string[] {
  const z = means.map(mean => (mean - target) / error);
  const last = z.slice(-1)[0];
  const broke: string[] = [];
  if (Math.abs(last) > 3) broke.push('beyond-3');
  const three = z.slice(-3);
  if (three.length === 3 && [1, -1].some(side => three.filter(value => value * side > 2).length >= 2 && last * side > 2)) broke.push('two-of-three');
  const five = z.slice(-5);
  if (five.length === 5 && [1, -1].some(side => five.filter(value => value * side > 1).length >= 4 && last * side > 1)) broke.push('four-of-five');
  const eight = z.slice(-8);
  if (eight.length === 8 && (eight.every(value => value > 0) || eight.every(value => value < 0))) broke.push('eight-one-side');
  return broke;
}

export function scheduleChart(sim: Simulation): void {
  const chart = sim.def.assurance?.chart;
  if (chart) schedule(sim, { at: sim.now + chart.everySeconds, kind: 'chart' });
}

/** One subgroup is weighed while the station works; the mean drifts until someone adjusts the process. */
export function chartEvent(sim: Simulation): void {
  const chart = sim.def.assurance!.chart!;
  const run = sim.stations[chart.station];
  scheduleChart(sim);
  if (run.status !== 'working') return;
  const random = seeded(sim.seed * 2654435761 + Math.round(sim.now));
  sim.quality.chartOffset += chart.driftPerHour * (chart.everySeconds / 3600) * (1 + 0.3 * gauss(random));
  const sd = spreadOf(sim, chart);
  let sum = 0;
  for (let i = 0; i < chart.subgroup; i += 1) sum += chart.target + sim.quality.chartOffset + sd * gauss(random);
  const mean = sum / chart.subgroup;
  const means = [...sim.quality.chart.map(point => point.mean), mean];
  const broke = brokenRules(means.slice(-8), chart.target, standardError(chart));
  sim.quality.chart.push({ at: sim.now, mean, broke });
  const open = sim.alarms.some(alarm => alarm.station === chart.station && alarm.kind === 'warning' && alarm.active && alarm.text.startsWith(chart.name));
  if (broke.length && !open) {
    const rule = RULES.find(item => item.id === broke[0])!;
    raiseAlarm(sim, {
      station: chart.station, priority: 'medium', kind: 'warning',
      text: `${chart.name}: ${rule.name.toLowerCase()} (mean ${mean.toFixed(2)} ${chart.unit}, target ${chart.target}).`,
      next: `An operator checks ${sim.def.assurance!.words.adjusts} and adjusts the process.`,
    });
    log(sim, { kind: 'warning', station: chart.station, text: `${chart.name}: rule broken: ${rule.name.toLowerCase()}.` });
  }
}

/** The operator brings the mean back to the target. */
export function adjustProcess(sim: Simulation): Outcome {
  const chart = sim.def.assurance?.chart;
  if (!chart) return no('this plant keeps no chart to adjust against.');
  const alarms = sim.alarms.filter(item => item.station === chart.station && item.kind === 'warning' && item.active && item.text.startsWith(chart.name));
  const on = Math.abs(sim.quality.chartOffset) < 0.1 * standardError(chart);
  if (on && !alarms.length) return no('the mean is on target; there is nothing to adjust.');
  const was = sim.quality.chartOffset;
  sim.quality.chartOffset = 0;
  for (const alarm of alarms) clearAlarm(sim, alarm);
  // A rule that breaks on a mean that is on target is a false signal, which the chart gives about once a shift.
  if (on) return { ok: true, text: `checked ${sim.def.assurance!.words.adjusts} at ${stationDef(sim, chart.station).name}: the mean is on target, so the signal was a false one and nothing needed adjusting.` };
  return { ok: true, text: `adjusted ${sim.def.assurance!.words.adjusted} at ${stationDef(sim, chart.station).name}: the mean was ${was >= 0 ? '+' : ''}${was.toFixed(2)} ${chart.unit} off and is on target again.` };
}

// ---- traceability ----

export interface Genealogy {
  name: string;
  /** The station and batch that made it; absent for a delivery from outside. */
  made?: { station: string; batch: string };
  quantity: number;
  from: Genealogy[];
}

/** What a batch, or a delivery, was made of, back to the deliveries from outside. */
export function genealogy(sim: Simulation, name: string, quantity = 0, seen = new Set<string>()): Genealogy {
  const record: BatchRecord | undefined = seen.has(name) ? undefined : sim.batches.find(candidate => candidate.made === name);
  seen.add(name);
  if (!record) return { name, quantity, from: [] };
  return {
    name, quantity, made: { station: record.station, batch: record.id },
    from: Object.entries(record.lots).map(([lot, taken]) => genealogy(sim, lot, taken, seen)),
  };
}

/** The deliveries a genealogy ends in, with how much of each went in. */
export const deliveries = (tree: Genealogy): Array<{ lot: string; quantity: number }> =>
  tree.from.length ? tree.from.flatMap(deliveries) : tree.made ? [] : [{ lot: tree.name, quantity: tree.quantity }];

export interface Trace {
  code: string;
  lot: string;
  /** How many coded items carry the code. */
  count: number;
  tree: Genealogy;
  qc?: BatchQc;
  /** The finished units that hold items of this lot, and how many each holds. */
  finished: Array<{ name: string; count: number }>;
}

/** From the code printed on an item to its batch, the tests it passed and the raw material lots in it. */
export function traceCode(sim: Simulation, code: string): Trace | null {
  const found = sim.quality.codes[code.trim()];
  if (!found) return null;
  return {
    code: code.trim(), lot: found.lot, count: found.count, tree: genealogy(sim, found.lot), qc: sim.quality.batches[found.lot],
    finished: sim.finished.filter(item => (item.unit.lots?.[found.lot] ?? 0) > 0).map(item => ({ name: item.unit.name, count: Math.round(item.unit.lots![found.lot]) })),
  };
}
