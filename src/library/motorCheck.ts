/* Each placed motor against the joint it drives, as the Checks panel and Standard parts show it. A joint of a
 * layout is worked out from the drawing, the same figures the Layout panel gives it; a joint made by mating
 * parts is worked out from those parts. See docs/motor-torque.md. */
import type { StatedNeed } from '../checks/types';
import { jointLoadFor } from '../layout/loads';
import { layoutOf, pointOf } from '../layout/geometry';
import { LAYOUT_JOINT, mountOf, standing, turningMateAt } from '../layout/mounts';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type LayoutPoint } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { Units } from '../units/units';
import { motorDriveOf } from './driveRecord';
import {
  candidates, DEFAULT_GEAR_EFFICIENCY, fingerprintOf, GEAR_RATIOS, judge, liftGoverns, liftLines, liftStatusText, listed, needText, personText, ratioText, speedText, torqueNeed, torqueText,
  verdictText, type Candidate, type MotorState, type Need, type TorqueNeed, type Verdict,
} from './motorTorque';
import { HOLD_SLIDES, positionText, tooManySlides } from './travel';
import { itemFor, type LibraryView } from './view';

export type { MotorState };
export interface MotorJudgement {
  state: MotorState;
  why: string;
  /** `why` in the sentences it is made of, for a place with room to set them apart. It also holds `working`. */
  lines: string[];
  /** How a lifting figure was reached, for a place that folds it away. */
  working?: { source: string; steps: string[] };
  fix?: string;
  need?: TorqueNeed;
  verdict?: Verdict;
  candidates?: Candidate[];
}

export interface MotorContext {
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
  units: Units;
  /** The project's required safety factor. */
  safetyFactor: number;
}

/** The turning joint of the layout a motor drives when it drives the mate `mateId`: where that mate was made, or
 * where the motor is mounted when it names no mate yet. */
function layoutPointFor(assembly: AssemblyDocument, instance: AssemblyInstance, mateId: string): LayoutPoint | null {
  const made = assembly.mates.find(item => item.id === mateId)?.metadata[LAYOUT_JOINT];
  const at = !mateId ? mountOf(instance)?.pointId
    : typeof made === 'string' ? made : standing(assembly).handJoints.find(item => item.mate.id === mateId)?.pointId;
  const point = at === undefined ? undefined : pointOf(layoutOf(assembly), at);
  return point?.joint?.kind === 'turns' ? point : null;
}

const said = (line: string | null): string[] => line === null ? [] : [line];

type MotorNeed = Need & { /** Stand-ins weighed from their size, as solid PLA, and those weighed from the section and material set for them. */ estimated?: string[]; sized?: string[] };

/** What the motor `instance` has to give to turn the mate `mateId`. */
export function motorNeed(assembly: AssemblyDocument, instance: AssemblyInstance, mateId: string, context: Omit<MotorContext, 'units'>): MotorNeed {
  const point = layoutPointFor(assembly, instance, mateId);
  if (point) {
    const load = jointLoadFor(assembly, point.id, instance, mateId, context)!;
    if (load.pending.length) return { ok: false, why: `${load.pending[0]} is still being built, so its weight is not known yet.` };
    const mate = assembly.mates.find(item => item.id === mateId);
    if (load.need) return { ok: true, need: { ...load.need, mateId, jointName: mate?.name ?? point.name }, estimated: load.estimated, sized: load.sized };
    if (load.unsettled) return { ok: false, why: tooManySlides(mate?.name ?? point.name), unsettled: true };
    // A joint the layout made has no other figures than the layout's.
    if (!mate || mate.metadata[LAYOUT_JOINT] !== undefined) return { ok: false, why: load.why! };
  }
  return torqueNeed(assembly, mateId, context.needs, context.rebuilt, context.library, instance.id);
}

/** The motor of one component against the joint it drives, as a state a check can show.
 * `candidates` come with it so that a failing motor can be answered with what would do. */
