/* What a plant is made of, as data: the shops, the stations in them, the machines and robots in each station, how each
 * of those fails and what it shows before it does, and where material waits between stations. The layer is shared by
 * every plant MechaFlow simulates (a car plant and a dish soap plant so far), so nothing here names a product: a unit
 * is anything a station takes in and gives out, counted or measured, and a tank is a buffer whose capacity is litres,
 * kilograms or kilowatt-hours.
 * See docs/plant-simulation.md. */

import type { AssuranceDef, CodingDef, HazardDef, ReadingDef } from './assurance';
import type { FlowsheetDef } from './flowsheet';

/** Every time in the simulation is in seconds from the start of the shift. */
export type Seconds = number;

/** How a quantity is counted: whole units, material measured in litres or kilograms, or energy in kilowatt-hours
 * (the cooling a chiller has in hand, the heat in a hot water circuit). */
export type Measure = 'count' | 'litre' | 'kilogram' | 'kilowatt-hour';

/** The unit a measured quantity is written with; a count has none. */
export const measureUnits: Readonly<Record<Measure, string>> = { count: '', litre: 'L', kilogram: 'kg', 'kilowatt-hour': 'kWh' };

/** A published or estimated figure's origin, so a reader can tell a sourced number from an assumption. */
export interface Basis {
  /** What the figure rests on, in a few words, such as "ISO 20816-3 zone B/C boundary for a rigid mount". */
  text: string;
  /** A link to the source when there is one. */
  url?: string;
  /** An estimate is said to be one wherever it is shown. */
  estimate?: boolean;
}

export interface AreaDef {
  id: string;
  name: string;
  /** What this shop or area does, in one sentence. */
  does: string;
}

export interface BufferDef {
  id: string;
  name: string;
  /** How much it holds, in its measure: bodies on a conveyor, litres in a tank. */
  capacity: number;
  measure: Measure;
  kind: 'conveyor' | 'storage' | 'rack' | 'tank' | 'vehicle-loop';
  area?: string;
  /** What it holds when the shift starts. */
  initial?: number;
  /** A station that waits only for this buffer is down for this reason and not starved: the token a cleaning hands
   * back, which the vessel waits for while it is cleaned. */
  waitIs?: 'cleaning';
  /** Kilograms per litre of what it holds, for a tank measured in kilograms, so its volume can be shown too. */
  density?: number;
}

/** Material that comes from outside the plant: coil steel, bought parts, raw chemicals. It keeps its buffer full. */
export interface SourceDef {
  id: string;
  name: string;
  into: string;
  /** How much one delivery adds; the buffer is topped up after every take, so a source never runs dry. */
  quantity: number;
  unitName: string;
}

/** A signal a machine shows that rises as it wears, read every cycle: vibration, a temperature, a tip's diameter. */
export interface SignalDef {
  id: string;
  name: string;
  unit: string;
  /** Its value on a healthy, freshly serviced machine. */
  start: number;
  /** Its value when the shift starts, for a machine that has run since it was last serviced; `start` when not given. */
  initial?: number;
  /** Past this the machine asks for maintenance. */
  warn: number;
  /** Between the warning and the limit: past this the reading is in alarm, and the work it asked for is due now. */
  alarm?: number;
  /** At this the failure mode that reads it happens. */
  limit: number;
  /** The rates once a repair has returned the reading to its start value, where they differ: a new part wears at its
   * life's pace, while the one the shift began with may be at its end. */
  renewed?: { risePerCycle?: number; risePerHour?: number };
  /** A reading that falls toward trouble, such as a flow or a vacuum: its warning lies below its healthy value, its
   * alarm below that and its limit lowest, and what it "rises" by each cycle or hour is how much it falls. */
  falls?: boolean;
  /** How much it rises each cycle. */
  risePerCycle: number;
  /** How much it rises each running hour, for wear that follows time under load and not the count of units. */
  risePerHour?: number;
  /** Spread of each rise, as a fraction of it, so two machines of one kind do not wear in step. */
  noise?: number;
  basis: Basis;
}

/** Who can put a failure right: an operator clears a jam at the cell, a technician repairs anything else. */
export type RepairBy = 'operator' | 'maintenance';

export interface RepairDef {
  /** Hands-on time once the person is there and the machine is safe to work on. */
  minutes: number;
  by: RepairBy;
  /** Steps in plain words, shown to the person doing them. */
  steps: string[];
  /** A spare the repair uses, if any. */
  spare?: string;
  /** The stocked spare part it uses, by its id in the plant's `spares`: one is taken from stock when the repair
   * starts, and the repair waits while there is none. */
  part?: string;
  /** Signals the repair returns to their start value. */
  resets?: string[];
  /** What the work is when it is not a repair: a calibration or a cleaning, whose stopped time is counted as that. */
  kind?: TaskKind;
  /** Whether the machine must be locked out first. A jam cleared through an interlocked guard is not. */
  lockout: boolean;
}

