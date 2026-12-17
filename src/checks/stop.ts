/* The stop check, advisory: whether the model has a stop in the path of the motor power. The working is in
 * `library/stopCheck.ts`. It reads the wiring drawn in the model and says nothing about the machine. */
import { judgeStop, stopEntry } from '../library/stopCheck';
import type { CheckProvider } from './types';

export const stop: CheckProvider = {
  id: 'stop',
  run({ document, library }) {
    if (document.kind !== 'assembly') return [];
    const judged = judgeStop(document, library);
    return judged ? [stopEntry(judged)] : [];
  },
};
