import { useUnits } from '../units/UnitsContext';
/* The Fabrication lookup: every custom part of the project by its process label, searchable
 * and filterable, with what each code means and why it was chosen. */

import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { kernelPart, type KernelEvaluation, type KernelPart } from '../kernel/types';
import type { CadDocument, MachineProfile, PartDocument } from '../precision/documents';
import { kernelKey } from '../precision/useKernel';
import { useChecks, type PartCheck } from '../precision/useChecks';
import { BasisList } from './BasisList';
import { labelProcesses, segmentKeys, segmentNames } from './label';
import { lookupRows, matches, readLabel, statusLabels, type LookupRow, type LookupSegment, type Status } from './lookup';
import './fabrication.css';

/** Extruded and cut parts can only be checked once the kernel has built them. */
function useRebuilt(parts: PartDocument[], evaluate: (part: KernelPart) => Promise<KernelEvaluation>) {
  const [built, setBuilt] = useState<ReadonlyMap<string, KernelEvaluation | null>>(() => new Map());
  const kernelled = parts.filter(part => part.features.some(feature => feature.kind === 'extrude'));
  const wanted = JSON.stringify(kernelled.map(part => kernelKey(kernelPart(part))));
  useEffect(() => {
    let live = true;
    void (async () => {
      const results = new Map<string, KernelEvaluation | null>();
      for (const part of kernelled) {
        const key = kernelKey(kernelPart(part));
        if (results.has(key)) continue;
        results.set(key, await evaluate(kernelPart(part)).catch(() => null));
        if (!live) return;
        setBuilt(new Map(results));
      }
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the features of the checked parts.
  }, [wanted]);
  return {
    rebuilt: (part: PartDocument) => {
      const revision = kernelKey(kernelPart(part)), result = built.get(revision);
      return result?.solid && !result.failure ? { solid: result.solid, revision } : null;
    },
    /** The kernel tried this part and could not build it. */
    failed: (part: PartDocument) => {
      const result = built.get(kernelKey(kernelPart(part)));
      return result !== undefined && (!result?.solid || Boolean(result.failure));
    },
  };
}

/** How many of the process rules the part breaks, or why they were not checked. */
function findingsText(row: LookupRow, check: PartCheck | undefined, failed: boolean): string {
  if (!row.part.manufacturing) return row.stale.length ? `${row.stale.length} to check` : 'Not checked';
  if (failed || check?.state === 'problem') return 'Cannot be checked';
  if (check?.state !== 'checked') return 'Checking…';
  const count = check.findings.filter(finding => finding.state === 'warning').length + row.stale.length;
  return count ? `${count} to check` : 'None';
}

/** The label with its suggested codes marked. The hyphens are part of the text. */
function Label({ segments }: { segments: LookupSegment[] }) {
  return <code className="process-label">
    {segments.map((segment, i) => <Fragment key={segment.key}>
      {i > 0 && '-'}
      <span className={`is-${segment.state}`}>{segment.code}</span>
    </Fragment>)}
  </code>;
}

const stateWords = { decided: 'Decided', suggested: 'Suggested, not accepted', undecided: 'Not decided' } as const;

function Detail({ row, check, locked, onRecommend, onOpen }: {
  row: LookupRow; check: PartCheck | undefined; locked: boolean;
  onRecommend: (part: PartDocument) => void; onOpen: (part: PartDocument) => void;
}) {
  const units = useUnits();
  const warnings = check?.state === 'checked' ? check.findings.filter(finding => finding.state === 'warning') : [];
  return <div className="fabrication-detail">
    <p>{row.designs.length ? `Used in ${row.designs.join(', ')}.` : 'Not placed in any design.'}
      {row.code !== row.shown && <> Label as decided so far: <code className="process-label">{row.code}</code></>}</p>
    {row.problem && <p className="fabrication-note">{units.prose(row.problem)}</p>}
    <dl className="fabrication-meaning">
      {row.segments.map(segment => <div key={segment.key}>
        <dt><code>{segment.code}</code> {segmentNames[segment.key]}</dt>
        <dd>
          <p><strong>{segment.name}</strong> <span className={`segment-state is-${segment.state}`}>{stateWords[segment.state]}</span></p>
          {segment.id && <p>{segment.meaning}</p>}
          <p>Why: {units.prose(segment.why)}</p>
          {segment.basis.length > 0 && <BasisList basis={segment.basis} />}
        </dd>
      </div>)}
    </dl>
    {(row.stale.length > 0 || warnings.length > 0) && <>
      <h4>Open findings</h4>
      <ul>
        {row.stale.map(note => <li key={note}>{note}</li>)}
        {warnings.map(finding => <li key={finding.id}>{units.prose(`${finding.title}: ${finding.detail}`)}</li>)}
      </ul>
    </>}
    <div className="fabrication-actions">
      <button type="button" className="is-primary" disabled={locked || !row.part.material || row.needsAnalysis} onClick={() => onRecommend(row.part)}>
        {row.status === 'waiting' ? 'Recommend again' : 'Recommend fabrication'}
      </button>
      <button type="button" onClick={() => onOpen(row.part)}>Open part</button>
    </div>
    {!row.part.material && <p className="fabrication-note">Open the part and set its material to get recommendations.</p>}
    {locked && <p className="fabrication-note">Finish or cancel the sketch first.</p>}
  </div>;
}

export function FabricationView({ documents, evaluate, locked, printers, onRecommend, onOpen, onClose }: {
  documents: CadDocument[];
  evaluate: (part: KernelPart) => Promise<KernelEvaluation>;
  /** A sketch is in progress, so no document can change. */
  locked: boolean;
  /** The user's own profiles, which a print with no printer chosen is checked against. */
  printers?: MachineProfile[];
  onRecommend: (part: PartDocument) => void;
  onOpen: (part: PartDocument) => void;
  onClose: () => void;
}) {
  const id = useId();
  const view = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [process, setProcess] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { (search.current ?? view.current)?.focus({ preventScroll: true }); }, []);

  const rows = lookupRows(documents);
  const shown = rows.filter(row => matches(row, { query, process, status }));
  const checked = rows.filter(row => row.part.manufacturing).map(row => row.part);
  const { rebuilt, failed } = useRebuilt(checked, evaluate);
  const checks = useChecks(checked, rebuilt, printers);
  const meaning = readLabel(query);

  return <div ref={view} className="fabrication-view" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
    <header className="fabrication-bar">
      <h1 id={`${id}-title`}>Fabrication lookup</h1>
      <button type="button" onClick={onClose}>Close lookup</button>
    </header>
    <div className="fabrication-page">
      {!rows.length ? <p className="fabrication-empty">No custom parts yet. Model a part, give it a material, and it is listed here with its process label.</p> : <>
        <div className="fabrication-filters" role="search">
          <label>Search parts or a label
            <input ref={search} type="search" value={query} placeholder="CNC-AL6061-0-AN2-LM" onChange={event => setQuery(event.target.value)} />
          </label>
          <label>Process
            <select value={process} onChange={event => setProcess(event.target.value)}>
              <option value="">Any</option>
              {labelProcesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>Status
            <select value={status} onChange={event => setStatus(event.target.value as Status | '')}>
              <option value="">Any</option>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {meaning && <section className="fabrication-decoded" aria-label={`Meaning of ${query.trim().toUpperCase()}`}>
          <h2>What <code>{query.trim().toUpperCase()}</code> means</h2>
          <dl>{meaning.map(segment => <div key={segment.key}>
            <dt><code>{segment.code}</code> {segmentNames[segment.key]}</dt>
            <dd><strong>{segment.name}.</strong> {segment.meaning}</dd>
          </div>)}</dl>
        </section>}
        <p className="fabrication-count" role="status">{shown.length} of {rows.length} custom {rows.length === 1 ? 'part' : 'parts'}</p>
        <p className="fabrication-key">A label reads {segmentKeys.map(key => segmentNames[key].toLowerCase()).join(' - ')}.
          {' '}<span className="key-suggested">Dashed</span> codes are suggestions nobody has accepted; X means not decided.</p>
        {shown.length ? <div className="fabrication-table" role="region" aria-label="Parts and their process labels" tabIndex={0}>
          <table aria-label="Fabrication of custom parts">
            <thead><tr>
              <th scope="col">Part</th><th scope="col">Label</th>
              {segmentKeys.map(key => <th key={key} scope="col">{segmentNames[key]}</th>)}
              <th scope="col">Status</th><th scope="col">Open findings</th>
            </tr></thead>
            <tbody>{shown.map(row => {
              const open = openId === row.part.id;
              const check = checks.get(row.part.versionId);
              return <Fragment key={row.part.id}>
                <tr className={open ? 'is-open' : undefined}>
                  <th scope="row">
                    <button type="button" aria-expanded={open} aria-controls={open ? `${id}-${row.part.id}` : undefined}
                      onClick={() => setOpenId(open ? null : row.part.id)}>{row.part.name}</button>
                  </th>
                  <td><Label segments={row.segments} /></td>
                  {row.segments.map(segment => <td key={segment.key} className={`is-${segment.state}`}>
                    {segment.name}{segment.state === 'suggested' && <span className="sr-only"> (suggested)</span>}
                  </td>)}
                  <td><span className={`fabrication-status is-${row.status}`}>{statusLabels[row.status]}</span></td>
                  <td>{findingsText(row, check, failed(row.part))}</td>
                </tr>
                {open && <tr className="fabrication-detail-row">
                  <td colSpan={segmentKeys.length + 4} id={`${id}-${row.part.id}`}>
                    <Detail row={row} check={check} locked={locked} onRecommend={onRecommend} onOpen={onOpen} />
                  </td>
                </tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div> : <p className="fabrication-empty">No part matches. <button type="button" onClick={() => {
          setQuery(''); setProcess(''); setStatus(''); search.current?.focus();
        }}>Clear the search and filters</button></p>}
      </>}
    </div>
  </div>;
}
