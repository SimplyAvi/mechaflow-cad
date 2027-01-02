import { useId, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { CommandButton, type CommandSize } from './CommandButton';
import type { Command, CommandId, Commands } from './commands';
import { moveFocus, useToolbar } from './keyboard';
import { constraintKinds } from './sketchConstraints';
import { useLearning } from './learning';
import type { Modeling } from './useModeling';

/* Modeling commands are tabbed and grouped the way established CAD tools lay them
 * out: features by what they do to the material, the sketch tools on their own tab,
 * and evaluation on another. Commands of the whole document sit in a slim bar above. */
type Tab = 'features' | 'sketch' | 'assembly' | 'analyze' | 'carLab';
const tabNames: Record<Tab, string> = { features: 'Features', sketch: 'Sketch', assembly: 'Assembly', analyze: 'Analyze', carLab: 'Car lab' };

/** A group's commands by the room each gets: the main one large, the drawing tools
 * and relations, used often and known by their shape, as icons alone. */
interface Group { label: string; large?: CommandId[]; medium?: CommandId[]; small?: CommandId[] }
const sizes: CommandSize[] = ['large', 'medium', 'small'];
const idsOf = (group: Group) => sizes.flatMap(size => group[size] ?? []);

/** Columns of one large command, or two smaller ones stacked. */
const columns = (size: CommandSize, ids: CommandId[]) =>
  size === 'large' ? ids.map(id => [id]) : ids.flatMap((id, i) => i % 2 ? [] : [ids.slice(i, i + 2)]);

const panelGroups = (tab: Tab, sketching: boolean, assembly: boolean): Group[] => ({
  features: [
    { label: 'Add material', large: ['extrude', 'revolve', 'loft'], medium: ['editDepth'] },
    { label: 'Remove material', large: ['cut'], medium: ['hole', 'thread', 'keyway', 'ringGroove', 'sealGroove', 'bearingSeat', 'couplingSeat', 'fasteners'] },
    { label: 'Pattern', medium: ['linearPattern', 'circularPattern', 'mirror'] },
    { label: 'Edges', medium: ['fillet', 'chamfer'] },
    { label: 'Reference', medium: ['datumPlane', 'connector'] },
    { label: 'Body', large: ['measure'] },
  ],
  sketch: sketching ? [
    { label: 'Sketch', large: ['finishSketch'], medium: ['cancelSketch', 'closeProfile', 'delete'] },
    { label: 'Draw', small: ['select', 'line', 'rectangle', 'circle', 'arc', 'centerline', 'polygon'] },
    { label: 'Constrain', large: ['dimension'], medium: ['fullyDefine'], small: [...constraintKinds] },
  ] : [
    { label: 'Sketch', large: ['newSketch'], medium: ['editSketch'] },
    { label: 'Draw', small: ['startLine', 'startRectangle', 'startCircle', 'startArc', 'startPolygon'] },
    { label: 'Body', large: ['measure'] },
  ],
  assembly: [
    { label: 'Layout', large: ['layout'], medium: ['drawLink', 'drawBox', 'drawCable'] },
    { label: 'Components', large: ['insert'], medium: ['parts', 'openPart', 'removeComponent'] },
    { label: 'Position', large: ['mate'], medium: ['ground'] },
    { label: 'Fasteners', large: ['fasteners'] },
    { label: 'Explode & motion', medium: ['explode', 'previewMotion', 'wristControl'] },
    { label: 'Electrical', large: ['wiring'] },
    { label: 'Body', large: ['measure', 'handStandard', 'armStandard', 'hipsStandard', 'suitStandard', 'suitInUse'] },
  ],
  analyze: [
    { label: 'Studies', large: ['study'], medium: ['analyses', 'carLab'] },
    { label: 'Check', large: ['checks'], medium: assembly ? ['assemblyFit', 'sizing'] : [] },
    { label: 'Rationale', medium: ['decisions', 'report'] },
  ],
  carLab: [
    { label: 'Guide', large: ['labSteps'], medium: ['labRestart'] },
    { label: 'Export', medium: ['labPartsCsv', 'labPartsJson'] },
    { label: 'Rationale', large: ['labDecisions'] },
  ],
} satisfies Record<Tab, Group[]>)[tab];

/* A small screen scrolls the commands sideways, so the tabbed tools come first
 * there: in the document too, so focus follows what is seen. */
const narrowQuery = () => window.matchMedia?.('(max-width: 760px)');
const useNarrow = () => useSyncExternalStore(changed => {
  const query = narrowQuery();
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
}, () => Boolean(narrowQuery()?.matches));

export interface RibbonProps {
  commands: Commands;
  modeling: Modeling;
  singleKeys: boolean;
  onExplain: (reason: string) => void;
  /** The car lab's tab is the one shown: the ribbon holds its commands alone, as the design's act on a design not in view. */
  lab?: boolean;
}

export function Ribbon({ commands, modeling, singleKeys, onExplain, lab = false }: RibbonProps) {
  const [learning, setLearning] = useLearning();
  const { document, part, sketching } = modeling;
  const id = useId();
  const assembly = document?.kind === 'assembly';
  const narrow = useNarrow();
  // The tabs are a tab stop of their own, so the toolbar's arrows pass over them.
  const toolbar = useToolbar<HTMLDivElement>('button:not([role="tab"]), select');

  const present = (ids: CommandId[]) => ids.filter(command => !(commands[command] as Command).absent);
  const groupsOf = (name: Tab) => panelGroups(name, sketching, assembly).filter(item => present(idsOf(item)).length);
  // A tab with nothing in it, as most are before anything is open, is left out.
  const tabs = (lab ? ['carLab'] as Tab[] : assembly ? ['assembly', 'analyze'] as Tab[] : ['features', 'sketch', 'analyze'] as Tab[]).filter(name => groupsOf(name).length);
  // The tab holding the next step: a part with nothing in it yet starts with a sketch.
  const next: Tab = sketching ? 'sketch' : assembly ? 'assembly' : part && !part.features.length && !part.body ? 'sketch' : 'features';
  // A tab picked by hand holds until the document, the next step or sketching changes.
  const context = `${document?.id ?? ''} ${sketching} ${next}`;
  const [chosen, setChosen] = useState<{ context: string; tab: Tab } | null>(null);
  if (chosen && chosen.context !== context) setChosen(null);
  const wanted = chosen?.context === context ? chosen.tab : next;
  const tab = tabs.includes(wanted) ? wanted : tabs[0];
  // The lab's tab is the only one while the lab is shown; kept as picked, it would put the design's back at its first tab.
  const pick = (name: Tab): void => { if (!lab) setChosen({ context, tab: name }); };

  const button = (command: CommandId, size: CommandSize, groupName: string) =>
    <CommandButton key={command} command={commands[command]} size={size} group={groupName} onExplain={onExplain} singleKeys={singleKeys} />;

  const panelGroup = (item: Group) => <div key={item.label} className="ribbon-group" role="group" aria-label={item.label}>
    <div className="ribbon-commands">
      {sizes.flatMap(size => columns(size, present(item[size] ?? [])).map(column =>
        <div key={column[0]} className="ribbon-column">{column.map(command => button(command, size, `${tabNames[tab]} · ${item.label}`))}</div>))}
    </div>
    <span className="ribbon-caption" aria-hidden="true">{item.label}</span>
  </div>;

  // Icons alone, named in their tooltips, so the bar keeps one row with a part open.
  const barIcons: CommandId[] = ['newScrew', 'newPin', 'newFitting', 'newShaft', 'open', 'save', 'download', 'undo', 'redo'];
  const barGroup = (label: string, ids: CommandId[], extra?: ReactNode) => (extra || present(ids).length > 0) &&
    <div className="bar-group" role="group" aria-label={label}>
      {present(ids).map(command => button(command, barIcons.includes(command) ? 'small' : 'medium', label))}
      {extra}
    </div>;

  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    moveFocus(event, 'horizontal', '[role="tab"]');
    // Arrows open the tab they land on.
    if (event.defaultPrevented) (window.document.activeElement as HTMLElement).click();
  };
  const toFix = commands.checks.badge;

  const documentBar = <div key="bar" className="document-bar">
    {!sketching && barGroup('Document', ['newDesign', 'newPart', 'newAssembly', 'newScrew', 'newPin', 'newFitting', 'newShaft', 'open', 'save', 'download'])}
    {barGroup('Edit', ['undo', 'redo'])}
    {!sketching && <>
      {barGroup('Automate', ['propose', 'proposals', 'partTree'])}
      {barGroup('Parts', assembly ? ['sourcing'] : ['parts', 'drawing', 'sourcing'])}
    </>}
    {barGroup('View', [], <button type="button" className="ribbon-switch" aria-pressed={learning} onClick={() => setLearning(!learning)}
      title="Analysis is never required. Choices nobody analyzed say so, and every figure shows its working.">Learning</button>)}
  </div>;
  const ribbon = <div key="ribbon" className="precision-ribbon">
    <div className="ribbon-tabs" role="tablist" aria-label="Command tabs" onKeyDown={moveTab}>
      {tabs.map(name => <button key={name} type="button" role="tab" id={`${id}-${name}`} tabIndex={name === tab ? 0 : -1}
        aria-selected={name === tab} aria-controls={name === tab ? `${id}-panel` : undefined}
        onClick={() => pick(name)}>
        {tabNames[name]}
        {name === 'analyze' && toFix && <><span className="ribbon-badge" aria-hidden="true">{toFix.count}</span><span className="sr-only">, {toFix.label}</span></>}
      </button>)}
    </div>
    {tab && <div className="ribbon-panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
      {groupsOf(tab).map(panelGroup)}
    </div>}
  </div>;

  return <div {...toolbar} className="precision-commands" role="toolbar" aria-label="CAD commands">
    {lab ? ribbon : narrow ? [ribbon, documentBar] : [documentBar, ribbon]}
  </div>;
}