export type AlarmPriority = 'critical' | 'high' | 'medium' | 'low';

/**
 * One way a piece of equipment fails.
 *  - wear: a signal rises each cycle and the mode happens when it reaches its limit, after a warning at its warn level;
 *  - random: no warning, at a mean number of running hours apart (an electronic fault, a burst hose);
 *  - jam: like random, short, and cleared at the cell by an operator.
 * A mode stops the station, or, with effect `defects`, lets it run and makes bad units once its signal passes warn.
 */
export interface FailureModeDef {
  id: string;
  name: string;
  cause: 'wear' | 'random' | 'jam';
  /** For wear: the id of the signal (on the same equipment) that drives it. */
  signal?: string;
  /** For random and jam: mean running hours between failures. */
  mtbfHours?: number;
  effect: 'stop' | 'defects';
  /** For effect `defects`: the share of units made bad when the signal is at its limit, rising from none at warn. */
  defectRate?: number;
  /** The defect a unit carries when this mode makes one. */
  defect?: string;
  priority: AlarmPriority;
  repair: RepairDef;
  /** Its ISO 14224 failure mode code, such as VIB or ELP, where one fits. */
  code?: string;
  /** What the technician finds when looking for the cause, in a sentence. */
  finding?: string;
  basis?: Basis;
}

/** Why a planned task stops the station, for the downtime figures. */
export type TaskKind = 'maintenance' | 'calibration' | 'cleaning';

/**
 * Planned maintenance on a piece of equipment, due by a counter and not by a reading: every so many running hours
 * or cycles, whichever comes first. When it falls due the plant raises a planned work order, and the station stops
 * for it once a technician is there.
 */
export interface PlannedTaskDef {
  id: string;
  name: string;
  kind?: TaskKind;
  every: { hours?: number; cycles?: number };
  /** What its counters read when the shift starts, on a machine that has run since the task was last done. */
  done?: { hours?: number; cycles?: number };
  minutes: number;
  steps: string[];
  lockout: boolean;
  part?: string;
  /** Signals the task returns to their start value. */
  resets?: string[];
  basis: Basis;
}

/** A spare part kept in the plant's store. */
export interface SpareDef {
  id: string;
  name: string;
  /** How many are on the shelf when the shift starts. */
  stock: number;
  /** At or under this many, more are ordered. */
  reorderAt: number;
  /** How many one order brings. */
  orderQuantity: number;
  /** Minutes from the order to the part on the shelf. */
  leadMinutes: number;
  basis?: Basis;
}

/** Something from outside that stops several stations at once, such as a dip in the supply voltage that trips their
 * drives. Each stopped station needs a person to restart it; nothing is broken. */
export interface DisturbanceDef {
  id: string;
  name: string;
  /** Mean hours of the shift's clock between two of them. */
  everyHours: number;
  /** The stations it stops. */
  stations: string[];
  priority: AlarmPriority;
  /** What each stopped station's alarm says happened, such as "its drive tripped on a voltage dip". */
  says: string;
  basis: Basis;
}

/** How a plant handles its alarms, after ISA-18.2. */
export interface AlarmRules {
  /** More than this many new alarms inside the window is a flood; ISA-18.2 gives ten in ten minutes for one operator. */
  floodCount: number;
  floodSeconds: Seconds;
  /** The flood is over once the window holds fewer than this many. */
  floodEndCount: number;
  /** The longest an alarm may be shelved, in minutes. */
  shelveMaxMinutes: number;
  /** Priorities that may not be shelved. */
  neverShelve: AlarmPriority[];
  basis: Basis;
}

/** The extra steps a plant asks of a repair before the machine runs again. Each is a step someone takes and signs. */
export interface RepairChecks {
  /** After the lock goes on, the technician tries to start the machine and releases stored energy before touching it. */
  zeroEnergy?: boolean;
  /** The technician finds and records the cause before repairing. */
  findCause?: boolean;
  /** An operator signs the tested machine off before its restart can be approved. */
  signOff?: boolean;
}

/** Something the machine does on its own every so many cycles that keeps wear down: tip dressing, a nozzle wipe, a rinse. */
export interface RoutineDef {
  id: string;
  name: string;
  everyCycles: number;
  seconds: number;
  /** The signal it lowers, and by how much each time. */
  lowers: { signal: string; by: number };
}

