/* The needs the user stated, read from the open design's brief and the project's accepted
 * requirements, and how each is judged by the checks that bear on it. */

import { fields } from '../intent/templates';
import type { CadDocument } from '../precision/documents';
import type { Charter } from '../workspace/charter';
import { intentDefaults, requiredSafetyFactorOf } from '../workspace/charter';
import { toStored, type Units } from '../units/units';
import { worstOf, type CheckEntry, type Verdict, type NeedEntry, type NeedId, type ShowTarget, type StatedNeed } from './types';

/** The project's required safety factor, and whether the project set it or it is the default. */
export const requiredSafetyFactor = (charter: Charter | null | undefined): { value: number; basis: 'default' | 'set' } =>
  ({ value: requiredSafetyFactorOf(charter), basis: charter?.requiredSafetyFactor !== undefined ? 'set' : 'default' });

/** The needs that are judged now, in the order they are listed. */
export const judgedNeeds: readonly NeedId[] = ['payload', 'reach', 'cycle-time', 'weight-limit', 'budget', 'grip-force', 'safety-factor'];

const needNames: Record<NeedId, string> = {
  payload: 'Payload', reach: 'Reach', 'cycle-time': 'Cycle time', 'weight-limit': 'Weight limit', budget: 'Budget', 'grip-force': 'Grip force', 'safety-factor': 'Required safety factor',
};

/** The need a stated requirement is, when it is one of those judged. */
export function needIdOf(requirementId: string): NeedId | null {
  switch (requirementId) {
    case 'payload': case 'reach': case 'budget': case 'grip-force': return requirementId;
    case 'cycle-time': return 'cycle-time';
    case 'mass-budget': case 'weight-limit': return 'weight-limit';
    default: return null;
  }
}

/** Why a need that no check bears on is left Not checked, and what would change that. */
const unjudged: Record<NeedId, { why: string; fix?: string }> = {
  payload: {
    why: 'Nothing has been checked against the payload yet.',
    fix: 'Fasten a part to the anchored component with screws: the payload is carried at the worst pose into each screwed joint and checked there. Or say which joint a motor drives, in Standard parts, Check.',
  },
  reach: { why: 'Reach is recorded, but nothing measures how far the design reaches from its model yet.' },
  'cycle-time': {
    why: 'Cycle time is recorded, but nothing works out how fast the design moves yet.',
    fix: 'Say which joint a motor drives, in Standard parts, Check: the torque to speed the move up inside the cycle is worked out from it.',
  },
  'weight-limit': { why: 'The weight limit is recorded, but the design has not been weighed against it.', fix: 'Place the parts and give each a material.' },
  budget: { why: 'Only an assembly of standard parts with list prices can be set against the budget, and none is open.' },
  'grip-force': {
    why: 'Nothing has been checked against it yet.',
    fix: 'Mate two jaws to a pinion on the gripper body, choose a servo for it, and check the grip in Standard parts, Check.',
  },
  'safety-factor': {
    why: 'Nothing has been checked against it yet.',
    fix: 'Solve a study of a part, or state the load a standard part carries and check it.',
  },
};

const skipped = new Set(['kind', 'design-type', 'region']);

/** What the design and the project state: the design's brief first, then what the project accepted. */
export function statedNeeds(document: CadDocument, charter: Charter | null | undefined): Map<string, StatedNeed> {
  const out = new Map<string, StatedNeed>();
  const take = (id: string, label: string, value: number | string, unit: string | null, basis: string) => {
    if (skipped.has(id) || id.startsWith('process-') || typeof value !== 'number' || out.has(id)) return;
    out.set(id, { id, label, value, unit, basis });
  };
  const basisOf = (provenance: string) => provenance === 'user-stated' ? 'You said' : provenance === 'inferred' ? 'Inferred' : 'Assumed';
  if (document.kind === 'assembly') {
    for (const item of document.brief?.requirements ?? []) take(item.id, item.label, item.value, item.unit, basisOf(item.provenance));
  }
  const defaults = intentDefaults(charter);
  for (const [id, read] of Object.entries(defaults.fields)) {
    take(id, id in fields ? fields[id as keyof typeof fields].label : id, read.value, read.unit, basisOf(read.provenance));
  }
  for (const item of defaults.extras) take(item.id, item.label, item.value, item.unit, basisOf(item.provenance));
  return out;
}

