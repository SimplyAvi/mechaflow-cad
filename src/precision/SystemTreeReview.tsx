import { useId, useState } from 'react';
import type { AssemblyDocument } from './documents';
import { acceptProposal, acceptProposals, dependencyProblem, rejectProposal, reopenProposal, requirementProblem } from './proposals';
import { SystemNodeDetail } from './SystemNodeDetail';
import { SystemTreeView } from './SystemTreeView';
import { acceptableIds, proposedTree, setFidelity, type TreeEntry } from './systemTree';
import { systemTemplates } from './systemTemplates';
import type { Documents } from './useDocuments';

/** The proposed tree in the review queue: browse it, then decide a node, a branch or all of it. */
export function SystemTreeReview({ documents, document, locked }: {
  documents: Documents; document: AssemblyDocument; locked: boolean;
}) {
  const id = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const entries = proposedTree(document);
  const entry: TreeEntry | undefined = entries.find(item => item.node.id === chosen) ?? entries[0];
  const all = acceptableIds(document);
  const waiting = entries.filter(item => item.status === 'pending').length;
  const template = systemTemplates.templates.find(item => item.id === entry?.node.origin?.templateId);
  if (!entry) return null;
  const proposal = entry.proposal!;
  const branch = acceptableIds(document, proposal.id);
  const blocked = locked ? 'Finish or cancel the sketch first.'
    : proposal.status === 'pending' ? requirementProblem(document, proposal)
      : proposal.status === 'accepted' ? dependencyProblem(document, proposal) : undefined;

  /** Each decision is one step Undo can take back. */
  const run = (step: () => AssemblyDocument, label: string, message: string, keepFocus = true) => {
    try {
      documents.apply(step(), label, message);
      setProblem('');
      // Buttons come and go with the status, so focus stays on the node.
      if (keepFocus) window.document.getElementById(`${id}-detail`)?.focus({ preventScroll: true });
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const accept = (ids: string[], what: string) =>
    run(() => acceptProposals(document, ids), `Accept ${what}`, `Accepted ${what}.`);
  const decision = (label: string, action: () => void, primary = false) =>
    <button type="button" className={primary && !blocked ? 'is-primary' : undefined} aria-disabled={blocked ? true : undefined}
      aria-describedby={blocked ? `${id}-blocked` : undefined} onClick={() => { if (!blocked) action(); }}>{label}</button>;

  return <section className="system-review" aria-labelledby={`${id}-title`}>
    <div className="system-review-head">
      <h3 id={`${id}-title`}>Proposed system tree</h3>
      {all.length > 0 && <button type="button" className="system-accept-all" disabled={locked}
        onClick={() => accept(all, all.length === waiting ? 'the whole tree' : `${all.length} nodes`)}>Accept all {all.length}</button>}
      <p>{template ? `From the ${template.label} template and your requirements. ` : ''}Nothing is added until you accept; nothing is shaped or sized.</p>
    </div>
    <div className="system-review-tree">
      <SystemTreeView entries={entries} label="Proposed parts" review selectedId={entry.node.id}
        onSelect={next => { setChosen(next); setProblem(''); }} />
    </div>
    <article id={`${id}-detail`} className="system-detail" tabIndex={-1} aria-labelledby={`${id}-node`}>
      <header>
        <h3 id={`${id}-node`}>{entry.node.name}</h3>
        <span className={`proposal-status is-${proposal.status}`}>{{ pending: 'To review', accepted: 'Accepted', rejected: 'Rejected' }[proposal.status]}</span>
      </header>
      <SystemNodeDetail entry={entry} brief={document.brief} disabled={locked}
        onFidelity={fidelity => run(() => setFidelity(document, entry.node.id, fidelity), `Fidelity of ${entry.node.name}`, `${entry.node.name}: ${fidelity} fidelity.`, false)}>
        <div className="proposal-actions">
          {proposal.status === 'pending' ? <>
            {decision('Accept', () => run(() => acceptProposal(document, proposal.id), `Accept ${proposal.title}`, `Accepted ${proposal.title}.`), true)}
            <button type="button" disabled={locked} onClick={() => run(() => rejectProposal(document, proposal.id), `Reject ${proposal.title}`, `Rejected ${proposal.title}. The model is unchanged.`)}>Reject</button>
            {branch.length > 1 && <span className="system-branch">{decision(`Accept with ${branch.length - 1} below`, () => accept(branch, `${proposal.title} and its contents`))}</span>}
          </> : decision(proposal.status === 'accepted' ? 'Undo accept' : 'Undo reject',
            () => run(() => reopenProposal(document, proposal.id), `Reopen ${proposal.title}`, `${proposal.title} is to review again.`))}
        </div>
        {blocked && <p id={`${id}-blocked`} className="proposal-blocked">{blocked}</p>}
        {problem && <p className="proposal-problem" role="alert">{problem}</p>}
      </SystemNodeDetail>
    </article>
  </section>;
}
