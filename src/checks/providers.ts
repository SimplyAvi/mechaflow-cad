/* The checks that exist today, each reading what an analysis already works out: the ratings
 * of standard parts, the loads recorded by Size fasteners, a solved study, the process rules
 * and the printer fit of a part, and the weight of the placed parts. None of them does a
 * calculation of its own beyond comparing against the project's required safety factor. */

import { itemById, loadsAsked, quantities, type Category, type Quantity as RatingQuantity } from '../library/catalog';
import { fittingRows } from '../library/fittings';
import { judgeBolts, ROUGH_LABEL, shearSentence } from '../library/bolts';
import { supplyOf } from '../library/motorTorque';
import { asLoaded, planesCaution } from '../library/shearPlanes';
import { holeKey, shearPlanesAsDrawn } from '../library/fasteners';
import { judgePins, pinShearSource } from '../library/pinCheck';
import { pinJointsOf } from '../library/pinJoints';
import { pinShearPerPlaneN } from '../library/pinStandards';
import { followsHole, followsStandard, referenceName, screwOfItemId, shearPerPlaneN } from '../library/standards';
import { judgeKey, judgeRing, KEY_SOURCE, partYield, ringSourceText } from '../library/shaftCheck';
import { keyName, keySeat, ringName } from '../library/shaftStandards';
import { faceKey, unsplit } from '../kernel/references';
import { grooveOf, judgeGroove, measureText, sealName } from '../library/seals';
import { holeSize } from '../library/holeSizes';
import { hasNuts, holeTakes, jointsOf, misfits, missingHoles, placeAgain, threadsFitting, twoWays, wantedHole, type Joint } from '../library/joints';
import { BEARING_SEAT_SOURCE, judgeBearingSeat } from '../library/bearingSeatCheck';
import { bearingSeatSize } from '../library/bearingSeats';
import { holeFitNotes, lowerFirst } from '../library/holeFit';
import { LOADS_FROM, LOADS_FROM_SIZING, LOADS_SCREW } from '../library/loadMark';
import { judgeMotor } from '../library/motorCheck';
import { judgeCable } from '../layout/cableCheck';
import { hollowLinkIds, linkStrength } from '../layout/linkCheck';
import { jointLoads, leftOutOf, woundLayout } from '../layout/loads';
import { hasMassToBudget, massBudget, type MassBudget } from '../layout/massBudget';
import { adviceText, sideAdvice } from '../layout/windAdvice';
import { stageText } from '../library/motorTorque';
import { checkSelection, type Check } from '../library/selection';
import { proposeFastenerSizing, SIZING_RECIPE } from '../library/sizing';
import { itemFor, type LibraryView } from '../library/view';
import { isFittingHole, isInsertHole, isPinHole, resolvePart, type AssemblyDocument, type InstanceDemand } from '../precision/documents';
import { cuffRecord } from '../measure/cuff';
import { exportKinds, staleExports } from '../precision/exports';
import { massRollUp, plannedParts } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { processes } from '../precision/processRules';
import { OPENING_CLEARANCE_MM, type BlockedCrossing, type OpeningCrossing, type WireFitResult } from '../precision/wireFit';
import { checkStudy, studiesOf, subjectOf } from '../precision/studies';
import { prepareStudy } from '../solver/spec';
import { toStored, type Quantity as UnitQuantity, type Units } from '../units/units';
import type { CheckEntry, CheckInput, CheckProvider, NeedId, Remedy } from './types';
import { budget } from './budget';
import { drivers } from './drivers';
import { stop } from './stop';
import { power } from './power';
import { grip } from './grip';
import { wireHeat } from './wireHeat';
import { pinRules } from './pinRules';
import { wiringCoverage } from './wiringCoverage';

const factorText = (value: number) => Number(value.toPrecision(3)).toString();
const percent = (value: number) => value > 0 && value < 0.005 ? 'under 1%' : `${Math.round(value * 100).toLocaleString('en-US')}%`;
const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The library's quantity in the units module's terms. Speed has no unit to convert. */
const unitQuantity: Partial<Record<RatingQuantity, UnitQuantity>> = {
  axialN: 'force', shearN: 'force', radialN: 'force', torqueNm: 'torque', temperatureC: 'temperature',
};
const figure = (units: Units, quantity: RatingQuantity, value: number): string => {
  const kind = unitQuantity[quantity];
  return kind ? units.text(kind, value) : `${Number(value.toPrecision(4)).toLocaleString('en-US')} ${quantities[quantity].unit}`;
};

/** Figures that are compared with each other, all in the project's one base unit so none reads in a different unit from the next. */
const compared = (units: Units, quantity: RatingQuantity, value: number): string => {
  const kind = unitQuantity[quantity];
  return kind ? units.fixed(kind, value) : figure(units, quantity, value);
};

/** One check of a standard part in words, with the figures in the project's units. */
function ratingText(check: Check, units: Units, factor: number): string {
  const { quantity, rating, demand, factored, utilization, margin } = check;
  const label = quantities[quantity].label.toLowerCase();
  if (quantity === 'temperatureC') {
    const range = rating!.min === undefined ? figure(units, quantity, rating!.limit) : `${figure(units, quantity, rating!.min)} to ${figure(units, quantity, rating!.limit)}`;
    return `${figure(units, quantity, demand!)} is ${check.state === 'within' ? 'inside' : 'outside'} the rated ${range}.`;
  }
  if (quantity === 'speedRpm') return `${figure(units, quantity, demand!)} against a rated ${figure(units, quantity, rating!.limit)}.`;
  const load = `${label} ${compared(units, quantity, demand!)} × safety factor ${factorText(factor)} = ${compared(units, quantity, factored!)}`;
  const spare = margin === undefined ? 'no load' : margin >= 0 ? `${percent(margin)} to spare` : `short by ${percent(-margin)}`;
  return `${load}, against ${rating!.label.toLowerCase()} ${compared(units, quantity, rating!.limit)}: uses ${percent(utilization!)}, ${spare}.${rating!.caution ? ` ${rating!.caution}` : ''}`;
}

const payloadStated = (input: CheckInput) => input.stated.has('payload');

/** Screws whose loads were worked out by Size fasteners and no longer match the design. */
function outdatedLoads(assembly: AssemblyDocument, rebuilt: Rebuilt, library: LibraryView): Map<string, string> {
  const sized = assembly.instances.filter(instance => instance.metadata[LOADS_FROM] === LOADS_FROM_SIZING);
  const out = new Map<string, string>();
  if (!sized.length) return out;
  const reason = 'The loads recorded on it were worked out from the design as it was. The design has changed since.';
  // A screw of another size than the one the loads were worked out for.
  for (const instance of sized) {
    const worked = instance.metadata[LOADS_SCREW];
    const now = itemFor(resolvePart(assembly, instance.reference), library);
    if (typeof worked === 'string' && now && worked !== now.itemId) {
      out.set(instance.id, `The loads recorded on it were worked out for ${itemById(worked)?.name ?? 'another screw'}. It is now ${now.name}.`);
    }
  }
  try {
    const next = proposeFastenerSizing(assembly, rebuilt, library);
    for (const proposal of next.proposals.filter(item => item.status === 'pending' && item.source.recipeId === SIZING_RECIPE)) {
      for (const change of proposal.changes) if (change.collection === 'instances' && change.before && sized.some(item => item.id === change.before!.id)) out.set(change.before.id, reason);
    }
  } catch (cause) {
    // A sizing already waiting for review means the recorded loads are not the current ones.
    if (cause instanceof Error && /already waiting/.test(cause.message)) {
      for (const instance of sized) out.set(instance.id, 'A newer sizing of the fasteners is waiting in the review queue.');
    }
    // Anything else says the loads cannot be worked out right now, which says nothing about the recorded ones.
  }
  return out;
}

