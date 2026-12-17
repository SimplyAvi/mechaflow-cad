import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import { BrowserProjectDirectory } from './browserProjectDirectory';
import { partFromPrimitive } from './documentAdapter';
import { saveDocument } from './documentFile';
import { insertPart, newAssembly, newPart, saveRevision, type DocumentFile } from './documents';
import { encode, PROJECT_MANIFEST, sha256, type ProjectDirectory } from './projectDirectory';
import { sampleAssembly } from './sampleAssembly';
import { DOCUMENT_INDEX, prepareDocumentSave, SavedDocuments } from './savedDocuments';

const part = () => saveDocument(partFromPrimitive(sampleAssembly()[0]));
const rename = (file: DocumentFile, name: string) => saveDocument({ ...file.document, name }, file);
// Compare decoded text: jsdom and Node hand out byte arrays from different realms.
const text = (bytes?: Uint8Array) => new TextDecoder().decode(bytes);
const setup = () => {
  const memory = memoryProject();
  return { ...memory, documents: new SavedDocuments(memory.directory) };
};
const revisionPath = async (file: DocumentFile, hash: string) => `versions/${await sha256(new TextEncoder().encode(file.document.id))}/${hash}.mf${file.document.kind}.json`;

beforeEach(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('content-addressed saved documents', () => {
  it('reads an empty project without writing anything', async () => {
    const { documents, files } = setup();
    expect(await documents.open()).toBeNull();
    expect(await documents.list()).toEqual({ documents: [], unreadable: [], activeDocumentId: null });
    expect(files.size).toBe(0);
  });

  it('stores exact immutable bytes under their hash and reopens them from a fresh reader', async () => {
    const { documents, directory, files } = setup(), initial = part();
    initial.metadata.unknown = { precision: 1.2345678901234567 }; initial.extensions.vendor = ['untouched'];
    const saved = await documents.save(initial, null);
    expect(saved.file).toEqual(initial); // A first save is not an invented revision.
    expect(text(files.get(await revisionPath(initial, saved.token.sha256)))).toBe(text(encode(initial)));
    expect(await sha256(encode(initial))).toBe(saved.token.sha256);
    expect(files.has(PROJECT_MANIFEST)).toBe(true);
    expect(await new SavedDocuments(directory).open()).toEqual(saved);
  });

  it('keeps a clean save byte-identical and advances a dirty one exactly once', async () => {
    const { documents, files } = setup(), first = await documents.save(part(), null);
    const head = files.get(DOCUMENT_INDEX);
    expect(await documents.save(first.file, first.token)).toEqual(first);
    expect(files.get(DOCUMENT_INDEX)).toBe(head);

    const second = await documents.save(rename(first.file, 'Renamed'), first.token);
    expect(second.file.document).toMatchObject({ name: 'Renamed', revision: 2 });
    expect(second.file.document.versionId).not.toBe(first.file.document.versionId);
    expect(text(files.get(await revisionPath(first.file, first.token.sha256)))).toBe(text(encode(first.file)));
  });

  it('keeps several documents and reopens the last saved one', async () => {
    const { documents } = setup();
    const a = await documents.save(part(), null);
    const assembly = insertPart(newAssembly('Frame'), partFromPrimitive(sampleAssembly()[1]), [100.125, -2.25, 3], [0.37, -0.61, 0.83]);
    const b = await documents.save(saveDocument(assembly), null);
    expect(await documents.open()).toEqual(b);
    expect((await documents.list()).documents).toEqual([a, b]);
    expect(await documents.open(a.file.document.id)).toEqual(a);
  });

  it('refuses stale writers, unexpected existing heads and a diverged baseline', async () => {
    const { documents } = setup(), first = await documents.save(part(), null);
    const latest = await documents.save(rename(first.file, 'Latest'), first.token);
    await expect(documents.save(first.file, first.token)).rejects.toMatchObject({ status: 'conflict' });
    await expect(documents.save(first.file, null)).rejects.toMatchObject({ status: 'conflict' });
    await expect(documents.save(rename(latest.file, 'Other'), latest.token, first.file)).rejects.toMatchObject({ status: 'conflict' });
    expect(await documents.open()).toEqual(latest);
  });

  it('leaves the prior head usable when publishing the index fails, and retries safely', async () => {
    const { documents, directory, files } = setup(), first = await documents.save(part(), null);
    const prepared = prepareDocumentSave(rename(first.file, 'Next'), first.file);
    const failing: ProjectDirectory = { read: path => directory.read(path), write: async (path, bytes, expected) => {
      if (path === DOCUMENT_INDEX) throw Error('Injected index failure');
      await directory.write(path, bytes, expected);
    } };
    await expect(new SavedDocuments(failing).save(prepared, first.token)).rejects.toThrow('Injected');
    expect(await documents.open()).toEqual(first);
    expect(text(files.get(await revisionPath(prepared, await sha256(encode(prepared)))))).toBe(text(encode(prepared)));
    expect((await documents.save(prepared, first.token)).file).toEqual(prepared);
  });

  it.each(['missing', 'tampered'] as const)('reports a %s revision without repairing it, and still lists the rest', async mode => {
    const { documents, files } = setup();
    const broken = await documents.save(part(), null), good = await documents.save(saveDocument(newPart('Good')), null);
    const path = await revisionPath(broken.file, broken.token.sha256), index = files.get(DOCUMENT_INDEX);
    if (mode === 'missing') files.delete(path); else files.set(path, new TextEncoder().encode('wrong bytes'));
    await expect(documents.open(broken.file.document.id)).rejects.toMatchObject({ status: mode });
    await expect(documents.save(broken.file, broken.token)).rejects.toMatchObject({ status: mode });
    const list = await documents.list();
    expect(list.documents).toEqual([good]);
    expect(list.unreadable).toEqual([{ documentId: broken.file.document.id, message: expect.stringContaining(mode === 'missing' ? 'missing' : 'mismatch') }]);
    expect(files.get(DOCUMENT_INDEX)).toBe(index);
  });

  it('rejects another project\'s token and index, and a lost manifest', async () => {
    const a = setup(), b = setup(), saved = await a.documents.save(part(), null);
    await b.documents.save(saveDocument(newPart()), null);
    await expect(b.documents.save(saved.file, saved.token)).rejects.toMatchObject({ status: 'wrong-project' });
    b.files.set(DOCUMENT_INDEX, a.files.get(DOCUMENT_INDEX)!);
    await expect(b.documents.open()).rejects.toMatchObject({ status: 'wrong-project' });
    a.files.delete(PROJECT_MANIFEST);
    await expect(a.documents.save(saved.file, saved.token)).rejects.toMatchObject({ status: 'missing' });
    expect(a.files.has(PROJECT_MANIFEST)).toBe(false); // No new identity is invented over existing heads.
    await expect(a.documents.open()).rejects.toMatchObject({ status: 'missing' });
  });

  it('never turns a document identity into a path, and refuses to change kind or definition', async () => {
    const { documents, files } = setup(), file = saveDocument(newPart('Named'));
    file.document.id = '../portable identity Ω';
    const saved = await documents.save(file, null);
    expect(await documents.open()).toEqual(saved);
    expect([...files.keys()].filter(path => path.startsWith('versions/'))).toEqual([await revisionPath(file, saved.token.sha256)]);
    const altered = structuredClone(saved.file);
    if (altered.document.kind !== 'part') throw Error('Expected Part.');
    altered.document.definitionId = 'replacement';
    await expect(documents.save(altered, saved.token)).rejects.toThrow(/identity/);
    const stalled = { ...saved.file, document: { ...saved.file.document, versionId: 'new-but-old-revision' } };
    await expect(documents.save(stalled, saved.token)).rejects.toThrow(/advance/);
  });

  it('detaches caller edits before I/O and accepts an already prepared revision', async () => {
    const { documents } = setup(), source = part(), expected = structuredClone(source);
    const pending = documents.save(source, null);
    source.document.name = 'A later unrelated edit';
    expect((await pending).file).toEqual(expected);
    const next = saveDocument(saveRevision(expected.document), expected);
    expect(prepareDocumentSave(next, expected)).toEqual(next);
    const malformed = structuredClone(expected); malformed.document.revision++;
    expect(() => prepareDocumentSave(malformed, expected)).toThrow(/without a new version/);
  });
});

describe('browser directory adapter', () => {
  it('rejects traversal before touching a handle, and handles that resolve outside the root', async () => {
    let consulted = false;
    const root = { getDirectoryHandle: async () => { consulted = true; return root; }, resolve: async () => null } as unknown as FileSystemDirectoryHandle;
    const directory = new BrowserProjectDirectory(root);
    await expect(directory.read('../escape')).rejects.toThrow(); expect(consulted).toBe(false);
    await expect(directory.read('versions/hash/file.json')).rejects.toThrow('capability'); expect(consulted).toBe(true);
  });

  it('does not mistake a denied permission for a missing file', async () => {
    const root = { resolve: async () => [], getFileHandle: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } as unknown as FileSystemDirectoryHandle;
    await expect(new BrowserProjectDirectory(root).read(PROJECT_MANIFEST)).rejects.toThrow('Denied');
  });

  it('writes only over the bytes the caller expected', async () => {
    const { directory } = setup(), one = new Uint8Array([1]), two = new Uint8Array([2]);
    await directory.write('a.json', one, null);
    await expect(directory.write('a.json', two, null)).rejects.toThrow('changed');
    await expect(directory.write('a.json', two, two)).rejects.toThrow('changed');
    await directory.write('a.json', two, one);
    expect(await directory.read('a.json')).toEqual(two);
  });

  it('reads a file whose write never finished as not written, and lets the next write replace it', async () => {
    const { directory, root } = setup(), bytes = new Uint8Array([1, 2, 3]);
    // The page went away between opening the writer and closing it: the file is there, empty.
    const handle = await (await root.getDirectoryHandle('dependencies', { create: true })).getFileHandle('part.json', { create: true });
    await handle.createWritable();
    expect(await directory.read('dependencies/part.json')).toBeNull();
    await directory.write('dependencies/part.json', bytes, null);
    expect(text(await directory.read('dependencies/part.json') ?? undefined)).toBe(text(bytes));
  });
});
