import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { TimedSequencer } from './src/test/timedSequencer.ts';

const parsePort = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid port '${value}'. Set MECHAFLOW_FRONTEND_PORT, FRONTEND_PORT, or PORT to a value from 1 to 65535.`);
  }
  return parsed;
};

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = parsePort(env.MECHAFLOW_FRONTEND_PORT ?? env.FRONTEND_PORT ?? env.PORT, 5173);
  const host = env.MECHAFLOW_FRONTEND_HOST || env.FRONTEND_HOST || '127.0.0.1';

  return {
    plugins: [react()],
    // The kernel's Emscripten glue imports node:module on a branch only Node takes.
    resolve: command === 'build' ? { alias: { 'node:module': '/src/kernel/noNodeModule.ts' } } : undefined,
    // Only the worker imports the kernel, so the dev server would otherwise find it late
    // and reload the page, losing unsaved work, the first time a feature needs it.
    optimizeDeps: { exclude: ['occt-wasm'] },
    build: {
      rolldownOptions: {
        // The sketch solver imports node:module only when it finds itself running under Node.
        onLog(level, log, handler) {
          if (!(log.message.includes('node:module') && log.message.includes('planegcs'))) handler(level, log);
        },
        output: {
          // The 3D workspace is the only importer of Three.js; keep its core in a
          // separate, cacheable chunk under the default size advisory.
          codeSplitting: { groups: [
            { name: 'three-core', test: /node_modules[\\/]three[\\/]build[\\/]three\.core/ },
            { name: 'three-renderer', test: /node_modules[\\/]three[\\/](build[\\/]three\.module|examples[\\/]jsm)/ },
            // Validates documents against schema/document.schema.json; split out for the same reason.
            { name: 'schema-validator', test: /node_modules[\\/](ajv|fast-deep-equal|fast-uri|json-schema-traverse)[\\/]/ },
          ] },
        },
      },
    },
    server: {
      host,
      port,
      strictPort: true,
    },
    preview: {
      host,
      port,
      strictPort: true,
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      globals: true,
      // Whole-workspace renders take about a second each, several times that on a loaded runner.
      testTimeout: 30_000,
      // CI's frontend test parts take their files by recorded time (docs/ci.md#what-keeps-a-failure-explainable).
      sequence: { sequencer: TimedSequencer },
    },
  };
});
