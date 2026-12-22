// @vitest-environment node
// PrusaSlicer 2.9.8 crashes its G-code viewer when a new settings folder downloads a newer
// workflows file (Tab::is_prusa_printer). The slicer-clip script must leave a copy at
// 1.999.0: only a higher file whose major version is 1 is fetched, and a different major
// is deleted and replaced by the bundled file, which then downloads and crashes.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { seedViewerWorkflows } from './viewer-workflows.mjs';

const bundled = {
  version: '1.0.9',
  materials: { 'resin-a': { name: 'Sample resin' } },
  workflows: { 'wash-1': { name: 'Wash' } },
};

let root: string;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

function appLayout() {
  root = mkdtempSync(join(tmpdir(), 'viewer-workflows-'));
  const binary = join(root, 'PrusaSlicer.app', 'Contents', 'MacOS', 'PrusaSlicer');
  const resources = join(root, 'PrusaSlicer.app', 'Contents', 'Resources', 'workflows');
  mkdirSync(join(root, 'PrusaSlicer.app', 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(resources, { recursive: true });
  writeFileSync(binary, '');
  writeFileSync(join(resources, 'workflows.json'), JSON.stringify(bundled));
  const config = join(root, 'config');
  mkdirSync(config);
  return { binary, config };
}

describe('seedViewerWorkflows', () => {
  it('copies the bundled workflows file and raises only its version', () => {
    const { binary, config } = appLayout();
    expect(seedViewerWorkflows(config, binary)).toBe(true);
    const written = JSON.parse(readFileSync(join(config, 'workflows.json'), 'utf8'));
    expect(written.version).toBe('1.999.0');
    expect(written.materials).toEqual(bundled.materials);
    expect(written.workflows).toEqual(bundled.workflows);
  });

  it('writes nothing when this PrusaSlicer has no workflows file', () => {
    const { binary, config } = appLayout();
    rmSync(join(root, 'PrusaSlicer.app', 'Contents', 'Resources', 'workflows', 'workflows.json'));
    expect(seedViewerWorkflows(config, binary)).toBe(false);
    expect(() => readFileSync(join(config, 'workflows.json'), 'utf8')).toThrow();
  });
});
