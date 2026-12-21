#!/usr/bin/env node
// Films the app's own slice of the base plate in PrusaSlicer's G-code viewer, as the clip
// that follows step S11: the part building up layer by layer, the legend's time and
// filament close up, then the part from several sides.
//
// macOS only. It needs permission to record the screen and to control the computer
// (Accessibility), for the terminal it runs in. It opens one viewer window, posts key
// presses to that process alone (your pointer and keyboard stay yours), captures that
// window alone, and closes it. The viewer runs on a settings folder of its own, so your
// presets are not changed. PrusaSlicer 2.9.8 still looks up a Prusa Account sign-in in the
// login keychain even in the viewer; this script does not read that keychain.
//   node scripts/video/prusaslicer.mjs [--out video-out]
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { seedViewerWorkflows } from './viewer-workflows.mjs';

const flag = process.argv.indexOf('--out');
const out = resolve(flag > 0 ? process.argv[flag + 1] : 'video-out');
const slicer = process.env.MECHAFLOW_PRUSASLICER || '/Applications/PrusaSlicer.app/Contents/MacOS/PrusaSlicer';
const narration = join(out, 'narration', 'S11-insert.wav');
for (const file of [slicer, narration]) {
  if (!existsSync(file)) throw new Error(`Missing ${file}. Record the walkthrough and narration first.`);
}

// The G-code behind the figures the recording shows: the newest one the app's service made.
const runs = join(out, 'api-artifacts', 'slicer');
const gcode = readdirSync(runs).map((run) => join(runs, run, 'Base plate.gcode')).filter(existsSync)
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!gcode) throw new Error(`No slice of the base plate under ${runs}. Record the walkthrough first.`);
const layers = readFileSync(gcode, 'utf8').split('\n;LAYER_CHANGE').length - 1;
if (layers < 2) throw new Error(`${gcode} states no layers.`);

// The settings folder is kept so a later run reuses the window position.
const work = join(out, 'prusaslicer');
rmSync(join(work, 'frames'), { recursive: true, force: true });
const frames = join(work, 'frames');
mkdirSync(frames, { recursive: true });
const config = join(work, 'config');
mkdirSync(config, { recursive: true });
mkdirSync(join(out, 'inserts'), { recursive: true });

const version = /PrusaSlicer-(\d+\.\d+\.\d+)/.exec(execFileSync(slicer, ['--help']).toString())?.[1] ?? '2.9.0';
// The viewer opens no window without the main program's settings and a printer beside its own.
const printer = 'Generic 220 mm preview';
mkdirSync(join(config, 'printer'), { recursive: true });
writeFileSync(join(config, 'printer', `${printer}.ini`), [
  'printer_technology = FFF', 'bed_shape = 0x0,220x0,220x220,0x220', 'max_print_height = 250', 'nozzle_diameter = 0.4', '',
].join('\n'));
writeFileSync(join(config, 'PrusaSlicer.ini'), [
  `version = ${version}`, 'show_login_button = 0', 'notify_release = none', 'preset_update = 0', 'show_hints = 0',
  'show_splash_screen = 0', 'single_instance = 0', 'downloader_url_registered = 0',
  '', '[presets]', `printer = ${printer}`, 'print = - default -', 'filament = - default -', '',
].join('\n'));
writeFileSync(join(config, 'PrusaSlicerGcodeViewer.ini'), [
  `version = ${version}`, 'show_hints = 0', 'show_splash_screen = 0', 'show_estimated_times_in_dbl_slider = 1',
  'use_retina_opengl = 1', 'restore_win_position = 1', 'window_mainframe = 80; 60; 1280; 800; 0', '',
].join('\n'));
seedViewerWorkflows(config, slicer);

const script = (source) => execFileSync('osascript', ['-l', 'JavaScript', '-e', source]).toString().trim();

/** The ordinary windows the process has on screen. */
const windowsOf = (pid) => JSON.parse(script(`
  ObjC.import('CoreGraphics');
  ObjC.bindFunction('CFMakeCollectable', ['id', ['void *']]);
  const windows = ObjC.deepUnwrap($.CFMakeCollectable($.CGWindowListCopyWindowInfo(1, 0)));
  JSON.stringify(windows.filter((w) => w.kCGWindowOwnerPID === ${pid} && w.kCGWindowLayer === 0
    && w.kCGWindowBounds.Width > 200 && w.kCGWindowBounds.Height > 100).map((w) => ({ id: String(w.kCGWindowNumber), title: w.kCGWindowName || '' })));
`));

// macOS virtual key codes for the viewer's shortcuts (its Help menu lists them).
const KEY = { up: 126, down: 125, zoomIn: 34, iso: 29, top: 18, front: 20, right: 22 };

/** Presses a key in that one process, without touching anyone else's keyboard focus. */
const press = (pid, key, times = 1) => script(`
  ObjC.import('CoreGraphics');
  for (let i = 0; i < ${times}; i++) {
    for (const down of [true, false]) { $.CGEventPostToPid(${pid}, $.CGEventCreateKeyboardEvent($(), ${key}, down)); delay(0.02); }
    delay(0.03);
  }
`);

