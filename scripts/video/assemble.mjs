#!/usr/bin/env node
// Turns each episode's raw take, timeline and narration into an MP4 with captions, opening on a
// title card that is also its cover art (covers.mjs).
//   node scripts/video/assemble.mjs [--out video-out]
// A clip at <out>/inserts/<step id>.mp4 is played after that step, before the next.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderCard, thumbnailProblems } from './covers.mjs';

const flag = process.argv.indexOf('--out');
const out = resolve(flag > 0 ? process.argv[flag + 1] : 'video-out');
const script = JSON.parse(readFileSync(new URL('../../e2e/video/script.json', import.meta.url), 'utf8'));
// The episodes are script.json's keys, in order, apart from the clips filmed outside the browser: 1-design, 2-prove, 3-wire, 4-make.
const titles = Object.fromEntries(Object.keys(script).filter((key) => key !== 'inserts').map((episode, index) => [episode, `${index + 1}-${episode}`]));

const ffmpeg = (args, options = {}) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 26, ...options });
const seconds = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());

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

const stamp = (time) => {
  const ms = Math.round(time * 1000);
  const part = (value, width = 2) => String(value).padStart(width, '0');
  return `${part(Math.floor(ms / 3_600_000))}:${part(Math.floor(ms / 60_000) % 60)}:${part(Math.floor(ms / 1000) % 60)},${part(ms % 1000, 3)}`;
};

/** One caption a sentence, each given its share of the time the narration takes. */
function captions(text, start, length) {
  const sentences = text.match(/[^.?!]+[.?!]+/g)?.map((sentence) => sentence.trim()) ?? [text];
  const total = sentences.reduce((sum, sentence) => sum + sentence.length, 0);
  let at = start;
  return sentences.map((sentence) => {
    const cue = { start: at, end: at + (length * sentence.length) / total, text: sentence };
    at = cue.end;
    return cue;
  });
}

mkdirSync(join(out, 'work'), { recursive: true });
for (const [episode, name] of Object.entries(titles)) {
  const timelineFile = join(out, 'timeline', `${episode}.json`);
  const raw = join(out, 'raw', `${episode}.webm`);
  if (!existsSync(timelineFile) || !existsSync(raw)) {
    console.log(`${episode}: not recorded, skipped`);
    continue;
  }
  const { steps } = JSON.parse(readFileSync(timelineFile, 'utf8'));
  const zero = flashEnd(raw);

  // Each step becomes its own clip with its narration, so a clip can be slotted between.
  const clips = [];
  const cues = [];
  let elapsed = 0;
  const encode = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-c:a', 'aac', '-ar', '48000', '-ac', '2'];
  const add = (clip, step, narration) => {
    clips.push(clip);
    if (step) cues.push(...captions(step.narration, elapsed, seconds(narration)));
    elapsed += seconds(clip);
  };
  // The title card comes first, over the last frame of the step the script names for it.
  const { title, cover } = script[episode];
  const pictured = steps.findIndex((step) => step.id === cover.step);
  if (pictured < 0) throw new Error(`${episode}: step ${cover.step}, named for the title card, is not in the recording.`);
  const frame = join(out, 'work', `${episode}-frame.png`);
  const card = join(out, 'work', `${episode}-card.png`);
  ffmpeg(['-ss', (zero + (steps[pictured + 1]?.start ?? steps[pictured].end) - 0.3).toFixed(3), '-i', raw, '-frames:v', '1', frame]);
  await renderCard({ frame, number: Object.keys(titles).indexOf(episode) + 1, of: Object.keys(titles).length, title, line: cover.line, out: card });
  const opening = join(out, 'work', `${episode}-card.mp4`);
  ffmpeg(['-loop', '1', '-framerate', '25', '-i', card, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2.5', ...encode, opening]);
  add(opening);

  for (const [index, step] of steps.entries()) {
    const from = zero + (index === 0 ? Math.max(0, step.start) : step.start);
    const to = zero + (steps[index + 1]?.start ?? step.end);
    const narration = join(out, 'narration', `${step.id}.wav`);
    const clip = join(out, 'work', `${episode}-${step.id}.mp4`);
    ffmpeg(['-ss', from.toFixed(3), '-t', (to - from).toFixed(3), '-i', raw, '-i', narration,
      '-filter_complex', '[1:a]apad[a]', '-map', '0:v', '-map', '[a]', '-t', (to - from).toFixed(3), ...encode, clip]);
    add(clip, step, narration);

    const insert = join(out, 'inserts', `${step.id}.mp4`);
    if (existsSync(insert)) {
      const fitted = join(out, 'work', `${episode}-${step.id}-insert.mp4`);
      const words = script.inserts.steps.find(({ id }) => id === `${step.id}-insert`)?.narration;
      const voice = join(out, 'narration', `${step.id}-insert.wav`);
      const length = seconds(insert).toFixed(3);
      ffmpeg(['-i', insert, ...(existsSync(voice) ? ['-i', voice] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000']),
        '-filter_complex', '[0:v]scale=1440:900:force_original_aspect_ratio=decrease,pad=1440:900:(ow-iw)/2:(oh-ih)/2:color=0x263444[v];[1:a]apad[a]',
        '-map', '[v]', '-map', '[a]', '-t', length, ...encode, fitted]);
      add(fitted, existsSync(voice) && words ? { narration: words } : undefined, voice);
    }
  }

  const list = join(out, 'work', `${episode}.txt`);
  writeFileSync(list, clips.map((clip) => `file '${clip}'`).join('\n'));
  const srt = join(out, `${name}.srt`);
  writeFileSync(srt, cues.map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n'));
  const video = join(out, `${name}.mp4`);
  // The captions travel inside the file too, as a track the player can switch off.
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-i', srt, '-i', card, '-map', '0', '-map', '1', '-map', '2',
    '-c', 'copy', '-c:v:1', 'png', '-disposition:v:1', 'attached_pic', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng', '-movflags', '+faststart', video]);
  const problems = thumbnailProblems(video);
  if (problems.length) throw new Error(`${video} ${problems.join(', ')}.`);
  console.log(`${episode}: ${video} (${(seconds(video) / 60).toFixed(1)} min, ${steps.length} steps)`);
}
rmSync(join(out, 'work'), { recursive: true, force: true });
