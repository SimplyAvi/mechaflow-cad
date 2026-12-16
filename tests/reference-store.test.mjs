// @vitest-environment node
/* The desktop store confines writes to known roles; the reference index must be one. */
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesktopProjectStore } from '../desktop/project-store.mjs';
import { readEntry } from '../src/references/entry';
import { ReferenceLibrary } from '../src/references/library';

describe('reference index in the desktop project store', () => {
  let root;
  beforeEach(async () => { root = await realpath(await mkdtemp(join(tmpdir(), 'mechaflow-references-'))); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it('stores entries and a content-addressed attachment', async () => {
    const library = new ReferenceLibrary(await new DesktopProjectStore(root).initialize());
    const entry = readEntry({ kind: 'datasheet', issuingBody: 'A', identifier: '1', title: 'One', summary: 'Fine.' });
    await library.import([entry]);
    const bytes = new TextEncoder().encode('copy');
    const [saved] = await library.attach(entry.id, 'one.pdf', bytes);
    expect([...await library.readFile(saved.file)]).toEqual([...bytes]);
  });

  it('still refuses other paths and bytes that disagree with their address', async () => {
    const store = await new DesktopProjectStore(root).initialize();
    const address = 'a'.repeat(64);
    await expect(store.write(`references/files/${address}/x.pdf`, new Uint8Array([1]), null)).rejects.toThrow('content address');
    await expect(store.write('references/other.json', new Uint8Array([1]), null)).rejects.toThrow('not an allowed');
    await expect(store.write(`references/files/${address}/deep/x.pdf`, new Uint8Array([1]), null)).rejects.toThrow('not an allowed');
  });
});