/** The load each of these is judged by in a row of its own. */
const ownRow: Partial<Record<Category, keyof InstanceDemand>> = { pin: 'shearN', insert: 'axialN', rivet: 'shearN', spring: 'axialN', coupling: 'torqueNm' };

/* Standard parts against what the design asks of them, at the project's safety factor. */
const ratings: CheckProvider = {
  id: 'ratings',
  run(input) {
    const { document, library, units, safetyFactor } = input;
    if (document.kind !== 'assembly') return [];
    const outdated = outdatedLoads(document, input.rebuilt, library);
    const loaded = asLoaded(document, library, input.rebuilt), { supplyV } = supplyOf(document, library);
    const entries: CheckEntry[] = [];
    const unstated: string[] = [];
    for (const instance of document.instances) {
      const item = itemFor(resolvePart(document, instance.reference), library);
      if (!item) continue;
      // A pin's shear is judged in its own pin joint row, loaded or not, and an insert's, rivet's, spring's or
      // coupling's own load in its row; this row is for anything else stated on it.
      const own = ownRow[item.category];
      const demand = own && instance.demand ? { ...instance.demand, [own]: undefined } : instance.demand;
      if (!demand || (Object.keys(demand) as (keyof typeof demand)[]).every(key => key === 'safetyFactor' || demand[key] === undefined)) {
        if (!own && (loadsAsked[item.category].length || item.ratings.length)) unstated.push(instance.name);
        continue;
      }
      // The project's factor is the least asked; a part may have been given a higher one.
      const factor = Math.max(demand.safetyFactor, safetyFactor.value);
      const result = checkSelection(loaded(instance, item), { ...demand, safetyFactor: factor }, supplyV);
      const over = result.checks.filter(check => check.state === 'over');
      const stated = result.checks.filter(check => check.state === 'within' || check.state === 'over');
      const needs: NeedId[] = [];
      if (result.checks.some(check => check.factored !== undefined)) needs.push('safety-factor');
      if (instance.metadata[LOADS_FROM] === LOADS_FROM_SIZING && payloadStated(input)) needs.push('payload');
      const base = {
        id: `rating:${instance.id}`, title: `${instance.name} against its ratings`, needs, components: [instance.id],
        show: { kind: 'component', instanceId: instance.id } as const, source: 'Published ratings of the standard part',
      };
      const stale = outdated.get(instance.id);
      if (stale) {
        entries.push({ ...base, state: 'out-of-date', why: stale, fix: 'Run Size fasteners again and accept the new loads.' });
      } else if (over.length) {
        const kinds = [...new Set(over.map(check => quantities[check.quantity].label.toLowerCase()))];
        entries.push({
          ...base, state: 'fail', why: over.map(check => ratingText(check, units, factor)).join(' '),
          fix: `Choose ${item.category === 'motor' ? 'a motor' : 'a part'} rated for more ${listed(kinds)}, use more of them, or lower what the design asks of it.`,
        });
      } else if (stated.length) {
        const caution = stated.flatMap(check => check.rating!.caution ?? []).join(' ');
        entries.push({ ...base, state: 'pass', ...caution && { caution }, why: stated.map(check => ratingText(check, units, factor)).join(' ') });
      } else {
        entries.push({
          ...base, state: 'not-checked', why: result.checks.filter(check => check.state === 'no-rating').map(check => `The library has no ${quantities[check.quantity].label.toLowerCase()} rating for it, so ${figure(units, check.quantity, check.demand!)} is not checked.`).join(' ')
            || 'No load is stated for it.',
        });
      }
    }
    if (unstated.length) {
      entries.push({
        id: 'rating:none', title: `${plural(unstated.length, 'standard part')} with no load stated`, state: 'not-checked', needs: [], components: [],
        why: `${listed(unstated)} ${unstated.length === 1 ? 'has' : 'have'} no stated load, so ${unstated.length === 1 ? 'it is' : 'they are'} not compared with ${unstated.length === 1 ? 'its' : 'their'} ratings.`,
        fix: 'State what the design asks of each under Standard parts, Check, or run Size fasteners for the screws.',
        show: { kind: 'ratings' }, source: 'Published ratings of the standard part',
      });
    }
    return entries;
  },
};

/* A study's result, against the required safety factor, and whether it is still of this design. */
const studies: CheckProvider = {
  id: 'studies',
  run(input) {
    const { document, units, safetyFactor } = input;
    return studiesOf(document).flatMap((study): CheckEntry[] => {
      const subject = subjectOf(document, study.instanceId);
      if (!subject) return [];
      const base = {
        id: `study:${study.id}`, title: `${subject.name}: stress under its study`, needs: ['safety-factor'] as NeedId[],
        components: study.instanceId ? [study.instanceId] : [], show: { kind: 'study', instanceId: study.instanceId } as const, source: 'Finite element solve of the part',
      };
      const faces = input.facesOf(subject.part);
      const defined = checkStudy(document, study, faces.known);
      if (defined.state === 'not-analyzed') return [];
      if (defined.state !== 'defined') {
        return [{ ...base, state: 'not-checked', why: defined.state === 'checking' ? 'The part is being rebuilt, so its study cannot be read yet.' : `The study is not complete. ${defined.issues[0] ?? ''}`.trim(),
          fix: defined.state === 'checking' ? undefined : 'Finish the study: what holds the part and what loads it.' }];
      }
      const solved = input.solvedRun(study);
      if (!solved) return [{ ...base, state: 'not-checked', why: 'The study is defined but has not been solved.', fix: 'Solve it from the study panel.' }];
      const prepared = prepareStudy(document, study, faces);
      const current = prepared && 'spec' in prepared ? prepared.spec.fingerprint : null;
      if (current !== solved.fingerprint) {
        return [{ ...base, state: 'out-of-date', why: 'The part, its material, its loads or what holds it changed after this was solved.', fix: 'Solve the study again.' }];
      }
      const factor = solved.result.summary.min_safety_factor;
      if (factor === null) {
        return [{ ...base, state: 'not-checked', why: `${solved.result.material.name} has no yield strength on record, so the solve gives no safety factor.`, fix: 'Choose a material with a yield strength.' }];
      }
      const stress = units.text('stress', solved.result.summary.max_von_mises_mpa);
      const shown = factor > 100 ? 'over 100' : factorText(factor);
      return [factor >= safetyFactor.value
        ? { ...base, state: 'pass', why: `Safety factor ${shown} against the ${factorText(safetyFactor.value)} required. Peak stress ${stress}.` }
        : {
          ...base, state: 'fail', why: `Safety factor ${shown} against the ${factorText(safetyFactor.value)} required. Peak stress ${stress}.`,
          fix: 'Make the part thicker where it is stressed, choose a stronger material, or lower the load. Then solve again.',
        }];
    });
  },
};