export type EquipmentKind = 'robot' | 'machine' | 'conveyor' | 'tool' | 'vehicle' | 'sensor' | 'vessel' | 'pump' | 'person';

/** A machine, a robot or a group of identical ones in a station, with what it is and how it fails. */
export interface EquipmentDef {
  id: string;
  name: string;
  kind: EquipmentKind;
  /** How many identical ones; their failures are counted for the group. */
  count?: number;
  does: string;
  /** Ratings such as payload and reach, as label and value. */
  spec?: Array<[string, string]>;
  /** The make and model the ratings are for, and the data sheet or page they come from. */
  model?: { name: string; basis: Basis };
  signals?: SignalDef[];
  failureModes: FailureModeDef[];
  routines?: RoutineDef[];
  tasks?: PlannedTaskDef[];
}

/** How a station's working space keeps people safe while its machines move. */
export interface SafetyCellDef {
  guards: Array<'fence' | 'interlocked-door' | 'light-curtain' | 'area-scanner' | 'speed-and-separation' | 'power-and-force-limit' | 'two-hand-control'>;
  /** Stop category when a guard opens: 0 cuts power at once, 1 brakes under power then cuts it, 2 holds under power. */
  stopCategory: 0 | 1 | 2;
  describe: string;
  basis?: Basis;
}

export interface QualityDef {
  /** The share of units a healthy station makes bad, and what is wrong with them. */
  defectRate?: number;
  defect?: string;
  /** An inspection: finds a defect a unit carries with this probability and sends the unit to the station's reject
   * buffer. It sees only the defects `finds` names, by name, and every defect when that is not given. */
  inspects?: { detection: number; checks: string; method: string; finds?: string[]; basis?: Basis };
  /** Rework: takes off a unit the defects the inspection that rejected it found, and leaves the rest. */
  rework?: boolean;
  /** Every unit waits after its cycle until a quality inspector releases it, such as a batch waiting on a lab test. */
  hold?: { reason: string };
}

export interface StationInput {
  buffer: string;
  /** How much one cycle takes from it: one body, or half a litre. */
  take: number;
}

/** What a phase of a batch does, in the words of ISA-88's equipment phases. The engine runs every kind the same way. */
export type PhaseKind = 'charge' | 'dose' | 'transfer' | 'react' | 'mix' | 'heat' | 'cool' | 'hold' | 'sample' | 'rinse' | 'wash';

/**
 * One phase of a station's cycle, in the ISA-88 sense: a batch vessel charges, doses, mixes, holds and is sampled in
 * turn, and each phase takes its own material when it starts. A phase waits, with the batch in the vessel, until that
 * material is there.
 */
export interface PhaseDef {
  id: string;
  name: string;
  kind: PhaseKind;
  /** What it does and why, in one sentence. */
  does: string;
  seconds: Seconds;
  /** What it takes from buffers. Over a station's phases these add up to its `inputs`. */
  takes?: StationInput[];
  /** Split into this many equal steps, each taking its share when it starts and lasting its share of the time, for a
   * dose that goes in a little at a time against a reading or a cooling duty. One step when not given. */
  steps?: number;
  basis?: Basis;
}

/** Something a cycle sends out besides its product, down a route of its own: a sample to the laboratory, hold-up in a
 * filter, a reject stream to drain. It leaves when the cycle ends and waits, like the product, for room where it goes. */
export interface SideOutput {
  /** What the route is, in a few words, such as "Quality control sample". */
  name: string;
  buffer: string;
  quantity: number;
  unitName: string;
}

export interface StationDef {
  id: string;
  name: string;
  area: string;
  /** A short kind, such as `spot-weld-cell`, that a plant's own drawings and words can key on. */
  kind: string;
  does: string;
  /** The processes it does, by their ids on the product's list of processes: a made part's step at this station must
   * name one of them. */
  processes?: string[];
  /** One cycle takes `take` from every input: two inputs make an assembly. */
  inputs: StationInput[];
  /** `contents: true` makes a measured output as large as what the cycle took in, less its side outputs, instead of
   * the fixed `make`: emptying a rejected bottle gives back what that bottle held. */
  output: {
    buffer: string;
    make: number;
    unitName: string;
    contents?: boolean;
    /** The output is the first input carried on, as a pump, a filter or a transfer line does: it keeps that unit's name
     * and lot, so what is later made from it names the delivery or batch it came from. */
    moves?: boolean;
  };
  /** Where an inspection sends a unit it finds bad. */
  reject?: string;
  cycleSeconds: number;
  /** The cycle as phases in order; their seconds add up to `cycleSeconds` and their takes to `inputs`. */
  phases?: PhaseDef[];
  /** What else each cycle sends out, and where. */
  also?: SideOutput[];
  /** A vessel that makes its batch in place: the output buffer is the vessel itself, so the next cycle starts only
   * once that buffer has been emptied. */
  emptyFirst?: boolean;
  /** Starts a cycle only when its output buffer has room for what the cycle makes: a tanker is unloaded only into
   * a tank that can take its whole load. */
  roomFirst?: boolean;
  /** What its drives draw from the electrical supply while it works, for the energy figures. */
  power?: { kW: number; basis: Basis };
  equipment: EquipmentDef[];
  cell?: SafetyCellDef;
  quality?: QualityDef;
  /** What the material here can do to a person, and what anyone who works here wears. */
  hazards?: HazardDef[];
  /** Readings of the process that alarm and trip the station. */
  readings?: ReadingDef[];
  /** Marks each unit it makes with its lot and dates. */
  codes?: CodingDef;
}

