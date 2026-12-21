/* Whether a tension cable of the layout holds: its highest tension against what it and its end
 * fittings carry, its pulleys against the sizes published for its construction, and every anchor or
 * pulley against what the user says it holds. The Checks panel and the Layout panel both show this. */
import type { CheckFigure, CheckState } from '../checks/types';
import { sourceById } from '../library/catalog';
import type { Layout, LayoutCable } from '../precision/documents';
import type { Units } from '../units/units';
import {
  analyzeCable, cableStrength, constructionOf, DEFAULT_TERMINATION_SHARE, fittingAt, frictionOf, heldAt, kindOf, passedOn, pulleyRatios,
  PULLEY_SOURCE_ID, ropeSource, stopsOf, STRENGTH_SOURCE_ID, totalLoadAt, type CableAnalysis,
} from './cables';
import { pointOf } from './geometry';

export interface CableJudgement {
  analysis: CableAnalysis;
  state: CheckState;
  why: string;
  fix?: string;
  caution?: string;
  figures?: { caption: string; rows: CheckFigure[] };
  steps: string[];
  /** Whether the project's safety factor bears on the verdict. */
  judged: boolean;
}

const percent = (share: number) => `${Number((share * 100).toFixed(1))}%`;
const times = (value: number) => Number(value.toPrecision(3)).toLocaleString('en-US');
export const degrees = (radians: number) => `${Math.round(radians * 180 / Math.PI)}°`;
const cite = (sourceId: string) => `${sourceById(sourceId).issuingBody}, ${sourceById(sourceId).identifier}`;
export const fittingLabels = { bearing: 'Ball-bearing pulley', bushed: 'Bushed pulley', guide: 'Fixed guide' } as const;