/* The process rules of each part, and whether it fits the printer. */
const manufacturing: CheckProvider = {
  id: 'manufacturing',
  run(input) {
    const entries: CheckEntry[] = [];
    for (const { part, instanceId } of input.parts) {
      if (!part.manufacturing) continue;
      const check = input.partChecks.get(part.versionId);
      const component = instanceId ? [instanceId] : [];
      const process = processes[part.manufacturing.process].name;
      const base = { components: component, needs: [] as NeedId[], source: `${process} limits` };
      const setup = { kind: 'setup', partId: part.id, instanceId } as const;
      if (!check || check.state === 'building') {
        entries.push({ ...base, id: `process:${part.versionId}`, title: `${part.name}: ${process} rules`, state: 'not-checked', why: 'Checking the solid…', show: setup });
        continue;
      }
      if (check.state === 'problem') {
        entries.push({ ...base, id: `process:${part.versionId}`, title: `${part.name}: ${process} rules`, state: 'not-checked', why: check.problem, show: setup });
        continue;
      }
      const fit = check.findings.find(finding => finding.id === 'fit');
      const rules = check.findings.filter(finding => finding !== fit);
      const face = (findings: typeof rules) => {
        const found = findings.find(finding => finding.faces.length);
        return found ? { kind: 'face', partId: part.id, instanceId, faceKey: found.faces[0]! } as const : setup;
      };
      if (fit) {
        entries.push({
          ...base, id: `fit:${part.versionId}`, title: `${part.name} fits the printer`,
          state: fit.state === 'warning' ? 'fail' : fit.state === 'ok' ? 'pass' : 'not-checked', why: fit.detail,
          ...fit.state === 'warning' && { fix: 'Choose a larger printer, turn the part, or split it into pieces.' },
          show: face([fit]), source: 'Printer build volume',
        });
      }
      const broken = rules.filter(rule => rule.state === 'warning'), unchecked = rules.filter(rule => rule.state === 'not-checked');
      const judged = rules.filter(rule => rule.state === 'ok' || rule.state === 'warning');
      entries.push({
        ...base, id: `process:${part.versionId}`, title: `${part.name}: ${process} rules`,
        state: broken.length ? 'fail' : unchecked.length || !judged.length ? 'not-checked' : 'pass',
        why: broken.length ? `${plural(broken.length, 'rule')} to fix: ${listed(broken.map(rule => rule.title.toLowerCase()))}.`
          : unchecked.length ? `${plural(unchecked.length, 'rule')} cannot be checked yet: ${listed(unchecked.map(rule => rule.title.toLowerCase()))}.`
            : judged.length ? `${plural(judged.length, 'rule')} checked against the limits, none broken.` : 'No rule applies yet.',
        ...broken.length && { fix: 'Change the part where the rule is broken, or choose a process whose limits it meets.' },
        show: face(broken), detail: { kind: 'findings', versionId: part.versionId, instanceId },
      });
    }
    if (input.unchosen > 0) {
      entries.push({
        id: 'process:none', title: `${plural(input.unchosen, 'modeled part')} with no manufacturing process`, state: 'not-checked', needs: [], components: [],
        why: `${input.unchosen === 1 ? 'It is' : 'They are'} not checked against any process limits until one is chosen.`,
        fix: 'Open the part and choose how it will be made.', show: { kind: 'design' }, source: 'Process rules',
      });
    }
    return entries;
  },
};

/* The whole machine against what it may weigh, once something is drawn: the placed parts, the stand-ins and the cables, with the
 * target the design states, the one set on the layout or the 5 kg of a wearable arm. */
function machineWeight(input: CheckInput, budget: MassBudget): CheckEntry[] {
  const { units, document } = input;
  const unweighed = document.kind === 'assembly' ? ungrouped(document, input) : [];
  const base = {
    id: 'weight:limit', title: 'Machine weight against the target', needs: ['weight-limit'] as NeedId[], components: [],
    show: { kind: 'design' } as const, source: 'Weight of the placed parts and everything drawn in the layout: parts on the basis they show, stand-ins as stated, from their mass per metre, or as solid PLA',
  };
  if (!budget.target) return [];
  const target = units.text('mass', budget.target.kg), total = units.text('mass', budget.totalKg);
  const arm = `${units.text('mass', budget.armKg)} of it on the moving arm`;
  const missing = budget.gaps.map(gap => gap.name);
  const left = [
    ...missing.length ? [`${listed(missing)} ${missing.length === 1 ? 'has' : 'have'} no mass`] : [],
    ...unweighed.length ? [`${plural(unweighed.length, 'planned part')} in the tree ${unweighed.length === 1 ? 'is' : 'are'} not weighed`] : [],
  ];
  if (budget.totalKg > budget.target.kg) {
    return [{ ...base, state: 'fail', why: `The machine weighs ${total}, over the target of ${target} by ${units.text('mass', -budget.marginKg!)}${left.length ? ', before what has no mass yet' : ''}.`,
      fix: 'Use lighter parts or less material, or raise the target.' }];
  }
  if (budget.pending.length) return [{ ...base, state: 'not-checked', why: `${listed(budget.pending)} ${budget.pending.length === 1 ? 'is' : 'are'} still being built, so the weight is not known yet.` }];
  if (!budget.lines.length) return [{ ...base, state: 'not-checked', why: 'Nothing drawn or placed has a mass yet.', fix: 'Give each stand-in a mass, or a mass for each metre, and each placed part a material.' }];
  if (left.length) {
    return [{ ...base, state: 'not-checked', why: `The machine weighs ${total} so far, under the target of ${target}, but ${left.join(' and ')}, so the total is only a floor.`, fix: 'Give each a mass, and place the planned parts.' }];
  }
  return [{ ...base, state: 'pass', why: `The machine weighs ${total}, ${units.text('mass', budget.marginKg!)} under the target of ${target}; ${arm}.` }];
}

/** The planned parts the tree lists that no stand-in stands for and nothing placed weighs. */
const ungrouped = (document: AssemblyDocument, input: CheckInput): string[] => {
  const covered = new Set(document.layout?.standIns.flatMap(item => item.nodeId ? plannedParts(document, item.nodeId).map(node => node.name) : []));
  return (massRollUp(document, input.rebuilt, input.library).plan?.notCounted ?? []).filter(name => !covered.has(name));
};

/* The placed parts against the weight limit. */
const weight: CheckProvider = {
  id: 'weight',
  run(input) {
    const { document, units, stated } = input;
    if (document.kind === 'assembly' && hasMassToBudget(document)) return machineWeight(input, massBudget(document, { needs: stated, rebuilt: input.rebuilt, library: input.library }));
    const need = stated.get('weight-limit') ?? stated.get('mass-budget');
    if (document.kind !== 'assembly' || !need) return [];
    let limitKg: number;
    try { limitKg = toStored('mass', Number(need.value), need.unit ?? 'kg'); } catch { return []; }
    const mass = massRollUp(document, input.rebuilt, input.library);
    const notWeighed = mass.plan?.notCounted.length ?? 0;
    const base = {
      id: 'weight:limit', title: 'Placed parts against the weight limit', needs: ['weight-limit'] as NeedId[], components: [],
      show: { kind: 'design' } as const, source: 'Weight of placed parts, each on the basis it shows: solid, printed estimate, published or measured',
    };
    const placed = `The ${plural(mass.counted, 'placed part')} weigh${mass.counted === 1 ? 's' : ''} ${units.text('mass', mass.massKg)}`;
    const limit = units.text('mass', limitKg);
    if (mass.massKg > limitKg) {
      return [{ ...base, state: 'fail', why: `${placed}, already over the limit of ${limit}${mass.missing.length || notWeighed ? ' before the parts with no mass yet' : ''}.`,
        fix: 'Use less material, a lighter material or lighter parts.' }];
    }
    if (mass.unbuilt.length) return [{ ...base, state: 'not-checked', why: `${listed(mass.unbuilt)} ${mass.unbuilt.length === 1 ? 'is' : 'are'} still being built, so the weight is not known yet.` }];
    if (!mass.counted) return [{ ...base, state: 'not-checked', why: 'No placed part has a mass yet.', fix: 'Give each placed part a material.' }];
    const left = [
      ...mass.missing.length ? [`${listed(mass.missing)} ${mass.missing.length === 1 ? 'has' : 'have'} no mass`] : [],
      ...notWeighed > 0 ? [`${plural(notWeighed, 'planned part')} in the tree ${notWeighed === 1 ? 'is' : 'are'} not weighed`] : [],
    ];
    if (left.length) {
      return [{ ...base, state: 'not-checked', why: `${placed}, under the limit of ${limit}, but ${left.join(' and ')}, so the total is only a floor.`, fix: 'Give each part a material and place the planned parts.' }];
    }
    return [{ ...base, state: 'pass', why: `${placed}, under the limit of ${limit}.` }];
  },
};

