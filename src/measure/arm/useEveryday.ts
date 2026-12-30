/* The out-of-the-way checks of the arm assist standard's everyday step, worked out in the app once the body's skin has
 * loaded: each activity in turn, giving the page back between them, so the panel can say how far it has got. They take
 * about a second and a half for a design, most of it finding where the reaches stop short, too long to hold the page up
 * in one go. Nothing is saved. See everyday.ts and docs/arm-assist-standard.md, "Out of the wearer's way". */
import { useEffect, useState } from 'react';
import { bodySurface } from '../../body/bodySurface';
import { loadBodySkin } from '../../body/lifelike/body';
import type { AssemblyDocument } from '../../precision/documents';
import { finish, prepareEveryday, readActivity, type ActivityReading, type Everyday, type EverydayPrepared } from './everyday';
import type { MachineIds } from './machine';
import type { ArmDesign } from './standard';
import type { Wearer } from './wearer';
import { wornArm } from './worn';

/** What the checks are worked out on: the standard's design, the person wearing it and the machine as it is laid out. */
export interface EverydayInput { design: ArmDesign; wearer: Wearer; machine: AssemblyDocument; ids: MachineIds }

export type EverydayState =
  | { status: 'loading' }
  | { status: 'working'; done: number; of: number }
  | { status: 'ready'; everyday: Everyday; leftAsIs: string[] }
  | { status: 'problem'; problem: string };

export function useEveryday(input: EverydayInput | null): EverydayState | null {
  const [held, setHeld] = useState<{ input: EverydayInput; state: EverydayState } | null>(null);
  useEffect(() => {
    if (!input) return;
    let stopped = false, timer: ReturnType<typeof setTimeout> | null = null;
    const set = (state: EverydayState) => { if (!stopped) setHeld({ input, state }); };
    const failed = (error: unknown) => {
      console.error('The everyday activities could not be worked out', error);
      set({ status: 'problem', problem: 'The everyday activities could not be worked out for this design. The standard’s other steps still hold.' });
    };
    loadBodySkin().then(skin => {
      if (stopped) return;
      // Each piece of work waits for the page to draw first, the device put on the person too, so a design changed again
      // meanwhile, as a point dragged, stops it before it starts.
      let prep: EverydayPrepared | null = null, leftAsIs: string[] = [];
      const readings: ActivityReading[] = [];
      const next = () => {
        timer = null;
        if (stopped) return;
        try {
          if (!prep) {
            const parts = wornArm({ machine: input.machine, ids: input.ids, design: input.design, wearer: input.wearer, surface: bodySurface(skin, input.wearer.posed) }).parts;
            prep = prepareEveryday({ skin, wearer: input.wearer, parts, linerMm: input.design.forearmCuff.settings.gapMm });
            leftAsIs = parts.filter(part => part.leftAsIs).map(part => part.name);
          } else readings.push(readActivity(prep, prep.activities[readings.length]!));
          const of = prep.activities.length;
          if (readings.length < of) {
            set({ status: 'working', done: readings.length, of });
            timer = setTimeout(next, 0);
            return;
          }
          set({ status: 'ready', everyday: finish(prep, readings), leftAsIs });
        } catch (error) {
          failed(error);
        }
      };
      timer = setTimeout(next, 0);
    }, error => {
      console.error('The body did not load', error);
      set({ status: 'problem', problem: 'The lifelike body could not be loaded, so the everyday activities are not worked out. Reload the page to try again.' });
    });
    return () => { stopped = true; if (timer !== null) clearTimeout(timer); };
  }, [input]);
  if (!input) return null;
  return held?.input === input ? held.state : { status: 'loading' };
}
