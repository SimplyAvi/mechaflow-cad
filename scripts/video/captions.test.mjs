// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cues, srt, stamp, wrap } from './captions.mjs';

describe('captions', () => {
  it('writes .srt times', () => {
    expect(stamp(0)).toBe('00:00:00,000');
    expect(stamp(3723.456)).toBe('01:02:03,456');
  });

  it('keeps a short caption on a line and breaks a long one in two near the middle', () => {
    expect(wrap('Now a link can be a hollow tube.')).toBe('Now a link can be a hollow tube.');
    const [first, second, ...rest] = wrap('Pick Tube for its section, then give it a diameter, a wall and a material.').split('\n');
    expect(rest).toEqual([]);
    expect(Math.abs(first.length - second.length)).toBeLessThan(12);
  });

  it('gives each sentence its share of the time when it has no marks', () => {
    const [one, two] = cues('Short one. A rather longer second sentence.', 10, 8, undefined);
    expect(one.start).toBe(10);
    expect(one.end).toBeCloseTo(two.start);
    expect(two.end).toBeCloseTo(18);
    expect(two.end - two.start).toBeGreaterThan(one.end - one.start);
  });

  it('cuts sentences where the voice does, not at the point of a decimal', () => {
    expect(cues('Here it\'s a 2.5 millimetre wall. And it holds.', 0, 6, undefined).map((cue) => cue.text)).toEqual(['Here it\'s a 2.5 millimetre wall.', 'And it holds.']);
  });

  it('numbers the cues of a file', () => {
    expect(srt([{ start: 0, end: 1, text: 'One.' }, { start: 1.5, end: 2, text: 'Two.' }])).toBe('1\n00:00:00,000 --> 00:00:01,000\nOne.\n\n2\n00:00:01,500 --> 00:00:02,000\nTwo.\n');
  });
});
