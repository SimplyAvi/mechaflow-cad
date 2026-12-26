/* One entry of the reference index. An entry points at a source and summarizes it in
 * our own words; it never carries the protected text. See docs/reference-index.md. */
import standardParts from '../../data/standard-parts.seed.json';
import { componentSources } from '../library/standards';
import advisoryRules from '../../data/standards-advisory-rules.seed.json';
import vehicleReferences from '../../data/vehicle-references.seed.json';
import type { ReferenceKind } from '../precision/documents';
import { digest, projectPath } from '../precision/managedPaths';

/** A file the user attached. Its bytes stay in this computer's project storage. */
export interface AttachedFile { name: string; storedName: string; sha256: string; size: number }

export interface ReferenceEntry {
  /** Derived from kind, issuing body, identifier and edition, so importing again updates. */
  id: string;
  kind: ReferenceKind;
  issuingBody: string;
  identifier: string;
  edition: string | null;
  title: string;
  /** Paraphrased, never copied. The length limit keeps whole clauses out. */
  summary: string;
  /** The official source. Required for standards and regulations. */
  url: string | null;
  tags: string[];
  license: string | null;
  retrievedOn: string | null;
  file: AttachedFile | null;
}

export const kindLabels: Record<ReferenceKind, string> = {
  standard: 'Standard', regulation: 'Regulation', datasheet: 'Datasheet',
  'library-part': 'Library part', 'advisory-rule': 'Advisory rule',
};
export const SUMMARY_LIMIT = 1500;
const lineLimits = { issuingBody: 200, identifier: 200, edition: 100, title: 300, license: 200 };
const fieldNames = { issuingBody: 'issuing body', identifier: 'identifier', edition: 'edition', title: 'title', license: 'license' };

const kinds = Object.keys(kindLabels) as ReferenceKind[];
const squeeze = (value: string): string => value.trim().replace(/\s+/g, ' ');

export const entryId = (entry: Pick<ReferenceEntry, 'kind' | 'issuingBody' | 'identifier' | 'edition'>): string =>
  [entry.kind, entry.issuingBody, entry.identifier, entry.edition ?? ''].map(part => squeeze(part).toLowerCase()).join('|');

function webAddress(value: string): boolean {
  if (/\s/.test(value) || value.length > 2048 || !/^https?:\/\//.test(value)) return false;
  try { return Boolean(new URL(value).hostname); } catch { return false; }
}
const isDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.startsWith(value) === true;

/** Check untrusted fields and make an entry without a file. Reports every problem at once. */
export function readEntry(raw: Record<string, unknown>): ReferenceEntry {
  const problems: string[] = [];
  const text = (value: unknown, name: string): string => {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return String(value).trim();
    problems.push(`${name} must be text`);
    return '';
  };
  const line = (field: keyof typeof lineLimits, required: boolean): string => {
    const name = fieldNames[field], value = squeeze(text(raw[field], name));
    if (required && !value) problems.push(`${name} is missing`);
    if (value.length > lineLimits[field]) problems.push(`${name} is longer than ${lineLimits[field]} characters`);
    return value;
  };

  const kindText = text(raw.kind, 'kind').toLowerCase().replace(/[ _]+/g, '-');
  const kind = kinds.find(item => item === kindText);
  if (!kind) problems.push(`kind must be one of ${kinds.join(', ')}`);
  const issuingBody = line('issuingBody', true), identifier = line('identifier', true), title = line('title', true);
  const edition = line('edition', false) || null, license = line('license', false) || null;

  const summary = text(raw.summary, 'summary');
  if (!summary) problems.push('summary is missing');
  if (summary.length > SUMMARY_LIMIT) problems.push(`summary is longer than ${SUMMARY_LIMIT} characters. Paraphrase it and link the source`);

  const url = text(raw.url, 'url') || null;
  if (url && !webAddress(url)) problems.push('url must be an http or https address');
  if (!url && (kind === 'standard' || kind === 'regulation')) problems.push(`url to the official source is required for a ${kind}`);

  const listed = Array.isArray(raw.tags) ? raw.tags.map(tag => text(tag, 'a tag')) : text(raw.tags, 'tags').split(/[;|]/);
  const tags = [...new Set(listed.map(tag => squeeze(tag).toLowerCase()).filter(Boolean))];
  if (tags.length > 30 || tags.some(tag => tag.length > 60)) problems.push('use at most 30 tags of up to 60 characters');

  const retrievedOn = text(raw.retrievedOn, 'retrieved on') || null;
  if (retrievedOn && !isDate(retrievedOn)) problems.push('retrieved on must be a date written YYYY-MM-DD');

  if (problems.length) throw Error(`${problems.join('; ')}.`);
  const fields = { kind: kind!, issuingBody, identifier, edition };
  return { id: entryId(fields), ...fields, title, summary, url, tags, license, retrievedOn, file: null };
}

export function readAttachedFile(value: unknown): AttachedFile | null {
  if (value === null || value === undefined) return null;
  const file = value as AttachedFile;
  if (typeof file.name !== 'string' || !Number.isSafeInteger(file.size) || file.size < 0) throw Error('Invalid attached file record.');
  digest(file.sha256);
  projectPath(file.storedName);
  if (file.storedName.includes('/')) throw Error('Invalid attached file record.');
  return { name: file.name, storedName: file.storedName, sha256: file.sha256, size: file.size };
}

/** Shipped with the app and read-only: the project's own advisory rules, the sources
 * the standard-parts library takes its figures from, and the vehicle regulations and
 * standards that the analysis registry and docs/car-figures.md cite. */
export const seedEntries: ReferenceEntry[] = [
  ...advisoryRules.map(rule => ({
    kind: 'advisory-rule',
    issuingBody: 'MechaFlow CAD project',
    identifier: rule.id,
    title: rule.name,
    summary: `${rule.logic} ${rule.source_notes.join(' ')}`,
    tags: [...rule.applies_to, rule.rule_type, rule.confidence],
  })),
  ...standardParts.sources.map(({ kind, issuingBody, identifier, title, summary, url, retrievedOn }) =>
    ({ kind, issuingBody, identifier, title, summary, url, retrievedOn, tags: ['standard parts library'] })),
  ...componentSources.map(({ issuingBody, identifier, title, summary, url, retrievedOn }) =>
    ({ kind: 'datasheet', issuingBody, identifier, title, summary, url, retrievedOn, tags: ['standard parts library'] })),
  ...vehicleReferences,
].map(readEntry);
