import { createContext, useContext } from 'react';
import type { CancelCause, DriveState } from './driveSim';

/** Each thing a Try this list asks a newcomer to do, by the step or Engine view it is in. Each ticks itself once the lab
 * sees it done, and stays ticked until the lab is restarted or closed. */
export type TryId =
  | 'car-decision' | 'car-engine-line' | 'car-heaviest' | 'car-search' | 'car-download'
  | 'sheet-intake' | 'sheet-exhaust'
  | 'cycle-idle' | 'cycle-full'
  | 'curves-peak' | 'curves-best' | 'curves-cruise'
  | 'drag-largest' | 'drag-spoiler' | 'drag-sixth'
  | 'cycles-read' | 'cycles-epa' | 'cycles-shift'
  | 'drive-resume' | 'drive-take-over' | 'drive-red-hot'
  | 'service-read' | 'service-clear-early' | 'service-repair' | 'service-odometer';

export interface TryItem { id: TryId; text: string }

/** Ticks an item. The views deep in a step call it as what an item asks happens; the lab keeps what is ticked. */
export const TickContext = createContext<(id: TryId) => void>(() => {});
export const useTick = (): ((id: TryId) => void) => useContext(TickContext);

/** The Drive it items a drive's log shows done: cruise control resumed with RES + after the brake cancelled it, the
 * automatic run taken over with the accelerator, and the red coolant light. The log keeps its last lines only, and a
 * reset starts it again, so what it shows is ticked as it is shown. */
export function driveDone(state: DriveState): TryId[] {
  let cancelledBy: CancelCause | null = null;
  const done = new Set<TryId>();
  for (const line of state.log) {
    if (line.kind === 'cruise-cancel') cancelledBy = line.by;
    else if (line.kind === 'cruise-resume' && cancelledBy === 'brake') done.add('drive-resume');
    else if (line.kind === 'take-over' && line.by === 'accelerator') done.add('drive-take-over');
    else if (line.kind === 'hot-red') done.add('drive-red-hot');
  }
  return [...done];
}

/** The Service items a drive's stored codes and its last Clear codes tick, for a misfire's code: the code read in the
 * Service step, the code stored again after a clear with the fault still there, and the code cleared for good once the
 * fault was repaired. A clear empties the stored codes, so a code stored after one was stored again. */
export function serviceDone(state: DriveState, code: string, inService: boolean): TryId[] {
  const stored = state.codes.find(item => item.code === code);
  const clear = state.lastClear;
  return [
    ...inService && stored ? ['service-read' as const] : [],
    ...clear && stored && clear.stillFaulty.includes(code) ? ['service-clear-early' as const] : [],
    ...clear && clear.cleared.includes(code) && !clear.stillFaulty.includes(code) ? ['service-repair' as const] : [],
  ];
}
