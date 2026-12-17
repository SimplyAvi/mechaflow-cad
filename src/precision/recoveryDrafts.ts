import { openDocument } from './documentFile';
import { canonicalJson, type DocumentFile } from './documents';
import { encode, type ProjectDirectory } from './projectDirectory';
import { decodeProjectFile } from './projectManifest';

/** One file in the project folder holds every recovery copy of it. A recovery copy is
 * never a revision: the saved documents, their heads and their revision numbers are
 * not touched by it. */
export const RECOVERY_DRAFTS = 'recovery/drafts.json';
const FORMAT = 'mechaflow-cad.recovery-drafts';

/** What one document held when it was last copied, with what it was based on. */
export interface Draft {
  documentId: string;
  /** When the copy was made, in milliseconds since 1970. */
  savedAt: number;
  /** The saved head the edits started from, or null for a document never saved. */
  base: string | null;
  /** The opened file a never-saved document started from, if it was opened rather than made. */
  baseline: DocumentFile | null;
  file: DocumentFile;
}
export interface DraftList {
  drafts: Draft[];
  /** Some copy in the file could not be read and will not be offered. */
  damaged: boolean;
}

/** Reads what it can: a copy that no longer opens is left out, never guessed at. */
function parse(bytes: Uint8Array | null): DraftList {
  if (bytes === null) return { drafts: [], damaged: false };
  const drafts: Draft[] = [];
  let damaged = false;
  try {
    const value = JSON.parse(decodeProjectFile(bytes)) as { format?: unknown; schema_version?: unknown; drafts?: unknown };
    if (value?.format !== FORMAT || value.schema_version !== '1.0' || !Array.isArray(value.drafts)) throw Error('Unsupported recovery file.');
    for (const raw of value.drafts as Partial<Draft>[]) {
      try {
        const file = openDocument(raw.file), baseline = raw.baseline ? openDocument(raw.baseline) : null;
        if (raw.documentId !== file.document.id || typeof raw.savedAt !== 'number' || !Number.isFinite(raw.savedAt)
          || !(raw.base === null || typeof raw.base === 'string') || drafts.some(draft => draft.documentId === raw.documentId)) throw Error('Invalid recovery copy.');
        drafts.push({ documentId: raw.documentId, savedAt: raw.savedAt, base: raw.base, baseline, file });
      } catch { damaged = true; }
    }
  } catch { damaged = true; }
  return { drafts, damaged };
}

/** The recovery copies of one project. Changes are made one after the other and only
 * to the bytes just read, so a second window's copies are not overwritten. */
export class RecoveryDrafts {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly directory: ProjectDirectory) {}

  async list(): Promise<DraftList> {
    return parse(await this.directory.read(RECOVERY_DRAFTS));
  }

  /** Replace the copies with what `change` makes of them. Nothing is written when
   * nothing differs, and a project with none and no file gets no file. */
  update(change: (drafts: Draft[]) => Draft[]): Promise<void> {
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const bytes = await this.directory.read(RECOVERY_DRAFTS);
        const { drafts } = parse(bytes), next = change(drafts);
        if (bytes === null ? next.length === 0 : canonicalJson(next) === canonicalJson(drafts) && !parse(bytes).damaged) return;
        try {
          await this.directory.write(RECOVERY_DRAFTS, encode({ format: FORMAT, schema_version: '1.0', drafts: next }), bytes);
          return;
        } catch (cause) {
          // Another window wrote in between: read again once before giving up.
          if (attempt > 0) throw cause;
        }
      }
    };
    const done = this.queue.then(run, run);
    this.queue = done.catch(() => {});
    return done;
  }
}
