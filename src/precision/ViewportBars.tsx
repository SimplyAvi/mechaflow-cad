import { CommandButton } from './CommandButton';
import { standardViews, type CommandId, type Commands } from './commands';
import { useToolbar } from './keyboard';

interface BarProps { commands: Commands; singleKeys: boolean; onExplain: (reason: string) => void }

function Bar({ className, label, ids, caption, commands, singleKeys, onExplain }: BarProps & { className: string; label: string; ids: CommandId[]; caption?: string }) {
  const toolbar = useToolbar<HTMLDivElement>('button');
  return <div {...toolbar} className={className} role="toolbar" aria-label={label} data-workspace-overlay="true">
    {caption && <span className="bar-caption" aria-hidden="true">{caption}</span>}
    {ids.map(id => <CommandButton key={id} command={commands[id]} singleKeys={singleKeys} onExplain={onExplain} />)}
  </div>;
}

export const ViewBar = (props: BarProps) =>
  <Bar {...props} className="view-bar" label="Standard views" ids={[...standardViews.slice(-1), ...standardViews.slice(0, -1)].map(item => `view-${item.view}` as const)} />;

export const SelectionFilterBar = (props: BarProps) =>
  <Bar {...props} className="selection-filter" label="Selection filter" caption="Select" ids={['filterBody', 'filterFace', 'filterEdge']} />;
