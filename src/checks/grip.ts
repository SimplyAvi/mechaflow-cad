/* The gripper against what it has to hold: whether the servo presses each jaw hard enough on the part for
 * friction to carry the payload, and whether the jaws open and close far enough for the part. A hand
 * calculation worked out from the design as it is now, recorded when the user checks the grip. See
 * `library/gripForce.ts` for the working and docs/grip-check.md. */

import { gripCheckOf, judgeGrip, type GripJudgement } from '../library/gripForce';
import type { CheckEntry, CheckProvider, NeedId } from './types';

const FORCE_SOURCE = 'Hand calculation, an estimate: friction grip against the payload and the servo\u2019s published torque';
const TRAVEL_SOURCE = 'Geometry of the jaws at the pinion\u2019s limits against the part width you stated';

export const grip: CheckProvider = {
  id: 'grip',
  run(input) {
    const { document, library, units } = input;
    if (document.kind !== 'assembly') return [];
    const result = judgeGrip(document, { needs: input.stated, rebuilt: input.rebuilt, library, units, safetyFactor: input.safetyFactor.value });
    if (!result) return [];
    const { gripper, servo } = result;
    const components = [...servo ? [servo.id] : [gripper.bodyId], ...gripper.jawIds];
    const show: CheckEntry['show'] = servo ? { kind: 'motor', instanceId: servo.id } : { kind: 'component', instanceId: gripper.bodyId };
    const entry = (id: string, title: string, judged: GripJudgement, source: string, needs: NeedId[]): CheckEntry => ({
      id: `${id}:${gripper.bodyId}`, title, state: judged.state, why: judged.why, ...judged.fix && { fix: judged.fix }, ...judged.working && { working: judged.working },
      needs, components, show, source,
    });
    const name = servo?.name ?? 'Gripper';
    const rows = [entry('grip-force', `${name}: grip force against the payload`, result.force, FORCE_SOURCE,
      // What is not worked out yet says nothing about the payload or the factor; it only leaves the grip force unjudged.
      result.force.state === 'not-checked' ? ['grip-force'] : ['grip-force', 'payload', 'safety-factor'])];
    // The jaw travel is only asked about once the user has begun to say what the gripper holds.
    if (servo && gripCheckOf(servo)) rows.push(entry('grip-travel', `${name}: jaw travel against the part width`, result.travel, TRAVEL_SOURCE, []));
    return rows;
  },
};
