// What the installed Mac app runs instead of `npm start`: it serves the built page and starts
// the mock API itself, so nothing outside the app bundle is needed.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { getFreePort } from '../scripts/port-utils.mjs';

/** The address the packaged build is compiled against (`npm run build:app`). The page is
 * built once, but the API's port is only known at launch, so served text files swap this
 * for the live address. */
export const API_PLACEHOLDER = 'http://mechaflow-api.invalid';
/** The port `npm start` uses too, so browser storage keeps its address across launches. */
export const PREFERRED_PORT = 47321;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};
const SWAPPED = new Set(['.html', '.js', '.mjs', '.css', '.json']);

/** Serves `distDir` on `host`, at `preferredPort` when free and otherwise any free port. The
 * page's address is held as soon as this returns; the API's address is given later with
 * `setApiUrl`, once the API, which needs the page's address for its CORS list, is up. */
export async function serveBuiltPage({ distDir, apiUrl, host = '127.0.0.1', preferredPort = PREFERRED_PORT }) {
  const root = path.resolve(distDir);
  const server = http.createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://local');
      const wanted = path.resolve(root, `.${decodeURIComponent(pathname)}`);
      if (wanted !== root && !wanted.startsWith(root + path.sep)) {
        response.writeHead(403).end('Forbidden');
        return;
      }
      let file = wanted;
      let stat = await fs.stat(file).catch(() => undefined);
      if (stat?.isDirectory()) { file = path.join(file, 'index.html'); stat = await fs.stat(file).catch(() => undefined); }
      // Only a page address falls back to the app; a missing asset stays a 404.
      if (!stat && !path.extname(pathname)) { file = path.join(root, 'index.html'); stat = await fs.stat(file).catch(() => undefined); }
      if (!stat) { response.writeHead(404).end('Not found'); return; }
      const extension = path.extname(file).toLowerCase();
      const headers = { 'content-type': TYPES[extension] ?? 'application/octet-stream', 'cache-control': 'no-cache' };
      let body = await fs.readFile(file);
      if (SWAPPED.has(extension)) body = Buffer.from(body.toString('utf8').replaceAll(API_PLACEHOLDER, apiUrl));
      response.writeHead(200, { ...headers, 'content-length': body.length }).end(request.method === 'HEAD' ? undefined : body);
    } catch {
      response.writeHead(500).end('Server error');
    }
  });
  const listenOn = port => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  // Listening is the only race-free way to learn a port is ours.
  await listenOn(preferredPort).catch(error => {
    if (error.code !== 'EADDRINUSE' || preferredPort === 0) throw error;
    return listenOn(0);
  });
  return {
    setApiUrl: url => { apiUrl = url; },
    origin: `http://${host}:${server.address().port}`,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}

/** Runs `scripts/mock-backend.mjs` as a child. `execPath` is Electron's own binary when
 * packaged: ELECTRON_RUN_AS_NODE makes it behave as plain Node, so no Node install is needed. */
export async function startMockApi({ appRoot, origin, host = '127.0.0.1', execPath = process.execPath }) {
  const port = await getFreePort(host);
  const child = spawn(execPath, [path.join(appRoot, 'scripts', 'mock-backend.mjs')], {
    cwd: appRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      BACKEND_HOST: host, MECHAFLOW_API_HOST: host,
      BACKEND_PORT: String(port), MECHAFLOW_API_PORT: String(port),
      MECHAFLOW_CORS_ORIGINS: origin,
    },
  });
  child.stdout.on('data', chunk => process.stdout.write(`[api] ${chunk}`));
  child.stderr.on('data', chunk => process.stderr.write(`[api] ${chunk}`));
  let exited = false;
  const exit = new Promise(resolve => child.once('exit', () => { exited = true; resolve(); }));
  // The backend closes politely on SIGTERM, which waits for idle keep-alive connections; a
  // quitting app should not wait that long.
  const stop = async () => {
    if (exited) return;
    child.kill('SIGTERM');
    await Promise.race([exit, delay(1500)]);
    if (!exited) { child.kill('SIGKILL'); await exit; }
  };
  const apiUrl = `http://${host}:${port}`;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (exited) throw new Error('The built-in API stopped while starting.');
    try {
      if ((await fetch(`${apiUrl}/health`)).ok) return { apiUrl, stop };
    } catch { /* not listening yet */ }
    await delay(150);
  }
  await stop();
  throw new Error('The built-in API did not start in time.');
}

/** Serves the built page and starts the API it talks to. The page is listening before the
 * API starts, so the origin the API allows is the one the window loads. */
export async function startPackagedRuntime({ appRoot, distDir = path.join(appRoot, 'dist-app'), execPath, host = '127.0.0.1', preferredPort }) {
  // A bundle without its page would otherwise open a window that says "Not found".
  if (!(await fs.stat(path.join(distDir, 'index.html')).catch(() => undefined))) {
    throw new Error('The built page is missing from this app, so it cannot open. Reinstall MechaFlow CAD.');
  }
  const page = await serveBuiltPage({ distDir, apiUrl: API_PLACEHOLDER, host, preferredPort });
  let api;
  try {
    api = await startMockApi({ appRoot, origin: page.origin, host, execPath });
  } catch (error) {
    await page.close();
    throw error;
  }
  page.setApiUrl(api.apiUrl);
  return {
    url: page.origin, apiUrl: api.apiUrl,
    stop: async () => { await api.stop(); await page.close(); },
  };
}