/** One statement on a data sheet. A statement that holds a figure says what the figure rests on. */
export interface Fact {
  text: string;
  basis?: Basis;
}

/** A limit on a reading: one number for a reading that rises or falls toward trouble, a low and a high for a band. */
export type Limit = number | { low: number; high: number };

/** One level of a reading. `says` gives it in words as the data sheet does, with its qualifier ("5.1, the top of zone
 * B", "pot level up 10% of span in 24 h"); `at` is the level itself in the reading's unit when it is one number or a band. */
export interface SheetLimit {
  at?: Limit;
  says: string;
}

/** The reading that shows a failure coming, with the levels at which it warns, alarms and trips. */
export interface SheetReading {
  /** What is read, such as "Bearing housing vibration". */
  name: string;
  unit: string;
  /** Which way trouble shows: the reading rises, falls, or leaves a band on either side. */
  trouble: 'rises' | 'falls' | 'band';
  warning?: SheetLimit;
  alarm?: SheetLimit;
  /** The level at which the machine stops by itself, where it has one. */
  trip?: SheetLimit;
  /** What happens at the alarm or trip, or what to do about it. */
  action: string;
}

/** A way a machine fails, as its data sheet lists it. The engine does not act on it: a failure it runs is a
 * `FailureModeDef` on the station's equipment. */
export interface SheetFailureMode {
  name: string;
  /** Its ISO 14224 failure mode code, such as VIB or ELP, where one fits. */
  code?: string;
  /** How bad it is, in ISO 14224's words. */
  severity?: 'critical' | 'degraded' | 'incipient';
  reading?: SheetReading;
  /** What its limits rest on; given whenever it has a reading. */
  basis?: Basis;
  /** Where it runs, for a sheet that covers several stations or pieces of equipment: the ids of the stations or of the
   * equipment it is about, when its words do not name them. */
  on?: string[];
}

/** A planned maintenance task and when it comes due, whichever of its intervals is reached first. */
export interface SheetTask {
  task: string;
  /** Running hours, cycles and calendar days; `when` holds an interval that is an event instead, such as "each batch". */
  every: { hours?: number; cycles?: number; days?: number; when?: string };
  /** Who does it; `automatic` for a task the machine does by itself. */
  by: Array<RoleId | 'automatic'>;
  basis: Basis;
  /** Where it is done, as a failure mode's `on`. */
  on?: string[];
}

/** Where a machine is in the simulation: a station or one piece of its equipment, a buffer, or a source. */
export type SheetPlace = { station: string; equipment?: string } | { buffer: string } | { source: string };

/** A machine's data sheet: what an engineer reads before buying, running or repairing it. */
export interface DataSheet {
  /** The machine's tag on the plant's drawings, such as "P-101". */
  tag: string;
  name: string;
  area: string;
  /** Every place it has in the simulation; empty for a machine the simulation does not run, which says why in `outside`. */
  at: SheetPlace[];
  outside?: string;
  purpose: string;
  /** Capacity and rate. */
  capacity: Fact[];
  /** Materials of construction. */
  materials: Fact[];
  /** Drive and power. */
  drive: Fact[];
  /** Instruments and signals. */
  instruments: Fact[];
  interlocks: Fact[];
  failureModes: SheetFailureMode[];
  maintenance: SheetTask[];
  hazards: Fact[];
}

/** A meter on a supply: it reads what the stations have taken from a buffer or, for a ledger nothing draws from such
 * as water sent to the sewer, what the buffer holds. */
export interface MeterDef {
  id: string;
  name: string;
  buffer: string;
  reads?: 'taken' | 'held';
}

