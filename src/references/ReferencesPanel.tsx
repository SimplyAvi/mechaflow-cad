/* The references dock: search the index, cross-reference a requirement, record the judgement. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { requirementText } from '../intent/brief';
import type { AssemblyDocument, ComplianceState, ReferenceKind, ReferenceLink, Requirement } from '../precision/documents';
import type { Documents } from '../precision/useDocuments';
import { kindLabels, type ReferenceEntry } from './entry';
import { columns } from './importer';
import { isLinked, linkReference, linksFor, recordCompliance, shortName, stateLabels, unlinkReference } from './links';
import { searchEntries } from './search';
import type { References } from './useReferences';
import './references.css';

export interface ReferencesView {
  view: 'index' | 'design';
  /** The requirement the next "Link" applies to. */
  requirementId: string | null;
  /** Where to put focus: the search box, or one link's compliance state. Null leaves it. */
  focus: 'search' | { linkId: string } | null;
}
export const indexView: ReferencesView = { view: 'index', requirementId: null, focus: 'search' };

interface Props {
  references: References;
  documents: Documents;
  request: ReferencesView;
  open: boolean;
  onChange: (next: ReferencesView) => void;
  onClose: () => void;
  onNewDesign: () => void;
}

const editionText = (edition: string | null) => edition ? `edition ${edition}` : null;
const meta = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');

function SourceLink({ url, identifier }: { url: string | null; identifier: string }) {
  return url ? <a href={url} target="_blank" rel="noreferrer">Official source<span className="sr-only"> for {identifier}, opens in a new tab</span></a> : null;
}

export function ReferencesPanel({ references, documents, request, open, onChange, onClose, onNewDesign }: Props) {
  const panel = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<ReferenceKind | ''>('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const document = documents.active?.file.document;
  const design = document?.kind === 'assembly' && document.brief ? document : null;
  const requirements = design?.brief?.requirements ?? [];
  const target = requirements.find(item => item.id === request.requirementId) ?? requirements[0];
  const results = searchEntries(references.entries, query, kind);
  const linkCount = design?.referenceLinks?.length ?? 0;

  useEffect(() => {
    if (!open || !request.focus) return;
    // The design view has no search box, so focus lands on its tab.
    if (request.focus === 'search') (search.current ?? panel.current?.querySelector<HTMLElement>('.references-views [aria-pressed="true"]'))?.focus();
    else panel.current?.querySelector<HTMLElement>(`[data-link="${CSS.escape(request.focus.linkId)}"] select`)?.focus();
  }, [open, request]);

  const show = (view: ReferencesView['view']) => onChange({ ...request, view, focus: null });

  const link = (entry: ReferenceEntry, requirement: Requirement) => {
    const next = linkReference(design!, requirement.id, entry);
    documents.apply(next, 'Link reference', `Linked ${shortName(entry)} to ${requirement.label}. Record whether it is met.`);
    const added = linksFor(next, requirement.id).at(-1)!;
    onChange({ view: 'design', requirementId: requirement.id, focus: { linkId: added.id } });
  };

  return <aside ref={panel} className="references-panel" aria-label="References" hidden={!open}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      // Closes this panel only, not the task panel or a sketch underneath.
      event.stopPropagation();
      onClose();
    }}>
    <header className="references-header">
      <h2>References</h2>
      <button type="button" className="references-close" aria-label="Close references" onClick={onClose}>×</button>
    </header>
    <div className="references-views" role="group" aria-label="Show">
      <button type="button" aria-pressed={request.view === 'index'} onClick={() => show('index')}>Index</button>
      <button type="button" aria-pressed={request.view === 'design'} onClick={() => show('design')}>This design{linkCount > 0 ? ` (${linkCount})` : ''}</button>
    </div>
    {references.error && <p className="references-error" role="alert">{references.error}</p>}
    <p className="references-notice" role="status">{references.notice}</p>

    {request.view === 'index' ? <>
      <div className="references-find">
        <input ref={search} type="search" name="reference-search" aria-label="Search references" placeholder="Summaries and tags" value={query} onChange={event => setQuery(event.target.value)} />
        <select name="reference-kind" aria-label="Kind of reference" value={kind} onChange={event => setKind(event.target.value as ReferenceKind | '')}>
          <option value="">All kinds</option>
          {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {design && target ? <label className="references-target">Link to
          <select name="reference-requirement" aria-label="Requirement to link" value={target.id} onChange={event => onChange({ ...request, requirementId: event.target.value, focus: null })}>
            {requirements.map(item => <option key={item.id} value={item.id}>{item.label} · {requirementText(item)}</option>)}
          </select>
        </label> : <p className="references-hint">To link a reference, open a design that has requirements.</p>}
      </div>
      <div className="references-scroll">
        <p className="sr-only" role="status">{query || kind ? `${results.length} matching ${results.length === 1 ? 'reference' : 'references'}` : ''}</p>
        {results.length ? <ul className="reference-list" aria-label="Matching references">
          {results.map(entry => <EntryRow key={entry.id} entry={entry} references={references} expanded={expanded === entry.id}
            onToggle={() => setExpanded(current => current === entry.id ? null : entry.id)}
            linked={Boolean(design && target && isLinked(design, target.id, entry.id))}
            onLink={design && target && !documents.busy ? () => link(entry, target) : undefined} />)}
        </ul> : <div className="references-empty">
          <p>No reference matches{query ? ` “${query}”` : ''}.</p>
          <button type="button" onClick={() => { setQuery(''); setKind(''); search.current?.focus(); }}>Clear search</button>
        </div>}
      </div>
      <footer className="references-footer">
        <input ref={importInput} type="file" name="reference-import" hidden accept=".json,.csv,application/json,text/csv" aria-label="Reference file"
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void references.importFile(file);
          }} />
        <button type="button" disabled={references.status !== 'ready'} onClick={() => importInput.current?.click()}>
          {references.status === 'loading' ? 'Loading your references…' : 'Import JSON or CSV…'}
        </button>
        <details>
          <summary>File format</summary>
          <p>Columns or keys: {columns.join(', ')}. Separate tags with semicolons. Write summaries in your own words and never paste text from a protected standard.</p>
        </details>
      </footer>
    </> : <DesignLinks design={design} references={references} documents={documents} onNewDesign={onNewDesign}
      onBrowse={requirementId => onChange({ view: 'index', requirementId, focus: 'search' })} />}
  </aside>;
}

