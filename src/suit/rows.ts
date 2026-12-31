/* A suit as rows of what is worn: the core, each module and the battery, each with its weight. From a worked suit the
 * weights are the standard's; in the picker, before a wearer is chosen, they are those of the middling simulated wearer. */
import { capital } from '../body/sides';
import { measuredSkeleton, proportionalArm } from '../body/lifelike/measured';
import { WEARERS } from '../measure/hips/design';
import { coreBodyOf, coreParts, type CoreBody, type CorePart, type CorePartId, type SuitConfig } from './core';
import type { WornRow } from './SuitWorn';
import type { SuitDesign } from './standard';

/** The core parts listed as the battery: they sit low on the back panel, and only where an arm module is worn. */
const BATTERY: readonly CorePartId[] = ['battery', 'controller'];
const kgOf = (parts: readonly CorePart[]): number => parts.reduce((sum, part) => sum + part.grams, 0) / 1000;

const TEXT = {
  core: 'Shoulder straps, chest band with the monitor, hip belt and back panel, with a dock for each module',
  arm: 'Two motors at the back and two cables along the arm, with a hand end that leaves the palm clear',
  leg: 'An elastic cord from hip to knee with a pull-tab, hip and knee frames and two cuffs; no motor',
  battery: 'Low on the back panel, for the arm modules',
} as const;

function rows(config: SuitConfig, core: readonly CorePart[], armKg: (side: 'left' | 'right') => number | null, legsKg: number): WornRow[] {
  const battery = core.filter(part => BATTERY.includes(part.id));
  const legs = config.legs.length;
  return [
    { id: 'core', swatch: 'core', name: 'Core', code: null, text: TEXT.core, kg: kgOf(core.filter(part => !BATTERY.includes(part.id))) },
    // The wearer's right first, as the figure reads from the viewer's left.
    ...[...config.arms].reverse().map(side => ({ id: `arm-${side}`, swatch: 'arm' as const, name: `${capital(side)} arm module`, code: 'AS-1 with hand end HS-5', text: TEXT.arm, kg: armKg(side) })),
    ...[...config.legs].reverse().map(side => ({ id: `leg-${side}`, swatch: 'leg' as const, name: `${capital(side)} leg module`, code: 'HU-2', text: TEXT.leg, kg: legsKg / legs })),
    ...(battery.length ? [{ id: 'battery', swatch: 'battery' as const, name: 'Battery and controller', code: null, text: TEXT.battery, kg: kgOf(battery) }] : []),
  ];
}

/** What a worked suit is made of. Two leg modules share the leg suit's mass evenly. */
export const rowsOf = (design: SuitDesign): WornRow[] =>
  rows(design.config, design.core.parts, side => design.arms.find(arm => arm.side === side)?.design?.budget.totalKg ?? null, design.mass.legsKg);

/** The middling simulated wearer's modules, kg: an arm module with its two motors and hand end, and a leg module. The
 * picker shows them before a wearer is chosen; rows.test.ts holds them to what the standard works out for that wearer. */
export const TYPICAL = { armKg: 2.0, legKg: 0.54 } as const;
let middling: CoreBody | null = null;
/** What a suit on these limbs is made of, at the middling wearer's weights. */
export function typicalRows(config: SuitConfig): WornRow[] {
  const wearer = WEARERS[1];
  middling ??= coreBodyOf(measuredSkeleton({ heightMm: wearer.heightMm, arm: proportionalArm(wearer.heightMm) }));
  return rows(config, coreParts(config, middling), () => TYPICAL.armKg, TYPICAL.legKg * config.legs.length);
}
