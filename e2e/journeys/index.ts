import type { Journey } from '../gate/types';
import { humanHand } from './human-hand';
import { robotArm, robotArmMake } from './robot-arm';
import { vehicle } from './vehicle';

export const journeys: Journey[] = [robotArm, robotArmMake, humanHand, vehicle];
