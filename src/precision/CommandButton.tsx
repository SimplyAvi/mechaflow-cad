import { useId } from 'react';
import type { Command } from './commands';
import { ariaShortcut, shortcutText } from './keyboard';

/** How much room a command gets: its icon over its label, beside it, or alone with the label in the tooltip. */
export type CommandSize = 'large' | 'medium' | 'small';

/** One command as a button. An unavailable one stays focusable and says why.
 * Without a size it is its label alone. `group` is where the ribbon holds it, named at the head of its tooltip. */
export function CommandButton({ command, size, group, onExplain, singleKeys }: { command: Command; size?: CommandSize; group?: string; onExplain: (reason: string) => void; singleKeys: boolean }) {
  const id = useId();
  const { label, icon: Icon, reason, pressed, expanded, primary, geometry, hint, run, badge } = command;
  const shortcut = command.shortcuts?.find(item => item.mod || singleKeys);
  const tip = reason || hint || (shortcut && label);
  // A ribbon command always has a tooltip, to say which group it is in. A screen reader
  // hears that from the group itself, so the description is the tip alone. An icon alone
  // is named there too, for those who do not know its shape yet.
  const shown = tip || ((group || size === 'small') && label);
  const className = [size && `command-button is-${size}`, size && geometry && 'is-geometry', primary && !reason && 'is-primary'].filter(Boolean).join(' ');
  return <span className="command">
    <button type="button" className={className || undefined}
      aria-disabled={reason ? true : undefined} aria-describedby={tip ? id : undefined}
      aria-keyshortcuts={shortcut && ariaShortcut(shortcut)}
      aria-pressed={pressed} aria-expanded={expanded}
      onClick={() => { if (reason) onExplain(reason); else run(); }}>
      {size && <Icon className="command-icon" aria-hidden="true" />}
      <span className="command-label">{label}</span>
      {badge && <><span className="ribbon-badge" aria-hidden="true">{badge.count}</span><span className="sr-only">, {badge.label}</span></>}
    </button>
    {shown && <span role="tooltip" className="command-tip">
      {size === 'small' && shown !== label && <span className="command-name">{label}</span>}
      {group && <span className="command-group">{group}</span>}
      <span id={id}>{shown}{shortcut && <> <kbd>{shortcutText(shortcut)}</kbd></>}</span>
    </span>}
  </span>;
}
