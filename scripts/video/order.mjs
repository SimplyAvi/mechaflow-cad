#!/usr/bin/env node
// ORDER.md: the index of every series in a folder, so the order to watch the videos in is written down next to them.
//   node scripts/video/order.mjs [--out video-out]           writes <out>/ORDER.md
//   node scripts/video/order.mjs [--out video-out] --check   fails if a file is misnamed or ORDER.md is stale
// It has a section for each series, listing every video of it, in number order, with its title and a one-sentence summary,
// and whether its file is in the folder. The assembly runs it after each video, so nobody keeps the list by hand.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSeries, parseName, seriesNames } from './series.mjs';

const minutes = (total) => `${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`;

/** Every series, in the order of series.json. */
export const allSeries = () => seriesNames().map(loadSeries);

/**
 * The text of ORDER.md for these series. `lengths` maps a video's file name (NN-slug) to its running time in seconds for the
 * videos in the folder.
 */
export function orderMarkdown(seriesList, lengths = {}) {
  const section = (series) => [
    `## ${series.title}`,
    '',
    `${series.total} videos.`,
    '',
    '| Watch | Video | What it shows | Time |',
    '| --- | --- | --- | --- |',
    ...series.videos.map((video) => {
      const here = video.name in lengths;
      const title = here ? `[${video.title}](${video.name}.mp4)` : video.title;
      return `| ${String(video.number).padStart(2, '0')} | ${title} | ${video.summary} | ${here ? minutes(lengths[video.name]) : 'not in this folder'} |`;
    }),
    '',
  ];
  return [
    '# Watch in this order',
    '',
    'Each series is watched on its own, from its 01. Each file starts with its number, and its number is on its thumbnail and in its opening title.',
    '',
    ...seriesList.flatMap(section),
    '<!-- Written by scripts/video/order.mjs. To add a video, add it to the end of its series in e2e/video/series.json. -->',
    '',
  ].join('\n');
}

/** What is wrong with the video files in a folder: misnamed, numbered wrongly for their series, or in no series. */
export function namingProblems(seriesList, files) {
  const problems = [];
  for (const file of files.filter((name) => /\.(mp4|srt|png)$/.test(name))) {
    const parsed = parseName(file);
    if (!parsed) {
      problems.push(`${file} does not start with a two-digit number (NN-name).`);
      continue;
    }
    const series = seriesList.find(({ videos }) => videos.some(({ slug }) => slug === parsed.slug));
    const video = series?.videos.find(({ slug }) => slug === parsed.slug);
    if (!video) problems.push(`${file} is not a video of any series.`);
    else if (video.number !== parsed.number) problems.push(`${file} should be ${video.name}${file.slice(file.indexOf('.'))}: it is video ${video.number} of ${series.total} of the ${series.name} series.`);
  }
  return problems;
}

const seconds = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());

/** The running times of the videos of these series that are in a folder, by file name without extension. */
export function lengthsIn(seriesList, folder) {
  return Object.fromEntries(seriesList.flatMap(({ videos }) => videos)
    .filter(({ name }) => existsSync(join(folder, `${name}.mp4`)))
    .map(({ name }) => [name, seconds(join(folder, `${name}.mp4`))]));
}

/** Writes ORDER.md for every series into a folder. */
export function writeOrder(folder) {
  const seriesList = allSeries();
  const text = orderMarkdown(seriesList, lengthsIn(seriesList, folder));
  writeFileSync(join(folder, 'ORDER.md'), text);
  return text;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf('--out');
  const folder = resolve(at > 0 ? process.argv[at + 1] : process.env.VIDEO_OUT ?? 'video-out');
  const seriesList = allSeries();
  if (process.argv.includes('--check')) {
    const files = existsSync(folder) ? readdirSync(folder) : [];
    if (!files.some((file) => file.endsWith('.mp4'))) {
      console.log(`${folder}: no videos to check`);
      process.exit(0);
    }
    const problems = namingProblems(seriesList, files);
    const expected = orderMarkdown(seriesList, lengthsIn(seriesList, folder));
    const current = existsSync(join(folder, 'ORDER.md')) ? readFileSync(join(folder, 'ORDER.md'), 'utf8') : '';
    if (current !== expected) problems.push('ORDER.md is missing or out of date: run node scripts/video/order.mjs without --check.');
    for (const problem of problems) console.error(problem);
    console.log(problems.length ? `${folder}: ${problems.length} problem(s)` : `${folder}: names and ORDER.md are right`);
    process.exitCode = problems.length ? 1 : 0;
  } else {
    process.stdout.write(writeOrder(folder));
  }
}
