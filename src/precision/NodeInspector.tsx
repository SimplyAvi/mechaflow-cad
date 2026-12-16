import { partsFitting, templateItemOf } from '../library/breakdown';
import type { AssemblyDocument, SystemNode } from './documents';
import { SystemNodeDetail } from './SystemNodeDetail';
import { setFidelity, type TreeEntry } from './systemTree';
import { systemTemplates } from './systemTemplates';
import type { Documents } from './useDocuments';

/** The selected node of the system tree, over the viewport like the other inspectors. */
export function NodeInspector({ documents, document, entry, onChoose, onClose }: {
  documents: Documents; document: AssemblyDocument; entry: TreeEntry;
  /** Pick the library part for a node that calls for a standard one. */
  onChoose: (node: SystemNode) => void;
  onClose: () => void;
}) {
  const { id, name } = entry.node;
  const kind = templateItemOf(entry.node);
  const fits = kind ? partsFitting(kind) : [];
  const chosen = entry.item !== null && !(entry.item in systemTemplates.standardItems);
  return <section className="task-panel is-selection system-inspector" data-workspace-overlay="true" aria-label="Selected node">
    <div className="panel-heading">
      <h2>{name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={onClose}>×</button>
    </div>
    <SystemNodeDetail entry={entry} brief={document.brief} disabled={documents.busy}
      onFidelity={fidelity => documents.apply(setFidelity(document, id, fidelity), `Fidelity of ${name}`, `${name}: ${fidelity} fidelity.`)}>
      {kind && (fits.length
        ? <button type="button" className="system-choose" disabled={documents.busy} onClick={() => onChoose(entry.node)}>
          {chosen ? 'Change standard part' : 'Choose a standard part'}
        </button>
        : <p className="system-note">The standard parts library has no {systemTemplates.standardItems[kind].toLowerCase()} yet.</p>)}
    </SystemNodeDetail>
  </section>;
}
