/* Binds the registry to one design: gathers the figures from its requirements, the
 * assumptions the user set and the built-in ones, and runs the screening checks. Nothing
 * is stored but what the user set, so a result can never outlive its inputs. */

import { findRequirement, provenanceLabels, withStated } from '../intent/brief';
import { fields, type FieldId } from '../intent/templates';
import type { LibraryView } from '../library/view';
import { editDocument } from '../precision/documentFile';
import type { AssemblyDocument } from '../precision/documents';
import { massRollUp, type MassRollUp } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { analysesOf, registryFor, type AnalysisSpec, type AssumptionSpec, type CheckId, type DomainRegistry } from './registry';
import { gripLimitedToMs, powerNeededW, timeToSpeedS, topSpeedMs, type Launch, type RoadLoad } from './vehicle';

/** `within` is only ever "not ruled out": a best case on assumed figures, never a pass. */
export type Verdict = 'within' | 'short' | 'unknown';

export interface Input {
  id: string;
  label: string;
  value: number | null;
  unit: string | null;
  units: readonly string[];
  /** A requirement is a target or choice of the design; an assumption only feeds the sums. */
  group: 'requirement' | 'assumption';
  /** Where the value came from, in words. */
  source: string;
  /** What the built-in value stands for, or what the requirement is. */
  why: string;
  /** Why the user holds the value they set. */
  reason: string;
  min: number;
  max: number;
  /** Set by the user here, so it can be put back to the built-in value. */
  own: boolean;
}

export interface Check {
  analysis: AnalysisSpec;
  verdict: Verdict;
  verdictLabel: string;
  /** The result in a few words. */
  headline: string;
  target: string | null;
  facts: string[];
  /** How it was worked out and what that leaves out. */
  method: string;
}

export interface DesignAnalyses {
  domain: DomainRegistry;
  inputs: Input[];
  checks: Check[];
  /** Screenings worked out somewhere else, such as on a part. */
  elsewhere: AnalysisSpec[];
  unsupported: AnalysisSpec[];
}

const TO_MS: Record<string, number> = { 'km/h': 1 / 3.6, mph: 0.44704 };
const TO_KG: Record<string, number> = { kg: 1, lb: 0.45359237 };
const TO_W: Record<string, number> = { kW: 1000, hp: 745.699872 };
/** The speed an acceleration time is timed to. */
const TIMED_TO: Record<string, { speed: number; label: string }> = {
  's to 100 km/h': { speed: 100 / 3.6, label: '100 km/h' },
  's to 60 mph': { speed: 60 * 0.44704, label: '60 mph' },
};
const requirementIds: FieldId[] = ['top-speed', 'acceleration', 'mass-budget', 'power'];
const requirementWhy: Partial<Record<FieldId, string>> = {
  'top-speed': 'The speed the car has to reach.',
  acceleration: 'The longest the run from rest may take.',
  'mass-budget': 'The most the finished car may weigh.',
  power: 'Peak output of the engine or motor. You choose it; it is not predicted from the parts.',
};

const shown = (value: number, digits = 3): string => value.toLocaleString('en-US', { maximumSignificantDigits: Math.max(digits, String(Math.round(value)).length) });
const quantity = (value: number, unit: string | null): string => unit ? `${shown(value)} ${unit}` : shown(value);

function inputsOf(assembly: AssemblyDocument, domain: DomainRegistry, templateId: string): Input[] {
  const required = requirementIds.map((id): Input => {
    const requirement = findRequirement(assembly.brief, id);
    const value = typeof requirement?.value === 'number' && fields[id].units.includes(requirement.unit ?? '') ? requirement.value : null;
    return {
      id, label: fields[id].label, value, unit: value === null ? fields[id].units[0] : requirement!.unit, units: fields[id].units,
      group: 'requirement', source: value === null ? 'Not recorded' : provenanceLabels[requirement!.provenance],
      why: requirementWhy[id]!, reason: '', min: 0, max: 1e6, own: false,
    };
  });
  const assumed = domain.assumptions.map((spec: AssumptionSpec): Input => {
    const own = assembly.assumptions?.find(item => item.id === spec.id && (spec.units.length ? spec.units.includes(item.unit ?? '') : item.unit === null));
    const standard = spec.values[templateId];
    return {
      id: spec.id, label: spec.label, value: own?.value ?? standard, unit: own ? own.unit : spec.units[0] ?? null, units: spec.units,
      group: 'assumption', source: own ? 'You set' : standard === null ? 'Not given' : 'Assumed',
      why: spec.why, reason: own?.reason ?? '', min: spec.min, max: spec.max, own: Boolean(own),
    };
  });
  return [...required, ...assumed];
}

interface Figures {
  si: (id: string, factors?: Record<string, number>) => number | null;
  input: (id: string) => Input;
  mass: MassRollUp;
  /** The mass the performance checks use, and where it came from. */
  used: { kg: number; said: string } | null;
  partsInTree: number;
  partsWeighed: number;
}

