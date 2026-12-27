/* What a plant says about its quality and its safety, as data: the tests a batch must pass before it is released, the
 * chart that watches a measured weight, how a unit is coded, the zones an emergency stop reaches, the readings that
 * trip a station, the hazards and protective equipment of a station, and the work that needs a permit. The layer's
 * checks and actions (quality.ts, safety.ts) read it; nothing here names a product. */
import type { Basis, RoleId, Seconds } from './model';

/** One test of a batch, with the limits it must stay inside. */
export interface BatchCheckDef {
  id: string;
  name: string;
  unit: string;
  low?: number;
  high?: number;
  /** What a batch reads on average and how far batches differ from each other (one standard deviation). */
  mean: number;
  sd: number;
  /** The decimal places the laboratory reports the result to, and judges it on; three when unset. */
  decimals?: number;
  /** The ends of the test's scale, which no batch or result reads past: no count below none, no score above its top. */
  least?: number;
  most?: number;
  /** What a result outside its limits calls for: the correction (a trim of the batch's list) for each side, or throwing it away.
   * A side with no correction means the batch cannot be mended that way and is rejected. */
  fix: 'reject' | { below?: string; above?: string };
  /** What the test is done with, in a few words. */
  method: string;
  basis: Basis;
}

/** One correction to a batch that failed a test: a measure of something stirred in. */
export interface BatchTrimDef {
  id: string;
  buffer: string;
  quantity: number;
  /** What it is, for a line on a screen. */
  what: string;
}

/** The tests a batch passes before it leaves the station that made it, and where it goes when it does not pass. */
export interface BatchQualityDef {
  /** The station whose held batch is tested. */
  station: string;
  checks: BatchCheckDef[];
  /** How long the laboratory takes from the sample to the results. */
  labMinutes: number;
  /** The buffer a rejected batch goes to. */
  reject: string;
  /** The corrections a reworked batch can be given: each adds this much from a buffer, which is taken from it, so the balance holds. */
  trims: BatchTrimDef[];
  /** A batch is reworked this many times at most before it is rejected. */
  maxRounds: number;
}

/** A control chart of the mean of small subgroups of a measured weight, after Shewhart, with the Western Electric rules. */
export interface ChartDef {
  id: string;
  name: string;
  /** The station whose output is weighed. */
  station: string;
  unit: string;
  target: number;
  /** The reading of the station's signal that is the spread of single units, or this when the station has none. */
  sd: number;
  /** The station's signal (`equipment/signal`) whose value is the spread, in the chart's unit, when it has one. */
  spreadSignal?: string;
  subgroup: number;
  everySeconds: Seconds;
  /** How far the mean drifts in a running hour until someone adjusts the process, and how much that varies. */
  driftPerHour: number;
  /** The limits a single unit must keep to. */
  lower: number;
  upper: number;
  basis: Basis;
}

/** How a unit is marked: a lot, a production date and a best-before date. */
export interface CodingDef {
  prefix: string;
  shelfLifeMonths: number;
}

/** What a reading is of. A level is the share of a buffer's capacity; a temperature rises while a phase runs. */
export type ReadingOf =
  | { kind: 'level'; buffer: string; /** The tank's capacity is its working volume, this share of what it holds to the brim. */ workingShare: number }
  | { kind: 'temperature'; startC: number; /** The rise over a whole phase when nothing cools it. */ riseC: number; phase: string; /** The share of the rise that stays when the utility is running. */ cooledShare: number; coolWith: string };

/** A reading of the process that alarms at a high level and trips the station at a high-high one. */
export interface ReadingDef {
  id: string;
  name: string;
  unit: string;
  of: ReadingOf;
  high: number;
  highHigh: number;
  /** A fault a drill can start that pushes the reading up: a valve that passes, a loss of cooling. */
  upset?: { name: string; perMinute: number };
  /** The role that approves the restart after a trip on this reading; the operator restarts once it has. */
  approvedBy?: RoleId;
  basis: Basis;
}

/** What a station's material can do to a person, and what a person wears to be near it. */
export interface HazardDef {
  id: string;
  name: string;
  kind: 'corrosive' | 'irritant' | 'flammable' | 'hot' | 'pressure' | 'slip';
  /** What anyone who works at the station puts on. */
  ppe: string[];
  response: string;
  basis: Basis;
}