function EntryRow({ entry, references, expanded, linked, onToggle, onLink }: {
  entry: ReferenceEntry; references: References; expanded: boolean; linked: boolean; onToggle: () => void; onLink?: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState(false);
  const own = references.isOwn(entry.id);
  return <li className={expanded ? 'is-expanded' : undefined}>
    <div className="reference-row">
      <button type="button" className="reference-toggle" aria-expanded={expanded} onClick={() => { setRemoving(false); onToggle(); }}>
        <span className="reference-title">{entry.title}</span>
        <span className="reference-meta">{meta(kindLabels[entry.kind], entry.kind === 'advisory-rule' ? null : entry.identifier, editionText(entry.edition))}</span>
      </button>
      {linked ? <span className="reference-linked">Linked</span>
        : onLink && <button type="button" className="reference-link" aria-label={`Link ${entry.title}`} onClick={onLink}>Link</button>}
    </div>
    {expanded && <div className="reference-detail">
      <p>{entry.summary}</p>
      <dl>
        <div><dt>Issued by</dt><dd>{entry.issuingBody}</dd></div>
        <div><dt>Identifier</dt><dd>{entry.identifier}</dd></div>
        {entry.retrievedOn && <div><dt>Retrieved</dt><dd>{entry.retrievedOn}</dd></div>}
        {entry.license && <div><dt>License</dt><dd>{entry.license}</dd></div>}
      </dl>
      {entry.tags.length > 0 && <ul className="reference-tags" aria-label="Applicability">{entry.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>}
      <SourceLink url={entry.url} identifier={entry.identifier} />
      {own ? <div className="reference-file">
        {entry.file ? <p>Your copy: <strong>{entry.file.name}</strong></p> : <p>No file attached.</p>}
        <input ref={fileInput} type="file" name="reference-file" hidden aria-label={`File for ${entry.identifier}`}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void references.attach(entry.id, file);
          }} />
        <div className="reference-actions">
          {entry.file && <button type="button" onClick={() => void references.download(entry.file!)}>Download copy</button>}
          <button type="button" onClick={() => fileInput.current?.click()}>{entry.file ? 'Replace file…' : 'Attach file…'}</button>
          <button type="button" onClick={() => { if (removing) void references.remove(entry); else setRemoving(true); }}>
            {removing ? 'Confirm removal' : 'Remove'}
          </button>
        </div>
      </div> : <p className="references-hint">{entry.kind === 'advisory-rule'
        ? 'Built-in advisory rule of this project, not a standard.'
        : 'Built in: a source of the standard parts library.'}</p>}
    </div>}
  </li>;
}

