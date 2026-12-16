import type { LimitSource } from './documents';
import type { Finding, FindingState } from './findings';

const stateLabels: Record<FindingState, string> = { ok: 'OK', warning: 'Check', info: 'Note', 'not-needed': 'Not needed', 'not-checked': 'Not checked' };

/** Where a limit comes from: the page it was read on, or the user. */
export function LimitOrigin({ source }: { source: LimitSource | null }) {
  return source ? <a href={source.url} target="_blank" rel="noreferrer">{source.title}<span className="sr-only">, opens in a new tab</span></a>
    : <>Entered by you</>;
}

/** Each rule with its verdict, what was measured, the limit and where the limit is from. */
export function FindingList({ findings, label, showWhere, onShow }: {
  findings: Finding[];
  label: string;
  /** Said for screen readers on each button, when several parts are listed together. */
  showWhere?: string;
  onShow: (finding: Finding) => void;
}) {
  return <ul className="study-records" aria-label={label}>{findings.map(finding =>
    <li key={finding.id} className={finding.state === 'warning' ? 'is-broken' : undefined}>
      <div className="study-record-head">
        <h4>{finding.title}</h4>
        <span className={`study-source print-state is-${finding.state}`}>{stateLabels[finding.state]}</span>
      </div>
      <p className="study-binding">{finding.detail}</p>
      {(finding.measured !== null || finding.limit !== null) && <dl className="finding-facts">
        {finding.measured !== null && <div><dt>Measured</dt><dd>{finding.measured}</dd></div>}
        {finding.limit !== null && <div><dt>Limit</dt><dd>{finding.limit}</dd></div>}
        {finding.source !== undefined && <div><dt>Source</dt><dd><LimitOrigin source={finding.source} /></dd></div>}
        {finding.basis && <div><dt>Source</dt><dd>{finding.basis}</dd></div>}
      </dl>}
      {finding.note && <p className="study-reason">{finding.note}</p>}
      {finding.faces.length > 0 && <div className="study-record-actions">
        <button type="button" aria-label={`Show ${finding.title.toLowerCase()} on the model${showWhere ? ` of ${showWhere}` : ''}`} onClick={() => onShow(finding)}>
          {finding.faces.length > 1 ? `Show largest of ${finding.faces.length} faces` : 'Show on model'}
        </button>
      </div>}
    </li>)}
  </ul>;
}
