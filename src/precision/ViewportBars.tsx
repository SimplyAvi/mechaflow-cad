import { CommandButton } from './CommandButton';
import { standardViews, type Command, type CommandId, type Commands } from './commands';
import { useToolbar } from './keyboard';

interface BarProps { commands: Commands; singleKeys: boolean; onExplain: (reason: string) => void }

function Bar({ className, label, ids, icons = [], caption, commands, singleKeys, onExplain }: BarProps & { className: string; label: string; ids: CommandId[]; icons?: CommandId[]; caption?: string }) {
  const toolbar = useToolbar<HTMLDivElement>('button');
  return <div {...toolbar} className={className} role="toolbar" aria-label={label} data-workspace-overlay="true">
    {caption && <span className="bar-caption" aria-hidden="true">{caption}</span>}
    {ids.map(id => <CommandButton key={id} command={commands[id]} singleKeys={singleKeys} onExplain={onExplain} />)}
    {icons.filter(id => !(commands[id] as Command).absent).map(id => <CommandButton key={id} command={commands[id]} size="small" singleKeys={singleKeys} onExplain={onExplain} />)}
  </div>;
}

export const ViewBar = (props: BarProps) =>
  <Bar {...props} className="view-bar" label="View" ids={[...standardViews.slice(-1), ...standardViews.slice(0, -1)].map(item => `view-${item.view}` as const)} icons={['fit', 'tree', 'references']} />;

export const SelectionFilterBar = (props: BarProps) =>
  <Bar {...props} className="selection-filter" label="Selection filter" caption="Select" ids={['filterBody', 'filterFace', 'filterEdge']} />;
