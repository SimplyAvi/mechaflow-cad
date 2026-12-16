import type { AssemblyDocument } from './documents';
import type { NodeModel } from './nodeParts';
import { SystemNodeDetail } from './SystemNodeDetail';
import { setFidelity, type TreeEntry } from './systemTree';
import type { Assembling } from './useAssembly';
import type { Documents } from './useDocuments';

/** Where a node's part stands, in a sentence, and the next thing to do with it. */
function NodePart({ model, standard, busy, assembling, onOpen, onSelect }: {
  model: NodeModel; standard: boolean; busy: boolean; assembling: Assembling;
  onOpen: () => void; onSelect: (instanceId: string) => void;
}) {
  const { placeable, saved, unsaved, instances } = model;
  const component = instances[0];
  const newer = component && saved?.body && saved.revision > component.reference.revision ? saved : null;
  const state = component ? 'Placed in the assembly.'
    : placeable ? `Modeled, revision ${placeable.revision}. Not placed yet.`
      : unsaved ? 'Being modeled. Save the part to place it.'
        : saved ? 'Saved without a solid. Extrude a sketch to place it.'
          : standard ? 'No geometry yet. Model its outline to place it.' : 'No geometry yet.';
  return <div className="system-part">
    <p className="system-state" role="status">{state}</p>
    {unsaved && placeable && <p className="system-note">Unsaved changes in the open part are not included until you save it.</p>}
    <div className="panel-actions">
      {component
        ? <button type="button" className="is-primary" onClick={() => onSelect(component.id)}>Select component</button>
        : placeable && <button type="button" className="is-primary" disabled={busy} onClick={() => assembling.insert(placeable)}>Place in assembly</button>}
      <button type="button" className={placeable ? undefined : 'is-primary'} disabled={busy} onClick={onOpen}>Open part</button>
    </div>
    {newer && <div className="panel-actions">
      <button type="button" disabled={busy} onClick={() => assembling.update(component.id, newer)}>Update to revision {newer.revision}</button>
    </div>}
  </div>;
}

/** The selected node of the system tree, over the viewport like the other inspectors. */
export function NodeInspector({ documents, document, entry, model, assembling, onOpenPart, onSelectComponent, onClose }: {
  documents: Documents; document: AssemblyDocument; entry: TreeEntry;
  /** Null for a subassembly. */
  model: NodeModel | null;
  assembling: Assembling;
  onOpenPart: () => void;
  onSelectComponent: (instanceId: string) => void;
  onClose: () => void;
}) {
  const { id, name } = entry.node;
  return <section className="task-panel is-selection system-inspector" data-workspace-overlay="true" aria-label="Selected node">
    <div className="panel-heading">
      <h2>{name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={onClose}>×</button>
    </div>
    <SystemNodeDetail entry={entry} brief={document.brief} disabled={documents.busy}
      onFidelity={fidelity => documents.apply(setFidelity(document, id, fidelity), `Fidelity of ${name}`, `${name}: ${fidelity} fidelity.`)}
      actions={model && <NodePart model={model} standard={entry.item !== null} busy={documents.busy} assembling={assembling}
        onOpen={onOpenPart} onSelect={onSelectComponent} />} />
  </section>;
}
