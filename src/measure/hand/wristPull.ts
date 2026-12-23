/* How hard a relaxed hand's wrist pulls its own fingers shut. Raising the wrist stretches the finger tendons that run
 * over it, so a relaxed MyoHand's fingers curl: the cable has to beat that pull on top of the stiffness of a stuck
 * finger, at each joint over its lever there. The table is read from the MyoHand model by scripts/hand-assets/passive-pull.py (MyoHub/myo_sim, Apache-2.0,
 * run in MuJoCo 4.2.0 with muscles relaxed); the app only looks it up. */
import pullJson from './myoPull.json';
import { manifest } from './lifelike';
import type { DeviceLayout } from './device';
import type { Finger } from './handShape';

interface Row { wristDeg: number; torqueNm: [number, number]; curlDeg: [number, number] }
const rows = pullJson.rows as unknown as ({ wristDeg: number } & Record<Finger, Omit<Row, 'wristDeg'>>)[];

/** The pull of the relaxed wrist on a finger's knuckle and middle joint, toward the palm, at MyoHand's own size, with the
 * wrist `wristDeg` above level (below, negative), and how far those joints curl if the finger is let go. */
export function relaxedPull(finger: Finger, wristDeg: number): { torqueNm: [number, number]; curlDeg: [number, number] } {
  const x = Math.min(Math.max(wristDeg, rows[0]!.wristDeg), rows.at(-1)!.wristDeg);
  const hi = Math.max(1, rows.findIndex(row => row.wristDeg >= x)), lo = rows[hi - 1]!, up = rows[hi]!;
  const share = (x - lo.wristDeg) / (up.wristDeg - lo.wristDeg);
  const between = (key: 'torqueNm' | 'curlDeg'): [number, number] =>
    [0, 1].map(i => lo[finger][key][i]! + (up[finger][key][i]! - lo[finger][key][i]!) * share) as [number, number];
  return { torqueNm: between('torqueNm'), curlDeg: between('curlDeg') };
}

/** How much larger this hand's finger is than MyoHand's, by its first bone. */
const sizeOf = (layout: DeviceLayout, finger: Finger) => layout.model.fingers[finger].segments[0].lengthMm / manifest.extents[`${finger}0`]!.lengthMm;

/** The relaxed wrist's own pull on this hand's finger at `wristDeg`, N·m at its knuckle and at its middle knuckle, toward
 * the palm: MyoHand's, grown with the cube of the finger's size, as a bigger hand's muscles and bones are. */
export function wristTorqueNm(layout: DeviceLayout, finger: Finger, wristDeg: number): [number, number] {
  const { torqueNm } = relaxedPull(finger, wristDeg), size = sizeOf(layout, finger);
  return torqueNm.map(torque => Math.max(0, torque * size ** 3)) as [number, number];
}
