// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cardHtml, hasCoverArt, isBlankFrame } from './covers.mjs';

const script = JSON.parse(readFileSync(new URL('../../e2e/video/script.json', import.meta.url), 'utf8'));
const shorts = JSON.parse(readFileSync(new URL('../../e2e/video/shorts.json', import.meta.url), 'utf8'));
const grey = (shade) => Uint8Array.from({ length: 1000 }, (_, i) => shade(i));

describe('the episode thumbnails', () => {
  it('takes a black, near black or flat frame as blank, and a picture as not', () => {
    expect(isBlankFrame(grey(() => 0))).toBe(true);
    expect(isBlankFrame(grey((i) => (i % 100 ? 0 : 255)))).toBe(true);
    expect(isBlankFrame(grey(() => 255))).toBe(true);
    expect(isBlankFrame(new Uint8Array())).toBe(true);
    expect(isBlankFrame(grey((i) => (i % 3 ? 230 : 40)))).toBe(false);
  });

  it('looks for a picture attached as the cover, not just a second stream', () => {
    expect(hasCoverArt([{ disposition: { attached_pic: 0 } }, {}])).toBe(false);
    expect(hasCoverArt([{ disposition: { attached_pic: 0 } }, { disposition: { attached_pic: 1 } }])).toBe(true);
  });

  it('puts the video\'s two-digit number, its place in the series and its name on the card', () => {
    const frame = join(tmpdir(), 'covers-test-frame.png');
    writeFileSync(frame, 'not really a picture');
    const html = cardHtml({ frame, number: 4, of: 4, series: 'The light arm', title: 'Hollow <links>', line: 'One line.' });
    expect(html).toContain('<b>04</b>');
    expect(html).toContain('The light arm · video 4 of 4');
    expect(html).toContain('Hollow &lt;links&gt;');
  });

  it('has for every episode a line for its title card and one of its own steps to picture', () => {
    for (const [episode, { steps, cover }] of Object.entries({ ...script, ...shorts }).filter(([key]) => key !== 'inserts')) {
      expect(cover.line, episode).toBeTruthy();
      expect(steps.map((step) => step.id), episode).toContain(cover.step);
    }
  });
});
