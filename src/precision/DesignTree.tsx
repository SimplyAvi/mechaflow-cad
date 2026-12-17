import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { CheckMarkData } from '../checks/CheckMark';
import { FeatureTree } from './FeatureTree';
import type { NodeModel } from './nodeParts';
import { SystemTreeView } from './SystemTreeView';
import { builtTree, type TreeEntry } from './systemTree';
import type { Modeling } from './useModeling';

export type DesignTab = 'tree' | 'plan' | 'requirements';

const tabNames: Record<DesignTab, string> = { tree: 'Tree', plan: 'Plan', requirements: 'Requirements' };

/** How big the plan is, in the words the weight uses for it: the part nodes, those that are bought and those that are made. */
export function planSize(entries: TreeEntry[]): string {
  const parts = entries.filter(entry => entry.node.kind === 'part');
  const bought = parts.filter(entry => entry.item !== null).length;
  return `${parts.length} planned ${parts.length === 1 ? 'part' : 'parts'}: ${bought} standard, ${parts.length - bought} to make.`;
}

/** The left panel under one heading. Tree is what the open document is made of: a part's features, an
 * assembly's components, fasteners and mates. Plan is the system tree the design was broken down into.
 * Requirements are what the design has to meet. One shows at a time, so none pushes another out of sight. */
export function DesignTree({ modeling, loading, busy, solved, checks, nodeChecks, nodeId, treeParts, progress, onSelectNode, onOpenNode, requirements, summary, tab, onTab }: {
  modeling: Modeling; loading: boolean;
  /** A document is being read or written. */
  busy: boolean;
  /** The studied components, or null for the open part, with a current solver result. */
  solved: ReadonlySet<string | null>;
  /** What the checks say about each component, by component id. */
  checks: ReadonlyMap<string, CheckMarkData>;
  /** The same for each system tree node, by node id. */
  nodeChecks: ReadonlyMap<string, CheckMarkData>;
  /** The selected system tree node of an assembly. */
  nodeId: string | null;
  /** The system tree nodes that stand for a part. */
  treeParts: { entry: TreeEntry; model: NodeModel }[];
  /** How far each node's part has come, by node id. */
  progress: ReadonlyMap<string, string>;
  onSelectNode: (id: string) => void;
  onOpenNode: (id: string) => void;
  /** The design's recorded requirements, when it has some. */
  requirements: ReactNode | null;
  /** The assembly's totals, shown at the end of Tree. */
  summary: ReactNode | null;
  /** The tab asked for. One the open document has no content for gives way to Tree. */
  tab: DesignTab;
  onTab: (tab: DesignTab) => void;
}) {
  const { document, assembling } = modeling;
  const id = useId();
  const built = document?.kind === 'assembly' && document.nodes.length ? builtTree(document) : [];
  const tabs: DesignTab[] = ['tree', ...built.length ? ['plan' as const] : [], ...requirements ? ['requirements' as const] : []];
  const shown = tabs.includes(tab) ? tab : 'tree';

  // Breaking a design down gives the work a list to go through, so the plan comes forward when it appears.
  const planned = useRef<{ id: string | null; has: boolean }>({ id: null, has: false });
  const documentId = document?.id ?? null, hasPlan = built.length > 0;
  useEffect(() => {
    const was = planned.current;
    planned.current = { id: documentId, has: hasPlan };
    if (hasPlan && !was.has && was.id === documentId) onTab('plan');
  }, [documentId, hasPlan, onTab]);

  // A node is marked when any component standing for it is behind.
  const outdatedNodes = new Map(treeParts.flatMap(({ entry, model }) => {
    const behind = model.instances.find(instance => assembling.newer.has(instance.id));
    const part = behind && assembling.newer.get(behind.id);
    return behind && part ? [[entry.node.id, { revision: part.revision, busy, onUpdate: () => assembling.update(behind.id, part) }] as const] : [];
  }));

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.indexOf(shown);
    const next = event.key === 'ArrowRight' ? tabs[(at + 1) % tabs.length] : event.key === 'ArrowLeft' ? tabs[(at + tabs.length - 1) % tabs.length]
      : event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : undefined;
    if (!next) return;
    event.preventDefault();
    onTab(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  return <section className="design-tree" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>Design tree</h2>
    {tabs.length > 1 && <div className="design-tree-tabs" role="tablist" aria-label="Design tree views" onKeyDown={onKeyDown}>
      {tabs.map(name => <button key={name} type="button" role="tab" id={`${id}-tab-${name}`} data-tab={name} aria-selected={shown === name}
        aria-controls={`${id}-panel`} tabIndex={shown === name ? 0 : -1} onClick={() => onTab(name)}>{tabNames[name]}</button>)}
    </div>}
    <div className="design-tree-panel" id={`${id}-panel`} role={tabs.length > 1 ? 'tabpanel' : undefined} aria-labelledby={tabs.length > 1 ? `${id}-tab-${shown}` : undefined}>
      {shown === 'tree' && <>
        <FeatureTree modeling={modeling} loading={loading} busy={busy} solved={solved} checks={checks} />
        {summary}
      </>}
      {shown === 'plan' && <p className="system-note plan-size">{planSize(built)}</p>}
      {shown === 'plan' && <SystemTreeView entries={built} label="System tree" selectedId={nodeId} onSelect={onSelectNode} onOpen={onOpenNode} progress={progress} newer={outdatedNodes} checks={nodeChecks} />}
      {shown === 'requirements' && requirements}
    </div>
  </section>;
}
