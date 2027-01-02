/* The out-of-the-way checks of the arm assist standard's everyday step, worked out in the app once the body's skin has
 * loaded: each activity in turn, then the other hand reaching each fastening, giving the page back between them, so the
 * panel can say how far it has got. They take a few seconds for a design, most of it finding where the reaches stop short,
 * too long to hold the page up in one go. Nothing is saved. See everyday.ts and docs/arm-assist-standard.md, "Out of the
 * wearer's way". */
import { useEffect, useState } from 'react';
import { bodySurface } from '../../body/bodySurface';
import { loadBodySkin } from '../../body/lifelike/body';
import type { AssemblyDocument, MeasuredReference } from '../../precision/documents';
import { loadHandAssets } from '../hand/lifelike';
import { fasteningsOf, finish, prepareEveryday, reachFastening, readActivity, type ActivityReading, type Everyday, type EverydayPrepared, type Fastening, type Finding } from './everyday';
import { carriedBy } from './dayToDay';
import type { MachineIds } from './machine';
import type { ArmDesign } from './standard';
import { drawnForearm, drawnHand, type Wearer } from './wearer';
import { wornArm } from './worn';

/** What the checks are worked out on: the standard's design, the person wearing it, the machine as it is laid out, the
 * measured arm the lifelike hand drawn on the person is fitted to, and whether the design is for both arms, which the
 * design of the one arm being worked does not say. */
export interface EverydayInput { design: ArmDesign; wearer: Wearer; machine: AssemblyDocument; ids: MachineIds; reference: MeasuredReference | null; bothArms: boolean }

export type EverydayState =
  | { status: 'loading' }
  | { status: 'working'; done: number; of: number; /** Once every activity is read, the other hand reaching each fastening. */ reaching?: { done: number; of: number } }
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
    // Where the view draws the lifelike hand and forearm in place of the body's own, a reach stops where that hand meets
    // the body, and a coat sleeve goes over that forearm.
    const hand = input.wearer.forearmToMm !== null && input.reference ? loadHandAssets() : Promise.resolve(null);
    Promise.all([loadBodySkin(), hand]).then(([skin, assets]) => {
      if (stopped) return;
      // Each piece of work waits for the page to draw first, the device put on the person too, so a design changed again
      // meanwhile, as a point dragged, stops it before it starts.
      let prep: EverydayPrepared | null = null, leftAsIs: string[] = [], fastenings: Fastening[] = [];
      const readings: ActivityReading[] = [], reached: Finding[] = [];
      const next = () => {
        timer = null;
        if (stopped) return;
        try {
          if (!prep) {
            const parts = wornArm({ machine: input.machine, ids: input.ids, design: input.design, wearer: input.wearer, surface: bodySurface(skin, input.wearer.posed) }).parts;
            const drawn = assets && input.reference ? drawnHand(input.wearer, input.reference, assets) : null;
            const forearm = assets && input.reference ? drawnForearm(input.wearer, input.reference, assets) : null;
            prep = prepareEveryday({ skin, wearer: input.wearer, parts, linerMm: input.design.forearmCuff.settings.gapMm, hand: drawn, forearm, carriedKg: carriedBy(input.design.budget.totalKg).kg, bothArms: input.bothArms });
            fastenings = fasteningsOf(prep);
            leftAsIs = parts.filter(part => part.leftAsIs).map(part => part.name);
          } else if (readings.length < prep.activities.length) readings.push(readActivity(prep, prep.activities[readings.length]!));
          else reached.push(reachFastening(prep, fastenings[reached.length]!));
          const of = prep.activities.length;
          if (readings.length < of || reached.length < fastenings.length) {
            set(readings.length < of ? { status: 'working', done: readings.length, of } : { status: 'working', done: of, of, reaching: { done: reached.length, of: fastenings.length } });
            timer = setTimeout(next, 0);
            return;
          }
          set({ status: 'ready', everyday: finish(prep, readings, reached), leftAsIs });
        } catch (error) {
          failed(error);
        }
      };
      timer = setTimeout(next, 0);
    }, error => {
      console.error('The body or the hand did not load', error);
      set({ status: 'problem', problem: 'The lifelike body or hand could not be loaded, so the everyday activities are not worked out. Reload the page to try again.' });
    });
    return () => { stopped = true; if (timer !== null) clearTimeout(timer); };
  }, [input]);
  if (!input) return null;
  return held?.input === input ? held.state : { status: 'loading' };
}