function figuresOf(assembly: AssemblyDocument, inputs: Input[], mass: MassRollUp): Figures {
  const input = (id: string) => inputs.find(item => item.id === id)!;
  const si = (id: string, factors?: Record<string, number>) => {
    const { value, unit } = input(id);
    return value === null ? null : value * (factors ? factors[unit!] : 1);
  };
  const estimate = si('curb-mass', TO_KG), budget = si('mass-budget', TO_KG);
  const given = estimate ?? budget;
  // It cannot come out lighter than what is already placed.
  const used = given === null && !mass.counted ? null
    : mass.massKg > (given ?? 0) ? { kg: mass.massKg, said: 'what the placed components weigh, which is more than the estimate or budget' }
      : { kg: given!, said: estimate === null ? 'the mass budget, assumed until you give an estimate' : 'your mass estimate' };
  const nodes = assembly.nodes.filter(node => node.kind === 'part');
  // A node's components are the instances of its part document, or its own library instance.
  const unweighed = new Set([...mass.missing, ...mass.unbuilt]);
  const partsWeighed = nodes.filter(node => assembly.instances.some(instance => !unweighed.has(instance.name)
    && (instance.id === `${node.id}:instance` || (node.part && instance.reference.documentId === node.part.documentId)))).length;
  return { si, input, mass, used, partsInTree: nodes.length, partsWeighed };
}

const roadLoad = ({ si, used }: Figures): RoadLoad => ({
  massKg: used!.kg, dragCoefficient: si('drag-coefficient')!, frontalAreaM2: si('frontal-area')!,
  rollingResistance: si('rolling-resistance')!, airDensity: si('air-density')!,
});

/** Everything the car weighs and is pushed by, or what is still missing. */
function launchOf(figures: Figures): Launch | string {
  if (!figures.used) return 'No mass to calculate with. Give a mass budget or estimate.';
  const power = figures.si('power', TO_W);
  if (power === null) return 'No power is recorded.';
  return {
    ...roadLoad(figures), wheelPowerW: power * figures.si('driveline-efficiency')!,
    tireGrip: figures.si('tire-grip')!, drivenShare: figures.si('driven-weight-share')!,
  };
}

type Outcome = Omit<Check, 'analysis' | 'verdictLabel'>;
const unknown = (why: string, target: string | null = null): Outcome => ({ verdict: 'unknown', headline: 'Not known yet', target, facts: [why], method: '' });

const assumedFigures = ({ input, used }: Figures): string =>
  `${quantity(used!.kg, 'kg')} (${used!.said}), Cd ${input('drag-coefficient').value}, frontal area ${input('frontal-area').value} m², `
  + `rolling resistance ${input('rolling-resistance').value}, ${Math.round(input('driveline-efficiency').value! * 100)}% of power reaching the road`;

function topSpeed(figures: Figures): Outcome {
  const wanted = figures.input('top-speed');
  const unit = wanted.unit!;
  const target = wanted.value === null ? null : quantity(wanted.value, unit);
  const launch = launchOf(figures);
  if (typeof launch === 'string') return unknown(launch, target);
  const best = topSpeedMs(launch, launch.wheelPowerW) / TO_MS[unit];
  const power = figures.input('power');
  const method = `Road-load balance, not a simulation: the speed where drag and rolling resistance take all the power, on a level road in still air, with ${assumedFigures(figures)} `
    + `and air at ${figures.input('air-density').value} kg/m³. Full power is taken to be available at that speed; gearing, rev limits and tire losses that grow with speed are left out, so a real car is no faster.`;
  const headline = `${shown(best)} ${unit} at best`;
  if (wanted.value === null) return { verdict: 'unknown', headline, target, facts: ['No top speed is recorded to compare with.'], method };
  const needed = powerNeededW(launch, wanted.value * TO_MS[unit], figures.si('driveline-efficiency')!) / TO_W[power.unit!];
  return {
    verdict: best >= wanted.value ? 'within' : 'short', headline, target, method,
    facts: [`Holding ${target} takes at least ${shown(needed)} ${power.unit} from the engine or motor, which gives ${quantity(power.value!, power.unit)}.`],
  };
}

function acceleration(figures: Figures): Outcome {
  const wanted = figures.input('acceleration');
  const run = TIMED_TO[wanted.unit!];
  const target = wanted.value === null ? null : `${shown(wanted.value)} s to ${run.label}`;
  const launch = launchOf(figures);
  if (typeof launch === 'string') return unknown(launch, target);
  const best = timeToSpeedS(launch, run.speed);
  const method = `Force balance integrated from rest, not a simulation: at each speed the smaller of what the tires can grip (coefficient ${figures.input('tire-grip').value}, `
    + `${Math.round(figures.input('driven-weight-share').value! * 100)}% of the weight on the driven wheels) and what the power can push, less drag and rolling resistance, with ${assumedFigures(figures)}. `
    + 'Gear changes, the effort of spinning up the drivetrain and weight shifting between axles are left out, so expect a real car to be slower.';
  if (best === null) return { verdict: wanted.value === null ? 'unknown' : 'short', headline: `Never reaches ${run.label}`, target, facts: ['Resistance takes all the push before that speed.'], method };
  const gripTo = Math.min(gripLimitedToMs(launch), run.speed) / TO_MS[run.label === '60 mph' ? 'mph' : 'km/h'];
  return {
    verdict: wanted.value === null ? 'unknown' : best <= wanted.value ? 'within' : 'short',
    headline: `${shown(best, 2)} s to ${run.label} at best`, target, method,
    facts: [`Tire grip limits the push up to ${shown(gripTo, 2)} ${run.label === '60 mph' ? 'mph' : 'km/h'}; power limits it after that.`],
  };
}

