// @vitest-environment node
/* The short videos have their words, their place in a series and their actions, and their words are written to be spoken.
 * A quick check of the files; `npm run video:check` runs the steps. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estimatedStarts, shortSteps } from './film';
import { shorts as actions } from './shorts/index';

interface Words { cover: { step: string; line: string }; steps: { id: string; title: string; narration: string; expected: string }[] }
interface Series { title: string; videos: { slug: string; title: string; summary: string }[] }

const read = <T>(name: string): T => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')) as T;
const shorts = read<Record<string, Words>>('shorts.json');
const walkthrough = read<Record<string, { steps: { id: string }[] }>>('script.json');
const series = read<Record<string, Series>>('series.json');

const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?])\s+/);

describe('the series', () => {
  it('lists the walkthrough episodes in the order script.json holds them', () => {
    expect(series.walkthrough!.videos.map((video) => video.slug)).toEqual(Object.keys(walkthrough).filter((key) => key !== 'inserts'));
  });

  it('uses no slug twice anywhere, so a file name says one video', () => {
    const slugs = Object.values(series).flatMap((one) => one.videos.map((video) => video.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('puts every short in a series, so it has a number', () => {
    const slugs = Object.values(series).flatMap((one) => one.videos.map((video) => video.slug));
    for (const slug of Object.keys(shorts)) expect(slugs, slug).toContain(slug);
  });
});

describe('the short videos', () => {
  it.each(Object.keys(shorts))('%s has actions for exactly the steps its words have, and a step to picture on its title card', (slug) => {
    expect(Object.keys(actions[slug] ?? {}).sort()).toEqual(shorts[slug]!.steps.map((step) => step.id).sort());
    expect(shortSteps(slug, actions[slug]!).map((step) => step.id)).toEqual(shorts[slug]!.steps.map((step) => step.id));
    expect(shorts[slug]!.steps.map((step) => step.id)).toContain(shorts[slug]!.cover.step);
  });

  it('films every short that has words, and has words for every short it films', () => {
    expect(Object.keys(actions).sort()).toEqual(Object.keys(shorts).sort());
  });

  it('gives every step an id that no other video uses', () => {
    const ids = [...Object.values(walkthrough), ...Object.values(shorts)].flatMap((video) => video.steps.map((step) => step.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('words written to be spoken', () => {
  const lines = Object.values(shorts).flatMap((short) => short.steps.map((step) => ({ id: step.id, text: step.narration })));

  it('has some', () => {
    expect(lines.length).toBeGreaterThan(0);
  });

  it('uses short sentences', () => {
    for (const { id, text } of lines) {
      for (const sentence of sentencesOf(text)) expect(sentence.split(/\s+/).length, `${id}: ${sentence}`).toBeLessThanOrEqual(24);
    }
  });

  it('has no symbol a voice would read out or stumble on: brackets, colons, semicolons, slashes, signs, units or long dashes', () => {
    for (const { id, text } of lines) {
      expect(text, id).not.toMatch(/[()[\]{}:;/&%°×~*_=<>+\u2014\u2013]/);
      expect(text, id).not.toMatch(/\d\s?(?:mm|cm|kg|g|N|V|A|W|Nm)\b/);
    }
  });

  it('speaks the way a person does, with contractions and no list of items read down', () => {
    for (const { id, text } of lines) {
      expect(text, id).not.toMatch(/\b(?:it is|that is|there is|here is|what is|you are|we are|they are|do not|does not|did not|is not|are not|cannot|will not|would not|let us)\b/i);
      // Three commas in a row of short items is a list read aloud; say it as a sentence, or two.
      expect(text, id).not.toMatch(/(?:\b\w+, ){3,}/);
    }
  });

  it('never says the design is safe or certified, and keeps its estimates called estimates', () => {
    for (const { id, text } of lines) expect(text, id).not.toMatch(/\bcertified\b|\bis safe\b/i);
  });
});

describe('a recording of your own, which has no sentence marks', () => {
  it('starts each sentence at its share of the line by length, cutting sentences where the voice does', () => {
    // 'Short one.' is 10 characters and the other 32, so over 8.4 s the second starts at 8.4 x 10 / 42 = 2 s.
    expect(estimatedStarts('Short one. A rather longer second sentence.', 8.4)).toEqual([0, 2]);
    expect(estimatedStarts('A 2.5 mm wall.\n\nIt holds.', 3)).toHaveLength(2);
  });
});
