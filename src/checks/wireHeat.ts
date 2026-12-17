/* Whether the cables run too warm for the parts they go through. Each cable run is read as the wires of
 * the assembly's nets carry the currents the user entered: an estimate of each wire's temperature from the
 * published ampacity of its gauge, held against the heat limit of the material of every part the cable goes
 * through, and against the wire's own insulation. See `precision/wireHeat.ts` for the working.
 *
 * A wire with no current entered is not checked, and a cable is never Pass while one of its wires is not.
 * It is Out of date when the wiring, a gauge, a current, a route or a part has changed since the cables were
 * last compared with the parts, which is what says where they go. */

import { resolvePart } from '../precision/documents';
import { ratingSource } from '../precision/wireRatings';
import {
  HEAT_MARGIN_C, heatLimitOf, heatOfCable, judgeHeat, materialSteps, sourceSteps, wireSteps, workingSource,
  type HeatJudgement, type HeatLimit, type RunHeat,
} from '../precision/wireHeat';
import type { WireCrossing, WireRunFit } from '../precision/wireFit';
import { cableRuns, connectorAt, type CableRun } from '../precision/wiring';
import type { Units } from '../units/units';
import type { CheckEntry, CheckFigure, CheckInput, CheckProvider } from './types';

const SOURCE = 'Published ampacity table; an estimate, not a thermal simulation';

interface CrossingHeat { crossing: WireCrossing; limit: HeatLimit; judgement: HeatJudgement }

const list = (items: string[]): string => items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export const wireHeat: CheckProvider = {
  id: 'wire-heat',
  run(input) {
    const { document, wires: state } = input;
    if (document.kind !== 'assembly' || !state || !document.nets.length) return [];
    const stale = Boolean(state.run && state.run.fingerprint !== state.current);
    const fresh = state.run && !stale && !state.running && !state.error ? state.run : undefined;
    return cableRuns(document).map(run => rowFor(run, input, fresh?.runs.find(item => item.key === run.key), {
      comparing: state.running, failed: state.error, stale, unbuilt: fresh?.unbuilt.map(item => item.name) ?? [],
    }));
  },
};

interface Lookup { comparing: boolean; failed: string | null; stale: boolean; unbuilt: string[] }

