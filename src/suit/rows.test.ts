// @vitest-environment node
/* What a suit is made of, as the picker lists it before a wearer is chosen (docs/suit-standard.md). Intent, from the
 * approved picker: the core, then each arm module, each leg module and the battery, each with its weight. The picker's
 * weights are typical ones, held here to what the standard works out for the middling wearer. */
import { describe, expect, it } from 'vitest';
import { RIGHT_ARM, RIGHT_LEG, WHOLE, suitOf } from './fixtures';
import { rowsOf, typicalRows } from './rows';

const typical = [RIGHT_ARM, RIGHT_LEG, WHOLE].map(config => [config, suitOf(config)] as const);
const total = (rows: readonly { kg: number | null }[]) => rows.reduce((sum, row) => sum + (row.kg ?? 0), 0);

describe('what a suit is made of', () => {
  it('lists the core, the right and left arm modules, the right and left leg modules, then the battery', () => {
    expect(typicalRows(WHOLE).map(row => row.name)).toEqual(['Core', 'Right arm module', 'Left arm module', 'Right leg module', 'Left leg module', 'Battery and controller']);
    expect(typicalRows({ arms: [], legs: ['left'] }).map(row => row.name)).toEqual(['Core', 'Left leg module']);
  });

  it('gives the worked suit’s rows the standard’s own weights, which add up to the suit’s', () => {
    const suit = suitOf(RIGHT_ARM);
    expect(total(rowsOf(suit))).toBeCloseTo(suit.mass.totalKg, 6);
    // The battery pack's 560 g and the controller's 25 g.
    expect(rowsOf(suit).find(row => row.id === 'battery')!.kg).toBeCloseTo(0.585, 6);
  });

  it('shows typical weights within 0.35 kg of the middling wearer’s suit: one arm, one leg and the whole body', () => {
    // The typical figures are one arm module's and one leg module's, so these three hold every one of them.
    for (const [config, design] of typical) expect(Math.abs(total(typicalRows(config)) - design.mass.totalKg), design.name).toBeLessThan(0.35);
  });
});
