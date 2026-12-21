#!/usr/bin/env node
// ORDER.md: the index of a series, so the order to watch the videos in is written down next to them.
//   node scripts/video/order.mjs --series arm [--out video-out]           writes <out>/ORDER.md
//   node scripts/video/order.mjs --series arm [--out video-out] --check   fails if a file is misnamed or ORDER.md is stale
// It lists every video of the series, in number order, with its title and a one-sentence summary, and whether its file
// is in the folder. The assembly runs it after each video, so nobody keeps the list by hand.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSeries, parseName } from './series.mjs';

const minutes = (total) => `${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`;

/**
 * The text of ORDER.md. `lengths` maps a video's file name (NN-slug) to its running time in seconds for the videos in the folder.
 */
export function orderMarkdown(series, lengths = {}) {
  const rows = series.videos.map((video) => {
    const here = video.name in lengths;
    const title = here ? `[${video.title}](${video.name}.mp4)` : video.title;
    return `| ${String(video.number).padStart(2, '0')} | ${title} | ${video.summary} | ${here ? minutes(lengths[video.name]) : 'not in this folder'} |`;
  });
  return [
    `# Watch in this order: ${series.title}`,
    '',
    `${series.total} videos. Each file starts with its number, and its number is on its thumbnail and in its opening title, so 01 comes first.`,
    '',
    '| Watch | Video | What it shows | Time |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '<!-- Written by scripts/video/order.mjs. To add a video, add it to the end of its series in e2e/video/series.json. -->',
    '',
  ].join('\n');
}

/** What is wrong with the video files in a folder for this series: misnamed, numbered wrongly, or not in the series. */
export function namingProblems(series, files) {
  const problems = [];
  for (const file of files.filter((name) => /\.(mp4|srt|png)$/.test(name))) {
    const parsed = parseName(file);
    if (!parsed) {
      problems.push(`${file} does not start with a two-digit number (NN-name).`);
      continue;
    }
    const video = series.videos.find(({ slug }) => slug === parsed.slug);
    if (!video) problems.push(`${file} is not a video of the ${series.name} series.`);
    else if (video.number !== parsed.number) problems.push(`${file} should be ${video.name}${file.slice(file.indexOf('.'))}: it is video ${video.number} of ${series.total}.`);
  }
  return problems;
}

const seconds = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());

/** The running times of the series' videos that are in a folder, by file name without extension. */
export function lengthsIn(series, folder) {
  return Object.fromEntries(series.videos.filter(({ name }) => existsSync(join(folder, `${name}.mp4`))).map(({ name }) => [name, seconds(join(folder, `${name}.mp4`))]));
}

/** Writes ORDER.md for a series into a folder. */
export function writeOrder(series, folder) {
  const text = orderMarkdown(series, lengthsIn(series, folder));
  writeFileSync(join(folder, 'ORDER.md'), text);
  return text;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name, fallback) => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : fallback;
  };
  const folder = resolve(option('--out', process.env.VIDEO_OUT ?? 'video-out'));
  const name = option('--series');
  if (!name) {
    console.error('usage: node scripts/video/order.mjs --series <name> [--out video-out] [--check]');
    process.exit(2);
  }
  const series = loadSeries(name);
  if (process.argv.includes('--check')) {
    const present = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.mp4') && series.videos.some((video) => file.includes(video.slug))) : [];
    if (!present.length) {
      console.log(`${folder}: no ${series.name} videos to check`);
      process.exit(0);
    }
    const problems = namingProblems(series, readdirSync(folder));
    const expected = orderMarkdown(series, lengthsIn(series, folder));
    const current = existsSync(join(folder, 'ORDER.md')) ? readFileSync(join(folder, 'ORDER.md'), 'utf8') : '';
    if (current !== expected) problems.push('ORDER.md is missing or out of date: run node scripts/video/order.mjs without --check.');
    for (const problem of problems) console.error(problem);
    console.log(problems.length ? `${folder}: ${problems.length} problem(s)` : `${folder}: names and ORDER.md are right`);
    process.exitCode = problems.length ? 1 : 0;
  } else {
    process.stdout.write(writeOrder(series, folder));
  }
}
