import type { Journey } from '../gate/types';
import { humanHand } from './human-hand';
import { robotArm } from './robot-arm';

export const journeys: Journey[] = [robotArm, humanHand];
