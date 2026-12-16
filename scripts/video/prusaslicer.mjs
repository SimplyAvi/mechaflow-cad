#!/usr/bin/env node
// Films the exported 3MF open in PrusaSlicer, then the layers the app's own slice made,
// as the clip that follows step S11. macOS only, and it needs a screen you allow it to use: it opens
// PrusaSlicer's windows, captures those windows alone, and closes what it opened.
//   node scripts/video/prusaslicer.mjs [--out video-out]
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const flag = process.argv.indexOf('--out');
const out = resolve(flag > 0 ? process.argv[flag + 1] : 'video-out');
const slicer = process.env.MECHAFLOW_PRUSASLICER || '/Applications/PrusaSlicer.app/Contents/MacOS/PrusaSlicer';
const model = join(out, 'exports', 'base-plate.3mf');
const narration = join(out, 'narration', 'S11-insert.wav');
for (const file of [slicer, model, narration]) {
  if (!existsSync(file)) throw new Error(`Missing ${file}. Record the walkthrough and narration first.`);
}

const work = join(out, 'prusaslicer');
mkdirSync(work, { recursive: true });
mkdirSync(join(out, 'inserts'), { recursive: true });

/** The largest ordinary window the process has on screen, or nothing yet. */
const windowOf = (pid) => execFileSync('osascript', ['-l', 'JavaScript', '-e', `
  ObjC.import('CoreGraphics');
  ObjC.bindFunction('CFMakeCollectable', ['id', ['void *']]);
  const windows = ObjC.deepUnwrap($.CFMakeCollectable($.CGWindowListCopyWindowInfo(1, 0)));
  const mine = windows.filter((w) => w.kCGWindowOwnerPID === ${pid} && w.kCGWindowLayer === 0 && w.kCGWindowBounds.Height > 300);
  mine.sort((a, b) => b.kCGWindowBounds.Width * b.kCGWindowBounds.Height - a.kCGWindowBounds.Width * a.kCGWindowBounds.Height);
  mine.length ? String(mine[0].kCGWindowNumber) : '';
`]).toString().trim();

/** Opens PrusaSlicer, waits for its window to settle, takes one picture, closes it. */
async function picture(args, file) {
  const child = spawn(slicer, args, { stdio: 'ignore' });
  console.log(`started PrusaSlicer, pid ${child.pid}`);
  try {
    let id = '';
    for (let tries = 0; !id && tries < 60; tries++) {
      await wait(1000);
      id = windowOf(child.pid);
    }
    if (!id) throw new Error('PrusaSlicer opened no window.');
    await wait(12_000);
    execFileSync('screencapture', ['-o', '-x', `-l${windowOf(child.pid)}`, file]);
  } finally {
    child.kill();
    await new Promise((done) => (child.exitCode === null && child.signalCode === null ? child.once('exit', done) : done()));
    console.log(`closed PrusaSlicer, pid ${child.pid}`);
  }
}

// The G-code behind the figures the recording shows: the newest one the app's service made.
const runs = join(out, 'api-artifacts', 'slicer');
const gcode = readdirSync(runs).map((run) => join(runs, run, 'Base plate.gcode')).filter(existsSync)
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!gcode) throw new Error(`No slice of the base plate under ${runs}. Record the walkthrough first.`);

const opened = join(work, 'opened.png');
const layers = join(work, 'layers.png');
await picture([model], opened);
await picture(['--gcodeviewer', gcode], layers);

const length = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', narration]).toString()) + 1;
const half = (length / 2).toFixed(3);
// A wide window is trimmed at its empty side, keeping the side panel that says what is shown.
const fit = (aspect, x) => `crop='min(iw,ih*${aspect})':ih:${x}:0,scale=1440:900:force_original_aspect_ratio=decrease,pad=1440:900:(ow-iw)/2:(oh-ih)/2:color=0x263444,setsar=1,fps=25,format=yuv420p`;
const insert = join(out, 'inserts', 'S11.mp4');
rmSync(insert, { force: true });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-t', half, '-i', opened, '-loop', '1', '-t', half, '-i', layers,
  '-filter_complex', `[0:v]${fit(2, 'iw-ow')}[a];[1:v]${fit(1.86, '0')}[b];[a][b]concat=n=2:v=1[v]`, '-map', '[v]', '-c:v', 'libx264', '-crf', '18', insert]);
console.log(`${insert} (${length.toFixed(1)} s)`);
