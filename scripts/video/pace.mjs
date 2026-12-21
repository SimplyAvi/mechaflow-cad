#!/usr/bin/env node
// How long a step stays on screen, and how much silence a finished video has.
//   node scripts/video/pace.mjs check <video.mp4>... [--max 1]   lists every silence over --max seconds and fails if there is one.
//
// A video should not sit silent: every stretch of picture either has words over it or is cut short. The assembly
// uses `planStep` to decide where a step's picture ends, and `check` proves the result.
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** How long after the last word the picture stays, so the sentence is not cut off by the next scene. */
export const TAIL = 0.45;
/** The shortest a step's picture is held, however short its words. */
export const SHORTEST = 1.2;
/** How long after the last thing moved on screen the result is held, when the words have already ended. */
export const SETTLE = 0.35;
/** A silence longer than this is dead air. Between sentences a person rests about a third of a second. */
export const LONGEST_SILENCE = 1.0;

/**
 * Where a step's picture ends.
 *
 * `video` is how long its picture runs, `speech` how long its words take and `activeEnd` when the screen last
 * changed. The picture is kept until the words end plus a short tail, or until the screen last changed plus a
 * moment to see the result, whichever is later, and never past the end of what was filmed. Anything after that is
 * the screen sitting still with nothing said, and is cut. If the picture ran out before the words did, the
 * last frame is held for the difference (`freeze`).
 */
export function planStep({ video, speech, activeEnd }) {
  const wanted = Math.max(speech + TAIL, Math.min(activeEnd + SETTLE, video), SHORTEST);
  const length = Math.min(video, wanted);
  const needed = Math.max(speech + TAIL, SHORTEST);
  return { length: Math.max(length, Math.min(video, needed)), freeze: Math.max(0, needed - video) };
}

/** Silences in ffmpeg's silencedetect log: [{start, end}] in seconds. A silence still open at the end runs to `total`. */
export function silencesIn(log, total) {
  const found = [];
  let open = null;
  for (const line of log.split('\n')) {
    const start = /silence_start: (-?[\d.]+)/.exec(line);
    const end = /silence_end: (-?[\d.]+)/.exec(line);
    if (start) open = Math.max(0, Number(start[1]));
    else if (end && open !== null) {
      found.push({ start: open, end: Number(end[1]) });
      open = null;
    }
  }
  if (open !== null) found.push({ start: open, end: total });
  return found;
}

/** Stretches where the picture does not change, in freezedetect's log: [{start, end}] in seconds. */
export function frozenIn(log, total) {
  const found = [];
  let open = null;
  for (const line of log.split('\n')) {
    const start = /freeze_start: (-?[\d.]+)/.exec(line);
    const end = /freeze_end: (-?[\d.]+)/.exec(line);
    if (start) open = Math.max(0, Number(start[1]));
    else if (end && open !== null) {
      found.push({ start: open, end: Number(end[1]) });
      open = null;
    }
  }
  if (open !== null) found.push({ start: open, end: total });
  return found;
}

/** When the screen last changed in a clip of `total` seconds whose still stretches are `frozen`. */
export function lastChange(frozen, total) {
  const last = frozen.at(-1);
  return last && last.end >= total - 0.05 ? last.start : total;
}

// ffmpeg prints what its analysis filters find on stderr.
const analyse = (args) => {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { maxBuffer: 1 << 26 });
  if (result.status !== 0) throw new Error(`ffmpeg ${args.join(' ')} failed: ${result.stderr.toString()}`);
  return result.stderr.toString();
};

export const seconds = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());

/** The silences of a file's sound, quieter than `noise` dB for at least `least` seconds. */
export const silences = (file, { noise = -40, least = 0.3 } = {}) =>
  silencesIn(analyse(['-i', file, '-vn', '-af', `silencedetect=noise=${noise}dB:d=${least}`, '-f', 'null', '-']), seconds(file));

/** The stretches of a file's picture that do not change for at least `least` seconds. */
export const frozen = (file, { least = 0.5 } = {}) =>
  frozenIn(analyse(['-i', file, '-an', '-vf', `freezedetect=n=-50dB:d=${least}`, '-f', 'null', '-']), seconds(file));

/** What a finished video's silences come to: its length, its longest silence, and every one over `over` seconds. */
export function silenceReport(file, over = LONGEST_SILENCE) {
  const total = seconds(file);
  const all = silences(file);
  const still = frozen(file);
  const long = all.filter(({ start, end }) => end - start > over).map(({ start, end }) => ({
    start, end, seconds: end - start,
    // Whether the picture was also standing still; a silence over moving picture is a step the words do not keep up with.
    screenStill: still.some((stretch) => stretch.start <= start + 0.2 && stretch.end >= end - 0.2),
  }));
  return { file, total, longest: all.reduce((most, { start, end }) => Math.max(most, end - start), 0), long };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  const flag = rest.indexOf('--max');
  const max = flag >= 0 ? Number(rest.splice(flag, 2)[1]) : LONGEST_SILENCE;
  if (command !== 'check' || !rest.length) {
    console.error('usage: node scripts/video/pace.mjs check <video.mp4>... [--max 1]');
    process.exit(2);
  }
  for (const file of rest) {
    const { total, longest, long } = silenceReport(file, max);
    console.log(`${file}: ${total.toFixed(1)} s, longest silence ${longest.toFixed(2)} s${long.length ? `, ${long.length} over ${max} s` : ''}`);
    for (const stretch of long) {
      console.log(`  ${stretch.start.toFixed(1)} s to ${stretch.end.toFixed(1)} s: ${stretch.seconds.toFixed(1)} s of nothing said${stretch.screenStill ? ' over a still screen' : ' while the screen moves'}`);
    }
    if (long.length) process.exitCode = 1;
  }
}
