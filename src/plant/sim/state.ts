/* What a running plant holds at one moment: the units in buffers and stations, each station's flags, the alarms and
 * work orders people act on, and the log of everything that happened. The engine (engine.ts) changes it; actions
 * (actions.ts) change it on a person's behalf; nothing else writes to it. */
import type { AlarmPriority, CrewTimes, PlantDefinition, RoleId, Seconds } from './model';
import type { DowntimeCause } from './upkeep';
import type { Random } from './random';
import type { ActionId } from './roles';
import type { QualityState, SafetyState } from './assurance';

export interface Defect {
  name: string;
  station: string;
  at: Seconds;
  /** The inspection that rejected the unit for this defect: the repair it goes to puts right what is marked. */
  markedBy?: string;
}

export interface Unit {
  id: string;
  /** What a person reads: "Body 0042", "Batch 0003". */
  name: string;
  quantity: number;
  /** The unit it was made from, when it was cut from a bigger one, such as a bottle from a batch. */
  lot?: string;
  defects: Defect[];
  reworked: number;
  startedAt: Seconds;
  /** For a counted unit in a plant that balances its material: how much of that material it was made from. */
  content?: number;
  /** How many of the plant's sold pieces it is or holds: one for a bottle, twelve for a case of them. */
  pieces?: number;
  /** For a pack of sold pieces, such as a case of bottles: how many of the pieces packed into it had a defect or a rework. */
  badPieces?: number;
  /** For a unit that holds sold pieces: how many of them each batch lot made. */
  lots?: Record<string, number>;
  /** The lot and dates printed on it, where a station codes what it makes. */
  code?: string;
}

export interface BufferRun {
  id: string;
  units: Unit[];
}

/** What a station is doing, in the order a person needs to know it: a repair before a lockout before a safety stop. */
export type StationStatus =
  | 'in-repair'
  | 'locked-out'
  | 'safety-stop'
  | 'faulted'
  | 'tripped'
  | 'awaiting-restart'
  | 'held'
  | 'routine'
  | 'planned-stop'
  | 'paused'
  | 'working'
  | 'blocked'
  | 'starved';

/** The statuses in which a station is stopped for a reason of its own, as against waiting on its neighbours. */
export const STOPPED: ReadonlySet<StationStatus> = new Set([
  'in-repair', 'locked-out', 'safety-stop', 'faulted', 'tripped', 'awaiting-restart', 'held', 'routine', 'planned-stop', 'paused',
]);

/** The stops that count against the line's availability. A routine such as tip dressing is part of running, so it
 * counts as lost speed instead. */
export const DOWN: ReadonlySet<StationStatus> = new Set([
  'in-repair', 'locked-out', 'safety-stop', 'faulted', 'tripped', 'awaiting-restart', 'held', 'planned-stop', 'paused',
]);

export interface Lock {
  person: string;
  at: Seconds;
}

export interface ActiveFault {
  equipment: string;
  mode: string;
  at: Seconds;
  alarm: string;
  workOrder: string;
}

