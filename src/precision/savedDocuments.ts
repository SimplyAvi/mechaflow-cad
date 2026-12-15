import { openDocument, parseDocument, saveDocument } from './documentFile';
import { canonicalJson, saveRevision, type DocumentFile } from './documents';
import { digest } from './managedPaths';
import { encode, MAX_FILE_BYTES, PROJECT_MANIFEST, ProjectError, sha256, type ProjectDirectory } from './projectDirectory';

/*
 * Content-addressed project layout:
 *   project.mfproject.json                    project identity, created by the first save
 *   documents/index.json                      one head (a content hash) per document
 *   versions/<sha256 of id>/<sha256>.mf*.json immutable revisions
 */
export const DOCUMENT_INDEX = 'documents/index.json';
interface Head { documentId: string; kind: 'part' | 'assembly'; sha256: string }
interface Index {
  format: 'mechaflow-cad.saved-documents'; schema_version: '1.0'; projectId: string;
  activeDocumentId: string | null; documents: Head[];
}
/** What the caller last saw on disk; a save is refused if the head has moved on. */
export interface DocumentSaveToken { projectId: string; documentId: string; sha256: string }
export interface SavedDocument { file: DocumentFile; token: DocumentSaveToken }
export interface SavedList {
  documents: SavedDocument[];
  /** Heads that failed verification. They stay untouched on disk. */
  unreadable: { documentId: string; message: string }[];
  activeDocumentId: string | null;
}
const conflict = (): never => { throw new ProjectError('conflict', 'This document already has a different saved version. Nothing was overwritten.'); };
const equal = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const decode = (bytes: Uint8Array): string => {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw Error('Saved document data must be at most 10 MB.');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
};
/** The project's identity, or null if nothing has been saved here yet. Other fields are left as found. */
function manifestId(bytes: Uint8Array | null): string | null {
  if (bytes === null) return null;
  const value = JSON.parse(decode(bytes)) as { format?: unknown; schema_version?: unknown; id?: unknown };
  if (value?.format !== 'mechaflow-cad.managed-project' || value.schema_version !== '1.0') throw Error('Unsupported project manifest.');
  if (typeof value.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value.id)) throw Error('Invalid project identity.');
  return value.id;
}
function indexData(bytes: Uint8Array, projectId: string): Index {
  const value = JSON.parse(decode(bytes)) as Index;
  if (value?.format !== 'mechaflow-cad.saved-documents' || value.schema_version !== '1.0') throw Error('Unsupported saved document index.');
  if (value.projectId !== projectId) throw new ProjectError('wrong-project', 'Saved document index belongs to another project.');
  if (!Array.isArray(value.documents) || value.documents.length > 1000) throw Error('At most 1,000 saved document heads are supported.');
  const ids = new Set<string>();
  for (const head of value.documents) {
    if (!head || typeof head.documentId !== 'string' || !head.documentId.trim() || head.documentId.length > 4096 || !['part', 'assembly'].includes(head.kind) || ids.has(head.documentId)) throw Error('Invalid or duplicate saved document head.');
    digest(head.sha256); ids.add(head.documentId);
  }
  if (value.activeDocumentId !== null && !ids.has(value.activeDocumentId)) throw Error('Saved project context has no document head.');
  return value;
}
async function revisionPath(head: Head): Promise<string> {
  // Native identities need not be filesystem-safe. Hash the full identity without
  // normalizing it; names and arbitrary metadata never become path components.
  const key = await sha256(new TextEncoder().encode(head.documentId));
  return `versions/${key}/${head.sha256}.mf${head.kind}.json`;
}
/** Prepare once against the saved baseline, not once per retry or UI render. */
export function prepareDocumentSave(working: DocumentFile, baseline: DocumentFile | null): DocumentFile {
  const file = openDocument(working);
  if (!baseline) return file;
  const base = openDocument(baseline), before = base.document, next = file.document;
  if (before.id !== next.id || before.kind !== next.kind || (before.kind === 'part' && next.kind === 'part' && before.definitionId !== next.definitionId)) throw Error('Save cannot replace a document identity or kind.');
  if (equal(file, base)) return base;
  if (next.versionId === before.versionId) {
    if (next.revision !== before.revision) throw Error('Revision changed without a new version identity.');
    return saveDocument(saveRevision(next), file);
  }
  // Insert/applyPartEdit already advance the assembly version. Do not increment again.
  if (next.revision <= before.revision) throw Error('Changed document must advance its saved revision.');
  return file;
}
/** Minimal native heads, not an asset catalog.
 * Revisions are verified before the index compare-write. Conflicts may leave an
 * unreferenced immutable revision, never a deliberately dangling published head.
 */
