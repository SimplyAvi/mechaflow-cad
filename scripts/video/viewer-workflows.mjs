// PrusaSlicer 2.9.5 through 2.9.8 crash in the G-code viewer when they download a newer
// SLA workflows file at start: the reload reads the printer settings tab, which the
// viewer never creates. Copying the bundled file and setting its version to 1.999.0
// leaves nothing to download: only a higher file whose major version is 1 is fetched,
// and a different major is deleted and replaced by the bundled file, which then
// downloads and crashes. PrusaSlicer 3.0 has no such file.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const VIEWER_WORKFLOWS_VERSION = '1.999.0';

export function seedViewerWorkflows(configDir, slicerBinary) {
  const bundled = resolve(slicerBinary, '../../Resources/workflows/workflows.json');
  if (!existsSync(bundled)) return false;
  const workflows = JSON.parse(readFileSync(bundled, 'utf8'));
  workflows.version = VIEWER_WORKFLOWS_VERSION;
  writeFileSync(join(configDir, 'workflows.json'), JSON.stringify(workflows));
  return true;
}
