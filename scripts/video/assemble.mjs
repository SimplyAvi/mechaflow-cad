#!/usr/bin/env node
// Turns each video's raw take, timeline and narration into <out>/<series>/NN-name.mp4 with captions and a thumbnail, and keeps
// that folder's ORDER.md.
//   node scripts/video/assemble.mjs [--series walkthrough] [--only design,prove] [--out video-out]
//
// The video opens on a title card with its two-digit number, the card is read aloud ("Video 4 of 5, ..."), and the
// card is also the file's cover art and NN-name.png. Each step then keeps its picture for as long as its words and a
// short tail, and no longer (pace.mjs), with the words laid over it sentence by sentence. A clip at
// <out>/inserts/<step id>.mp4 is played after that step, before the next.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cues as captionsFor, srt } from './captions.mjs';
import { renderCard, thumbnailProblems } from './covers.mjs';
import { writeOrder } from './order.mjs';
import { frozen, lastChange, planStep, seconds, silenceReport, LONGEST_SILENCE } from './pace.mjs';
import { loadSeries, seriesFolder } from './series.mjs';

const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const out = resolve(option('--out', process.env.VIDEO_OUT ?? 'video-out'));
const series = loadSeries(option('--series', 'walkthrough'));
const only = option('--only')?.split(',');
const finished = seriesFolder(out, series);
const inserts = JSON.parse(readFileSync(new URL('../../e2e/video/script.json', import.meta.url), 'utf8')).inserts;

const ffmpeg = (args, options = {}) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 26, ...options });
const encode = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-c:a', 'aac', '-ar', '48000', '-ac', '2'];