/* Each motor against the torque of the joint it drives, one row per motor so that each joint of an arm is judged: the weight
 * beyond the joint at its worst pose, the payload at the grasp point (at the base, the stated reach where that is longer) and an allowance to speed the move up, through the gear ratio
 * and the project's required safety factor. A rough static estimate. */
const motors: CheckProvider = {
  id: 'motors',
  run(input) {
    const { document, library, units } = input;
    if (document.kind !== 'assembly') return [];
    const entries: CheckEntry[] = [];
    for (const instance of document.instances) {
      const item = itemFor(resolvePart(document, instance.reference), library);
      if (item?.category !== 'motor') continue;
      const judged = judgeMotor(document, instance, { needs: input.stated, rebuilt: input.rebuilt, library, units, safetyFactor: input.safetyFactor.value });
      entries.push({
        id: `motor:${instance.id}`, title: `${instance.name}: torque for the joint it drives`, state: judged.state, why: judged.why,
        ...judged.fix && { fix: judged.fix }, ...judged.working && { working: judged.working },
        // The payload and the cycle time are what the torque is worked out from, so the motor is what judges them.
        needs: judged.state === 'not-checked' ? [] : ['payload', 'cycle-time', 'safety-factor'], components: [instance.id],
        show: { kind: 'motor', instanceId: instance.id },
        source: 'Worst-pose weight, payload at the grasp point (or at the base the stated reach where longer) and an acceleration allowance, against the published torque; a rough static estimate',
      });
    }
    return entries;
  },
};

/* Each tension cable of the layout: its highest tension against what it and its end fittings hold, its pulleys
 * against the published sizes, and anchors and pulleys against what the user says they hold. */
const tendons: CheckProvider = {
  id: 'tendons',
  run({ document, library, units, rebuilt, safetyFactor, stated }) {
    if (document.kind !== 'assembly' || !document.layout?.cables.length) return [];
    const { layout } = document;
    const context = { needs: stated, rebuilt, library, safetyFactor: safetyFactor.value };
    const loads = jointLoads(document, context);
    // A cable a motor winds is judged at the most the motor pulls, and warned where it passes the wrong side of a pulley.
    const strung = woundLayout(layout, loads), advice = sideAdvice(document, context, loads);
    return layout.cables.map((cable): CheckEntry => {
      const judged = judgeCable(strung, strung.cables.find(item => item.id === cable.id) ?? cable, units, safetyFactor.value);
      const wrong = advice.filter(item => item.cableId === cable.id).map(item => adviceText(item, units));
      if (wrong.length) judged.caution = [judged.caution, ...wrong].filter(Boolean).join(' ');
      const across = loads.filter(load => load.need && load.cableIds.includes(cable.id) && load.winding?.cableId !== cable.id).map(load =>
        `At ${load.name} the cables ${load.cableNm < 0 ? 'take' : 'add'} ${units.fixed('torque', Math.abs(load.cableNm), { digits: 3 })} ${load.cableNm < 0 ? 'off' : 'to'} the holding torque, so it needs ${units.fixed('torque', load.need!.totalNm, { digits: 3 })}.${load.missing.length ? ` This counts only what has been weighed. ${leftOutOf(load)}` : ''}`);
      return {
        id: `tendon:${cable.id}`, title: `${cable.name}: tension cable strength`, state: judged.state, why: judged.why,
        ...judged.fix && { fix: judged.fix }, ...judged.caution && { caution: judged.caution }, ...judged.figures && { figures: judged.figures },
        working: { source: 'A rough static estimate of a steady pull, with pulley friction', steps: [...judged.steps, ...across, ...loads.flatMap(load => load.winding?.cableId === cable.id && load.need?.stage ? [stageText(load.need.stage, units, load.name)] : [])] },
        needs: judged.judged ? ['safety-factor'] : [], components: [], show: { kind: 'layout', itemId: cable.id },
        source: 'Cable tension against breaking strength, pulley sizes and rated loads',
      };
    });
  },
};

/* Each hollow link of the layout: the stress its tube sees at its root against what its material is rated to, at the
 * project's safety factor. A solid bar is not judged. */
const hollowLinks: CheckProvider = {
  id: 'hollow-links',
  run({ document, library, units, rebuilt, safetyFactor, stated }) {
    if (document.kind !== 'assembly') return [];
    const ids = hollowLinkIds(document);
    if (!ids.length) return [];
    const context = { needs: stated, rebuilt, library, safetyFactor: safetyFactor.value };
    return ids.map((id): CheckEntry => {
      const judged = linkStrength(document, id, context, units);
      return {
        id: `link:${id}`, title: `${judged.name}: hollow link strength`, state: judged.state, why: judged.why, ...judged.fix && { fix: judged.fix },
        working: { source: 'Bending at the root of the link, from the static estimate of the joint there', steps: judged.steps },
        needs: judged.figures ? ['safety-factor'] : [], components: [], show: { kind: 'layout', itemId: id },
        source: 'Bending stress of a round tube against the rated strength of its material',
      };
    });
  },
};

const mmText = (value: number) => `Ø${Number(value.toFixed(2))} mm`;

/** What each fix of a joint that does not hold together would do, as a review. */
function remediesOf(joint: Joint): Remedy[] {
  const bad = misfits(joint);
  const toFit = threadsFitting(joint).map((thread): Remedy => ({
    label: `Review: change the screw to ${thread}`, action: { kind: 'joint-thread', jointIds: [joint.id], thread },
  }));
  const holes = bad.some(item => item.kind === 'hole'), hardware = bad.some(item => item.kind === 'hardware');
  const keep: Remedy[] = hasNuts(joint) && (holes || hardware) ? [{
    label: holes ? `Review: set the holes to ${joint.thread} size` : `Review: set the washer and nut to ${joint.thread}`,
    action: { kind: 'joint-thread', jointIds: [joint.id], thread: joint.thread },
  }] : [];
  return [...toFit, ...keep];
}

const putBack = (joint: Joint) => `If it was removed, put the hole back, or ${placeAgain(joint)}`;

/** What to change for a screw that takes its size from its hole, which no review changes. */
function resizeInPart(joint: Joint): string {
  const holes = joint.holes.filter(hole => !holeTakes(joint.thread, hole));
  if (!holes.length) return `Remove ${listed([...joint.washers, ...joint.nuts].map(entry => entry.instance.name))}: this screw takes no washer or nut.`;
  return `${holes.map(hole => `Open ${hole.partName} and make its hole ${mmText(wantedHole(joint.thread, hole.role))} for ${joint.thread}${hole.role === 'tapped' ? ' to thread into' : ' to pass through'}.`).join(' ')} Then add fasteners again.`;
}