export interface StationRun {
  id: string;
  /** Units taken in for the cycle under way, or null between cycles. */
  current: Unit[] | null;
  cycleEndsAt: Seconds | null;
  /** The time left of a cycle a stop froze, which it finishes when it runs again. */
  frozenLeft: Seconds | null;
  /** Bumped whenever a scheduled cycle end no longer stands, so a stale one is ignored. */
  cycleToken: number;
  /** The step of its phases under way or waiting for material, counted through every phase's steps; null between
   * cycles and for a station without phases. */
  step: number | null;
  /** Since when the step has waited for material it lacks; null while it works. */
  waitingSince: Seconds | null;
  /** The batch record its phases are written to. */
  batch: string | null;
  /** Balanced material in the cycle under way. */
  material: number;
  /** All it has taken so far, by buffer, in that buffer's measure. */
  taken: Record<string, number>;
  /** Finished units waiting for room in a buffer, or for a quality release. `side` marks what the cycle sent down a
   * route of its own, which a quality hold does not keep back. */
  out: Array<{ unit: Unit; to: string; side?: boolean }>;
  held: boolean;
  fault: ActiveFault | null;
  guardOpen: boolean;
  /** Set when a guard opens; only a reset at the cell, with the guard shut, clears it. */
  safetyLatched: boolean;
  /** The emergency stop zone that stopped it, until a person restarts it. */
  estop: string | null;
  /** A supervisor's bypass of its interlocks, until it ends. */
  bypass: { by: string; until: Seconds; permit: string } | null;
  /** Set by a reset or a cleared jam: the station waits for a person to press restart. */
  needsRestart: boolean;
  /** The disturbance that stopped it, by id, until a person restarts it. */
  tripped: string | null;
  /** Whether the role a tripped reading names has approved the restart. */
  tripApproved: boolean;
  locks: Lock[];
  repair: { endsAt: Seconds; person: string; workOrder: string } | null;
  awaitingApproval: boolean;
  paused: boolean;
  planned: boolean;
  /** The routine under way, by `equipment/routine`. While the station is halted it holds the seconds it has left
   * instead of an end, and finishes them once the station runs again. */
  routine: { id: string; endsAt: Seconds | null; left: Seconds } | null;
  cycles: number;
  /** Running seconds, the clock random failures are drawn against. */
  runningSeconds: Seconds;
  workingSince: Seconds | null;
  /** Running seconds at which each random or jam mode next happens, by `equipment/mode`. */
  nextFailure: Record<string, Seconds>;
  /** Current value of each signal, by `equipment/signal`. */
  signals: Record<string, number>;
  /** Signals past warn that have already raised their maintenance warning. */
  warned: string[];
  /** Signals past their alarm level that have already raised their alarm. */
  alarmed: string[];
  /** Signals a repair has returned to their start value since the shift began. */
  renewed: string[];
  /** Running seconds at which the signals that rise by the hour were last read. */
  readAt: Seconds;
  /** Running seconds and cycles at which each planned task was last done, by `equipment/task`. */
  tasksDone: Record<string, { seconds: Seconds; cycles: number }>;
  /** Why it is not working now, since when, and the seconds each reason has cost so far. */
  cause: DowntimeCause | null;
  causeSince: Seconds;
  causeTime: Partial<Record<DowntimeCause, Seconds>>;
  /** Cycles since each routine last ran, by `equipment/routine`. */
  sinceRoutine: Record<string, number>;
  status: StationStatus;
  since: Seconds;
  /** Every status the station has been in this shift and when it began, oldest first, for the shift's timeline. */
  statuses: Array<{ status: StationStatus; at: Seconds }>;
  /** Since when it has done nothing but wait after a cycle or a step of its phases ended: the pause between two
   * units. Null while it works, before it has worked, and once anything else has stopped it. */
  gapSince: Seconds | null;
  /** Seconds spent in each status. */
  time: Record<StationStatus, Seconds>;
  made: number;
  madeBad: number;
  rejected: number;
  reworked: number;
}

export interface Alarm {
  id: string;
  at: Seconds;
  station: string;
  equipment?: string;
  priority: AlarmPriority;
  kind: 'fault' | 'warning' | 'safety' | 'hold' | 'trip';
  text: string;
  /** What to do about it, in plain words, for whoever reads it first. */
  next: string;
  active: boolean;
  acknowledged: { person: string; at: Seconds } | null;
  clearedAt: Seconds | null;
  workOrder?: string;
  /** Set aside by a person for a while, with their reason; it comes back when the time is up. */
  shelved: { person: string; at: Seconds; until: Seconds; reason: string } | null;
  /** Held back because it was raised during an alarm flood. */
  heldBack: boolean;
}

export type WorkOrderState =
  | 'requested'
  | 'assigned'
  | 'on-site'
  | 'locked-out'
  | 'zero-energy'
  | 'diagnosed'
  | 'in-repair'
  | 'repaired'
  | 'verified'
  | 'signed-off'
  | 'closed';

/** The step of a repair a history entry finishes, in the order a repair takes them. A plant with repair checks
 * (`repairChecks`) adds proving zero energy and finding the cause after the lockout, and the operator's sign-off
 * before the approval. */
export type RepairStage = 'reported' | 'sent' | 'on-site' | 'locked-out' | 'zero-energy' | 'diagnosed' | 'repaired' | 'lock-off' | 'tested'
  | 'signed-off' | 'approved';
/** The step of a jam a history entry finishes, in the order an operator takes them. */
export type JamStage = 'stopped' | 'guard-open' | 'cleared' | 'guard-shut' | 'reset' | 'restarted';

export interface WorkOrderEntry {
  at: Seconds;
  text: string;
  person?: string;
  /** Set on the entry that finishes a step, so the step can be shown with who took it and when. */
  stage?: RepairStage | JamStage;
}

export interface WorkOrder {
  id: string;
  /** Set when a reading passes its alarm level: work that could wait for a gap is now due at once. */
  urgent?: boolean;
  /** `planned` is a task due by its counter; its `mode` is the task's id. */
  kind: 'corrective' | 'predictive' | 'jam' | 'planned';
  station: string;
  equipment: string;
  mode: string;
  /** The spare part taken from stock for it, by id. */
  partUsed?: string;
  createdAt: Seconds;
  state: WorkOrderState;
  assignee: string | null;
  arrivesAt: Seconds | null;
  closedAt: Seconds | null;
  /** When the station stopped for this work, to count its downtime. */
  stoppedAt: Seconds | null;
  history: WorkOrderEntry[];
}

