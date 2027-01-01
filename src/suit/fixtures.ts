/* Suits for the tests, each started the way the app starts one: the limbs picked, a simulated wearer chosen and each arm
 * sized on that wearer's simulated arm. Worked once for a test file. */
import { newAssembly } from '../precision/documents';
import type { WearerId } from '../measure/hips/design';
import type { SuitConfig } from './core';
import { newSuit, suitFor, suitInputsOf } from './progress';
import { suitName, type SuitDesign } from './standard';

export const WHOLE: SuitConfig = { arms: ['left', 'right'], legs: ['left', 'right'] };
export const LEGS: SuitConfig = { arms: [], legs: ['left', 'right'] };
export const ARMS: SuitConfig = { arms: ['left', 'right'], legs: [] };
export const RIGHT_ARM: SuitConfig = { arms: ['right'], legs: [] };
export const LEFT_ARM: SuitConfig = { arms: ['left'], legs: [] };
export const RIGHT_LEG: SuitConfig = { arms: [], legs: ['right'] };
export const ARM_AND_LEG: SuitConfig = { arms: ['right'], legs: ['right'] };

/** The design's safety factor where the project sets none. */
export const SAFETY_FACTOR = 2;
export const suitDocument = (config: SuitConfig, wearer: WearerId = 'middling') => newSuit(newAssembly(), config, wearer, suitName(config));
export const suitOf = (config: SuitConfig, wearer: WearerId = 'middling'): SuitDesign => suitFor(suitInputsOf(suitDocument(config, wearer), SAFETY_FACTOR)!);
