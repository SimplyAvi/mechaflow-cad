/* A simulated phone held over a sample arm, in place of the computer's camera. For each photo it
 * starts out of place, stays while the guidance's instruction can be read, and then moves as asked,
 * until it is held where the arm's own photo is taken from. The guidance reads its picture as it
 * would a real one and takes the photo itself. */

import type { OpenFeed } from '../photo/feed';
import { shrink, type Shot } from '../photo/guide';
import type { RenderedPhoto } from '../photo/scene';
import { AIMING, sampleShots, type Pose, type SampleArm } from './arms';

/** How long an instruction is left to be read before the phone moves, in milliseconds. */
const READ_MS = 1500;
/** An instruction changes once two frames ask for it, and the first may have been read on the way there. */
const READINGS = 3;
/** How far the phone turns between two pictures, in degrees, and the least time between them. */
const STEP_DEGREES = 8, STEP_MS = 80;

const pause = (ms: number) => new Promise<void>(resolve => { window.setTimeout(resolve, ms); });

const between = (from: Pose, to: Pose, share: number): Pose => ({
  elevation: from.elevation + (to.elevation - from.elevation) * share,
  azimuth: from.azimuth + (to.azimuth - from.azimuth) * share,
  roll: from.roll + (to.roll - from.roll) * share,
  distanceMm: from.distanceMm + (to.distanceMm - from.distanceMm) * share,
});

/** Where the phone stops on its way to each photo, and last where that photo is taken from. The other
 * side is reached round the wrist end, away from the person whose arm it is. */
function route(arm: SampleArm, shot: Shot): Pose[] {
  const [above, one, other] = sampleShots(arm).map(({ elevation, azimuth, roll = 0, distanceMm }): Pose => ({ elevation, azimuth, roll, distanceMm })) as [Pose, Pose, Pose];
  if (shot === 0) return [above];
  if (shot === 1) return [{ ...one, azimuth: one.azimuth + 40 }, one];
  const round = { ...other, azimuth: other.azimuth - 360 };
  return [{ ...round, azimuth: round.azimuth + 45 }, round];
}

export function simulatedPhone(arm: SampleArm, look: (pose: Pose) => Promise<RenderedPhoto>, photo: (shot: Shot) => Promise<RenderedPhoto>): OpenFeed {
  return async () => {
    // Over to one side, so the first thing asked is to move over the arm.
    let pose: Pose = { ...route(arm, 0)[0]!, elevation: 48 };
    let small = await look(pose);
    /** The photo itself, once the phone is held where it is taken from. */
    let full: RenderedPhoto | null = null;
    let asked: Shot | null = null, readings = 0, stopped = false, lost = false;
    let stream: MediaStream | null = null, video: HTMLVideoElement | null = null;
    const canvas = document.createElement('canvas');
    canvas.width = AIMING.width;
    canvas.height = AIMING.height;
    const draw = () => canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(small.data), small.width, small.height), 0, 0);

    const beRead = async () => {
      const enough = readings + READINGS;
      while (!stopped && readings < enough) await pause(STEP_MS);
      await pause(READ_MS);
    };
    const move = async (shot: Shot) => {
      for (const stop of route(arm, shot)) {
        await beRead();
        const from = pose, steps = Math.ceil(Math.max(Math.abs(stop.elevation - from.elevation), Math.abs(stop.azimuth - from.azimuth)) / STEP_DEGREES);
        for (let step = 1; step <= steps; step++) {
          if (stopped) return;
          pose = between(from, stop, step / steps);
          [small] = await Promise.all([look(pose), pause(STEP_MS)]);
          full = null;
          if (!stopped) draw();
        }
      }
      if (stopped) return;
      const taken = await photo(shot);
      if (stopped) return;
      full = taken;
      small = shrink(taken, AIMING.width, AIMING.height);
      draw();
    };
    return {
      cameras: [],
      cameraId: 'simulated',
      attach(element) {
        video = element;
        stream = canvas.captureStream?.() ?? null;
        element.srcObject = stream;
        void element.play()?.catch(() => {});
        draw();
      },
      // Only a photo taken from its own place is kept, so until there is one the guidance goes on looking.
      frame: longest => longest === undefined ? full : small,
      live: () => !lost,
      follow(shot) {
        readings++;
        if (shot === asked) return;
        asked = shot;
        move(shot).catch(() => { lost = true; });
      },
      stop() {
        stopped = true;
        stream?.getTracks().forEach(track => track.stop());
        if (video) video.srcObject = null;
      },
    };
  };
}