export function judgeMotor(assembly: AssemblyDocument, instance: AssemblyInstance, context: MotorContext): MotorJudgement {
  let steps: string[] = [];
  const say = (state: MotorState, lines: string[], more: Partial<MotorJudgement> = {}): MotorJudgement => ({
    state, why: lines.filter(line => !steps.includes(line)).join(' '), lines,
    ...lines.some(line => steps.includes(line)) && { working: { source: 'A rough static estimate of a person lifting, from published body segment figures', steps } },
    ...more,
  });
  const item = itemFor(resolvePart(assembly, instance.reference), context.library);
  if (!item || item.category !== 'motor') return say('not-checked', ['This is not a library motor.']);
  const drive = motorDriveOf(instance);
  // A motor on a joint of the layout turns it, before anything is mated there to say so.
  const unnamed = drive?.mateId ? null : layoutPointFor(assembly, instance, '');
  const found = drive?.mateId || unnamed ? motorNeed(assembly, instance, drive?.mateId ?? '', context) : null;
  if (!found || (unnamed && !found.ok && !found.unsettled)) {
    return say('not-checked', ['It does not say which joint it drives, so the torque it has to give is not worked out.'], {
      fix: 'Open Standard parts, Check, choose the joint the motor drives, and check it.',
    });
  }
  if (!found.ok) return say('not-checked', [found.why], { fix: found.unsettled ? HOLD_SLIDES : 'Choose the joint it drives in Standard parts, Check.' });
  const { need } = found;
  const gearing = { gearRatio: drive?.gearRatio ?? 1, efficiency: drive?.efficiency ?? DEFAULT_GEAR_EFFICIENCY };
  const factor = Math.max(instance.demand?.safetyFactor ?? 0, context.safetyFactor);
  const verdict = judge(need, item, gearing, factor);
  if (!verdict) return say('not-checked', [`The library has no torque rating for ${item.name}, so what it can give is not known.`], { need });
  const { units } = context;
  const from = candidates(need, gearing.efficiency, factor);
  const base = { need, verdict, candidates: from };
  const lifting = need.lift ? liftLines(need.lift, need, units) : [];
  const person = need.lift ? [personText(need.lift, units)] : [];
  // Everything but the lifting total is its working.
  steps = [...lifting.slice(0, -1), ...person];
  // The verdict follows the case it judges: the lifting sum, or the design's own where that asks more.
  const judgedSum = verdictText(verdict, need, units), lifts = liftGoverns(need);
  const body = [
    ...said(liftStatusText(need)),
    ...lifting,
    ...need.lift && need.slides.length ? [`Worst with ${positionText(need.slides, units)}.`] : [],
    ...lifts ? [judgedSum] : [],
    ...person,
    needText(need, units),
    ...lifts ? [] : [judgedSum],
    ...need.missing.length ? [`Left out, no mass yet: ${listed(need.missing)}.`] : [],
    ...found.estimated?.length ? [`Weighed from their size, as solid PLA: ${listed(found.estimated)}.`] : [],
    ...found.sized?.length ? [`Weighed from their size as set: ${listed(found.sized)}.`] : [],
    'The motor\u2019s own weight is not added to the joint it drives; another motor beyond the joint is.',
    `A rough static estimate with the lever held level, not a dynamic analysis.${need.vertical
      ? ' The joint axis is vertical as drawn, where weight turns nothing; the worst pose is kept in case it is mounted another way.' : ''}`,
  ];

  if (unnamed) {
    return say('not-checked', ['Not recorded yet: these are the figures of the joint it is mounted on.', ...body], {
      ...base, fix: turningMateAt(assembly, unnamed.id) || standing(assembly).handJoints.some(item => item.pointId === unnamed.id) ? 'Check the motor in Standard parts, Check, to record it.'
        : `Turn a stand-in that ${unnamed.name} moves into a part, then check the motor in Standard parts, Check.`,
    });
  }
  const recorded = drive!;
  if (!recorded.checked) {
    return say('not-checked', ['Not worked out yet.', ...body], { ...base, fix: 'Check the motor in Standard parts, Check, to record it.' });
  }
  if (recorded.checked.fingerprint !== fingerprintOf(need, recorded, item)) {
    const was = units.fixed('torque', recorded.checked.requiredNm, { digits: 3 });
    return say('out-of-date', [
      `It was worked out when the joint needed ${was}. Mass, payload, geometry, cycle time or the gearing changed since, and it needs ${torqueText(units, need.totalNm)} now.`, ...body,
    ], { ...base, fix: 'Check the motor again in Standard parts, Check.' });
  }
  if (verdict.passes) {
    // A total with parts left out is only a floor, so it cannot say the motor holds.
    if (need.missing.length) {
      return say('not-checked', ['Holds so far, but the total is only a floor.', ...body], { ...base, fix: 'Give each part beyond the joint a material, then check again.' });
    }
    return say('pass', body, base);
  }
  const fix = verdict.wrongWay
    ? `Run ${need.stage!.cable} the other side of a pulley at ${need.jointName}, or change where it is anchored: select it in the Layout panel to see which side lifts.`
    : !verdict.torque
    ? (!from.length
      ? `No library motor carries it even through ${ratioText(GEAR_RATIOS[GEAR_RATIOS.length - 1])}; this one would need at least ${ratioText(Math.ceil(verdict.ratioNeeded))}. ${lifts ? 'Shorten' : 'Lower the payload, shorten'} the reach or lighten what hangs beyond the joint.`
      : `Use a reduction of at least ${ratioText(Math.ceil(verdict.ratioNeeded))}, or choose one of the ${from.length} library ${from.length === 1 ? 'motor' : 'motors'} that carry it. Standard parts, Check lists them with their speed.`)
    : `Use a smaller reduction or a faster motor: the joint has to reach ${speedText(need.speedRpm)}.`;
  return say('fail', body, { ...base, fix });
}