/* A screw agrees with the hole in every part it joins, and with its washer and nut. Changing either is
 * proposed for review, never done. */
const screwHoles: CheckProvider = {
  id: 'screw-holes',
  run({ document, library, units, rebuilt }) {
    if (document.kind !== 'assembly') return [];
    // Written in metric, shown in the project's system.
    const shown = (text: string) => units.prose(text);
    return jointsOf(document, library, rebuilt).flatMap((joint): CheckEntry[] => {
      if (!joint.holes.length && !joint.missing.length) return [];
      const base = {
        id: `joint:${joint.id}`, title: `${joint.screw.name} and its holes`, needs: [] as NeedId[],
        components: [joint.id, ...joint.holes.map(hole => hole.instanceId), ...[...joint.washers, ...joint.nuts].map(entry => entry.instance.id)],
        show: { kind: 'component', instanceId: joint.id } as const, source: 'ISO 273 clearance and tapping hole sizes',
      };
      const bad = misfits(joint);
      if (bad.length) {
        const size = holeSize(joint.thread)!;
        const why = shown([...new Set(bad.map(item => item.text))].join(' '));
        // Only the kind or grade differs: the sizes agree, so there is nothing to resize.
        if (bad.every(item => item.kind === 'screw')) return [{ ...base, state: 'fail', why, fix: `Change the screw on the hole, or to have the screw the hole is made for, ${placeAgain(joint)}` }];
        // The sizes agree and only where the head sits does not, which no screw size changes.
        if (bad.every(item => item.kind === 'screw' || item.kind === 'seat')) return [{ ...base, state: 'fail', why, fix: shown([...new Set(bad.flatMap(item => item.fix ?? []))].join(' ')) }];
        if (followsHole(screwOfItemId(joint.item.itemId)?.type)) return [{ ...base, state: 'fail', why, fix: shown(resizeInPart(joint)) }];
        if (joint.missing.length) return [{ ...base, state: 'fail', why, fix: `${missingHoles(joint)} ${putBack(joint)}` }];
        const torn = twoWays(document, [joint]);
        if (torn) return [{ ...base, state: 'fail', why, fix: torn }];
        const remedies = remediesOf(joint), fits = threadsFitting(joint);
        if (!hasNuts(joint)) return [{
          ...base, state: 'fail', why, remedies,
          fix: `Remove ${listed(joint.nuts.map(entry => entry.instance.name))}, since the library has no ${joint.thread} nut, or change the screw to ${fits.length ? fits.join(' or ') : 'a size that has one, in Standard parts'}.`,
        }];
        return [{
          ...base, state: 'fail', why,
          fix: shown(`${fits.length ? `Change the screw to ${fits.join(' or ')}, which these holes take, or ` : 'Set '}${bad.some(item => item.kind === 'hole') ? `the holes to ${mmText(size.holeMm)} (${mmText(size.tapMm)} to thread into), the standard ${joint.thread} sizes` : `the washer and nut to ${joint.thread}`}. Each is one review that changes the holes, hardware and drawings together.`),
          remedies,
        }];
      }
      if (joint.missing.length) return [{
        ...base, state: 'not-checked', why: missingHoles(joint),
        fix: putBack(joint),
      }];
      const sizes = [...new Set(joint.holes.map(hole => mmText(hole.diameterMm)))];
      // An insert's hole is its maker's size, not the screw's.
      const inserted = [...new Set(joint.holes.filter(hole => hole.standard && isInsertHole(hole.standard)).map(hole => hole.partName))];
      return [{
        ...base, state: 'pass',
        why: shown(`${joint.screw.name} through ${sizes.join(' and ')} ${joint.holes.length === 1 ? 'hole' : 'holes'} in ${[...new Set(joint.holes.map(hole => hole.partName))].join(' and ')}, ${inserted.length ? `threading into the insert in ${inserted.join(' and ')}` : `the standard ${sizes.length === 1 ? 'size' : 'sizes'} for ${joint.thread}`}.`),
      }];
    });
  },
};

/* What a mate joins suits one pin, bolt, screw or bearing. The designer may mean exactly what they drew,
 * so it is a note with the matching size on offer, not a failure. */
const holeFit: CheckProvider = {
  id: 'hole-fit',
  run({ document, library, units, rebuilt }) {
    if (document.kind !== 'assembly') return [];
    return holeFitNotes(document, library, rebuilt).map((note): CheckEntry => {
      const names = note.instanceIds.map(id => document.instances.find(item => item.id === id)!.name);
      return {
        id: `hole-fit:${note.mateId}`, title: `Sizes joined between ${names.join(' and ')}`, state: 'note', needs: [], components: note.instanceIds,
        why: units.prose(note.text), ...note.offers.length && { fix: 'Leave it if you mean it, or take the matching size. It is one review that changes the part and its drawing.' },
        remedies: note.offers.map((offer): Remedy => ({ label: `Review: ${lowerFirst(units.prose(offer.label))}`, action: { kind: 'hole-size', offer } })),
        show: { kind: 'component', instanceId: note.instanceIds[1] }, source: 'ISO 273 clearance and tapping hole sizes, and the sizes of the joined parts',
      };
    });
  },
};

/* A hole made for a standard screw or pin, against a load stated across it: whether that screw or pin would
 * shear off. For a part on its own; a placed screw is judged with the joint it makes, and a placed pin has
 * its own check. */
const holeShear: CheckProvider = {
  id: 'hole-shear',
  run({ document, parts, library, units, rebuilt, safetyFactor }) {
    // A placed pin is judged in its own check, which reads the load stated on its hole.
    const pinned = new Set(document.kind !== 'assembly' ? [] : pinJointsOf(document, library, rebuilt)
      .flatMap(joint => joint.holes.map(hole => `${hole.instanceId}/${holeKey({ ...hole.ref, ...hole.ref.kind === 'hole' && { span: 0 } })}`)));
    return parts.flatMap(({ part, instanceId }) => part.features.flatMap((feature): CheckEntry[] => {
      // An insert's, a rivet's and a spring's loads are judged by the fittings check.
      if (feature.kind !== 'hole' || !feature.standard || isFittingHole(feature.standard) || !feature.standard.check?.shearN || !followsStandard(feature.diameterMm, feature.standard)) return [];
      const { standard } = feature, check = feature.standard.check;
      if (pinned.has(`${instanceId}/${holeKey({ kind: 'hole', featureId: feature.id })}`)) return [];
      const pin = isPinHole(standard) ? standard : null, noun = standard.component;
      const drawn = shearPlanesAsDrawn(part, feature.id, rebuilt), planes = check.planes ?? drawn, through = 'through' in check ? check.through : 'shank';
      const caution = planesCaution(check.planes, drawn, 'the hole as drawn');
      const perPlane = isPinHole(standard) ? pinShearPerPlaneN(standard, standard.check!.strengthMpa) : shearPerPlaneN(standard, through);
      const base = {
        id: `hole-shear:${part.id}:${feature.id}`, title: `${part.name}, ${feature.name}: ${referenceName(standard)}`,
        needs: ['safety-factor'] as NeedId[], components: instanceId ? [instanceId] : [],
        show: { kind: 'face', partId: part.id, instanceId, faceKey: faceKey({ featureId: feature.id, face: 'wall' }) } as const,
        source: pin ? pinShearSource(pin.grade, pin.check?.strengthMpa) : 'Estimated after EN 1993-1-8, table 3.4',
      };
      if (perPlane === undefined) {
        return [{ ...base, state: 'not-checked', why: `No strength is published for this screw, so it cannot be judged under ${units.text('force', check.shearN)}.`, fix: 'Choose a screw with a strength grade.' }];
      }
      if (planes === null) return [{ ...base, state: 'not-checked', why: `The hole is not built yet, so the planes that cut its ${noun} are not counted.` }];
      const across = `${plural(planes, 'shear plane')}${pin ? '' : ` through the ${through === 'shank' ? 'plain shank' : 'thread'}`}`;
      const fails = check.shearN * safetyFactor.value > perPlane * planes;
      return [{
        ...base, state: fails ? 'fail' : 'pass', ...caution && { caution },
        why: [caution, shearSentence(units, check.shearN, perPlane * planes, safetyFactor.value, across, noun) || `A load of ${units.text('force', check.shearN)} is too small to shear it.`].filter(Boolean).join(' '),
        ...fails && { fix: `Use a larger size or a stronger ${pin ? 'steel' : 'grade'}, let the ${noun} cross more shear planes, or lower the load.` },
      }];
    }));
  },
};

