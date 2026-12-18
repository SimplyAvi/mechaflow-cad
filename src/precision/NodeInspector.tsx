import { useId } from 'react';
import { NodeFabrication } from '../fabrication/NodeFabrication';
import { partsFitting, templateItemOf } from '../library/breakdown';
import { rolesFitting } from '../library/wiringRoles';
import { itemFor } from '../library/view';
import { resolvePart, type AssemblyDocument, type SystemNode } from './documents';
import { massRollUp, partWeight } from './massProperties';
import { massText } from './AssemblyPanels';
import { basisSummary, PlanCoverageNote, WeightValue, WeightWorking, weightNote } from './WeightFigure';
import { useUnits } from '../units/UnitsContext';
import { nodeInstances, type NodeModel } from './nodeParts';
import { SystemNodeDetail } from './SystemNodeDetail';
import { setFidelity, type TreeEntry } from './systemTree';
import { systemTemplates } from './systemTemplates';
import { RoleSelect } from './WiringRoles';
import type { Assembling } from './useAssembly';
import type { Documents } from './useDocuments';

/** Where a node's part stands, in a sentence, and the next thing to do with it. */
function NodePart({ model, nodeId, standard, fits, busy, assembling, onOpen, onSelect, onChoose }: {
  model: NodeModel; nodeId: string; standard: boolean;
  /** The library holds parts that can fill this node. */
  fits: boolean;
  busy: boolean; assembling: Assembling;
  onOpen: () => void; onSelect: (instanceId: string) => void; onChoose: () => void;
}) {
  const { placeable, saved, unsaved, instances, library } = model;
  const component = instances[0];
  const outdated = instances.find(item => assembling.newer.has(item.id));
  const newer = outdated && assembling.newer.get(outdated.id);
  const state = component ? 'Placed in the assembly.'
    : library ? 'Chosen, not placed.'
      : placeable ? `Modeled, revision ${placeable.revision}. Not placed yet.`
        : unsaved ? 'Being modeled. Save the part to place it.'
          : saved ? 'Saved without a solid. Extrude a sketch to place it.'
            : !standard ? 'No geometry yet.'
              : fits ? 'No geometry yet. Choose a library part, or model its outline.' : 'No geometry yet. Model its outline to place it.';
  // Filling a standard node from the library comes before drawing it by hand.
  const chooseFirst = fits && !component && !placeable;
  return <div className="system-part">
    <p className="system-state" role="status">{state}</p>
    {unsaved && placeable && <p className="system-note">Unsaved changes in the open part are not included until you save it.</p>}
    <div className="panel-actions">
      {component
        ? <button type="button" className="is-primary" onClick={() => onSelect(component.id)}>Select component</button>
        : placeable && <button type="button" className="is-primary" disabled={busy} onClick={() => assembling.insert(placeable, nodeId)}>Place in assembly</button>}
      {fits && <button type="button" className={chooseFirst ? 'is-primary' : undefined} disabled={busy} onClick={onChoose}>
        {library ? 'Change standard part' : 'Choose a standard part'}
      </button>}
      {!library && <button type="button" className={placeable || chooseFirst ? undefined : 'is-primary'} disabled={busy} onClick={onOpen}>Open part</button>}
    </div>
    {newer && <div className="panel-actions">
      <button type="button" disabled={busy} onClick={() => assembling.update(outdated.id, newer)}>Update to revision {newer.revision}</button>
    </div>}
  </div>;
}

/** What a node weighs and what is left out: a part's own weight with its basis, a subassembly's
 * total over the parts planned under it. */