/** One step in making a part: the station that does it and the process it does there, by its id on the product's
 * list of processes. */
export interface PartStep {
  station: string;
  process: string;
}

/**
 * How one line of the product's parts list reaches the product. A made part goes through its steps in the plant, in
 * order; a bought part arrives from a source straight at the station that fits it, in the order the product is built.
 * Either way it joins the product at one station. The engine does not move parts by these routes: its units are what
 * stations take and make, and a route says which of them carry this part.
 */
export interface PartRoute {
  /** The part's id on the product's parts list. */
  part: string;
  name: string;
  /** How many one unit of the product takes. */
  quantity: number;
  source: 'make' | 'buy';
  /** For a made part, its steps in order; empty for a bought part, whose processes are its supplier's. */
  steps: PartStep[];
  /** For a bought part, the source that delivers it to the station that fits it. */
  delivery?: string;
  /** The station where it joins the product. */
  fittedAt: string;
  /** How it is joined there, such as bolted, spot-welded or filled. */
  join: string;
}

/** The people a plant has on a shift; each acts in one role. Names are made up: everyone here is simulated. */
export interface PersonDef {
  id: string;
  name: string;
  role: RoleId;
  /** The areas an operator looks after, which only decide whom the simulated crew sends first: any operator may act
   * at any station. Empty means the whole plant. */
  areas?: string[];
}

export type RoleId = 'operator' | 'team-leader' | 'maintenance' | 'quality' | 'supervisor' | 'engineer' | 'admin';

/** How long the simulated crew takes for each step when no person at the screen takes it, in seconds. */
export interface CrewTimes {
  acknowledge: Seconds;
  dispatch: Seconds;
  travel: Seconds;
  lockout: Seconds;
  verify: Seconds;
  approve: Seconds;
  reset: Seconds;
  release: Seconds;
  /** How long work that can wait (asked for by a warning, or due by a counter) is left before a technician is sent,
   * so it can be done in a gap; `dispatch` when not given. Work a reading's alarm level calls for is sent at once. */
  planned?: Seconds;
}

/** A failure the plant is told to have at a set time, for a drill, a test or a film, instead of waiting for chance. */
export interface ScenarioFault {
  at: Seconds;
  station: string;
  equipment: string;
  mode: string;
}

export interface PlantDefinition {
  id: string;
  name: string;
  /** What the plant makes, in one sentence for someone who has never seen it. */
  summary: string;
  /** `piece` names the unit people buy when the plant ships it packed, such as a bottle on a pallet: the station
   * whose output is one piece. Every packed unit then carries how many pieces it holds; `perUnit` is how many a
   * finished unit holds, which turns the plan into pieces. */
  product: { name: string; unit: string; units: string; measure: Measure; piece?: { station: string; unit: string; units: string; perUnit: number } };
  /** The measure the plant's material is balanced in. When set, a counted unit carries how much of that material it
   * was made from (a bottle its fill), so the balance follows material through counted units to the end of the line. */
  balance?: 'litre' | 'kilogram';
  /** The target time between finished units at the end of the line: the plan. */
  taktSeconds: Seconds;
  /** The fastest the line can finish one unit with nothing stopped, its slowest station's cycle: OEE's ideal time. */
  idealCycleSeconds: Seconds;
  shiftSeconds: Seconds;
  /** The clock time the shift starts, as hours and minutes, for display only. */
  shiftStart: { hour: number; minute: number };
  areas: AreaDef[];
  buffers: BufferDef[];
  sources: SourceDef[];
  stations: StationDef[];
  /** Buffers whose units leave the plant as its product; they are counted and emptied as they arrive. */
  sinks: string[];
  people: PersonDef[];
  crew?: Partial<CrewTimes>;
  /** Failures set for this plant's training run. */
  scenario?: ScenarioFault[];
  /** The spare parts in the store. */
  spares?: SpareDef[];
  disturbances?: DisturbanceDef[];
  /** Alarm shelving and flood handling; without it alarms are neither shelved nor held back. */
  alarmRules?: AlarmRules;
  repairChecks?: RepairChecks;
  /** Every machine's data sheet. */
  machines?: DataSheet[];
  /** The plant as a process flow drawing, for a plant that is read by its tanks and pipes. */
  flowsheet?: FlowsheetDef;
  /** Its tests, charts, emergency stops, spills and permits. */
  assurance?: AssuranceDef;
  /** How each part of the product is made or delivered, and where it is fitted. */
  parts?: PartRoute[];
  /** What the plant meters of its water, fuel and other supplies, for the overview. Electricity is metered from the
   * stations' drives without one. */
  meters?: MeterDef[];
}