/* A keyway or a ring groove against the torque or axial load stated for it: the key's shear and keyseat
 * bearing, the ring's and its groove's published capacity. A groove too near the end is reported anyway. */
const shaftLoads: CheckProvider = {
  id: 'shaft-loads',
  run({ parts, units, rebuilt, safetyFactor }) {
    return parts.flatMap(({ part, instanceId }) => part.features.flatMap((feature): CheckEntry[] => {
      if (feature.kind !== 'keyway' && feature.kind !== 'ring-groove') return [];
      const solid = rebuilt(part)?.solid, seat = solid?.seats?.find(item => item.featureId === feature.id);
      const surface = solid?.faces.find(face => unsplit(faceKey(face.ref)) === unsplit(faceKey(feature.face)))?.ref ?? feature.face;
      const stated = feature.kind === 'keyway' ? Boolean(feature.check?.torqueNm) : Boolean(feature.check?.axialN);
      const base = {
        id: `shaft-loads:${part.id}:${feature.id}`, needs: ['safety-factor'] as NeedId[], components: instanceId ? [instanceId] : [],
        show: { kind: 'face', partId: part.id, instanceId, faceKey: seat?.faceKey ?? faceKey(surface) } as const,
        source: feature.kind === 'keyway' ? KEY_SOURCE : ringSourceText(feature.standard.standard),
      };
      const what = feature.kind === 'keyway' ? 'key' : 'retaining ring';
      if (!seat) return stated ? [{ ...base, title: `${part.name}, ${feature.name}: ${what}`, state: 'not-checked', why: `The ${feature.name.toLowerCase()} is not built, so its ${what} is not judged.` }] : [];
      const judged = feature.kind === 'keyway'
        ? feature.check && judgeKey({ units, factor: safetyFactor.value, diameterMm: seat.diameterMm, material: seat.material, atMm: feature.atMm, internal: seat.internal, reference: feature.standard, check: feature.check, own: partYield(part) })
        : judgeRing({ units, factor: safetyFactor.value, diameterMm: seat.diameterMm, material: seat.material, atMm: feature.atMm, check: feature.check, own: partYield(part), standard: feature.standard.standard });
      if (!judged) return [];
      const name = feature.kind === 'keyway' ? keyName(feature.standard, keySeat(feature.standard.standard, seat.diameterMm)) : ringName(seat.diameterMm, feature.standard.standard);
      // A groove that is only too near the end was not judged against a factor.
      return [{ ...base, title: `${part.name}, ${feature.name}: ${name}`, ...judged, needs: judged.figures ? base.needs : [] }];
    }));
  },
};

/* A bearing seat against the loads stated on its bearing. A shaft shoulder too small for the bearing is
 * reported anyway. */
const bearingSeats: CheckProvider = {
  id: 'bearing-seats',
  run({ parts, units, rebuilt, safetyFactor }) {
    return parts.flatMap(({ part, instanceId }) => part.features.flatMap((feature): CheckEntry[] => {
      if (feature.kind !== 'bearing-seat') return [];
      const size = bearingSeatSize(feature.standard.designation);
      const seat = rebuilt(part)?.solid?.seats?.find(item => item.featureId === feature.id);
      const base = {
        id: `bearing-seats:${part.id}:${feature.id}`, title: `${part.name}, ${feature.name}: ${feature.standard.designation} bearing`,
        needs: ['safety-factor'] as NeedId[], components: instanceId ? [instanceId] : [],
        show: { kind: 'face', partId: part.id, instanceId, faceKey: seat?.faceKey ?? faceKey(feature.face) } as const,
        source: BEARING_SEAT_SOURCE,
      };
      if (!size || !seat) {
        return feature.check?.radialN || feature.check?.axialN
          ? [{ ...base, state: 'not-checked', why: `The ${feature.name.toLowerCase()} is not built, so its bearing is not judged.` }] : [];
      }
      const judged = judgeBearingSeat({ units, factor: safetyFactor.value, size, seat, check: feature.check, own: partYield(part) });
      // A shoulder that is only too small was not judged against a factor.
      return judged ? [{ ...base, ...judged, needs: judged.figures ? base.needs : [] }] : [];
    }));
  },
};

/* Each O-ring and gasket groove against its seal's published limits, at nominal sizes. */
const sealGrooves: CheckProvider = {
  id: 'seal-grooves',
  run({ parts, rebuilt }) {
    return parts.flatMap(({ part, instanceId }) => part.features.flatMap((feature): CheckEntry[] => {
      if (feature.kind !== 'seal-groove') return [];
      const solid = rebuilt(part)?.solid;
      const judged = judgeGroove(feature, solid?.grooves.find(item => item.featureId === feature.id) ?? null);
      const floor = solid?.faces.find(face => face.ref.featureId === feature.id && face.ref.face.startsWith('floor'));
      const base = {
        id: `seal-groove:${part.id}:${feature.id}`, title: `${part.name}, ${feature.name}: ${sealName(feature.seal)}`,
        needs: [] as NeedId[], components: instanceId ? [instanceId] : [],
        show: floor ? { kind: 'face', partId: part.id, instanceId, faceKey: faceKey(floor.ref) } as const : { kind: 'design' } as const,
        source: grooveOf(feature)?.gland.basis ?? 'Seal tables',
      };
      const brokenBy = solid?.brokenGrooves.find(item => item.featureId === feature.id)?.brokenBy;
      if (brokenBy) {
        const { name } = part.features.find(item => item.id === brokenBy)!;
        return [{ ...base, state: 'fail', why: `${name} cuts into this groove or fills part of it, so the groove is no longer whole and cannot seal all round.`, fix: `Move ${name} clear of the groove, or move the groove.` }];
      }
      if (!floor || !judged) return [{ ...base, state: 'not-checked', why: 'The groove is not built, so its seal is not judged.', fix: 'Open the part and see why the groove does not rebuild.' }];
      const failed = judged.measures.filter(item => !item.ok);
      return [{
        ...base, state: judged.state,
        why: [...judged.measures.map(measureText), ...judged.cautions, 'Nominal sizes, without tolerances.'].join(' '),
        ...judged.cautions.length && { caution: judged.cautions.join(' ') },
        ...failed.length && { fix: failed.map(item => item.fix).join(' ') },
      }];
    }));
  },
};

