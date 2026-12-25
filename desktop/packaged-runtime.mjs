// What the installed Mac app runs instead of `npm start`: it serves the built page and starts
// the mock API itself, so nothing outside the app bundle is needed.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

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

const canListen = (port, host) => new Promise(resolve => {
  const probe = net.createServer();
  probe.once('error', () => resolve(false));
  probe.listen(port, host, () => probe.close(() => resolve(true)));
});

/** Serves `distDir` on `host`, at `preferredPort` when free and otherwise any free port. */
export async function serveBuiltPage({ distDir, apiUrl, host = '127.0.0.1', preferredPort = PREFERRED_PORT }) {
  const root = path.resolve(distDir);
  const server = http.createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://local');
      const wanted = path.resolve(root, `.${path.posix.normalize(decodeURIComponent(pathname))}`);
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
  const port = (await canListen(preferredPort, host)) ? preferredPort : 0;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  return {
    origin: `http://${host}:${server.address().port}`,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}

const freePort = host => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', reject);
  probe.listen(0, host, () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

/** Runs `scripts/mock-backend.mjs` as a child. `execPath` is Electron's own binary when
 * packaged: ELECTRON_RUN_AS_NODE makes it behave as plain Node, so no Node install is needed. */
export async function startMockApi({ appRoot, origin, host = '127.0.0.1', execPath = process.execPath }) {
  const port = await freePort(host);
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

/** The API has to be up before the page is served, because the page is told the API's address. */
export async function startPackagedRuntime({ appRoot, distDir = path.join(appRoot, 'dist-app'), execPath, host = '127.0.0.1', preferredPort }) {
  // The page's origin is needed for the API's CORS list and the API's address for the page, so
  // reserve the page's port first by serving once the API address is known.
  const port = preferredPort ?? PREFERRED_PORT;
  const pagePort = port !== 0 && (await canListen(port, host)) ? port : await freePort(host);
  const api = await startMockApi({ appRoot, origin: `http://${host}:${pagePort}`, host, execPath });
  let page;
  try {
    page = await serveBuiltPage({ distDir, apiUrl: api.apiUrl, host, preferredPort: pagePort });
  } catch (error) {
    await api.stop();
    throw error;
  }
  return {
    url: page.origin, apiUrl: api.apiUrl,
    stop: async () => { await api.stop(); await page.close(); },
  };
}
