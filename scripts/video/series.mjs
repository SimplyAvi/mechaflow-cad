// Which videos make a series, and in what order. The order is the numbering: the first video is 01, the next 02, and a new
// one goes at the end of its series in e2e/video/series.json. Every file is named NN-slug (01-design.mp4, 04-hollow-links.mp4)
// and carries its number on its thumbnail and in its opening title, so the order to watch in is never a guess.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (name) => JSON.parse(readFileSync(new URL(`../../e2e/video/${name}`, import.meta.url), 'utf8'));

/** A video's number as it is written in file names and on screen: 04, never 4. */
export const twoDigits = (number) => String(number).padStart(2, '0');

/** NN-slug, the name of a video's files without their extension. */
export const videoName = (number, slug) => `${twoDigits(number)}-${slug}`;

/** The number and slug a file name says, or null if it is not named NN-slug. */
export function parseName(file) {
  const match = /^(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.[a-z0-9]+)+$/.exec(file);
  return match ? { number: Number(match[1]), slug: match[2] } : null;
}

/** The names of the series there are. */
export const seriesNames = () => Object.keys(read('series.json'));

/**
 * One series: its title and its videos in watching order, each with its number, file name, title and one-sentence summary.
 * `words` is what is said and shown for the video (its cover and steps), when this repository films it.
 */
export function loadSeries(name) {
  const all = read('series.json');
  const series = all[name];
  if (!series) throw new Error(`No series called ${name}. The series are ${Object.keys(all).join(', ')}.`);
  const words = { ...read('shorts.json'), ...read('script.json') };
  const total = series.videos.length;
  return {
    name,
    title: series.title,
    total,
    videos: series.videos.map((video, index) => ({
      ...video,
      number: index + 1,
      total,
      name: videoName(index + 1, video.slug),
      words: words[video.slug],
    })),
  };
}

/** The series a slug belongs to. */
export function seriesOf(slug) {
  const found = seriesNames().map(loadSeries).find((series) => series.videos.some((video) => video.slug === slug));
  if (!found) throw new Error(`${slug} is in no series. Add it to e2e/video/series.json.`);
  return found;
}

/** Where a series' finished videos go: a folder of its own under the output folder, named after the series. */
export const seriesFolder = (out, series) => join(out, series.name);