/** When the magenta sync flash ends in the raw take, in seconds. */
function flashEnd(file) {
  // One averaged pixel per frame of the first half minute, at a fixed 25 frames a second.
  const pixels = ffmpeg(['-t', '30', '-i', file, '-vf', 'fps=25,scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  let seen = false;
  for (let frame = 0; frame * 3 + 2 < pixels.length; frame++) {
    const [r, g, b] = pixels.subarray(frame * 3, frame * 3 + 3);
    const magenta = r > 200 && g < 70 && b > 200;
    if (magenta) seen = true;
    else if (seen) return frame / 25;
  }
  throw new Error(`No sync flash in ${file}.`);
}

async function assemble(video) {
  const { slug, number, total, name, words } = video;
  const timelineFile = join(out, 'timeline', `${slug}.json`);
  const raw = join(out, 'raw', `${slug}.webm`);
  if (!existsSync(timelineFile) || !existsSync(raw)) {
    console.log(`${name}: not recorded, skipped`);
    return;
  }
  const { steps } = JSON.parse(readFileSync(timelineFile, 'utf8'));
  const work = join(out, 'work', slug);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const zero = flashEnd(raw);
  const clips = [];
  const cues = [];
  let elapsed = 0;
  const add = (clip, narrationFile, text) => {
    clips.push(clip);
    if (text) cues.push(...captionsFor(text, elapsed, seconds(narrationFile), narrationFile.replace(/\.wav$/, '.json')));
    elapsed += seconds(clip);
  };

  // The title card comes first, over the last frame of the step the script names for it, with its number read aloud.
  const { cover } = words;
  const pictured = steps.findIndex((step) => step.id === cover.step);
  if (pictured < 0) throw new Error(`${name}: step ${cover.step}, named for the title card, is not in the recording.`);
  const frame = join(work, 'frame.png');
  const card = join(work, 'card.png');
  ffmpeg(['-ss', (zero + (steps[pictured + 1]?.start ?? steps[pictured].end) - 0.3).toFixed(3), '-i', raw, '-frames:v', '1', frame]);
  await renderCard({ frame, number, of: total, series: series.title, title: video.title, line: cover.line, out: card });
  const introFile = join(out, 'narration', `${slug}.intro.wav`);
  if (!existsSync(introFile)) throw new Error(`No spoken title for ${name}. Run scripts/video/narrate.py first.`);
  const introText = `Video ${number} of ${total}. ${video.title}.`;
  const opening = join(work, 'card.mp4');
  const cardLength = Math.max(2, seconds(introFile) + 0.5);
  ffmpeg(['-loop', '1', '-framerate', '25', '-i', card, '-i', introFile, '-filter_complex', '[1:a]apad[a]', '-map', '0:v', '-map', '[a]', '-t', cardLength.toFixed(3), ...encode, opening]);
  add(opening, introFile, introText);

  for (const [index, step] of steps.entries()) {
    const from = zero + (index === 0 ? Math.max(0, step.start) : step.start);
    const to = zero + (steps[index + 1]?.start ?? step.end);
    // The stretches of this step left once the work cut out of it is taken away.
    // A stretch of a fifth of a second or less beside a cut is only the screen as it was just before the work cut out began, and kept it flashes that screen.
    const sliver = 0.2;
    const kept = [];
    let at = from;
    for (const [a, b] of (step.cuts ?? []).map(([a, b]) => [zero + a, zero + b])) {
      if (a - at > sliver) kept.push([at, a]);
      at = Math.max(at, b);
    }
    if (to - at > sliver) kept.push([at, to]);
    const pieces = kept.map(([a, b], piece) => {
      const file = join(work, `${step.id}-${piece}.mp4`);
      ffmpeg(['-ss', a.toFixed(3), '-t', (b - a).toFixed(3), '-i', raw, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', file]);
      return file;
    });
    const list = join(work, `${step.id}.txt`);
    writeFileSync(list, pieces.map((piece) => `file '${piece}'`).join('\n'));
    const silent = join(work, `${step.id}-silent.mp4`);
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);

    // Keep the picture while the words last and a moment after, and not while a still screen sits with nothing said.
    const narration = join(out, 'narration', `${step.id}.wav`);
    const length = seconds(silent);
    const plan = planStep({ video: length, speech: seconds(narration), activeEnd: lastChange(frozen(silent), length) });
    const clip = join(work, `${step.id}.mp4`);
    const held = plan.length + plan.freeze;
    ffmpeg(['-i', silent, '-i', narration,
      '-filter_complex', `[0:v]tpad=stop_mode=clone:stop_duration=${plan.freeze.toFixed(3)}[v];[1:a]apad[a]`,
      '-map', '[v]', '-map', '[a]', '-t', held.toFixed(3), ...encode, clip]);
    add(clip, narration, step.narration);

    const insert = join(out, 'inserts', `${step.id}.mp4`);
    if (existsSync(insert)) {
      const fitted = join(work, `${step.id}-insert.mp4`);
      const spoken = inserts.steps.find(({ id }) => id === `${step.id}-insert`)?.narration;
      const voice = join(out, 'narration', `${step.id}-insert.wav`);
      ffmpeg(['-i', insert, ...(existsSync(voice) ? ['-i', voice] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000']),
        '-filter_complex', '[0:v]scale=1440:900:force_original_aspect_ratio=decrease,pad=1440:900:(ow-iw)/2:(oh-ih)/2:color=0x263444[v];[1:a]apad[a]',
        '-map', '[v]', '-map', '[a]', '-t', seconds(insert).toFixed(3), ...encode, fitted]);
      add(fitted, voice, existsSync(voice) ? spoken : undefined);
    }
  }

  const list = join(work, 'all.txt');
  writeFileSync(list, clips.map((clip) => `file '${clip}'`).join('\n'));
  const captionFile = join(finished, `${name}.srt`);
  writeFileSync(captionFile, srt(cues));
  const file = join(finished, `${name}.mp4`);
  // The captions travel inside the file too, as a track the player can switch off.
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-i', captionFile, '-i', card, '-map', '0', '-map', '1', '-map', '2',
    '-c', 'copy', '-c:v:1', 'png', '-disposition:v:1', 'attached_pic', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng',
    '-metadata', `title=${String(number).padStart(2, '0')} ${video.title}`, '-metadata', `track=${number}/${total}`, '-metadata', `album=${series.title}`,
    '-movflags', '+faststart', file]);
  writeFileSync(join(finished, `${name}.png`), readFileSync(card));
  const problems = thumbnailProblems(file);
  if (problems.length) throw new Error(`${file} ${problems.join(', ')}.`);
  const { longest } = silenceReport(file);
  console.log(`${name}: ${file} (${(seconds(file) / 60).toFixed(1)} min, ${steps.length} steps, longest silence ${longest.toFixed(2)} s${longest > LONGEST_SILENCE ? ', over the limit: say something over it or cut it' : ''})`);
}

mkdirSync(finished, { recursive: true });
for (const video of series.videos) {
  if (only && !only.includes(video.slug)) continue;
  if (!video.words) {
    console.log(`${video.name}: its words are not in this repository, skipped`);
    continue;
  }
  await assemble(video);
}
rmSync(join(out, 'work'), { recursive: true, force: true });
writeOrder(series, finished);
console.log(`${join(finished, 'ORDER.md')} written`);