/* Every screwed joint against what it carries: each screw's tension and shear, and the material under its head,
 * washer and nut, at the project's required safety factor. Worked out from the design as it is, so it is never
 * older than the design. The material figures are a rough estimate and say so. */
const bolts: CheckProvider = {
  id: 'bolts',
  run({ document, library, units, rebuilt, safetyFactor, stated }) {
    if (document.kind !== 'assembly') return [];
    return judgeBolts(document, { library, units, rebuilt, safetyFactor: safetyFactor.value }).map((result): CheckEntry => ({
      id: result.id, title: `${result.title} (bolted joint)`, state: result.state, why: result.why, ...result.caution && { caution: result.caution }, ...result.fix && { fix: result.fix }, ...result.figures && { figures: result.figures },
      ...result.remedyThreads.length && {
        remedies: result.remedyThreads.map((thread): Remedy => ({ label: `Review: change the screw to ${thread}`, action: { kind: 'joint-thread', jointIds: result.screwIds, thread } })),
      },
      // A joint that could not be judged all the way bears on nothing: the need is not met by it.
      needs: result.state === 'not-checked' ? [] : ['safety-factor', ...result.usesPayload && stated.has('payload') ? ['payload' as const] : []],
      components: result.components, source: `Screw ratings; the material under the screws is a ${ROUGH_LABEL}`,
      show: result.screwIds[0] ? { kind: 'component', instanceId: result.screwIds[0] } : { kind: 'design' },
    }));
  },
};

/* Every placed pin against the load across it, and against the holes it goes through, at the project's required
 * safety factor. Worked out from the design as it is, so it is never older than the design. */
const pinJoints: CheckProvider = {
  id: 'pins',
  run({ document, library, units, rebuilt, builds, safetyFactor, stated }) {
    if (document.kind !== 'assembly') return [];
    return judgePins(document, { library, units, rebuilt, builds, safetyFactor: safetyFactor.value }).map((result): CheckEntry => ({
      id: result.id, title: result.title, state: result.state, why: result.why, ...result.caution && { caution: result.caution }, ...result.fix && { fix: result.fix }, ...result.figures && { figures: result.figures },
      ...result.remedySizes.length && {
        remedies: result.remedySizes.map((diameterMm): Remedy => ({ label: units.prose(`Review: change the pin to Ø${diameterMm} mm`), action: { kind: 'pin-size', jointIds: [result.components[0]], diameterMm } })),
      },
      ...result.trials && { trials: result.trials },
      needs: result.state === 'not-checked' ? [] : ['safety-factor', ...result.usesPayload && stated.has('payload') ? ['payload' as const] : []],
      components: result.components, source: result.source, show: { kind: 'component', instanceId: result.components[0] },
    }));
  },
};

/* Files handed to the user, which nothing keeps current. */
const downloads: CheckProvider = {
  id: 'downloads',
  run({ parts }) {
    return parts.flatMap(({ part, instanceId }) => staleExports(part).map((record): CheckEntry => ({
      id: `download:${part.id}:${record.kind}`, title: `${part.name}: downloaded ${exportKinds[record.kind].label}`, state: 'out-of-date', needs: [],
      components: instanceId ? [instanceId] : [], source: 'What the file was made from',
      why: `${record.file} was downloaded on ${record.at.slice(0, 10)}, from the part as it was. The part has changed since, so that file no longer matches it.`,
      fix: `Download it again, from ${exportKinds[record.kind].of === 'drawing' ? 'the drawing' : 'Print file'}. Anything made from the old file is made from the old part.`,
      show: { kind: 'setup', partId: part.id, instanceId },
    })));
  },
};

/* Whether the parts fit together: solids that share material, and holes that do not line up. It
 * is worked out when asked for, and says so when the assembly has changed since. */
const fit: CheckProvider = {
  id: 'fit',
  run(input) {
    const { document, units, fit: state } = input;
    if (document.kind !== 'assembly' || document.instances.length < 2 || !state) return [];
    const base = { needs: [] as NeedId[], source: 'Exact geometry of the placed parts' };
    const whole = { id: 'fit:run', title: 'Parts fit together', components: [] as string[], show: { kind: 'fit', findingId: null } as const, ...base };
    if (state.running) return [{ ...whole, state: 'not-checked', why: 'Checking how the parts fit…' }];
    if (state.error) {
      return [{ ...whole, state: 'not-checked', why: `The fit could not be checked. ${state.error}`, fix: 'Check fit again.' }];
    }
    const { run } = state;
    if (!run) {
      return [{
        ...whole, state: 'not-checked', why: 'Whether parts overlap, or holes of mated parts line up, is not looked for until you check.',
        fix: 'Check fit from the Analyze tab.',
      }];
    }
    if (run.fingerprint !== state.current) {
      const involved = [...new Set(run.findings.flatMap(finding => finding.parties.map(party => party.instanceId)))];
      return [{
        ...whole, state: 'out-of-date', components: involved,
        why: 'A part or a mate changed after the fit was checked, so what it found says nothing about the assembly now.',
        fix: 'Check fit again.',
      }];
    }
    const entries: CheckEntry[] = run.findings.map((finding): CheckEntry => {
      const [a, b] = finding.parties;
      const components = [a.instanceId, b.instanceId];
      const show = { kind: 'fit', findingId: finding.id } as const;
      if (finding.kind === 'overlap') {
        const size = finding.bounds[1].map((value, axis) => Number((value - finding.bounds[0][axis]).toPrecision(3))).join(' × ');
        return {
          ...base, id: `fit:${finding.id}`, title: `${a.name} and ${b.name} overlap`, state: 'fail', components, show,
          why: `They share ${units.text('volume', finding.volumeMm3)} of material, in a region ${units.prose(`${size} mm`)}. Two parts cannot be in the same place.`,
          fix: `Move one of them, or give the part that takes the other a hole or recess for it. Parts should only touch where they meet.`,
        };
      }
      return {
        ...base, id: `fit:${finding.id}`, title: `Holes of ${a.name} and ${b.name} do not line up`, state: 'fail', components, show,
        why: `A ${units.text('length', finding.diametersMm[0])} hole in ${a.name} and a ${units.text('length', finding.diametersMm[1])} hole in ${b.name} are ${units.text('length', finding.offsetMm)} out of line, so a pin through both can be at most ${units.text('length', finding.passesMm)} across.`,
        fix: 'Move one part so the holes share an axis, or move one of the holes.',
      };
    });
    const notLooked = [
      ...run.unbuilt.map(item => `${item.name} could not be built (${item.message})`),
      ...run.unjudged.map(item => `${item.a} and ${item.b} could not be compared (${item.message})`),
      ...run.holesSkipped.length ? [`the holes of ${listed(run.holesSkipped)} were not compared, as ${run.holesSkipped.length === 1 ? 'it was' : 'they were'} still being built`] : [],
    ];
    if (notLooked.length) {
      entries.push({
        ...whole, id: 'fit:unchecked', title: 'Parts left out of the fit check', state: 'not-checked',
        components: run.unbuilt.map(item => item.instanceId),
        why: `${notLooked.join('; ')}.`.replace(/^./, first => first.toUpperCase()), fix: 'Open the part and fix what stops it building, then check fit again.',
      });
    }
    if (!run.findings.length && !notLooked.length) {
      entries.push({
        ...whole, state: 'pass',
        why: run.pairs
          ? `${plural(run.components, 'part')} compared, ${plural(run.pairs, 'pair')} near enough to touch: none shares material, and no holes of two parts are out of line.`
          : `${plural(run.components, 'part')} compared: none is near enough to another to touch, so nothing shares material.`,
      });
    }
    return entries;
  },
};

