import type { Journey } from '../gate/types';
import { armEverydayJourney, armEverydayRightJourney, armEverydayShorter1600Journey, armEverydayShortJourney, armEverydayShorterJourney, armEverydayUsJourney, armOversightJourney, armStandardJourney, armStandardLargeJourney, armStandardRightJourney } from './arm-standard';
import { bodyStart } from './body-start';
import { forearm, forearmSample } from './forearm';
import { handStandardJourney, handStandardLargeJourney, handStandardRightJourney } from './hand-standard';
import { hipsStandardJourney } from './hips-standard';
import { humanHand } from './human-hand';
import { plant } from './plant';
import { robotArm, robotArmCheck, robotArmMake, robotArmWire } from './robot-arm';
import { soapPlant, soapPlantShift } from './soap-plant';
import { suitInUseJourney } from './suit-in-use';
import { suitStandardJourney } from './suit-standard';
import { twoArmsBodyJourney, twoArmsJourney, twoHandsJourney } from './two-arms';
import { carDrive, carDriveStall, carGuide, carLab, carParts, carService, vehicle } from './vehicle';

export const journeys: Journey[] = [robotArm, robotArmCheck, robotArmWire, robotArmMake, humanHand, vehicle, carLab, carParts, carDrive, carDriveStall, carService, carGuide, forearm, forearmSample, bodyStart, handStandardJourney, handStandardLargeJourney, handStandardRightJourney, armStandardJourney, armStandardLargeJourney, armStandardRightJourney, armEverydayRightJourney, armEverydayUsJourney, armEverydayShorterJourney, armEverydayShorter1600Journey, armEverydayJourney, armOversightJourney, plant, soapPlant, soapPlantShift, hipsStandardJourney, suitStandardJourney, suitInUseJourney, twoArmsJourney, twoArmsBodyJourney, twoHandsJourney, armEverydayShortJourney];
