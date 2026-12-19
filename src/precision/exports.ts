/* What was handed to the user as a file, and whether the part has changed since. A download is a
 * copy that nothing keeps current, so each one is recorded on its part with a fingerprint of what the
 * file was made from. A part that no longer matches it says its downloaded files are out of date.
 * The Checks panel reads them. See docs/checks.md. */

import { editDocument } from './documentFile';
import { canonicalJson, type Metadata, type PartDocument } from './documents';

export type ExportKind = 'pdf' | 'dxf' | 'svg' | '3mf' | 'stl';
export const exportKinds: Record<ExportKind, { label: string; of: 'drawing' | 'print' }> = {
  pdf: { label: 'drawing PDF', of: 'drawing' }, dxf: { label: 'drawing DXF', of: 'drawing' }, svg: { label: 'drawing SVG', of: 'drawing' },
  '3mf': { label: '3MF print file', of: 'print' }, stl: { label: 'STL print file', of: 'print' },
};

/** One file downloaded from a part: its name, when, and what it was made from. */
export interface ExportRecord { kind: ExportKind; file: string; at: string; of: string }
export const EXPORTS = 'exports';

/** A short digest of the document's JSON. It only has to tell one state of the part from another. */
export function digest(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

/** What a file of this kind is made from: the shape, and for a drawing the notes, finish and tolerances
 * on it, or for a print file the way the part stands to print. */
export function exportFingerprint(part: PartDocument, kind: ExportKind): string {
  const shape = [part.name, part.units, part.origin, part.datumPlanes, part.features];
  return digest(canonicalJson(exportKinds[kind].of === 'drawing'
    ? [...shape, part.drawing ?? null, part.fabrication ?? null, part.material]
    : [...shape, part.manufacturing ? { process: part.manufacturing.process, buildDirection: part.manufacturing.buildDirection } : null]));
}

const isRecord = (value: unknown): value is ExportRecord => {
  const item = value as Partial<ExportRecord> | null;
  return typeof item === 'object' && item !== null && typeof item.kind === 'string' && item.kind in exportKinds
    && typeof item.file === 'string' && typeof item.at === 'string' && typeof item.of === 'string';
};

/** The files downloaded from this part, the latest of each kind. */
export function exportsOf(part: PartDocument): ExportRecord[] {
  const list = (part.metadata as Metadata)[EXPORTS];
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

/** The part with a download of `kind` recorded against its present state. */
export function withExport(part: PartDocument, kind: ExportKind, file: string, at: string): PartDocument {
  const record: ExportRecord = { kind, file, at, of: exportFingerprint(part, kind) };
  return editDocument(part, draft => {
    draft.metadata = { ...draft.metadata, [EXPORTS]: [...exportsOf(part).filter(item => item.kind !== kind), record] };
  });
}

/** The downloaded files that no longer match the part. */
export const staleExports = (part: PartDocument): ExportRecord[] =>
  exportsOf(part).filter(record => record.of !== exportFingerprint(part, record.kind));