function DesignLinks({ design, references, documents, onBrowse, onNewDesign }: {
  design: AssemblyDocument | null; references: References; documents: Documents;
  onBrowse: (requirementId: string) => void; onNewDesign: () => void;
}) {
  if (!design) return <div className="references-scroll references-empty">
    <p>Requirements belong to a design. Start one, or open an assembly that has them.</p>
    <button type="button" onClick={onNewDesign}>New design…</button>
  </div>;
  const requirements = design.brief!.requirements;
  if (!requirements.length) return <div className="references-scroll references-empty">
    <p>This design has no recorded requirements to cross-reference.</p>
  </div>;
  const linked = requirements.filter(item => linksFor(design, item.id).length);
  const open = requirements.filter(item => !linksFor(design, item.id).length);
  return <div className="references-scroll">
    {!linked.length && <p className="references-hint">Nothing is linked yet. Choose a requirement to find a reference for it.</p>}
    {linked.map(requirement => <section key={requirement.id} className="reference-group" aria-label={`${requirement.label} references`}>
      <h3>{requirement.label} <span>{requirementText(requirement)}</span></h3>
      <ul>
        {linksFor(design, requirement.id).map(link => <LinkCard key={link.id} link={link}
          indexed={references.status !== 'ready' || references.entries.some(entry => entry.id === link.reference.entryId)}
          disabled={documents.busy}
          onRecord={(state, reason) => documents.apply(recordCompliance(design, link.id, state, reason), 'Record compliance', `Recorded ${shortName(link.reference)}: ${stateLabels[state].toLowerCase()}. Save to keep it.`)}
          onUnlink={() => documents.apply(unlinkReference(design, link.id), 'Unlink reference', `Unlinked ${shortName(link.reference)} from ${requirement.label}. Undo brings it back.`)} />)}
      </ul>
    </section>)}
    {open.length > 0 && <section className="reference-group" aria-label="Requirements without a reference">
      <h3>Without a reference</h3>
      <ul className="reference-open">
        {open.map(requirement => <li key={requirement.id}>
          <span>{requirement.label} <span className="reference-meta">{requirementText(requirement)}</span></span>
          <button type="button" aria-label={`Find a reference for ${requirement.label}`} onClick={() => onBrowse(requirement.id)}>Find</button>
        </li>)}
      </ul>
    </section>}
  </div>;
}

function LinkCard({ link, indexed, disabled, onRecord, onUnlink }: {
  link: ReferenceLink; indexed: boolean; disabled: boolean;
  onRecord: (state: ComplianceState, reason: string) => void; onUnlink: () => void;
}) {
  const [state, setState] = useState(link.state);
  const [reason, setReason] = useState(link.reason);
  const [problem, setProblem] = useState('');
  // A reopened or changed document replaces what is in the fields.
  const [recorded, setRecorded] = useState(link);
  if (recorded.state !== link.state || recorded.reason !== link.reason) {
    setRecorded(link); setState(link.state); setReason(link.reason); setProblem('');
  }
  const changed = state !== link.state || reason.trim() !== link.reason;
  const { identifier, title, issuingBody, edition, kind, url } = link.reference;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Record disables itself once saved, so focus moves to a field that stays.
    const stays = event.currentTarget.querySelector('select');
    try { onRecord(state, reason); setProblem(''); stays?.focus(); }
    catch (cause) { setProblem((cause as Error).message); }
  };

  return <li className="reference-card" data-link={link.id}>
    <p className="reference-title">{title}</p>
    <p className="reference-meta">{meta(kindLabels[kind], issuingBody, kind === 'advisory-rule' ? null : identifier, editionText(edition))}</p>
    <SourceLink url={url} identifier={identifier} />
    {!indexed && <p className="references-hint">Not in this computer’s index. The design keeps this citation.</p>}
    <p className={`reference-state is-${link.state}`}><span className="reference-mark" aria-hidden="true" />{stateLabels[link.state]}</p>
    <form onSubmit={submit}>
      <label>Compliance
        <select name="reference-state" aria-label={`Compliance with ${title}`} value={state} disabled={disabled} onChange={event => { setState(event.target.value as ComplianceState); setProblem(''); }}>
          {Object.entries(stateLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Reason
        <textarea name="reference-reason" aria-label={`Reason for ${title}`} rows={3} maxLength={4096} value={reason} disabled={disabled} aria-invalid={problem ? true : undefined}
          placeholder={state === 'not-checked' ? 'Optional note' : 'What shows this?'} onChange={event => { setReason(event.target.value); setProblem(''); }} />
      </label>
      {problem && <p className="references-error" role="alert">{problem}</p>}
      <div className="reference-actions">
        <button type="submit" className={changed ? 'is-primary' : undefined} disabled={disabled || !changed}>Record</button>
        <button type="button" disabled={disabled} onClick={event => {
          // The card goes with the link; focus stays in the panel.
          event.currentTarget.closest('aside')?.querySelector<HTMLElement>('.references-views [aria-pressed="true"]')?.focus();
          onUnlink();
        }}>Unlink</button>
      </div>
    </form>
  </li>;
}
