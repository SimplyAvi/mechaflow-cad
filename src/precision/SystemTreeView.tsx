import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { CheckMark, type CheckMarkData } from '../checks/CheckMark';
import { NewerRevision } from './NewerRevision';
import type { TreeEntry } from './systemTree';

const fidelityShort = { placeholder: '', approximate: 'Approx.', detailed: 'Detailed' } as const;

/** The system tree as one tab stop: arrows move and open branches, Home and End jump.
 * Moving with the keyboard or clicking selects; tabbing in selects nothing by itself. */
export function SystemTreeView({ entries, label, selectedId, onSelect, onOpen, progress, newer, checks, review = false }: {
  entries: TreeEntry[];
  label: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Double-click: open the node's part. */
  onOpen?: (id: string) => void;
  /** How far each node's part has come, by node id. */
  progress?: ReadonlyMap<string, string>;
  /** Nodes whose placed part has a newer saved version, by node id. */
  newer?: ReadonlyMap<string, { revision: number; busy: boolean; onUpdate: () => void }>;
  /** What the checks say about each node, by node id. */
  checks?: ReadonlyMap<string, CheckMarkData>;
  /** Show what has been decided about each node. */
  review?: boolean;
}) {
  const id = useId();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const children = useMemo(() => {
    const map = new Map<string | null, TreeEntry[]>();
    const known = new Set(entries.map(entry => entry.node.id));
    for (const entry of entries) {
      const parent = entry.node.parentId && known.has(entry.node.parentId) ? entry.node.parentId : null;
      map.set(parent, [...map.get(parent) ?? [], entry]);
    }
    return map;
  }, [entries]);

  const visible: string[] = [];
  const walk = (parent: string | null) => {
    for (const { node } of children.get(parent) ?? []) {
      visible.push(node.id);
      if (!closed.has(node.id)) walk(node.id);
    }
  };
  walk(null);
  const stop = [focused, selectedId].find(item => item && visible.includes(item)) ?? visible[0];

  /** Whether a closed branch is hiding a mark. */
  const newerBelow = (nodeId: string): boolean => (children.get(nodeId) ?? []).some(({ node }) => newer?.has(node.id) || newerBelow(node.id));

  const toggle = (nodeId: string, open: boolean) => setClosed(current => {
    const next = new Set(current);
    if (open) next.delete(nodeId); else next.add(nodeId);
    return next;
  });

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!item || event.altKey || event.ctrlKey || event.metaKey) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const at = items.indexOf(item), nodeId = item.dataset.node!;
    const expanded = item.getAttribute('aria-expanded');
    // On a row's button, Enter and Space press it and Left goes back to the row.
    const onButton = event.target !== item;
    if (onButton && (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      if (event.key === 'ArrowLeft') { event.preventDefault(); item.focus(); }
      event.stopPropagation();
      return;
    }
    const go = (target: HTMLElement | null | undefined) => {
      if (!target) return;
      target.focus();
      onSelect(target.dataset.node!);
    };
    if (event.key === 'ArrowDown') go(items[at + 1]);
    else if (event.key === 'ArrowUp') go(items[at - 1]);
    else if (event.key === 'Home') go(items[0]);
    else if (event.key === 'End') go(items.at(-1));
    else if (event.key === 'ArrowRight') {
      if (expanded === 'false') toggle(nodeId, true);
      else if (expanded === 'true') go(items[at + 1]);
      else item.querySelector<HTMLElement>('.tree-update')?.focus();
    } else if (event.key === 'ArrowLeft') {
      if (expanded === 'true') toggle(nodeId, false);
      else go(item.parentElement?.closest<HTMLElement>('[role="treeitem"]'));
    } else if (event.key === 'Enter' || event.key === ' ') onSelect(nodeId);
    else return;
    // The tree's keys are not also the viewport's or the dock's.
    event.preventDefault();
    event.stopPropagation();
  };

  const render = (parent: string | null, level: number) => (children.get(parent) ?? []).map(({ node, status, item }) => {
    const branch = node.kind === 'subassembly' && children.has(node.id);
    const open = !closed.has(node.id);
    const name = `${id}-${node.id}`, meta = `${name}-meta`, mark = `${name}-newer`;
    const update = newer?.get(node.id);
    return <li key={node.id} role="treeitem" data-node={node.id} tabIndex={node.id === stop ? 0 : -1}
      aria-level={level} aria-expanded={branch ? open : undefined} aria-selected={node.id === selectedId}
      aria-labelledby={name} aria-describedby={update ? `${meta} ${mark}` : meta}
      onFocus={event => { if (event.target === event.currentTarget) setFocused(node.id); }}>
      <div className={`system-row is-${status}${update ? ' is-outdated' : ''}`} onClick={event => {
        event.currentTarget.parentElement!.focus();
        onSelect(node.id);
      }} onDoubleClick={() => onOpen?.(node.id)}>
        <span className="system-twisty" aria-hidden="true" onClick={event => {
          if (!branch) return;
          event.stopPropagation();
          toggle(node.id, !open);
        }}>{branch ? open ? '▾' : '▸' : ''}</span>
        <span className={`system-glyph is-${node.kind}${item ? ' is-standard' : ''}`} aria-hidden="true" />
        <span id={name} className="system-name">{node.name}</span>
        <span id={meta} className="system-meta">
          {/* Once there is progress to show, the round glyph says standard on screen, and the name keeps its line. */}
          {item && <span className={progress?.has(node.id) ? 'sr-only' : undefined}>Standard</span>}
          {progress?.has(node.id) && <span className="system-progress">{progress.get(node.id)}</span>}
          {branch && !open && newerBelow(node.id) && <span className="system-newer-inside">Newer revision inside</span>}
          {fidelityShort[node.fidelity] && !review && <span>{fidelityShort[node.fidelity]}</span>}
          {checks?.has(node.id) && <CheckMark mark={checks.get(node.id)!} className="system-check" />}
          {review && <span className={status === 'pending' ? 'sr-only' : `system-status is-${status}`}>
            {{ pending: 'To review', accepted: 'Accepted', rejected: 'Rejected' }[status]}
          </span>}
        </span>
        {update && <NewerRevision id={mark} name={node.name} revision={update.revision} disabled={update.busy}
          tabIndex={node.id === stop ? 0 : -1} onUpdate={event => {
            event.stopPropagation();
            // The button leaves with the mark, so focus goes back to its node first.
            event.currentTarget.closest<HTMLElement>('[role="treeitem"]')!.focus();
            update.onUpdate();
          }} />}
      </div>
      {branch && open && <ul role="group">{render(node.id, level + 1)}</ul>}
    </li>;
  });

  return <ul role="tree" aria-label={label} className="system-tree" onKeyDown={onKeyDown}>{render(null, 1)}</ul>;
}
