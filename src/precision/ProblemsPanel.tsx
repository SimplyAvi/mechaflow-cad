import { useEffect, useRef } from 'react';
import type { PartDocument } from './documents';
import { FindingList } from './FindingList';
import type { Finding } from './findings';
import { processes } from './processRules';
import type { PartCheck } from './useChecks';

/* Every rule a part breaks or could not be checked against, across the open document.
 * The rules that pass are one disclosure away. */

export interface CheckedPart {
  part: PartDocument;
  /** The first component that is this part, when an assembly is open. */
  instanceId: string | null;
}

export function ProblemsPanel({ parts, unchosen, assembly, checks, onShow, onOpen, onClose }: {
  parts: CheckedPart[];
  /** Modeled parts of your own with no process chosen. */
  unchosen: number;
  assembly: boolean;
  checks: Map<string, PartCheck>;
  onShow: (subject: CheckedPart, faceKey: string) => void;
  /** Open the part's process setup, opening the part first from an assembly. */
  onOpen: (subject: CheckedPart) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  const without = unchosen > 0 && `${unchosen} modeled ${unchosen === 1 ? 'part has' : 'parts have'} no manufacturing process, so ${unchosen === 1 ? 'it is' : 'they are'} not checked.`;

  return <section ref={panel} className="precision-queue study-panel problems-panel" aria-label="Problems" tabIndex={-1}>
    <div className="queue-heading">
      <h2>Problems</h2>
      <button type="button" className="panel-close" aria-label="Close problems" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      {!parts.length ? <p className="study-empty">{assembly
        ? 'No part here has a manufacturing process. Open one of your own parts and choose a process to check it.'
        : 'This part has no manufacturing process. Choose one in the model panel to check it.'}</p>
        : parts.map(subject => {
          const { part } = subject, check = checks.get(part.versionId)!;
          const findings = check.state === 'checked' ? check.findings : [];
          const open = findings.filter(finding => finding.state === 'warning' || finding.state === 'not-checked');
          const rest = findings.filter(finding => !open.includes(finding));
          const warnings = open.filter(finding => finding.state === 'warning').length;
          const show = (finding: Finding) => onShow(subject, finding.faces[0]);
          return <section key={part.versionId} className="problems-part" aria-label={`Problems in ${part.name}`}>
            <div className="problems-head">
              <div>
                <h3>{part.name}</h3>
                <p>{processes[part.manufacturing!.process].name}{check.state === 'checked' && ` · ${warnings ? `${warnings} to check` : 'nothing to fix'}`}</p>
              </div>
              <button type="button" aria-label={`${assembly ? 'Open' : 'Set up'} ${part.name}`} onClick={() => onOpen(subject)}>{assembly ? 'Open part' : 'Setup'}</button>
            </div>
            {check.state === 'building' ? <p className="study-empty" role="status">Checking the solid…</p>
              : check.state === 'problem' ? <p className="study-empty">{check.problem}</p>
                : <>
                  {open.length > 0 && <FindingList findings={open} label={`To check in ${part.name}`} showWhere={assembly ? part.name : undefined} onShow={show} />}
                  {rest.length > 0 && <details className="problems-passed">
                    <summary>{rest.length} other {rest.length === 1 ? 'rule' : 'rules'}</summary>
                    <FindingList findings={rest} label={`Passed in ${part.name}`} showWhere={assembly ? part.name : undefined} onShow={show} />
                  </details>}
                </>}
          </section>;
        })}
      {without && parts.length > 0 && <p className="study-reason">{without}</p>}
    </div>
  </section>;
}
