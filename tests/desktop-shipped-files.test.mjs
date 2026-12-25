// @vitest-environment node
// Intent: the installed Mac app carries every file its own code loads (task "Package the
// Electron shell into a Mac app"). The `build.files` list in package.json is written by hand,
// and a file left out breaks only the installed app, so this follows the real imports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { build, main } = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const included = build.files.filter(pattern => !pattern.startsWith('!'));
const isShipped = file => included.some(pattern => path.matchesGlob(file, pattern));

// The app starts at package.json's main, and spawns the mock API as a second entry.
const ENTRIES = [main, 'scripts/mock-backend.mjs'];
const REFERENCES = [
  /\bfrom\s+'(\.[^']+)'/g,
  /\bimport\(\s*'(\.[^']+)'\s*\)/g,
  /\brequire\(\s*'(\.[^']+)'\s*\)/g,
  /new URL\(\s*'(\.[^']+)'\s*,\s*import\.meta\.url\s*\)/g,
];

/** Every repository file the entries load, by following relative references. */
function loadedFiles() {
  const seen = new Set();
  const queue = [...ENTRIES];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(mjs|cjs|js)$/.test(file)) continue;
    const source = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    for (const pattern of REFERENCES) {
      for (const [, specifier] of source.matchAll(pattern)) {
        queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)));
      }
    }
  }
  return [...seen].sort();
}

describe('the files the installed app loads', () => {
  it('are all in the packaged file list', () => {
    const loaded = loadedFiles();
    // Guards the walk itself: it must reach the files the app is known to need.
    expect(loaded).toEqual(expect.arrayContaining([
      'desktop/main.cjs', 'desktop/packaged-runtime.mjs', 'scripts/mock-backend.mjs', 'scripts/port-utils.mjs',
      'src/data/backendPanelData.json',
    ]));
    expect(loaded.filter(file => !isShipped(file))).toEqual([]);
  });

  it('exist in the repository', () => {
    expect(loadedFiles().filter(file => !fs.existsSync(path.join(repoRoot, file)))).toEqual([]);
  });
});
