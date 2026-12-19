// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasCoverArt, isBlankFrame } from './covers.mjs';

const script = JSON.parse(readFileSync(new URL('../../e2e/video/script.json', import.meta.url), 'utf8'));
const frame = (shade) => Uint8Array.from({ length: 1000 }, (_, i) => shade(i));

describe('the episode thumbnails', () => {
  it('takes a black, near black or flat frame as blank, and a picture as not', () => {
    expect(isBlankFrame(frame(() => 0))).toBe(true);
    expect(isBlankFrame(frame((i) => (i % 100 ? 0 : 255)))).toBe(true);
    expect(isBlankFrame(frame(() => 255))).toBe(true);
    expect(isBlankFrame(new Uint8Array())).toBe(true);
    expect(isBlankFrame(frame((i) => (i % 3 ? 230 : 40)))).toBe(false);
  });

  it('looks for a picture attached as the cover, not just a second stream', () => {
    expect(hasCoverArt([{ disposition: { attached_pic: 0 } }, {}])).toBe(false);
    expect(hasCoverArt([{ disposition: { attached_pic: 0 } }, { disposition: { attached_pic: 1 } }])).toBe(true);
  });

  it('has for every episode a line for its title card and one of its own steps to picture', () => {
    for (const [episode, { steps, cover }] of Object.entries(script).filter(([key]) => key !== 'inserts')) {
      expect(cover.line, episode).toBeTruthy();
      expect(steps.map((step) => step.id), episode).toContain(cover.step);
    }
  });
});