/** A stated figure in the project's units, where it is a mass or a length. */
function statedText(need: StatedNeed, units: Units): string {
  const plain = need.unit ? `${need.value} ${need.unit}` : String(need.value);
  try {
    if (need.id === 'payload' || need.id === 'mass-budget' || need.id === 'weight-limit') return units.text('mass', toStored('mass', Number(need.value), need.unit ?? 'kg'));
    if (need.id === 'reach') return units.text('length', toStored('length', Number(need.value), need.unit ?? 'm'));
    if (need.id === 'grip-force') return units.text('force', toStored('force', Number(need.value), need.unit ?? 'N'));
  } catch {
    // A unit this does not know is shown as it was written.
  }
  return plain;
}

const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');

/** Each stated need with its state: the worst of the checks that bear on it, or Not checked
 * where none does. */
export function judgeNeeds(stated: ReadonlyMap<string, StatedNeed>, safetyFactor: { value: number; basis: 'default' | 'set' }, checks: readonly CheckEntry[], units: Units): NeedEntry[] {
  const design: ShowTarget = { kind: 'design' };
  const rows: { id: string; need: NeedId | null; label: string; text: string; basis: string }[] = [];
  const done = new Set<NeedId>();
  for (const need of judgedNeeds) {
    if (need === 'safety-factor') {
      rows.push({ id: need, need, label: needNames[need], text: `at least ${safetyFactor.value}`, basis: safetyFactor.basis === 'set' ? 'Project setting' : 'Assumed' });
      done.add(need);
      continue;
    }
    for (const item of stated.values()) {
      if (needIdOf(item.id) !== need || done.has(need)) continue;
      rows.push({ id: need, need, label: needNames[need], text: statedText(item, units), basis: item.basis });
      done.add(need);
    }
  }
  // A gripper holds the payload whether or not a grip force was stated, so its need is listed once a check bears on it.
  if (!done.has('grip-force') && checks.some(check => check.needs.includes('grip-force'))) {
    rows.splice(rows.findIndex(row => row.need === 'safety-factor'), 0, { id: 'grip-force', need: 'grip-force', label: needNames['grip-force'], text: 'enough to hold the payload by friction', basis: 'Worked out' });
    done.add('grip-force');
  }
  // What else was stated is listed too, so nothing the user said goes unmentioned.
  for (const item of stated.values()) {
    if (needIdOf(item.id) !== null) continue;
    rows.push({ id: item.id, need: null, label: item.label, text: statedText(item, units), basis: item.basis });
  }

  return rows.map((row): NeedEntry => {
    // A note judges nothing: only a check that reaches a verdict can bear on a need.
    const judging = row.need ? checks.filter((check): check is CheckEntry & { state: Verdict } => check.state !== 'note' && check.needs.includes(row.need!)) : [];
    const base = { id: row.id, label: row.label, stated: row.text, basis: row.basis, checks: judging.map(check => check.id) };
    if (!judging.length) {
      const reason = row.need ? unjudged[row.need] : { why: 'Nothing judges this yet.' };
      return { ...base, state: 'not-checked', why: reason.why, ...reason.fix && { fix: reason.fix }, show: design };
    }
    const state = worstOf(judging.map(check => check.state))!;
    const among = (wanted: Verdict) => judging.filter(check => check.state === wanted);
    const titles = (wanted: Verdict) => listed(among(wanted).map(check => check.title));
    const first = among(state)[0]!;
    const why = {
      fail: `Fails in ${titles('fail')}.`,
      'out-of-date': `${titles('out-of-date')} ${among('out-of-date').length === 1 ? 'was' : 'were'} worked out before the design changed.`,
      'not-checked': `${among('not-checked').length} of ${judging.length} ${judging.length === 1 ? 'check is' : 'checks are'} not checked: ${titles('not-checked')}.`,
      pass: `${judging.length === 1 ? 'The one check that bears on it passes' : `All ${judging.length} checks that bear on it pass`}: ${listed(judging.map(check => check.title))}.`,
    }[state];
    return { ...base, state, why, ...first.fix && state !== 'pass' && { fix: first.fix }, show: first.show };
  });
}
