/* The one vocabulary the Checks panel speaks. A need is something the user stated; a check
 * is something that was worked out about the design. Each check says which needs it bears
 * on, and a need is only as good as its checks: with none it is Not checked, never Pass.
 * Nothing here is stored. See docs/checks.md. */

import type { BodyRegionId, PartDocument, Study } from '../precision/documents';
import type { StudyFaces } from '../solver/spec';
import type { CadDocument } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { LibraryView } from '../library/view';
import type { Category } from '../library/catalog';
import type { FitOffer } from '../library/holeFit';
import type { Builds } from '../library/pinCheck';
import type { PartCheck } from '../precision/useChecks';
import type { FitResult } from '../precision/fit';
import type { WireFitResult } from '../precision/wireFit';
import type { SolveResult } from '../solver/api';
import type { Units } from '../units/units';
import type { BudgetRate } from '../workspace/charter';

/** A note is something worth reading that may be exactly what the designer means: it never counts as something to fix. */
export type Verdict = 'pass' | 'fail' | 'not-checked' | 'out-of-date';
export type CheckState = Verdict | 'note';

/** The words the user sees, and the order the worst comes first. */
export const stateLabels: Record<CheckState, string> = {
  pass: 'Pass', fail: 'Fail', 'not-checked': 'Not checked', 'out-of-date': 'Out of date', note: 'Note',
};
/** The tag of a Pass that carries a caution: it is not a bare Pass. */
export const tagLabel = (state: CheckState, caution?: string): string => state === 'pass' && caution ? 'Pass - read first' : stateLabels[state];
export const stateOrder: readonly CheckState[] = ['fail', 'out-of-date', 'note', 'not-checked', 'pass'];
export const worstOf = <S extends CheckState>(states: readonly S[]): S | null =>
  stateOrder.find((state): state is S => (states as readonly CheckState[]).includes(state)) ?? null;

/** What a need is judged by. Checks name the needs they bear on by these. */
export type NeedId = 'payload' | 'reach' | 'cycle-time' | 'weight-limit' | 'budget' | 'grip-force' | 'safety-factor';

/** Where "Show me" goes. The workspace decides how each is done. */
export type ShowTarget =
  /** A component of the open assembly. */
  | { kind: 'component'; instanceId: string }
  /** A part's face that broke a rule, opening the component if it is in an assembly. */
  | { kind: 'face'; partId: string; instanceId: string | null; faceKey: string }
  /** A component's study, with its result. */
  | { kind: 'study'; instanceId: string | null }
  /** The standard parts and what each is rated for. */
  | { kind: 'ratings' }
  /** A motor's drive: the joint it turns and the torque the joint needs, or a gripper servo's grip, in the standard parts. */
  | { kind: 'motor'; instanceId: string }
  /** A stepper driver's cooling and its check, in the standard parts. */
  | { kind: 'driver'; instanceId: string }
  /** The Standard parts, on a kind of part to add. */
  | { kind: 'library'; category: Category }
  /** The part's own process setup. */
  | { kind: 'setup'; partId: string; instanceId: string | null }
  /** The requirements and the mass of the open design, in the model panel. */
  | { kind: 'design' }
  /** One finding of the assembly's fit, shown in the assembly where it is, or the fit panel when there is none. */
  | { kind: 'fit'; findingId: string | null }
  /** Something drawn in the layout, such as a tension cable, selected in the Layout panel and the view. */
  | { kind: 'layout'; itemId: string }
  /** A cable run, in the wiring panel and the view, and where it meets a part when a crossing is named. */
  | { kind: 'wire'; runKey: string | null; crossingId: string | null };

/** Something extra a row carries beyond the one line. */
export type Detail = { kind: 'findings'; versionId: string; instanceId: string | null };

/** A fix the check can put in the review queue instead of only describing. Nothing changes until it is accepted. */
export interface Remedy {
  label: string;
  action: { kind: 'joint-thread'; jointIds: string[]; thread: string } | { kind: 'pin-size'; jointIds: string[]; diameterMm: number } | { kind: 'hole-size'; offer: FitOffer };
}

/** One line of a check's working: what it takes against what it can take, with the share used. */
export interface CheckFigure {
  name: string;
  /** What the design asks of it, with the safety factor on, and what it can bear, as shown. */
  takes: string;
  limit: string;
  /** Takes over limit: 1 is all of it, over 1 fails. Infinity where there is nothing to bear it. */
  share: number;
  /** Where the limit comes from, or what the line is made of. */
  note?: string;
  /** A heading for the lines that follow, where they rest on something different from the ones before. */
  group?: string;
}

