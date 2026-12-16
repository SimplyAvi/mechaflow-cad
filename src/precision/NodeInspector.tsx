import type { AssemblyDocument } from './documents';
import { SystemNodeDetail } from './SystemNodeDetail';
import { setFidelity, type TreeEntry } from './systemTree';
import type { Documents } from './useDocuments';

/** The selected node of the system tree, over the viewport like the other inspectors. */
export function NodeInspector({ documents, document, entry, onClose }: {
  documents: Documents; document: AssemblyDocument; entry: TreeEntry; onClose: () => void;
}) {
  const { id, name } = entry.node;
  return <section className="task-panel is-selection system-inspector" data-workspace-overlay="true" aria-label="Selected node">
    <div className="panel-heading">
      <h2>{name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={onClose}>×</button>
    </div>
    <SystemNodeDetail entry={entry} brief={document.brief} disabled={documents.busy}
      onFidelity={fidelity => documents.apply(setFidelity(document, id, fidelity), `Fidelity of ${name}`, `${name}: ${fidelity} fidelity.`)} />
  </section>;
}
