import { describe, expect, it } from 'vitest';
import { gearNumberX } from './RoadViews';

/* A bug fixed in the drag step's gear chart: 5th's power peaks a few km/h past the car's top speed, so its number stood
 * on the dashed top speed line, and a 6th regeared nearly as short as 5th put its point and its number there as well.
 * These hold where a gear's number stands along the chart, by the sizes the chart draws:
 * - a digit at the chart's 12.5 px is about 8 px wide and its white halo adds 1.5 px a side, so a number is clear of a
 *   line when its middle is 5.5 px from it, and of another number when their middles are 11 px apart;
 * - 6th's point is 7 px in radius with a 1 px white rim, so a number is clear of it 13.5 px from its middle;
 * - near 211 km/h the road takes 1.14 kW more for each km/h, which the wide chart draws at 2.8 px a kW and 1.62 px a
 *   km/h, 2 px up for each px across. The top of a number is 23.5 px above the crossing, where the road's curve has
 *   leaned 12 px to the right of the line, so to the right a number is clear only 17.5 px out. */

const LINE = 382;
const CLEAR = { line: 5.5, road: 17.5, point: 13.5, number: 11 };
const around = (from: number, to: number): number[] => Array.from({ length: (to - from) * 2 + 1 }, (_item, half) => LINE + from + half / 2);
const clearOfLine = (at: number): boolean => at <= LINE - CLEAR.line || at >= LINE + CLEAR.road;

describe('a gear’s number on the gear chart', () => {
  it('stands over its peak when the peak is away from the top speed line and from 6th’s point', () => {
    // 1st and 4th in the wide chart, with 6th as designed at 464 px, and 6th's own.
    expect([gearNumberX(120, false, LINE, 464), gearNumberX(331, false, LINE, 464), gearNumberX(464, true, LINE, 464)]).toEqual([120, 331, 464]);
    // A gear peaking well past the line, as 5th does with the spoiler tilted, keeps its number there too.
    expect(gearNumberX(LINE + 24, false, LINE, 464)).toBe(LINE + 24);
  });

  it('steps a fixed gear’s number to the left of the line when its peak falls on it', () => {
    // 5th as designed peaks 5.5 px past the line: its number stands a digit and a little to the left instead.
    expect(gearNumberX(LINE + 5.5, false, LINE, 464)).toBeLessThanOrEqual(LINE - CLEAR.line);
    expect(gearNumberX(LINE + 5.5, false, LINE, 464)).toBeGreaterThan(LINE - 2 * CLEAR.number);
    for (const peak of around(-30, 40)) expect(clearOfLine(gearNumberX(peak, false, LINE, 464)), `peak at ${peak}`).toBe(true);
  });

  it('steps 6th’s number to the right of the line and of the road’s curve when 6th is made nearly as short as 5th', () => {
    // 6th at its shortest peaks 9 px past the line: its number stands past the road's curve, still beside its point.
    expect(gearNumberX(LINE + 9, true, LINE, LINE + 9)).toBeGreaterThanOrEqual(LINE + CLEAR.road);
    expect(gearNumberX(LINE + 9, true, LINE, LINE + 9)).toBeLessThan(LINE + 9 + CLEAR.point);
    for (const peak of around(-30, 40)) expect(clearOfLine(gearNumberX(peak, true, LINE, peak)), `peak at ${peak}`).toBe(true);
  });

  it('keeps a fixed gear’s number off 6th’s point and off 6th’s number, wherever the two gears peak', () => {
    for (const sixth of around(-30, 60)) {
      const sixthNumber = gearNumberX(sixth, true, LINE, sixth);
      for (const peak of around(-30, 60)) {
        const number = gearNumberX(peak, false, LINE, sixth);
        expect([sixth - number >= CLEAR.point, sixthNumber - number >= CLEAR.number, clearOfLine(number)], `6th at ${sixth}, peak at ${peak}`).toEqual([true, true, true]);
      }
    }
  });
});