export function judgeCable(layout: Layout, cable: LayoutCable, units: Units, projectFactor: number): CableJudgement {
  const analysis = analyzeCable(layout, cable);
  const { route, points, highestN, lowestN } = analysis;
  const force = (value: number) => units.text('force', Math.round(value * 10) / 10);
  const length = (value: number) => units.text('length', Math.round(value * 100) / 100);
  const nameOf = (id: string) => pointOf(layout, id)!.name;
  const strength = cableStrength(analysis, projectFactor);
  const stops = stopsOf(route);

  const rows: CheckFigure[] = [];
  // The pulley sizes are the maker's, not a matter of the project's safety factor.
  const sizes = new Set<CheckFigure>();
  if (strength.holdsN !== null && cable.tensionN > 0) {
    const from = ropeSource(cable, 'breakingN');
    rows.push({
      name: 'Cable tension', takes: `${force(highestN)} × ${times(strength.factor)} = ${force(strength.takesN)}`, limit: force(strength.holdsN), share: strength.takesN / strength.holdsN,
      note: `${percent(strength.terminationShare)} at the end fittings of ${force(strength.breakingN!)} breaking, ${from?.kind === 'library' ? cite(from.sourceId) : from?.kind === 'earlier' ? `from library version ${from.version}` : 'as you entered it'}`,
    });
  }
  const diameterMm = cable.rope?.diameterMm;
  const unsized: string[] = [], small: string[] = [];
  let unmeasured = false;
  for (const { pointId, ratio, minimumRatio, recommendedRatio } of pulleyRatios(cable, route)) {
    if (minimumRatio === null || recommendedRatio === null) continue;
    if (!diameterMm) { unmeasured = true; continue; }
    if (ratio === null) { unsized.push(nameOf(pointId)); continue; }
    if (ratio < recommendedRatio * (1 - 1e-9) && ratio >= minimumRatio * (1 - 1e-9)) small.push(nameOf(pointId));
    const row = {
      name: `Pulley at ${nameOf(pointId)}`, takes: `at least ${length(minimumRatio * diameterMm)} across`, limit: length(ratio * diameterMm), share: minimumRatio / ratio,
      note: `${minimumRatio} times the cable at least, ${recommendedRatio} times recommended, ${cite(constructionOf(cable).ratioSourceId!)}`,
    };
    rows.push(row);
    sizes.add(row);
  }
  for (const point of points) {
    const held = cable.tensionN > 0 && stops.includes(point.pointId) ? heldAt(layout, point.pointId) : null;
    if (!held) continue;
    const totalN = totalLoadAt(layout, point.pointId), loadN = Math.max(point.loadN, totalN);
    rows.push({
      name: `${nameOf(point.pointId)}, ${point.role}`, takes: `${force(loadN)} × ${times(projectFactor)} = ${force(loadN * projectFactor)}`, limit: force(held.holdsN),
      share: loadN * projectFactor / held.holdsN,
      note: `${totalN > point.loadN * (1 + 1e-9) ? 'All the cables on it together, against what' : 'What'} it holds, as you entered it${held.cable.id === cable.id ? '' : ` for ${held.cable.name}`}, with the project’s safety factor`,
    });
  }

  const failing = rows.filter(row => row.share > 1 + 1e-9);
  const offRim = [
    ...route.lifted.map(id => `The cable does not touch the pulley at ${nameOf(id)} on the side it is set to pass.`),
    ...route.bends.filter(bend => bend.inside).map(bend => `The cable comes from inside the pulley at ${nameOf(bend.pointId)}, so it cannot run round it as drawn.`),
  ];
  const caution = [
    ...offRim,
    ...unmeasured ? ['No diameter is given for the cable, so the sizes of its pulleys are not checked.'] : [],
    ...unsized.length ? [`No diameter is given for the pulley at ${unsized.join(' or ')}, so its size is not checked.`] : [],
    ...small.length ? [`The pulley at ${small.join(' and ')} is below the recommended size, which shortens the cable’s life.`] : [],
  ].join(' ');

  const summary = `${cable.name} carries up to ${force(highestN)}.`;
  const verdict: Pick<CableJudgement, 'state' | 'why' | 'fix' | 'caution'> = cable.tensionN === 0
    ? { state: 'note', why: [`${cable.name} has no tension, so it pulls on nothing.`, ...cable.drive ? ['Either the joint it is wound for needs nothing from it, or it pulls the way gravity does there and cannot hold it.'] : [], ...offRim].join(' ') }
    : failing.length
      ? {
        state: 'fail', why: [summary, `${failing.map(row => `${row.name}: ${row.takes} against ${row.limit}`).join('. ')}.`, caution].filter(Boolean).join(' '),
        fix: 'Lower the tension, choose a stronger or thinner cable to suit the pulleys, use larger pulleys, or a stronger anchor.',
      }
      : strength.holdsN === null
        ? { state: 'not-checked', why: [summary, 'No breaking strength is known, so the cable itself cannot be judged.', caution].filter(Boolean).join(' '), fix: 'Choose a cable under Cable in the Layout panel, or enter its breaking strength.' }
        : {
          state: 'pass', ...caution && { caution },
          why: [caution, summary, `With a design factor of ${times(strength.factor)} that asks ${force(strength.takesN)} of the ${force(strength.holdsN)} it holds at its end fittings.`].filter(Boolean).join(' '),
        };

  const steps = [
    `It runs ${stops.map(nameOf).join(' → ')}, ${length(analysis.lengthMm)} as drawn.`,
    ...cable.drive ? [`The motor at ${nameOf(cable.drive.pointId)} winds it on a ${length(cable.drive.drumDiameterMm)} drum at ${nameOf(cable.via[0]!)}, so its tension is what holds the load, and the most it pulls is taken here.`] : [],
    ...route.bends.filter(bend => passedOn(cable, bend.pointId, bend.wrapRad) < 1).map(bend => {
      const fitting = fittingAt(cable, bend.pointId), kind = kindOf(fitting), share = percent(passedOn(cable, bend.pointId, bend.wrapRad));
      const basis = kind === 'guide'
        ? `friction ${frictionOf(cable, fitting)}, ${fitting?.friction === undefined ? `${constructionOf(cable).guideNote}, ${cite(constructionOf(cable).frictionSourceId)}` : 'as you entered it'}`
        : fitting?.efficiency === undefined ? cite(PULLEY_SOURCE_ID) : 'as you entered it';
      return `At ${nameOf(bend.pointId)} it goes ${degrees(bend.wrapRad)} round a ${fittingLabels[kind].toLowerCase()}, which passes on ${share} of the tension (${basis}).`;
    }),
    lowestN === highestN ? `The tension is ${force(highestN)} all along it.`
      : `${force(cable.tensionN)} at ${nameOf(cable.via[0]!)}; with friction either way it is between ${force(lowestN)} and ${force(highestN)} along the cable.`,
    `It puts on ${points.map(point => `${nameOf(point.pointId)} ${force(point.loadN)}`).join(', ')}.`,
    `Design factor ${times(strength.factor)} and end fittings at ${percent(strength.terminationShare)}${cable.safetyFactor === undefined || cable.terminationShare === undefined
      ? `: ${cite(STRENGTH_SOURCE_ID)} gives 5 and ${percent(DEFAULT_TERMINATION_SHARE)}` : ''}${strength.factor === projectFactor && projectFactor > (cable.safetyFactor ?? 5) ? '; the project’s safety factor asks for more' : ''}.`,
    'A steady pull on the layout as drawn: stretch, shock, wear and fatigue are not worked out.',
  ];

  return { analysis, ...verdict, ...rows.length && { figures: { caption: `What ${cable.name} and what holds it take`, rows } }, steps, judged: cable.tensionN > 0 && rows.some(row => !sizes.has(row)) && (!failing.length || failing.some(row => !sizes.has(row))) };
}