function NodeWeight({ document, node, assembling }: { document: AssemblyDocument; node: SystemNode; assembling: Assembling }) {
  const units = useUnits();
  if (node.kind === 'subassembly') {
    const rollUp = massRollUp(document, assembling.rebuilt, assembling.library, node.id);
    const waiting = rollUp.unbuilt.length ? 'Building…' : null;
    return <div className="system-weight" role="group" aria-label={`Weight of ${node.name}`}>
      <dl><div><dt>Weight</dt><dd>{waiting ?? (rollUp.counted ? massText(rollUp.massKg, units) : 'Not known yet')}</dd></div></dl>
      {rollUp.counted > 0 && !waiting && <p className="system-note">{basisSummary(rollUp)}</p>}
      <PlanCoverageNote rollUp={rollUp} />
    </div>;
  }
  const instance = nodeInstances(document, node)[0];
  const weight = instance ? partWeight(resolvePart(document, instance.reference), assembling.rebuilt, assembling.library) : null;
  return <div className="system-weight" role="group" aria-label={`Weight of ${node.name}`}>
    <dl><div><dt>Weight</dt><dd>{weight ? <WeightValue weight={weight} units={units} /> : 'Not counted yet'}</dd></div></dl>
    <p className="system-note">{weight ? weightNote(weight, units)
      : instance ? 'Its material or solid is not known yet, so the assembly leaves it out.' : 'Place the part in the assembly to count its weight.'}</p>
    {weight && <WeightWorking weight={weight} units={units} />}
  </div>;
}

/** What the node's part is in the wiring. Offered for a bought part, a part with a connector, and a node already tagged. */
function NodeRole({ documents, document, node, standard, assembling }: {
  documents: Documents; document: AssemblyDocument; node: SystemNode; standard: boolean; assembling: Assembling;
}) {
  const id = useId();
  const part = node.part && resolvePart(document, node.part);
  if (!part || !(standard || node.wiringRole || part.ports.some(port => port.kind === 'electrical'))) return null;
  return <>
    <label className="system-fidelity" htmlFor={`${id}-role`}>Wiring role</label>
    <RoleSelect id={`${id}-role`} describedBy={`${id}-hint`} assembly={document} target={{ nodeId: node.id }} name={node.name} value={node.wiringRole}
      fitting={rolesFitting(itemFor(part, assembling.library), part.ports)} disabled={documents.busy}
      apply={(next, label, message) => documents.apply(next(), label, message)} />
    <p id={`${id}-hint`} className="system-note">Wiring and its checks find this part by its role.</p>
  </>;
}

/** The selected node of the system tree, over the viewport like the other inspectors. */
export function NodeInspector({ documents, document, entry, model, assembling, onOpenPart, onSelectComponent, onChoose, onClose }: {
  documents: Documents; document: AssemblyDocument; entry: TreeEntry;
  /** Null for a subassembly. */
  model: NodeModel | null;
  assembling: Assembling;
  onOpenPart: () => void;
  onSelectComponent: (instanceId: string) => void;
  /** Pick the library part for a node that calls for a standard one. */
  onChoose: (node: SystemNode) => void;
  onClose: () => void;
}) {
  const { id, name } = entry.node;
  const kind = templateItemOf(entry.node);
  const fits = kind !== null && partsFitting(kind).length > 0;
  return <section className="task-panel is-selection system-inspector" data-workspace-overlay="true" aria-label="Selected node">
    <div className="panel-heading">
      <h2>{name}</h2>
      <button type="button" className="panel-close" aria-label="Clear selection" onClick={onClose}>×</button>
    </div>
    <SystemNodeDetail entry={entry} brief={document.brief} disabled={documents.busy}
      onFidelity={fidelity => documents.apply(setFidelity(document, id, fidelity), `Fidelity of ${name}`, `${name}: ${fidelity} fidelity.`)}
      actions={model && <NodePart model={model} nodeId={id} standard={entry.item !== null} fits={fits} busy={documents.busy} assembling={assembling}
        onOpen={onOpenPart} onSelect={onSelectComponent} onChoose={() => onChoose(entry.node)} />}>
      <NodeRole documents={documents} document={document} node={entry.node} standard={entry.item !== null} assembling={assembling} />
      <NodeWeight document={document} node={entry.node} assembling={assembling} />
      {kind && !fits && <p className="system-note">The standard parts library has no {systemTemplates.standardItems[kind].toLowerCase()} yet.</p>}
      {/* A standard part is bought, not made. */}
      {entry.node.kind === 'part' && entry.item === null && <NodeFabrication key={id} name={name} modeled={Boolean(model?.saved ?? model?.placeable)} />}
    </SystemNodeDetail>
  </section>;
}