export type LogKind =
  | 'status'
  | 'fault'
  | 'warning'
  | 'alarm'
  | 'action'
  | 'refused'
  | 'repair'
  | 'routine'
  | 'reject'
  | 'rework'
  | 'finished'
  | 'escaped'
  | 'drill'
  | 'stock'
  | 'flood'
  | 'handover';

export interface LogEntry {
  at: Seconds;
  kind: LogKind;
  station?: string;
  person?: string;
  text: string;
}

export type EventKind = 'cycle-end' | 'failure' | 'routine-end' | 'repair-end' | 'arrive' | 'crew' | 'scenario' | 'unshelve' | 'restock' | 'disturbance' | 'flood-check' | 'readings' | 'chart' | 'bypass-end' | 'lab';

export interface SimEvent {
  at: Seconds;
  /** Ties at one time are taken in the order they were scheduled, so a run replays exactly. */
  seq: number;
  kind: EventKind;
  station?: string;
  token?: number;
  equipment?: string;
  mode?: string;
  workOrder?: string;
  alarm?: string;
  /** For a restock: the spare part and how many arrive. For a disturbance: its id. */
  part?: string;
  quantity?: number;
  disturbance?: string;
  /** For a crew step: what the simulated person does. */
  crew?: CrewStep;
}

export interface CrewStep {
  key: string;
  person: string;
  action: ActionId;
  station: string;
  alarm?: string;
  workOrder?: string;
  technician?: string;
}

/** One phase of one batch: when it ran, how long it waited for material, and what it took. */
export interface BatchPhase {
  id: string;
  name: string;
  startedAt: Seconds | null;
  endedAt: Seconds | null;
  /** Seconds its steps waited for material before they could start. */
  waited: Seconds;
  /** What it took, by buffer. */
  took: Record<string, number>;
}

/** One run of a station's phases from the first charge to the finished batch. */
export interface BatchRecord {
  id: string;
  station: string;
  number: number;
  startedAt: Seconds;
  endedAt: Seconds | null;
  /** The name of the unit it made, once made. */
  made: string | null;
  /** What it took, by the name of each delivery or batch, in the buffer's measure: what a trace follows back. */
  lots: Record<string, number>;
  phases: BatchPhase[];
}

export interface Simulation {
  def: PlantDefinition;
  seed: number;
  random: Random;
  now: Seconds;
  seq: number;
  queue: SimEvent[];
  buffers: Record<string, BufferRun>;
  stations: Record<string, StationRun>;
  alarms: Alarm[];
  workOrders: WorkOrder[];
  log: LogEntry[];
  /** Each signal's readings, by `station/equipment/signal`, one per cycle. */
  trends: Record<string, Array<[Seconds, number]>>;
  finished: Array<{ at: Seconds; unit: Unit; good: boolean }>;
  /** Every batch a station with phases has started, oldest first. */
  batches: BatchRecord[];
  /** What sources and opening stock have put into each buffer, in that buffer's measure. */
  supplied: Record<string, number>;
  /** Balanced material that has left the plant in finished units. */
  shipped: number;
  counters: Record<string, number>;
  /** The number sequence each unit name draws from, by the name that leads it. Names a station turns into one another
   * one for one share a sequence, so a unit keeps its number through every rename and no two units share a name. */
  numbering: Map<string, string>;
  /** The roles the simulation plays for itself; a person at the screen plays the rest. */
  simulated: ReadonlySet<RoleId>;
  crewTimes: CrewTimes;
  /** Crew steps already scheduled, so a step is planned once. */
  planned: Set<string>;
  /** Time during which at least one station was down, and since when it has been, for the line's availability. */
  lineDown: { seconds: Seconds; since: Seconds | null };
  /** Spare parts on the shelf, by id, and the orders on their way. */
  stock: Record<string, number>;
  onOrder: Array<{ part: string; quantity: number; arrivesAt: Seconds }>;
  /** Alarm flood: when the one under way began, when each recent alarm was raised, and the shift's totals. */
  flood: { since: Seconds | null; recent: Seconds[]; floods: number; heldBack: number };
  quality: QualityState;
  safety: SafetyState;
  /** The same for each shop or area, by its id, for each shop's availability. */
  areaDown: Record<string, { seconds: Seconds; since: Seconds | null }>;
}
