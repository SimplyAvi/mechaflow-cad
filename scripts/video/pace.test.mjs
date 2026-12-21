// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SETTLE, SHORTEST, TAIL, frozenIn, lastChange, planStep, silencesIn } from './pace.mjs';

describe('where a step\'s picture ends', () => {
  it('cuts a still screen once the words have ended, leaving a short tail', () => {
    // 14 s filmed, 9 s of words, the screen last changed at 3 s: 5 s of nothing said over a still screen.
    const { length, freeze } = planStep({ video: 14, speech: 9, activeEnd: 3 });
    expect(length).toBeCloseTo(9 + TAIL);
    expect(freeze).toBe(0);
  });

  it('keeps the picture while the screen is still changing after the words, and a moment to see the result', () => {
    expect(planStep({ video: 14, speech: 9, activeEnd: 11 }).length).toBeCloseTo(11 + SETTLE);
  });

  it('never keeps more than was filmed', () => {
    expect(planStep({ video: 9.2, speech: 9, activeEnd: 9.2 }).length).toBe(9.2);
  });

  it('holds the last frame when the picture ran out before the words did', () => {
    const { length, freeze } = planStep({ video: 6, speech: 8, activeEnd: 6 });
    expect(length).toBe(6);
    expect(length + freeze).toBeCloseTo(8 + TAIL);
  });

  it('holds even the shortest line long enough to be seen', () => {
    expect(planStep({ video: 5, speech: 0.3, activeEnd: 0 }).length).toBe(SHORTEST);
  });

  it('never holds a still screen for a second or more after the words, the dead air the check fails on', () => {
    for (const speech of [3, 9, 30]) {
      for (const { length, freeze } of [planStep({ video: speech + 20, speech, activeEnd: 0 }), planStep({ video: speech / 2, speech, activeEnd: speech / 2 })]) {
        expect(length + freeze - speech, `${speech} s of words`).toBeLessThan(1);
      }
    }
  });
});

describe('reading ffmpeg\'s logs', () => {
  const silent = [
    '[silencedetect @ 0x1] silence_start: 12.5',
    '[silencedetect @ 0x1] silence_end: 14.75 | silence_duration: 2.25',
    '[silencedetect @ 0x1] silence_start: 20',
  ].join('\n');

  it('lists the silences, and one still open at the end runs to the end of the file', () => {
    expect(silencesIn(silent, 22)).toEqual([{ start: 12.5, end: 14.75 }, { start: 20, end: 22 }]);
    expect(silencesIn('', 10)).toEqual([]);
  });

  it('lists the stretches where the picture does not change', () => {
    const log = 'lavfi.freezedetect.freeze_start: 1.5\nlavfi.freezedetect.freeze_end: 3\nlavfi.freezedetect.freeze_start: 8';
    expect(frozenIn(log, 10)).toEqual([{ start: 1.5, end: 3 }, { start: 8, end: 10 }]);
  });

  it('finds when the screen last changed: the start of a stillness that runs to the end, or the end of the clip', () => {
    expect(lastChange([{ start: 1.5, end: 3 }, { start: 8, end: 10 }], 10)).toBe(8);
    expect(lastChange([{ start: 1.5, end: 3 }], 10)).toBe(10);
    expect(lastChange([], 10)).toBe(10);
  });
});
