// @vitest-environment node
// Intent: the installed Mac app serves its built page and starts the mock API itself
// (task "Package the Electron shell into a Mac app"). Real HTTP, real files, and the real
// mock backend script; only Electron is absent, and plain Node runs the backend as the app's
// ELECTRON_RUN_AS_NODE does.
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_PLACEHOLDER, serveBuiltPage, startPackagedRuntime } from '../desktop/packaged-runtime.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let dist, stops;
beforeEach(async () => {
  stops = [];
  dist = await fs.mkdtemp(path.join(os.tmpdir(), 'mechaflow-dist-'));
  await fs.mkdir(path.join(dist, 'assets'));
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><script type="module" src="/assets/app.js"></script>');
  await fs.writeFile(path.join(dist, 'assets', 'app.js'), `const api = "${API_PLACEHOLDER}";`);
  await fs.writeFile(path.join(dist, 'assets', 'kernel.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d]));
});
afterEach(async () => {
  for (const stop of stops.reverse()) await stop();
  await fs.rm(dist, { recursive: true, force: true });
});
const track = async started => { stops.push(started.stop ?? started.close); return started; };

describe('the built page server', () => {
  it('points the built page at the live API address', async () => {
    const page = await track(await serveBuiltPage({ distDir: dist, apiUrl: 'http://127.0.0.1:58123', preferredPort: 0 }));
    const script = await fetch(`${page.origin}/assets/app.js`);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await script.text()).toBe('const api = "http://127.0.0.1:58123";');
  });

  it('serves the page at its root and at a page address, and wasm with its own type', async () => {
    const page = await track(await serveBuiltPage({ distDir: dist, apiUrl: 'http://127.0.0.1:1', preferredPort: 0 }));
    expect(await (await fetch(`${page.origin}/`)).text()).toContain('/assets/app.js');
    expect(await (await fetch(`${page.origin}/some/page`)).text()).toContain('/assets/app.js');
    expect((await fetch(`${page.origin}/assets/kernel.wasm`)).headers.get('content-type')).toBe('application/wasm');
  });

  it('never serves a file outside the built page, and does not invent a missing asset', async () => {
    const page = await track(await serveBuiltPage({ distDir: dist, apiUrl: 'http://127.0.0.1:1', preferredPort: 0 }));
    const outside = `${dist}-outside.txt`;
    await fs.writeFile(outside, 'not for the page');
    stops.push(() => fs.rm(outside, { force: true }));
    const url = new URL(page.origin);
    // fetch would normalise "..", so each attempt is sent as a raw request line.
    const get = target => new Promise(resolve => {
      const socket = net.connect(Number(url.port), url.hostname, () => socket.write(`GET ${target} HTTP/1.0\r\n\r\n`));
      let received = '';
      socket.on('data', chunk => { received += chunk; });
      socket.on('close', () => resolve(received));
    });
    for (const target of [`/../${path.basename(outside)}`, `/%2e%2e/${path.basename(outside)}`, `/..%2f${path.basename(outside)}`]) {
      expect(await get(target)).not.toContain('not for the page');
    }
    expect((await fetch(`${page.origin}/assets/missing.js`)).status).toBe(404);
  });

  it('uses another port when the preferred one is taken', async () => {
    const taken = net.createServer();
    await new Promise(resolve => taken.listen(0, '127.0.0.1', resolve));
    stops.push(() => new Promise(resolve => taken.close(resolve)));
    const busy = taken.address().port;
    const page = await track(await serveBuiltPage({ distDir: dist, apiUrl: 'http://127.0.0.1:1', preferredPort: busy }));
    expect(new URL(page.origin).port).not.toBe(String(busy));
    expect((await fetch(page.origin)).status).toBe(200);
  });
});

describe('the packaged runtime', () => {
  it('allows the API to be called from the page address it actually got when the preferred port is busy', async () => {
    const taken = net.createServer();
    await new Promise(resolve => taken.listen(0, '127.0.0.1', resolve));
    stops.push(() => new Promise(resolve => taken.close(resolve)));
    const busy = taken.address().port;
    const runtime = await track(await startPackagedRuntime({ appRoot: repoRoot, distDir: dist, preferredPort: busy }));
    expect(new URL(runtime.url).port).not.toBe(String(busy));
    const health = await fetch(`${runtime.apiUrl}/health`, { headers: { origin: runtime.url } });
    expect(health.headers.get('access-control-allow-origin')).toBe(runtime.url);
  });

  it('refuses to start, with a message the app shows, when the built page is missing', async () => {
    await fs.rm(path.join(dist, 'index.html'));
    await expect(startPackagedRuntime({ appRoot: repoRoot, distDir: dist, preferredPort: 0 })).rejects.toThrow(/built page is missing/);
  });

  it('starts the mock API inside the app and lets the page reach it', async () => {
    const runtime = await track(await startPackagedRuntime({ appRoot: repoRoot, distDir: dist, preferredPort: 0 }));
    expect(runtime.apiUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(await (await fetch(`${runtime.url}/assets/app.js`)).text()).toBe(`const api = "${runtime.apiUrl}";`);
    const health = await fetch(`${runtime.apiUrl}/health`, { headers: { origin: runtime.url } });
    expect(health.status).toBe(200);
    expect((await health.json()).service).toBe('mechaflow-cad-mock-api');
    expect(health.headers.get('access-control-allow-origin')).toBe(runtime.url);
  });

  it('stops serving and stops the API when the app quits', async () => {
    const runtime = await startPackagedRuntime({ appRoot: repoRoot, distDir: dist, preferredPort: 0 });
    await runtime.stop();
    await expect(fetch(`${runtime.apiUrl}/health`)).rejects.toThrow();
    await expect(fetch(runtime.url)).rejects.toThrow();
  });
});