export class SavedDocuments {
  constructor(private readonly directory: ProjectDirectory) {}
  private async state(): Promise<{ projectId: string | null; index: Index | null; bytes: Uint8Array | null }> {
    const projectId = manifestId(await this.directory.read(PROJECT_MANIFEST));
    const bytes = await this.directory.read(DOCUMENT_INDEX);
    if (bytes === null) return { projectId, index: null, bytes };
    if (projectId === null) throw new ProjectError('missing', 'The project manifest is missing. Saved documents were left untouched.');
    return { projectId, index: indexData(bytes, projectId), bytes };
  }
  private async createProject(): Promise<void> {
    try { await this.directory.write(PROJECT_MANIFEST, encode({ format: 'mechaflow-cad.managed-project', schema_version: '1.0', id: crypto.randomUUID(), name: 'My project', assets: [] }), null); }
    catch (cause) {
      // Another writer created it first; its identity wins.
      if (!await this.directory.read(PROJECT_MANIFEST)) throw cause;
    }
  }
  private async verified(head: Head, projectId: string): Promise<SavedDocument> {
    const bytes = await this.directory.read(await revisionPath(head));
    if (!bytes) throw new ProjectError('missing', 'Saved document revision is missing. No alternate bytes were opened.');
    if (await sha256(bytes) !== head.sha256) throw new ProjectError('tampered', 'Saved document revision hash mismatch. No alternate bytes were opened.');
    const file = parseDocument(decode(bytes));
    if (file.document.id !== head.documentId || file.document.kind !== head.kind) throw new ProjectError('identity-mismatch', 'Saved document identity disagrees with its head.');
    return { file, token: { projectId, documentId: head.documentId, sha256: head.sha256 } };
  }
  /** Every document that verifies, plus the ones that do not. Does not write. */
  async list(): Promise<SavedList> {
    const { index, projectId } = await this.state(), documents: SavedDocument[] = [], unreadable: SavedList['unreadable'] = [];
    for (const head of index?.documents ?? []) {
      try { documents.push(await this.verified(head, projectId!)); }
      catch (cause) { unreadable.push({ documentId: head.documentId, message: cause instanceof Error ? cause.message : String(cause) }); }
    }
    return { documents, unreadable, activeDocumentId: index?.activeDocumentId ?? null };
  }
  /** Without an ID, reopen the last successfully saved document. Does not write. */
  async open(documentId?: string): Promise<SavedDocument | null> {
    const { index, projectId } = await this.state(), id = documentId ?? index?.activeDocumentId ?? null;
    if (id === null) return null;
    const head = index?.documents.find(item => item.documentId === id);
    if (!head) throw new ProjectError('missing', 'Document has no saved head in this project.');
    return this.verified(head, projectId!);
  }
  /** `baseline` is the imported snapshot for a first save of an opened file, not a draft. */
  async save(working: DocumentFile, expected: DocumentSaveToken | null, baseline: DocumentFile | null = null): Promise<SavedDocument> {
    // Detach all caller-owned state before the first await.
    const input = openDocument(working), base = baseline ? openDocument(baseline) : null, token = expected ? structuredClone(expected) : null;
    let state = await this.state(); // Refuses a project that lost its manifest before anything is written.
    if (state.projectId === null) { await this.createProject(); state = await this.state(); }
    const projectId = state.projectId!;
    const index: Index = state.index ?? { format: 'mechaflow-cad.saved-documents', schema_version: '1.0', projectId, activeDocumentId: null, documents: [] };
    const current = index.documents.find(head => head.documentId === input.document.id);
    if (token && token.projectId !== projectId) throw new ProjectError('wrong-project', 'Save expectation belongs to another project.');
    if (token ? !current || token.documentId !== current.documentId || token.sha256 !== current.sha256 : current) conflict();
    const previous = current ? await this.verified(current, projectId) : null;
    if (base && previous && !equal(base, previous.file)) conflict();
    const file = prepareDocumentSave(input, previous?.file ?? base);
    // A clean save retains the original exact bytes and hash, even if object key order differs.
    const bytes = encode(file);
    const head: Head = previous && equal(file, previous.file) ? current! : { documentId: file.document.id, kind: file.document.kind, sha256: await sha256(bytes) };
    if (!previous || head.sha256 !== current!.sha256) {
      const path = await revisionPath(head), existing = await this.directory.read(path);
      if (existing === null) {
        try { await this.directory.write(path, bytes, null); }
        catch (cause) {
          // A concurrent identical creator is safe to reuse; all other failures propagate.
          const published = await this.directory.read(path);
          if (!published || await sha256(published) !== head.sha256) throw cause;
        }
      } else if (await sha256(existing) !== head.sha256) throw new ProjectError('tampered', 'Immutable saved revision changed; original head retained.');
    }
    const saved = await this.verified(head, projectId);
    const next: Index = { ...index, activeDocumentId: head.documentId, documents: [...index.documents.filter(item => item.documentId !== head.documentId), head] };
    // Bound and validate before publication, including the 1,000-document limit.
    const nextBytes = encode(next); indexData(nextBytes, projectId);
    if (!state.index || !equal(next, index)) await this.directory.write(DOCUMENT_INDEX, nextBytes, state.bytes);
    return saved;
  }
}