const running = `ObjC.import('AppKit'); $.NSRunningApplication.runningApplicationWithProcessIdentifier`;
const activate = (pid) => script(`${running}(${pid}).activateWithOptions(2);`);

const reopen = fileURLToPath(new URL('./answer-reopen.swift', import.meta.url));
const isViewer = (window) => window.title.includes('G-code Viewer');

/** Asked to quit, not stopped: macOS treats a forced stop as a crash and says so next time. */
async function quit(child) {
  const gone = new Promise((done) => (child.exitCode === null && child.signalCode === null ? child.once('exit', done) : done()));
  if (child.exitCode === null && child.signalCode === null) script(`${running}(${child.pid}).terminate;`);
  if (await Promise.race([gone.then(() => false), wait(20_000, true, { ref: false })])) {
    console.log('The viewer did not quit when asked, so it was stopped.');
    child.kill();
    await gone;
  }
  console.log(`closed PrusaSlicer's viewer, pid ${child.pid}`);
}

/** Starts the viewer and waits for its own window; undefined if none came. */
async function open() {
  const child = spawn(slicer, ['--datadir', config, '--gcodeviewer', gcode], { stdio: 'ignore' });
  console.log(`started PrusaSlicer's viewer, pid ${child.pid}`);
  for (let tries = 0; tries < 30; tries++) {
    const windows = windowsOf(child.pid);
    if (windows.some(isViewer)) return child;
    // After a program was stopped by force, macOS first asks whether to reopen its windows.
    if (tries > 3 && windows.length === 1 && !windows[0].title) execFileSync('swift', [reopen, String(child.pid)]);
    await wait(1000);
  }
  await quit(child);
  return undefined;
}

const child = await open() ?? await open();
if (!child) throw new Error('PrusaSlicer opened no viewer window, twice.');
const build = [];
const views = [];
try {
  await wait(8000);
  const windows = windowsOf(child.pid);
  // A second window is a dialog: a wizard, a sign-in, a notice. None belongs in the clip.
  if (windows.length !== 1 || !isViewer(windows[0])) {
    // Kept so that whatever is in the way can be seen.
    for (const [i, window] of windows.entries()) execFileSync('screencapture', ['-o', '-x', `-l${window.id}`, join(work, `unexpected-${i}.png`)]);
    throw new Error(`Expected only the viewer's window, found: ${windows.map((window) => window.title || 'untitled').join(', ') || 'none'}.`);
  }
  const shoot = async (name) => {
    await wait(300);
    const file = join(frames, `${name}.png`);
    execFileSync('screencapture', ['-o', '-x', `-l${windows[0].id}`, file]);
    return file;
  };
  activate(child.pid);
  await wait(1000);
  press(child.pid, KEY.zoomIn, 3);
  // Down to the first layer, then a picture at every layer on the way back up.
  press(child.pid, KEY.down, layers - 1);
  for (let layer = 1; layer <= layers; layer++) {
    build.push(await shoot(`layer-${String(layer).padStart(3, '0')}`));
    if (layer < layers) press(child.pid, KEY.up);
  }
  for (const view of ['iso', 'front', 'right', 'top', 'iso']) {
    press(child.pid, KEY[view]);
    views.push(await shoot(`view-${views.length}-${view}`));
  }
} finally {
  await quit(child);
}
if (new Set(build.map((file) => readFileSync(file).toString('base64'))).size < layers / 2) {
  throw new Error('The layer slider did not move. Is this terminal allowed under Accessibility?');
}

// Sized to the words: the layers while they are described, the legend while it is, then the views.
const length = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', narration]).toString()) + 1.5;
const [building, reading, turning] = [0.42, 0.33, 0.25].map((share) => share * length);
const frame = 'scale=1440:900:flags=lanczos,setsar=1,fps=25,format=yuv420p';
const still = (file, seconds) => ['-loop', '1', '-framerate', '25', '-t', seconds.toFixed(3), '-i', file];
const dissolve = 0.4;
const each = (turning + dissolve * (views.length - 1)) / views.length;
const insert = join(out, 'inserts', 'S11.mp4');
const hold = 1;

const inputs = [
  '-framerate', (layers / (building - hold)).toFixed(4), '-i', join(frames, 'layer-%03d.png'),
  ...still(build.at(-1), reading),
  ...views.flatMap((file) => still(file, each)),
];
const turns = views.map((_, i) => `[${i + 2}:v]${frame}[v${i}]`);
let chain = 'v0';
for (let i = 1; i < views.length; i++) {
  turns.push(`[${chain}][v${i}]xfade=transition=fade:duration=${dissolve}:offset=${(i * (each - dissolve)).toFixed(3)}[x${i}]`);
  chain = `x${i}`;
}
execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', [
  `[0:v]${frame},tpad=stop_mode=clone:stop_duration=${hold}[layers]`,
  // The top left of the window holds the legend: time, share and filament for each kind of line.
  `[1:v]crop=576:360:0:26,${frame}[legend]`,
  ...turns,
  `[layers][legend][${chain}]concat=n=3:v=1[v]`,
].join(';'), '-map', '[v]', '-c:v', 'libx264', '-crf', '18', insert]);
console.log(`${insert} (${length.toFixed(1)} s, ${layers} layers, ${views.length} views)`);