function rowFor(run: CableRun, input: CheckInput, fit: WireRunFit | undefined, lookup: Lookup): CheckEntry {
  const { document, units } = input;
  if (document.kind !== 'assembly') throw Error('Cables belong to an assembly.');
  const names = run.ends.map(end => connectorAt(document, end).instanceName);
  const title = `${names[0]} to ${names[1]} cable`;
  const heat = heatOfCable(run);
  const base = {
    id: `wire-heat:${run.key}`, title: `${title} heat`, needs: [], source: SOURCE,
    show: { kind: 'wire', runKey: run.key, crossingId: null } as CheckEntry['show'],
  };
  const hottest = heat.hottest;
  const t = (value: number) => units.text('temperature', value, { digits: 3 });
  const working = (extra: string[]): CheckEntry['working'] => ({ source: workingSource(), steps: [...wireSteps(heat, units), ...extra, ...sourceSteps()] });
  const unknown = heat.wires.filter(wire => wire.state === 'unknown');

  // A wire that carries more than its table allows is too warm for its own insulation, wherever it goes.
  const over = heat.wires.filter((wire): wire is Extract<typeof wire, { state: 'known' }> => wire.state === 'known' && wire.overRating);
  // What it goes through: only once the cables have been compared with the parts as they are.
  const crossings = fit ? crossingsOf(fit, input, heat) : [];
  const hot = crossings.filter(item => item.judgement.state === 'fail');
  // A cable goes in and out of a part at several places; what to do about it is said once for the part.
  const hotParts = hot.filter((item, i) => hot.findIndex(other => other.crossing.instanceId === item.crossing.instanceId) === i);
  const missing = fit ? materialsUnknown(fit, input) : [];

  if (over.length || hot.length) {
    const reasons = [
      ...over.map(wire => `${wire.load.name} carries ${units.text('current', wire.load.currentA, { digits: 3 })} but the table allows ${units.text('current', wire.allowedA, { digits: 3 })} for ${wire.load.gaugeAwg} AWG at ${t(wire.load.insulationC)}: it would run at ${t(wire.tempC)}, hotter than its insulation is rated for.`),
      ...hotParts.map(item => hotReason(item, heat, units)),
    ];
    const fixes = hotParts.map(item => fixFor(item, heat, units));
    return {
      ...base, state: 'fail', components: [...new Set(hot.map(item => item.crossing.instanceId))],
      show: { ...base.show, crossingId: hot[0]?.crossing.id ?? null } as CheckEntry['show'],
      why: reasons.join(' '),
      fix: [...over.length ? ['Use a thicker wire, insulation rated for more, or a smaller current.'] : [], ...fixes,
        ...hot.length ? ['A thicker wire also runs cooler. The opening is an estimate: treat it as a minimum.'] : []].join(' '),
      figures: figuresOf(heat, crossings, units),
      working: working(hotParts.flatMap(item => materialSteps(heat, item.limit, item.judgement, openingOf(item.crossing), units))),
    };
  }
  if (unknown.length) {
    return {
      ...base, state: 'not-checked', components: [],
      why: `${units.prose(unknown.map(wire => wire.why).join(' '))} A cable is not passed while one of its wires has not been looked at.`,
      fix: unknown.some(wire => wire.load.currentA === null) ? 'Enter the current each wire carries in Wiring. Use 0 for a wire that carries none worth heating.' : 'Choose a gauge or insulation the ampacity table lists.',
      ...hottest ? { working: working([]) } : {},
    };
  }
  if (lookup.comparing || lookup.failed || !fit) {
    return {
      ...base, state: lookup.stale ? 'out-of-date' : 'not-checked', components: [],
      why: lookup.stale
        ? 'A cable, its route, a wire, a current or a part changed after the cables were compared with the parts, so which parts this cable goes through is not known now.'
        : lookup.failed ? `Which parts this cable goes through could not be worked out. ${lookup.failed}`
          : `The warmest wire, ${hottest!.load.name}, is estimated at ${t(hottest!.tempC)}. Which parts it goes through is not known until Wiring has compared the cables with the parts.`,
      fix: 'Open Wiring to check the cables against the parts.',
      working: working([]),
    };
  }
  if (lookup.unbuilt.length || missing.length) {
    const why = [
      ...lookup.unbuilt.map(name => `${name} could not be built, so whether the cable goes through it is not known`),
      ...missing,
    ];
    return {
      ...base, state: 'not-checked', components: [],
      why: `${why.join('; ')}.`.replace(/^./, first => first.toUpperCase()) + ' A cable is not passed while a part it goes through was left out.',
      fix: 'Give the part a material the catalog has a temperature limit for, or fix what stops it building.',
      working: working([]),
    };
  }
  const through = [...new Set(crossings.map(item => item.limit.name))];
  return {
    ...base, state: 'pass', components: [],
    show: { ...base.show, crossingId: crossings[0]?.crossing.id ?? null } as CheckEntry['show'],
    why: `The warmest wire, ${hottest!.load.name}, is estimated at ${t(hottest!.tempC)}, ${units.text('temperatureRise', hottest!.riseC, { digits: 3 })} above ${t(hottest!.tempC - hottest!.riseC)} air.${
      crossings.length ? ` It goes through ${list(through)}, and stays ${units.text('temperatureRise', HEAT_MARGIN_C, { digits: 3 })} under ${through.length === 1 ? 'its' : 'their'} heat limit.` : ' It meets no part.'
    } An estimate, not a thermal simulation.`,
    figures: figuresOf(heat, crossings, units),
    working: working(crossings.slice(0, 1).flatMap(item => materialSteps(heat, item.limit, item.judgement, openingOf(item.crossing), units))),
  };
}

const openingOf = (crossing: WireCrossing): { diameterMm: number } | null => crossing.kind === 'opening' ? { diameterMm: crossing.opening.diameterMm } : null;

