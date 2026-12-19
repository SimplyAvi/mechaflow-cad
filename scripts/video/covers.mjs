#!/usr/bin/env node
// Each episode's thumbnail: a title card over a frame of the episode, which is both the video's
// opening frame and its MP4 cover art, so players and file browsers show a preview, never black.
//   node scripts/video/covers.mjs [--out video-out]   checks every assembled episode video there.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Whether a frame of 8-bit gray pixels would show as nothing: dark all over, or one flat shade. */
export function isBlankFrame(gray) {
  const mean = gray.reduce((sum, value) => sum + value, 0) / gray.length;
  const spread = Math.sqrt(gray.reduce((sum, value) => sum + (value - mean) ** 2, 0) / gray.length);
  return !gray.length || mean < 40 || spread < 8;
}

/** Whether ffprobe's streams of a file include a picture attached as its cover. */
export const hasCoverArt = (streams) => streams.some((stream) => stream.disposition?.attached_pic === 1);

const firstFrame = (file, stream) => execFileSync('ffmpeg',
  ['-v', 'error', '-i', file, '-map', stream, '-frames:v', '1', '-vf', 'scale=144:90', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 24 });

/** What is wrong with an episode video's thumbnail; empty when nothing is. */
export function thumbnailProblems(file) {
  const { streams } = JSON.parse(execFileSync('ffprobe',
    ['-v', 'error', '-show_entries', 'stream=codec_type:stream_disposition=attached_pic', '-of', 'json', file]).toString());
  const problems = [];
  if (isBlankFrame(firstFrame(file, '0:v:0'))) problems.push('opens on a black or blank frame');
  if (!hasCoverArt(streams)) problems.push('has no cover art');
  else if (isBlankFrame(firstFrame(file, '0:v:1'))) problems.push('has black or blank cover art');
  return problems;
}

const escaped = (text) => text.replace(/[&<>]/g, (mark) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[mark]));

/** Draws the title card: the frame, with the episode's number, name and one line over its foot. */
export async function renderCard({ frame, number, of, title, line, out }) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      body { margin: 0; width: 1440px; height: 900px; font-family: system-ui, sans-serif; color: #fff;
        background: #263444 url(data:image/png;base64,${readFileSync(frame).toString('base64')}) center / cover; }
      div { position: absolute; inset: auto 0 0 0; padding: 22px 56px 28px; background: rgb(38 52 68 / 95%); }
      p { margin: 0; font-size: 22px; letter-spacing: 0.02em; color: #c9d6e6; }
      h1 { margin: 2px 0; font-size: 60px; line-height: 1.1; font-weight: 700; }
      h2 { margin: 0; font-size: 28px; font-weight: 400; }
    </style><div><p>MechaFlow walkthrough · ${number} of ${of}</p><h1>${escaped(title)}</h1><h2>${escaped(line)}</h2></div>`);
    await page.screenshot({ path: out });
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flag = process.argv.indexOf('--out');
  const out = resolve(flag > 0 ? process.argv[flag + 1] : process.env.VIDEO_OUT ?? 'video-out');
  const videos = existsSync(out) ? readdirSync(out).filter((name) => /^\d+-.+\.mp4$/.test(name)).sort() : [];
  if (!videos.length) console.log(`No assembled episode videos in ${out}: no thumbnails to check.`);
  for (const video of videos) {
    const problems = thumbnailProblems(join(out, video));
    console.log(`${video}: ${problems.length ? problems.join(', ') : 'thumbnail and opening frame are good'}`);
    if (problems.length) process.exitCode = 1;
  }
}