function massBudget(figures: Figures): Outcome {
  const budget = figures.si('mass-budget', TO_KG), estimate = figures.si('curb-mass', TO_KG);
  const wanted = figures.input('mass-budget');
  const target = wanted.value === null ? null : `${quantity(wanted.value, wanted.unit)} or less`;
  const { mass, partsInTree, partsWeighed } = figures;
  const facts: string[] = [];
  facts.push(mass.counted ? `Placed components weigh ${quantity(mass.massKg, 'kg')} (${mass.counted} of them).` : 'No placed component has a mass yet.');
  if (mass.unbuilt.length) facts.push(`Still building: ${mass.unbuilt.join(', ')}.`);
  if (partsInTree > partsWeighed) facts.push(`${partsInTree - partsWeighed} of ${partsInTree} parts in the tree have no mass yet${mass.counted ? ', so the placed total is only a floor' : ''}.`);
  const method = 'A sum, not a simulation: the placed components’ volume times catalog density, or their published mass, compared with the budget. Occupants, fluids and unmodeled parts are not included.';
  if (budget === null) return { verdict: 'unknown', headline: 'No budget recorded', target, facts, method };
  if (mass.massKg > budget) return { verdict: 'short', headline: `${quantity(mass.massKg, 'kg')} already placed`, target, facts, method };
  if (estimate === null) {
    return { verdict: 'unknown', headline: 'Not known yet', target, facts: [...facts, 'Give a mass estimate below to compare with the budget.'], method };
  }
  return { verdict: estimate <= budget ? 'within' : 'short', headline: `${quantity(estimate, 'kg')} estimated`, target, facts, method };
}

const checks: Record<CheckId, { run: (figures: Figures) => Outcome; labels: Record<Verdict, string> }> = {
  'top-speed': { run: topSpeed, labels: { within: 'Within reach', short: 'Falls short', unknown: 'Not judged' } },
  acceleration: { run: acceleration, labels: { within: 'Within reach', short: 'Falls short', unknown: 'Not judged' } },
  'mass-budget': { run: massBudget, labels: { within: 'Within budget', short: 'Over budget', unknown: 'Not judged' } },
};

/** The analyses of a design, or null when nothing is registered for its sort. */
export function analyzeDesign(assembly: AssemblyDocument, rebuilt?: Rebuilt, library?: LibraryView): DesignAnalyses | null {
  const templateId = assembly.brief?.templateId;
  const domain = registryFor(templateId);
  if (!domain) return null;
  const listed = analysesOf(domain, templateId!);
  const inputs = inputsOf(assembly, domain, templateId!);
  const figures = figuresOf(assembly, inputs, massRollUp(assembly, rebuilt, library));
  return {
    domain,
    inputs,
    checks: listed.flatMap(analysis => {
      if (!analysis.check) return [];
      const { run, labels } = checks[analysis.check];
      const outcome = run(figures);
      return [{ analysis, ...outcome, verdictLabel: labels[outcome.verdict] }];
    }),
    elsewhere: listed.filter(analysis => analysis.trust !== 'unsupported' && !analysis.check),
    unsupported: listed.filter(analysis => analysis.trust === 'unsupported'),
  };
}

/** Why this design has no analyses, or nothing if it has. */
export const analysisProblem = (assembly: AssemblyDocument | null): string | undefined =>
  !assembly || !registryFor(assembly.brief?.templateId) ? 'Analyses are registered for car designs only. Start one with New design.' : undefined;

/** The design with one input changed, as the user typed it. A null value puts an
 * assumption back to the built-in one. */
export function setInput(assembly: AssemblyDocument, input: Input, value: number | null, unit: string | null, reason: string): AssemblyDocument {
  if (value !== null && !(Number.isFinite(value) && value > 0 && value >= input.min && value <= input.max)) {
    throw Error(input.group === 'assumption' ? `${input.label} takes ${input.min} to ${shown(input.max)}.` : `${input.label} needs a number above zero.`);
  }
  if (input.group === 'requirement' && value === null) throw Error(`${input.label} needs a number above zero.`);
  return editDocument(assembly, draft => {
    if (input.group === 'requirement') {
      draft.brief = withStated(draft.brief!, input.id as FieldId, value!, unit!);
      return;
    }
    const rest = (draft.assumptions ?? []).filter(item => item.id !== input.id);
    const next = value === null ? rest : [...rest, { id: input.id, label: input.label, value, unit, reason: reason.trim() }];
    if (next.length) draft.assumptions = next;
    else delete draft.assumptions;
  });
}