/* Whether the cables meet the solids. Each run is checked as a round bundle, as thick as its wires make
 * it, against the exact solid of every part: a run through material with no opening is Fail, one through
 * a hole wide enough for it is Pass and names the hole. It is worked out while Wiring is open, and says so
 * when the wiring or a part has changed since. */
const wires: CheckProvider = {
  id: 'wires',
  run(input) {
    const { document, units, wires: state } = input;
    if (document.kind !== 'assembly' || !state || !document.nets.length) return [];
    const base = { needs: [] as NeedId[], source: 'Exact geometry of the placed parts' };
    const whole = { id: 'wires:run', title: 'Cables clear the parts', components: [] as string[], show: { kind: 'wire', runKey: null, crossingId: null } as const, ...base };
    if (state.running) return [{ ...whole, state: 'not-checked', why: 'Checking the cables against the parts…' }];
    if (state.error) return [{ ...whole, state: 'not-checked', why: `The cables could not be checked against the parts. ${state.error}`, fix: 'Open Wiring and check again.' }];
    const { run } = state;
    if (!run) {
      return [{
        ...whole, state: 'not-checked', why: 'Whether a cable goes through a part is not looked for until Wiring is open.',
        fix: 'Open Wiring (W): it checks each cable against the parts.',
      }];
    }
    if (run.fingerprint !== state.current) {
      const involved = [...new Set(run.runs.flatMap(item => [...item.instanceIds, ...item.crossings.map(crossing => crossing.instanceId)]))];
      return [{
        ...whole, state: 'out-of-date', components: involved,
        why: 'A cable, its route or a part changed after the cables were checked, so what was found says nothing about the wiring now.',
        fix: 'Open Wiring to check the cables again.',
      }];
    }
    return run.runs.flatMap((item): CheckEntry[] => wireRows(item, run, units, base));
  },
};

/** What is said about one cable run. */
function wireRows(item: WireFitResult['runs'][number], run: WireFitResult, units: Units, base: { needs: NeedId[]; source: string }): CheckEntry[] {
  const title = `${item.names[0]} to ${item.names[1]} cable`;
  const show = { kind: 'wire', runKey: item.key } as const;
  const cable = units.text('length', item.bundleMm);
  const blocked = item.crossings.filter((crossing): crossing is BlockedCrossing => crossing.kind === 'blocked');
  if (blocked.length) {
    return blocked.map((crossing): CheckEntry => {
      const room = crossing.nearestOpening;
      const hole = !room ? `${crossing.partName} has no opening there.`
        : room.fits ? `The nearest hole, ${units.text('length', room.diameterMm)} across, is wide enough, but the cable is ${units.text('length', room.offsetMm)} out of line with its middle.`
          : `The nearest hole, ${units.text('length', room.diameterMm)} across, is too narrow for it.`;
      const sides = crossing.entryFace && crossing.exitFace ? ` in at its ${crossing.entryFace.label.toLowerCase()} and out at its ${crossing.exitFace.label.toLowerCase()}` : '';
      return {
        ...base, id: `wires:${crossing.id}`, title: `${title} goes through ${crossing.partName}`, state: 'fail',
        // The part that has to give way is the one marked in the tree.
        components: [crossing.instanceId], show: { ...show, crossingId: crossing.id },
        why: `The ${cable} cable runs through ${units.text('length', crossing.wallMm)} of ${crossing.partName}${sides}. ${hole}`,
        fix: `Move a waypoint so the cable goes round ${crossing.partName}, or open Wiring and pin a point on ${crossing.partName} to review a hole or groove for it, at least ${units.text('length', item.bundleMm + OPENING_CLEARANCE_MM)} across where the cable goes through.`,
      };
    });
  }
  const notLooked = [
    ...run.unbuilt.map(part => `${part.name} could not be built (${part.message})`),
    ...run.unjudged.filter(part => part.runKey === item.key).map(part => `the cable and ${part.partName} could not be compared (${part.message})`),
    ...run.unrouted.includes(item.key) ? ['a connector of this cable has no position on its part, so there is no route to compare'] : [],
    ...run.holesSkipped.length ? [`the holes of ${listed(run.holesSkipped)} were not read, as ${run.holesSkipped.length === 1 ? 'it was' : 'they were'} still being built`] : [],
  ];
  if (notLooked.length) {
    return [{
      ...base, id: `wires:${item.key}`, title: `${title} against the parts`, state: 'not-checked', components: [...item.instanceIds, ...run.unbuilt.map(part => part.instanceId)],
      show: { ...show, crossingId: null }, why: `${notLooked.join('; ')}.`.replace(/^./, first => first.toUpperCase()) + ' A cable is not passed while a part it might meet was left out.',
      fix: 'Open the part and fix what stops it building, then open Wiring to check again.',
    }];
  }
  const through = item.crossings.filter((crossing): crossing is OpeningCrossing => crossing.kind === 'opening');
  const holes = through.map(crossing => `the ${units.text('length', crossing.opening.diameterMm)} hole in ${crossing.partName}, with ${units.text('length', crossing.clearanceMm)} to spare all round`);
  return [{
    ...base, id: `wires:${item.key}`, title: `${title} clears the parts`, state: 'pass', components: [], show: { ...show, crossingId: through[0]?.id ?? null },
    why: through.length
      ? `The ${cable} cable goes through ${holes.join(' and ')}, and meets no material anywhere along its route.`
      : `The ${cable} cable meets no part along its route.`,
  }];
}

/** A forearm cuff presses on skin, and nothing here can say how hard. It says so, rather than nothing. */
const cuffPressure: CheckProvider = {
  id: 'cuff-pressure',
  run: ({ document }) => {
    const cuffs = document.kind === 'part'
      ? cuffRecord(document) ? [{ instanceId: null }] : []
      : document.instances.filter(instance => cuffRecord(resolvePart(document, instance.reference))).map(instance => ({ instanceId: instance.id }));
    if (!cuffs.length) return [];
    const components = cuffs.flatMap(item => item.instanceId ? [item.instanceId] : []);
    return [{
      id: 'cuff-pressure', title: 'Pressure on the skin', state: 'not-checked', needs: [], components, source: 'Forearm cuff',
      why: 'Nothing here works out how hard the cuff or its straps press, and no skin pressure is known to be safe.',
      fix: 'Have a clinician check the fit. Take it off if it hurts, or if the skin is still red 20 minutes after.',
      show: components.length ? { kind: 'component', instanceId: components[0]! } : { kind: 'design' },
    }];
  },
};

/* Inserts, rivets, die springs and couplings against the loads on them, and those stated on their holes. */
const fittings: CheckProvider = {
  id: 'fittings',
  run({ document, parts, library, units, rebuilt, safetyFactor, stated }) {
    return fittingRows({ document, parts, library, units, rebuilt, factor: safetyFactor.value })
      .map(entry => ({ ...entry, needs: entry.needs.filter(need => need !== 'payload' || stated.has('payload')) }));
  },
};

export const builtInChecks: readonly CheckProvider[] = [cuffPressure, ratings, studies, screwHoles, holeFit, holeShear, pinJoints, fittings, shaftLoads, bearingSeats, sealGrooves, manufacturing, weight, budget, motors, grip, drivers, power, stop, bolts, fit, tendons, hollowLinks, wires, wireHeat, wiringCoverage, pinRules, downloads];