/** The parts this run goes through whose material the catalog gives a temperature limit for, and how the run stands against each. */
function crossingsOf(fit: WireRunFit, input: CheckInput, heat: RunHeat): CrossingHeat[] {
  const { document } = input;
  if (document.kind !== 'assembly') return [];
  return fit.crossings.flatMap((crossing): CrossingHeat[] => {
    const limit = heatLimitOf(partOf(input, crossing.instanceId)?.material?.materialId);
    const judgement = limit ? judgeHeat(heat, limit, openingOf(crossing)) : null;
    return limit && judgement ? [{ crossing, limit, judgement }] : [];
  });
}

function partOf(input: CheckInput, instanceId: string) {
  const { document } = input;
  if (document.kind !== 'assembly') return undefined;
  const instance = document.instances.find(item => item.id === instanceId);
  return instance ? resolvePart(document, instance.reference) : undefined;
}

/** Parts the run goes through that have no material, or one with no temperature limit in the catalog: nothing can be said about them. */
function materialsUnknown(fit: WireRunFit, input: CheckInput): string[] {
  const names = new Map<string, string>();
  for (const crossing of fit.crossings) {
    const part = partOf(input, crossing.instanceId);
    if (!heatLimitOf(part?.material?.materialId)) names.set(crossing.instanceId, `${crossing.partName} has ${part?.material ? `${part.material.name}, which the catalog gives no temperature limit for` : 'no material, so there is no temperature limit to hold the wire to'}`);
  }
  return [...names.values()];
}

function hotReason({ crossing, limit, judgement }: CrossingHeat, heat: RunHeat, units: Units): string {
  const t = (value: number) => units.text('temperature', value, { digits: 3 });
  const wire = heat.hottest!;
  return `${wire.load.name} is estimated at ${t(wire.tempC)}. ${crossing.partName} is ${limit.name}, whose ${limit.kind} is ${t(limit.limitC)}, and a wire is kept ${units.text('temperatureRise', HEAT_MARGIN_C, { digits: 3 })} under that: ${t(judgement.allowedC)}.`;
}

function fixFor({ crossing, judgement }: CrossingHeat, heat: RunHeat, units: Units): string {
  const opening = judgement.openingMm === null ? '' : `an opening at least ${units.text('length', judgement.openingMm, { digits: 3 })} across where it goes through ${crossing.partName} (the cable is ${units.text('length', heat.bundleMm, { digits: 3 })})`;
  const sleeve = `a sleeve or grommet rated for at least ${units.text('temperature', judgement.sleeveC!, { digits: 3 })}`;
  return `Give the cable ${opening ? `${opening}, or ` : ''}${sleeve}.`;
}

/** The working as a table: each limit with what the wire is estimated at, against what it may be. */
function figuresOf(heat: RunHeat, crossings: CrossingHeat[], units: Units): CheckEntry['figures'] {
  const wire = heat.hottest;
  if (!wire) return undefined;
  const t = (value: number) => units.text('temperature', value, { digits: 3 });
  const air = wire.tempC - wire.riseC;
  const rows: CheckFigure[] = [{
    name: `${wire.load.name} against its insulation`, takes: t(wire.tempC), limit: t(wire.load.insulationC),
    share: wire.riseC / (wire.load.insulationC - air), note: `${wire.load.gaugeAwg} AWG, ${units.text('current', wire.load.currentA, { digits: 3 })} of ${units.text('current', wire.allowedA, { digits: 3 })} allowed`,
  }];
  const seen = new Set<string>();
  for (const { crossing, limit, judgement } of crossings) {
    const name = `${crossing.partName} (${limit.name})`;
    if (seen.has(name)) continue;
    seen.add(name);
    rows.push({ name, takes: t(wire.tempC), limit: t(judgement.allowedC), share: (wire.tempC - air) / Math.max(judgement.allowedC - air, 1), note: `${limit.kind} ${t(limit.limitC)}, less ${units.text('temperatureRise', HEAT_MARGIN_C, { digits: 3 })}` });
  }
  return { caption: `Estimated at ${t(air)} air, from ${ratingSource.publisher}'s table`, rows };
}
