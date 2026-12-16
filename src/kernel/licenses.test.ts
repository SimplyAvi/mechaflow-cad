// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const installed = join(process.cwd(), 'node_modules/occt-wasm');
const published = join(process.cwd(), 'public/licenses/occt-wasm');
const notices = (directory: string) => readdirSync(directory).filter(name => /^(LICENSE|OCCT|SOURCE)/.test(name)).sort();

describe('the notices shipped with the geometry kernel', () => {
  it('are the ones the installed version ships', () => {
    expect(notices(published)).toEqual(notices(installed));
    for (const name of notices(installed)) {
      expect(readFileSync(join(published, name), 'utf8'), `copy ${name} from node_modules/occt-wasm`).toBe(readFileSync(join(installed, name), 'utf8'));
    }
  });
});
