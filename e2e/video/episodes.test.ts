// @vitest-environment node
/* The walkthrough has four episodes, and every step of each has its words and its actions. A quick check of the
 * wiring of the files; `npm run video:check` is the one that runs the steps. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { episodeIds, wantedEpisodes } from './episodes';

type Script = Record<string, { title: string; steps: { id: string; narration: string }[] }>;
const script = JSON.parse(readFileSync(new URL('./script.json', import.meta.url), 'utf8')) as Script;

/** The step ids an episode's file gives actions for: the keys of its Actions object. */
const actionIds = (episode: string): string[] => {
  const source = readFileSync(new URL(`./${episode}.ts`, import.meta.url), 'utf8');
  const body = source.slice(source.indexOf(`export const ${episode}: Actions = {`));
  return [...body.matchAll(/^ {2}([A-Za-z0-9]+): \{$/gm)].map((match) => match[1]!);
};

describe('the walkthrough episodes', () => {
  it('runs Design, Prove, Wire, Make, in that order, and the script holds them in the same order', () => {
    expect(episodeIds).toEqual(['design', 'prove', 'wire', 'make']);
    expect(Object.keys(script).filter((key) => key !== 'inserts')).toEqual([...episodeIds]);
    expect(episodeIds.map((episode) => script[episode]!.title)).toEqual(['Design', 'Prove', 'Wire', 'Make']);
  });

  it.each(episodeIds)('%s has actions for exactly the steps its script has', (episode) => {
    expect(actionIds(episode).sort()).toEqual(script[episode]!.steps.map((step) => step.id).sort());
  });

  it('gives every step an id that no other episode uses', () => {
    const ids = episodeIds.flatMap((episode) => script[episode]!.steps.map((step) => step.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has Design look over the plan right after it accepts the breakdown', () => {
    expect(script.design!.steps.map((step) => step.id)).toEqual(['S01', 'S02', 'S03', 'S04', 'S05', 'S05b', 'S06', 'S07', 'S08', 'S09']);
  });

  it('puts the electronics, the wiring and the checks of the electronics in Wire, and the justification and shops in Make', () => {
    expect(script.wire!.steps.map((step) => step.id)).toEqual(['W1', 'W2', 'W3', 'W4', 'W5', 'W5b', 'W6', 'W7', 'W8', 'W9', 'W10', 'W11', 'A1']);
    expect(script.make!.steps.map((step) => step.id)).toEqual(['S25', 'S26', 'S26b', 'S26e', 'S26f', 'S26c', 'S26d', 'S27', 'S27b', 'S28', 'S28c', 'S28b', 'S29', 'S30', 'S31', 'K1', 'K1b']);
  });
});

describe('what the Make episode says of its own figures', () => {
  const words = (id: string): string => script.make!.steps.find((step) => step.id === id)!.narration;

  it('calls the made up shops made up, and the figures it works out estimates', () => {
    expect(words('S28c')).toMatch(/made up/);
    expect(words('S26e')).toMatch(/estimate/);
    expect(words('S27b')).toMatch(/estimate from list prices, not a quote/);
    expect(words('S28b')).toMatch(/made up/);
  });

  it('says a decision is backed only where a check it links passes, and the driver only while its cooling is fitted', () => {
    expect(words('S26e')).toMatch(/Backed by analysis/);
    expect(words('S26f')).toMatch(/Backed by analysis, and the driver reads so only while that cooling is fitted/);
  });

  it('never says the design is safe, certified or in stock, and uses no long dash', () => {
    for (const episode of episodeIds) {
      for (const step of script[episode]!.steps) {
        expect(step.narration, step.id).not.toMatch(/\u2014/);
        expect(step.narration, step.id).not.toMatch(/\bcertified\b|(?<!nothing says it )\bis in stock\b|\bin stock now\b/i);
      }
    }
  });
});

describe('which episodes to film', () => {
  it('films all four unless told otherwise', () => {
    expect(wantedEpisodes('')).toEqual(['design', 'prove', 'wire', 'make']);
  });

  it('films the ones named, in filming order whatever the order given', () => {
    expect(wantedEpisodes('wire,make')).toEqual(['wire', 'make']);
    expect(wantedEpisodes('make, wire')).toEqual(['wire', 'make']);
  });

  it('stops on a name that is not an episode', () => {
    expect(() => wantedEpisodes('wire,wiring')).toThrow(/no episode called wiring/);
  });
});
