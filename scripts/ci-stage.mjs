// Names what a smoke script is doing, so a run that stops or times out says where.
// scripts/ci/explain_run.py repeats the last of these lines in CI. See docs/ci.md.
const started = Date.now();
let current;

export function stage(name) {
  current = name;
  console.log(`[stage] ${name} (at ${((Date.now() - started) / 1000).toFixed(1)}s)`);
}

process.on('exit', (code) => {
  if (code !== 0 && current) console.error(`Stopped with exit code ${code} during: ${current}`);
});