/** The stations an emergency stop button stops together. */
export interface EstopZoneDef {
  id: string;
  name: string;
  stations: string[];
}

/** A spill from a bunded tank: how much escapes into the bund, and where its contents go once cleaned up. */
export interface SpillDef {
  /** The station whose hazard it is, which decides what a person wears to clean it up. */
  station: string;
  tank: string;
  bund: string;
  sendTo: string;
  quantity: number;
  hazard: string;
  basis: Basis;
}

/** Work that needs a permit before anyone starts it. */
export interface PermitDef {
  id: string;
  kind: 'confined-space' | 'hot-work';
  name: string;
  /** The work it covers: any repair or planned task on this station's equipment, or on one machine of it. */
  covers: Array<{ station: string; equipment?: string }>;
  /** What the supervisor confirms before signing. */
  checks: string[];
  minutes: number;
  basis: Basis;
}

/** What a plant calls the things the layer's lines and screens mention. */
export interface AssuranceWords {
  /** One finished unit that carries a code, and many of them. */
  item: string;
  items: string;
  /** Where a released batch goes, and the station after the tested one, as a person says them. */
  released: string;
  next: string;
  /** What an operator checks, and what they adjust, when the chart signals. */
  adjusts: string;
  adjusted: string;
}

export interface AssuranceDef {
  batch?: BatchQualityDef;
  chart?: ChartDef;
  estops?: EstopZoneDef[];
  spills?: SpillDef[];
  permits?: PermitDef[];
  /** The date the shift starts on, for the dates a unit is coded with. */
  startDate: string;
  /** The plant's own words for the things the quality and safety screens name. */
  words: AssuranceWords;
  /** The longest an interlock bypass lasts, in minutes. */
  bypassMinutes?: number;
}

export type Verdict = 'pass' | 'fail';

export interface Result {
  check: string;
  value: number;
  verdict: Verdict;
}

export type BatchStatus = 'quarantined' | 'in-lab' | 'results' | 'released' | 'reworked' | 'rejected';

/** A batch's record in quality: its sample, its results and what was decided. */
export interface BatchQc {
  batch: string;
  station: string;
  status: BatchStatus;
  /** The values it truly has, which the laboratory finds with its measurement error. */
  truth: Record<string, number>;
  sample: { id: string; at: Seconds; by: string; readyAt: Seconds } | null;
  results: Result[] | null;
  enteredBy: string | null;
  decided: { action: 'release' | 'rework' | 'reject'; by: string; at: Seconds; reason: string } | null;
  /** How many times it has been reworked and re-tested. */
  rounds: number;
}

export interface ChartPoint {
  at: Seconds;
  mean: number;
  /** The rules it broke, by their names. */
  broke: string[];
}

export interface Permit {
  id: string;
  def: string;
  station: string;
  equipment?: string;
  requestedBy: string;
  /** The work order it is for, when it is for a repair. */
  workOrder?: string;
  issuedBy: string | null;
  at: Seconds;
  expiresAt: Seconds | null;
  closedAt: Seconds | null;
  /** For a bypass: why, and for how long once signed. */
  reason?: string;
  minutes?: number;
}

export interface SafetyState {
  /** Where each person's protective equipment is on: the station. */
  ppe: Record<string, string>;
  permits: Permit[];
  /** Values a drill pushed a reading up by, by `station/reading`, and since when. */
  upsets: Record<string, { since: Seconds; perMinute: number }>;
  readings: Record<string, number>;
  /** Every spill of the shift; one not yet cleaned up has no `cleanedAt`. */
  spills: Array<{ id: string; station: string; tank: string; bund: string; sendTo: string; at: Seconds; quantity: number; cleanedAt: Seconds | null }>;
  /** The emergency stop zones that are pressed, by zone: who pressed each and when. */
  pressed: Record<string, { by: string; at: Seconds }>;
  trips: number;
}

export interface QualityState {
  batches: Record<string, BatchQc>;
  chart: ChartPoint[];
  chartOffset: number;
  chartStartedAt: Seconds;
  samples: number;
  /** Every code a unit has been printed with, with its lot and how many carry it. */
  codes: Record<string, { lot: string; first: Seconds; count: number }>;
}