export interface CheckEntry {
  /** Stable across runs, so a row keeps its place and its marks. */
  id: string;
  title: string;
  state: CheckState;
  /** Why it has this state, in a sentence or two, with the figures. */
  why: string;
  /** What to do about it. Only where there is something to do. */
  fix?: string;
  /** A sentence to read before trusting a Pass. The row keeps its state, so counts are unchanged, but its tag reads "Pass - read first", not a bare Pass. */
  caution?: string;
  /** The working behind the verdict, line by line, for a check made of several limits. */
  figures?: { caption: string; rows: CheckFigure[] };
  /** How a figure of it was worked out, one step each, and where it comes from: shown folded under the row. */
  working?: { source: string; steps: string[] };
  /** Fixes it can propose for review. */
  remedies?: Remedy[];
  /** Parts that have to be built before it can tell which fixes to offer. */
  trials?: PartDocument[];
  show: ShowTarget;
  /** The needs this check bears on. */
  needs: NeedId[];
  /** Components it concerns, so the tree can mark them. */
  components: string[];
  /** Where the answer comes from, such as "Rated limits". */
  source: string;
  detail?: Detail;
}

/** The figures of a check in a sentence, for where a table cannot go: the report. */
export function figuresText(figures: NonNullable<CheckEntry['figures']>): string {
  const share = (value: number) => Number.isFinite(value) ? `${value > 0 && value < 0.005 ? 'under 1' : Math.round(value * 100).toLocaleString('en-US')}%` : 'over';
  return `${figures.caption}: ${figures.rows.map(row => `${row.name}${row.takes ? ` ${row.takes} against ${row.limit}` : ''} (${share(row.share)})`).join('; ')}.`;
}

export interface NeedEntry {
  id: string;
  /** The requirement's id as the user stated it, or the setting. */
  label: string;
  /** What was stated: "1 kg". */
  stated: string;
  /** Where it came from: "You said", "Assumed", "Project setting". */
  basis: string;
  state: Verdict;
  why: string;
  fix?: string;
  show: ShowTarget;
  /** The checks that judge it. */
  checks: string[];
}

/** A solved study: the saved result, or the one from this session, and what it was solved from. */
export interface SolvedRun { fingerprint: string; result: SolveResult }

/** How the fit of the open assembly stands: what it is now, the result worked out, and whether one is being worked out. */
export interface FitState {
  /** The fingerprint of the assembly as it is. */
  current: string;
  run: FitResult | undefined;
  running: boolean;
  /** Why the last attempt could not be made. */
  error: string | null;
}

/** How the cables of the open assembly stand against its parts: what the wiring is now, the result worked out,
 * whether one is being worked out, and why the last attempt failed. */
export interface WireState {
  /** The fingerprint of the assembly and its wiring as they are. */
  current: string;
  run: WireFitResult | undefined;
  running: boolean;
  error: string | null;
}

/** Everything a check may read, so a provider is a pure function of it. */
export interface CheckInput {
  /** The open document. */
  document: CadDocument;
  units: Units;
  library: LibraryView;
  rebuilt: Rebuilt;
  /** How the build of a part ended, a trial one included. Where absent, `rebuilt` is asked. */
  builds?: Builds;
  /** The project's required safety factor, and whether it is the default. */
  safetyFactor: { value: number; basis: 'default' | 'set' };
  /** What the design and the project state, by requirement id. */
  stated: ReadonlyMap<string, StatedNeed>;
  facesOf: (part: PartDocument) => StudyFaces;
  solvedRun: (study: Study) => SolvedRun | undefined;
  /** The parts of your own on screen, once each, with how their process rules came out. */
  parts: CheckedPart[];
  partChecks: ReadonlyMap<string, PartCheck>;
  /** Modeled parts of your own with no process chosen. */
  unchosen: number;
  /** Absent for a part, which has nothing to fit against. */
  fit?: FitState;
  /** Absent for a part, which has no cables. */
  wires?: WireState;
  /** What the user entered for the budget's currency in US dollars; absent or null until they do. */
  budgetRate?: BudgetRate | null;
}

export interface StatedNeed { id: string; label: string; value: number | string; unit: string | null; basis: string }

export interface CheckedPart {
  part: PartDocument;
  /** The first component that is this part, when an assembly is open. */
  instanceId: string | null;
}

/** A source of checks. It registers itself once; later checks (fit, screw holes, motor
 * torque, bolt joints) are added the same way and appear in the panel with no other change. */
export interface CheckProvider {
  id: string;
  run: (input: CheckInput) => CheckEntry[];
}

export interface ChecksReport {
  /** The open document the checks are of. */
  documentId: string;
  documentName: string;
  needs: NeedEntry[];
  checks: CheckEntry[];
  /** How many checks are Fail or Out of date: what the ribbon counts. */
  toFix: number;
  counts: Record<CheckState, number>;
  /** Present when the list was narrowed to the checks of the parts of the body a design is for, and how many checks that left out. */
  narrowedTo?: { regions: readonly BodyRegionId[]; hidden: number };
}
